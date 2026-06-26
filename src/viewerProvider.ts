import * as vscode from 'vscode';
import * as path from 'path';
import * as crypto from 'crypto';

// Extensions rendered by streaming a webview resource URI (no base64 in memory).
// Large media/images would otherwise be loaded fully into the webview's JS heap.
const STREAMED_EXTENSIONS = new Set([
    'mp3', 'wav', 'mp4', 'mov', 'webm',
    'png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg',
]);

interface ViewerDocument extends vscode.CustomDocument {
    readonly uri: vscode.Uri;
    dispose(): void;
}

export class UltimateViewerProvider implements vscode.CustomEditorProvider<ViewerDocument> {
    public static register(context: vscode.ExtensionContext): vscode.Disposable {
        const provider = new UltimateViewerProvider(context);
        return vscode.window.registerCustomEditorProvider('ultimateViewer.preview', provider, {
            // Keep the rendered document alive when the tab is hidden so switching
            // tabs doesn't re-decode large files every time.
            webviewOptions: { retainContextWhenHidden: true },
            supportsMultipleEditorsPerDocument: false,
        });
    }

    constructor(private readonly context: vscode.ExtensionContext) {}

    // Editable-document plumbing: VS Code uses this to drive the dirty indicator,
    // Ctrl+S, Save As, and Revert for the editable views (spreadsheet/docx/markdown).
    private readonly _onDidChangeCustomDocument =
        new vscode.EventEmitter<vscode.CustomDocumentEditEvent<ViewerDocument>>();
    public readonly onDidChangeCustomDocument = this._onDidChangeCustomDocument.event;

    // Live webview panel per open document, plus any pending save resolver.
    private readonly panels = new Map<string, vscode.WebviewPanel>();
    private readonly pendingSaves = new Map<string, (data: Uint8Array) => void>();

    async openCustomDocument(
        uri: vscode.Uri,
        _openContext: vscode.CustomDocumentOpenContext,
        _token: vscode.CancellationToken
    ): Promise<ViewerDocument> {
        return { uri, dispose: () => {} };
    }

    async resolveCustomEditor(
        document: ViewerDocument,
        webviewPanel: vscode.WebviewPanel,
        _token: vscode.CancellationToken
    ): Promise<void> {
        const key = document.uri.toString();
        this.panels.set(key, webviewPanel);
        webviewPanel.onDidDispose(() => {
            this.panels.delete(key);
            this.pendingSaves.delete(key);
        });

        const fileDir = vscode.Uri.joinPath(document.uri, '..');
        webviewPanel.webview.options = {
            enableScripts: true,
            localResourceRoots: [
                vscode.Uri.joinPath(this.context.extensionUri, 'src', 'webview'),
                // Allow streaming the open file itself even when it lives outside the workspace.
                fileDir,
                ...(vscode.workspace.workspaceFolders || []).map(folder => folder.uri),
            ],
        };

        webviewPanel.webview.html = this.getHtmlForWebview(webviewPanel.webview);

        const fileName = path.basename(document.uri.fsPath);
        const fileExtension = path.extname(document.uri.fsPath).toLowerCase().substring(1);
        const isStreamed = STREAMED_EXTENSIONS.has(fileExtension);

        webviewPanel.webview.onDidReceiveMessage(async (message) => {
            switch (message?.type) {
                case 'ready':
                    await this.sendInit(webviewPanel, document, fileName, fileExtension, isStreamed);
                    break;

                case 'contentChanged':
                    // The webview reported an in-place edit — mark the document dirty.
                    this._onDidChangeCustomDocument.fire({
                        document,
                        label: 'Edit',
                        undo: async () => { await webviewPanel.webview.postMessage({ type: 'undo' }); },
                        redo: async () => { await webviewPanel.webview.postMessage({ type: 'redo' }); },
                    });
                    break;

                case 'save': {
                    // Either a response to our requestSave (resolve the pending promise)
                    // or a direct Save-button press (write immediately as a fallback).
                    const data = new Uint8Array(message.data);
                    const resolver = this.pendingSaves.get(key);
                    if (resolver) {
                        this.pendingSaves.delete(key);
                        resolver(data);
                    } else {
                        try {
                            await vscode.workspace.fs.writeFile(document.uri, data);
                            vscode.window.setStatusBarMessage('Document saved.', 3000);
                        } catch (e: any) {
                            vscode.window.showErrorMessage('Failed to save document: ' + e.message);
                        }
                    }
                    break;
                }

                case 'error':
                    if (message.message) vscode.window.showErrorMessage(String(message.message));
                    break;
            }
        });
    }

    private async sendInit(
        webviewPanel: vscode.WebviewPanel,
        document: ViewerDocument,
        fileName: string,
        fileExtension: string,
        isStreamed: boolean
    ): Promise<void> {
        const payload: Record<string, unknown> = { type: 'init', fileName, fileExtension };

        if (isStreamed) {
            payload.resourceUri = webviewPanel.webview.asWebviewUri(document.uri).toString();
        } else {
            try {
                const fileData = await vscode.workspace.fs.readFile(document.uri);
                // Base64 is the most robust way to serialize binary over postMessage.
                payload.fileBase64 = Buffer.from(fileData).toString('base64');
            } catch (e: any) {
                vscode.window.showErrorMessage('Failed to read file contents: ' + e.message);
                webviewPanel.webview.postMessage({ type: 'loadError', message: e.message });
                return;
            }
        }

        webviewPanel.webview.postMessage(payload);
    }

    // ---- CustomEditorProvider save API ------------------------------------

    async saveCustomDocument(document: ViewerDocument, _token: vscode.CancellationToken): Promise<void> {
        await this.writeFromWebview(document, document.uri);
    }

    async saveCustomDocumentAs(
        document: ViewerDocument,
        destination: vscode.Uri,
        _token: vscode.CancellationToken
    ): Promise<void> {
        await this.writeFromWebview(document, destination);
    }

    async revertCustomDocument(document: ViewerDocument, _token: vscode.CancellationToken): Promise<void> {
        const panel = this.panels.get(document.uri.toString());
        if (!panel) return;
        const fileName = path.basename(document.uri.fsPath);
        const fileExtension = path.extname(document.uri.fsPath).toLowerCase().substring(1);
        // Re-send the original content; the webview re-renders from scratch.
        await this.sendInit(panel, document, fileName, fileExtension, STREAMED_EXTENSIONS.has(fileExtension));
    }

    async backupCustomDocument(
        _document: ViewerDocument,
        context: vscode.CustomDocumentBackupContext,
        _token: vscode.CancellationToken
    ): Promise<vscode.CustomDocumentBackup> {
        // Minimal backup: VS Code will prompt to save on exit if there are unsaved edits.
        return { id: context.destination.toString(), delete: () => {} };
    }

    /** Ask the webview for the current document bytes, then write them to `target`. */
    private writeFromWebview(document: ViewerDocument, target: vscode.Uri): Promise<void> {
        const key = document.uri.toString();
        const panel = this.panels.get(key);
        if (!panel) return Promise.resolve();

        return new Promise<void>((resolve, reject) => {
            const timer = setTimeout(() => {
                this.pendingSaves.delete(key);
                reject(new Error('Save timed out — the viewer did not return document data.'));
            }, 15000);

            this.pendingSaves.set(key, async (data: Uint8Array) => {
                clearTimeout(timer);
                try {
                    await vscode.workspace.fs.writeFile(target, data);
                    resolve();
                } catch (e) {
                    reject(e as Error);
                }
            });

            panel.webview.postMessage({ type: 'requestSave' });
        });
    }

    private getHtmlForWebview(webview: vscode.Webview): string {
        const extensionUri = this.context.extensionUri;
        const asset = (...p: string[]) =>
            webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'src', 'webview', ...p));

        const styleUri = asset('viewer.css');
        const scriptUri = asset('viewer.js');
        const exceljsUri = asset('libs', 'exceljs.min.js');
        const xlsxUri = asset('libs', 'xlsx.full.min.js');
        const pdfUri = asset('libs', 'pdf.min.js');
        const pdfWorkerUri = asset('libs', 'pdf.worker.min.js');
        const docxUri = asset('libs', 'docx-preview.min.js');
        const jszipUri = asset('libs', 'jszip.min.js');
        const markedUri = asset('libs', 'marked.min.js');
        const html2pdfUri = asset('libs', 'html2pdf.bundle.min.js');
        const htmlDocxUri = asset('libs', 'html-docx.js');

        const nonce = crypto.randomBytes(16).toString('base64');
        const cspSource = webview.cspSource;
        const csp = [
            `default-src 'none'`,
            `img-src ${cspSource} data: blob:`,
            `media-src ${cspSource} blob:`,
            `style-src ${cspSource} 'unsafe-inline'`,
            // 'unsafe-eval' is required by pdf.js / exceljs; inline scripts are nonce-gated.
            `script-src ${cspSource} 'nonce-${nonce}' 'unsafe-eval'`,
            `worker-src ${cspSource} blob:`,
            `font-src ${cspSource}`,
            `connect-src ${cspSource} data: blob:`,
        ].join('; ');

        return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta http-equiv="Content-Security-Policy" content="${csp}">
    <title>Ultimate Document Viewer</title>
    <link rel="stylesheet" href="${styleUri}?v=${nonce}">

    <script nonce="${nonce}">
        // Global error handler for debugging
        window.addEventListener('error', function(e) {
            console.error("Webview uncaught error:", e);
            const errDiv = document.getElementById('error-pane');
            const errMsg = document.getElementById('error-message');
            const loaderDiv = document.getElementById('loader');
            if (errDiv && errMsg) {
                if (loaderDiv) loaderDiv.classList.add('hidden');
                errDiv.classList.remove('hidden');
                document.querySelectorAll('.viewer-pane').forEach(p => {
                    if (p.id !== 'error-pane') p.classList.add('hidden');
                });
                errMsg.textContent = 'Error: ' + e.message + ' (at ' + (e.filename ? e.filename.split('/').pop() : 'inline') + ':' + e.lineno + ')';
            }
        });
    </script>

    <!-- Render libraries (loaded locally from webview assets) -->
    <script nonce="${nonce}" src="${jszipUri}"></script>
    <script nonce="${nonce}" src="${pdfUri}"></script>
    <script nonce="${nonce}">
        try {
            pdfjsLib.GlobalWorkerOptions.workerSrc = '${pdfWorkerUri}';
        } catch (e) {
            console.error("PDF.js worker setup failed:", e);
        }
    </script>
    <script nonce="${nonce}" src="${exceljsUri}"></script>
    <script nonce="${nonce}" src="${xlsxUri}"></script>
    <script nonce="${nonce}" src="${docxUri}"></script>
    <script nonce="${nonce}" src="${markedUri}"></script>
    <script nonce="${nonce}" src="${html2pdfUri}"></script>
    <script nonce="${nonce}" src="${htmlDocxUri}"></script>
</head>
<body>
    <div id="app-container">
        <header id="viewer-header">
            <div class="file-info">
                <span class="file-icon" id="file-icon-badge">📄</span>
                <h3 id="file-name-title">Loading document...</h3>
            </div>
            <div id="toolbar-actions">
                <button id="global-tb-edit" class="tb-btn hidden" title="Toggle Edit Mode" style="font-weight: 500; padding: 4px 12px; border-radius: 4px; background-color: var(--ide-bg); color: var(--ide-fg); border: 1px solid var(--ide-border-color);">Edit</button>
                <button id="global-tb-save" class="tb-btn hidden" title="Save Document" style="font-weight: 500; padding: 4px 12px; border-radius: 4px; background-color: var(--ide-accent); color: #ffffff; border: none;">Save</button>
                <button id="global-tb-pdf" class="tb-btn hidden" title="Download as PDF" style="font-weight: 500; padding: 4px 12px; border-radius: 4px; background-color: var(--ide-bg); color: var(--ide-fg); border: 1px solid var(--ide-border-color);">Download PDF</button>
            </div>
        </header>

        <main id="viewer-body">
            <div id="loader" class="center-content">
                <div class="spinner"></div>
                <p>Loading files into view...</p>
            </div>

            <div id="spreadsheet-viewer" class="viewer-pane hidden">
                <div id="spreadsheet-toolbar" class="toolbar-container">
                    <div class="toolbar-group">
                        <button id="tb-undo" class="tb-btn" title="Undo (Ctrl+Z)">↶</button>
                        <button id="tb-redo" class="tb-btn" title="Redo (Ctrl+Y)">↷</button>
                    </div>
                    <div class="toolbar-separator"></div>
                    <div class="toolbar-group">
                        <select id="tb-font-family" class="tb-select" title="Font Family">
                            <option value="Arial">Arial</option>
                            <option value="Inter">Inter</option>
                            <option value="Roboto">Roboto</option>
                            <option value="Segoe UI">Segoe UI</option>
                            <option value="Times New Roman">Times New Roman</option>
                            <option value="Courier New">Courier New</option>
                            <option value="Georgia">Georgia</option>
                            <option value="Verdana">Verdana</option>
                        </select>
                        <select id="tb-font-size" class="tb-select" title="Font Size">
                            <option value="8">8</option>
                            <option value="9">9</option>
                            <option value="10">10</option>
                            <option value="11">11</option>
                            <option value="12">12</option>
                            <option value="14">14</option>
                            <option value="16">16</option>
                            <option value="18">18</option>
                            <option value="20">20</option>
                            <option value="24">24</option>
                        </select>
                    </div>
                    <div class="toolbar-separator"></div>
                    <div class="toolbar-group">
                        <button id="tb-bold" class="tb-btn tb-toggle" title="Bold (Ctrl+B)"><b>B</b></button>
                        <button id="tb-italic" class="tb-btn tb-toggle" title="Italic (Ctrl+I)"><i>I</i></button>
                        <button id="tb-underline" class="tb-btn tb-toggle" title="Underline (Ctrl+U)"><u>U</u></button>
                        <button id="tb-strike" class="tb-btn tb-toggle" title="Strikethrough"><s>S</s></button>
                    </div>
                    <div class="toolbar-separator"></div>
                    <div class="toolbar-group">
                        <div class="tb-color-picker-wrapper">
                            <button id="tb-text-color-btn" class="tb-btn" title="Text Color">
                                <span class="color-icon-text">A</span>
                                <span id="tb-text-color-indicator" class="color-underline" style="background-color: var(--fg-color)"></span>
                            </button>
                            <input type="color" id="tb-text-color" style="opacity: 0; position: absolute; width: 0; height: 0; pointer-events: none;">
                        </div>
                        <div class="tb-color-picker-wrapper">
                            <button id="tb-fill-color-btn" class="tb-btn" title="Fill Color">
                                <span class="color-icon-fill">🎨</span>
                                <span id="tb-fill-color-indicator" class="color-underline" style="background-color: transparent"></span>
                            </button>
                            <input type="color" id="tb-fill-color" style="opacity: 0; position: absolute; width: 0; height: 0; pointer-events: none;">
                        </div>
                    </div>
                    <div class="toolbar-separator"></div>
                    <div class="toolbar-group">
                        <button id="tb-align-left" class="tb-btn tb-toggle" title="Align Left">Align L</button>
                        <button id="tb-align-center" class="tb-btn tb-toggle" title="Align Center">Align C</button>
                        <button id="tb-align-right" class="tb-btn tb-toggle" title="Align Right">Align R</button>
                    </div>
                    <div class="toolbar-separator"></div>
                    <div class="toolbar-group">
                        <button id="tb-wrap" class="tb-btn tb-toggle" title="Text Wrap">Wrap</button>
                        <button id="tb-merge" class="tb-btn" title="Merge Cells (Select a range first)">Merge</button>
                    </div>
                    <div class="toolbar-separator"></div>
                    <div class="toolbar-group">
                        <button id="tb-add-row" class="tb-btn" title="Insert Row Below">+ Row</button>
                        <button id="tb-del-row" class="tb-btn" title="Delete Selected Row">- Row</button>
                        <button id="tb-add-col" class="tb-btn" title="Insert Column Right">+ Col</button>
                        <button id="tb-del-col" class="tb-btn" title="Delete Selected Column">- Col</button>
                    </div>
                    <div class="toolbar-separator"></div>
                    <div class="toolbar-group" style="margin-left: auto; display: flex; gap: 8px;">
                        <input type="text" id="sheet-search-input" placeholder="Search data in sheet...">
                        <span id="sheet-search-results"></span>
                    </div>
                </div>

                <div id="formula-bar">
                    <div id="formula-cell-indicator" title="Active Cell">A1</div>
                    <div class="formula-fx-symbol">fx</div>
                    <input type="text" id="formula-input" placeholder="Enter text or formula...">
                </div>

                <div id="spreadsheet-grid-container">
                    <table id="spreadsheet-table"></table>
                </div>

                <div id="spreadsheet-bottom-bar">
                    <div id="sheet-tabs" class="tab-bar"></div>
                    <div id="spreadsheet-status-stats">
                        <span id="status-selection-info" class="status-stat-item">No selection</span>
                        <span id="status-stat-count" class="status-stat-item hidden"></span>
                        <span id="status-stat-sum" class="status-stat-item hidden"></span>
                        <span id="status-stat-avg" class="status-stat-item hidden"></span>
                    </div>
                </div>
            </div>

            <div id="pdf-viewer" class="viewer-pane hidden">
                <div class="pdf-controls">
                    <button id="pdf-prev">Previous</button>
                    <span id="pdf-page-num">Page 1 of 1</span>
                    <button id="pdf-next">Next</button>
                    <button id="pdf-zoom-in">Zoom In</button>
                    <button id="pdf-zoom-out">Zoom Out</button>
                </div>
                <div id="pdf-canvas-container">
                    <canvas id="pdf-canvas"></canvas>
                </div>
            </div>

            <div id="docx-viewer" class="viewer-pane hidden">
                <div id="docx-toolbar" class="toolbar-container hidden">
                    <div class="toolbar-group">
                        <button id="docx-tb-undo" class="tb-btn" title="Undo (Ctrl+Z)">↶</button>
                        <button id="docx-tb-redo" class="tb-btn" title="Redo (Ctrl+Y)">↷</button>
                    </div>
                    <div class="toolbar-separator"></div>
                    <div class="toolbar-group">
                        <select id="docx-tb-font-family" class="tb-select" title="Font Family">
                            <option value="Arial">Arial</option>
                            <option value="Inter">Inter</option>
                            <option value="Roboto">Roboto</option>
                            <option value="Times New Roman">Times New Roman</option>
                            <option value="Courier New">Courier New</option>
                            <option value="Georgia">Georgia</option>
                            <option value="Verdana">Verdana</option>
                        </select>
                        <select id="docx-tb-font-size" class="tb-select" title="Font Size">
                            <option value="1">Small</option>
                            <option value="3">Normal</option>
                            <option value="5">Large</option>
                            <option value="7">Huge</option>
                        </select>
                    </div>
                    <div class="toolbar-separator"></div>
                    <div class="toolbar-group">
                        <button id="docx-tb-bold" class="tb-btn" title="Bold (Ctrl+B)"><b>B</b></button>
                        <button id="docx-tb-italic" class="tb-btn" title="Italic (Ctrl+I)"><i>I</i></button>
                        <button id="docx-tb-underline" class="tb-btn" title="Underline (Ctrl+U)"><u>U</u></button>
                        <button id="docx-tb-strike" class="tb-btn" title="Strikethrough"><s>S</s></button>
                    </div>
                    <div class="toolbar-separator"></div>
                    <div class="toolbar-group">
                        <div class="tb-color-picker-wrapper">
                            <button id="docx-tb-text-color-btn" class="tb-btn" title="Text Color">
                                <span class="color-icon-text">A</span>
                                <span id="docx-tb-text-color-indicator" class="color-underline" style="background-color: #000000"></span>
                            </button>
                            <input type="color" id="docx-tb-text-color" style="opacity: 0; position: absolute; width: 0; height: 0; pointer-events: none;">
                        </div>
                        <div class="tb-color-picker-wrapper">
                            <button id="docx-tb-fill-color-btn" class="tb-btn" title="Highlight Color">
                                <span class="color-icon-fill">🎨</span>
                                <span id="docx-tb-fill-color-indicator" class="color-underline" style="background-color: transparent"></span>
                            </button>
                            <input type="color" id="docx-tb-fill-color" style="opacity: 0; position: absolute; width: 0; height: 0; pointer-events: none;">
                        </div>
                    </div>
                    <div class="toolbar-separator"></div>
                    <div class="toolbar-group">
                        <button id="docx-tb-align-left" class="tb-btn" title="Align Left">Align L</button>
                        <button id="docx-tb-align-center" class="tb-btn" title="Align Center">Align C</button>
                        <button id="docx-tb-align-right" class="tb-btn" title="Align Right">Align R</button>
                        <button id="docx-tb-align-justify" class="tb-btn" title="Justify">Justify</button>
                    </div>
                    <div class="toolbar-separator"></div>
                    <div class="toolbar-group">
                        <button id="docx-tb-list-bullet" class="tb-btn" title="Bullet List">• List</button>
                        <button id="docx-tb-list-check" class="tb-btn" title="Numbered List">1. List</button>
                    </div>
                </div>
                <div id="docx-container-wrapper">
                    <div id="docx-container"></div>
                </div>
            </div>

            <div id="markdown-viewer" class="viewer-pane hidden">
                <div id="markdown-toolbar" class="toolbar-container hidden">
                    <div class="toolbar-group">
                        <button id="md-tb-undo" class="tb-btn" title="Undo (Ctrl+Z)">↶</button>
                        <button id="md-tb-redo" class="tb-btn" title="Redo (Ctrl+Y)">↷</button>
                    </div>
                    <div class="toolbar-separator"></div>
                    <div class="toolbar-group">
                        <button id="md-tb-bold" class="tb-btn" title="Bold"><b>B</b></button>
                        <button id="md-tb-italic" class="tb-btn" title="Italic"><i>I</i></button>
                        <button id="md-tb-strike" class="tb-btn" title="Strikethrough"><s>S</s></button>
                        <button id="md-tb-code" class="tb-btn" title="Inline Code"><code>&lt;/&gt;</code></button>
                    </div>
                    <div class="toolbar-separator"></div>
                    <div class="toolbar-group">
                        <button id="md-tb-h1" class="tb-btn" title="Heading 1">H1</button>
                        <button id="md-tb-h2" class="tb-btn" title="Heading 2">H2</button>
                        <button id="md-tb-h3" class="tb-btn" title="Heading 3">H3</button>
                    </div>
                    <div class="toolbar-separator"></div>
                    <div class="toolbar-group">
                        <button id="md-tb-link" class="tb-btn" title="Insert Link">🔗 Link</button>
                        <button id="md-tb-quote" class="tb-btn" title="Insert Blockquote">“ Quote</button>
                        <button id="md-tb-list-bullet" class="tb-btn" title="Bullet List">• List</button>
                        <button id="md-tb-list-num" class="tb-btn" title="Numbered List">1. List</button>
                        <button id="md-tb-table" class="tb-btn" title="Insert Table">田 Table</button>
                    </div>
                </div>
                <div id="markdown-body-wrapper">
                    <div id="markdown-container" class="markdown-body"></div>
                    <textarea id="markdown-editor" class="hidden"></textarea>
                </div>
            </div>

            <div id="zip-viewer" class="viewer-pane hidden">
                <div class="zip-layout">
                    <aside id="zip-sidebar">
                        <div class="zip-sidebar-title">Archive Contents</div>
                        <ul id="zip-tree" class="tree-view"></ul>
                    </aside>
                    <section id="zip-content-preview">
                        <div class="center-content" id="zip-preview-empty">
                            <p>Select a file in the sidebar to preview its contents</p>
                        </div>
                        <div id="zip-text-preview" class="hidden">
                            <pre><code id="zip-code-block"></code></pre>
                        </div>
                        <div id="zip-image-preview" class="hidden center-content">
                            <img id="zip-preview-img" src="" alt="Zip preview">
                        </div>
                    </section>
                </div>
            </div>

            <div id="media-viewer" class="viewer-pane hidden center-content">
                <div id="media-player-container">
                    <!-- Dynamic audio/video element injected here -->
                </div>
            </div>

            <div id="image-viewer" class="viewer-pane hidden center-content">
                <img id="image-preview" src="" alt="Image preview" style="max-width: 100%; max-height: 100%; object-fit: contain;">
            </div>

            <div id="error-pane" class="viewer-pane hidden center-content">
                <div class="error-card">
                    <span class="error-icon">⚠️</span>
                    <h4>Failed to load file</h4>
                    <p id="error-message"></p>
                </div>
            </div>
        </main>
    </div>

    <script nonce="${nonce}" src="${scriptUri}?v=${nonce}"></script>
</body>
</html>`;
    }
}
