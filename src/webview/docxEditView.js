/* Word (.docx) viewer and editor.
 *
 * docx-preview draws the pages. Editing never rebuilds the file from that drawing: the original package stays as
 * it is, word/document.xml is kept as a string with a paragraph model (docxModel.js), and edits made in the page
 * are mapped back to the paragraph they belong to. Saving replaces only word/document.xml inside the original zip
 * (docxZip.js); every other part keeps its exact bytes. A save with no edit writes the original bytes.
 * Fields, tracked changes, comments, footnotes, content controls, equations, text boxes, hyperlinks, headers and
 * footers are shown but cannot be edited. Loaded as a classic script (window.UVDocxView). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('./textHistory.js'), require('./docxModel.js'), require('./docxZip.js'));
    } else {
        root.UVDocxView = factory(root.UVTextHistory, root.UVDocxModel, root.UVDocxZip);
        if (root.UVRegistry) root.UVDocxView.registerWith(root.UVRegistry, () => root);
    }
})(typeof self !== 'undefined' ? self : this, function (TextHistory, Model, Zip) {
    'use strict';

    const PART = 'word/document.xml';

    // Toolbar button id (without the "docx-tb-" prefix) to the run property it switches.
    const FORMATS = { bold: 'b', italic: 'i', underline: 'u', strike: 'strike' };
    const ALIGNS = { 'align-left': 'left', 'align-center': 'center', 'align-right': 'right', 'align-justify': 'justify' };
    // Commands that cannot be written to the file faithfully yet. They are disabled with an explanation.
    const UNSUPPORTED = ['list-bullet', 'list-check', 'fill-color-btn', 'fill-color'];
    // The toolbar's font size values (the old execCommand scale) as half-points.
    const SIZES = { 1: 16, 3: 22, 5: 32, 7: 48 };
    const STRUCTURAL = /^(delete|insertParagraph|insertFromPaste|insertReplacement|insertLineBreak)/;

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
        const encoder = new TextEncoder();
        let bound = false;
        let scaleTimer = null;
        let flushTimer = null;
        let model = null;
        let originalXml = '';
        let original = null;
        let editable = false;
        let reason = '';
        let editing = false;
        let busy = false;
        let composing = false;
        let structural = false;
        let chain = Promise.resolve();
        let cache = { xml: null, bytes: null };
        let tools = null;
        /** The page count saved in the file by the program that wrote it, or 0. */
        let declaredPageCount = 0;
        // Reading switches: draw comments and tracked changes. They are off while editing (see toggleEdit).
        let review = { comments: false, changes: false };

        // ---- messages ------------------------------------------------------

        function notice(text) {
            let el = $('docx-notice');
            if (!el) {
                el = doc.createElement('div');
                el.id = 'docx-notice';
                el.className = 'docx-notice';
                el.setAttribute('role', 'status');
                el.setAttribute('aria-live', 'polite');
                $('docx-viewer').insertBefore(el, $('docx-container-wrapper'));
            }
            el.textContent = text || '';
            el.classList.toggle('hidden', !text);
        }

        const lockedHint = () => ctx.t('Parts with a striped edge are read-only and stay unchanged: fields, tracked changes, comments, footnotes, headers and footers.');

        // ---- text of the drawn page ------------------------------------------

        const isTab = (node) => node.nodeType === 1 && node.hasAttribute('data-uv-tab');

        /** The drawn paragraphs that belong to the body, outermost only, in page order. */
        function paragraphElements() {
            return Array.from($('docx-container').querySelectorAll('section > article p')).filter((p) => !p.parentElement.closest('p'));
        }

        /** Text pieces of a paragraph in the model's terms: text, tabs (marked spans) and line breaks. A last <br> is a placeholder. */
        function pieces(p, boundary) {
            const list = [];
            let cut = null;
            const mark = () => { cut = list.length; };
            (function walk(node) {
                const kids = node.childNodes;
                for (let i = 0; i < kids.length; i++) {
                    if (boundary && node === boundary.node && i === boundary.offset) mark();
                    const child = kids[i];
                    if (child.nodeType === 3) {
                        if (boundary && child === boundary.node) {
                            list.push({ k: 't', text: child.data.slice(0, boundary.offset), node: child });
                            mark();
                            list.push({ k: 't', text: child.data.slice(boundary.offset), node: child });
                        } else {
                            list.push({ k: 't', text: child.data, node: child });
                        }
                    } else if (child.nodeType === 1) {
                        if (isTab(child)) list.push({ k: 'tab', text: '\t', node: child });
                        else if (child.tagName === 'BR') list.push({ k: 'br', text: '\n', node: child });
                        else walk(child);
                    }
                }
                if (boundary && node === boundary.node && kids.length === boundary.offset) mark();
            })(p);
            if (list.length && list[list.length - 1].k === 'br') list.pop();
            if (cut !== null && cut > list.length) cut = list.length;
            return { list, cut };
        }

        const domText = (p) => pieces(p).list.map((x) => x.text).join('');

        function offsetIn(p, node, offset) {
            if (!p.contains(node)) return null;
            const { list, cut } = pieces(p, { node, offset });
            return cut === null ? null : list.slice(0, cut).reduce((n, x) => n + x.text.length, 0);
        }

        function locate(p, offset) {
            let at = 0;
            for (const x of pieces(p).list) {
                if (x.k === 't') {
                    if (offset <= at + x.text.length) return { node: x.node, offset: offset - at };
                    at += x.text.length;
                } else {
                    at += 1;
                    if (offset <= at) return { node: x.node.parentNode, offset: Array.prototype.indexOf.call(x.node.parentNode.childNodes, x.node) + 1 };
                }
            }
            return { node: p, offset: p.childNodes.length };
        }

        // ---- tagging the drawn page ---------------------------------------------

        function lockElement(el, hint) {
            el.setAttribute('contenteditable', 'false');
            el.classList.add('uv-locked');
            el.setAttribute('title', hint || ctx.t('This part is read-only. It is kept unchanged.'));
        }

        /** Matches drawn paragraphs to the model and marks what cannot be edited. */
        function tagPage() {
            const container = $('docx-container');
            Array.from(container.children).forEach((el) => {
                if (el.tagName === 'SECTION') Array.from(el.children).forEach((part) => { if (part.tagName !== 'ARTICLE') lockElement(part); });
                else if (el.tagName !== 'STYLE') lockElement(el);
            });
            if (!model) return;
            const els = paragraphElements();
            const map = Model.alignRendered(model, els.map((p) => domText(p)));
            els.forEach((p, k) => {
                const q = map[k];
                if (q < 0) { p.setAttribute('data-uv-skip', '1'); lockElement(p); return; }
                p.setAttribute('data-uv-p', String(q));
                if (!model.paras[q].locked) {
                    p.querySelectorAll('span').forEach((s) => {
                        if (s.children.length === 0 && s.textContent === ' ') { s.setAttribute('data-uv-tab', '1'); s.setAttribute('contenteditable', 'false'); }
                    });
                    if (domText(p) !== model.paras[q].text) model.paras[q].locked = true;
                }
                if (model.paras[q].locked) { p.setAttribute('data-uv-lock', '1'); lockElement(p); }
            });
        }

        // ---- bringing the page and the model in line ----------------------------------

        const keyOf = (p) => { const v = p.getAttribute('data-uv-p'); return v === null ? null : Number(v); };

        /** Reads the page's paragraphs into the model. Returns 'unchanged', 'changed' or 'error'. */
        function flush() {
            if (!editing || !model || busy || composing) return 'unchanged';
            win.clearTimeout(flushTimer);
            const els = paragraphElements().filter((p) => !p.hasAttribute('data-uv-skip'));
            const items = els.map((p) => ({ key: keyOf(p), text: p.hasAttribute('data-uv-lock') ? '' : domText(p) }));
            const result = Model.applyDomState(model, items);
            if (result.error) return 'error';
            if (!result.changed) return 'unchanged';
            let next;
            try { next = Model.createModel(result.xml); } catch { return 'error'; }
            const shown = [];
            result.rendered.forEach((r, i) => { if (r) shown.push(i); });
            if (next.paras.length !== result.rendered.length || shown.length !== els.length) return 'error';
            next.paras.forEach((p, i) => {
                p.rendered = result.rendered[i];
                if (result.origin[i] >= 0 && model.paras[result.origin[i]].locked) p.locked = true;
            });
            els.forEach((p, k) => p.setAttribute('data-uv-p', String(shown[k])));
            model = next;
            history.push(model.xml);
            return 'changed';
        }

        /** Flushes, and when the page and the model disagree in a way that is unsafe, redraws the page from the model. */
        async function settle() {
            if (flush() === 'error') {
                await draw(await bytesFor(model.xml));
                notice(ctx.t('That part is read-only, so the change was undone.'));
                return false;
            }
            return true;
        }

        /** Runs async work one step at a time, so two edits never redraw the page at once. */
        const queue = (fn) => {
            chain = chain.then(fn).catch((e) => {
                console.error('[UltimateViewer] Word edit failed:', e);
                notice(ctx.t('The change could not be applied: {reason}', { reason: e && e.message ? e.message : String(e) }));
            });
            return chain;
        };

        async function bytesFor(xml) {
            return Zip.replaceEntry(original, PART, encoder.encode(xml), win.JSZip);
        }

        // ---- drawing ------------------------------------------------------------------

        async function draw(bytes) {
            const container = $('docx-container');
            const wrapper = $('docx-container-wrapper');
            const top = wrapper ? wrapper.scrollTop : 0;
            container.querySelectorAll('img[src^="blob:"]').forEach((img) => win.URL.revokeObjectURL(img.src));
            container.innerHTML = '';
            // ignoreLastRenderedPageBreak avoids XML mismatch issues in files that use non-standard page break markers.
            const options = { className: 'docx', inWrapper: false, ignoreWidth: false, ignoreHeight: false, ignoreLastRenderedPageBreak: true, breakPages: false, renderComments: review.comments, renderChanges: review.changes };
            // docx-preview expects an ArrayBuffer; slice() makes a clean copy that avoids offset views.
            const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
            busy = true;
            try {
                await win.docx.renderAsync(buffer, container, null, options);
            } finally {
                busy = false;
            }
            tagPage();
            ctx.showPane('docx-viewer');
            // showPane hides the toolbar; a redraw while editing must bring it back.
            if (editing && $('docx-toolbar')) $('docx-toolbar').classList.remove('hidden');
            if (wrapper) wrapper.scrollTop = top;
            win.clearTimeout(scaleTimer);
            scaleTimer = win.setTimeout(adjustScale, 100);
            if (tools) tools.refresh();
        }

        /** Redraws with comments and/or tracked changes shown or hidden. Ignored while editing. */
        async function setReview(next) {
            if (editing || busy) return;
            review = { comments: Boolean(next.comments), changes: Boolean(next.changes) };
            await draw(fileData.bytes);
        }

        function attachTools() {
            if (tools) return;
            win.UVSkew.need(win, ['UVDocxTools']);
            tools = win.UVDocxTools.attach({
                doc, win, viewer: $('docx-viewer'), wrapper: $('docx-container-wrapper'), container: $('docx-container'), t: ctx.t,
                paragraphs: paragraphElements, setReview, canReview: () => !editing, declaredPages: () => declaredPageCount,
            });
            tools.refresh();
        }

        async function loadModel() {
            model = null;
            editable = false;
            reason = '';
            originalXml = '';
            cache = { xml: null, bytes: null };
            original = fileData.bytes;
            declaredPageCount = 0;
            try {
                const dir = Zip.readDirectory(original);
                const entry = Zip.findEntry(dir, PART);
                if (!entry) throw new Error(ctx.t('The file has no document part.'));
                if (entry.usize > Zip.LIMITS.xmlPart) throw new Error(ctx.t('The document part is too large.'));
                const zip = await win.JSZip.loadAsync(original);
                const appEntry = Zip.findEntry(dir, 'docProps/app.xml');
                if (appEntry && appEntry.usize <= 65536 && zip.file('docProps/app.xml')) declaredPageCount = win.UVDocxTools ? win.UVDocxTools.declaredPages(await zip.file('docProps/app.xml').async('string')) : 0;
                const xml = await zip.file(PART).async('string');
                const declared = /^\s*<\?xml[^>]*\sencoding\s*=\s*["']([^"']+)["']/.exec(xml);
                if (declared && !/^utf-?8$/i.test(declared[1])) throw new Error(ctx.t('The document is not UTF-8 text.'));
                model = Model.createModel(xml);
                originalXml = xml;
                editable = true;
            } catch (e) {
                reason = e && e.message ? e.message : String(e);
                model = null;
            }
        }

        async function render() {
            bind();
            if (!fileData.bytes) throw new Error('No file content loaded');
            editing = false;
            notice('');
            await loadModel();
            try {
                await draw(fileData.bytes);
                attachTools();
            } catch (docxErr) {
                console.error('[UltimateViewer] docx-preview error:', docxErr);
                editable = false;
                // Show the text on its own when the full layout cannot be drawn.
                const paragraphs = await win.UVDocs.docxParagraphs(win.JSZip, fileData.bytes).catch(() => []);
                if (paragraphs.length === 0) throw docxErr;
                win.UVDocs.renderDocument('rtf', { paragraphs }, $('doc-body'), { t: ctx.t, sanitize: (html) => html });
                ctx.showDocumentPane(ctx.t('Showing the text only: the full layout could not be drawn.'));
            }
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

        // ---- selection ------------------------------------------------------------------

        function selectionRanges() {
            const sel = win.getSelection();
            const container = $('docx-container');
            if (!sel || sel.rangeCount === 0 || !container.contains(sel.anchorNode)) return { ranges: [], collapsed: true };
            const range = sel.getRangeAt(0);
            const ranges = [];
            paragraphElements().forEach((p) => {
                if (p.hasAttribute('data-uv-skip') || !range.intersectsNode(p)) return;
                const q = keyOf(p);
                const full = domText(p).length;
                const start = p.contains(range.startContainer) ? offsetIn(p, range.startContainer, range.startOffset) : 0;
                const end = p.contains(range.endContainer) ? offsetIn(p, range.endContainer, range.endOffset) : full;
                if (start === null || end === null) return;
                ranges.push({ para: q, start, end });
            });
            return { ranges, collapsed: range.collapsed };
        }

        function restoreSelection(saved) {
            if (!saved || saved.length === 0) return;
            const sel = win.getSelection();
            const els = paragraphElements();
            const find = (q) => els.find((p) => keyOf(p) === q);
            const first = saved[0];
            const last = saved[saved.length - 1];
            const a = find(first.para);
            const b = find(last.para);
            if (!a || !b) return;
            const from = locate(a, first.start);
            const to = locate(b, last.end);
            const range = doc.createRange();
            range.setStart(from.node, from.offset);
            range.setEnd(to.node, to.offset);
            sel.removeAllRanges();
            sel.addRange(range);
        }

        // ---- commands ---------------------------------------------------------------------

        /** Replaces the document text with `xml` and draws it. `record` adds it to the undo history. */
        async function setXml(xml, record, selection) {
            model = Model.createModel(xml);
            if (record) history.push(xml);
            await draw(await bytesFor(xml));
            restoreSelection(selection);
            ctx.postMessage({ type: 'contentChanged' });
        }

        async function format(spec, toggleProp) {
            if (!(await settle())) return;
            const { ranges, collapsed } = selectionRanges();
            if (ranges.length === 0 || collapsed) { notice(ctx.t('Select some text first.')); return; }
            const usable = ranges.filter((r) => !model.paras[r.para].locked);
            if (usable.length === 0) { notice(lockedHint()); return; }
            const full = Object.assign({}, spec);
            if (toggleProp) full.on = !Model.rangesHaveFlag(model, usable, toggleProp);
            const result = Model.formatRanges(model, usable, full);
            if (result.changed) await setXml(result.xml, true, usable);
        }

        async function align(value) {
            if (!(await settle())) return;
            const { ranges } = selectionRanges();
            const indexes = Array.from(new Set(ranges.map((r) => r.para)));
            if (indexes.length === 0) { notice(ctx.t('Select some text first.')); return; }
            const result = Model.alignParagraphs(model, indexes, value);
            if (result.changed) await setXml(result.xml, true, ranges);
        }

        async function step(kind) {
            if (!editing || !model) return;
            if (!(await settle())) return;
            const xml = kind === 'undo' ? history.undo() : history.redo();
            if (xml !== null) await setXml(xml, false, null);
        }

        // ---- events --------------------------------------------------------------------------

        function onBeforeInput(e) {
            const container = $('docx-container');
            if (container.getAttribute('contenteditable') !== 'true' || !editing) return;
            const type = e.inputType || '';
            if (type === 'historyUndo' || type === 'historyRedo') { e.preventDefault(); queue(() => step(type === 'historyUndo' ? 'undo' : 'redo')); return; }
            if (type.startsWith('format')) {
                e.preventDefault();
                const id = { formatBold: 'bold', formatItalic: 'italic', formatUnderline: 'underline', formatStrikeThrough: 'strike' }[type];
                if (id) queue(() => format({ prop: FORMATS[id] }, FORMATS[id]));
                return;
            }
            if (type === 'insertFromDrop' || type === 'deleteByDrag') { e.preventDefault(); return; }
            if (type === 'insertFromPaste') {
                e.preventDefault();
                const text = e.dataTransfer ? e.dataTransfer.getData('text/plain') : '';
                flush();
                String(text).replace(/\r\n?/g, '\n').split('\n').forEach((line, i) => {
                    if (i > 0) doc.execCommand('insertParagraph');
                    if (line) doc.execCommand('insertText', false, line);
                });
                return;
            }
            const sel = win.getSelection();
            structural = STRUCTURAL.test(type) || Boolean(sel && !sel.isCollapsed);
            if (structural) flush();
        }

        function onInput() {
            if (!editing) return;
            ctx.postMessage({ type: 'contentChanged' });
            win.clearTimeout(flushTimer);
            if (structural) { structural = false; queue(settle); }
            else flushTimer = win.setTimeout(() => { if (flush() === 'error') queue(settle); }, 800);
        }

        function bind() {
            if (bound) return;
            bound = true;
            const click = (id, fn) => {
                const el = $('docx-tb-' + id);
                if (el) el.onclick = (e) => { e.preventDefault(); queue(fn); };
            };
            click('undo', () => step('undo'));
            click('redo', () => step('redo'));
            Object.keys(FORMATS).forEach((id) => click(id, () => format({ prop: FORMATS[id] }, FORMATS[id])));
            Object.keys(ALIGNS).forEach((id) => click(id, () => align(ALIGNS[id])));
            UNSUPPORTED.forEach((id) => {
                const el = $('docx-tb-' + id);
                if (!el) return;
                el.disabled = true;
                el.setAttribute('aria-disabled', 'true');
                el.setAttribute('title', ctx.t('Not available for Word files yet: it could not be saved without changing the document.'));
            });

            const change = (id, read) => {
                const el = $('docx-tb-' + id);
                if (el) el.onchange = () => { const spec = read(el.value); if (spec) queue(() => format(spec, null)); };
            };
            change('font-family', (v) => ({ prop: 'font', value: v }));
            change('font-size', (v) => (SIZES[v] ? { prop: 'sz', value: SIZES[v] } : null));
            change('text-color', (v) => {
                const ind = $('docx-tb-text-color-indicator');
                if (ind) ind.style.backgroundColor = v;
                return { prop: 'color', value: v.replace('#', '') };
            });
            click('text-color-btn', async () => $('docx-tb-text-color').click());

            const container = $('docx-container');
            container.addEventListener('beforeinput', onBeforeInput);
            container.addEventListener('input', onInput);
            container.addEventListener('compositionstart', () => { composing = true; });
            container.addEventListener('compositionend', () => { composing = false; win.clearTimeout(flushTimer); flushTimer = win.setTimeout(() => { if (flush() === 'error') queue(settle); }, 300); });
            ['dragstart', 'drop'].forEach((name) => container.addEventListener(name, (e) => { if (editing) e.preventDefault(); }));
            doc.addEventListener('keydown', (e) => {
                if ($('docx-viewer').classList.contains('hidden') || !editing) return;
                if (!doc.activeElement || !container.contains(doc.activeElement) || !(e.ctrlKey || e.metaKey)) return;
                const key = e.key.toLowerCase();
                if (key === 'z') { e.preventDefault(); queue(() => step(e.shiftKey ? 'redo' : 'undo')); }
                else if (key === 'y') { e.preventDefault(); queue(() => step('redo')); }
            });
            win.addEventListener('resize', () => {
                if (!$('docx-viewer').classList.contains('hidden')) adjustScale();
            });
        }

        // ---- edit mode and saving -----------------------------------------------------------------

        function toggleEdit() {
            const btn = $('global-tb-edit');
            const container = $('docx-container');
            const toolbar = $('docx-toolbar');
            if (!editing) {
                if (ctx.readOnly) return;
                if (!editable) {
                    notice(ctx.t('This document cannot be edited here: {reason}', { reason }));
                    return;
                }
                if (review.comments || review.changes) {
                    notice(ctx.t('Turn off Show comments and Show tracked changes to edit.'));
                    return;
                }
                editing = true;
                if (tools) tools.refresh();
                container.setAttribute('contenteditable', 'true');
                container.classList.add('uv-editing');
                container.style.outline = '2px dashed var(--ide-accent)';
                if (toolbar) toolbar.classList.remove('hidden');
                btn.textContent = ctx.t('Preview');
                btn.classList.add('tb-primary');
                btn.setAttribute('aria-pressed', 'true');
                history.seed(model.xml);
                notice(lockedHint());
                container.focus();
            } else {
                if (flush() === 'error') queue(settle);
                editing = false;
                if (tools) tools.refresh();
                container.setAttribute('contenteditable', 'false');
                container.classList.remove('uv-editing');
                container.style.outline = 'none';
                if (toolbar) toolbar.classList.add('hidden');
                btn.textContent = ctx.t('Edit');
                btn.classList.remove('tb-primary');
                btn.setAttribute('aria-pressed', 'false');
                notice('');
            }
        }

        /** The package to write: the original bytes when nothing changed, otherwise the original with word/document.xml replaced. */
        async function save() {
            await chain;
            if (!(await settle())) throw new Error(ctx.t('That part is read-only, so the change was undone.'));
            if (!model || model.xml === originalXml) {
                ctx.postSave(new Uint8Array(original));
                return;
            }
            if (cache.xml !== model.xml) {
                const parsed = new win.DOMParser().parseFromString(model.xml, 'application/xml');
                if (parsed.getElementsByTagName('parsererror').length) throw new Error(ctx.t('The edited document is not valid, so nothing was written.'));
                cache = { xml: model.xml, bytes: await bytesFor(model.xml) };
            }
            ctx.postSave(new Uint8Array(cache.bytes));
        }

        /** Brings a drawn paragraph to the top and marks it for a moment. */
        function reveal(element) {
            element.scrollIntoView({ block: 'start' });
            element.classList.add('uv-cite-flash');
            win.setTimeout(() => element.classList.remove('uv-cite-flash'), 2200);
        }

        /** Goes to a paragraph by its position in the body ({ paragraph }) or by the text of a heading ({ heading }). */
        function goTo(location) {
            win.UVSkew.need(win, ['UVMdLocate']);
            const list = paragraphElements();
            if (location.paragraph !== undefined) {
                const target = list[location.paragraph - 1];
                if (!target) {
                    ctx.say(ctx.t('Could not find paragraph {n}. The document has {total} paragraphs.', { n: location.paragraph, total: list.length }));
                    return false;
                }
                reveal(target);
                return true;
            }
            const wanted = win.UVMdLocate.normaliseHeading(location.heading);
            const same = (p) => win.UVMdLocate.normaliseHeading(p.textContent) === wanted;
            const target = list.find((p) => /heading|title/i.test(p.className) && same(p)) || list.find(same);
            if (!target) {
                ctx.say(ctx.t('Could not find the heading {name}.', { name: location.heading }));
                return false;
            }
            reveal(target);
            return true;
        }

        /** The one based number of the first paragraph that is at least partly on screen. */
        function currentLocation() {
            const top = $('docx-container-wrapper').getBoundingClientRect().top;
            const index = paragraphElements().findIndex((p) => p.getBoundingClientRect().bottom > top + 1);
            return index < 0 ? null : { paragraph: index + 1 };
        }

        return {
            render, save, toggleEdit, goTo, currentLocation,
            undoRedo: (kind) => { const btn = $(kind === 'undo' ? 'docx-tb-undo' : 'docx-tb-redo'); if (btn) btn.click(); },
            reset: () => history.reset(),
            destroy() {
                win.clearTimeout(scaleTimer);
                win.clearTimeout(flushTimer);
                if (tools) tools.destroy();
                tools = null;
            },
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
            extensions: ['docx', 'dotx', 'dotm', 'docm'],
            kinds: ['docx'],
            paneId: 'docx-viewer',
            toolbar: ['edit', 'save'],
            appearance: true,
            render: (ctx) => get(ctx).render(),
            save: (ctx) => get(ctx).save(),
            toggleEdit: (ctx) => get(ctx).toggleEdit(),
            locations: ['paragraph', 'heading'],
            goTo: (ctx, location) => get(ctx).goTo(location),
            currentLocation: () => (view ? view.currentLocation() : null),
            undoRedo: (kind, ctx) => get(ctx).undoRedo(kind),
            reset: () => view && view.reset(),
            destroy: () => view && view.destroy(),
        });
    }

    return { createDocxView, registerWith, fitScale, pageWidthPx, FORMATS, ALIGNS, UNSUPPORTED, SIZES };
});
