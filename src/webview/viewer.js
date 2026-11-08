// Main Webview Script for Ultimate Document Viewer
(function() {
    const vscode = acquireVsCodeApi();

    // Forward warnings and errors from the page to the host's "Ultimate Viewer" log: webview consoles are
    // otherwise hidden, which makes field problems hard to diagnose.
    ['warn', 'error'].forEach((level) => {
        const original = console[level].bind(console);
        console[level] = (...args) => {
            original(...args);
            try {
                vscode.postMessage({ type: 'log', level, message: args.map((a) => (a && a.stack) || String(a)).join(' ') });
            } catch { /* logging must never break the viewer */ }
        };
    });
    window.addEventListener('unhandledrejection', (e) => console.error('Unhandled rejection:', e.reason));

    // Cell text colours depend on the theme (an author's black text vanishes on a dark theme), so they are
    // recomputed on every render and every theme change.
    function paintCellColors(scope) {
        const themeBg = UVTheme.readToken(document, '--uv-bg') || UVTheme.WHITE;
        (scope || document).querySelectorAll('#spreadsheet-table td').forEach((td) => {
            const fill = td.dataset.fill ? UVTheme.parseColor(td.dataset.fill) : null;
            const font = td.dataset.font ? UVTheme.parseColor(td.dataset.font) : null;
            const color = UVTheme.cellTextColor(font, fill, themeBg);
            td.style.color = color ? UVTheme.toCss(color) : '';
        });
    }

    const btnAppearance = document.getElementById('global-tb-appearance');

    function setPageAppearance(match) {
        document.body.classList.toggle('page-match-theme', match);
        btnAppearance.setAttribute('aria-pressed', String(match));
        const label = UVI18n.t(match ? 'Original colours' : 'Match theme colours');
        btnAppearance.title = label;
        btnAppearance.setAttribute('aria-label', label);
    }
    btnAppearance.addEventListener('click', () => setPageAppearance(!document.body.classList.contains('page-match-theme')));

    // The rich renderer needs libraries that only Markdown pages load (see html.ts); other pages use the plain one.
    const richMarkdown = typeof hljs !== 'undefined' && typeof katex !== 'undefined' && typeof mermaid !== 'undefined' && window.UVMarkdownRich
        ? UVMarkdown.createRichRenderer({ marked, DOMPurify, hljs, katex, mermaid }, { openLink: (url) => vscode.postMessage({ type: 'openLink', url }) })
        : null;
    let markdownContainerEl = null;
    let markdownToc = null;

    UVTheme.watch(document, () => {
        paintCellColors();
        if (richMarkdown && markdownContainerEl) richMarkdown.rerenderDiagrams(markdownContainerEl);
    });

    const renderMarkdownSafe = UVMarkdown.createRenderer(marked, DOMPurify);


    // Sends document bytes to the host as a transferable ArrayBuffer (no Array.from copy).
    function postSave(bytes) {
        const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        vscode.postMessage({ type: 'save', data: buffer }, [buffer]);
    }

    // ==========================================
    // XML DOMParser Patch for malformed DOCX files
    // DOCX files often contain unclosed tags or unescaped characters that Word ignores 
    // but strict browser DOMParsers reject, resulting in rendering 'parsererror' text.
    // ==========================================
    const originalParse = window.DOMParser.prototype.parseFromString;
    window.DOMParser.prototype.parseFromString = function(str, type) {
        if (type === 'application/xml' || type === 'text/xml') {
            // Fix unescaped ampersands
            str = str.replace(/&(?!(?:apos|quot|[gl]t|amp);|#)/g, '&amp;');
            // Fix unclosed <w:t> tags right before </w:r>
            str = str.replace(/<w:t([^>]*)>([^<]*?)<\/w:r>/g, '<w:t$1>$2</w:t></w:r>');
        }
        return originalParse.call(this, str, type);
    };

    // ==========================================
    // State & DOM Elements

    // DOM Elements
    const loader = document.getElementById('loader');
    const fileNameTitle = document.getElementById('file-name-title');
    const fileIconBadge = document.getElementById('file-icon-badge');
    const btnGlobalEdit = document.getElementById('global-tb-edit');
    const btnGlobalSave = document.getElementById('global-tb-save');
    const btnGlobalPdf = document.getElementById('global-tb-pdf');

    const spreadsheetPane = document.getElementById('spreadsheet-viewer');
    const pdfPane = document.getElementById('pdf-viewer');
    const docxPane = document.getElementById('docx-viewer');
    const zipPane = document.getElementById('zip-viewer');
    const mediaPane = document.getElementById('media-viewer');
    const markdownPane = document.getElementById('markdown-viewer');
    const pptxPane = document.getElementById('pptx-viewer');
    const docPane = document.getElementById('doc-viewer');
    const fallbackPane = document.getElementById('fallback-viewer');
    const mdContainer = document.getElementById('markdown-container');
    const mdEditor = document.getElementById('markdown-editor');
    const imagePane = document.getElementById('image-viewer');

    let pdfHandle = null;

    // State
    let fileData = {
        name: '',
        ext: '',
        bytes: null,
        resourceUri: null // set for streamed media/image instead of bytes
    };

    // Initialize communication
    window.addEventListener('message', event => {
        const message = event.data;
        switch (message.type) {
            case 'init':
                fileData.name = message.fileName;
                fileData.ext = message.fileExtension;
                fileData.bytes = null;
                fileData.readOnly = Boolean(message.readOnly);
                fileData.editBlocked = message.editBlocked || null;
                fileData.editLimitMb = message.editLimitMb || null;
                fileData.textFormat = null;
                resetEditHistory();
                if (pdfHandle) { pdfHandle.destroy(); pdfHandle = null; }
                document.body.classList.toggle('read-only', fileData.readOnly);
                fileData.resourceUri = null;

                setPageAppearance(message.pageAppearance === 'match-theme');
                UVI18n.setLanguage(message.language);
                document.documentElement.lang = UVI18n.pick(message.language);
                UVA11y.apply(document.body);
                UVI18n.translateDom(document.body);

                if (message.resourceUri) {
                    // Large media/images are streamed directly by URL (no base64 in memory).
                    fileData.resourceUri = message.resourceUri;
                } else if (message.fileBytes && message.fileBytes.byteLength > 0 && !message.fileBase64) {
                    // Sent as binary: no base64 inflation and no decode loop.
                    fileData.bytes = message.fileBytes instanceof Uint8Array ? message.fileBytes : new Uint8Array(message.fileBytes);
                } else if (message.fileBase64 && message.fileBase64.length > 0) {
                    const binaryString = atob(message.fileBase64);
                    const len = binaryString.length;
                    const bytes = new Uint8Array(len);
                    for (let i = 0; i < len; i++) {
                        bytes[i] = binaryString.charCodeAt(i);
                    }
                    fileData.bytes = bytes;
                    console.log(`[UltimateViewer] Received ${fileData.bytes.byteLength} bytes for ${message.fileName}`);
                } else {
                    console.error('[UltimateViewer] no file content in init message!');
                }

                // Update header
                fileNameTitle.textContent = fileData.name;
                updateIconBadge(fileData.ext);

                // Load file
                loadDocument();
                break;

            case 'loadError':
                showError(new Error(message.message || 'Failed to load file'));
                break;

            case 'requestSave':
                // The host (Ctrl+S / Save As) asked for the current document bytes.
                performSave();
                break;

            case 'undo':
                routeUndoRedo('undo');
                break;

            case 'redo':
                routeUndoRedo('redo');
                break;
        }
    });

    // Notify backend we are ready to receive data
    vscode.postMessage({ type: 'ready' });

    // Report in-place edits so the host can drive the dirty indicator / Ctrl+S
    // (spreadsheets auto-save on edit, so they are intentionally excluded here).
    document.addEventListener('input', (e) => {
        const t = e.target;
        if (t && t.closest && t.closest('#markdown-editor, #docx-container')) {
            vscode.postMessage({ type: 'contentChanged' });
        }
    }, true);

    // Forward host undo/redo to the active editor's existing toolbar buttons.
    function routeUndoRedo(kind) {
        let btnId = null;
        if (!markdownPane.classList.contains('hidden')) {
            btnId = kind === 'undo' ? 'md-tb-undo' : 'md-tb-redo';
        } else if (!docxPane.classList.contains('hidden')) {
            btnId = kind === 'undo' ? 'docx-tb-undo' : 'docx-tb-redo';
        } else if (!spreadsheetPane.classList.contains('hidden')) {
            btnId = kind === 'undo' ? 'tb-undo' : 'tb-redo';
        } else if (pdfHandle && !pdfPane.classList.contains('hidden')) {
            pdfHandle[kind]();
        }
        const btn = btnId && document.getElementById(btnId);
        if (btn) btn.click();
    }

    // Unified save: produces correct bytes per file type and posts them to the host.
    async function performSave() {
        try {
            if (['xlsx', 'xls', 'csv', 'tsv'].includes(fileData.ext)) {
                // Correct per-type serialization (CSV/TSV as text, xlsx as binary).
                await serializeAndPostWorkbook();
            } else if (fileData.ext === 'md' || fileData.ext === 'markdown') {
                const textToSave = isMdEditing ? mdEditor.value : mdRawText;
                const data = UVFormats.encodeTextFile(textToSave, fileData.textFormat);
                postSave(data);
            } else if (fileData.ext === 'docx') {
                const container = document.getElementById('docx-container');
                const xhtmlContent = cleanHtmlToXhtml(container.innerHTML);
                const docxBlob = htmlDocx.asBlob(xhtmlContent);
                const arrayBuffer = await docxBlob.arrayBuffer();
                postSave(new Uint8Array(arrayBuffer));
            } else if (fileData.ext === 'pdf' && pdfHandle && pdfHandle.editable) {
                postSave(await pdfHandle.save());
            }
            // zip / media / image are read-only — nothing to save.
        } catch (err) {
            console.error('Save error:', err);
            vscode.postMessage({ type: 'error', message: 'Save failed: ' + err.message });
        }
    }

    function updateIconBadge(ext) {
        let icon = '📄';
        if (['xlsx', 'xls', 'csv', 'tsv'].includes(ext)) {
            icon = '📊';
        } else if (ext === 'pdf') {
            icon = '📕';
        } else if (ext === 'docx') {
            icon = '📘';
        } else if (ext === 'md' || ext === 'markdown') {
            icon = '📝';
        } else if (ext === 'zip') {
            icon = '📦';
        } else if (['mp3', 'wav'].includes(ext)) {
            icon = '🎵';
        } else if (['mp4', 'mov', 'webm'].includes(ext)) {
            icon = '🎥';
        } else if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg'].includes(ext)) {
            icon = '🖼️';
        }
        fileIconBadge.textContent = icon;
    }

    function showPane(pane) {
        loader.classList.add('hidden');
        document.querySelectorAll('.viewer-pane').forEach((p) => p.classList.add('hidden'));

        // Reset global buttons
        btnGlobalEdit.classList.add('hidden');
        btnGlobalSave.classList.add('hidden');
        btnGlobalPdf.classList.add('hidden');

        // Reset toolbars
        const docxToolbar = document.getElementById('docx-toolbar');
        const mdToolbar = document.getElementById('markdown-toolbar');
        if (docxToolbar) docxToolbar.classList.add('hidden');
        if (mdToolbar) mdToolbar.classList.add('hidden');

        if (pane === markdownPane) {
            btnGlobalEdit.classList.remove('hidden');
            btnGlobalSave.classList.remove('hidden');
            btnGlobalPdf.classList.remove('hidden');
        } else if (pane === docxPane) {
            btnGlobalEdit.classList.remove('hidden');
            btnGlobalSave.classList.remove('hidden');
        } else if (pane === spreadsheetPane) {
            btnGlobalSave.classList.remove('hidden');
        }

        // Only PDF and Word pages have a fixed (white) page colour that can be matched to the theme.
        if (pane === pdfPane || pane === docxPane) btnAppearance.classList.remove('hidden');
        if (fileData.readOnly) {
            btnGlobalEdit.classList.add('hidden');
            btnGlobalSave.classList.add('hidden');
        }

        pane.classList.remove('hidden');
    }

    // ==========================================
    // Choosing a viewer. The file's content decides, not its name, and a file that cannot be opened with
    // its viewer is shown as a preview instead. Nothing ends in an error page.
    // ==========================================
    const KIND_EXTENSION = { jpeg: 'jpg', markdown: 'md' };
    const TEXT_KINDS = new Set(['text', 'json', 'html']);
    const SPREADSHEET_KINDS = new Set(['xlsx', 'xls', 'ods', 'csv', 'tsv']);
    const IMAGE_KINDS = new Set(['png', 'jpg', 'gif', 'webp', 'bmp', 'ico', 'avif', 'svg']);
    const MEDIA_KINDS = new Set(['mp3', 'wav', 'mp4', 'mov', 'webm']);
    const DOCUMENT_KINDS = new Set(['rtf', 'odt', 'odp', 'epub', 'eml']);

    /** Works out what the file really is. Without bytes (streamed files) only the extension is known. */
    async function detectKind() {
        const ext = fileData.ext;
        if (!fileData.bytes) return KIND_EXTENSION[ext] || ext;
        const sniffed = (await UVFormats.sniff(fileData.bytes, fileData.name, JSZip)).kind;
        const kind = KIND_EXTENSION[sniffed] || sniffed;
        if (TEXT_KINDS.has(kind) || kind === 'svg') {
            if (['md', 'markdown'].includes(ext)) return 'md';
            if (ext === 'csv' || ext === 'tsv') return ext;
            if (ext === 'svg') return 'svg';
            return 'text';
        }
        if (kind === 'ole' && (ext === 'xls' || ext === 'xlsx')) return 'xls';
        return kind;
    }

    async function renderKind(kind) {
        if (kind === 'pdf') { fileData.ext = 'pdf'; return renderPDF(); }
        if (SPREADSHEET_KINDS.has(kind)) { fileData.ext = kind; return renderSpreadsheet(); }
        if (kind === 'docx') { fileData.ext = 'docx'; return renderDocx(); }
        if (kind === 'pptx') { fileData.ext = 'pptx'; return renderPptx(); }
        if (kind === 'md') { fileData.ext = fileData.ext === 'markdown' ? 'markdown' : 'md'; return renderMarkdown(); }
        if (kind === 'zip') { fileData.ext = 'zip'; return renderZip(); }
        if (kind === 'tar') { fileData.ext = 'tar'; return renderTar(fileData.bytes); }
        if (kind === 'gzip') { fileData.ext = 'gz'; return renderGzip(); }
        if (DOCUMENT_KINDS.has(kind)) { fileData.ext = kind; return renderDocumentKind(kind); }
        if (IMAGE_KINDS.has(kind)) { fileData.ext = kind; return renderImage(); }
        if (MEDIA_KINDS.has(kind)) { fileData.ext = kind; return renderMedia(); }
        return showFallback(null, kind);
    }

    async function loadDocument() {
        let kind = 'binary';
        try {
            kind = await detectKind();
            await renderKind(kind);
            vscode.postMessage({ type: 'rendered' });
        } catch (err) {
            console.error('Error rendering document:', err);
            await showFallback(err, kind);
            vscode.postMessage({ type: 'renderFailed', message: String((err && err.message) || err) });
        }
    }

    /** Bytes to preview: the file itself, or the start of a streamed file. */
    async function bytesForPreview() {
        if (fileData.bytes) return fileData.bytes;
        if (!fileData.resourceUri) return null;
        try {
            const response = await fetch(fileData.resourceUri);
            return new Uint8Array((await response.arrayBuffer()).slice(0, 1048576));
        } catch (error) {
            console.warn('Could not read the file for a preview:', error);
            return null;
        }
    }

    /**
     * Shows what a file is and a preview of it, with ways to open it elsewhere.
     * @param {Error|null} err why the normal viewer could not be used, or null when the file simply has no viewer
     * @param {string} kind the detected kind
     * @param {{preview?: boolean}} [options]
     */
    async function showFallback(err, kind, options) {
        const t = UVI18n.t;
        const info = UVFormats.describe(kind);
        const bytes = (options && options.preview === false) ? null : await bytesForPreview();
        const sniffed = bytes ? (await UVFormats.sniff(bytes, fileData.name, JSZip)).kind : 'binary';
        const asText = bytes && (TEXT_KINDS.has(sniffed) || sniffed === 'svg');
        const reason = err
            ? t("This file could not be opened as {type}: {reason} Here is a preview instead.", { type: t(info.label), reason: String(err.message || err).replace(/\s*$/, '.').replace(/\.\.$/, '.') })
            : null;
        UVFallback.show(document, {
            title: fileData.name,
            label: t(info.label),
            size: bytes ? bytes.length : undefined,
            reason,
            bytes,
            mode: bytes ? (asText ? 'text' : 'hex') : 'none',
            isJson: sniffed === 'json' || fileData.ext === 'json',
            t,
            hexDump: UVFormats.hexDump,
            actions: {
                openAsText: () => vscode.postMessage({ type: 'openAsText' }),
                openExternal: () => vscode.postMessage({ type: 'openExternal' }),
                reveal: () => vscode.postMessage({ type: 'reveal' }),
            },
        });
        showPane(fallbackPane);
    }

    /** The host could not give us the file (too large, unreadable). Say so plainly and offer the other ways in. */
    function showError(err) {
        void showFallback(err, 'binary', { preview: false });
    }

    // ---- extra formats -------------------------------------------------

    let pptxHandle = null;

    async function renderPptx() {
        if (!fileData.bytes) throw new Error('No file content loaded');
        const root = document.getElementById('pptx-root');
        if (pptxHandle) pptxHandle.destroy();
        root.textContent = '';
        showPane(pptxPane);
        pptxHandle = await UVPptx.render(JSZip, fileData.bytes, root, { t: UVI18n.t });
    }

    function showDocumentPane(note) {
        const noteEl = document.getElementById('doc-note');
        noteEl.textContent = note || '';
        noteEl.classList.toggle('hidden', !note);
        showPane(docPane);
    }

    async function renderDocumentKind(kind) {
        if (!fileData.bytes) throw new Error('No file content loaded');
        const body = document.getElementById('doc-body');
        const sanitize = (html) => DOMPurify.sanitize(html, UVMarkdown.SANITIZE_OPTIONS);
        let parsed;
        if (kind === 'rtf') parsed = UVFormats.parseRtf(fileData.bytes);
        else if (kind === 'eml') parsed = UVFormats.parseEml(fileData.bytes);
        else if (kind === 'epub') parsed = await UVFormats.parseEpub(JSZip, fileData.bytes);
        else parsed = await UVFormats.parseOpenDocument(JSZip, fileData.bytes);
        UVDocs.renderDocument(kind, parsed, body, { t: UVI18n.t, sanitize });
        showDocumentPane();
    }

    async function renderTar(bytes) {
        const entries = UVFormats.listTar(bytes);
        if (entries.length === 0) throw new Error('The archive has no entries');
        currentZip = UVDocs.tarAsZipLike(bytes, entries, UVFormats.readTarEntry);
        renderZipTree();
        showPane(zipPane);
    }

    async function renderGzip() {
        if (!fileData.bytes) throw new Error('No file content loaded');
        const raw = await UVFormats.gunzip(fileData.bytes);
        const inner = (await UVFormats.sniff(raw, fileData.name.replace(/\.(gz|tgz)$/i, ''), JSZip)).kind;
        if (inner === 'tar') return renderTar(raw);
        fileData.bytes = raw;
        fileData.name = fileData.name.replace(/\.(gz|tgz)$/i, '');
        fileData.ext = fileData.name.split('.').pop().toLowerCase();
        return renderKind(await detectKind());
    }

    // ==========================================
    // 1. Spreadsheet Viewer Logic
    // ==========================================
    let currentWorkbook = null;
    let currentSheetIndex = 0;
    let activeRow = 1;
    let activeCol = 1;
    let startSelectionRow = 1;
    let startSelectionCol = 1;
    let endSelectionRow = 1;
    let endSelectionCol = 1;
    let isSelectingRange = false;
    let undoStack = [];
    let redoStack = [];

    // DOM Elements - Toolbar & Formula Bar
    let tbUndo, tbRedo, tbFontFamily, tbFontSize, tbBold, tbItalic, tbUnderline, tbStrike;
    let tbTextColorBtn, tbTextColor, tbTextColorIndicator, tbFillColorBtn, tbFillColor, tbFillColorIndicator;
    let tbAlignLeft, tbAlignCenter, tbAlignRight, tbWrap, tbMerge;
    let tbAddRow, tbDelRow, tbAddCol, tbDelCol;
    let formulaCellIndicator, formulaInput;
    let statusSelectionInfo, statusStatCount, statusStatSum, statusStatAvg;

    function querySpreadsheetDOMElements() {
        tbUndo = document.getElementById('tb-undo');
        tbRedo = document.getElementById('tb-redo');
        tbFontFamily = document.getElementById('tb-font-family');
        tbFontSize = document.getElementById('tb-font-size');
        tbBold = document.getElementById('tb-bold');
        tbItalic = document.getElementById('tb-italic');
        tbUnderline = document.getElementById('tb-underline');
        tbStrike = document.getElementById('tb-strike');
        tbTextColorBtn = document.getElementById('tb-text-color-btn');
        tbTextColor = document.getElementById('tb-text-color');
        tbTextColorIndicator = document.getElementById('tb-text-color-indicator');
        tbFillColorBtn = document.getElementById('tb-fill-color-btn');
        tbFillColor = document.getElementById('tb-fill-color');
        tbFillColorIndicator = document.getElementById('tb-fill-color-indicator');
        tbAlignLeft = document.getElementById('tb-align-left');
        tbAlignCenter = document.getElementById('tb-align-center');
        tbAlignRight = document.getElementById('tb-align-right');
        tbWrap = document.getElementById('tb-wrap');
        tbMerge = document.getElementById('tb-merge');
        tbAddRow = document.getElementById('tb-add-row');
        tbDelRow = document.getElementById('tb-del-row');
        tbAddCol = document.getElementById('tb-add-col');
        tbDelCol = document.getElementById('tb-del-col');
        formulaCellIndicator = document.getElementById('formula-cell-indicator');
        formulaInput = document.getElementById('formula-input');
        statusSelectionInfo = document.getElementById('status-selection-info');
        statusStatCount = document.getElementById('status-stat-count');
        statusStatSum = document.getElementById('status-stat-sum');
        statusStatAvg = document.getElementById('status-stat-avg');
    }

    let toolbarListenersInitialized = false;
    function registerToolbarListeners() {
        if (toolbarListenersInitialized) return;
        toolbarListenersInitialized = true;

        if (tbUndo) tbUndo.onclick = () => performUndo();
        if (tbRedo) tbRedo.onclick = () => performRedo();

        if (tbBold) tbBold.onclick = () => {
            const ws = currentWorkbook.worksheets[currentSheetIndex];
            const cell = ws.getRow(activeRow).getCell(activeCol);
            const currentlyBold = !!(cell.font && cell.font.bold);
            applySelectionFormat(c => {
                c.font = { ...c.font, bold: !currentlyBold };
            });
        };

        if (tbItalic) tbItalic.onclick = () => {
            const ws = currentWorkbook.worksheets[currentSheetIndex];
            const cell = ws.getRow(activeRow).getCell(activeCol);
            const currentlyItalic = !!(cell.font && cell.font.italic);
            applySelectionFormat(c => {
                c.font = { ...c.font, italic: !currentlyItalic };
            });
        };

        if (tbUnderline) tbUnderline.onclick = () => {
            const ws = currentWorkbook.worksheets[currentSheetIndex];
            const cell = ws.getRow(activeRow).getCell(activeCol);
            const currentlyUnderline = !!(cell.font && cell.font.underline && cell.font.underline !== 'none');
            applySelectionFormat(c => {
                c.font = { ...c.font, underline: currentlyUnderline ? 'none' : true };
            });
        };

        if (tbStrike) tbStrike.onclick = () => {
            const ws = currentWorkbook.worksheets[currentSheetIndex];
            const cell = ws.getRow(activeRow).getCell(activeCol);
            const currentlyStrike = !!(cell.font && cell.font.strike);
            applySelectionFormat(c => {
                c.font = { ...c.font, strike: !currentlyStrike };
            });
        };

        if (tbFontFamily) tbFontFamily.onchange = () => {
            const family = tbFontFamily.value;
            applySelectionFormat(c => {
                c.font = { ...c.font, name: family };
            });
        };

        if (tbFontSize) tbFontSize.onchange = () => {
            const size = parseInt(tbFontSize.value, 10);
            applySelectionFormat(c => {
                c.font = { ...c.font, size: size };
            });
        };

        if (tbTextColorBtn) tbTextColorBtn.onclick = () => tbTextColor.click();
        if (tbTextColor) tbTextColor.onchange = () => {
            const hex = tbTextColor.value;
            if (tbTextColorIndicator) tbTextColorIndicator.style.backgroundColor = hex;
            const argb = hexToArgb(hex);
            applySelectionFormat(c => {
                c.font = { ...c.font, color: { argb: argb } };
            });
        };

        if (tbFillColorBtn) tbFillColorBtn.onclick = () => tbFillColor.click();
        if (tbFillColor) tbFillColor.onchange = () => {
            const hex = tbFillColor.value;
            if (tbFillColorIndicator) tbFillColorIndicator.style.backgroundColor = hex;
            const argb = hexToArgb(hex);
            applySelectionFormat(c => {
                c.fill = {
                    type: 'pattern',
                    pattern: 'solid',
                    fgColor: { argb: argb }
                };
            });
        };

        if (tbAlignLeft) tbAlignLeft.onclick = () => {
            applySelectionFormat(c => {
                c.alignment = { ...c.alignment, horizontal: 'left' };
            });
        };

        if (tbAlignCenter) tbAlignCenter.onclick = () => {
            applySelectionFormat(c => {
                c.alignment = { ...c.alignment, horizontal: 'center' };
            });
        };

        if (tbAlignRight) tbAlignRight.onclick = () => {
            applySelectionFormat(c => {
                c.alignment = { ...c.alignment, horizontal: 'right' };
            });
        };

        if (tbWrap) tbWrap.onclick = () => {
            const ws = currentWorkbook.worksheets[currentSheetIndex];
            const cell = ws.getRow(activeRow).getCell(activeCol);
            const currentlyWrapped = !!(cell.alignment && cell.alignment.wrapText);
            applySelectionFormat(c => {
                c.alignment = { ...c.alignment, wrapText: !currentlyWrapped };
            });
        };

        if (tbMerge) tbMerge.onclick = () => mergeSelectedRange();

        if (tbAddRow) tbAddRow.onclick = () => {
            const ws = currentWorkbook.worksheets[currentSheetIndex];
            pushUndoState();
            ws.spliceRows(activeRow + 1, 0, []);
            renderExcelJSGrid(ws);
            markWorkbookDirty();
        };

        if (tbDelRow) tbDelRow.onclick = () => {
            const ws = currentWorkbook.worksheets[currentSheetIndex];
            pushUndoState();
            ws.spliceRows(activeRow, 1);
            activeRow = Math.max(1, activeRow - 1);
            startSelectionRow = activeRow; endSelectionRow = activeRow;
            renderExcelJSGrid(ws);
            markWorkbookDirty();
        };

        if (tbAddCol) tbAddCol.onclick = () => {
            const ws = currentWorkbook.worksheets[currentSheetIndex];
            pushUndoState();
            ws.spliceColumns(activeCol + 1, 0, []);
            renderExcelJSGrid(ws);
            markWorkbookDirty();
        };

        if (tbDelCol) tbDelCol.onclick = () => {
            const ws = currentWorkbook.worksheets[currentSheetIndex];
            pushUndoState();
            ws.spliceColumns(activeCol, 1);
            activeCol = Math.max(1, activeCol - 1);
            startSelectionCol = activeCol; endSelectionCol = activeCol;
            renderExcelJSGrid(ws);
            markWorkbookDirty();
        };

        if (formulaInput) formulaInput.onkeydown = (e) => {
            if (e.key === 'Enter' && !fileData.readOnly) {
                const newVal = formulaInput.value;
                const ws = currentWorkbook.worksheets[currentSheetIndex];
                const cell = ws.getRow(activeRow).getCell(activeCol);
                
                const previous = cell.value;
                if (newVal !== cellToText(previous, 'edit')) {
                    pushUndoState();
                    cell.value = parseCellInput(newVal, previous);
                    renderExcelJSGrid(ws);
                    markWorkbookDirty();
                }
                formulaInput.blur();
            }
        };

        document.addEventListener('mouseup', () => {
            if (isSelectingRange) {
                isSelectingRange = false;
                calculateRangeStats();
            }
        });

        document.addEventListener('keydown', (e) => {
            // DOCX Editor Intercept Shortcuts
            if (!docxPane.classList.contains('hidden')) {
                const docxContainer = document.getElementById('docx-container');
                if (docxContainer && docxContainer.getAttribute('contenteditable') === 'true' && 
                    document.activeElement && docxContainer.contains(document.activeElement)) {
                    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
                        e.preventDefault();
                        performDocxUndo();
                        return;
                    }
                    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
                        e.preventDefault();
                        performDocxRedo();
                        return;
                    }
                }
                return;
            }

            // Markdown Editor Intercept Shortcuts
            if (!markdownPane.classList.contains('hidden')) {
                const mdEditor = document.getElementById('markdown-editor');
                if (mdEditor && !mdEditor.classList.contains('hidden') && document.activeElement === mdEditor) {
                    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
                        e.preventDefault();
                        performMdUndo();
                        return;
                    }
                    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
                        e.preventDefault();
                        performMdRedo();
                        return;
                    }
                }
                return;
            }

            // Spreadsheet Editor Shortcuts
            if (!spreadsheetPane.classList.contains('hidden')) {
                const isEditing = document.querySelector('#spreadsheet-table textarea') !== null;
                const isFormulaBarFocused = document.activeElement === formulaInput;
                const isSearchFocused = document.activeElement === document.getElementById('sheet-search-input');

                if (isEditing || isFormulaBarFocused || isSearchFocused) {
                    if (e.key === 'Escape') {
                        if (isEditing) {
                            const activeTd = document.getElementById(`cell-${activeRow}-${activeCol}`);
                            cancelCellEdit(activeTd);
                        }
                        e.preventDefault();
                    } else if (e.key === 'Enter' && !e.shiftKey) {
                        if (isEditing) {
                            const activeTd = document.getElementById(`cell-${activeRow}-${activeCol}`);
                            finishCellEdit(activeTd, activeRow, activeCol);
                            moveActiveCell(1, 0);
                            e.preventDefault();
                        }
                    }
                    return;
                }

                let handled = false;
                switch (e.key) {
                    case 'ArrowUp':
                        moveActiveCell(-1, 0);
                        handled = true;
                        break;
                    case 'ArrowDown':
                        moveActiveCell(1, 0);
                        handled = true;
                        break;
                    case 'ArrowLeft':
                        moveActiveCell(0, -1);
                        handled = true;
                        break;
                    case 'ArrowRight':
                        moveActiveCell(0, 1);
                        handled = true;
                        break;
                    case 'Tab':
                        moveActiveCell(0, e.shiftKey ? -1 : 1);
                        handled = true;
                        break;
                    case 'Enter': {
                        const activeTd = document.getElementById(`cell-${activeRow}-${activeCol}`);
                        if (activeTd && !fileData.readOnly) {
                            startCellEdit(activeTd, activeRow, activeCol);
                        }
                        handled = true;
                        break;
                    }
                    case 'Backspace':
                    case 'Delete':
                        clearActiveCells();
                        handled = true;
                        break;
                }

                if (handled) {
                    e.preventDefault();
                }
            }
        });
    }

    function applySelectionFormat(formatFn) {
        if (!currentWorkbook) return;
        const worksheet = currentWorkbook.worksheets[currentSheetIndex];
        pushUndoState();
        
        const minRow = Math.min(startSelectionRow, endSelectionRow);
        const maxRow = Math.max(startSelectionRow, endSelectionRow);
        const minCol = Math.min(startSelectionCol, endSelectionCol);
        const maxCol = Math.max(startSelectionCol, endSelectionCol);
        
        for (let r = minRow; r <= maxRow; r++) {
            const row = worksheet.getRow(r);
            for (let c = minCol; c <= maxCol; c++) {
                const cell = row.getCell(c);
                formatFn(cell);
            }
        }
        
        renderExcelJSGrid(worksheet);
        markWorkbookDirty();
    }

    function mergeSelectedRange() {
        if (!currentWorkbook) return;
        const worksheet = currentWorkbook.worksheets[currentSheetIndex];
        
        const minRow = Math.min(startSelectionRow, endSelectionRow);
        const maxRow = Math.max(startSelectionRow, endSelectionRow);
        const minCol = Math.min(startSelectionCol, endSelectionCol);
        const maxCol = Math.max(startSelectionCol, endSelectionCol);
        
        if (minRow === maxRow && minCol === maxCol) return;

        pushUndoState();
        const rangeStr = `${getColLetter(minCol - 1)}${minRow}:${getColLetter(maxCol - 1)}${maxRow}`;
        
        let isAlreadyMerged = false;
        if (worksheet.model && worksheet.model.merges) {
            isAlreadyMerged = worksheet.model.merges.includes(rangeStr);
        }
        
        try {
            if (isAlreadyMerged) {
                worksheet.unmergeCells(rangeStr);
            } else {
                worksheet.mergeCells(rangeStr);
            }
            renderExcelJSGrid(worksheet);
            markWorkbookDirty();
        } catch (err) {
            console.error("Merge/Unmerge failed:", err);
        }
    }

    async function pushUndoState() {
        try {
            const buffer = await currentWorkbook.xlsx.writeBuffer();
            undoStack.push(buffer);
            if (undoStack.length > 50) undoStack.shift();
            redoStack = [];
        } catch (e) {
            console.error("Failed to push undo state:", e);
        }
    }

    async function performUndo() {
        if (undoStack.length === 0) return;
        try {
            const currentBuffer = await currentWorkbook.xlsx.writeBuffer();
            redoStack.push(currentBuffer);
            
            const prevBuffer = undoStack.pop();
            await currentWorkbook.xlsx.load(prevBuffer);
            
            const ws = currentWorkbook.worksheets[currentSheetIndex];
            renderExcelJSGrid(ws);
            markWorkbookDirty();
        } catch (e) {
            console.error("Undo failed:", e);
        }
    }

    async function performRedo() {
        if (redoStack.length === 0) return;
        try {
            const currentBuffer = await currentWorkbook.xlsx.writeBuffer();
            undoStack.push(currentBuffer);
            
            const nextBuffer = redoStack.pop();
            await currentWorkbook.xlsx.load(nextBuffer);
            
            const ws = currentWorkbook.worksheets[currentSheetIndex];
            renderExcelJSGrid(ws);
            markWorkbookDirty();
        } catch (e) {
            console.error("Redo failed:", e);
        }
    }

    function hexToArgb(hex) {
        if (!hex) return null;
        const clean = hex.replace('#', '');
        return 'FF' + clean.toUpperCase();
    }

    function argbToHex(argb) {
        if (!argb) return '#ffffff';
        let clean = argb;
        if (clean.length === 8) {
            clean = clean.substring(2);
        }
        return '#' + clean.toLowerCase();
    }

    function colLetterToNumber(letter) {
        let num = 0;
        for (let i = 0; i < letter.length; i++) {
            num = num * 26 + (letter.charCodeAt(i) - 64);
        }
        return num;
    }

    async function renderSpreadsheet() {
        querySpreadsheetDOMElements();
        registerToolbarListeners();

        if (!fileData.bytes) throw new Error("No file content loaded");
        const buffer = fileData.bytes.buffer.slice(fileData.bytes.byteOffset, fileData.bytes.byteOffset + fileData.bytes.byteLength);

        currentWorkbook = new ExcelJS.Workbook();

        // SheetJS reads the older and OpenDocument spreadsheet formats; its values become a normal sheet.
        const loadWithSheetJs = () => {
            const book = XLSX.read(fileData.bytes, { type: 'array', cellDates: false });
            book.SheetNames.forEach((name) => {
                const rows = XLSX.utils.sheet_to_json(book.Sheets[name], { header: 1, defval: '', raw: true });
                currentWorkbook.addWorksheet(name).addRows(rows);
            });
            if (currentWorkbook.worksheets.length === 0) throw new Error('The workbook has no sheets');
        };
        
        if (fileData.ext === 'csv' || fileData.ext === 'tsv') {
            const decoded = UVFormats.decodeTextFile(fileData.bytes);
            fileData.textFormat = { bom: decoded.bom, eol: decoded.eol };
            const text = decoded.text;
            let readOptions = { type: 'string', raw: true };
            if (fileData.ext === 'tsv') readOptions.FS = '\t';
            const tempWb = XLSX.read(text, readOptions);
            const sheetName = tempWb.SheetNames[0];
            const rawRows = XLSX.utils.sheet_to_json(tempWb.Sheets[sheetName], { header: 1, defval: '' });
            
            const ws = currentWorkbook.addWorksheet('Sheet1');
            ws.addRows(rawRows);
        } else if (fileData.ext === 'ods') {
            const parsed = await UVFormats.parseOpenDocument(JSZip, fileData.bytes);
            parsed.sheets.forEach((sheet) => currentWorkbook.addWorksheet(sheet.name).addRows(sheet.rows));
            if (currentWorkbook.worksheets.length === 0) loadWithSheetJs();
        } else if (fileData.ext === 'xls') {
            loadWithSheetJs();
        } else {
            // ExcelJS inflates the whole archive in memory, so a zip bomb is rejected first.
            await UVFormats.assertZipBudget(JSZip, fileData.bytes, 512 * 1024 * 1024);
            try {
                await currentWorkbook.xlsx.load(buffer);
            } catch (error) {
                console.warn('ExcelJS could not read the workbook, trying SheetJS:', error);
                currentWorkbook = new ExcelJS.Workbook();
                loadWithSheetJs();
            }
        }

        renderSheetTabs();
        loadSheet(0);
        setupSpreadsheetSearch();
        setupViewTools();
        showPane(spreadsheetPane);
        syncToolbarWithCell(currentWorkbook.worksheets[currentSheetIndex].getCell(1, 1));
    }

    // ==========================================
    // Spreadsheet view tools: sort, filter, freeze header, load more rows.
    // These change what is shown, never the workbook, so they cannot alter the saved file.
    // ==========================================
    let viewState = { sortCol: 0, sortDir: 'asc', filterCol: 0, filterText: '', frozen: false };

    function cellSortKey(tr, col) {
        const td = tr.querySelector(`td[data-col="${col}"]`);
        const text = td ? td.textContent.trim() : '';
        const number = Number(text.replace(/,/g, ''));
        return text !== '' && !Number.isNaN(number) ? number : text.toLowerCase();
    }

    function applyViewState() {
        const table = document.getElementById('spreadsheet-table');
        if (!table) return;
        // Row 1 is the header: it always stays on top and is never sorted or filtered away.
        const rows = Array.from(table.querySelectorAll('tr[id^="row-"]')).filter((tr) => tr.id !== 'row-1');

        rows.sort((a, b) => {
            if (viewState.sortCol === 0) return Number(a.id.slice(4)) - Number(b.id.slice(4));
            const ka = cellSortKey(a, viewState.sortCol);
            const kb = cellSortKey(b, viewState.sortCol);
            const blankA = ka === '';
            const blankB = kb === '';
            if (blankA !== blankB) return blankA ? 1 : -1;
            const order = typeof ka === 'number' && typeof kb === 'number'
                ? ka - kb
                : String(ka).localeCompare(String(kb), undefined, { numeric: true });
            return viewState.sortDir === 'asc' ? order : -order;
        });
        rows.forEach((tr) => table.appendChild(tr));
        const headerRow = document.getElementById('row-1');
        if (headerRow) headerRow.hidden = false;

        const needle = viewState.filterText.toLowerCase();
        let shown = 0;
        rows.forEach((tr) => {
            let visible = true;
            if (needle && viewState.filterCol > 0) {
                const td = tr.querySelector(`td[data-col="${viewState.filterCol}"]`);
                visible = Boolean(td) && td.textContent.toLowerCase().includes(needle);
            }
            tr.hidden = !visible;
            if (visible) shown++;
        });

        table.classList.toggle('freeze-first-row', viewState.frozen);
        const freeze = document.getElementById('tb-freeze');
        if (freeze) {
            freeze.setAttribute('aria-pressed', String(viewState.frozen));
            freeze.classList.toggle('active', viewState.frozen);
        }
        const status = document.getElementById('sheet-search-results');
        if (status && needle) status.textContent = UVI18n.t('{count} matches', { count: shown });
        UVA11y.applyGridRoles(table);
    }

    function renderRowFooter(worksheet, totalRows, renderedRows) {
        const container = document.getElementById('spreadsheet-grid-container');
        const old = document.getElementById('grid-more');
        if (old) old.remove();
        const actual = worksheet.actualRowCount || worksheet.rowCount || 0;
        if (actual <= renderedRows) return;
        const bar = document.createElement('div');
        bar.id = 'grid-more';
        bar.setAttribute('role', 'status');
        const text = document.createElement('span');
        text.textContent = UVI18n.t('Showing {shown} of {total} rows', { shown: renderedRows, total: actual });
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'tb-btn';
        button.textContent = UVI18n.t('Show more rows');
        button.addEventListener('click', () => {
            rowLimit += ROW_PAGE;
            renderExcelJSGrid(currentWorkbook.worksheets[currentSheetIndex]);
        });
        bar.append(text, button);
        container.appendChild(bar);
    }

    function setupViewTools() {
        const bind = (id, handler) => {
            const el = document.getElementById(id);
            if (el) el.onclick = handler;
        };
        bind('tb-sort-asc', () => { viewState.sortCol = activeCol; viewState.sortDir = 'asc'; applyViewState(); });
        bind('tb-sort-desc', () => { viewState.sortCol = activeCol; viewState.sortDir = 'desc'; applyViewState(); });
        bind('tb-sort-clear', () => { viewState.sortCol = 0; viewState.filterText = ''; const f = document.getElementById('tb-filter-input'); if (f) f.value = ''; applyViewState(); });
        bind('tb-freeze', () => { viewState.frozen = !viewState.frozen; applyViewState(); });
        const filter = document.getElementById('tb-filter-input');
        if (filter) {
            filter.oninput = () => {
                viewState.filterCol = activeCol;
                viewState.filterText = filter.value;
                applyViewState();
            };
        }
    }

    function renderSheetTabs() {
        const tabContainer = document.getElementById('sheet-tabs');
        tabContainer.innerHTML = '';
        
        if (!currentWorkbook || currentWorkbook.worksheets.length <= 1) {
            tabContainer.style.display = 'none';
            return;
        }
        tabContainer.style.display = 'flex';

        const tabs = [];
        const select = (index, focus) => {
            tabs.forEach((t, i) => {
                t.classList.toggle('active', i === index);
                t.setAttribute('aria-selected', String(i === index));
                t.tabIndex = i === index ? 0 : -1;
            });
            if (focus) tabs[index].focus();
            loadSheet(index);
        };
        currentWorkbook.worksheets.forEach((sheet, index) => {
            const tab = document.createElement('div');
            tab.className = `tab ${index === currentSheetIndex ? 'active' : ''}`;
            tab.textContent = sheet.name;
            tab.setAttribute('role', 'tab');
            tab.setAttribute('aria-selected', String(index === currentSheetIndex));
            tab.tabIndex = index === currentSheetIndex ? 0 : -1;
            tab.addEventListener('click', () => select(index, false));
            tab.addEventListener('keydown', (event) => {
                const last = tabs.length - 1;
                if (event.key === 'Enter' || event.key === ' ') select(index, true);
                else if (event.key === 'ArrowRight') select(index === last ? 0 : index + 1, true);
                else if (event.key === 'ArrowLeft') select(index === 0 ? last : index - 1, true);
                else if (event.key === 'Home') select(0, true);
                else if (event.key === 'End') select(last, true);
                else return;
                event.preventDefault();
            });
            tabs.push(tab);
            tabContainer.appendChild(tab);
        });
    }

    function loadSheet(index) {
        currentSheetIndex = index;
        rowLimit = ROW_PAGE;
        viewState = { sortCol: 0, sortDir: 'asc', filterCol: 0, filterText: '', frozen: viewState.frozen };
        const worksheet = currentWorkbook.worksheets[index];
        activeRow = 1;
        activeCol = 1;
        startSelectionRow = 1; startSelectionCol = 1;
        endSelectionRow = 1; endSelectionCol = 1;
        renderExcelJSGrid(worksheet);
    }

    /**
     * The one place that turns a cell value into text. mode is 'display' (grid), 'edit' (cell editor and
     * formula bar) or 'export' (CSV and TSV).
     */
    function cellToText(value, mode) {
        if (value === null || value === undefined) return '';
        if (value instanceof Date) {
            if (Number.isNaN(value.getTime())) return '';
            const iso = value.toISOString();
            return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso.slice(0, 19) + 'Z';
        }
        if (typeof value !== 'object') return String(value);
        if (value.formula !== undefined || value.sharedFormula !== undefined) {
            if (mode === 'edit' && value.formula !== undefined) return '=' + value.formula;
            if (value.result !== undefined && value.result !== null) return cellToText(value.result, mode);
            return value.formula !== undefined ? '=' + value.formula : '';
        }
        if (value.result !== undefined) return cellToText(value.result, mode);
        if (Array.isArray(value.richText)) return value.richText.map((part) => part.text).join('');
        if (value.text !== undefined) return cellToText(value.text, mode);
        if (value.error !== undefined) return String(value.error);
        return JSON.stringify(value);
    }

    const PLAIN_NUMBER = /^-?((0|[1-9]\d*)(\.\d+)?|\.\d+)$/;
    const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?(\.\d+)?Z?)?$/;

    /**
     * Turns text typed into a cell back into a value. Only plain decimal numbers become numbers, so "007",
     * "0x10" and "1e3" stay text. A date cell stays a date when the text is still a date, and a hyperlink
     * cell keeps its link.
     */
    function parseCellInput(text, previous) {
        if (text.startsWith('=')) return { formula: text.substring(1) };
        if (PLAIN_NUMBER.test(text)) return parseFloat(text);
        if (previous instanceof Date && ISO_DATE.test(text)) {
            const date = new Date(text.includes('T') && !text.endsWith('Z') ? text + 'Z' : text);
            if (!Number.isNaN(date.getTime())) return date;
        }
        if (previous && typeof previous === 'object' && previous.hyperlink !== undefined) {
            return Object.assign({}, previous, { text: text });
        }
        return text;
    }

    function getExcelJSAoa(worksheet) {
        const data = [];
        const maxRow = worksheet.actualRowCount || worksheet.rowCount;
        let maxCol = 1;
        worksheet.eachRow({ includeEmpty: true }, (row) => {
            if (row.values.length - 1 > maxCol) {
                maxCol = row.values.length - 1;
            }
        });

        for (let r = 1; r <= maxRow; r++) {
            const row = worksheet.getRow(r);
            const rowData = [];
            for (let c = 1; c <= maxCol; c++) {
                const cell = row.getCell(c);
                const val = cellToText(cell.value, 'export');
                rowData.push(val);
            }
            data.push(rowData);
        }
        return data;
    }

    const ROW_PAGE = 500;
    let rowLimit = ROW_PAGE;

    function renderExcelJSGrid(worksheet) {
        const table = document.getElementById('spreadsheet-table');
        table.innerHTML = '';

        const maxRow = Math.max(100, worksheet.actualRowCount || worksheet.rowCount);
        let maxCol = Math.max(26, worksheet.columnCount || 1);

        if (maxRow === 0) {
            table.innerHTML = '<tr><td style="padding:20px; text-align:center;">Sheet is empty</td></tr>';
            return;
        }

        const mergeMap = {};
        const skipCells = new Set();
        if (worksheet.model && worksheet.model.merges) {
            worksheet.model.merges.forEach(rangeStr => {
                const [startAddr, endAddr] = rangeStr.split(':');
                if (!startAddr || !endAddr) return;
                const startCol = colLetterToNumber(startAddr.replace(/[0-9]/g, ''));
                const startRow = parseInt(startAddr.replace(/[a-zA-Z]/g, ''), 10);
                const endCol = colLetterToNumber(endAddr.replace(/[0-9]/g, ''));
                const endRow = parseInt(endAddr.replace(/[a-zA-Z]/g, ''), 10);
                
                const rowspan = endRow - startRow + 1;
                const colspan = endCol - startCol + 1;
                
                mergeMap[startAddr] = { rowspan, colspan };
                
                for (let r = startRow; r <= endRow; r++) {
                    for (let c = startCol; c <= endCol; c++) {
                        if (r === startRow && c === startCol) continue;
                        const addr = getColLetter(c - 1) + r;
                        skipCells.add(addr);
                    }
                }
            });
        }

        const headerRow = document.createElement('tr');
        const cornerHeader = document.createElement('th');
        cornerHeader.className = 'col-hdr-corner';
        const cornerLabel = document.createElement('span');
        cornerLabel.className = 'uv-visually-hidden';
        cornerLabel.textContent = UVI18n.t('Row numbers');
        cornerHeader.appendChild(cornerLabel);
        headerRow.appendChild(cornerHeader);

        for (let c = 1; c <= maxCol; c++) {
            const th = document.createElement('th');
            th.textContent = getColLetter(c - 1);
            th.dataset.col = c;
            th.style.position = 'relative';

            const resizeHandle = document.createElement('div');
            resizeHandle.className = 'col-resize-handle';
            resizeHandle.addEventListener('mousedown', (e) => startColResize(e, c, worksheet));
            th.appendChild(resizeHandle);

            headerRow.appendChild(th);
        }
        table.appendChild(headerRow);

        // Rows are rendered in pages of 500 so large files stay responsive; the footer loads more.
        const renderMaxRow = Math.min(maxRow, rowLimit);

        for (let rIndex = 1; rIndex <= renderMaxRow; rIndex++) {
            const row = worksheet.getRow(rIndex);
            const tr = document.createElement('tr');
            tr.id = `row-${rIndex}`;
            
            if (row.height) {
                tr.style.height = (row.height * 1.35) + 'px';
            }

            const rowNumTd = document.createElement('td');
            rowNumTd.className = 'row-num-col';
            rowNumTd.textContent = rIndex;
            rowNumTd.style.position = 'relative';

            const resizeHandle = document.createElement('div');
            resizeHandle.className = 'row-resize-handle';
            resizeHandle.addEventListener('mousedown', (e) => startRowResize(e, rIndex, worksheet));
            rowNumTd.appendChild(resizeHandle);

            tr.appendChild(rowNumTd);

            for (let cIndex = 1; cIndex <= maxCol; cIndex++) {
                const colLetter = getColLetter(cIndex - 1);
                const cellAddress = colLetter + rIndex;

                if (skipCells.has(cellAddress)) {
                    continue;
                }

                const td = document.createElement('td');
                td.id = `cell-${rIndex}-${cIndex}`;
                td.dataset.row = rIndex;
                td.dataset.col = cIndex;

                const cell = row.getCell(cIndex);

                if (mergeMap[cellAddress]) {
                    td.rowSpan = mergeMap[cellAddress].rowspan;
                    td.colSpan = mergeMap[cellAddress].colspan;
                }

                const val = cellToText(cell.value, 'display');
                
                td.textContent = val;
                td.style.whiteSpace = 'pre-wrap';
                td.style.wordBreak = 'break-word';

                if (cell.fill && cell.fill.type === 'pattern' && cell.fill.pattern === 'solid') {
                    const color = cell.fill.fgColor;
                    if (color && color.argb) {
                        td.style.backgroundColor = argbToHex(color.argb);
                        td.dataset.fill = argbToHex(color.argb);
                    }
                }

                if (cell.font) {
                    if (cell.font.bold) td.style.fontWeight = 'bold';
                    if (cell.font.italic) td.style.fontStyle = 'italic';
                    if (cell.font.underline && cell.font.underline !== 'none') td.style.textDecoration = 'underline';
                    if (cell.font.strike) td.style.textDecoration = (td.style.textDecoration ? td.style.textDecoration + ' ' : '') + 'line-through';
                    if (cell.font.size) td.style.fontSize = cell.font.size + 'pt';
                    if (cell.font.color && cell.font.color.argb) {
                        td.style.color = argbToHex(cell.font.color.argb);
                        td.dataset.font = argbToHex(cell.font.color.argb);
                    }
                    if (cell.font.name) td.style.fontFamily = cell.font.name;
                }

                if (cell.alignment) {
                    if (cell.alignment.horizontal) td.style.textAlign = cell.alignment.horizontal;
                    if (cell.alignment.vertical) td.style.verticalAlign = cell.alignment.vertical;
                    if (cell.alignment.wrapText) {
                        td.style.whiteSpace = 'pre-wrap';
                        td.style.wordBreak = 'break-word';
                    } else {
                        td.style.whiteSpace = 'nowrap';
                        td.style.wordBreak = 'normal';
                    }
                } else {
                    td.style.whiteSpace = 'pre-wrap';
                    td.style.wordBreak = 'break-word';
                }

                if (cell.border) {
                    if (cell.border.top) td.style.borderTop = '2px solid var(--accent-color)';
                    if (cell.border.bottom) td.style.borderBottom = '2px solid var(--accent-color)';
                    if (cell.border.left) td.style.borderLeft = '2px solid var(--accent-color)';
                    if (cell.border.right) td.style.borderRight = '2px solid var(--accent-color)';
                }

                const col = worksheet.getColumn(cIndex);
                if (col && col.width) {
                    td.style.width = (col.width * 7.5) + 'px';
                    td.style.minWidth = (col.width * 7.5) + 'px';
                    td.style.maxWidth = (col.width * 7.5) + 'px';
                }

                td.addEventListener('mousedown', (e) => {
                    if (e.button !== 0) return;
                    isSelectingRange = true;
                    activeRow = rIndex;
                    activeCol = cIndex;
                    startSelectionRow = rIndex;
                    startSelectionCol = cIndex;
                    endSelectionRow = rIndex;
                    endSelectionCol = cIndex;
                    updateGridHighlights();
                    updateFormulaBar();
                    syncToolbarWithCell(cell);
                });

                td.addEventListener('mouseenter', () => {
                    if (isSelectingRange) {
                        endSelectionRow = rIndex;
                        endSelectionCol = cIndex;
                        updateGridHighlights();
                    }
                });

                td.addEventListener('dblclick', () => {
                    if (fileData.readOnly) return;
                    startCellEdit(td, rIndex, cIndex);
                });

                tr.appendChild(td);
            }
            table.appendChild(tr);
        }

        renderRowFooter(worksheet, maxRow, renderMaxRow);
        paintCellColors(table);
        applyViewState();

        for (let c = 1; c <= maxCol; c++) {
            const th = table.querySelector(`th[data-col="${c}"]`);
            const col = worksheet.getColumn(c);
            if (th && col && col.width) {
                th.style.width = (col.width * 7.5) + 'px';
                th.style.minWidth = (col.width * 7.5) + 'px';
                th.style.maxWidth = (col.width * 7.5) + 'px';
            }
        }

        updateGridHighlights();
        updateFormulaBar();
    }

    function startColResize(e, colIndex, worksheet) {
        e.preventDefault();
        e.stopPropagation();
        const startX = e.pageX;
        const th = document.querySelector(`#spreadsheet-table th[data-col="${colIndex}"]`);
        const startWidth = th.offsetWidth;

        function onMouseMove(moveEvent) {
            const newWidth = Math.max(40, startWidth + (moveEvent.pageX - startX));
            th.style.width = newWidth + 'px';
            th.style.minWidth = newWidth + 'px';
            th.style.maxWidth = newWidth + 'px';
            
            const cells = document.querySelectorAll(`#spreadsheet-table td[data-col="${colIndex}"]`);
            cells.forEach(cell => {
                cell.style.width = newWidth + 'px';
                cell.style.minWidth = newWidth + 'px';
                cell.style.maxWidth = newWidth + 'px';
            });
            
            const col = worksheet.getColumn(colIndex);
            col.width = newWidth / 7.5;
        }

        function onMouseUp() {
            document.removeEventListener('mousemove', onMouseMove);
            document.removeEventListener('mouseup', onMouseUp);
            markWorkbookDirty();
        }

        document.addEventListener('mousemove', onMouseMove);
        document.addEventListener('mouseup', onMouseUp);
    }

    function startRowResize(e, rowIndex, worksheet) {
        e.preventDefault();
        e.stopPropagation();
        const startY = e.pageY;
        const tr = document.getElementById(`row-${rowIndex}`);
        const startHeight = tr.offsetHeight;

        function onMouseMove(moveEvent) {
            const newHeight = Math.max(18, startHeight + (moveEvent.pageY - startY));
            tr.style.height = newHeight + 'px';
            
            const row = worksheet.getRow(rowIndex);
            row.height = newHeight / 1.35;
        }

        function onMouseUp() {
            document.removeEventListener('mousemove', onMouseMove);
            document.removeEventListener('mouseup', onMouseUp);
            markWorkbookDirty();
        }

        document.addEventListener('mousemove', onMouseMove);
        document.addEventListener('mouseup', onMouseUp);
    }

    function updateGridHighlights() {
        document.querySelectorAll('#spreadsheet-table td').forEach(td => {
            td.classList.remove('selected-cell', 'range-selected');
        });

        const minRow = Math.min(startSelectionRow, endSelectionRow);
        const maxRow = Math.max(startSelectionRow, endSelectionRow);
        const minCol = Math.min(startSelectionCol, endSelectionCol);
        const maxCol = Math.max(startSelectionCol, endSelectionCol);

        for (let r = minRow; r <= maxRow; r++) {
            for (let c = minCol; c <= maxCol; c++) {
                const td = document.getElementById(`cell-${r}-${c}`);
                if (td) {
                    td.classList.add('range-selected');
                }
            }
        }

        const activeTd = document.getElementById(`cell-${activeRow}-${activeCol}`);
        if (activeTd) {
            activeTd.classList.add('selected-cell');
        }
    }

    function updateFormulaBar() {
        if (!currentWorkbook) return;
        const cellName = getColLetter(activeCol - 1) + activeRow;
        formulaCellIndicator.textContent = cellName;

        const worksheet = currentWorkbook.worksheets[currentSheetIndex];
        const cell = worksheet.getRow(activeRow).getCell(activeCol);

        const valStr = cellToText(cell.value, 'edit');
        formulaInput.value = valStr;
    }

    // A cell can use a font or size the list does not offer; add it so the box never shows a wrong value.
    function setSelectValue(select, value) {
        if (!Array.from(select.options).some((o) => o.value === value)) {
            select.add(new Option(value, value));
        }
        select.value = value;
    }

    function syncToolbarWithCell(cell) {
        if (!cell) return;
        
        const fontName = (cell.font && cell.font.name) || 'Arial';
        setSelectValue(tbFontFamily, fontName);

        const fontSize = (cell.font && cell.font.size) || 11;
        setSelectValue(tbFontSize, String(Math.round(fontSize)));
        
        tbBold.classList.toggle('active', !!(cell.font && cell.font.bold));
        tbItalic.classList.toggle('active', !!(cell.font && cell.font.italic));
        tbUnderline.classList.toggle('active', !!(cell.font && cell.font.underline && cell.font.underline !== 'none'));
        tbStrike.classList.toggle('active', !!(cell.font && cell.font.strike));
        
        if (cell.font && cell.font.color && cell.font.color.argb) {
            tbTextColorIndicator.style.backgroundColor = argbToHex(cell.font.color.argb);
        } else {
            tbTextColorIndicator.style.backgroundColor = 'var(--fg-color)';
        }
        
        if (cell.fill && cell.fill.type === 'pattern' && cell.fill.pattern === 'solid' && cell.fill.fgColor && cell.fill.fgColor.argb) {
            tbFillColorIndicator.style.backgroundColor = argbToHex(cell.fill.fgColor.argb);
        } else {
            tbFillColorIndicator.style.backgroundColor = 'transparent';
        }
        
        const align = (cell.alignment && cell.alignment.horizontal) || 'left';
        tbAlignLeft.classList.toggle('active', align === 'left');
        tbAlignCenter.classList.toggle('active', align === 'center');
        tbAlignRight.classList.toggle('active', align === 'right');
        
        const wrap = !!(cell.alignment && cell.alignment.wrapText);
        tbWrap.classList.toggle('active', wrap);
    }

    function startCellEdit(td, rIndex, cIndex) {
        if (td.querySelector('textarea')) return;

        const worksheet = currentWorkbook.worksheets[currentSheetIndex];
        const row = worksheet.getRow(rIndex);
        const cell = row.getCell(cIndex);

        const rawVal = cellToText(cell.value, 'edit');

        td.dataset.originalHtml = td.innerHTML;
        td.innerHTML = '';

        const textarea = document.createElement('textarea');
        textarea.value = rawVal;
        textarea.style.width = '100%';
        textarea.style.height = '100%';
        textarea.style.minHeight = '45px';
        textarea.style.boxSizing = 'border-box';
        textarea.style.fontFamily = 'inherit';
        textarea.style.fontSize = 'inherit';
        textarea.style.background = 'var(--vscode-input-background, #3c3c3c)';
        textarea.style.color = 'var(--vscode-input-foreground, #cccccc)';
        textarea.style.border = '1px solid var(--accent-color)';
        textarea.style.borderRadius = '2px';
        textarea.style.resize = 'vertical';
        textarea.style.padding = '2px';
        textarea.style.outline = 'none';

        td.appendChild(textarea);
        textarea.focus();

        textarea.onblur = () => {
            finishCellEdit(td, rIndex, cIndex);
        };
    }

    function finishCellEdit(td, rIndex, cIndex) {
        const textarea = td.querySelector('textarea');
        if (!textarea) return;

        const newVal = textarea.value;
        const worksheet = currentWorkbook.worksheets[currentSheetIndex];
        const cell = worksheet.getRow(rIndex).getCell(cIndex);

        const previous = cell.value;
        if (newVal === cellToText(previous, 'edit')) {
            // Nothing was typed, so the cell keeps its exact value (dates, rich text, links) and the file stays clean.
            renderExcelJSGrid(worksheet);
            return;
        }

        pushUndoState();
        cell.value = parseCellInput(newVal, previous);

        td.innerHTML = '';
        td.textContent = newVal;

        markWorkbookDirty();
        renderExcelJSGrid(worksheet);
    }

    function cancelCellEdit(td) {
        if (!td) return;
        const textarea = td.querySelector('textarea');
        if (!textarea) return;
        td.innerHTML = td.dataset.originalHtml || '';
    }

    // Edits only mark the document dirty; bytes are produced when the host asks for a save.
    function markWorkbookDirty() {
        vscode.postMessage({ type: 'contentChanged' });
    }

    async function serializeAndPostWorkbook() {
        if (!currentWorkbook) return;
        try {
            const worksheet = currentWorkbook.worksheets[currentSheetIndex];
            let outBuffer;
            if (fileData.ext === 'csv') {
                const rawAoa = getExcelJSAoa(worksheet);
                const ws = XLSX.utils.aoa_to_sheet(rawAoa);
                const text = XLSX.utils.sheet_to_csv(ws);
                outBuffer = UVFormats.encodeTextFile(text, fileData.textFormat);
            } else if (fileData.ext === 'tsv') {
                const rawAoa = getExcelJSAoa(worksheet);
                const ws = XLSX.utils.aoa_to_sheet(rawAoa);
                const text = XLSX.utils.sheet_to_csv(ws, { FS: '\t' });
                outBuffer = UVFormats.encodeTextFile(text, fileData.textFormat);
            } else {
                outBuffer = await currentWorkbook.xlsx.writeBuffer();
            }
            
            postSave(new Uint8Array(outBuffer));
        } catch (err) {
            console.error("Save failed:", err);
            vscode.postMessage({ type: 'error', message: 'Save failed: ' + err.message });
        }
    }

    function calculateRangeStats() {
        if (!currentWorkbook) return;
        const worksheet = currentWorkbook.worksheets[currentSheetIndex];

        const minRow = Math.min(startSelectionRow, endSelectionRow);
        const maxRow = Math.max(startSelectionRow, endSelectionRow);
        const minCol = Math.min(startSelectionCol, endSelectionCol);
        const maxCol = Math.max(startSelectionCol, endSelectionCol);

        let count = 0;
        let sum = 0;
        let numCount = 0;

        for (let r = minRow; r <= maxRow; r++) {
            const row = worksheet.getRow(r);
            for (let c = minCol; c <= maxCol; c++) {
                const cell = row.getCell(c);
                let val = cell.value;
                if (val && typeof val === 'object') {
                    if (val.result !== undefined) val = val.result;
                    else if (val.richText) val = val.richText.map(p => p.text).join('');
                    else val = '';
                }
                
                if (val !== null && val !== undefined && val !== '') {
                    count++;
                    const numVal = Number(val);
                    if (!isNaN(numVal) && typeof val !== 'boolean') {
                        sum += numVal;
                        numCount++;
                    }
                }
            }
        }

        const selectionText = `Selected: ${getColLetter(minCol - 1)}${minRow}:${getColLetter(maxCol - 1)}${maxRow}`;
        statusSelectionInfo.textContent = selectionText;

        if (count > 1) {
            statusStatCount.textContent = UVI18n.t('Count: {n}', { n: count });
            statusStatCount.classList.remove('hidden');

            if (numCount > 0) {
                statusStatSum.textContent = UVI18n.t('Sum: {n}', { n: Number(sum.toFixed(3)) });
                statusStatSum.classList.remove('hidden');

                const avg = sum / numCount;
                statusStatAvg.textContent = UVI18n.t('Avg: {n}', { n: Number(avg.toFixed(3)) });
                statusStatAvg.classList.remove('hidden');
            } else {
                statusStatSum.classList.add('hidden');
                statusStatAvg.classList.add('hidden');
            }
        } else {
            statusStatCount.classList.add('hidden');
            statusStatSum.classList.add('hidden');
            statusStatAvg.classList.add('hidden');
        }
    }

    function moveActiveCell(rowDiff, colDiff) {
        if (!currentWorkbook) return;
        const worksheet = currentWorkbook.worksheets[currentSheetIndex];
        const maxRow = Math.max(100, worksheet.actualRowCount || worksheet.rowCount);
        let maxCol = 26;
        worksheet.eachRow({ includeEmpty: true }, (row) => {
            if (row.values.length - 1 > maxCol) {
                maxCol = row.values.length - 1;
            }
        });

        activeRow = Math.max(1, Math.min(maxRow, activeRow + rowDiff));
        activeCol = Math.max(1, Math.min(maxCol, activeCol + colDiff));
        
        startSelectionRow = activeRow;
        startSelectionCol = activeCol;
        endSelectionRow = activeRow;
        endSelectionCol = activeCol;

        updateGridHighlights();
        updateFormulaBar();

        const cell = worksheet.getRow(activeRow).getCell(activeCol);
        syncToolbarWithCell(cell);

        const activeTd = document.getElementById(`cell-${activeRow}-${activeCol}`);
        if (activeTd) {
            activeTd.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
    }

    function clearActiveCells() {
        if (!currentWorkbook || fileData.readOnly) return;
        const worksheet = currentWorkbook.worksheets[currentSheetIndex];
        
        pushUndoState();

        const minRow = Math.min(startSelectionRow, endSelectionRow);
        const maxRow = Math.max(startSelectionRow, endSelectionRow);
        const minCol = Math.min(startSelectionCol, endSelectionCol);
        const maxCol = Math.max(startSelectionCol, endSelectionCol);

        for (let r = minRow; r <= maxRow; r++) {
            const row = worksheet.getRow(r);
            for (let c = minCol; c <= maxCol; c++) {
                const cell = row.getCell(c);
                cell.value = null;
            }
        }

        renderExcelJSGrid(worksheet);
        markWorkbookDirty();
    }

    function getColLetter(colIdx) {
        let temp = colIdx;
        let letter = '';
        while (temp >= 0) {
            letter = String.fromCharCode((temp % 26) + 65) + letter;
            temp = Math.floor(temp / 26) - 1;
        }
        return letter;
    }

    function setupSpreadsheetSearch() {
        const searchInput = document.getElementById('sheet-search-input');
        const searchResults = document.getElementById('sheet-search-results');

        searchInput.addEventListener('input', () => {
            const query = searchInput.value.toLowerCase().trim();
            const table = document.getElementById('spreadsheet-table');
            const rows = Array.from(table.rows).slice(1);
            let count = 0;

            rows.forEach(row => {
                let match = false;
                row.querySelectorAll('td:not(.row-num-col)').forEach(cell => {
                    const text = cell.textContent.toLowerCase();
                    if (query && text.includes(query)) {
                        match = true;
                    }
                });

                if (query && match) {
                    row.classList.add('match-row');
                    count++;
                } else {
                    row.classList.remove('match-row');
                }
            });

            if (query) {
                searchResults.textContent = UVI18n.t('{count} matches', { count });
            } else {
                searchResults.textContent = '';
            }
        });
    }

    // ==========================================
    // 2. PDF Viewer Logic (see pdfView.js)
    // ==========================================
    async function renderPDF() {
        // A PDF with no objects at all cannot be opened by any reader; say so at once instead of waiting.
        if (fileData.bytes && !/\d+\s+\d+\s+obj\b/.test(new TextDecoder('latin1').decode(fileData.bytes.subarray(0, 524288)))) {
            throw new Error('It has no readable pages.');
        }
        // Streamed PDFs are read by pdf.js from their URL; others arrive as bytes.
        const source = fileData.resourceUri ? { url: fileData.resourceUri } : { data: fileData.bytes };
        if (!fileData.resourceUri && !fileData.bytes) throw new Error("No file content loaded");
        // The pane must be visible first so page sizes and fit-to-width can be measured.
        showPane(pdfPane);
        const pdfjs = await window.__pdfjsReady;
        pdfHandle = await UVPdf.open(pdfjs, source, {
            t: UVI18n.t, editing: !fileData.readOnly, editBlocked: fileData.editBlocked, editLimitMb: fileData.editLimitMb,
            size: fileData.bytes ? fileData.bytes.byteLength : null, post: (m) => vscode.postMessage(m),
        });
    }

    // ==========================================
    // 3. Word Document (DOCX) Viewer Logic
    // ==========================================
    async function renderDocx() {
        if (!fileData.bytes) throw new Error("No file content loaded");
        const container = document.getElementById('docx-container');
        container.innerHTML = '';

        // docx-preview options - ignoreLastRenderedPageBreak avoids XML mismatch issues
        // in some DOCX files that use non-standard page break markers
        const options = {
            className: "docx",
            inWrapper: false,
            ignoreWidth: false,
            ignoreHeight: false,
            ignoreLastRenderedPageBreak: true,
            breakPages: false,
        };

        try {
            // docx-preview expects an ArrayBuffer; slice() creates a clean copy
            // avoiding issues with SharedArrayBuffer or offset Uint8Array views
            const buffer = fileData.bytes.buffer.slice(
                fileData.bytes.byteOffset,
                fileData.bytes.byteOffset + fileData.bytes.byteLength
            );
            await docx.renderAsync(buffer, container, null, options);
            showPane(docxPane);
            setTimeout(adjustDocxScale, 100);
        } catch (docxErr) {
            console.error('[UltimateViewer] docx-preview error:', docxErr);
            // Show the text on its own when the full layout cannot be drawn.
            const paragraphs = await UVDocs.docxParagraphs(JSZip, fileData.bytes).catch(() => []);
            if (paragraphs.length === 0) throw docxErr;
            const body = document.getElementById('doc-body');
            UVDocs.renderDocument('rtf', { paragraphs }, body, { t: UVI18n.t, sanitize: (html) => html });
            showDocumentPane(UVI18n.t('Showing the text only: the full layout could not be drawn.'));
        }
    }


    // ==========================================
    // 4. ZIP Viewer Logic
    // ==========================================
    let currentZip = null;
    let zipPreviewUrl = null;
    const ZIP_IMAGE_PREVIEW_LIMIT = 20 * 1024 * 1024;
    const ZIP_TEXT_PREVIEW_BYTES = 256 * 1024;

    async function renderZip() {
        if (!fileData.bytes) throw new Error("No file content loaded");
        currentZip = await JSZip.loadAsync(fileData.bytes);
        renderZipTree();
        showPane(zipPane);
    }

    function renderZipTree() {
        const treeList = document.getElementById('zip-tree');
        treeList.innerHTML = '';

        // Extract and sort files
        const fileNames = Object.keys(currentZip.files).sort();

        fileNames.forEach(name => {
            const fileObj = currentZip.files[name];
            const li = document.createElement('li');
            
            // Add folder/file icons
            if (fileObj.dir) {
                li.append('📁 ', Object.assign(document.createElement('span'), { className: 'tree-folder', textContent: name }));
            } else {
                // Get filename relative to parents
                const basename = name.split('/').pop() || name;
                // A real button, so the keyboard and screen readers can reach every file.
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'tree-item';
                button.append('📄 ', Object.assign(document.createElement('span'), { textContent: basename }));
                button.title = name;
                li.style.paddingLeft = `${(name.split('/').length - 1) * 12 + 6}px`;
                li.appendChild(button);

                button.addEventListener('click', () => {
                    document.querySelectorAll('#zip-tree li').forEach((el) => { el.classList.remove('active'); el.firstElementChild?.removeAttribute('aria-current'); });
                    li.classList.add('active');
                    button.setAttribute('aria-current', 'true');
                    previewZipFile(name);
                });
            }
            treeList.appendChild(li);
        });
    }

    /** Reads at most maxBytes from an archive entry. Real zip entries stop inflating at the limit; tar entries are already in memory. */
    async function readEntryPrefix(fileObj, maxBytes) {
        if (typeof fileObj.internalStream === 'function') return UVFormats.readZipPrefix(fileObj, maxBytes);
        const data = await fileObj.async('uint8array');
        return { bytes: data.subarray(0, maxBytes), truncated: data.length > maxBytes };
    }

    /** Reads a whole archive entry, refusing entries larger than maxBytes. */
    async function readEntryBytes(fileObj, maxBytes) {
        if (typeof fileObj.internalStream === 'function') return UVFormats.readZipBytes(fileObj, maxBytes);
        const data = await fileObj.async('uint8array');
        if (data.length > maxBytes) throw new Error('An item inside this archive is too large to read');
        return data;
    }

    async function previewZipFile(filePath) {
        const emptyPane = document.getElementById('zip-preview-empty');
        const textPane = document.getElementById('zip-text-preview');
        const imagePane = document.getElementById('zip-image-preview');

        emptyPane.classList.add('hidden');
        textPane.classList.add('hidden');
        imagePane.classList.add('hidden');

        const fileObj = currentZip.files[filePath];
        const ext = filePath.split('.').pop().toLowerCase();

        // Check if image
        if (['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp'].includes(ext)) {
            const img = document.getElementById('zip-preview-img');
            try {
                const bytes = await readEntryBytes(fileObj, ZIP_IMAGE_PREVIEW_LIMIT);
                if (zipPreviewUrl) URL.revokeObjectURL(zipPreviewUrl);
                zipPreviewUrl = URL.createObjectURL(new Blob([bytes], { type: getImageMimeType(ext) }));
                img.src = zipPreviewUrl;
                imagePane.classList.remove('hidden');
            } catch (error) {
                document.getElementById('zip-code-block').textContent = error.message;
                textPane.classList.remove('hidden');
            }
        } else {
            // Read as text
            const codeBlock = document.getElementById('zip-code-block');
            // Read only the start of the entry, so a huge file inside the archive cannot exhaust memory.
            const preview = await readEntryPrefix(fileObj, ZIP_TEXT_PREVIEW_BYTES);
            const textContent = new TextDecoder('utf-8').decode(preview.bytes);
            const truncatedNote = '\n\n--- PREVIEW TRUNCATED ---';
            codeBlock.textContent = textContent.length > 50000
                ? textContent.substring(0, 50000) + truncatedNote
                : textContent + (preview.truncated ? truncatedNote : '');
            textPane.classList.remove('hidden');
        }
    }

    function getImageMimeType(ext) {
        switch (ext) {
            case 'svg': return 'image/svg+xml';
            case 'png': return 'image/png';
            case 'gif': return 'image/gif';
            case 'webp': return 'image/webp';
            default: return 'image/jpeg';
        }
    }

    // ==========================================
    // 5. Media Viewer Logic
    // ==========================================
    function getMediaMimeType(ext) {
        switch (ext) {
            case 'mp3': return 'audio/mp3';
            case 'wav': return 'audio/wav';
            case 'mp4': return 'video/mp4';
            case 'mov': return 'video/quicktime';
            case 'webm': return 'video/webm';
            default: return 'application/octet-stream';
        }
    }

    function renderMedia() {
        const container = document.getElementById('media-player-container');
        container.innerHTML = '';

        const isVideo = ['mp4', 'mov', 'webm'].includes(fileData.ext);

        // Prefer the streamed resource URL; fall back to an in-memory blob.
        let mediaUrl = fileData.resourceUri;
        if (!mediaUrl) {
            if (!fileData.bytes) throw new Error("No file content loaded");
            const blob = new Blob([fileData.bytes], { type: getMediaMimeType(fileData.ext) });
            mediaUrl = URL.createObjectURL(blob);
        }

        if (isVideo) {
            const video = document.createElement('video');
            video.addEventListener('error', () => { void showFallback(new Error('The player could not play this file.'), fileData.ext); });
            video.src = mediaUrl;
            video.controls = true;
            video.autoplay = false;
            container.appendChild(video);
        } else {
            // Audio
            const audio = document.createElement('audio');
            audio.addEventListener('error', () => { void showFallback(new Error('The player could not play this file.'), fileData.ext); });
            audio.src = mediaUrl;
            audio.controls = true;
            audio.autoplay = false;
            container.appendChild(audio);

            // Add clean audio player badge
            const badge = document.createElement('div');
            badge.style.fontSize = '4rem';
            badge.textContent = '🎵';
            container.insertBefore(badge, audio);
        }

        showPane(mediaPane);
    }

    let imageControls = null;

    function renderImage() {
        const img = document.getElementById('image-preview');
        const stage = document.getElementById('img-stage');
        const source = fileData.resourceUri
            ? fileData.resourceUri
            : fileData.bytes
                ? URL.createObjectURL(new Blob([fileData.bytes], { type: getImageMimeType(fileData.ext) }))
                : null;
        if (!source) throw new Error("No image content loaded");

        showPane(imagePane);
        if (imageControls) imageControls.destroy();
        const zoomLabel = document.getElementById('img-zoom-level');
        imageControls = UVImage.attach(stage, img, (zoom) => { zoomLabel.textContent = Math.round(zoom * 100) + '%'; });
        img.addEventListener('load', () => {
            document.getElementById('img-size').textContent = `${img.naturalWidth} x ${img.naturalHeight}`;
        }, { once: true });
        img.addEventListener('error', () => { void showFallback(new Error('The browser could not draw this image.'), fileData.ext); }, { once: true });
        img.src = source;

        document.getElementById('img-zoom-in').onclick = () => imageControls.zoomIn();
        document.getElementById('img-zoom-out').onclick = () => imageControls.zoomOut();
        document.getElementById('img-fit').onclick = () => imageControls.fit();
        document.getElementById('img-actual').onclick = () => imageControls.actual();
        const toggle = document.getElementById('img-details-toggle');
        const panel = document.getElementById('img-details');
        toggle.onclick = async () => {
            const show = panel.classList.contains('hidden');
            panel.classList.toggle('hidden', !show);
            toggle.setAttribute('aria-pressed', String(show));
            if (show) await fillImageDetails(panel, img);
        };
        stage.focus({ preventScroll: true });
    }

    async function fillImageDetails(panel, img) {
        panel.textContent = '';
        const rows = [[UVI18n.t('Format'), fileData.ext.toUpperCase()], [UVI18n.t('Dimensions'), `${img.naturalWidth} x ${img.naturalHeight}`]];
        let bytes = fileData.bytes;
        if (!bytes && fileData.resourceUri && ['jpg', 'jpeg'].includes(fileData.ext)) {
            try {
                const response = await fetch(fileData.resourceUri);
                bytes = new Uint8Array((await response.arrayBuffer()).slice(0, 262144));
            } catch (error) {
                console.warn('Could not read the photo details:', error);
            }
        }
        if (bytes) UVImage.formatExif(UVImage.readExif(bytes)).forEach(([label, value]) => rows.push([UVI18n.t(label), value]));
        if (rows.length === 2 && ['jpg', 'jpeg'].includes(fileData.ext)) rows.push([UVI18n.t('Camera'), UVI18n.t('No photo details in this file')]);
        const list = document.createElement('dl');
        rows.forEach(([label, value]) => {
            const dt = document.createElement('dt');
            dt.textContent = label;
            const dd = document.createElement('dd');
            dd.textContent = value;
            list.append(dt, dd);
        });
        panel.appendChild(list);
    }

    // ==========================================
    // 6. Markdown Viewer Logic
    // ==========================================
    /** Draws the Markdown preview: highlighting, maths, diagrams and a contents sidebar when the rich libraries are loaded. */
    async function paintMarkdown(text) {
        const container = document.getElementById('markdown-container');
        markdownContainerEl = container;
        if (!richMarkdown) {
            container.innerHTML = renderMarkdownSafe(text);
            return;
        }
        let layout = container.parentElement;
        if (!layout.classList.contains('uv-md-layout')) {
            layout = document.createElement('div');
            layout.className = 'uv-md-layout';
            container.parentElement.insertBefore(layout, container);
            layout.appendChild(container);
            container.classList.add('uv-md-content');
        }
        if (markdownToc) {
            markdownToc.destroy();
            markdownToc.element.remove();
            markdownToc = null;
        }
        const result = richMarkdown.render(text);
        container.innerHTML = result.html;
        if (result.headings.length > 1) {
            markdownToc = UVMarkdownToc.createToc(document, result.headings, { container, scrollRoot: document.getElementById('markdown-body-wrapper') });
            layout.prepend(markdownToc.element);
        }
        await richMarkdown.enhance(container);
    }

    async function renderMarkdown() {
        try {
            if (!fileData.bytes) throw new Error("No file content loaded");
            const decoded = UVFormats.decodeTextFile(fileData.bytes);
            fileData.textFormat = { bom: decoded.bom, eol: decoded.eol };
            const text = decoded.text;
            
            const container = document.getElementById('markdown-container');
            mdRawText = text;
            mdEditor.value = text;
            if (!container.dataset.anchorsBound) {
                UVMarkdown.bindAnchorLinks(container);
                container.dataset.anchorsBound = '1';
            }
            showPane(markdownPane);
            await paintMarkdown(text);
        } catch (err) {
            console.error('Markdown load error:', err);
            throw new Error('Failed to render Markdown: ' + err.message, { cause: err });
        }
    }

    // ==========================================
    // GLOBAL TOOLBAR ACTIONS
    // ==========================================
    let isMdEditing = false;
    let mdRawText = '';

    btnGlobalEdit.addEventListener('click', () => {
        if (fileData.ext === 'md' || fileData.ext === 'markdown') {
            isMdEditing = !isMdEditing;
            const toolbar = document.getElementById('markdown-toolbar');
            if (isMdEditing) {
                // Switch to edit mode
                mdContainer.classList.add('hidden');
                mdEditor.classList.remove('hidden');
                if (toolbar) toolbar.classList.remove('hidden');
                btnGlobalEdit.textContent = UVI18n.t('Preview');
                btnGlobalEdit.classList.add('tb-primary');
                btnGlobalEdit.setAttribute('aria-pressed', 'true');

                // Seed MD Undo state
                if (mdUndoStack.length === 0) {
                    mdUndoStack = [mdEditor.value];
                    mdRedoStack = [];
                }
                mdEditor.focus();
            } else {
                // Switch to preview mode
                mdRawText = mdEditor.value;
                void paintMarkdown(mdRawText);
                mdEditor.classList.add('hidden');
                mdContainer.classList.remove('hidden');
                if (toolbar) toolbar.classList.add('hidden');
                btnGlobalEdit.textContent = UVI18n.t('Edit');
                btnGlobalEdit.classList.remove('tb-primary');
                btnGlobalEdit.setAttribute('aria-pressed', 'false');
            }
        } else if (fileData.ext === 'docx') {
            const container = document.getElementById('docx-container');
            const toolbar = document.getElementById('docx-toolbar');
            const isEditing = container.getAttribute('contenteditable') === 'true';
            if (!isEditing) {
                container.setAttribute('contenteditable', 'true');
                container.style.outline = '2px dashed var(--ide-accent)';
                if (toolbar) toolbar.classList.remove('hidden');
                btnGlobalEdit.textContent = UVI18n.t('Preview');
                btnGlobalEdit.classList.add('tb-primary');
                btnGlobalEdit.setAttribute('aria-pressed', 'true');

                // Seed DOCX Undo state
                if (docxUndoStack.length === 0) {
                    docxUndoStack = [container.innerHTML];
                    docxRedoStack = [];
                }
                container.focus();
            } else {
                container.setAttribute('contenteditable', 'false');
                container.style.outline = 'none';
                if (toolbar) toolbar.classList.add('hidden');
                btnGlobalEdit.textContent = UVI18n.t('Edit');
                btnGlobalEdit.classList.remove('tb-primary');
                btnGlobalEdit.setAttribute('aria-pressed', 'false');
            }
        }
    });

    function cleanHtmlToXhtml(html) {
        try {
            const parser = new DOMParser();
            const doc = parser.parseFromString(html, 'text/html');
            const serializer = new XMLSerializer();
            return serializer.serializeToString(doc);
        } catch (e) {
            console.error("XHTML conversion failed, fallback to original", e);
            return html;
        }
    }

    // Save goes through VS Code so the dirty marker, backups and Save As stay in sync.
    btnGlobalSave.addEventListener('click', () => {
        vscode.postMessage({ type: 'saveRequested' });
    });

    // DOCX Editing States and Stacks
    let docxUndoStack = [];
    let docxRedoStack = [];
    let docxInputTimeout = null;

    function pushDocxUndoState() {
        const container = document.getElementById('docx-container');
        if (!container) return;
        const html = container.innerHTML;
        if (docxUndoStack.length > 0 && docxUndoStack[docxUndoStack.length - 1] === html) {
            return;
        }
        docxUndoStack.push(html);
        if (docxUndoStack.length > 50) docxUndoStack.shift();
        docxRedoStack = [];
    }

    /** Forgets undo and redo history, so a revert or a new file never undoes into the previous content. */
    function resetEditHistory() {
        undoStack = [];
        redoStack = [];
        mdUndoStack = [];
        mdRedoStack = [];
        docxUndoStack = [];
        docxRedoStack = [];
    }

    function performDocxUndo() {
        if (docxUndoStack.length <= 1) return;
        const currentHtml = docxUndoStack.pop();
        docxRedoStack.push(currentHtml);
        const prevHtml = docxUndoStack[docxUndoStack.length - 1];
        document.getElementById('docx-container').innerHTML = prevHtml;
    }

    function performDocxRedo() {
        if (docxRedoStack.length === 0) return;
        const nextHtml = docxRedoStack.pop();
        docxUndoStack.push(nextHtml);
        document.getElementById('docx-container').innerHTML = nextHtml;
    }

    function executeDocxCommand(command, value = null) {
        document.execCommand(command, false, value);
        pushDocxUndoState();
    }

    // Markdown Editing States and Stacks
    let mdUndoStack = [];
    let mdRedoStack = [];
    let mdInputTimeout = null;

    function pushMdUndoState() {
        const editor = document.getElementById('markdown-editor');
        if (!editor) return;
        const text = editor.value;
        if (mdUndoStack.length > 0 && mdUndoStack[mdUndoStack.length - 1] === text) {
            return;
        }
        mdUndoStack.push(text);
        if (mdUndoStack.length > 50) mdUndoStack.shift();
        mdRedoStack = [];
    }

    function performMdUndo() {
        if (mdUndoStack.length <= 1) return;
        const currentVal = mdUndoStack.pop();
        mdRedoStack.push(currentVal);
        const prevVal = mdUndoStack[mdUndoStack.length - 1];
        document.getElementById('markdown-editor').value = prevVal;
    }

    function performMdRedo() {
        if (mdRedoStack.length === 0) return;
        const nextVal = mdRedoStack.pop();
        mdUndoStack.push(nextVal);
        document.getElementById('markdown-editor').value = nextVal;
    }

    function insertMarkdownFormat(syntaxBefore, syntaxAfter = '') {
        const textarea = document.getElementById('markdown-editor');
        if (!textarea) return;
        const start = textarea.selectionStart;
        const end = textarea.selectionEnd;
        const text = textarea.value;
        const selectedText = text.substring(start, end);
        const replacement = syntaxBefore + selectedText + syntaxAfter;
        
        pushMdUndoState();
        textarea.value = text.substring(0, start) + replacement + text.substring(end);
        
        textarea.focus();
        textarea.selectionStart = start + syntaxBefore.length;
        textarea.selectionEnd = start + syntaxBefore.length + selectedText.length;
        pushMdUndoState();
        vscode.postMessage({ type: 'contentChanged' });
    }

    // Toolbar Event Binding Setup Functions
    function setupDocxToolbarEvents() {
        const undoBtn = document.getElementById('docx-tb-undo');
        const redoBtn = document.getElementById('docx-tb-redo');
        const fontFam = document.getElementById('docx-tb-font-family');
        const fontSz = document.getElementById('docx-tb-font-size');
        const boldBtn = document.getElementById('docx-tb-bold');
        const italicBtn = document.getElementById('docx-tb-italic');
        const underlineBtn = document.getElementById('docx-tb-underline');
        const strikeBtn = document.getElementById('docx-tb-strike');
        const textColorBtn = document.getElementById('docx-tb-text-color-btn');
        const textColor = document.getElementById('docx-tb-text-color');
        const textColorIndicator = document.getElementById('docx-tb-text-color-indicator');
        const fillColorBtn = document.getElementById('docx-tb-fill-color-btn');
        const fillColor = document.getElementById('docx-tb-fill-color');
        const fillColorIndicator = document.getElementById('docx-tb-fill-color-indicator');
        const alignL = document.getElementById('docx-tb-align-left');
        const alignC = document.getElementById('docx-tb-align-center');
        const alignR = document.getElementById('docx-tb-align-right');
        const alignJ = document.getElementById('docx-tb-align-justify');
        const bulletBtn = document.getElementById('docx-tb-list-bullet');
        const numBtn = document.getElementById('docx-tb-list-check');

        if (undoBtn) undoBtn.onclick = (e) => { e.preventDefault(); performDocxUndo(); };
        if (redoBtn) redoBtn.onclick = (e) => { e.preventDefault(); performDocxRedo(); };
        if (boldBtn) boldBtn.onclick = (e) => { e.preventDefault(); executeDocxCommand('bold'); };
        if (italicBtn) italicBtn.onclick = (e) => { e.preventDefault(); executeDocxCommand('italic'); };
        if (underlineBtn) underlineBtn.onclick = (e) => { e.preventDefault(); executeDocxCommand('underline'); };
        if (strikeBtn) strikeBtn.onclick = (e) => { e.preventDefault(); executeDocxCommand('strikeThrough'); };

        if (fontFam) {
            fontFam.onchange = () => executeDocxCommand('fontName', fontFam.value);
        }
        if (fontSz) {
            fontSz.onchange = () => executeDocxCommand('fontSize', fontSz.value);
        }

        if (textColorBtn) textColorBtn.onclick = (e) => { e.preventDefault(); textColor.click(); };
        if (textColor) {
            textColor.onchange = () => {
                const hex = textColor.value;
                if (textColorIndicator) textColorIndicator.style.backgroundColor = hex;
                executeDocxCommand('foreColor', hex);
            };
        }

        if (fillColorBtn) fillColorBtn.onclick = (e) => { e.preventDefault(); fillColor.click(); };
        if (fillColor) {
            fillColor.onchange = () => {
                const hex = fillColor.value;
                if (fillColorIndicator) fillColorIndicator.style.backgroundColor = hex;
                executeDocxCommand('hiliteColor', hex);
            };
        }

        if (alignL) alignL.onclick = (e) => { e.preventDefault(); executeDocxCommand('justifyLeft'); };
        if (alignC) alignC.onclick = (e) => { e.preventDefault(); executeDocxCommand('justifyCenter'); };
        if (alignR) alignR.onclick = (e) => { e.preventDefault(); executeDocxCommand('justifyRight'); };
        if (alignJ) alignJ.onclick = (e) => { e.preventDefault(); executeDocxCommand('justifyFull'); };
        if (bulletBtn) bulletBtn.onclick = (e) => { e.preventDefault(); executeDocxCommand('insertUnorderedList'); };
        if (numBtn) numBtn.onclick = (e) => { e.preventDefault(); executeDocxCommand('insertOrderedList'); };

        const docxContainer = document.getElementById('docx-container');
        if (docxContainer) {
            docxContainer.addEventListener('input', () => {
                clearTimeout(docxInputTimeout);
                docxInputTimeout = setTimeout(() => {
                    pushDocxUndoState();
                }, 800);
            });
        }
    }

    function setupMarkdownToolbarEvents() {
        const undoBtn = document.getElementById('md-tb-undo');
        const redoBtn = document.getElementById('md-tb-redo');
        const boldBtn = document.getElementById('md-tb-bold');
        const italicBtn = document.getElementById('md-tb-italic');
        const strikeBtn = document.getElementById('md-tb-strike');
        const codeBtn = document.getElementById('md-tb-code');
        const h1Btn = document.getElementById('md-tb-h1');
        const h2Btn = document.getElementById('md-tb-h2');
        const h3Btn = document.getElementById('md-tb-h3');
        const linkBtn = document.getElementById('md-tb-link');
        const quoteBtn = document.getElementById('md-tb-quote');
        const bulletBtn = document.getElementById('md-tb-list-bullet');
        const numBtn = document.getElementById('md-tb-list-num');
        const tableBtn = document.getElementById('md-tb-table');

        if (undoBtn) undoBtn.onclick = (e) => { e.preventDefault(); performMdUndo(); };
        if (redoBtn) redoBtn.onclick = (e) => { e.preventDefault(); performMdRedo(); };
        if (boldBtn) boldBtn.onclick = (e) => { e.preventDefault(); insertMarkdownFormat('**', '**'); };
        if (italicBtn) italicBtn.onclick = (e) => { e.preventDefault(); insertMarkdownFormat('*', '*'); };
        if (strikeBtn) strikeBtn.onclick = (e) => { e.preventDefault(); insertMarkdownFormat('~~', '~~'); };
        if (codeBtn) codeBtn.onclick = (e) => { e.preventDefault(); insertMarkdownFormat('`', '`'); };
        if (h1Btn) h1Btn.onclick = (e) => { e.preventDefault(); insertMarkdownFormat('# ', ''); };
        if (h2Btn) h2Btn.onclick = (e) => { e.preventDefault(); insertMarkdownFormat('## ', ''); };
        if (h3Btn) h3Btn.onclick = (e) => { e.preventDefault(); insertMarkdownFormat('### ', ''); };
        if (linkBtn) linkBtn.onclick = (e) => { e.preventDefault(); insertMarkdownFormat('[', '](url)'); };
        if (quoteBtn) quoteBtn.onclick = (e) => { e.preventDefault(); insertMarkdownFormat('> ', ''); };
        if (bulletBtn) bulletBtn.onclick = (e) => { e.preventDefault(); insertMarkdownFormat('- ', ''); };
        if (numBtn) numBtn.onclick = (e) => { e.preventDefault(); insertMarkdownFormat('1. ', ''); };
        if (tableBtn) {
            tableBtn.onclick = (e) => {
                e.preventDefault();
                insertMarkdownFormat('\n| Column 1 | Column 2 |\n| -------- | -------- |\n| Cell 1   | Cell 2   |\n');
            };
        }

        const mdEditor = document.getElementById('markdown-editor');
        if (mdEditor) {
            mdEditor.addEventListener('input', () => {
                clearTimeout(mdInputTimeout);
                mdInputTimeout = setTimeout(() => {
                    pushMdUndoState();
                }, 800);
            });
        }
    }

    // PDF Print Export / PDF Action
    btnGlobalPdf.addEventListener('click', () => {
        if (fileData.ext === 'md' || fileData.ext === 'markdown') {
            if (isMdEditing) {
                btnGlobalEdit.click();
            }
            const exportLabel = btnGlobalPdf.textContent;
            btnGlobalPdf.textContent = UVI18n.t('Exporting...');
            const opt = {
                margin:       10,
                filename:     fileData.name.replace(/\.(md|markdown)$/i, '.pdf'),
                image:        { type: 'jpeg', quality: 0.98 },
                html2canvas:  { scale: 2 },
                jsPDF:        { unit: 'mm', format: 'a4', orientation: 'portrait' }
            };
            html2pdf().set(opt).from(mdContainer).save().catch((error) => {
                vscode.postMessage({ type: 'error', message: 'PDF export failed: ' + (error && error.message ? error.message : String(error)) });
            }).finally(() => {
                btnGlobalPdf.textContent = exportLabel;
            });
        }
    });

    // Dynamic Zoom Scaling for DOCX Previews
    function adjustDocxScale() {
        const wrapper = document.getElementById('docx-container-wrapper');
        const container = document.getElementById('docx-container');
        if (!wrapper || !container) return;

        const sections = container.querySelectorAll('section');
        if (sections.length === 0) return;

        const wrapperWidth = wrapper.clientWidth - 48; // Padding tolerance
        if (wrapperWidth <= 0) return;

        sections.forEach(section => {
            const inlineWidthStr = section.style.width;
            if (!inlineWidthStr) return;

            let naturalWidth = parseFloat(inlineWidthStr);
            if (inlineWidthStr.endsWith('pt')) {
                naturalWidth = naturalWidth * 1.3333; // Convert pt to px
            }

            if (naturalWidth > 0) {
                if (wrapperWidth < naturalWidth) {
                    const scale = wrapperWidth / naturalWidth;
                    section.style.zoom = scale;
                } else {
                    section.style.zoom = 1;
                }
            }
        });
    }

    // Auto-scale on window resize
    window.addEventListener('resize', () => {
        if (!docxPane.classList.contains('hidden')) {
            adjustDocxScale();
        }
    });

    // Initialize all toolbar handlers
    setupDocxToolbarEvents();
    setupMarkdownToolbarEvents();

})();
