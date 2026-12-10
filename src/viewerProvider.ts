import * as vscode from 'vscode';
import { chunkedInitMessages, fitsSingleInit } from './chunking';
import { toBase64 } from './encoding';
import { saveExport, type ExportPicker } from './exportFile';
import { saveVideoCut } from './videoCut';
import { MediaSources, type MediaSourcePicker } from './mediaSources';
import { pickFileToAdd, type AddFilePicker } from './pickFileToAdd';
import { DocumentConverter, type ConvertOutcome } from './convertDocument';
import { type ExtractOutcome, type ExtractUi, defaultExtractUi, extractArchive, extractRefused } from './archiveExtract';
import { readPdfViewSettings } from './pdfSettings';
import { writeLocalOrRemote } from './writeTarget';
import { statStamp, watchDocument } from './documentWatcher';
import { buildWebviewHtml } from './html';
import { LOSSY_EXTENSIONS, MAX_PDF_EDIT_BYTES, STREAMED_EXTENSIONS, canEditAsCopy, canHexEdit, canStream, extensionOf, isEditable } from './formats';
import { type FileStamp, decideAutoRefresh, sameStamp } from './liveRefresh';
import { Logger } from './logger';
import { parseWebviewMessage, UPDATED_ON_DISK_MESSAGE } from './messages';
import { PendingBytes } from './pendingBytes';
import { printDocument, PrintOutcome } from './printFile';
import { UpdateGuard } from './updateGuard';
import { documentKey } from './uriKey';
import { GoToCoordinator } from './goToCoordinator';
import { type Location, parseLocation } from './location';
import { copyPlaceLink } from './copyLink';
import { sanitizeAppName } from './appName';
import { SaveCoordinator } from './saveCoordinator';
import { readSettings } from './settings';
import { AiBridge } from './ai/bridge';
import { SNIFF_BYTES, sensitivePathReason, startsPrivateKeyBlock } from './agent/sensitiveFiles';
import { describeReadError } from './readError';
import { WorkerExtractPort } from './review/extractBridge';
import { ReviewController, type ReviewHost } from './review/reviewController';

export const VIEW_TYPE = 'ultimateViewer.preview';
/** Offered for any file through "Reopen With"; never the default. */
export const ANY_VIEW_TYPE = 'ultimateViewer.any';
/** The text and code engine; offered on request for text, code and configuration files (priority "option"). */
export const TEXT_VIEW_TYPE = 'ultimateViewer.text';
/** The HTML preview: .html and .htm open in FileGrix by default, because the preview is the point of opening them. */
export const HTML_VIEW_TYPE = 'ultimateViewer.html';
export const VIEW_TYPES: readonly string[] = [VIEW_TYPE, ANY_VIEW_TYPE, TEXT_VIEW_TYPE, HTML_VIEW_TYPE];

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
    /** Latest edited bytes, kept so a hidden (destroyed) webview can be rebuilt with its edits. */
    readonly pending: PendingBytes;
    /** Scroll, zoom, page and selection last reported by the webview. */
    state: Record<string, unknown> | undefined;
    /** True once the restored-backup edit was announced to VS Code, so a rebuilt webview does not announce it twice. */
    restoreAnnounced = false;
    /** True while the user is looking at this file in the hex view, so a rebuilt webview opens it there again. */
    hexMode = false;
    /** Size and mtime of the file when this viewer last loaded it from disk or saved it. Unknown for a restored backup. */
    diskStamp: FileStamp | undefined;
    /** The changed-on-disk stamp the page was already told about, so one change shows one banner. */
    notifiedStamp: FileStamp | undefined;
    /** True while the file is gone from disk and the page shows the "deleted or moved" banner. */
    missing = false;
    /** True when the last load from disk brought content that differs from what the viewer showed before. */
    reviewChanged = false;

    constructor(
        readonly uri: vscode.Uri,
        /** Set when VS Code restores unsaved edits after a restart or crash. Cleared on save and revert. */
        public restoredFrom: vscode.Uri | undefined,
        fetch: () => Promise<Uint8Array>,
        onError: (error: Error) => void,
        private readonly release: () => void
    ) {
        this.pending = new PendingBytes(fetch, onError);
    }

    dispose(): void {
        this.pending.dispose();
        this.release();
    }
}

export class UltimateViewerProvider implements vscode.CustomEditorProvider<ViewerDocument> {
    static register(context: vscode.ExtensionContext, logger: Logger): { disposable: vscode.Disposable; provider: UltimateViewerProvider } {
        const provider = new UltimateViewerProvider(context, logger);
        const options = {
            // Hidden tabs are destroyed to free memory. The host caches edited bytes and the view
            // state (scroll, zoom, page, selection) and replays them in init when the tab returns.
            webviewOptions: { retainContextWhenHidden: false },
            supportsMultipleEditorsPerDocument: false,
        };
        // One adapter per view type, each with its own edit event. A shared event would also reach the
        // registration that does not own the document, and VS Code logs "No custom document found".
        const disposable = vscode.Disposable.from(
            ...VIEW_TYPES.map((viewType) => vscode.window.registerCustomEditorProvider(viewType, provider.adapterFor(viewType), options)),
        );
        return { disposable, provider };
    }

    /** Tells every open viewer the current Bengali font choice, so a change in settings applies without reloading anything. */
    async broadcastContentFont(): Promise<void> {
        const value = readSettings().contentFont;
        await Promise.all(Array.from(this.panels.values()).map(async (panel) => {
            try {
                if (await panel.webview.postMessage({ type: 'contentFont', value })) {
                    this.contentFontSent += 1;
                    this.contentFontLast = value;
                }
            } catch (error) {
                if (!(error instanceof Error && /disposed/i.test(error.message))) this.logger.warn(`Could not send the Bengali font setting: ${error instanceof Error ? error.message : String(error)}`);
            }
        }));
    }

    /** Asks the viewer the person is looking at to print its file. Returns false when no viewer is in front. */
    async requestPrint(): Promise<boolean> {
        const panel = Array.from(this.panels.values()).find((candidate) => candidate.active);
        if (!panel) return false;
        return panel.webview.postMessage({ type: 'print' });
    }

    /** Converts the document in the viewer in front to Markdown or plain text. Returns undefined when no viewer is in front. */
    async convertActive(target: 'md' | 'txt', destination: 'save' | 'open'): Promise<ConvertOutcome | undefined> {
        for (const [key, panel] of this.panels) {
            if (!panel.active) continue;
            const document = this.documents.get(key);
            return document ? this.runConvert(document.uri, panel, target, destination) : undefined;
        }
        return undefined;
    }

    private async runConvert(uri: vscode.Uri, panel: vscode.WebviewPanel, target: 'md' | 'txt', destination: 'save' | 'open'): Promise<ConvertOutcome> {
        const outcome = await this.converter.convert(uri, target, destination);
        if (outcome.type === 'convertFailed') {
            this.logger.error(`${uri.path.split('/').pop() ?? uri.path}: conversion failed: ${outcome.message}`);
            void vscode.window.showErrorMessage(`Conversion failed: ${outcome.message}`);
        }
        await panel.webview.postMessage(outcome);
        return outcome;
    }

    /** Asks the viewer in front to open its Ask AI toolbar for the current selection. Returns false when no viewer is in front. */
    async requestAskAi(): Promise<boolean> {
        const panel = Array.from(this.panels.values()).find((candidate) => candidate.active);
        if (!panel) return false;
        return panel.webview.postMessage({ type: 'askAiOpen' });
    }

    /** Reloads the viewer the person is looking at from disk (asking first when it has unsaved edits). Returns false when no viewer is in front. */
    async requestRefresh(): Promise<boolean> {
        for (const [key, panel] of this.panels) {
            if (!panel.active) continue;
            await this.refreshers.get(key)?.(false);
            return true;
        }
        return false;
    }

    /** Files the "Open as Hex" command is about to open, by URI. The next document created for one starts in the hex view. */
    private readonly hexRequests = new Set<string>();
    private readonly editEmitters = new Map<string, vscode.EventEmitter<vscode.CustomDocumentEditEvent<ViewerDocument>>>();
    private readonly viewTypes = new Map<string, string>();
    private readonly _onDidChangeCustomDocument =
        new vscode.EventEmitter<vscode.CustomDocumentEditEvent<ViewerDocument>>();
    readonly onDidChangeCustomDocument = this._onDidChangeCustomDocument.event;

    /** The provider VS Code sees for one view type: shared behaviour, its own edit event. */
    adapterFor(viewType: string): vscode.CustomEditorProvider<ViewerDocument> {
        const emitter = new vscode.EventEmitter<vscode.CustomDocumentEditEvent<ViewerDocument>>();
        this.editEmitters.set(viewType, emitter);
        return {
            onDidChangeCustomDocument: emitter.event,
            openCustomDocument: (uri, openContext) => this.openCustomDocument(uri, openContext),
            resolveCustomEditor: (document, panel) => this.resolveFor(document, panel, viewType),
            saveCustomDocument: (document) => this.saveCustomDocument(document),
            saveCustomDocumentAs: (document, destination) => this.saveCustomDocumentAs(document, destination),
            revertCustomDocument: (document) => this.revertCustomDocument(document),
            backupCustomDocument: (document, context) => this.backupCustomDocument(document, context),
        };
    }

    private readonly _onDidRender = new vscode.EventEmitter<RenderResult>();
    /** Fires when a viewer finished (or failed) rendering its document. Used by the tests. */
    readonly onDidRender = this._onDidRender.event;

    private readonly panels = new Map<string, vscode.WebviewPanel>();
    /** Finds AI agents and hands selections to them (see src/ai). */
    readonly ai: AiBridge;
    private readonly saves = new SaveCoordinator();
    private readonly streamedDocuments = new Map<string, boolean>();
    private initId = 0;
    private readonly handlers = new Map<string, (raw: unknown) => Promise<void>>();
    private readonly initFromCache = new Map<string, boolean>();
    private readonly refreshers = new Map<string, (discard: boolean) => Promise<void>>();
    private readonly reloads = new Map<string, { size: number; count: number }>();
    private readonly goTo = new GoToCoordinator();
    private readonly navigateEvents = new vscode.EventEmitter<{ uri: vscode.Uri; ok: boolean; place?: Location }>();

    /**
     * Hooks for the real-editor tests, which cannot click inside a webview. They go through the
     * same validation and handlers as a message from the page.
     */
    private readonly printEvents = new vscode.EventEmitter<{ uri: vscode.Uri; outcome: PrintOutcome | { type: 'printFailed'; message: string } }>();
    private extractUi: ExtractUi = defaultExtractUi;
    private readonly extractEvents = new vscode.EventEmitter<{ uri: vscode.Uri; outcome: ExtractOutcome }>();
    readonly testing = {
        /** Answers the extraction questions (where to save, merge or replace) without dialogs; undefined restores the real ones. */
        setExtractUi: (ui: ExtractUi | undefined): void => { this.extractUi = ui ?? defaultExtractUi; },
        /** Fires with what the host did after each extraction request. */
        onDidExtract: this.extractEvents.event,
        dispatch: async (uri: vscode.Uri, message: unknown): Promise<void> => { await this.handlers.get(documentKey(uri))?.(message); },
        pendingBytes: (uri: vscode.Uri): Uint8Array | undefined => this.documents.get(documentKey(uri))?.pending.bytes,
        flushPending: async (uri: vscode.Uri): Promise<void> => { await this.documents.get(documentKey(uri))?.pending.flush(); },
        lastInitUsedCache: (uri: vscode.Uri): boolean | undefined => this.initFromCache.get(documentKey(uri)),
        /** Fires with what the host did after each print request, and the path of the temporary copy when one was written. */
        onDidPrint: this.printEvents.event,
        /** How many live reloads the viewer made for this file, and the size of the bytes of the last one. */
        /** How many viewers received a Bengali font choice, and the last choice sent. */
        contentFontSent: (): { count: number; last: string | undefined } => ({ count: this.contentFontSent, last: this.contentFontLast }),
        reloads: (uri: vscode.Uri): { size: number; count: number } | undefined => this.reloads.get(documentKey(uri)),
        /** Fires when a viewer answered a request to go to a place: whether it got there and the place it reports it is at. */
        onDidNavigate: this.navigateEvents.event,
        /** Replaces the Save dialog of exports (undefined puts the real dialog back), so a test can pick the target file. */
        setExportPicker: (picker: ExportPicker | undefined): void => { this.exportPicker = picker; },
        setAddFilePicker: (picker: AddFilePicker | undefined): void => { this.addFilePicker = picker; },
        /** Replaces the Open dialog of "add a clip" and "use sound from another file" (undefined puts the real dialog back). */
        /** The files added to the cut of this video, so a test can add one without a dialog and read the token the page would hold. */
        mediaSources: (uri: vscode.Uri): MediaSources => this.mediaSourcesFor(documentKey(uri)),
        setMediaSourcePicker: (picker: MediaSourcePicker | undefined): void => { this.mediaSourcePicker = picker; },
        /** Answers the "changed on disk, overwrite?" question without a dialog; undefined puts the real dialog back. */
        setOverwriteConfirm: (confirm: ((fileName: string) => Promise<boolean>) | undefined): void => { this.overwriteConfirm = confirm; },
        /** Runs the same in-place save as the Save command, for a document that has a viewer. */
        save: async (uri: vscode.Uri): Promise<void> => {
            const document = this.documents.get(documentKey(uri));
            if (!document) throw new Error('No viewer is open for this file.');
            await this.saveCustomDocument(document);
        },
        /** How many documents the host currently has a viewer panel for, whatever the fragments of the URIs that opened them. */
        openPanels: (): number => this.panels.size,
        /** The last review state posted to the page of this file, the event that fires with each one, and the kept versions. */
        review: {
            last: (uri: vscode.Uri) => this.review.last(uri),
            onDidPublish: (listener: (event: { uri: vscode.Uri; state: unknown }) => void): vscode.Disposable => this.review.onDidPublish(listener),
            setConfirm: (confirm: ((text: string, action: string) => Promise<boolean>) | undefined): void => this.review.setConfirm(confirm),
            kept: (uri: vscode.Uri, slot: 'previous' | 'saved' | 'current' | 'undo'): Uint8Array | undefined => this.review.baselineBytes(uri, slot),
        },
    };
    private exportPicker: ExportPicker | undefined;
    private mediaSourcePicker: MediaSourcePicker | undefined;
    private readonly mediaSources = new Map<string, MediaSources>();
    private overwriteConfirm: ((fileName: string) => Promise<boolean>) | undefined;
    private addFilePicker: AddFilePicker | undefined;
    private mediaSourcesFor(key: string): MediaSources {
        let sources = this.mediaSources.get(key);
        if (!sources) {
            sources = new MediaSources();
            this.mediaSources.set(key, sources);
        }
        return sources;
    }
    readonly converter: DocumentConverter;
    private contentFontSent = 0;
    private contentFontLast: string | undefined;
    private readonly documents = new Map<string, ViewerDocument>();
    private readonly updates: UpdateGuard;
    private readonly review: ReviewController;

    private constructor(
        private readonly context: vscode.ExtensionContext,
        private readonly logger: Logger
    ) {
        this.updates = new UpdateGuard(context.extensionUri, logger);
        this.ai = new AiBridge(context.globalState, logger);
        context.subscriptions.push(this.ai);
        const port = new WorkerExtractPort(context.extensionUri, (message) => logger.warn(message));
        this.review = new ReviewController({
            logger,
            port,
            settings: () => readSettings().review,
            maxFileBytes: () => readSettings().maxFileBytes,
        });
        context.subscriptions.push(this.review, { dispose: () => { void port.dispose(); } });
        this.converter = new DocumentConverter(context.extensionUri, logger);
        context.subscriptions.push({ dispose: () => { void this.converter.dispose(); } });
    }

    async openCustomDocument(
        uri: vscode.Uri,
        openContext: vscode.CustomDocumentOpenContext
    ): Promise<ViewerDocument> {
        const restored = openContext.backupId ? vscode.Uri.parse(openContext.backupId) : undefined;
        const key = documentKey(uri);
        const fileName = uri.path.split('/').pop() ?? uri.path;
        const document = new ViewerDocument(
            uri,
            restored,
            () => this.requestBytes(key),
            (error) => this.logger.warn(`Could not cache the edited bytes of ${fileName}: ${error.message}`),
            () => {
                if (this.documents.get(key) === document) this.documents.delete(key);
                this.review.closeDocument(key);
            }
        );
        document.hexMode = this.hexRequests.delete(key);
        // A document opened with a fragment (a link such as report.pdf#page=12) is the same file as one already open: it must not replace it.
        if (!uri.fragment || !this.documents.has(key)) this.documents.set(key, document);
        this.queueFragment(key, uri);
        return document;
    }

    async resolveCustomEditor(document: ViewerDocument, panel: vscode.WebviewPanel): Promise<void> {
        await this.resolveFor(document, panel, VIEW_TYPE);
    }

    private async resolveFor(document: ViewerDocument, panel: vscode.WebviewPanel, viewType: string): Promise<void> {
        const key = documentKey(document.uri);
        this.viewTypes.set(key, viewType);
        const fileName = document.uri.path.split('/').pop() ?? document.uri.path;
        const extension = extensionOf(fileName);
        const { streamed } = await this.planDelivery(document, extension);

        // The same file is already shown in another tab and this one was opened by a link with a fragment: go to the place in the
        // tab that exists and close the new one, so a click never leaves a duplicate.
        const existing = this.panels.get(key);
        if (existing && existing !== panel && document.uri.fragment) {
            this.logger.info(`Reused the open viewer for ${fileName} instead of a second tab.`);
            existing.reveal(undefined, false);
            if (existing.visible) this.goTo.flush(key, (location, id) => void existing.webview.postMessage({ type: 'goTo', location, id }));
            panel.dispose();
            return;
        }

        this.panels.set(key, panel);
        this.streamedDocuments.set(key, streamed);
        this.saves.open(key);
        const watcher = document.uri.scheme === 'untitled' ? undefined : watchDocument(document.uri, {
            onChange: (stamp) => this.onDiskChanged(document, panel, extension, streamed, stamp),
            onMissing: () => this.onDiskMissing(document, panel),
            onError: (error) => this.logger.warn(`Could not check ${fileName} for changes: ${error.message}`),
        });
        panel.onDidDispose(() => {
            watcher?.dispose();
            // A reopened editor registers a new panel for the same document first; leave it alone.
            if (this.panels.get(key) !== panel) return;
            this.panels.delete(key);
            this.streamedDocuments.delete(key);
            this.handlers.delete(key);
            this.refreshers.delete(key);
            this.mediaSources.delete(key);
            this.goTo.cancel(key);
            this.saves.close(key, 'The viewer was closed before the save finished.');
        });
        panel.onDidChangeViewState(() => {
            // The tab is being hidden and its webview may be destroyed: capture the edits first.
            if (!panel.visible) void document.pending.flush();
        });

        // Scripts and styles come from the extension only. The document's own folder is
        // exposed only for streamed files (media, and PDFs or images above the size
        // threshold); everything else is sent as bytes, so sibling files stay out of reach.
        panel.webview.options = {
            enableScripts: true,
            localResourceRoots: [
                vscode.Uri.joinPath(this.context.extensionUri, 'src', 'webview'),
                ...(streamed ? [vscode.Uri.joinPath(document.uri, '..')] : []),
            ],
        };
        // Compared with the files at startup while the page loads; the page is told after it reports ready.
        const updated = this.updates.check();
        panel.webview.html = await buildWebviewHtml(this.context.extensionUri, panel.webview, extension);

        const handle = async (raw: unknown): Promise<void> => {
            const settings = readSettings();
            const message = parseWebviewMessage(raw, settings.maxFileBytes);
            if (!message) {
                this.logger.warn(`Dropped an invalid webview message for ${fileName}.`);
                // An extraction waits for an answer, so a refused request is answered instead of leaving the page waiting.
                if (typeof raw === 'object' && raw !== null && (raw as { type?: unknown }).type === 'extractArchive') {
                    await panel.webview.postMessage(extractRefused());
                }
                return;
            }
            switch (message.type) {
                case 'ready':
                    // A rebuilt webview never answers a request made to its predecessor.
                    this.saves.cancel(key, 'The viewer was reloaded before it answered.');
                    await this.sendInit(panel, document, fileName, extension, streamed);
                    if (await updated) await panel.webview.postMessage(UPDATED_ON_DISK_MESSAGE);
                    await this.review.publish(this.reviewHost(document, panel, extension, streamed));
                    break;
                case 'reloadWindow':
                    await vscode.commands.executeCommand('workbench.action.reloadWindow');
                    break;
                case 'refresh':
                    await this.manualRefresh(document, panel, extension, streamed, message.discard);
                    break;
                case 'contentChanged':
                    document.pending.markChanged();
                    this.fireEdit(document, panel);
                    break;
                case 'state':
                    document.state = message.state;
                    break;
                case 'saveRequested':
                    await vscode.commands.executeCommand('workbench.action.files.save');
                    break;
                case 'save':
                    if (!this.saves.deliver(key, message.data)) {
                        this.logger.warn(`Ignored an unrequested save payload for ${fileName}.`);
                    }
                    break;
                case 'exportFile':
                    try {
                        const outcome = await saveExport(document.uri, message.name, message.format, message.data, this.exportPicker);
                        if (outcome.type === 'exportFailed') {
                            this.logger.error(`${fileName}: export failed: ${outcome.message}`);
                            void vscode.window.showErrorMessage(outcome.message);
                        }
                        await panel.webview.postMessage(outcome);
                    } catch (error) {
                        const reason = error instanceof Error ? error.message : String(error);
                        this.logger.error(`${fileName}: export failed: ${reason}`);
                        void vscode.window.showErrorMessage(`Export failed: ${reason}`);
                    }
                    break;
                case 'videoCut':
                    if (!canEditAsCopy(extension, readSettings())) break;
                    try {
                        const outcome = await saveVideoCut(document.uri, message, this.exportPicker, this.mediaSourcesFor(key));
                        if (outcome.type === 'exportFailed') {
                            this.logger.error(`${fileName}: video cut failed: ${outcome.message}`);
                            void vscode.window.showErrorMessage(outcome.message);
                        }
                        await panel.webview.postMessage(outcome);
                    } catch (error) {
                        const reason = error instanceof Error ? error.message : String(error);
                        this.logger.error(`${fileName}: video cut failed: ${reason}`);
                        void vscode.window.showErrorMessage(vscode.l10n.t('The video could not be cut: {0}', reason));
                        await panel.webview.postMessage({ type: 'exportFailed', message: reason });
                    }
                    break;
                case 'mediaSourcePick':
                    if (!canEditAsCopy(extension, readSettings())) break;
                    try {
                        await panel.webview.postMessage(await this.mediaSourcesFor(key).pick(message.id, message.kind, this.mediaSourcePicker));
                    } catch (error) {
                        const reason = error instanceof Error ? error.message : String(error);
                        this.logger.error(`${fileName}: adding a clip failed: ${reason}`);
                        await panel.webview.postMessage({ type: 'mediaSourceRefused', id: message.id, reason });
                    }
                    break;
                case 'mediaSourceRead':
                    if (!canEditAsCopy(extension, readSettings())) break;
                    await panel.webview.postMessage(await this.mediaSourcesFor(key).read(message.id, message.token, message.start, message.end));
                    break;
                case 'pickFileToAdd':
                    if (!canEditAsCopy(extension, readSettings())) break;
                    try {
                        await panel.webview.postMessage(await pickFileToAdd(this.addFilePicker));
                    } catch (error) {
                        const reason = error instanceof Error ? error.message : String(error);
                        this.logger.error(`${fileName}: adding a file failed: ${reason}`);
                        await panel.webview.postMessage({ type: 'fileToAddRefused', reason: 'The file could not be read.' });
                    }
                    break;
                case 'convertDocument':
                    await this.runConvert(document.uri, panel, message.target, message.destination);
                    break;
                case 'extractArchive':
                    try {
                        const outcome = await extractArchive(document.uri, message, this.extractUi);
                        await panel.webview.postMessage(outcome);
                        this.extractEvents.fire({ uri: document.uri, outcome });
                    } catch (error) {
                        const reason = error instanceof Error ? error.message : String(error);
                        this.logger.error(`${fileName}: extraction failed: ${reason}`);
                        void vscode.window.showErrorMessage(`Extraction failed: ${reason}`);
                        const outcome = extractRefused(reason);
                        await panel.webview.postMessage(outcome);
                        this.extractEvents.fire({ uri: document.uri, outcome });
                    }
                    break;
                case 'printFile':
                    try {
                        const outcome = await printDocument(document.uri, message.name, message.data, this.exportPicker);
                        await panel.webview.postMessage(outcome);
                        this.printEvents.fire({ uri: document.uri, outcome });
                    } catch (error) {
                        const reason = error instanceof Error ? error.message : String(error);
                        this.logger.error(`${fileName}: print failed: ${reason}`);
                        await panel.webview.postMessage({ type: 'printFailed', message: reason });
                        this.printEvents.fire({ uri: document.uri, outcome: { type: 'printFailed', message: reason } });
                    }
                    break;
                case 'reviewCompare':
                    await this.review.compareRequested(this.reviewHost(document, panel, extension, streamed), message.baseline);
                    break;
                case 'reviewAccept':
                    await this.review.accept(this.reviewHost(document, panel, extension, streamed));
                    break;
                case 'reviewRevert':
                    await this.review.revert(this.reviewHost(document, panel, extension, streamed), message.baseline);
                    break;
                case 'reviewUndoRevert':
                    await this.review.undoRevert(this.reviewHost(document, panel, extension, streamed));
                    break;
                case 'reviewImage':
                    await this.review.image(this.reviewHost(document, panel, extension, streamed), message.baseline);
                    break;
                case 'aiTargets':
                    this.postWithoutWaiting(panel, await this.ai.listTargets(document.uri));
                    break;
                case 'askAi':
                    this.postWithoutWaiting(panel, await this.ai.ask(message, document.uri));
                    break;
                case 'log':
                    if (message.level === 'warn') this.logger.warn(`[webview] ${message.message}`); else this.logger.error(`[webview] ${message.message}`);
                    break;
                case 'viewMode':
                    document.hexMode = message.mode === 'hex';
                    break;
                case 'openAsText':
                    await vscode.commands.executeCommand('ultimateViewer.openAsText', document.uri);
                    break;
                case 'openInTextEditor':
                    await vscode.commands.executeCommand('ultimateViewer.openInTextEditor', document.uri);
                    break;
                case 'rememberTextEditor':
                    await vscode.commands.executeCommand('ultimateViewer.alwaysUseTextEditor', document.uri);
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
                    this.goTo.flush(key, (location, id) => void panel.webview.postMessage({ type: 'goTo', location, id }));
                    break;
                case 'navigated':
                    this.goTo.answer(message.id, message.ok);
                    this.navigateEvents.fire({ uri: document.uri, ok: message.ok, ...(message.place ? { place: message.place } : {}) });
                    break;
                case 'copyLink': {
                    const text = await copyPlaceLink(document.uri, message.location, this.logger);
                    await panel.webview.postMessage({ type: 'linkCopied', text });
                    break;
                }
                case 'pdfPoint':
                    await this.reportPdfPoint(document.uri, message.page, message.x, message.y);
                    break;
                case 'renderFailed':
                    this.goTo.cancel(key);
                    this.logger.error(`${fileName} failed to render: ${message.message}`);
                    this._onDidRender.fire({ uri: document.uri, ok: false, message: message.message });
                    break;
                case 'error':
                    this.logger.error(`${fileName}: ${message.message}`);
                    void vscode.window.showErrorMessage(message.message);
                    // A print that failed inside the page never reaches the host's print step; report it to the tests too.
                    if (message.message.startsWith('Print failed')) this.printEvents.fire({ uri: document.uri, outcome: { type: 'printFailed', message: message.message } });
                    break;
            }
        };
        this.handlers.set(key, handle);
        this.refreshers.set(key, (discard) => this.manualRefresh(document, panel, extension, streamed, discard));
        panel.webview.onDidReceiveMessage(handle);
    }

    /** Reads the place a link carries in the URI fragment and holds it until the viewer has drawn the file. */
    /**
     * Sends a reply without waiting for the page to take it. While another tab covers the viewer (Ask AI opens one) the
     * page is hidden, and on editors before 1.90 the promise of postMessage then stays pending until it is shown again.
     */
    private postWithoutWaiting(panel: vscode.WebviewPanel, reply: unknown): void {
        panel.webview.postMessage(reply).then(undefined, (error: unknown) => {
            this.logger.warn(`Could not deliver a reply to the page: ${error instanceof Error ? error.message : String(error)}`);
        });
    }

    private queueFragment(key: string, uri: vscode.Uri): void {
        if (!uri.fragment || !readSettings().linksEnabled) return;
        const parsed = parseLocation(uri.fragment);
        if (!parsed.ok) {
            this.logger.warn(`Ignored the fragment of a link: ${parsed.error}`);
            return;
        }
        this.logger.info('Opening at a place given in the link.');
        void this.goTo.queue(key, parsed.location);
    }

    /**
     * Opens a file in the viewer at a place, or moves the viewer that already shows it. Resolves true when the page reports it got there.
     * A viewer that is open is reused (no second tab). A file open in another kind of editor opens in the viewer beside it.
     */
    async openAt(uri: vscode.Uri, location: Location | null, open: (target: vscode.Uri) => Promise<void>): Promise<boolean> {
        const key = documentKey(uri);
        const panel = this.panels.get(key);
        if (panel) {
            if (!location) {
                panel.reveal(undefined, false);
                return true;
            }
            if (panel.visible) {
                panel.reveal(undefined, false);
                return this.goTo.request(location, (target, id) => void panel.webview.postMessage({ type: 'goTo', location: target, id }));
            }
            const waiting = this.goTo.queue(key, location);
            panel.reveal(undefined, false);
            return waiting;
        }
        const waiting = location ? this.goTo.queue(key, location) : Promise.resolve(true);
        try {
            await open(uri.with({ fragment: '' }));
        } catch (error) {
            this.goTo.cancel(key);
            throw error;
        }
        return waiting;
    }

    /**
     * A click on a PDF page. When the PDF was built by FileGrix LaTeX (a SyncTeX file sits beside it), the LaTeX tools
     * move the source editor to the line that made that spot. Any other PDF ignores the click.
     */
    private async reportPdfPoint(uri: vscode.Uri, page: number, x: number, y: number): Promise<void> {
        if (uri.scheme !== 'file' || !/\.pdf$/i.test(uri.path)) return;
        const sibling = uri.with({ path: uri.path.replace(/\.pdf$/i, '.synctex.gz') });
        try {
            await vscode.workspace.fs.stat(sibling);
        } catch {
            return;
        }
        await vscode.commands.executeCommand('ultimateViewer.latex.syncFromPdf', { pdf: uri.fsPath, page, x, y });
    }

    /** Asks the viewer the person is looking at to copy a link to its current place. Returns false when no viewer is in front. */
    async requestCopyLink(): Promise<boolean> {
        const panel = Array.from(this.panels.values()).find((candidate) => candidate.active);
        if (!panel) return false;
        return panel.webview.postMessage({ type: 'copyLinkRequest' });
    }

    /**
     * Shows a file in the hex view. A file this viewer already has open switches in place; any other file is opened
     * in the "any file" editor, whose first render is the hex view.
     */
    async openAsHex(uri: vscode.Uri): Promise<void> {
        const key = documentKey(uri);
        const document = this.documents.get(key);
        const panel = this.panels.get(key);
        if (document && panel) {
            document.hexMode = true;
            panel.reveal(undefined, false);
            await panel.webview.postMessage({ type: 'setViewer', viewer: 'hex' });
            return;
        }
        this.hexRequests.add(key);
        try {
            await vscode.commands.executeCommand('vscode.openWith', uri, ANY_VIEW_TYPE);
        } catch (error) {
            this.hexRequests.delete(key);
            throw error;
        }
    }

    async saveCustomDocument(document: ViewerDocument): Promise<void> {
        await this.writeFromWebview(document, document.uri, true);
    }

    async saveCustomDocumentAs(document: ViewerDocument, destination: vscode.Uri): Promise<void> {
        await this.writeFromWebview(document, destination, false);
    }

    async revertCustomDocument(document: ViewerDocument): Promise<void> {
        document.pending.clear();
        document.restoredFrom = undefined;
        const key = documentKey(document.uri);
        const panel = this.panels.get(key);
        if (!panel) return;
        const fileName = document.uri.path.split('/').pop() ?? document.uri.path;
        const extension = extensionOf(fileName);
        const { streamed } = await this.planDelivery(document, extension);
        try {
            await this.sendInit(panel, document, fileName, extension, streamed, { reload: true });
        } catch (error) {
            // Closing a changed tab and choosing not to save reverts a document whose page is already gone.
            if (!(error instanceof Error && /disposed/i.test(error.message))) throw error;
        }
    }

    /**
     * How the file reaches the page, and whether a PDF can be annotated.
     * - Media always streams. Other streamable formats (images, PDF) stream only when they are large, or when
     *   they are over the load limit, so the document's folder is exposed as little as possible.
     * - An editable PDF within the edit limit is sent as bytes even when it is large, so a restored backup can
     *   carry its edits and the page knows its size. A PDF over the edit limit streams and is read-only.
     */
    private async planDelivery(document: ViewerDocument, extension: string): Promise<DeliveryPlan> {
        const settings = readSettings();
        const editLimit = Math.min(MAX_PDF_EDIT_BYTES, settings.maxFileBytes);
        const editLimitMb = Math.max(1, Math.round(editLimit / (1024 * 1024)));
        const source = document.restoredFrom ?? document.uri;
        const size = await this.sizeOf(source);
        const local = document.uri.scheme === 'file' || document.uri.scheme === 'vscode-remote';
        const overLoadLimit = STREAMED_EXTENSIONS.has(extension) && local && size > settings.maxFileBytes;
        const streamable = canStream(extension, document.uri.scheme, size) || overLoadLimit;
        if (extension === 'pdf' && isEditable(extension, settings)) {
            if (size > editLimit) return { streamed: streamable, editBlocked: 'too-large', editLimitMb };
            return { streamed: false, editBlocked: null, editLimitMb };
        }
        return { streamed: streamable, editBlocked: null, editLimitMb };
    }

    async backupCustomDocument(
        document: ViewerDocument,
        context: vscode.CustomDocumentBackupContext
    ): Promise<vscode.CustomDocumentBackup> {
        const bytes = await this.currentBytes(document);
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
        const emitter = this.editEmitters.get(this.viewTypes.get(documentKey(document.uri)) ?? VIEW_TYPE) ?? this._onDidChangeCustomDocument;
        emitter.fire({
            document,
            label: 'Edit',
            undo: async () => { await panel.webview.postMessage({ type: 'undo' }); },
            redo: async () => { await panel.webview.postMessage({ type: 'redo' }); },
        });
    }

    /** File size, or 0 when it cannot be read (the init step then reports the real error). */
    private async sizeOf(uri: vscode.Uri): Promise<number> {
        try {
            return (await vscode.workspace.fs.stat(uri)).size;
        } catch {
            return 0;
        }
    }

    /**
     * The document's bytes right now. A visible viewer is asked directly. A hidden one has no
     * live page, so the cached edits are used, or the file on disk when nothing was edited.
     */
    private async currentBytes(document: ViewerDocument): Promise<Uint8Array> {
        const panel = this.panels.get(documentKey(document.uri));
        if (panel?.visible) return this.requestBytes(documentKey(document.uri));
        return document.pending.bytes ?? vscode.workspace.fs.readFile(document.restoredFrom ?? document.uri);
    }

    private requestBytes(key: string): Promise<Uint8Array> {
        const panel = this.panels.get(key);
        if (!panel) return Promise.reject(new Error('The viewer for this document is not open.'));
        return this.saves.request(key, () => { void panel.webview.postMessage({ type: 'requestSave' }); });
    }

    // ---- live refresh (see liveRefresh.ts for the timing rules) ----------------------------------

    /** True when the page holds edits that are not on disk: reported by the page, or restored from a backup. */
    private isDirty(document: ViewerDocument): boolean {
        return document.pending.dirty || document.restoredFrom !== undefined;
    }

    private isTabDirty(uri: vscode.Uri): boolean {
        const key = documentKey(uri);
        return vscode.window.tabGroups.all.some((group) => group.tabs.some((tab) => {
            const input = tab.input as { uri?: vscode.Uri } | undefined;
            return tab.isDirty && input?.uri !== undefined && documentKey(input.uri) === key;
        }));
    }

    private async postDiskStatus(panel: vscode.WebviewPanel, status: 'changed' | 'deleted' | 'ok'): Promise<void> {
        try {
            await panel.webview.postMessage({ type: 'diskStatus', status });
        } catch (error) {
            this.logger.warn(`Could not tell the page about the file on disk: ${String(error)}`);
        }
    }

    /** The watcher saw the file settle at a new size or time. */
    private async onDiskChanged(document: ViewerDocument, panel: vscode.WebviewPanel, extension: string, streamed: boolean, stamp: FileStamp): Promise<void> {
        const key = documentKey(document.uri);
        // A hidden tab has no page to update: it reads the file again when it comes back (see sendInit).
        if (this.panels.get(key) !== panel || !panel.visible) return;
        if (sameStamp(document.diskStamp, stamp)) {
            // Our own save, or the file came back unchanged after being moved away.
            if (document.missing) {
                document.missing = false;
                await this.postDiskStatus(panel, 'ok');
            }
            return;
        }
        const dirty = this.isDirty(document);
        const action = decideAutoRefresh(readSettings().autoRefresh, dirty);
        if (action === 'ignore') return;
        if (action === 'notify') {
            if (sameStamp(document.notifiedStamp, stamp)) return;
            document.notifiedStamp = stamp;
            document.missing = false;
            await this.postDiskStatus(panel, 'changed');
            return;
        }
        await this.reloadFromDisk(document, panel, extension, streamed, dirty);
        await this.publishReviewAfterReload(document, panel, extension, streamed);
    }

    /** The viewer of a live reload tells the page what changed against the previous version, when the content did change. */
    private async publishReviewAfterReload(document: ViewerDocument, panel: vscode.WebviewPanel, extension: string, streamed: boolean): Promise<void> {
        const host = this.reviewHost(document, panel, extension, streamed);
        if (document.reviewChanged) await this.review.publish(host, { baseline: 'previous', auto: true });
        else await this.review.publish(host);
    }

    private reviewHost(document: ViewerDocument, panel: vscode.WebviewPanel, extension: string, streamed: boolean): ReviewHost {
        return {
            uri: document.uri,
            fileName: document.uri.path.split('/').pop() ?? document.uri.path,
            post: async (message) => { await panel.webview.postMessage(message); },
            isDirty: () => this.isDirty(document),
            isHexMode: () => document.hexMode,
            diskStamp: () => document.diskStamp,
            reloadFromDisk: () => this.reloadFromDisk(document, panel, extension, streamed, false),
        };
    }

    private async onDiskMissing(document: ViewerDocument, panel: vscode.WebviewPanel): Promise<void> {
        if (this.panels.get(documentKey(document.uri)) !== panel || !panel.visible) return;
        if (readSettings().autoRefresh === 'off' || document.missing) return;
        document.missing = true;
        await this.postDiskStatus(panel, 'deleted');
    }

    /**
     * Sends the file from disk to the page as a reload of the same document and waits until it is drawn.
     * `discard` drops the edits the page holds, which is only done after the person chose it (a click, or the
     * "always" setting).
     */
    private async reloadFromDisk(document: ViewerDocument, panel: vscode.WebviewPanel, extension: string, streamed: boolean, discard: boolean): Promise<void> {
        if (discard) {
            document.pending.clear();
            document.restoredFrom = undefined;
        }
        const fileName = document.uri.path.split('/').pop() ?? document.uri.path;
        const render = this.awaitRender(document.uri, 15000);
        let sent = false;
        try {
            sent = await this.sendInit(panel, document, fileName, extension, streamed, { reload: true });
        } finally {
            if (!sent) render.cancel();
        }
        if (sent) await render.done;
    }

    /** Resolves when the viewer reports it drew this file, or after `ms`, so one stuck page never blocks later reloads. */
    private awaitRender(uri: vscode.Uri, ms: number): { done: Promise<void>; cancel(): void } {
        let finish: () => void = () => undefined;
        const done = new Promise<void>((resolve) => { finish = resolve; });
        const key = documentKey(uri);
        const subscription = this.onDidRender((result) => { if (documentKey(result.uri) === key) finish(); });
        const timer = setTimeout(finish, ms);
        void done.then(() => { clearTimeout(timer); subscription.dispose(); });
        return { done, cancel: finish };
    }

    /**
     * Before a viewer is swapped for the normal editor: asks what to do with unsaved edits. Save goes through the
     * normal save path (and the save coordinator), Discard through revert. Returns false when the person cancels or the save fails.
     */
    async settleUnsavedEdits(uri: vscode.Uri): Promise<boolean> {
        const key = documentKey(uri);
        const document = this.documents.get(key);
        const panel = this.panels.get(key);
        if (!document || !panel || !this.isDirty(document)) return true;
        const fileName = uri.path.split('/').pop() ?? uri.path;
        const save = vscode.l10n.t('Save');
        const discard = vscode.l10n.t('Discard Changes');
        const choice = await vscode.window.showWarningMessage(
            vscode.l10n.t('{0} has unsaved changes. Save them before opening the file in the text editor?', fileName),
            { modal: true },
            save,
            discard
        );
        if (choice === undefined) return false;
        const useTab = panel.active && this.isTabDirty(uri);
        try {
            if (choice === save) {
                if (useTab) await vscode.commands.executeCommand('workbench.action.files.save');
                else await this.saveCustomDocument(document);
            } else if (useTab) {
                await vscode.commands.executeCommand('workbench.action.files.revert');
            } else {
                await this.revertCustomDocument(document);
            }
        } catch (error) {
            if (error instanceof vscode.CancellationError) return false;
            const reason = error instanceof Error ? error.message : String(error);
            this.logger.warn(`Could not settle the changes to ${fileName}: ${reason}`);
            void vscode.window.showErrorMessage(vscode.l10n.t('Could not save {0}: {1}', fileName, reason));
            return false;
        }
        // Saving or reverting through the tab can leave the page's own flag set for a moment; the file is the truth now.
        return !this.isDirty(document);
    }

    /** The Refresh button, command and shortcut: reload from disk, asking first when edits would be lost. */
    private async manualRefresh(document: ViewerDocument, panel: vscode.WebviewPanel, extension: string, streamed: boolean, discard: boolean): Promise<void> {
        const fileName = document.uri.path.split('/').pop() ?? document.uri.path;
        const dirty = this.isDirty(document);
        if (dirty && !discard) {
            const label = vscode.l10n.t('Discard and Reload');
            const choice = await vscode.window.showWarningMessage(
                vscode.l10n.t('Discard your unsaved changes to {0} and reload it from disk?', fileName),
                { modal: true },
                label
            );
            if (choice !== label) return;
        }
        let stamp: FileStamp | null;
        try {
            stamp = await statStamp(document.uri);
        } catch (error) {
            const reason = error instanceof Error ? error.message : String(error);
            this.logger.warn(`Could not refresh ${fileName}: ${reason}`);
            void vscode.window.showErrorMessage(vscode.l10n.t('Could not refresh {0}: {1}', fileName, reason));
            return;
        }
        if (stamp === null) {
            document.missing = true;
            await this.postDiskStatus(panel, 'deleted');
            return;
        }
        // VS Code owns the dirty marker of a custom editor. Reverting is the one way to clear it, and
        // revertCustomDocument reloads the page, so that path does both at once.
        if (dirty && panel.active && this.isTabDirty(document.uri)) {
            try {
                await vscode.commands.executeCommand('workbench.action.files.revert');
                return;
            } catch (error) {
                this.logger.warn(`Revert failed, reloading directly: ${String(error)}`);
            }
        }
        await this.reloadFromDisk(document, panel, extension, streamed, dirty);
        await this.publishReviewAfterReload(document, panel, extension, streamed);
    }

    /** Asks before saving over a file that changed on disk after this viewer loaded it. Never overwrites silently. */
    private async confirmOverwriteNewer(fileName: string): Promise<boolean> {
        if (this.overwriteConfirm) return this.overwriteConfirm(fileName);
        const label = vscode.l10n.t('Overwrite');
        const choice = await vscode.window.showWarningMessage(
            vscode.l10n.t('{0} changed on disk after you opened it. Overwrite it with your version?', fileName),
            { modal: true },
            label
        );
        return choice === label;
    }

    private async writeFromWebview(document: ViewerDocument, target: vscode.Uri, inPlace: boolean): Promise<void> {
        const extension = extensionOf(document.uri.path);
        const settings = readSettings();

        if (!isEditable(extension, settings)) {
            throw new Error(vscode.l10n.t('Saving {0} files is not enabled. Check the FileGrix settings.', extension || '?'));
        }
        if (inPlace && settings.confirmLossySave && LOSSY_EXTENSIONS.has(extension)) {
            // A deliberate cancel or "Save As Copy" is not a failure: no error toast.
            if (!(await this.confirmLossySave(extension))) throw new vscode.CancellationError();
        }

        if (inPlace && document.diskStamp) {
            const onDisk = await statStamp(target);
            if (onDisk && !sameStamp(onDisk, document.diskStamp)) {
                const fileName = target.path.split('/').pop() ?? target.path;
                if (!(await this.confirmOverwriteNewer(fileName))) throw new vscode.CancellationError();
            }
        }

        const revision = document.pending.revision;
        const bytes = await this.currentBytes(document);
        await writeLocalOrRemote(target, bytes);
        if (inPlace) {
            document.restoredFrom = undefined;
            document.pending.clear(revision);
            document.diskStamp = (await statStamp(target)) ?? undefined;
            document.notifiedStamp = undefined;
            this.review.noteSaved(documentKey(document.uri), bytes);
            const panel = this.panels.get(documentKey(document.uri));
            if (panel) await this.postDiskStatus(panel, 'ok');
        }
        this.logger.info(`Saved ${bytes.byteLength} bytes to ${target.toString()}`);
    }

    private async confirmLossySave(extension: string): Promise<boolean> {
        const what = vscode.l10n.t('Workbooks are rewritten by the viewer. Charts, pivot tables, macros and some conditional formats can be lost.');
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

    /**
     * Sends the document to the page. Returns false when nothing was sent (a read error or a file over the size
     * limit). With `reload`, the page treats the content as a new version of the document it already shows and keeps
     * its place; an error then leaves the old content on screen and is reported as `reloadFailed`.
     */
    private async sendInit(
        panel: vscode.WebviewPanel,
        document: ViewerDocument,
        fileName: string,
        extension: string,
        streamed: boolean,
        options: { reload?: boolean } = {}
    ): Promise<boolean> {
        const reload = options.reload === true;
        const settings = readSettings();
        const plan = await this.planDelivery(document, extension);
        const key = documentKey(document.uri);
        const header = {
            fileName,
            fileExtension: extension,
            readOnly: !isEditable(extension, settings) || plan.editBlocked !== null,
            copyEditing: canEditAsCopy(extension, settings),
            hexEditing: canHexEdit(extension, settings),
            editBlocked: plan.editBlocked,
            editLimitMb: plan.editLimitMb,
            language: vscode.env.language,
            pageAppearance: settings.pageAppearance,
            contentFont: settings.contentFont,
            appName: sanitizeAppName(vscode.env.appName),
            hiddenAutoScan: settings.hiddenContentAutoScan,
            sensitiveFile: sensitivePathReason(document.uri.path) !== undefined,
            ...(extension === 'pdf' ? { pdfView: readPdfViewSettings(document.uri) } : {}),
            onDisk: document.uri.scheme !== 'untitled',
            ...(reload ? { reload: true } : {}),
            ...(document.hexMode ? { viewer: 'hex' } : {}),
            ...(document.state ? { state: document.state } : {}),
        };
        const fail = async (message: string): Promise<false> => {
            await panel.webview.postMessage({ type: reload ? 'reloadFailed' : 'loadError', message, fileName });
            return false;
        };

        const cached = document.pending.bytes;
        const fromDisk = !cached && !document.restoredFrom;
        // The stamp is taken before the read: a write that lands meanwhile is then seen as a newer change.
        let stampBefore: FileStamp | null = null;
        if (fromDisk || streamed) {
            try {
                stampBefore = await statStamp(document.uri);
            } catch (error) {
                this.logger.warn(`Could not stat ${fileName}: ${String(error)}`);
            }
        }

        if (streamed) {
            if (stampBefore) document.diskStamp = stampBefore;
            document.notifiedStamp = undefined;
            document.missing = false;
            // The query makes a reload fetch the new file instead of a cached copy of the old one.
            const resource = panel.webview.asWebviewUri(document.uri);
            await panel.webview.postMessage({
                type: 'init',
                ...header,
                resourceUri: (reload && stampBefore ? resource.with({ query: `uv=${stampBefore.mtime}-${stampBefore.size}` }) : resource).toString(),
            });
            if (reload) this.reloads.set(key, { size: stampBefore?.size ?? 0, count: (this.reloads.get(key)?.count ?? 0) + 1 });
            return true;
        }

        this.initFromCache.set(key, cached !== undefined);
        const source = document.restoredFrom ?? document.uri;
        let bytes: Uint8Array;
        try {
            if (cached) {
                bytes = cached;
            } else {
                const stat = await vscode.workspace.fs.stat(source);
                if (stat.size > settings.maxFileBytes) {
                    const limit = Math.round(settings.maxFileBytes / (1024 * 1024));
                    const message = vscode.l10n.t('{0} is {1} MB, above the {2} MB limit. Raise "ultimateViewer.maxFileSizeMB" to open it.', fileName, (stat.size / (1024 * 1024)).toFixed(1), limit);
                    this.logger.warn(message);
                    return await fail(message);
                }
                bytes = await vscode.workspace.fs.readFile(source);
            }
        } catch (error) {
            this.logger.error(`Failed to read ${fileName}:`, error);
            return await fail(describeReadError(error, fileName, {
                missing: (n) => vscode.l10n.t('{0} is not there any more. It was moved, renamed or deleted. Close this tab and open the file from its new place.', n),
                denied: (n) => vscode.l10n.t('The editor is not allowed to read {0}. Check the file\'s permissions, then open it again.', n),
                folder: (n) => vscode.l10n.t('{0} is a folder, not a file. Open one of the files inside it.', n),
                busy: (n) => vscode.l10n.t('{0} is in use by another program. Close that program, then open the file again.', n),
                offline: (n) => vscode.l10n.t('{0} could not be reached. If it is on a network drive or a remote machine, check the connection and try again.', n),
                tooBig: (n) => vscode.l10n.t('{0} is too big to load into memory. Open it with another app.', n),
                other: (n) => vscode.l10n.t('{0} could not be read. Close this tab and open it again. If it keeps happening, the log has the technical detail.', n),
            }));
        }
        if (!header.sensitiveFile && startsPrivateKeyBlock(new TextDecoder('latin1').decode(bytes.subarray(0, SNIFF_BYTES)))) header.sensitiveFile = true;
        if (fromDisk && stampBefore) {
            document.diskStamp = stampBefore;
            document.notifiedStamp = undefined;
            document.missing = false;
        }
        // Edited or restored bytes are not what is on disk, so only a real read of the file feeds the kept versions.
        if (fromDisk) document.reviewChanged = this.review.noteLoaded(key, bytes);

        if (fitsSingleInit(bytes.byteLength)) {
            // Base64 is the one encoding every VS Code based host delivers intact.
            await panel.webview.postMessage({ type: 'init', ...header, fileBase64: toBase64(bytes) });
        } else {
            const id = ++this.initId;
            for (const message of chunkedInitMessages(bytes, id, header, toBase64)) {
                if (!(await panel.webview.postMessage(message))) return false;
            }
        }
        if (reload) this.reloads.set(key, { size: bytes.byteLength, count: (this.reloads.get(key)?.count ?? 0) + 1 });
        // A backup VS Code restored is announced once. A webview rebuilt after being hidden
        // is already part of a dirty document, so announcing again would stack a second edit.
        if (document.restoredFrom && !cached && !document.restoreAnnounced) {
            document.restoreAnnounced = true;
            this.fireEdit(document, panel);
        }
        // A page rebuilt from its edits does not read the disk. If the file changed while the tab was hidden, say so.
        if (!fromDisk && !reload && document.diskStamp && settings.autoRefresh !== 'off') await this.warnIfDiskChanged(document, panel);
        return true;
    }

    private async warnIfDiskChanged(document: ViewerDocument, panel: vscode.WebviewPanel): Promise<void> {
        try {
            const now = await statStamp(document.uri);
            if (now && !sameStamp(now, document.diskStamp) && !sameStamp(now, document.notifiedStamp)) {
                document.notifiedStamp = now;
                await this.postDiskStatus(panel, 'changed');
            }
        } catch (error) {
            this.logger.warn(`Could not compare ${document.uri.toString()} with the disk: ${String(error)}`);
        }
    }
}
