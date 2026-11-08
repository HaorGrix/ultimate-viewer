/* PDF viewer: continuous scrolling, selectable text, search with highlights, thumbnails, zoom.
 * Loaded as a classic script (window.UVPdf). Needs pdf.js 6.x (the module namespace, passed to open). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVPdf = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];
    const MAX_SEARCH_MATCHES = 5000;

    /** Lower-cases one code point at a time, so every character of the result maps back to a character of the input. */
    function foldCase(text) {
        let folded = '';
        const map = [];
        for (let i = 0; i < text.length;) {
            const cp = text.codePointAt(i);
            const size = cp > 0xffff ? 2 : 1;
            const lower = text.slice(i, i + size).toLowerCase();
            folded += lower;
            for (let k = 0; k < lower.length; k++) map.push(i);
            i += size;
        }
        map.push(text.length);
        return { folded, map };
    }

    /**
     * Finds every case-insensitive occurrence of `needle` in `haystack`. Returns [start, end) pairs in the
     * original text, even when lower-casing changes a character's length (for example the dotted capital I).
     */
    function findAll(haystack, needle) {
        const out = [];
        if (!needle) return out;
        const { folded, map } = foldCase(haystack);
        const target = foldCase(needle).folded;
        if (!target) return out;
        let from = 0;
        for (;;) {
            const at = folded.indexOf(target, from);
            if (at === -1 || out.length >= MAX_SEARCH_MATCHES) break;
            const start = map[at];
            const end = map[at + target.length - 1] + (haystack.codePointAt(map[at + target.length - 1]) > 0xffff ? 2 : 1);
            out.push([start, end]);
            from = at + Math.max(target.length, 1);
        }
        return out;
    }

    /** Maps a [start, end) character range of the joined page text to the text items it touches. */
    function itemsForRange(offsets, start, end) {
        const hit = [];
        for (let i = 0; i < offsets.length; i++) {
            const itemStart = offsets[i];
            const itemEnd = i + 1 < offsets.length ? offsets[i + 1] : Infinity;
            if (itemStart < end && itemEnd > start) hit.push(i);
        }
        return hit;
    }

    /** @param source {{ data: Uint8Array } | { url: string }} */
    function open(pdfjsLib, source, deps) {
        const t = deps.t;
        const $ = (id) => document.getElementById(id);
        const pagesEl = $('pdf-pages');
        const thumbsEl = $('pdf-thumbs');
        const pageInput = $('pdf-page-input');
        const pageTotal = $('pdf-page-total');
        const zoomLabel = $('pdf-zoom-level');
        const searchInput = $('pdf-search-input');
        const searchStatus = $('pdf-search-status');

        let pdf = null;
        let annotate = null;
        let scale = 1.25;
        let current = 1;
        const pages = [];
        const textCache = new Map();
        let matches = [];
        let matchIndex = -1;
        let renderObserver = null;
        let thumbObserver = null;
        let rotation = 0;
        const outlineEl = $('pdf-outline');

        function setScale(next) {
            scale = Math.min(4, Math.max(0.25, next));
            if (annotate) annotate.setScale(scale);
            zoomLabel.textContent = Math.round((scale / 1.25) * 100) + '%';
            layout();
        }

        function stepZoom(direction) {
            const base = scale / 1.25;
            const target = direction > 0 ? ZOOM_STEPS.find((s) => s > base + 0.01) : [...ZOOM_STEPS].reverse().find((s) => s < base - 0.01);
            if (target) setScale(target * 1.25);
        }

        async function fitWidth() {
            const first = await pdf.getPage(1);
            const base = first.getViewport({ scale: 1 });
            const unscaled = rotation % 180 === 0 ? base.width : base.height;
            setScale((pagesEl.clientWidth - 48) / unscaled);
        }

        function sizeWrap(entry) {
            const turned = rotation % 180 !== 0;
            const width = (turned ? entry.baseViewport.height : entry.baseViewport.width) * scale;
            const height = (turned ? entry.baseViewport.width : entry.baseViewport.height) * scale;
            entry.wrap.style.width = Math.floor(width) + 'px';
            entry.wrap.style.height = Math.floor(height) + 'px';
        }

        function clearPage(entry) {
            if (entry.task) { try { entry.task.cancel(); } catch { /* already finished */ } }
            entry.task = null;
            entry.rendered = false;
            if (annotate) annotate.detachPage(entry);
            entry.wrap.querySelectorAll('canvas, .textLayer').forEach((n) => n.remove());
        }

        function layout() {
            pages.forEach((entry) => { clearPage(entry); sizeWrap(entry); });
            // Observing again after unobserve makes the observer report every page afresh, so pages redraw even when their size did not change.
            pages.forEach((entry) => { if (renderObserver) { renderObserver.unobserve(entry.wrap); renderObserver.observe(entry.wrap); } });
            goTo(current, false);
        }

        async function renderPage(entry) {
            if (entry.rendered || entry.rendering) return;
            entry.rendering = true;
            try {
                const page = await pdf.getPage(entry.num);
                const viewport = page.getViewport({ scale, rotation: (page.rotate + rotation) % 360 });
                entry.baseViewport = page.getViewport({ scale: 1, rotation: page.rotate });
                entry.wrap.style.width = Math.floor(viewport.width) + 'px';
                entry.wrap.style.height = Math.floor(viewport.height) + 'px';

                const ratio = window.devicePixelRatio || 1;
                const canvas = document.createElement('canvas');
                canvas.width = Math.floor(viewport.width * ratio);
                canvas.height = Math.floor(viewport.height * ratio);
                canvas.style.width = Math.floor(viewport.width) + 'px';
                canvas.style.height = Math.floor(viewport.height) + 'px';
                canvas.setAttribute('aria-hidden', 'true');
                entry.wrap.appendChild(canvas);

                const ctx = canvas.getContext('2d');
                const extra = annotate ? annotate.renderOptions(entry) : {};
                entry.task = page.render({ canvas, canvasContext: ctx, viewport, transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : null, ...extra });
                await entry.task.promise;

                const layer = document.createElement('div');
                layer.className = 'textLayer';
                layer.style.setProperty('--scale-factor', String(viewport.scale));
                entry.wrap.appendChild(layer);
                const textLayer = new pdfjsLib.TextLayer({ textContentSource: page.streamTextContent(), container: layer, viewport });
                await textLayer.render();
                entry.textDivs = textLayer.textDivs;
                if (annotate) {
                    try { await annotate.attachPage(entry, page, viewport, layer); } catch (error) { console.error('[UltimateViewer] PDF annotation layer failed:', error); }
                }
                entry.rendered = true;
                paintHighlights(entry);
            } catch (error) {
                if (!(error && error.name === 'RenderingCancelledException')) console.error('[UltimateViewer] PDF page render failed:', error);
            } finally {
                entry.rendering = false;
            }
        }

        function updateCurrentFromScroll() {
            const top = pagesEl.getBoundingClientRect().top;
            const mid = top + pagesEl.clientHeight / 3;
            let best = current;
            for (const entry of pages) {
                const rect = entry.wrap.getBoundingClientRect();
                if (rect.top <= mid && rect.bottom >= mid) { best = entry.num; break; }
            }
            if (best !== current) setCurrent(best);
        }

        function setCurrent(num) {
            current = num;
            if (annotate) annotate.setPage(num);
            pageInput.value = String(num);
            pagesEl.setAttribute('aria-label', t('Page {n} of {total}', { n: num, total: pdf.numPages }));
            thumbsEl.querySelectorAll('button').forEach((b) => {
                if (Number(b.dataset.page) === num) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
            });
        }

        function goTo(num, smooth) {
            const n = Math.min(pdf.numPages, Math.max(1, Math.floor(num) || 1));
            const entry = pages[n - 1];
            if (!entry) return;
            pagesEl.scrollTo({ top: entry.wrap.offsetTop - pagesEl.offsetTop - 12, behavior: smooth === false ? 'auto' : 'smooth' });
            setCurrent(n);
        }

        // ---- search ------------------------------------------------------

        async function pageText(num) {
            if (textCache.has(num)) return textCache.get(num);
            const page = await pdf.getPage(num);
            const content = await page.getTextContent();
            const offsets = [];
            let joined = '';
            for (const item of content.items) {
                offsets.push(joined.length);
                joined += item.str || '';
            }
            const value = { joined, offsets };
            textCache.set(num, value);
            return value;
        }

        function paintHighlights(entry) {
            if (!entry.textDivs) return;
            entry.textDivs.forEach((div) => div.classList.remove('uv-hit', 'uv-hit-current'));
            matches.forEach((m, index) => {
                if (m.page !== entry.num) return;
                for (const i of m.items) {
                    const div = entry.textDivs[i];
                    if (div) div.classList.add(index === matchIndex ? 'uv-hit-current' : 'uv-hit');
                }
            });
        }

        function paintAll() { pages.forEach(paintHighlights); }

        async function runSearch(query) {
            const term = query.trim();
            matches = [];
            matchIndex = -1;
            if (!term) { searchStatus.textContent = ''; paintAll(); return; }
            for (let n = 1; n <= pdf.numPages && matches.length < MAX_SEARCH_MATCHES; n++) {
                const { joined, offsets } = await pageText(n);
                for (const [start, end] of findAll(joined, term)) {
                    matches.push({ page: n, items: itemsForRange(offsets, start, end) });
                }
            }
            if (matches.length === 0) { searchStatus.textContent = t('No matches'); paintAll(); return; }
            showMatch(0);
        }

        function showMatch(index) {
            if (matches.length === 0) return;
            matchIndex = (index + matches.length) % matches.length;
            const m = matches[matchIndex];
            searchStatus.textContent = t('Match {i} of {n}', { i: matchIndex + 1, n: matches.length });
            goTo(m.page, true);
            renderPage(pages[m.page - 1]).then(() => paintAll());
            paintAll();
        }

        // ---- thumbnails --------------------------------------------------

        function buildThumbs() {
            thumbsEl.textContent = '';
            thumbObserver = new IntersectionObserver((entries) => {
                for (const e of entries) {
                    if (!e.isIntersecting) continue;
                    thumbObserver.unobserve(e.target);
                    drawThumb(e.target);
                }
            }, { root: thumbsEl, rootMargin: '300px' });
            for (let n = 1; n <= pdf.numPages; n++) {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'pdf-thumb';
                button.dataset.page = String(n);
                button.setAttribute('aria-label', t('Page {n}', { n }));
                const label = document.createElement('span');
                label.textContent = String(n);
                button.appendChild(label);
                button.addEventListener('click', () => goTo(n, true));
                thumbsEl.appendChild(button);
                thumbObserver.observe(button);
            }
            setCurrent(current);
        }

        async function drawThumb(button) {
            const num = Number(button.dataset.page);
            const page = await pdf.getPage(num);
            const viewport = page.getViewport({ scale: 0.2, rotation: (page.rotate + rotation) % 360 });
            const canvas = document.createElement('canvas');
            canvas.width = Math.floor(viewport.width);
            canvas.height = Math.floor(viewport.height);
            canvas.setAttribute('aria-hidden', 'true');
            button.insertBefore(canvas, button.firstChild);
            await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
        }

        // ---- outline and rotation ---------------------------------------

        async function goToDestination(dest) {
            try {
                const resolved = typeof dest === 'string' ? await pdf.getDestination(dest) : dest;
                if (!Array.isArray(resolved) || resolved.length === 0) return;
                const target = resolved[0];
                const index = typeof target === 'object' && target !== null ? await pdf.getPageIndex(target) : Number(target);
                goTo(index + 1, true);
            } catch (error) {
                console.warn('Outline entry could not be followed:', error);
            }
        }

        function buildOutlineList(items, level) {
            const list = document.createElement('ul');
            list.setAttribute('role', level === 0 ? 'tree' : 'group');
            if (level === 0) list.setAttribute('aria-label', t('Outline'));
            for (const item of items) {
                const li = document.createElement('li');
                li.setAttribute('role', 'treeitem');
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'pdf-outline-item';
                button.textContent = item.title || t('Untitled');
                if (item.dest) button.addEventListener('click', () => { void goToDestination(item.dest); });
                else button.disabled = true;
                li.appendChild(button);
                if (item.items && item.items.length > 0 && level < 6) li.appendChild(buildOutlineList(item.items, level + 1));
                list.appendChild(li);
            }
            return list;
        }

        async function setupOutline() {
            const toggle = $('pdf-outline-toggle');
            let outline = null;
            try { outline = await pdf.getOutline(); } catch (error) { console.warn('Outline could not be read:', error); }
            if (!outline || outline.length === 0) { toggle.classList.add('hidden'); return; }
            toggle.classList.remove('hidden');
            outlineEl.textContent = '';
            outlineEl.appendChild(buildOutlineList(outline, 0));
            toggle.onclick = () => {
                const show = outlineEl.classList.contains('hidden');
                outlineEl.classList.toggle('hidden', !show);
                toggle.setAttribute('aria-pressed', String(show));
            };
        }

        function rotate() {
            rotation = (rotation + 90) % 360;
            if (annotate) annotate.setRotation(rotation);
            thumbsEl.textContent = '';
            if (!thumbsEl.classList.contains('hidden')) buildThumbs();
            layout();
        }

        function toggleThumbs() {
            const show = thumbsEl.classList.contains('hidden');
            thumbsEl.classList.toggle('hidden', !show);
            const toggle = $('pdf-thumbs-toggle');
            toggle.setAttribute('aria-pressed', String(show));
            const title = t(show ? 'Hide page thumbnails' : 'Show page thumbnails');
            toggle.title = title;
            toggle.setAttribute('aria-label', title);
            if (show && thumbsEl.childElementCount === 0) buildThumbs();
        }

        // ---- wiring ------------------------------------------------------

        function bind() {
            $('pdf-prev').onclick = () => goTo(current - 1, true);
            $('pdf-next').onclick = () => goTo(current + 1, true);
            $('pdf-zoom-in').onclick = () => stepZoom(1);
            $('pdf-zoom-out').onclick = () => stepZoom(-1);
            $('pdf-fit').onclick = () => { fitWidth(); };
            $('pdf-rotate').onclick = rotate;
            $('pdf-thumbs-toggle').onclick = toggleThumbs;
            $('pdf-search-next').onclick = () => showMatch(matchIndex + 1);
            $('pdf-search-prev').onclick = () => showMatch(matchIndex - 1);
            pageInput.onchange = () => goTo(Number(pageInput.value), true);
            pageInput.max = String(pdf.numPages);
            pageTotal.textContent = '/ ' + pdf.numPages;
            searchInput.onkeydown = (e) => {
                if (e.key === 'Enter') { e.preventDefault(); if (matches.length && searchInput.dataset.last === searchInput.value) showMatch(matchIndex + (e.shiftKey ? -1 : 1)); else { searchInput.dataset.last = searchInput.value; runSearch(searchInput.value); } }
                if (e.key === 'Escape') { searchInput.value = ''; runSearch(''); pagesEl.focus(); }
            };
            pagesEl.onscroll = () => updateCurrentFromScroll();
            document.addEventListener('keydown', onKey);
        }

        function onKey(e) {
            if ($('pdf-viewer').classList.contains('hidden')) return;
            const mod = e.ctrlKey || e.metaKey;
            if (mod && e.key.toLowerCase() === 'f') { e.preventDefault(); searchInput.focus(); searchInput.select(); }
            else if (mod && (e.key === '=' || e.key === '+')) { e.preventDefault(); stepZoom(1); }
            else if (mod && e.key === '-') { e.preventDefault(); stepZoom(-1); }
            else if (e.key === 'F3') { e.preventDefault(); showMatch(matchIndex + (e.shiftKey ? -1 : 1)); }
        }

        // Webviews cannot start a worker straight from a vscode-resource URL, so the worker script is
        // fetched and started from a blob URL (allowed by the page's worker-src policy).
        async function prepareWorker() {
            const workerScript = window.__pdfWorkerSrc;
            if (!workerScript || pdfjsLib.GlobalWorkerOptions.workerSrc) return;
            // The worker cannot see the page's built-ins, so the shim for older editors goes in front of it.
            const shim = window.__pdfPolyfillSrc ? await (await fetch(window.__pdfPolyfillSrc)).text() : '';
            const text = shim + '\n' + await (await fetch(workerScript)).text();
            pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([text], { type: 'text/javascript' }));
        }

        // WebAssembly decoders, character maps, standard fonts and colour profiles ship inside the extension.
        function dataUrls() {
            const base = window.__pdfData;
            if (!base) return {};
            return { wasmUrl: base + 'wasm/', cMapUrl: base + 'cmaps/', cMapPacked: true, standardFontDataUrl: base + 'standard_fonts/', iccUrl: base + 'iccs/' };
        }

        const ENGINE_TIMEOUT_MS = 20000;
        let closePrompt = null;

        /**
         * Asks for the password of a protected PDF and resolves with it, or null when the person cancels.
         * The password goes straight to pdf.js. It is never stored or logged, and the field is cleared afterwards.
         */
        function askPassword(incorrect) {
            return new Promise((resolve) => {
                const host = $('pdf-viewer');
                const form = document.createElement('form');
                form.className = 'uv-pdf-password';
                form.setAttribute('role', 'dialog');
                form.setAttribute('aria-modal', 'true');
                form.setAttribute('aria-labelledby', 'uv-pdf-password-title');
                form.setAttribute('aria-describedby', 'uv-pdf-password-help');
                form.noValidate = true;
                const card = document.createElement('div');
                card.className = 'uv-pdf-password-card';
                const title = document.createElement('h2');
                title.id = 'uv-pdf-password-title';
                title.textContent = t('This PDF is password-protected');
                const help = document.createElement('p');
                help.id = 'uv-pdf-password-help';
                help.textContent = t('Enter the password to open it. It is used only to open this file and is never stored.');
                const label = document.createElement('label');
                label.setAttribute('for', 'uv-pdf-password-input');
                label.textContent = t('Password');
                const input = document.createElement('input');
                input.id = 'uv-pdf-password-input';
                input.type = 'password';
                input.autocomplete = 'off';
                input.spellcheck = false;
                input.setAttribute('autocapitalize', 'off');
                const status = document.createElement('p');
                status.className = 'uv-pdf-password-status';
                status.setAttribute('role', 'alert');
                if (incorrect) status.textContent = t('The password is incorrect. Try again.');
                const actions = document.createElement('div');
                actions.className = 'uv-pdf-password-actions';
                const open = document.createElement('button');
                open.type = 'submit';
                open.className = 'tb-btn tb-primary';
                open.textContent = t('Open');
                const cancel = document.createElement('button');
                cancel.type = 'button';
                cancel.className = 'tb-btn';
                cancel.textContent = t('Cancel');
                actions.append(open, cancel);
                card.append(title, help, label, input, status, actions);
                form.append(card);
                host.append(form);

                const finish = (value) => {
                    input.value = '';
                    closePrompt = null;
                    form.remove();
                    resolve(value);
                };
                closePrompt = () => finish(null);
                form.addEventListener('submit', (event) => {
                    event.preventDefault();
                    if (input.value.length === 0) {
                        status.textContent = t('Enter a password.');
                        input.focus();
                        return;
                    }
                    finish(input.value);
                });
                cancel.addEventListener('click', () => finish(null));
                form.addEventListener('keydown', (event) => {
                    if (event.key === 'Escape') {
                        event.preventDefault();
                        finish(null);
                    } else if (event.key === 'Tab') {
                        const order = [input, open, cancel];
                        const at = order.indexOf(document.activeElement);
                        const next = order[(at + (event.shiftKey ? order.length - 1 : 1)) % order.length];
                        event.preventDefault();
                        next.focus();
                    }
                });
                input.focus();
            });
        }

        /** Opens the document. While the person types a password the engine timer is paused. */
        function loadDocument() {
            const task = pdfjsLib.getDocument({ ...source, isEvalSupported: false, enableXfa: false, ...dataUrls() });
            return new Promise((resolve, reject) => {
                let timer = 0;
                const arm = () => {
                    clearTimeout(timer);
                    timer = setTimeout(() => {
                        reject(new Error('The PDF engine did not start. Reopen the file, or check the Ultimate Viewer log.'));
                        task.destroy();
                    }, ENGINE_TIMEOUT_MS);
                };
                arm();
                task.onPassword = (update, reason) => {
                    clearTimeout(timer);
                    askPassword(reason === pdfjsLib.PasswordResponses.INCORRECT_PASSWORD).then((password) => {
                        if (password === null) {
                            task.destroy();
                            reject(Object.assign(new Error('This PDF is password-protected and no password was entered.'), { code: 'password-cancelled' }));
                            return;
                        }
                        arm();
                        update(password);
                    });
                };
                task.promise.then((doc) => { clearTimeout(timer); resolve(doc); }, (error) => { clearTimeout(timer); reject(error); });
            });
        }

        return prepareWorker().then(() => loadDocument()).then(async (doc) => {
            pdf = doc;
            pagesEl.textContent = '';
            thumbsEl.textContent = '';
            const annotateApi = deps.annotate || (typeof window !== 'undefined' ? window.UVPdfAnnotate : null);
            if (annotateApi) {
                annotate = annotateApi.create({
                    pdfjs: pdfjsLib, pdf, host: $('pdf-viewer'), pagesEl, t,
                    requested: Boolean(deps.editing), size: deps.size === undefined ? null : deps.size, editBlocked: deps.editBlocked || null, editLimitMb: deps.editLimitMb || null,
                    post: deps.post || (() => {}), relayout: layout, goToDestination, goToPage: (n) => goTo(n, true),
                });
            }
            const first = await pdf.getPage(1);
            const base = first.getViewport({ scale: 1 });
            renderObserver = new IntersectionObserver((entries) => {
                for (const e of entries) {
                    if (e.isIntersecting) renderPage(pages[Number(e.target.dataset.page) - 1]);
                }
            }, { root: pagesEl, rootMargin: '900px 0px' });
            for (let n = 1; n <= pdf.numPages; n++) {
                const wrap = document.createElement('div');
                wrap.className = 'pdf-page';
                wrap.dataset.page = String(n);
                wrap.setAttribute('role', 'group');
                wrap.setAttribute('aria-label', t('Page {n}', { n }));
                pagesEl.appendChild(wrap);
                const entry = { num: n, wrap, baseViewport: base, viewport: null, rendered: false, rendering: false, task: null, textDivs: null };
                pages.push(entry);
                sizeWrap(entry);
                renderObserver.observe(wrap);
            }
            zoomLabel.textContent = '100%';
            bind();
            await setupOutline();
            setCurrent(1);
            return {
                pageCount: pdf.numPages,
                /** Where the reader is, for remembering across a hidden tab: the current page and the zoom factor. */
                getState: () => ({ page: current, zoom: scale }),
                restoreState(state) {
                    if (state && state.zoom > 0 && state.zoom !== scale) setScale(state.zoom);
                    if (state && state.page >= 1) goTo(state.page, false);
                },
                editable: Boolean(annotate && annotate.editable),
                save: () => annotate.save(),
                undo: () => { if (annotate) annotate.undo(); },
                redo: () => { if (annotate) annotate.redo(); },
                destroy() {
                    if (closePrompt) closePrompt();
                    document.removeEventListener('keydown', onKey);
                    if (renderObserver) renderObserver.disconnect();
                    if (thumbObserver) thumbObserver.disconnect();
                    if (annotate) annotate.destroy();
                    pdf.destroy();
                },
            };
        });
    }

    return { open, findAll, itemsForRange };
});
