/* Word (.docx) viewer and editor: docx-preview draws the page, the toolbar edits it in place, and Save rebuilds
 * the file from the visible HTML. Loaded as a classic script (window.UVDocxView). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('./textHistory.js'));
    } else {
        root.UVDocxView = factory(root.UVTextHistory);
        if (root.UVRegistry) root.UVDocxView.registerWith(root.UVRegistry, () => root);
    }
})(typeof self !== 'undefined' ? self : this, function (TextHistory) {
    'use strict';

    // Toolbar button id (without the "docx-tb-" prefix) to the execCommand it runs.
    const COMMANDS = {
        bold: 'bold', italic: 'italic', underline: 'underline', strike: 'strikeThrough',
        'align-left': 'justifyLeft', 'align-center': 'justifyCenter', 'align-right': 'justifyRight', 'align-justify': 'justifyFull',
        'list-bullet': 'insertUnorderedList', 'list-check': 'insertOrderedList',
    };

    /** Browsers need well-formed XHTML for the Word writer; this parses the HTML and serialises it again. */
    function cleanHtmlToXhtml(html, win) {
        try {
            const parsed = new win.DOMParser().parseFromString(html, 'text/html');
            return new win.XMLSerializer().serializeToString(parsed);
        } catch (e) {
            console.error('XHTML conversion failed, fallback to original', e);
            return html;
        }
    }

    /** The scale that fits a page of `naturalWidth` into `available` pixels, never above 1. */
    function fitScale(naturalWidth, available) {
        return naturalWidth > 0 && available < naturalWidth ? available / naturalWidth : 1;
    }

    /** A CSS width such as "816px" or "612pt" in pixels, or 0 when it has none. */
    function pageWidthPx(cssWidth) {
        if (!cssWidth) return 0;
        const value = parseFloat(cssWidth);
        if (!(value > 0)) return 0;
        return cssWidth.endsWith('pt') ? value * 1.3333 : value;
    }

    function createDocxView(ctx, win) {
        const { fileData } = ctx;
        const doc = win.document;
        const $ = (id) => doc.getElementById(id);
        const history = TextHistory.createTextHistory();
        let bound = false;
        let scaleTimer = null;

        function pushState() {
            const container = $('docx-container');
            if (container) history.push(container.innerHTML);
        }

        function undo() {
            const html = history.undo();
            if (html !== null) $('docx-container').innerHTML = html;
        }

        function redo() {
            const html = history.redo();
            if (html !== null) $('docx-container').innerHTML = html;
        }

        function exec(command, value) {
            doc.execCommand(command, false, value === undefined ? null : value);
            pushState();
        }

        function adjustScale() {
            const wrapper = $('docx-container-wrapper');
            const container = $('docx-container');
            if (!wrapper || !container) return;
            const available = wrapper.clientWidth - 48; // padding tolerance
            if (available <= 0) return;
            container.querySelectorAll('section').forEach((section) => {
                const natural = pageWidthPx(section.style.width);
                if (natural > 0) section.style.zoom = fitScale(natural, available);
            });
        }

        function bind() {
            if (bound) return;
            bound = true;
            const click = (id, fn) => {
                const el = $('docx-tb-' + id);
                if (el) el.onclick = (e) => { e.preventDefault(); fn(); };
            };
            click('undo', undo);
            click('redo', redo);
            Object.keys(COMMANDS).forEach((id) => click(id, () => exec(COMMANDS[id])));

            const change = (id, command, indicatorId) => {
                const el = $('docx-tb-' + id);
                if (!el) return;
                el.onchange = () => {
                    const indicator = indicatorId && $('docx-tb-' + indicatorId);
                    if (indicator) indicator.style.backgroundColor = el.value;
                    exec(command, el.value);
                };
            };
            change('font-family', 'fontName');
            change('font-size', 'fontSize');
            change('text-color', 'foreColor', 'text-color-indicator');
            change('fill-color', 'hiliteColor', 'fill-color-indicator');
            click('text-color-btn', () => $('docx-tb-text-color').click());
            click('fill-color-btn', () => $('docx-tb-fill-color').click());

            const container = $('docx-container');
            let timer = null;
            container.addEventListener('input', () => {
                ctx.postMessage({ type: 'contentChanged' });
                win.clearTimeout(timer);
                timer = win.setTimeout(pushState, 800);
            });
            doc.addEventListener('keydown', (e) => {
                if ($('docx-viewer').classList.contains('hidden')) return;
                if (container.getAttribute('contenteditable') !== 'true' || !doc.activeElement || !container.contains(doc.activeElement)) return;
                if (!(e.ctrlKey || e.metaKey)) return;
                const key = e.key.toLowerCase();
                if (key === 'z') { e.preventDefault(); undo(); }
                else if (key === 'y') { e.preventDefault(); redo(); }
            });
            win.addEventListener('resize', () => {
                if (!$('docx-viewer').classList.contains('hidden')) adjustScale();
            });
        }

        async function render() {
            bind();
            if (!fileData.bytes) throw new Error('No file content loaded');
            const container = $('docx-container');
            container.innerHTML = '';
            // ignoreLastRenderedPageBreak avoids XML mismatch issues in files that use non-standard page break markers.
            const options = { className: 'docx', inWrapper: false, ignoreWidth: false, ignoreHeight: false, ignoreLastRenderedPageBreak: true, breakPages: false };
            try {
                // docx-preview expects an ArrayBuffer; slice() makes a clean copy that avoids offset views.
                const buffer = fileData.bytes.buffer.slice(fileData.bytes.byteOffset, fileData.bytes.byteOffset + fileData.bytes.byteLength);
                await win.docx.renderAsync(buffer, container, null, options);
                ctx.showPane('docx-viewer');
                win.clearTimeout(scaleTimer);
                scaleTimer = win.setTimeout(adjustScale, 100);
            } catch (docxErr) {
                console.error('[UltimateViewer] docx-preview error:', docxErr);
                // Show the text on its own when the full layout cannot be drawn.
                const paragraphs = await win.UVDocs.docxParagraphs(win.JSZip, fileData.bytes).catch(() => []);
                if (paragraphs.length === 0) throw docxErr;
                win.UVDocs.renderDocument('rtf', { paragraphs }, $('doc-body'), { t: ctx.t, sanitize: (html) => html });
                ctx.showDocumentPane(ctx.t('Showing the text only: the full layout could not be drawn.'));
            }
        }

        function toggleEdit() {
            const btn = $('global-tb-edit');
            const container = $('docx-container');
            const toolbar = $('docx-toolbar');
            if (container.getAttribute('contenteditable') !== 'true') {
                container.setAttribute('contenteditable', 'true');
                container.style.outline = '2px dashed var(--ide-accent)';
                if (toolbar) toolbar.classList.remove('hidden');
                btn.textContent = ctx.t('Preview');
                btn.classList.add('tb-primary');
                btn.setAttribute('aria-pressed', 'true');
                history.seed(container.innerHTML);
                container.focus();
            } else {
                container.setAttribute('contenteditable', 'false');
                container.style.outline = 'none';
                if (toolbar) toolbar.classList.add('hidden');
                btn.textContent = ctx.t('Edit');
                btn.classList.remove('tb-primary');
                btn.setAttribute('aria-pressed', 'false');
            }
        }

        async function save() {
            const xhtml = cleanHtmlToXhtml($('docx-container').innerHTML, win);
            const blob = win.htmlDocx.asBlob(xhtml);
            ctx.postSave(new Uint8Array(await blob.arrayBuffer()));
        }

        return {
            render, save, toggleEdit,
            undoRedo: (kind) => { const btn = $(kind === 'undo' ? 'docx-tb-undo' : 'docx-tb-redo'); if (btn) btn.click(); },
            reset: () => history.reset(),
            destroy() { win.clearTimeout(scaleTimer); },
        };
    }

    /** Registers Word with a registry. `getWin` returns the page's global object, looked up when first needed. */
    function registerWith(registry, getWin) {
        let view = null;
        const get = (ctx) => {
            if (!view) view = createDocxView(ctx, getWin());
            return view;
        };
        return registry.register({
            id: 'docx',
            extensions: ['docx'],
            kinds: ['docx'],
            paneId: 'docx-viewer',
            toolbar: ['edit', 'save'],
            appearance: true,
            render: (ctx) => get(ctx).render(),
            save: (ctx) => get(ctx).save(),
            toggleEdit: (ctx) => get(ctx).toggleEdit(),
            undoRedo: (kind, ctx) => get(ctx).undoRedo(kind),
            reset: () => view && view.reset(),
            destroy: () => view && view.destroy(),
        });
    }

    return { createDocxView, registerWith, cleanHtmlToXhtml, fitScale, pageWidthPx, COMMANDS };
});
