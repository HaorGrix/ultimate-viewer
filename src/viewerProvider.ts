import * as vscode from 'vscode';
import * as path from 'path';

export class UltimateViewerProvider implements vscode.CustomReadonlyEditorProvider {
    public static register(context: vscode.ExtensionContext): vscode.Disposable {
        const provider = new UltimateViewerProvider(context);
        return vscode.window.registerCustomEditorProvider('ultimateViewer.preview', provider);
    }

    constructor(private readonly context: vscode.ExtensionContext) {}

    // Required by CustomReadonlyEditorProvider: creates a document representation
    async openCustomDocument(
        uri: vscode.Uri,
        openContext: vscode.CustomDocumentOpenContext,
        token: vscode.CancellationToken
    ): Promise<vscode.CustomDocument> {
        return {
            uri,
            dispose: () => {}
        };
    }

    // Required by CustomReadonlyEditorProvider: sets up the editor panel UI
    async resolveCustomEditor(
        document: vscode.CustomDocument,
        webviewPanel: vscode.WebviewPanel,
        token: vscode.CancellationToken
    ): Promise<void> {
        // Configure webview options
        webviewPanel.webview.options = {
            enableScripts: true,
            localResourceRoots: [
                vscode.Uri.joinPath(this.context.extensionUri, 'src', 'webview'),
                ...(vscode.workspace.workspaceFolders || []).map(folder => folder.uri)
            ]
        };

        // Set the webview HTML content
        webviewPanel.webview.html = this.getHtmlForWebview(webviewPanel.webview);

        const fileName = path.basename(document.uri.fsPath);
        const fileExtension = path.extname(document.uri.fsPath).toLowerCase().substring(1);

        // Read file contents
        let fileData: Uint8Array;
        try {
            fileData = await vscode.workspace.fs.readFile(document.uri);
        } catch (e: any) {
            vscode.window.showErrorMessage('Failed to read file contents: ' + e.message);
            return;
        }

        // Send initialization message to the webview once it is ready
        webviewPanel.webview.onDidReceiveMessage(async (message) => {
            if (message.type === 'ready') {
                webviewPanel.webview.postMessage({
                    type: 'init',
                    fileName: fileName,
                    fileExtension: fileExtension,
                    // Base64 is the most robust way to serialize binary data over postMessage
                    // preventing any truncation or memory limits associated with Array.from
                    fileBase64: Buffer.from(fileData).toString('base64')
                });
            } else if (message.type === 'save') {
                try {
                    const data = new Uint8Array(message.data);
                    await vscode.workspace.fs.writeFile(document.uri, data);
                    vscode.window.setStatusBarMessage('Document saved successfully.', 3000);
                } catch (e: any) {
                    vscode.window.showErrorMessage('Failed to save document: ' + e.message);
                }
            }
        });
    }

    private getHtmlForWebview(webview: vscode.Webview): string {
        const extensionUri = this.context.extensionUri;

        // Get URIs for local resources in src/webview
        const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'src', 'webview', 'viewer.css'));
        const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'src', 'webview', 'viewer.js'));
        const exceljsUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'src', 'webview', 'libs', 'exceljs.min.js'));
        const xlsxUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'src', 'webview', 'libs', 'xlsx.full.min.js'));
        const pdfUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'src', 'webview', 'libs', 'pdf.min.js'));
        const pdfWorkerUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'src', 'webview', 'libs', 'pdf.worker.min.js'));
        const docxUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'src', 'webview', 'libs', 'docx-preview.min.js'));
        const jszipUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'src', 'webview', 'libs', 'jszip.min.js'));
        const markedUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'src', 'webview', 'libs', 'marked.min.js'));
        const html2pdfUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'src', 'webview', 'libs', 'html2pdf.bundle.min.js'));
        const htmlDocxUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'src', 'webview', 'libs', 'html-docx.js'));

        // We can inject stylesheet and script URIs into the HTML file.
        // Let's create a robust template.
        const nonce = Date.now().toString();
        const cspSource = webview.cspSource;
        return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${cspSource} data: blob:; style-src ${cspSource} 'unsafe-inline'; script-src ${cspSource} 'unsafe-inline' 'unsafe-eval'; connect-src ${cspSource} data: blob:;">
    <title>Ultimate Document Viewer</title>
    <!-- Modern Tailwind-like HSL colors, Inter font, custom layouts -->
    <link rel="stylesheet" href="${styleUri}?v=${nonce}">
    
    <script>
        // Global error handler for debugging
        window.addEventListener('error', function(e) {
            console.error("Webview uncaught error:", e);
            const errDiv = document.getElementById('error-pane');
            const errMsg = document.getElementById('error-message');
            const loaderDiv = document.getElementById('loader');
            if (errDiv && errMsg) {
                if (loaderDiv) loaderDiv.classList.add('hidden');
                errDiv.classList.remove('hidden');
                // Hide other panes
                document.querySelectorAll('.viewer-pane').forEach(p => {
                    if (p.id !== 'error-pane') p.classList.add('hidden');
                });
                errMsg.textContent = 'Error: ' + e.message + ' (at ' + (e.filename ? e.filename.split('/').pop() : 'inline') + ':' + e.lineno + ')';
            }
        });
    </script>
    
    <!-- Render libraries (loaded locally from webview assets) -->
    <!-- JSZip (Zip archives) -->
    <script src="${jszipUri}"></script>
    <!-- PDF.js (Mozilla PDF viewer) -->
    <script src="${pdfUri}"></script>
    <script>
        // Set worker path for PDF.js safely
        try {
            pdfjsLib.GlobalWorkerOptions.workerSrc = '${pdfWorkerUri}';
        } catch (e) {
            console.error("PDF.js worker setup failed:", e);
        }
    </script>
    <script src="${exceljsUri}"></script>
    <script src="${xlsxUri}"></script>
    <script src="${docxUri}"></script>
    <script src="${markedUri}"></script>
    <script src="${html2pdfUri}"></script>
    <script src="${htmlDocxUri}"></script>
</head>
<body>
    <div id="app-container">
        <!-- Header status bar -->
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

        <!-- Main rendering viewport -->
        <main id="viewer-body">
            <div id="loader" class="center-content">
                <div class="spinner"></div>
                <p>Loading files into view...</p>
            </div>

            <!-- Viewer Containers -->
            <div id="spreadsheet-viewer" class="viewer-pane hidden">
                <!-- Sheets Formatting Toolbar -->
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

                <!-- Google Sheets Formula Bar -->
                <div id="formula-bar">
                    <div id="formula-cell-indicator" title="Active Cell">A1</div>
                    <div class="formula-fx-symbol">fx</div>
                    <input type="text" id="formula-input" placeholder="Enter text or formula...">
                </div>

                <!-- Spreadsheet Grid container -->
                <div id="spreadsheet-grid-container">
                    <table id="spreadsheet-table"></table>
                </div>

                <!-- Spreadsheet Bottom status/tabs bar -->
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
                <!-- DOCX Formatting Toolbar -->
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
                <!-- DOCX Container wrapper for scrolling -->
                <div id="docx-container-wrapper">
                    <div id="docx-container"></div>
                </div>
            </div>

            <div id="markdown-viewer" class="viewer-pane hidden">
                <!-- Markdown Formatting Toolbar -->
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

            <div id="error-pane" class="viewer-pane hidden center-content">
                <div class="error-card">
                    <span class="error-icon">⚠️</span>
                    <h4>Failed to load file</h4>
                    <p id="error-message"></p>
                </div>
            </div>
        </main>
    </div>

    <!-- Main webview logic script -->
    <script src="${scriptUri}?v=${nonce}"></script>
</body>
</html>`;
    }
}
