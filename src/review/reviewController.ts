import * as vscode from 'vscode';
import { statStamp } from '../documentWatcher';
import { toBase64 } from '../encoding';
import { type FileStamp, sameStamp } from '../liveRefresh';
import type { Logger } from '../logger';
import type { ReviewSettings } from '../settings';
import { BaselineStore } from './baselineStore';
import { type ExtractPort, compareContent } from './compare';
import { GitBaseline } from './gitBaseline';
import { MAX_IMAGE_COMPARE_BYTES, type ReviewImageMessage, type ReviewNotice, type ReviewStateMessage } from './protocol';
import { capSummary } from './summary';
import { type BaselineInfo, type BaselineKind, BASELINE_KINDS, type ChangeSummary } from './types';
import { documentKey } from '../uriKey';

/** What the controller needs to know about, and do with, one open document. */
export interface ReviewHost {
    readonly uri: vscode.Uri;
    readonly fileName: string;
    post(message: object): Promise<void>;
    /** True when the page holds edits that are not on disk. */
    isDirty(): boolean;
    isHexMode(): boolean;
    /** Size and time of the file when the viewer last loaded or saved it. */
    diskStamp(): FileStamp | undefined;
    /** Loads the file from disk into the page and waits until it is drawn. */
    reloadFromDisk(): Promise<void>;
}

/** Text types for which a unified diff makes sense. */
const TEXTUAL = /\.(md|markdown|mdx|txt|log|json|jsonc|ya?ml|xml|svg|html?|csv|tsv|js|mjs|cjs|ts|tsx|jsx|py|rb|go|rs|java|kt|c|h|cpp|hpp|cs|php|swift|sh|bash|zsh|sql|css|scss|less|toml|ini|cfg|conf|lua|dart|vue|svelte|tf|proto|graphql|ipynb|drawio|docx|doc|rtf|odt|epub|pptx|odp|pdf)$/i;

const GIT_FRESH_MS = 10_000;

export interface ReviewDeps {
    readonly logger: Logger;
    readonly settings: () => ReviewSettings;
    readonly port: ExtractPort;
    readonly maxFileBytes: () => number;
}

export type Confirm = (text: string, action: string) => Promise<boolean>;

const modalConfirm: Confirm = async (text, action) => (await vscode.window.showWarningMessage(text, { modal: true }, action)) === action;

/** Keeps earlier versions of open documents, compares them with the current file and applies Accept and Revert. */
export class ReviewController implements vscode.Disposable {
    private readonly store: BaselineStore;
    private readonly git: GitBaseline;
    private readonly gitChecked = new Map<string, number>();
    private readonly tokens = new Map<string, number>();
    private readonly lastStates = new Map<string, ReviewStateMessage>();
    private readonly published = new vscode.EventEmitter<{ uri: vscode.Uri; state: ReviewStateMessage }>();
    private confirmOverride: Confirm | undefined;
    /** Fires after every state the host posts to a page. Used by the tests. */
    readonly onDidPublish = this.published.event;

    constructor(private readonly deps: ReviewDeps) {
        this.store = new BaselineStore(deps.settings().maxBaselineBytes);
        this.git = new GitBaseline((message) => deps.logger.warn(message));
    }

    dispose(): void {
        this.published.dispose();
    }

    /** Replaces the confirmation dialog. For the real-editor tests only. */
    setConfirm(confirm: Confirm | undefined): void {
        this.confirmOverride = confirm;
    }

    last(uri: vscode.Uri): ReviewStateMessage | undefined {
        return this.lastStates.get(documentKey(uri));
    }

    baselineBytes(uri: vscode.Uri, kind: 'previous' | 'saved' | 'current' | 'undo'): Uint8Array | undefined {
        return this.store.get(documentKey(uri), kind);
    }

    closeDocument(key: string): void {
        this.store.drop(key);
        this.gitChecked.delete(key);
        this.tokens.delete(key);
        this.lastStates.delete(key);
    }

    // ---- keeping versions ----------------------------------------------------------------------

    /**
     * The viewer loaded `bytes` from disk. The content it showed before becomes the "previous version", unless it
     * is the same content. Returns true when the content changed.
     */
    noteLoaded(key: string, bytes: Uint8Array): boolean {
        this.store.setCap(this.deps.settings().maxBaselineBytes);
        const before = this.store.get(key, 'current');
        if (before && equalBytes(before, bytes)) return false;
        if (before) this.store.set(key, 'previous', before);
        this.store.set(key, 'current', bytes);
        if (!before || !this.store.has(key, 'saved')) this.store.set(key, 'saved', before ?? bytes);
        return before !== undefined;
    }

    /** The person saved: the file on disk now holds `bytes`. */
    noteSaved(key: string, bytes: Uint8Array): void {
        this.store.set(key, 'saved', bytes);
        this.store.set(key, 'current', bytes);
    }

    // ---- baselines -----------------------------------------------------------------------------

    private async gitBytes(host: ReviewHost): Promise<Uint8Array | undefined> {
        const key = documentKey(host.uri);
        const checked = this.gitChecked.get(key);
        if (checked !== undefined && Date.now() - checked < GIT_FRESH_MS) return this.store.get(key, 'git');
        const bytes = await this.git.headBytes(host.uri);
        this.gitChecked.set(key, Date.now());
        if (bytes && this.store.set(key, 'git', bytes)) return bytes;
        this.store.clear(key, 'git');
        return undefined;
    }

    private async baseline(host: ReviewHost, kind: BaselineKind): Promise<Uint8Array | undefined> {
        return kind === 'git' ? this.gitBytes(host) : this.store.get(documentKey(host.uri), kind);
    }

    private async infos(host: ReviewHost): Promise<BaselineInfo[]> {
        const out: BaselineInfo[] = [];
        for (const kind of BASELINE_KINDS) {
            const bytes = await this.baseline(host, kind);
            out.push(bytes ? { kind, available: true, bytes: bytes.byteLength } : { kind, available: false });
        }
        return out;
    }

    private async currentBytes(host: ReviewHost): Promise<Uint8Array> {
        const kept = this.store.get(documentKey(host.uri), 'current');
        if (kept) return kept;
        const stat = await vscode.workspace.fs.stat(host.uri);
        if (stat.size > this.deps.maxFileBytes()) throw new Error(vscode.l10n.t('{0} is larger than the file size limit.', host.fileName));
        return vscode.workspace.fs.readFile(host.uri);
    }

    // ---- comparing and publishing --------------------------------------------------------------

    /** Compares the file as it is now with a baseline. Returns undefined when the baseline does not exist. */
    async compare(host: ReviewHost, kind: BaselineKind): Promise<ChangeSummary | undefined> {
        const before = await this.baseline(host, kind);
        if (!before) return undefined;
        const after = await this.currentBytes(host);
        const label = { previous: 'previous', git: 'HEAD', saved: 'saved' }[kind];
        return capSummary(await compareContent({ name: host.fileName, before, after, hex: host.isHexMode(), labelBefore: `a/${host.fileName} (${label})`, labelAfter: `b/${host.fileName}` }, this.deps.port));
    }

    /** Posts the review state to the page, with a comparison against `baseline` when one is asked for. */
    async publish(host: ReviewHost, options: { baseline?: BaselineKind; auto?: boolean; notice?: ReviewNotice } = {}): Promise<ReviewStateMessage> {
        const settings = this.deps.settings();
        const key = documentKey(host.uri);
        const token = (this.tokens.get(key) ?? 0) + 1;
        this.tokens.set(key, token);
        const base = { type: 'reviewState' as const, enabled: settings.enabled, autoShowChip: settings.autoShowChip, undoRevert: this.store.has(key, 'undo'), textual: TEXTUAL.test(host.fileName) };
        if (!settings.enabled) return this.send(host, { ...base, baselines: [] });
        const baselines = await this.infos(host);
        let summary: ChangeSummary | undefined;
        let notice = options.notice;
        if (options.baseline) {
            try {
                summary = await this.compare(host, options.baseline);
                if (!summary) notice = notice ?? { code: 'baseline-missing', baseline: options.baseline };
            } catch (error) {
                const detail = error instanceof Error ? error.message : String(error);
                this.deps.logger.warn(`${host.fileName}: could not compare: ${detail}`);
                notice = { code: 'failed', detail };
            }
        }
        // A newer request started while this one was working: its answer is the one the page should get.
        if (this.tokens.get(key) !== token) return { ...base, baselines };
        return this.send(host, { ...base, baselines, ...(options.baseline ? { baseline: options.baseline } : {}), ...(summary ? { summary } : {}), ...(options.auto ? { auto: true } : {}), ...(notice ? { notice } : {}), undoRevert: this.store.has(key, 'undo') });
    }

    private async send(host: ReviewHost, state: ReviewStateMessage): Promise<ReviewStateMessage> {
        this.lastStates.set(documentKey(host.uri), state);
        try {
            await host.post(state);
        } catch (error) {
            if (!(error instanceof Error && /disposed/i.test(error.message))) this.deps.logger.warn(`${host.fileName}: could not send the review state: ${String(error)}`);
        }
        this.published.fire({ uri: host.uri, state });
        return state;
    }

    // ---- actions --------------------------------------------------------------------------------

    /** The page asks for a comparison. */
    async compareRequested(host: ReviewHost, baseline: BaselineKind): Promise<void> {
        await this.publish(host, { baseline });
    }

    /** Accept: the version on disk becomes the baseline for "previous" and "last saved". */
    async accept(host: ReviewHost): Promise<void> {
        const key = documentKey(host.uri);
        const current = await this.currentBytes(host);
        this.store.set(key, 'current', current);
        this.store.set(key, 'previous', current);
        this.store.set(key, 'saved', current);
        await this.publish(host, { baseline: 'previous', notice: { code: 'accepted' } });
    }

    private confirm(text: string, action: string): Promise<boolean> {
        return (this.confirmOverride ?? modalConfirm)(text, action);
    }

    /** Writes `bytes` over the file after the checks every write needs. Returns a notice when it did not write. */
    private async guardedWrite(host: ReviewHost, bytes: Uint8Array): Promise<ReviewNotice | undefined> {
        let stamp: FileStamp | null;
        try {
            stamp = await statStamp(host.uri);
        } catch (error) {
            return { code: 'failed', detail: error instanceof Error ? error.message : String(error) };
        }
        const loaded = host.diskStamp();
        if (stamp && loaded && !sameStamp(stamp, loaded)) return { code: 'changed-again' };
        try {
            await vscode.workspace.fs.writeFile(host.uri, bytes);
        } catch (error) {
            return { code: 'failed', detail: error instanceof Error ? error.message : String(error) };
        }
        return undefined;
    }

    /** Revert: writes the baseline back to the file, after a modal that names the file, keeping what it replaces for Undo. */
    async revert(host: ReviewHost, baseline: BaselineKind): Promise<void> {
        const key = documentKey(host.uri);
        if (host.isDirty()) {
            await this.publish(host, { baseline, notice: { code: 'unsaved-edits' } });
            return;
        }
        const target = await this.baseline(host, baseline);
        if (!target) {
            await this.publish(host, { baseline, notice: { code: 'baseline-missing', baseline } });
            return;
        }
        const names = { previous: vscode.l10n.t('previous'), git: vscode.l10n.t('Git HEAD'), saved: vscode.l10n.t('last saved') };
        const revertLabel = vscode.l10n.t('Revert');
        if (!(await this.confirm(vscode.l10n.t('Revert {0} to the {1} version? This replaces the file on disk. The current content is kept in memory so you can undo.', host.fileName, names[baseline]), revertLabel))) {
            await this.publish(host, { baseline, notice: { code: 'cancelled' } });
            return;
        }
        let current: Uint8Array;
        try {
            current = await vscode.workspace.fs.readFile(host.uri);
        } catch (error) {
            await this.publish(host, { baseline, notice: { code: 'failed', detail: error instanceof Error ? error.message : String(error) } });
            return;
        }
        if (!this.store.set(key, 'undo', current)) {
            const without = vscode.l10n.t('Revert without undo');
            if (!(await this.confirm(vscode.l10n.t('The current content of {0} is too large to keep in memory, so this revert cannot be undone. Revert anyway?', host.fileName), without))) {
                await this.publish(host, { baseline, notice: { code: 'no-backup' } });
                return;
            }
        }
        const failure = await this.guardedWrite(host, target);
        if (failure) {
            this.store.clear(key, 'undo');
            await this.publish(host, { baseline, notice: failure });
            return;
        }
        this.deps.logger.info(`${host.fileName}: reverted to the ${baseline} version (${target.byteLength} bytes).`);
        await host.reloadFromDisk();
        await this.publish(host, { baseline: 'previous', notice: { code: 'reverted', baseline } });
    }

    /** Undo revert: writes back what the revert replaced, unless the file changed since. */
    async undoRevert(host: ReviewHost): Promise<void> {
        const key = documentKey(host.uri);
        const backup = this.store.get(key, 'undo');
        if (!backup) {
            await this.publish(host, { notice: { code: 'no-backup' } });
            return;
        }
        if (host.isDirty()) {
            await this.publish(host, { notice: { code: 'unsaved-edits' } });
            return;
        }
        const failure = await this.guardedWrite(host, backup);
        if (failure) {
            await this.publish(host, { baseline: 'previous', notice: failure });
            return;
        }
        this.store.clear(key, 'undo');
        this.deps.logger.info(`${host.fileName}: revert undone (${backup.byteLength} bytes restored).`);
        await host.reloadFromDisk();
        await this.publish(host, { baseline: 'previous', notice: { code: 'undone' } });
    }

    /** The baseline picture for the pixel comparison, as base64. */
    async image(host: ReviewHost, baseline: BaselineKind): Promise<void> {
        const bytes = await this.baseline(host, baseline);
        const message: ReviewImageMessage = !bytes
            ? { type: 'reviewImageData', baseline, base64: null, reason: 'missing' }
            : bytes.byteLength > MAX_IMAGE_COMPARE_BYTES
                ? { type: 'reviewImageData', baseline, base64: null, reason: 'too-large' }
                : { type: 'reviewImageData', baseline, base64: toBase64(bytes) };
        try {
            await host.post(message);
        } catch (error) {
            this.deps.logger.warn(`${host.fileName}: could not send the baseline picture: ${String(error)}`);
        }
    }
}

function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
    if (a === b) return true;
    if (a.byteLength !== b.byteLength) return false;
    for (let i = 0; i < a.byteLength; i++) if (a[i] !== b[i]) return false;
    return true;
}
