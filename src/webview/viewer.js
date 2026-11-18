// Main webview script for FileGrix Document Viewer: the shell.
// It receives the file from the host (one message or in chunks), works out what the file really is, hands it to
// the viewer registered for that kind (see registry.js) and routes saves, undo and the global toolbar to it.
// Each format lives in its own file and registers itself with UVRegistry.
(function() {
    const vscode = acquireVsCodeApi();

    // Forward warnings and errors from the page to the host's "FileGrix" log: webview consoles are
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

    const btnAppearance = document.getElementById('global-tb-appearance');

    function setPageAppearance(match) {
        document.body.classList.toggle('page-match-theme', match);
        btnAppearance.setAttribute('aria-pressed', String(match));
        const label = UVI18n.t(match ? 'Original colours' : 'Match theme colours');
        btnAppearance.title = label;
        btnAppearance.setAttribute('aria-label', label);
    }
    btnAppearance.addEventListener('click', () => setPageAppearance(!document.body.classList.contains('page-match-theme')));

    // XML DOMParser patch for malformed files. Word and other office files often contain unclosed tags or
    // unescaped characters that Word ignores but a strict browser parser rejects, which would show 'parsererror' text.
    const originalParse = window.DOMParser.prototype.parseFromString;
    window.DOMParser.prototype.parseFromString = function(str, type) {
        if (type === 'application/xml' || type === 'text/xml') {
            str = str.replace(/&(?!(?:apos|quot|[gl]t|amp);|#)/g, '&amp;');
            str = str.replace(/<w:t([^>]*)>([^<]*?)<\/w:r>/g, '<w:t$1>$2</w:t></w:r>');
        }
        return originalParse.call(this, str, type);
    };

    // ---- state and page elements ------------------------------------------------------------

    const loader = document.getElementById('loader');
    const fileNameTitle = document.getElementById('file-name-title');
    const fileIconBadge = document.getElementById('file-icon-badge');
    const btnGlobalEdit = document.getElementById('global-tb-edit');
    const btnGlobalSave = document.getElementById('global-tb-save');
    const btnGlobalPdf = document.getElementById('global-tb-pdf');
    const btnGlobalPrint = document.getElementById('global-tb-print');
    const btnConvert = document.getElementById('global-tb-convert');
    const btnRefresh = document.getElementById('global-tb-refresh');
    const btnCopyLink = document.getElementById('global-tb-copylink');
    const btnTextEditor = document.getElementById('global-tb-texteditor');
    const toolbarButtons = { edit: btnGlobalEdit, save: btnGlobalSave, pdf: btnGlobalPdf };

    const fileData = {
        name: '',
        originalName: '',
        sensitive: false,
        ext: '',
        originalExt: '',
        bytes: null,
        resourceUri: null, // set for streamed media/image instead of bytes
        readOnly: false,
        copyEditing: false,
        hexEditing: false,
        /** True when the bytes were decrypted here with a password. Such a document is read-only and is never written back. */
        decrypted: false,
        textFormat: null,
    };

    /** The Changes button and panel (reviewView.js), or null when its scripts are missing. */
    let reviewView = null;
    /** The viewer that drew the current file, or null. */
    let active = null;
    /** Position remembered for this file by an earlier session, applied once it is drawn. */
    let pendingState = null;
    /** A viewer kind chosen explicitly (the hex view), by the host or the user, instead of the one the content selects. */
    let forcedKind = null;

    // A document opened with a password holds decrypted bytes. Writing them back would silently remove the person's
    // protection, so every message that could change the file is dropped for it (see markDecrypted).
    const WRITE_MESSAGES = new Set(['save', 'contentChanged', 'saveRequested']);

    // Sends document bytes to the host as a transferable ArrayBuffer (no Array.from copy).
    function postSave(bytes) {
        if (fileData.decrypted) return;
        const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        vscode.postMessage({ type: 'save', data: buffer }, [buffer]);
    }

    const ctx = {
        fileData,
        get readOnly() { return fileData.readOnly; },
        kind: null,
        settings: { language: 'en', pageAppearance: 'original', hiddenAutoScan: 'badge' },
        showPane,
        t: (key, vars) => UVI18n.t(key, vars),
        postMessage: (message, transfer) => {
            if (fileData.decrypted && WRITE_MESSAGES.has(message.type)) return;
            vscode.postMessage(message, transfer);
        },
        postSave,
        showFallback: (err, kind, options) => showFallback(err, kind, options),
        showDocumentPane,
        detectKind: () => detectKind(),
        renderAs: (kind) => renderKind(kind),
        say: (message) => navigation.say(message, false),
    };

    // Going to a place (page, cell, line ...) and copying a link to the current one. See navigation.js and location.js.
    const navigation = UVNavigation.create({
        doc: document,
        statusEl: document.getElementById('uv-nav-status'),
        t: (key, vars) => UVI18n.t(key, vars),
        active: () => active,
        ctx,
        post: (message) => vscode.postMessage(message),
        openHex: () => openHexNow(),
        location: UVLocation,
        fallback: UVFallback,
    });
    btnCopyLink.addEventListener('click', () => navigation.requestCopy());
    // The switch to the normal editor. The host settles unsaved edits first. The context menu (right click, Shift+F10 or the menu key) offers to remember the choice.
    btnTextEditor.addEventListener('click', () => vscode.postMessage({ type: 'openInTextEditor' }));
    btnTextEditor.addEventListener('contextmenu', (event) => {
        event.preventDefault();
        vscode.postMessage({ type: 'rememberTextEditor' });
    });
    // Convert: the menu of conversions this file offers (convert.js, convertUi.js). The extension host writes every result through the Save dialog.
    UVSkew.need(window, ['UVConvert', 'UVConvertUi', 'UVConvertMedia']);
    const convertMedia = UVConvertMedia.create({
        ui: () => convertUi,
        getFile: () => ({ name: fileData.originalName, bytes: fileData.bytes }),
        t: (key, vars) => UVI18n.t(key, vars),
        say: (message) => navigation.say(message, false),
    });
    UVSkew.need(window, ['UVConvert', 'UVConvertUi', 'UVConvertExtras']);
    const convertUi = UVConvertUi.create({
        button: btnConvert,
        getExt: () => String(fileData.originalExt || fileData.ext || '').toLowerCase(),
        getFile: () => ({ name: fileData.originalName, bytes: fileData.bytes }),
        post: (message, transfer) => ctx.postMessage(message, transfer),
        t: (key, vars) => UVI18n.t(key, vars),
        say: (message) => navigation.say(message, false),
        extraItems: (ext, api) => convertMedia.items(ext).concat(UVConvertExtras.items(ext, api, (key, vars) => UVI18n.t(key, vars))),
    });

    function releaseActive() {
        const entry = active;
        active = null;
        if (window.UVTextGeoEdit) window.UVTextGeoEdit.detach();
        if (!entry || !entry.destroy) return;
        try {
            entry.destroy();
        } catch (error) {
            console.warn('Could not release the ' + entry.id + ' viewer:', error);
        }
    }

    function updateIconBadge(ext) {
        const icons = [
            [['xlsx', 'xls', 'csv', 'tsv'], '📊'], [['pdf'], '📕'], [['docx'], '📘'], [['md', 'markdown'], '📝'], [['zip'], '📦'],
            [['mp3', 'wav'], '🎵'], [['mp4', 'mov', 'webm'], '🎥'], [['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg'], '🖼️'],
        ];
        const match = icons.find(([exts]) => exts.includes(ext));
        fileIconBadge.textContent = match ? match[1] : '📄';
    }

    /** True while the preview page shows the text of the file, which can be printed. Set before the pane is shown. */
    let fallbackPrintable = false;

    /** What Print would draw for the pane on screen, as a function that makes it, or null when there is nothing to print. */
    function printSource(paneEl) {
        if (paneEl && paneEl.id === 'fallback-viewer') return fallbackPrintable ? () => Promise.resolve(UVPrintProviders.text(ctx)) : null;
        return UVPrintProviders.forEntry(active, ctx);
    }

    /** Shows one pane (an element or its id), with the global buttons its viewer asks for. */
    function showPane(pane) {
        const paneEl = typeof pane === 'string' ? document.getElementById(pane) : pane;
        const entry = UVRegistry.all().find((e) => e.paneId === paneEl.id) || null;
        loader.classList.add('hidden');
        document.querySelectorAll('.viewer-pane').forEach((p) => p.classList.add('hidden'));

        Object.values(toolbarButtons).forEach((btn) => btn.classList.add('hidden'));
        ['docx-toolbar', 'markdown-toolbar'].forEach((id) => {
            const toolbar = document.getElementById(id);
            if (toolbar) toolbar.classList.add('hidden');
        });

        btnCopyLink.classList.toggle('hidden', !navigation.canCopy(entry, paneEl.id));
        if (entry) (entry.toolbar || []).forEach((name) => toolbarButtons[name].classList.remove('hidden'));
        // Only PDF and Word pages have a fixed (white) page colour that can be matched to the theme.
        if (entry && entry.appearance) btnAppearance.classList.remove('hidden');
        btnGlobalPrint.classList.toggle('hidden', !printSource(paneEl));
        convertUi.refresh();
        if (fileData.readOnly) {
            btnGlobalEdit.classList.add('hidden');
            btnGlobalSave.classList.add('hidden');
        }
        paneEl.classList.remove('hidden');
    }

    function showDocumentPane(note) {
        const noteEl = document.getElementById('doc-note');
        noteEl.textContent = note || '';
        noteEl.classList.toggle('hidden', !note);
        showPane('doc-viewer');
    }

    // ---- live refresh -----------------------------------------------------------------------
    // The host watches the file and sends the new content as a reload. These helpers keep the place, say that it
    // happened, and show the banner for a file that changed under unsaved edits or disappeared.

    const liveStatus = document.getElementById('uv-live-status');
    const diskBanner = document.getElementById('uv-disk-banner');
    const diskBannerText = document.getElementById('uv-disk-banner-text');
    const btnDiskReload = document.getElementById('uv-disk-reload');
    const btnDiskKeep = document.getElementById('uv-disk-keep');
    /** Set while a reload is being drawn: whether the document had been unlocked with a password. */
    let reloadNote = null;

    const two = (n) => String(n).padStart(2, '0');

    /** "Updated 14:03:21" in the header, announced politely. It never takes focus. */
    function announceUpdate(passwordNeeded) {
        const now = new Date();
        const time = two(now.getHours()) + ':' + two(now.getMinutes()) + ':' + two(now.getSeconds());
        liveStatus.textContent = UVI18n.t(passwordNeeded ? 'Updated {time}. The password is not kept, enter it again.' : 'Updated {time}', { time });
    }

    function hideDiskBanner() {
        diskBanner.classList.add('hidden');
        btnDiskReload.classList.add('hidden');
        btnDiskKeep.classList.add('hidden');
        diskBannerText.textContent = '';
    }

    function showDiskBanner(text, withChoices) {
        diskBannerText.textContent = text;
        btnDiskReload.classList.toggle('hidden', !withChoices);
        btnDiskKeep.classList.toggle('hidden', !withChoices);
        diskBanner.classList.remove('hidden');
    }

    function showDiskStatus(status) {
        if (status === 'changed') showDiskBanner(UVI18n.t('This file changed on disk.'), true);
        else if (status === 'deleted') showDiskBanner(UVI18n.t('File was deleted or moved'), false);
        else hideDiskBanner();
    }

    // The person chose to replace their edits with the file on disk: the host does not ask again.
    btnDiskReload.addEventListener('click', () => vscode.postMessage({ type: 'refresh', discard: true }));
    // Keeping the edits needs no message: the host compares the file with what it loaded before every save and asks first.
    btnDiskKeep.addEventListener('click', hideDiskBanner);
    // Refresh always reads the file again. The host asks first when there are unsaved edits.
    btnRefresh.addEventListener('click', () => vscode.postMessage({ type: 'refresh' }));

    // ---- receiving the file -----------------------------------------------------------------

    function decodeBase64(base64) {
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        return bytes;
    }

    /** Starts showing a file. `message` carries the file name, settings and the content (resourceUri, fileBytes or fileBase64). */
    function beginDocument(message) {
        // A reload replaces the content of the document on screen. The place the person is at is read from the live
        // viewer first, before it is released, so the new content opens at the same spot.
        const reload = message.reload === true && active !== null;
        if (!reload && reviewView) reviewView.reset();
        const snapshot = reload ? captureSnapshot() : null;
        reloadNote = message.reload === true ? { wasDecrypted: fileData.decrypted } : null;
        navigation.markLoading();
        hideDiskBanner();
        btnRefresh.classList.toggle('hidden', message.onDisk === false);
        fileData.name = message.fileName;
        fileData.originalName = message.fileName;
        fileData.sensitive = message.sensitiveFile === true;
        fileData.ext = message.fileExtension;
        fileData.originalExt = String(message.fileExtension || '').toLowerCase();
        fileData.bytes = null;
        fileData.readOnly = Boolean(message.readOnly);
        fileData.copyEditing = message.copyEditing === true;
        fileData.hexEditing = message.hexEditing === true;
        fileData.decrypted = false;
        removeProtectedNote();
        fileData.editBlocked = message.editBlocked || null;
        fileData.editLimitMb = message.editLimitMb || null;
        fileData.pdfView = message.pdfView || null;
        fileData.textFormat = null;
        fileData.resourceUri = null;
        pendingState = snapshot || message.state || null;
        forcedKind = message.viewer === 'hex' ? 'hex' : null;
        releaseActive();
        UVRegistry.all().forEach((entry) => { if (entry.reset) entry.reset(); });
        document.body.classList.toggle('read-only', fileData.readOnly);

        ctx.settings.language = message.language;
        ctx.settings.pageAppearance = message.pageAppearance;
        ctx.settings.hiddenAutoScan = window.UVHiddenModel ? UVHiddenModel.parseMode(message.hiddenAutoScan) : 'badge';
        setPageAppearance(message.pageAppearance === 'match-theme');
        UVI18n.setLanguage(message.language);
        UVContentFont.setMode(document, message.contentFont);
        UVSkew.need(window, ['UVEditorName']);
        const switchLabel = UVEditorName.openLabel(message.appName, (key, vars) => UVI18n.t(key, vars));
        btnTextEditor.textContent = switchLabel;
        btnTextEditor.title = switchLabel;
        btnTextEditor.setAttribute('aria-label', switchLabel);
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
            fileData.bytes = decodeBase64(message.fileBase64);
            console.log(`[UltimateViewer] Received ${fileData.bytes.byteLength} bytes for ${message.fileName}`);
        } else {
            console.error('[UltimateViewer] no file content in init message!');
        }

        fileNameTitle.textContent = fileData.name;
        updateIconBadge(fileData.ext);
        // The hidden-content panel keeps its own copy of the bytes now, before a viewer can take the buffer away.
        if (hiddenUi) hiddenUi.documentStarted(fileData, ctx.settings.hiddenAutoScan);
        void loadDocument();
    }

    const assembler = UVSession.createChunkAssembler();

    function receiveChunked(message) {
        try {
            if (message.type === 'initStart') {
                assembler.start(message);
            } else if (message.type === 'initChunk') {
                assembler.chunk(message);
            } else {
                const done = assembler.end(message);
                if (done) beginDocument(Object.assign({}, done.meta, { fileBytes: done.bytes, fileBase64: undefined, resourceUri: undefined }));
            }
        } catch (error) {
            assembler.abandon();
            showError(error);
        }
    }

    window.addEventListener('message', (event) => {
        const message = event.data;
        switch (message.type) {
            case 'init':
                assembler.abandon();
                beginDocument(message);
                break;
            case 'initStart':
            case 'initChunk':
            case 'initEnd':
                receiveChunked(message);
                break;
            case 'setViewer':
                // "Open as Hex" on a file that is already open: show it in the chosen viewer, or in its normal one.
                forcedKind = message.viewer === 'hex' ? 'hex' : null;
                if (fileData.resourceUri || (fileData.bytes && fileData.bytes.byteLength > 0)) void loadDocument();
                // A viewer can take the bytes away (pdf.js transfers them to its worker): ask the host for the file again.
                else if (fileData.bytes) vscode.postMessage({ type: 'ready' });
                break;
            case 'convertDone':
            case 'convertFailed':
            case 'convertCancelled':
                convertUi.onHostMessage(message);
                break;
            case 'loadError':
                // The host already wrote a plain sentence. Show it as it is, under the file's name, not as "could not be opened as Binary file: ...".
                if (message.fileName) { fileData.name = message.fileName; fileNameTitle.textContent = message.fileName; }
                void showFallback(null, 'binary', { preview: false, reasonText: message.message || UVI18n.t('Failed to load file') });
                break;
            case 'contentFont':
                // The setting changed in the editor: apply it to the open page at once.
                UVContentFont.setMode(document, message.value);
                break;
            case 'diskStatus':
                showDiskStatus(message.status);
                break;
            case 'goTo':
                void navigation.go(message.location, message.id);
                break;
            case 'copyLinkRequest':
                navigation.requestCopy();
                break;
            case 'linkCopied':
                navigation.say(UVI18n.t('Link copied: {link}', { link: String(message.text || '') }), true);
                break;
            case 'reloadFailed':
                // The old content stays on screen: say why it was not replaced.
                showDiskBanner(UVI18n.t('Could not reload the file: {reason}', { reason: String(message.message || '') }), false);
                break;
            case 'reviewState':
            case 'reviewImageData':
                if (reviewView) reviewView.receive(message);
                break;
            case 'requestSave':
                // The host (Ctrl+S / Save As / hot exit) asked for the current document bytes.
                void performSave();
                break;
            case 'undo':
            case 'redo':
                // Forward host undo/redo to the viewer that is editing.
                if (active && active.undoRedo) active.undoRedo(message.type, ctx);
                break;
        }
    });

    // Notify backend we are ready to receive data
    vscode.postMessage({ type: 'ready' });

    // Save: the viewer that drew the file produces the bytes (an unchanged document answers from its cache).
    async function performSave() {
        if (fileData.decrypted) {
            vscode.postMessage({ type: 'error', message: UVI18n.t('Saving was refused. This document was opened with a password, and saving would remove the protection.') });
            return;
        }
        try {
            if (window.UVTextGeoEdit && window.UVTextGeoEdit.dirty()) await window.UVTextGeoEdit.save();
            else if (active && active.save) await active.save(ctx);
            // pdf / zip / media / image are read-only: nothing to save.
        } catch (err) {
            console.error('Save error:', err);
            vscode.postMessage({ type: 'error', message: 'Save failed: ' + err.message });
        }
    }

    // ---- choosing a viewer ------------------------------------------------------------------
    // The file's content decides, not its name, and a file that cannot be opened with its viewer is shown as a
    // preview instead. Nothing ends in an error page.
    const KIND_EXTENSION = { jpeg: 'jpg', markdown: 'md', jfif: 'jpg' };
    const TEXT_KINDS = new Set(['text', 'json', 'html']);

    /** Works out what the file really is. Without bytes (streamed files) only the extension is known. */
    async function detectKind() {
        const ext = fileData.ext;
        if (!fileData.bytes) return KIND_EXTENSION[ext] || ext;
        const named = await claimByViewers();
        if (named) return named;
        const sniffed = (await UVFormats.sniff(fileData.bytes, fileData.name, JSZip)).kind;
        const kind = KIND_EXTENSION[sniffed] || sniffed;
        const legacyKind = window.UVLegacyDetect ? window.UVLegacyDetect.kindFor(ext, kind) : null;
        if (legacyKind) return legacyKind;
        const container = ['gzip', 'bzip2', 'xz'].includes(kind);
        const claimed = UVRegistry.all().find((e) => (e.claims && e.claims.extensions.includes(ext) && e.claims.overKinds.includes(kind))
            || (container && e.containerExtensions && e.containerExtensions.includes(ext)));
        if (claimed) return claimed.kinds[0];
        if (TEXT_KINDS.has(kind) || kind === 'svg') {
            UVSkew.need(window, ['UVDiagramFile']);
            if (['md', 'markdown'].includes(ext) || UVDiagramFile.isDiagramExtension(ext)) return 'md';
            if (ext === 'ipynb') return 'ipynb';
            if (ext === 'csv' || ext === 'tsv') return ext;
            if (ext === 'svg') return 'svg';
            return (await detectTextByViewers()) || (await detectByExtension()) || 'text';
        }
        if (kind === 'ole' && (ext === 'xls' || ext === 'xlsx')) return 'xls';
        if (kind === 'binary') return (await detectByViewers()) || kind;
        return kind;
    }

    /** A viewer may claim a file before the content kind is used (see registry.js): for formats stored inside a container that sniffing would name instead, such as a zip, a database or a gzip stream. */
    async function claimByViewers() {
        for (const entry of UVRegistry.all()) {
            if (!entry.claim) continue;
            const kind = await entry.claim(ctx);
            if (kind) return kind;
        }
        return null;
    }

    /**
     * A file whose bytes read as text but whose extension belongs to a viewer for binary formats (a hand-written .stat or .len, a text .nib)
     * still goes to that viewer; its own parser then opens it or ends on the preview page with a reason.
     */
    async function detectByExtension() {
        const entry = UVRegistry.forExtension(fileData.ext);
        return entry && entry.detect ? entry.detect(ctx) : null;
    }

    /** A viewer for a format that UVFormats.sniff does not know can recognise its own files (see registry.js). */
    async function detectByViewers() {
        for (const entry of UVRegistry.all()) {
            if (!entry.detect) continue;
            const kind = await entry.detect(ctx);
            if (kind) return kind;
        }
        return null;
    }

    /** A viewer for an XML text format (such as draw.io) recognises its own files through detectText (see registry.js). */
    async function detectTextByViewers() {
        for (const entry of UVRegistry.all()) {
            if (!entry.detectText) continue;
            const kind = await entry.detectText(ctx);
            if (kind) return kind;
        }
        return null;
    }

    async function renderKind(kind) {
        const entry = UVRegistry.forKind(kind);
        if (!entry) {
            // The extension names a format the viewer knows, but the bytes are not that format: say so instead of "no viewer".
            const expected = kind === 'binary' ? UVFormats.describe(KIND_EXTENSION[fileData.ext] || fileData.ext) : null;
            if (expected && expected.label !== 'Unknown file' && expected.label !== 'Binary file' && expected.label !== 'Text file') {
                return showFallback(null, kind, { reasonText: UVI18n.t('The contents are not in the {type} format. The file may be damaged or have the wrong extension. Here is a preview instead.', { type: UVI18n.t(expected.label) }) });
            }
            return showFallback(null, kind);
        }
        releaseActive();
        fileData.ext = entry.extensionFor ? entry.extensionFor(kind, fileData.ext) : kind;
        ctx.kind = kind;
        active = entry;
        rendering = entry;
        return entry.render(ctx);
    }

    /** A file whose content is locked (encrypted Office or OpenDocument, an encrypted-looking database) says so and why. */
    async function showLocked(lock) {
        await showFallback(null, 'binary', { preview: false, label: lock.app, reasonText: lock.translated ? lock.message : UVI18n.t(lock.message, { app: UVI18n.t(lock.app) }) });
    }

    const PROTECTED_NOTE = 'uv-protected-note';

    function removeProtectedNote() {
        const note = document.getElementById(PROTECTED_NOTE);
        if (note) note.remove();
    }

    /**
     * Takes the plain bytes of a file the person unlocked with a password. From here on the document is read-only for
     * good: the editing controls are hidden by readOnly, and postSave, postMessage and performSave drop every write.
     */
    function markDecrypted(plain) {
        fileData.bytes = plain;
        fileData.decrypted = true;
        fileData.readOnly = true;
        document.body.classList.add('read-only');
        removeProtectedNote();
        const note = document.createElement('p');
        note.id = PROTECTED_NOTE;
        note.className = 'uv-protected-note';
        note.setAttribute('role', 'status');
        note.textContent = UVI18n.t('Opened with a password. Read-only: saving would remove the protection.');
        document.getElementById('viewer-header').after(note);
    }

    /**
     * Asks for the password of a locked Office, OpenDocument or zip file. Returns null when the file was unlocked and
     * should be shown, or the lock to show on the preview page (cancelled, or the file cannot be opened with a password).
     */
    async function unlockWithPassword(lock) {
        if (!window.UVPasswordFlow || !UVPasswordFlow.canUnlock(lock)) return lock;
        const result = await UVPasswordFlow.run({ lock, bytes: fileData.bytes, JSZip, doc: document, host: document.getElementById('viewer-body'), t: UVI18n.t });
        if (result.status === 'unlocked') {
            markDecrypted(result.bytes);
            return null;
        }
        return result.status === 'failed' ? { app: lock.app, family: lock.family, message: result.message, translated: true } : lock;
    }

    /** Draws the document, then tells the hidden-content panel it can show its button and scan. */
    let drawing = null;
    let drawAgain = false;
    /** The viewer the running build is filling. A reload that arrives mid-build releases `active` before the viewer has anything to release, so the build itself is released when it ends. */
    let rendering = null;

    /**
     * Draws the document. Loads run one at a time: a Refresh (or any new bytes) that arrives while a page is still being built
     * does not start a second build beside it, which would leave the first one's toolbars on screen and could end on a blank page.
     * It asks for one more build when the running one is done, so the page always ends on the latest bytes.
     */
    function loadDocument() {
        if (drawing) {
            drawAgain = true;
            return drawing;
        }
        drawing = (async () => {
            try {
                do {
                    drawAgain = false;
                    rendering = null;
                    try {
                        await drawDocument();
                    } finally {
                        if (drawAgain && rendering && rendering.destroy) {
                            // Newer bytes are waiting: what this build put on screen is stale, take it down before the next build.
                            try { rendering.destroy(); } catch (error) { console.warn('Could not release the ' + rendering.id + ' viewer:', error); }
                            if (active === rendering) active = null;
                        }
                        if (hiddenUi) hiddenUi.documentReady();
                    }
                } while (drawAgain);
            } finally {
                drawing = null;
            }
        })();
        return drawing;
    }

    async function drawDocument() {
        let kind = 'binary';
        const note = reloadNote;
        reloadNote = null;
        // The password is never kept: the new bytes are locked again, so the prompt comes back and the note says why.
        if (note && note.wasDecrypted) announceUpdate(true);
        try {
            const found = !forcedKind && fileData.bytes && !fileData.decrypted && window.UVProtection ? await UVProtection.detect(JSZip, fileData.bytes, fileData.name) : null;
            const lock = found ? await unlockWithPassword(found) : null;
            if (lock) {
                await showLocked(lock);
                vscode.postMessage({ type: 'rendered' });
                navigation.markReady();
                return;
            }
            kind = forcedKind || await detectKind();
            await renderKind(kind);
            if (window.UVTextGeoEdit) window.UVTextGeoEdit.attach(ctx);
            restoreSession();
            if (note && !note.wasDecrypted) announceUpdate(false);
            vscode.postMessage({ type: 'rendered' });
            navigation.markReady();
        } catch (err) {
            console.error('Error rendering document:', err);
            releaseActive();
            await showFallback(err, kind);
            vscode.postMessage({ type: 'renderFailed', message: String((err && err.message) || err) });
            navigation.markReady();
        }
    }

    /** Shows the open file in the hex view (a link to a byte offset needs it). Resolves true when the hex view is on screen. */
    async function openHexNow() {
        if (!fileData.resourceUri && !(fileData.bytes && fileData.bytes.byteLength > 0)) return false;
        forcedKind = 'hex';
        vscode.postMessage({ type: 'viewMode', mode: 'hex' });
        await loadDocument();
        return Boolean(active && active.id === 'hex');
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
        const described = UVFormats.describe(kind);
        // A viewer kind the format table does not list would read "Unknown file"; the extension names it better.
        const info = described.label === 'Unknown file' && fileData.ext ? { ...described, label: `${fileData.ext.toUpperCase()} file` } : described;
        const bytes = (options && options.preview === false) ? null : await bytesForPreview();
        const sniffed = bytes ? (await UVFormats.sniff(bytes, fileData.name, JSZip)).kind : 'binary';
        const asText = bytes && (TEXT_KINDS.has(sniffed) || sniffed === 'svg');
        // Any viewer that notices a password (for example the legacy Excel reader) gets the same plain wording.
        const locked = !(options && options.reasonText) && err && err.code !== 'password-cancelled' && /password|encrypted/i.test(String(err.message || err));
        const reason = options && options.reasonText
            ? options.reasonText
            : locked
            ? t('This file is password-protected. FileGrix cannot open it. Open it with the app that made it, or save an unprotected copy to view it here.')
            : err
            ? t(bytes ? "This file could not be opened as {type}: {reason} Here is a preview instead." : "This file could not be opened as {type}: {reason}", { type: t(info.label), reason: UVFallback.plainReason(err.message || err, t).replace(/\s*$/, '.').replace(/\.\.$/, '.') })
            : null;
        UVFallback.show(document, {
            title: fileData.name,
            label: options && options.label ? t(options.label) : t(info.label),
            size: bytes ? bytes.length : undefined,
            reason,
            bytes,
            mode: bytes ? (asText ? 'text' : 'hex') : 'none',
            isJson: sniffed === 'json' || fileData.ext === 'json',
            t,
            hexDump: UVFormats.hexDump,
            canOpenHex: kind !== 'hex' && Boolean(fileData.bytes || fileData.resourceUri),
            actions: {
                openHex: () => {
                    renderKind('hex').then(() => vscode.postMessage({ type: 'rendered' }), (error) => showError(error));
                },
                openAsText: () => vscode.postMessage({ type: 'openAsText' }),
                openExternal: () => vscode.postMessage({ type: 'openExternal' }),
                reveal: () => vscode.postMessage({ type: 'reveal' }),
            },
        });
        fallbackPrintable = Boolean(asText && fileData.bytes);
        showPane('fallback-viewer');
    }

    /** The host could not give us the file (too large, unreadable). Say so plainly and offer the other ways in. */
    function showError(err) {
        void showFallback(err, 'binary', { preview: false });
    }

    // ---- global toolbar ---------------------------------------------------------------------

    btnGlobalEdit.addEventListener('click', () => { if (active && active.toggleEdit) active.toggleEdit(ctx); });
    btnGlobalPdf.addEventListener('click', () => { if (active && active.exportPdf) active.exportPdf(ctx); });
    // The host reports when the extension's files changed on disk after it started; show the reload bar.
    UVSkew.need(window, ['UVContentFont']);
    UVContentFont.observe(document);
    UVSkew.watch(window, (message) => vscode.postMessage(message));
    // Print: a print-ready PDF made here and opened by the host in the system's PDF app (the editor blocks window.print()).
    UVPrintUi.create({
        button: btnGlobalPrint,
        getName: () => fileData.originalName,
        source: () => printSource(document.querySelector('.viewer-pane:not(.hidden)')),
        post: (message, transfer) => vscode.postMessage(message, transfer),
    });
    // Ask AI: a floating toolbar on selection that hands the text, with its place in the file, to an AI agent (see aiToolbar.js).
    // It is optional: a window that still runs old files only loses this feature.
    try {
        UVSkew.need(window, ['UVAiContext', 'UVAiViewers', 'UVAiToolbar']);
        UVAiViewers.attach(UVRegistry, window);
        UVAiToolbar.create({
            win: window,
            doc: document,
            t: (key, vars) => UVI18n.t(key, vars),
            getEntry: () => active,
            getContext: () => ctx,
            getFileName: () => fileData.originalName,
            isSensitive: () => fileData.sensitive,
            post: (message) => vscode.postMessage(message),
        });
    } catch (error) {
        console.warn('[UltimateViewer] Ask AI is not available:', error);
    }
    // Hidden content: what a reader cannot see in the file (hidden text, comments, scripts, invisible characters, wording aimed at AI agents). The scan is local and optional.
    const hiddenUi = window.UVHiddenUi && window.UVHiddenModel ? UVHiddenUi.create({
        doc: document,
        t: (key, vars) => UVI18n.t(key, vars),
        getFile: () => fileData,
        getActive: () => active,
        getCtx: () => ctx,
        post: (message, transfer) => vscode.postMessage(message, transfer),
    }) : null;
    // Review changes: a Changes button and panel that compare the file with an earlier version (see reviewView.js). Optional like Ask AI.
    try {
        UVSkew.need(window, ['UVReviewCore', 'UVReviewView']);
        reviewView = UVReviewView.create({
            win: window,
            doc: document,
            t: (key, vars) => UVI18n.t(key, vars),
            host: document.getElementById('toolbar-actions'),
            getEntry: () => active,
            getContext: () => ctx,
            post: (message) => vscode.postMessage(message),
        });
    } catch (error) {
        console.warn('[UltimateViewer] Review changes is not available:', error);
    }
    // Save goes through VS Code so the dirty marker, backups and Save As stay in sync.
    btnGlobalSave.addEventListener('click', () => { if (!fileData.decrypted) vscode.postMessage({ type: 'saveRequested' }); });

    // Cell text colours depend on the theme, and diagram colours too: viewers redraw when the theme changes.
    UVTheme.watch(document, () => UVRegistry.all().forEach((entry) => { if (entry.themeChanged) entry.themeChanged(); }));

    // ---- remembered position ----------------------------------------------------------------

    /** Where the person is in the document on screen: what the viewer reports plus the scroll offsets. Null when nothing is drawn. */
    function captureViewState() {
        if (!active) return null;
        return {
            name: fileData.originalName,
            viewer: active.captureState ? active.captureState() : null,
            scroll: UVSession.collectScroll(document.getElementById(active.paneId)),
        };
    }

    /** The same place in the form the restore step reads (see UVSession.sanitizeState). */
    function captureSnapshot() {
        const state = captureViewState();
        return state ? Object.assign({ v: UVSession.STATE_VERSION }, state) : null;
    }

    const session = UVSession.createSession({
        api: vscode,
        doc: document,
        capture: captureViewState,
        apply(state) {
            if (active && active.restoreState && state.viewer) active.restoreState(state.viewer);
            UVSession.applyScroll(document, state.scroll);
        },
    });
    session.attach(window);
    ['click', 'keyup'].forEach((name) => document.addEventListener(name, () => session.notify(), true));

    function restoreSession() {
        const state = pendingState;
        pendingState = null;
        session.restore(state, fileData.originalName);
        session.notify();
    }
})();
