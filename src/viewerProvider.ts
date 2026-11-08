import * as vscode from 'vscode';
import { toBase64 } from './encoding';
import { buildWebviewHtml } from './html';
import { LOSSY_EXTENSIONS, MAX_PDF_EDIT_BYTES, canStream, extensionOf, isEditable } from './formats';
import { Logger } from './logger';
import { parseWebviewMessage } from './messages';
import { SaveCoordinator } from './saveCoordinator';
import { readSettings } from './settings';

export const VIEW_TYPE = 'ultimateViewer.preview';
/** Offered for any file through "Reopen With"; never the default. */
export const ANY_VIEW_TYPE = 'ultimateViewer.any';
export const VIEW_TYPES: readonly string[] = [VIEW_TYPE, ANY_VIEW_TYPE];

/** How a document reaches the webview. */
export interface DeliveryPlan {
    /** True when the webview reads the file itself from a URL instead of receiving bytes. */
    readonly streamed: boolean;
    /** Set when editing is enabled in the settings but this file is too large to edit. */
    readonly editBlocked: 'too-large' | null;
    /** The size above which a PDF opens read-only, in megabytes. */
    readonly editLimitMb: number;
}

export interface RenderResult {
    readonly uri: vscode.Uri;
    readonly ok: boolean;
    readonly message?: string;
}

class ViewerDocument implements vscode.CustomDocument {
    constructor(
        readonly uri: vscode.Uri,
        /** Set when VS Code restores unsaved edits after a restart or crash. */
        readonly restoredFrom: vscode.Uri | undefined
    ) {}

    dispose(): void {}
}

export class UltimateViewerProvider implements vscode.CustomEditorProvider<ViewerDocument> {
    static register(context: vscode.ExtensionContext, logger: Logger): { disposable: vscode.Disposable; provider: UltimateViewerProvider } {
        const provider = new UltimateViewerProvider(context, logger);
        const options = {
            // Hidden tabs keep their state only for formats that hold edits in the page.
            webviewOptions: { retainContextWhenHidden: true },
            supportsMultipleEditorsPerDocument: false,
        };
        const disposable = vscode.Disposable.from(
            ...VIEW_TYPES.map((viewType) => vscode.window.registerCustomEditorProvider(viewType, provider, options)),
        );
        return { disposable, provider };
    }

    private readonly _onDidChangeCustomDocument =
        new vscode.EventEmitter<vscode.CustomDocumentEditEvent<ViewerDocument>>();
    readonly onDidChangeCustomDocument = this._onDidChangeCustomDocument.event;

    private readonly _onDidRender = new vscode.EventEmitter<RenderResult>();
    /** Fires when a viewer finished (or failed) rendering its document. Used by the tests. */
    readonly onDidRender = this._onDidRender.event;

    private readonly panels = new Map<string, vscode.WebviewPanel>();
    private readonly saves = new SaveCoordinator();

    private constructor(
        private readonly context: vscode.ExtensionContext,
        private readonly logger: Logger
    ) {}

    async openCustomDocument(
        uri: vscode.Uri,
        openContext: vscode.CustomDocumentOpenContext
    ): Promise<ViewerDocument> {
        const restored = openContext.backupId ? vscode.Uri.parse(openContext.backupId) : undefined;
        return new ViewerDocument(uri, restored);
    }

    async resolveCustomEditor(document: ViewerDocument, panel: vscode.WebviewPanel): Promise<void> {
        const key = document.uri.toString();
        const fileName = document.uri.path.split('/').pop() ?? document.uri.path;
        const extension = extensionOf(fileName);
        const { streamed } = await this.planDelivery(document, extension);

        this.panels.set(key, panel);
        panel.onDidDispose(() => {
            this.panels.delete(key);
            this.saves.cancel(key, 'The viewer was closed before the save finished.');
        });

        // Scripts and styles come from the extension only. The document's own folder is
        // exposed only for streamed media; other formats are sent as bytes, so sibling
        // files next to the document stay out of reach of the webview.
        panel.webview.options = {
            enableScripts: true,
            localResourceRoots: [
                vscode.Uri.joinPath(this.context.extensionUri, 'src', 'webview'),
                ...(streamed ? [vscode.Uri.joinPath(document.uri, '..')] : []),
            ],
        };
        panel.webview.html = await buildWebviewHtml(this.context.extensionUri, panel.webview, extension);

        panel.webview.onDidReceiveMessage(async (raw: unknown) => {
            const settings = readSettings();
            const message = parseWebviewMessage(raw, settings.maxFileBytes);
            if (!message) {
                this.logger.warn(`Dropped an invalid webview message for ${fileName}.`);
                return;
            }
            switch (message.type) {
                case 'ready':
                    await this.sendInit(panel, document, fileName, extension, streamed);
                    break;
                case 'contentChanged':
                    this.fireEdit(document, panel);
                    break;
                case 'saveRequested':
                    await vscode.commands.executeCommand('workbench.action.files.save');
                    break;
                case 'save':
                    if (!this.saves.deliver(key, message.data)) {
                        this.logger.warn(`Ignored an unrequested save payload for ${fileName}.`);
                    }
                    break;
                case 'log':
                    if (message.level === 'warn') this.logger.warn(`[webview] ${message.message}`); else this.logger.error(`[webview] ${message.message}`);
                    break;
                case 'openAsText':
                    await vscode.commands.executeCommand('ultimateViewer.openAsText', document.uri);
                    break;
                case 'openExternal':
                    await vscode.env.openExternal(document.uri);
                    break;
                case 'reveal':
                    await vscode.commands.executeCommand('revealFileInOS', document.uri);
                    break;
                case 'openLink':
                    await vscode.env.openExternal(vscode.Uri.parse(message.url));
                    break;
                case 'rendered':
                    this._onDidRender.fire({ uri: document.uri, ok: true });
                    break;
                case 'renderFailed':
                    this.logger.error(`${fileName} failed to render: ${message.message}`);
                    this._onDidRender.fire({ uri: document.uri, ok: false, message: message.message });
                    break;
                case 'error':
                    this.logger.error(`${fileName}: ${message.message}`);
                    void vscode.window.showErrorMessage(message.message);
                    break;
            }
        });
    }

    async saveCustomDocument(document: ViewerDocument): Promise<void> {
        await this.writeFromWebview(document, document.uri, true);
    }

    async saveCustomDocumentAs(document: ViewerDocument, destination: vscode.Uri): Promise<void> {
        await this.writeFromWebview(document, destination, false);
    }

    async revertCustomDocument(document: ViewerDocument): Promise<void> {
        const panel = this.panels.get(document.uri.toString());
        if (!panel) return;
        const fileName = document.uri.path.split('/').pop() ?? document.uri.path;
        const extension = extensionOf(fileName);
        const { streamed } = await this.planDelivery(document, extension, true);
        await this.sendInit(panel, document, fileName, extension, streamed, true);
    }

    /**
     * PDFs stream from disk, except when they can be annotated: those are sent as bytes, so a restored backup
     * (hot exit) can carry the edits and the webview knows the size. A PDF too large to edit streams, read-only.
     */
    private async planDelivery(document: ViewerDocument, extension: string, forceOriginal = false): Promise<DeliveryPlan> {
        const settings = readSettings();
        const editLimit = Math.min(MAX_PDF_EDIT_BYTES, settings.maxFileBytes);
        const plan = { editLimitMb: Math.max(1, Math.round(editLimit / (1024 * 1024))) };
        const streamable = canStream(extension, document.uri.scheme);
        if (extension !== 'pdf' || !isEditable(extension, settings)) return { ...plan, streamed: streamable, editBlocked: null };
        const source = !forceOriginal && document.restoredFrom ? document.restoredFrom : document.uri;
        try {
            const stat = await vscode.workspace.fs.stat(source);
            if (stat.size > editLimit) {
                return { ...plan, streamed: streamable, editBlocked: 'too-large' };
            }
            return { ...plan, streamed: false, editBlocked: null };
        } catch (error) {
            this.logger.warn(`Could not read the size of ${document.uri.toString()}: ${String(error)}`);
            return { ...plan, streamed: streamable, editBlocked: null };
        }
    }

    async backupCustomDocument(
        document: ViewerDocument,
        context: vscode.CustomDocumentBackupContext
    ): Promise<vscode.CustomDocumentBackup> {
        const bytes = await this.requestBytes(document);
        await vscode.workspace.fs.writeFile(context.destination, bytes);
        return {
            id: context.destination.toString(),
            delete: async () => {
                try {
                    await vscode.workspace.fs.delete(context.destination);
                } catch (error) {
                    this.logger.warn(`Could not remove backup ${context.destination.toString()}: ${String(error)}`);
                }
            },
        };
    }

    private fireEdit(document: ViewerDocument, panel: vscode.WebviewPanel): void {
        this._onDidChangeCustomDocument.fire({
            document,
            label: 'Edit',
            undo: async () => { await panel.webview.postMessage({ type: 'undo' }); },
            redo: async () => { await panel.webview.postMessage({ type: 'redo' }); },
        });
    }

    private requestBytes(document: ViewerDocument): Promise<Uint8Array> {
        const key = document.uri.toString();
        const panel = this.panels.get(key);
        if (!panel) return Promise.reject(new Error('The viewer for this document is not open.'));
        return this.saves.request(key, () => { void panel.webview.postMessage({ type: 'requestSave' }); });
    }

    private async writeFromWebview(document: ViewerDocument, target: vscode.Uri, inPlace: boolean): Promise<void> {
        const extension = extensionOf(document.uri.path);
        const settings = readSettings();

        if (!isEditable(extension, settings)) {
            throw new Error(vscode.l10n.t('Saving {0} files is not enabled. Check the Ultimate Viewer settings.', extension || '?'));
        }
        if (inPlace && settings.confirmLossySave && LOSSY_EXTENSIONS.has(extension)) {
            const proceed = await this.confirmLossySave(extension);
            if (!proceed) throw new Error(vscode.l10n.t('Save cancelled.'));
        }

        const bytes = await this.requestBytes(document);
        await vscode.workspace.fs.writeFile(target, bytes);
        this.logger.info(`Saved ${bytes.byteLength} bytes to ${target.toString()}`);
    }

    private async confirmLossySave(extension: string): Promise<boolean> {
        const what = extension === 'docx'
            ? vscode.l10n.t('Word documents are rebuilt from the visible content. Headers, footers, tracked changes and some styles can be lost.')
            : vscode.l10n.t('Workbooks are rewritten by the viewer. Charts, pivot tables, macros and some conditional formats can be lost.');
        const saveLabel = vscode.l10n.t('Save');
        const copyLabel = vscode.l10n.t('Save As Copy');
        const choice = await vscode.window.showWarningMessage(
            vscode.l10n.t('Save over the original {0} file? {1}', extension.toUpperCase(), what),
            { modal: true },
            saveLabel,
            copyLabel
        );
        if (choice === copyLabel) {
            void vscode.commands.executeCommand('workbench.action.files.saveAs');
            return false;
        }
        return choice === saveLabel;
    }

    private async sendInit(
        panel: vscode.WebviewPanel,
        document: ViewerDocument,
        fileName: string,
        extension: string,
        streamed: boolean,
        forceOriginal = false
    ): Promise<void> {
        const settings = readSettings();
        const plan = await this.planDelivery(document, extension, forceOriginal);
        const payload: Record<string, unknown> = {
            type: 'init',
            fileName,
            fileExtension: extension,
            readOnly: !isEditable(extension, settings) || plan.editBlocked !== null,
            editBlocked: plan.editBlocked,
            editLimitMb: plan.editLimitMb,
            language: vscode.env.language,
            pageAppearance: settings.pageAppearance,
        };

        if (streamed) {
            payload.resourceUri = panel.webview.asWebviewUri(document.uri).toString();
            await panel.webview.postMessage(payload);
            return;
        }

        const source = !forceOriginal && document.restoredFrom ? document.restoredFrom : document.uri;
        try {
            const stat = await vscode.workspace.fs.stat(source);
            if (stat.size > settings.maxFileBytes) {
                const limit = Math.round(settings.maxFileBytes / (1024 * 1024));
                const message = vscode.l10n.t('{0} is {1} MB, above the {2} MB limit. Raise "ultimateViewer.maxFileSizeMB" to open it.', fileName, (stat.size / (1024 * 1024)).toFixed(1), limit);
                this.logger.warn(message);
                await panel.webview.postMessage({ type: 'loadError', message });
                return;
            }
            const bytes = await vscode.workspace.fs.readFile(source);
            // Base64 is the one encoding every VS Code based host delivers intact.
            payload.fileBase64 = toBase64(bytes);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.logger.error(`Failed to read ${fileName}:`, error);
            await panel.webview.postMessage({ type: 'loadError', message });
            return;
        }

        await panel.webview.postMessage(payload);
        if (!forceOriginal && document.restoredFrom) this.fireEdit(document, panel);
    }
}
