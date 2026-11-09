/* The page tools dialog of the PDF viewer: delete, rotate, extract, merge and reorder pages.
 * The result is a new PDF handed to the host's export dialog (which asks where to save and before replacing), so the
 * open file is never changed. Needs UVPdfPagesCore, UVPdfDialog and pdf-lib. Classic script (window.UVPdfPagesUi). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(root);
    else root.UVPdfPagesUi = factory(root);
})(typeof self !== 'undefined' ? self : this, function (scope) {
    'use strict';

    const ACTIONS = ['delete', 'rotate', 'extract', 'merge', 'reorder'];
    const ACTION_LABELS = { delete: 'Delete pages', rotate: 'Rotate pages', extract: 'Extract pages', merge: 'Merge with other PDFs', reorder: 'Reorder pages' };
    const ROTATION_LABELS = { 90: 'Clockwise 90 degrees', 180: '180 degrees', 270: 'Counterclockwise 90 degrees' };
    const MAX_REORDER_PAGES = 300;
    const THUMB_SCALE = 0.18;

    /** Plain-language text for a failure of a page tool. */
    function failureText(error, t) {
        const core = scope.UVPdfPagesCore;
        const name = error && error.detail && error.detail !== 'document' ? error.detail : '';
        switch (error && error.code) {
            case 'too-large': return t('That is too large for the page tools (limit {mb} MB for one PDF).', { mb: core.MAX_SOURCE_BYTES / 1048576 });
            case 'too-many-pages': return t('That has too many pages for the page tools (limit {n}).', { n: core.MAX_PAGES });
            case 'too-many-files': return t('A merge takes at most {n} documents.', { n: core.MAX_MERGE_DOCUMENTS });
            case 'encrypted': return t('{name} is password-protected. A copy would lose the protection, so nothing was written.', { name: name || t('This PDF') });
            case 'invalid': return name ? t('{name} is not a readable PDF.', { name }) : t('This PDF could not be read, so nothing was written.');
            case 'empty-selection': return t('Choose at least one page.');
            case 'all-pages': return t('A PDF needs at least one page. Leave at least one page.');
            case 'bad-order': return t('The page order is not valid.');
            default: return t('The new PDF could not be built, so nothing was written.');
        }
    }

    /**
     * @param {object} o
     * @param {Document} o.doc
     * @param {HTMLElement} o.host the PDF pane
     * @param {Function} o.t translator
     * @param {Function} o.say announces a message
     * @param {object} o.pdf the pdf.js document (for thumbnails)
     * @param {string} o.fileName
     * @param {boolean} o.available false when the file is streamed or too large to hold in memory
     * @param {() => Promise<Uint8Array>} o.getBytes the document as it is now
     * @param {() => number} o.current the page shown
     * @param {Function} o.post sends a message to the host
     */
    function create(o) {
        const { doc, t } = o;
        const button = doc.createElement('button');
        button.type = 'button';
        button.className = 'tb-btn';
        button.id = 'pdf-page-tools';
        const label = t('Page tools');
        button.title = label;
        button.setAttribute('aria-label', label);
        // The icon markup is constant, never file content.
        button.innerHTML = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="10" height="14" rx="1"/><path d="M10 21h8a2 2 0 0 0 2-2V8M8 7h2M8 11h2"/></svg>';
        button.addEventListener('click', open);

        function open() {
            if (!o.available) { o.say(t('Page tools need the whole file in memory, so they are off for very large PDFs.')); return; }
            if (!scope.PDFLib || !scope.UVPdfPagesCore || !scope.UVPdfDialog) { o.say(t('Ultimate Viewer was updated and this window still has the old version. Reload the window and try again.')); return; }
            const core = scope.UVPdfPagesCore;
            const total = o.pdf.numPages;
            const dialog = scope.UVPdfDialog.open({ doc, host: o.host, t, title: 'Page tools', idPrefix: 'uv-pt', wide: true, onClose: () => doc.defaultView.removeEventListener('message', onHost) });
            const el = (tag, props) => Object.assign(doc.createElement(tag), props);
            let action = 'delete';
            let awaiting = false;
            let order = Array.from({ length: total }, (_, i) => i + 1);
            const mergeItems = [{ self: true, name: o.fileName || t('This document'), size: null, file: null }];

            const fieldset = el('fieldset', { className: 'uv-pt-actions' });
            fieldset.append(el('legend', { textContent: t('What to do') }));
            const panel = el('div', { className: 'uv-pt-panel' });
            const note = el('p', { className: 'uv-pt-note', textContent: t('The result is saved as a new PDF. This file is not changed. Bookmarks, page labels, form fields and links to other pages are not carried into a copy made by Delete, Extract or Merge.') });
            const status = el('p', { className: 'uv-pt-status' });
            status.setAttribute('role', 'status');
            status.setAttribute('aria-live', 'polite');
            const apply = el('button', { type: 'button', className: 'tb-btn tb-primary', textContent: t('Save as new PDF...') });
            for (const id of ACTIONS) {
                const row = el('label', { className: 'uv-pt-radio' });
                const input = el('input', { type: 'radio', name: 'uv-pt-action', value: id, checked: id === action });
                input.addEventListener('change', () => { action = id; status.textContent = ''; renderPanel(); });
                row.append(input, doc.createTextNode(' ' + t(ACTION_LABELS[id])));
                fieldset.append(row);
            }
            dialog.body.append(fieldset, panel, note, status, apply);

            let pagesInput = null;
            let rotationSelect = null;

            function renderPanel() {
                panel.textContent = '';
                pagesInput = null;
                rotationSelect = null;
                if (action === 'delete' || action === 'rotate' || action === 'extract') {
                    const label2 = el('label', { textContent: t('Pages (for example 1-3, 5, 8-)') });
                    pagesInput = el('input', { type: 'text', id: 'uv-pt-pages', className: 'tb-input', value: String(o.current()), autocomplete: 'off', spellcheck: false });
                    label2.setAttribute('for', 'uv-pt-pages');
                    const hint = el('p', { id: 'uv-pt-pages-hint', className: 'uv-pt-hint', textContent: t('The document has {total} pages.', { total }) });
                    pagesInput.setAttribute('aria-describedby', 'uv-pt-pages-hint');
                    panel.append(label2, pagesInput, hint);
                    if (action === 'rotate') {
                        const turn = el('label', { textContent: t('Turn') });
                        rotationSelect = el('select', { id: 'uv-pt-rotation', className: 'tb-input' });
                        turn.setAttribute('for', 'uv-pt-rotation');
                        for (const degrees of core.ROTATIONS) rotationSelect.append(el('option', { value: String(degrees), textContent: t(ROTATION_LABELS[degrees]) }));
                        panel.append(turn, rotationSelect);
                    }
                } else if (action === 'merge') renderMerge();
                else renderReorder();
            }

            // ---- merge --------------------------------------------------
            function renderMerge() {
                panel.textContent = '';
                panel.append(el('p', { textContent: t('Documents are joined in this order. Add other PDF files, then move them into place.') }));
                const list = el('ol', { className: 'uv-pt-merge', id: 'uv-pt-merge' });
                mergeItems.forEach((item, index) => {
                    const li = el('li');
                    li.append(el('span', { textContent: item.name + (item.self ? ' ' + t('(this document)') : '') }));
                    const small = (text, disabled, run) => {
                        const b = el('button', { type: 'button', className: 'tb-btn', textContent: t(text), disabled });
                        b.setAttribute('aria-label', t(text) + ': ' + item.name);
                        b.addEventListener('click', run);
                        return b;
                    };
                    li.append(
                        small('Move up', index === 0, () => { mergeItems.splice(index - 1, 0, mergeItems.splice(index, 1)[0]); renderMerge(); status.textContent = t('Moved up.'); }),
                        small('Move down', index === mergeItems.length - 1, () => { mergeItems.splice(index + 1, 0, mergeItems.splice(index, 1)[0]); renderMerge(); status.textContent = t('Moved down.'); }),
                    );
                    if (!item.self) li.append(small('Remove', false, () => { mergeItems.splice(index, 1); renderMerge(); status.textContent = t('Removed.'); }));
                    list.append(li);
                });
                const picker = el('input', { type: 'file', accept: '.pdf,application/pdf', multiple: true, id: 'uv-pt-files' });
                const pickerLabel = el('label', { textContent: t('Add PDF files') });
                pickerLabel.setAttribute('for', 'uv-pt-files');
                picker.addEventListener('change', () => {
                    for (const file of picker.files) {
                        if (mergeItems.length >= core.MAX_MERGE_DOCUMENTS) { status.textContent = failureText(new core.PagesError('too-many-files'), t); break; }
                        if (file.size > core.MAX_SOURCE_BYTES) { status.textContent = failureText(new core.PagesError('too-large', file.name), t); continue; }
                        mergeItems.push({ self: false, name: file.name, size: file.size, file });
                    }
                    renderMerge();
                });
                panel.append(list, pickerLabel, picker);
            }

            // ---- reorder ------------------------------------------------
            function renderReorder() {
                panel.textContent = '';
                if (total > MAX_REORDER_PAGES) { panel.append(el('p', { textContent: t('Reordering is limited to {n} pages. Use Extract for larger files.', { n: MAX_REORDER_PAGES }) })); return; }
                panel.append(el('p', { id: 'uv-pt-reorder-hint', className: 'uv-pt-hint', textContent: t('Arrow keys move between pages. Alt plus an arrow key moves the focused page.') }));
                const list = el('ol', { className: 'uv-pt-reorder', id: 'uv-pt-reorder' });
                const observer = new IntersectionObserver((entries) => {
                    for (const entry of entries) {
                        if (!entry.isIntersecting) continue;
                        observer.unobserve(entry.target);
                        void drawThumb(entry.target);
                    }
                }, { root: dialog.card });
                async function drawThumb(li) {
                    try {
                        const page = await o.pdf.getPage(Number(li.dataset.page));
                        const viewport = page.getViewport({ scale: THUMB_SCALE });
                        const canvas = el('canvas', { width: Math.floor(viewport.width), height: Math.floor(viewport.height) });
                        canvas.setAttribute('aria-hidden', 'true');
                        li.querySelector('.uv-pt-item').prepend(canvas);
                        await page.render({ canvasContext: canvas.getContext('2d'), canvas, viewport }).promise;
                    } catch (error) {
                        console.warn('[UltimateViewer] Page thumbnail failed:', error);
                    }
                }
                const items = new Map();
                for (const n of order) {
                    const li = el('li', { className: 'uv-pt-cell' });
                    li.dataset.page = String(n);
                    const item = el('button', { type: 'button', className: 'uv-pt-item' });
                    item.setAttribute('aria-describedby', 'uv-pt-reorder-hint');
                    item.append(el('span', { className: 'uv-pt-num' }));
                    li.append(item);
                    for (const [dir, text] of [[-1, 'Move earlier'], [1, 'Move later']]) {
                        const b = el('button', { type: 'button', className: 'tb-btn uv-pt-move', textContent: dir < 0 ? '<' : '>', tabIndex: -1 });
                        b.dataset.dir = String(dir);
                        b.dataset.text = text;
                        b.addEventListener('click', () => move(n, dir));
                        li.append(b);
                    }
                    item.addEventListener('keydown', (event) => onItemKey(event, n));
                    items.set(n, li);
                    observer.observe(li);
                }
                function labels() {
                    order.forEach((n, position) => {
                        const li = items.get(n);
                        li.querySelector('.uv-pt-num').textContent = String(n);
                        li.querySelector('.uv-pt-item').setAttribute('aria-label', t('Page {n}, position {p} of {total}', { n, p: position + 1, total }));
                        li.querySelectorAll('.uv-pt-move').forEach((b) => {
                            const dir = Number(b.dataset.dir);
                            b.setAttribute('aria-label', t(b.dataset.text) + ': ' + t('Page {n}', { n }));
                            b.disabled = (dir < 0 && position === 0) || (dir > 0 && position === total - 1);
                        });
                    });
                }
                function paintOrder() { for (const n of order) list.append(items.get(n)); labels(); }
                function move(n, dir) {
                    const at = order.indexOf(n);
                    const to = at + dir;
                    if (to < 0 || to >= total) return;
                    order.splice(at, 1);
                    order.splice(to, 0, n);
                    paintOrder();
                    items.get(n).querySelector('.uv-pt-item').focus();
                    status.textContent = t('Page {n} is now in position {p} of {total}.', { n, p: to + 1, total });
                }
                function onItemKey(event, n) {
                    const at = order.indexOf(n);
                    const back = event.key === 'ArrowLeft' || event.key === 'ArrowUp';
                    const forward = event.key === 'ArrowRight' || event.key === 'ArrowDown';
                    if (event.altKey && (back || forward)) { event.preventDefault(); move(n, back ? -1 : 1); return; }
                    let target = null;
                    if (back) target = order[at - 1]; else if (forward) target = order[at + 1];
                    else if (event.key === 'Home') target = order[0]; else if (event.key === 'End') target = order[total - 1];
                    if (target !== null && target !== undefined) { event.preventDefault(); items.get(target).querySelector('.uv-pt-item').focus(); }
                }
                paintOrder();
                panel.append(list);
            }

            // ---- apply --------------------------------------------------
            async function build() {
                const lib = scope.PDFLib;
                if (action === 'merge') {
                    if (mergeItems.length < 2) throw new core.PagesError('invalid', 'merge needs two documents');
                    const documents = [];
                    for (const item of mergeItems) {
                        const bytes = item.self ? await o.getBytes() : new Uint8Array(await item.file.arrayBuffer());
                        documents.push({ name: item.name, bytes });
                    }
                    return { result: await core.mergeDocuments(lib, documents), name: core.suggestName(o.fileName, 'merged') };
                }
                const bytes = await o.getBytes();
                if (action === 'reorder') return { result: await core.reorderPages(lib, bytes, order), name: core.suggestName(o.fileName, 'reordered') };
                const parsed = core.parsePageList(pagesInput.value, total);
                if (!parsed.ok) throw Object.assign(new Error(parsed.error), { text: t(parsed.error === 'empty' ? 'Enter the pages to use.' : parsed.error === 'range' ? 'Those pages are outside the document, which has {total} pages.' : 'The page list is not valid. Use numbers and ranges such as 1-3, 5.', { total }) });
                const list = core.describePages(parsed.pages).replace(/[ ,]+/g, '_').slice(0, 40);
                if (action === 'delete') return { result: await core.deletePages(lib, bytes, parsed.pages), name: core.suggestName(o.fileName, 'without-pages-' + list) };
                if (action === 'rotate') return { result: await core.rotatePages(lib, bytes, parsed.pages, Number(rotationSelect.value)), name: core.suggestName(o.fileName, 'rotated') };
                return { result: await core.extractPages(lib, bytes, parsed.pages), name: core.suggestName(o.fileName, 'pages-' + list) };
            }

            apply.addEventListener('click', async () => {
                apply.disabled = true;
                status.textContent = t('Building the new PDF...');
                try {
                    const { result, name } = await build();
                    const copy = result.bytes.buffer.slice(result.bytes.byteOffset, result.bytes.byteOffset + result.bytes.byteLength);
                    awaiting = true;
                    o.post({ type: 'exportFile', name, format: 'pdf', data: copy }, [copy]);
                    const dropped = result.dropped;
                    const extra = dropped.fields || dropped.links ? ' ' + t('Left out: {fields} form fields and {links} links or actions.', dropped) : '';
                    status.textContent = t('Choose where to save the new PDF ({pages} pages).', { pages: result.pageCount }) + extra;
                } catch (error) {
                    if (error && error.text) status.textContent = error.text;
                    else { console.error('[UltimateViewer] Page tool failed:', error); status.textContent = failureText(error, t); }
                    status.setAttribute('role', 'alert');
                } finally {
                    apply.disabled = false;
                }
            });

            function onHost(event) {
                const message = event.data;
                if (!awaiting || !message || typeof message !== 'object') return;
                if (message.type === 'exportSaved') { awaiting = false; o.say(t('Saved {name}', { name: String(message.name || '') })); dialog.close(); }
                else if (message.type === 'exportCancelled') { awaiting = false; status.textContent = t('Save cancelled. Nothing was written.'); }
            }
            doc.defaultView.addEventListener('message', onHost);
            renderPanel();
            dialog.focusFirst();
        }

        return { button, open };
    }

    return { create, failureText, ACTIONS };
});
