/* Adds the Office copy editors to the viewers that open the files: after a viewer draws a spreadsheet, Word-family or
 * presentation file and the copy editors are on, the header gets one button ("Save as new .xlsx", "Edit text" or "Edit
 * slides"). Each editor saves a new file through the Save dialog; the opened file is never written. Nothing is
 * decided by file name alone: the viewer must have drawn the file first. Needs the cores, the shell and the two panels.
 * Loaded as a classic script (window.UVOfficeEdit). */
(function (root, factory) {
    root.UVOfficeEdit = factory(root);
})(typeof self !== 'undefined' ? self : this, function (win) {
    'use strict';

    const MAX_STAGE_BYTES = 512 * 1024 * 1024;
    let button = null;
    let handler = null;
    let panel = null;
    let panelFor = '';

    const t = (ctx, key, vars) => ctx.t(key, vars);

    function ensureButton() {
        if (button) return button;
        const bar = win.document.getElementById('toolbar-actions');
        if (!bar) return null;
        button = win.document.createElement('button');
        button.type = 'button';
        button.id = 'global-tb-officeedit';
        button.className = 'tb-btn tb-primary hidden';
        button.addEventListener('click', () => { if (handler) void handler(); });
        bar.insertBefore(button, bar.firstChild);
        return button;
    }

    function hide() {
        handler = null;
        if (button) button.classList.add('hidden');
    }

    /** Shows the header button. `needs` names the globals the editor uses, so a window with mixed old and new files says so plainly. */
    function offer(ctx, label, title, needs, run) {
        const node = ensureButton();
        if (!node) return;
        node.textContent = label;
        node.title = title;
        handler = async () => {
            try {
                win.UVSkew.need(win, needs);
                await run();
            } catch (error) {
                ctx.say(error && error.message ? error.message : String(error));
            }
        };
        node.classList.remove('hidden');
    }

    function openPanel(ctx, open, load) {
        if (panel) panel.close();
        panelFor = ctx.fileData.name;
        panel = open(ctx, win, load);
    }

    async function loadBlocks(ctx) {
        const { fileData } = ctx;
        const ext = fileData.originalExt;
        const bytes = fileData.bytes;
        const Core = win.UVWordEditCore;
        if (!bytes) throw new Error('No file content loaded');
        if (['dotx', 'dotm', 'docm'].includes(ext)) {
            await win.UVFormats.assertZipBudget(win.JSZip, bytes, MAX_STAGE_BYTES);
            return Core.fromDocx(win.JSZip, bytes);
        }
        if (ext === 'odt') return Core.fromParagraphs((await win.UVFormats.parseOpenDocument(win.JSZip, bytes)).paragraphs);
        if (ext === 'rtf') return Core.fromParagraphs(win.UVFormats.parseRtf(bytes).paragraphs);
        if (ext === 'epub') {
            const book = await win.UVFormats.parseEpub(win.JSZip, bytes);
            return Core.fromEpub(book, (html) => new win.DOMParser().parseFromString(html, 'text/html'));
        }
        if (ext === 'doc' || ext === 'wps') {
            if (!win.UVLegacy) throw new Error('The old Word reader is not loaded.');
            return Core.fromLegacy(await win.UVLegacy.read(ext, bytes, { JSZip: win.JSZip, parseEml: win.UVFormats.parseEml }));
        }
        throw new Error('This file type has no text editor.');
    }

    async function loadDeck(ctx) {
        const { fileData } = ctx;
        if (!fileData.bytes) throw new Error('No file content loaded');
        await win.UVFormats.assertZipBudget(win.JSZip, fileData.bytes, MAX_STAGE_BYTES);
        return win.UVPptxEditCore.loadDeck(win.JSZip, fileData.bytes, fileData.originalExt);
    }

    let sheetShell = null;
    async function saveSheetCopy(ctx, entry) {
        const Sheet = win.UVSheetCopyCore;
        if (!sheetShell) sheetShell = win.UVOfficeShell.create(ctx, win, { title: t(ctx, 'Save as a new Excel workbook'), label: t(ctx, 'Spreadsheet copy'), mirror: true });
        try {
            const bytes = await entry.copyBytes(ctx);
            const accepted = await sheetShell.confirm(
                t(ctx, 'Save this workbook as a new Excel file?'),
                [t(ctx, 'The new file holds the sheets as they are now, including every cell you changed.')],
                Sheet.lossNotes(ctx.fileData.originalExt).map((line) => t(ctx, line)),
                t(ctx, 'Choose where to save'),
            );
            if (accepted) sheetShell.exportCopy(Sheet.copyName(ctx.fileData.name), 'xlsx', bytes);
        } catch (error) {
            sheetShell.say(t(ctx, 'The copy could not be written: {reason}', { reason: error && error.message ? error.message : String(error) }));
        }
    }

    function afterRender(ctx, entry) {
        const { fileData } = ctx;
        if (fileData.copyEditing !== true || fileData.decrypted || !fileData.bytes) return;
        const ext = fileData.originalExt;
        if (win.UVSheetCopyCore && win.UVSheetCopyCore.isCopySheet(ext) && entry.copyBytes) {
            offer(ctx, t(ctx, 'Save as new .xlsx'), t(ctx, 'Save the workbook with your edits as a new Excel file'), ['UVSheetCopyCore', 'UVOfficeShell'], () => saveSheetCopy(ctx, entry));
        } else if (win.UVWordEditCore && win.UVWordEditCore.EXTENSIONS.includes(ext)) {
            offer(ctx, t(ctx, 'Edit text'), t(ctx, 'Edit the text and save it as a new Word document'), ['UVWordEditCore', 'UVDocxWriteCore', 'UVOfficeShell', 'UVWordEditUi'], () => openPanel(ctx, win.UVWordEditUi.open, () => loadBlocks(ctx)));
        } else if (win.UVPptxEditCore && win.UVPptxEditCore.EXTENSIONS.includes(ext)) {
            offer(ctx, t(ctx, 'Edit slides'), t(ctx, 'Edit slide text, reorder or delete slides and save a new presentation'), ['UVPptxEditCore', 'UVOfficeShell', 'UVPptxEditUi'], () => openPanel(ctx, win.UVPptxEditUi.open, () => loadDeck(ctx)));
        }
    }

    /** Wraps render of every registered viewer so the button follows what is on screen. */
    function install(registry) {
        registry.all().forEach((entry) => {
            const draw = entry.render;
            entry.render = async (ctx, ...rest) => {
                hide();
                // A reload of the same file keeps an open editor and its unsaved edits; another file closes it.
                if (panel && panelFor !== ctx.fileData.name) { panel.close(); panel = null; }
                const result = await draw.call(entry, ctx, ...rest);
                try {
                    afterRender(ctx, entry);
                } catch (error) {
                    console.error('The copy editor could not be offered:', error);
                }
                return result;
            };
        });
    }

    if (win.UVRegistry && win.document) install(win.UVRegistry);
    return { install, hide, loadBlocks };
});
