import * as vscode from 'vscode';
import { type Target, allowedScheme, findTarget, isFile, uriLike, workspaceFolderPaths } from './linkTargets';
import { extensionOf } from './formats';
import { findReferences } from './linkScan';
import { OPEN_PATH, parseOpenQuery } from './linkUri';
import { type Location, parseLocation, validateLocation } from './location';
import type { Logger } from './logger';
import { readSettings } from './settings';
import { ANY_VIEW_TYPE, type UltimateViewerProvider, VIEW_TYPE } from './viewerProvider';
import { documentKey } from './uriKey';

export const OPEN_AT_COMMAND = 'ultimateViewer.openAt';
const MAX_LINKS_PER_DOCUMENT = 100;
const EXISTENCE_CACHE_MS = 5000;
const EXISTENCE_CACHE_SIZE = 500;

/** What `ultimateViewer.openAt` accepts: a file (uri or path) and where to go in it (an object, or text such as "page=12" or "Sheet1!B7"). */
export interface OpenAtArgs {
    readonly uri?: unknown;
    readonly path?: unknown;
    readonly location?: unknown;
}

/** Extensions the viewer's custom editor is registered for, read from package.json so the list is never repeated in code. */
function supportedExtensions(context: vscode.ExtensionContext): ReadonlySet<string> {
    const manifest = context.extension.packageJSON as { contributes?: { customEditors?: Array<{ viewType: string; selector: Array<{ filenamePattern?: string }> }> } };
    const editor = manifest.contributes?.customEditors?.find((item) => item.viewType === VIEW_TYPE);
    const found = new Set<string>();
    for (const entry of editor?.selector ?? []) {
        const match = /^\*\.([a-z0-9]+)$/i.exec(entry.filenamePattern ?? '');
        if (match) found.add(match[1].toLowerCase());
    }
    return found;
}

/** Opens files at places on request: the command, the open link, links in text and terminals. */
export class CitationService implements vscode.Disposable {
    private readonly extensions: ReadonlySet<string>;
    private readonly existence = new Map<string, { at: number; ok: boolean }>();
    private confirmOutside: (uri: vscode.Uri) => Promise<boolean> = (uri) => this.askToOpen(uri);
    private readonly disposables: vscode.Disposable[] = [];

    constructor(context: vscode.ExtensionContext, private readonly provider: UltimateViewerProvider, private readonly logger: Logger) {
        this.extensions = supportedExtensions(context);
    }

    dispose(): void {
        this.disposables.forEach((item) => item.dispose());
    }

    /** Replaces the question asked before a file outside the workspace opens. Used only by the tests. */
    setConfirm(confirm: (uri: vscode.Uri) => Promise<boolean>): void {
        this.confirmOutside = confirm;
    }

    // ---- opening ----------------------------------------------------------------------------

    private async askToOpen(uri: vscode.Uri): Promise<boolean> {
        const open = vscode.l10n.t('Open');
        const shown = uri.scheme === 'file' ? uri.fsPath : uri.toString(true);
        const answer = await vscode.window.showInformationMessage(vscode.l10n.t('A link asks Ultimate Viewer to open {0}, which is outside your workspace. Open it?', shown), open);
        return answer === open;
    }

    private isOpenAlready(uri: vscode.Uri): boolean {
        const key = documentKey(uri);
        return vscode.window.tabGroups.all.some((group) => group.tabs.some((tab) => {
            const input = tab.input as { uri?: vscode.Uri } | undefined;
            return input?.uri !== undefined && documentKey(input.uri) === key;
        }));
    }

    /** True when the file is open in an editor that is not this viewer, so the viewer opens beside it instead of replacing it. */
    private isOpenInOtherEditor(uri: vscode.Uri): boolean {
        const key = documentKey(uri);
        return vscode.window.tabGroups.all.some((group) => group.tabs.some((tab) => {
            const input = tab.input;
            if (input instanceof vscode.TabInputText) return documentKey(input.uri) === key;
            if (input instanceof vscode.TabInputCustom) return documentKey(input.uri) === key && input.viewType !== VIEW_TYPE && input.viewType !== ANY_VIEW_TYPE;
            return false;
        }));
    }

    private async openInViewer(uri: vscode.Uri): Promise<void> {
        const viewType = this.extensions.has(extensionOf(uri.path.split('/').pop() ?? '')) ? VIEW_TYPE : ANY_VIEW_TYPE;
        const options = this.isOpenInOtherEditor(uri) ? { viewColumn: vscode.ViewColumn.Beside, preview: false } : { preview: false };
        await vscode.commands.executeCommand('vscode.openWith', uri, viewType, options);
    }

    private warn(message: string): void {
        void vscode.window.showWarningMessage(message);
    }

    /** Opens a resolved target at a place, asking first when it is outside the workspace and not already open. Resolves true when the viewer got there. */
    private async openTarget(target: Target, location: Location | null): Promise<boolean> {
        if (target.outside && !this.isOpenAlready(target.uri)) {
            if (!(await this.confirmOutside(target.uri))) {
                this.logger.info('The person declined to open a file outside the workspace.');
                return false;
            }
        }
        try {
            const ok = await this.provider.openAt(target.uri, location, (uri) => this.openInViewer(uri));
            if (!ok && location) this.logger.info('The viewer opened the file but could not go to the place.');
            return ok;
        } catch (error) {
            this.logger.error('Could not open the file at the place.', error);
            this.warn(vscode.l10n.t('Could not open the file: {0}', error instanceof Error ? error.message : String(error)));
            return false;
        }
    }

    private parseLocationArg(value: unknown): Location | null | 'invalid' {
        if (value === undefined || value === null) return null;
        if (typeof value === 'string') {
            const parsed = parseLocation(value);
            return parsed.ok ? parsed.location : 'invalid';
        }
        return validateLocation(value) ?? 'invalid';
    }

    /** The command: { uri | path, location }. Validates everything, never throws, resolves true when the viewer got to the place. */
    async openAt(args: unknown): Promise<boolean> {
        if (typeof args !== 'object' || args === null) return this.openFromPrompt();
        const { uri, path, location: rawLocation } = args as OpenAtArgs;
        const location = this.parseLocationArg(rawLocation);
        if (location === 'invalid') {
            this.warn(vscode.l10n.t('That place in the file is not valid.'));
            return false;
        }
        let requested: string | undefined;
        if (typeof path === 'string') {
            requested = path;
        } else if (uri instanceof vscode.Uri || typeof uri === 'string') {
            const parsed = uri instanceof vscode.Uri ? uri : parseUriStrict(uri);
            if (!parsed || !allowedScheme(parsed.scheme)) {
                this.warn(vscode.l10n.t('Ultimate Viewer only opens files on this computer or in your workspace.'));
                return false;
            }
            requested = parsed.scheme === 'file' ? parsed.fsPath : parsed.path;
        }
        if (requested === undefined) {
            this.warn(vscode.l10n.t('The link has no file.'));
            return false;
        }
        const found = await findTarget(requested, undefined);
        if (!found.ok) {
            this.warn(found.reason === 'missing' ? vscode.l10n.t('Could not find that file.') : vscode.l10n.t('That file path is not valid.'));
            return false;
        }
        return this.openTarget(found.target, location);
    }

    /** From the command palette: asks for a path and a place. */
    private async openFromPrompt(): Promise<boolean> {
        const path = await vscode.window.showInputBox({
            title: vscode.l10n.t('Open a file at a place'),
            prompt: vscode.l10n.t('File path, relative to the workspace or absolute'),
            ignoreFocusOut: true,
            validateInput: (value) => (value.trim().length === 0 || value.length > 1024 ? vscode.l10n.t('Enter a file path.') : undefined),
        });
        if (path === undefined) return false;
        const place = await vscode.window.showInputBox({
            title: vscode.l10n.t('Open a file at a place'),
            prompt: vscode.l10n.t('Place, for example page=12, Sheet1!B7, L40, slide=3, heading=Roadmap, offset=0x1F40 (leave empty to just open)'),
            ignoreFocusOut: true,
            validateInput: (value) => {
                if (value.trim().length === 0) return undefined;
                const parsed = parseLocation(value.trim());
                return parsed.ok ? undefined : vscode.l10n.t('That place is not valid. Examples: page=12, Sheet1!B7, L40, slide=3.');
            },
        });
        if (place === undefined) return false;
        return this.openAt({ path: path.trim(), location: place.trim().length === 0 ? undefined : place.trim() });
    }

    // ---- the open link ----------------------------------------------------------------------

    /** Handles <scheme>://haorgrix.ultimate-viewer/open?file=<path>&<place>. The query reaches us percent-decoded once. */
    async handleUri(uri: vscode.Uri): Promise<boolean> {
        if (!readSettings().linksEnabled) {
            void vscode.window.showInformationMessage(vscode.l10n.t('Links to places in files are turned off. Turn them on with the setting ultimateViewer.links.enabled.'));
            return false;
        }
        if (uri.path !== OPEN_PATH) {
            this.warn(vscode.l10n.t('That Ultimate Viewer link is not recognised.'));
            return false;
        }
        const request = parseOpenQuery(uri.query);
        if (!request.ok) {
            this.logger.warn(`Refused an open link: ${request.error}`);
            this.warn(vscode.l10n.t('That Ultimate Viewer link could not be read.'));
            return false;
        }
        const found = await findTarget(request.file);
        if (!found.ok) {
            this.warn(found.reason === 'missing' ? vscode.l10n.t('Could not find that file.') : vscode.l10n.t('That file path is not valid.'));
            return false;
        }
        return this.openTarget(found.target, request.location);
    }

    // ---- links in text and terminals ---------------------------------------------------------

    private async exists(uri: vscode.Uri): Promise<boolean> {
        const key = uri.toString();
        const cached = this.existence.get(key);
        const now = Date.now();
        if (cached && now - cached.at < EXISTENCE_CACHE_MS) return cached.ok;
        const ok = await isFile(uri);
        if (this.existence.size >= EXISTENCE_CACHE_SIZE) this.existence.clear();
        this.existence.set(key, { at: now, ok });
        return ok;
    }

    private async linksIn(text: string, baseDir: vscode.Uri | undefined): Promise<Array<{ start: number; length: number; target: Target; location: Location; label: string }>> {
        const result: Array<{ start: number; length: number; target: Target; location: Location; label: string }> = [];
        for (const reference of findReferences(text, this.extensions, MAX_LINKS_PER_DOCUMENT)) {
            const found = await findTarget(reference.path, baseDir);
            if (found.ok && (await this.exists(found.target.uri))) {
                result.push({ start: reference.start, length: reference.end - reference.start, target: found.target, location: reference.location, label: text.slice(reference.start, reference.end) });
            }
        }
        return result;
    }

    private commandUri(target: Target, location: Location): vscode.Uri {
        return vscode.Uri.parse(`command:${OPEN_AT_COMMAND}?${encodeURIComponent(JSON.stringify([{ uri: target.uri.toString(), location }]))}`);
    }

    register(): void {
        this.disposables.push(
            vscode.commands.registerCommand(OPEN_AT_COMMAND, (args?: unknown) => this.openAt(args)),
            vscode.window.registerUriHandler({ handleUri: (uri) => { void this.handleUri(uri); } }),
            vscode.languages.registerDocumentLinkProvider([{ language: 'markdown' }, { language: 'plaintext' }, { language: 'log' }], {
                provideDocumentLinks: async (document, token) => {
                    if (!readSettings().linksEnabled) return [];
                    const links: vscode.DocumentLink[] = [];
                    const base = vscode.Uri.joinPath(document.uri, '..');
                    for (let line = 0; line < document.lineCount && links.length < MAX_LINKS_PER_DOCUMENT; line++) {
                        if (token.isCancellationRequested) return links;
                        const text = document.lineAt(line).text;
                        if (!text.includes('.')) continue;
                        for (const found of await this.linksIn(text, base)) {
                            const link = new vscode.DocumentLink(new vscode.Range(line, found.start, line, found.start + found.length), this.commandUri(found.target, found.location));
                            link.tooltip = vscode.l10n.t('Open in Ultimate Viewer at this place');
                            links.push(link);
                        }
                    }
                    return links;
                },
            }),
            vscode.window.registerTerminalLinkProvider({
                provideTerminalLinks: async (terminalContext) => {
                    if (!readSettings().linksEnabled) return [];
                    const found = await this.linksIn(terminalContext.line, undefined);
                    return found.map((item) => ({
                        startIndex: item.start,
                        length: item.length,
                        tooltip: vscode.l10n.t('Open in Ultimate Viewer at this place'),
                        data: { uri: item.target.uri.toString(), location: item.location },
                    }));
                },
                handleTerminalLink: (link) => { void this.openAt((link as vscode.TerminalLink & { data: unknown }).data); },
            }),
            vscode.commands.registerCommand('ultimateViewer.copyLink', async () => {
                if (!(await this.provider.requestCopyLink())) void vscode.window.showInformationMessage(vscode.l10n.t('Open a file in Ultimate Viewer first.'));
            })
        );
    }

    /** What the tests may call: the same code paths the editor uses, without going through the operating system. */
    readonly testing = {
        handleUri: (uri: vscode.Uri): Promise<boolean> => this.handleUri(uri),
        openAt: (args: unknown): Promise<boolean> => this.openAt(args),
        setConfirm: (confirm: (uri: vscode.Uri) => Promise<boolean>): void => this.setConfirm(confirm),
        linksIn: async (text: string, baseDir?: vscode.Uri): Promise<Array<{ text: string; path: string; location: Location }>> =>
            (await this.linksIn(text, baseDir)).map((item) => ({ text: item.label, path: item.target.uri.path, location: item.location })),
        workspacePaths: (): string[] => workspaceFolderPaths().map((folder) => folder.path),
        uriLike,
    };
}

function parseUriStrict(text: string): vscode.Uri | undefined {
    try {
        return vscode.Uri.parse(text, true);
    } catch {
        return undefined;
    }
}
