import * as vscode from 'vscode';
import { type DocumentDestination, type DocumentTarget, isConvertibleDocument, lossNotes, outputName, renderOutput } from './convert/documents';
import { type ExportPicker, saveExport } from './exportFile';
import type { Logger } from './logger';
import { readSettings } from './settings';

/** The slice of the extraction service this module uses. The real class lives in the Node-only extraction bundle. */
interface ServiceLike {
    extract(input: Uint8Array, selector: Record<string, never>, call: { name: string; signal: AbortSignal }): Promise<ExtractResult>;
    dispose(): Promise<void>;
}

type ExtractResult = { ok: true; text: string; truncated: boolean; warnings: string[] } | { ok: false; error: { code: string; message: string } };

interface ServiceOptions {
    settings: () => { limits: { timeoutMs: number; maxCharacters: number } };
    workerPath: string;
}

type ServiceConstructor = new (options: ServiceOptions) => ServiceLike;

export type ConvertOutcome =
    | { type: 'convertDone'; name: string; destination: DocumentDestination }
    | { type: 'convertCancelled' }
    | { type: 'convertFailed'; message: string };

/** Replaceable by the real-editor tests, which cannot click a modal dialog. */
export type LossConfirm = (title: string, notes: readonly string[]) => PromiseLike<boolean>;

const UNAVAILABLE = 'Converting documents needs the desktop version of the editor.';

const confirmWithDialog: LossConfirm = async (title, notes) => {
    const answer = await vscode.window.showWarningMessage(title, { modal: true, detail: notes.join('\n') }, 'Convert');
    return answer === 'Convert';
};

function limits(): { limits: { timeoutMs: number; maxCharacters: number } } {
    const config = vscode.workspace.getConfiguration('ultimateViewer.extract');
    const seconds = config.get<number>('timeoutSeconds', 30);
    const characters = config.get<number>('maxCharacters', 400_000);
    return { limits: { timeoutMs: Math.max(1, seconds) * 1000, maxCharacters: Math.max(1000, characters) } };
}

/** Finds the extraction service class by shape in the extraction bundle, so the web build never includes Node-only code. */
function findService(exports: Record<string, unknown>): ServiceConstructor | undefined {
    return Object.values(exports).find((value): value is ServiceConstructor => typeof value === 'function' && typeof (value as { prototype?: { extract?: unknown } }).prototype?.extract === 'function');
}

/**
 * Converts a document the viewer shows (PDF, Word, spreadsheet, slides, EPUB, HTML, email) to a Markdown or plain
 * text file, using the same extraction core as the agent tools: in a worker, with its size and time limits, and
 * cancellable. The loss is shown first; the result goes through the Save dialog or opens as a new unsaved document.
 */
export class DocumentConverter {
    private service: ServiceLike | undefined;
    private failure: string | undefined;
    private confirm: LossConfirm = confirmWithDialog;
    private pick: ExportPicker | undefined;

    constructor(private readonly extensionUri: vscode.Uri, private readonly logger: Logger) {}

    /** Test hooks: the real-editor tests replace the dialogs. */
    readonly testing = {
        setConfirm: (confirm: LossConfirm | undefined): void => { this.confirm = confirm ?? confirmWithDialog; },
        setPicker: (pick: ExportPicker | undefined): void => { this.pick = pick; },
    };

    private start(): ServiceLike | undefined {
        if (this.service || this.failure) return this.service;
        if (typeof process === 'undefined' || !process.versions?.node || this.extensionUri.scheme !== 'file') {
            this.failure = UNAVAILABLE;
            return undefined;
        }
        try {
            const dist = vscode.Uri.joinPath(this.extensionUri, 'dist', 'extract');
            const load = require as (id: string) => Record<string, unknown>;
            const Service = findService(load(vscode.Uri.joinPath(dist, 'index.js').fsPath));
            if (!Service) throw new Error('The extraction bundle has no service.');
            this.service = new Service({ settings: limits, workerPath: vscode.Uri.joinPath(dist, 'worker.js').fsPath });
        } catch (error) {
            this.failure = error instanceof Error ? error.message : String(error);
            this.logger.warn(`The extraction service could not start: ${this.failure}`);
        }
        return this.service;
    }

    async convert(source: vscode.Uri, target: DocumentTarget, destination: DocumentDestination): Promise<ConvertOutcome> {
        const name = source.path.split('/').pop() ?? 'document';
        const ext = (name.split('.').pop() ?? '').toLowerCase();
        if (!isConvertibleDocument(ext)) return { type: 'convertFailed', message: 'This kind of file cannot be converted to text.' };
        const service = this.start();
        if (!service) return { type: 'convertFailed', message: this.failure ?? UNAVAILABLE };

        const label = target === 'md' ? 'Markdown' : 'plain text';
        if (!(await this.confirm(`Convert ${name} to ${label}?`, lossNotes(ext, target)))) return { type: 'convertCancelled' };

        let bytes: Uint8Array;
        try {
            const stat = await vscode.workspace.fs.stat(source);
            if (stat.size > readSettings().maxFileBytes) return { type: 'convertFailed', message: 'The file is larger than the size limit set in the settings.' };
            bytes = await vscode.workspace.fs.readFile(source);
        } catch (error) {
            return { type: 'convertFailed', message: `The file could not be read: ${error instanceof Error ? error.message : String(error)}` };
        }

        const result = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Converting ${name} to ${label}`, cancellable: true }, (_progress, token) => {
            const abort = new AbortController();
            token.onCancellationRequested(() => abort.abort());
            return service.extract(bytes, {}, { name, signal: abort.signal });
        });
        if (!result.ok) return result.error.code === 'cancelled' ? { type: 'convertCancelled' } : { type: 'convertFailed', message: result.error.message };

        const content = renderOutput(result.text, target);
        if (result.truncated) void vscode.window.showWarningMessage(`${name} is longer than the text limit, so the converted file is cut short.`);
        try {
            if (destination === 'open') {
                const document = await vscode.workspace.openTextDocument({ content, language: target === 'md' ? 'markdown' : 'plaintext' });
                await vscode.window.showTextDocument(document, { preview: false });
                return { type: 'convertDone', name: outputName(name, target), destination };
            }
            const saved = await saveExport(source, outputName(name, target), target, new TextEncoder().encode(content), this.pick);
            if (saved.type === 'exportFailed') return { type: 'convertFailed', message: saved.message };
            return saved.type === 'exportSaved' ? { type: 'convertDone', name: saved.name, destination } : { type: 'convertCancelled' };
        } catch (error) {
            return { type: 'convertFailed', message: `The converted file could not be written: ${error instanceof Error ? error.message : String(error)}` };
        }
    }

    async dispose(): Promise<void> {
        const service = this.service;
        this.service = undefined;
        await service?.dispose();
    }
}
