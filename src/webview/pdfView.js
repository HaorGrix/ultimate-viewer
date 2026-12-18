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

        const host = $('pdf-viewer');
        // A page needs one level-one heading; this one is hidden so the layout does not change.
        let heading = host.querySelector('.pdf-title');
        if (!heading) {
            heading = document.createElement('h1');
            heading.className = 'pdf-title uv-visually-hidden';
            host.insertBefore(heading, host.firstChild);
        }
        heading.textContent = deps.fileName || t('Document');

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
        let modes = null;
        let present = null;
        let viewBar = null;
        const say = (message) => { const el = $('pdf-search-status'); if (el) el.textContent = message; };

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
            const columns = modes ? modes.columns() : 1;
            setScale((pagesEl.clientWidth - 48 - (columns - 1) * 14) / (unscaled * columns));
        }

        async function fitPage() {
            const first = await pdf.getPage(1);
            const base = first.getViewport({ scale: 1 });
            const turned = rotation % 180 !== 0;
            const columns = modes ? modes.columns() : 1;
            const w = (turned ? base.height : base.width) * columns;
            const h = turned ? base.width : base.height;
            setScale(Math.min((pagesEl.clientWidth - 48 - (columns - 1) * 14) / w, (pagesEl.clientHeight - 36) / h));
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
            // A render that is still running for this page sees the new generation and stops without touching the page.
            entry.generation += 1;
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
            if (entry.rendered) return;
            // Asked again while a render runs (the page was cleared and came back into view): run once more when it ends.
            if (entry.rendering) { entry.renderAgain = true; return; }
            entry.rendering = true;
            const generation = entry.generation;
            const stale = () => entry.generation !== generation;
            try {
                const page = await pdf.getPage(entry.num);
                if (stale()) return;
                const viewport = page.getViewport({ scale, rotation: (page.rotate + rotation) % 360 });
                entry.baseViewport = page.getViewport({ scale: 1, rotation: page.rotate });
                entry.viewport = viewport;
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
                if (stale()) return;

                const layer = document.createElement('div');
                layer.className = 'textLayer';
                layer.style.setProperty('--scale-factor', String(viewport.scale));
                layer.style.setProperty('--total-scale-factor', String(viewport.scale));
                entry.wrap.appendChild(layer);
                const textLayer = new pdfjsLib.TextLayer({ textContentSource: page.streamTextContent(), container: layer, viewport });
                await textLayer.render();
                if (stale()) { layer.remove(); return; }
                entry.textDivs = textLayer.textDivs;
                const guard = document.createElement('div');
                guard.className = 'endOfContent';
                layer.appendChild(guard);
                layer.addEventListener('mousedown', () => {
                    layer.classList.add('selecting');
                    const done = () => { layer.classList.remove('selecting'); window.removeEventListener('mouseup', done, true); window.removeEventListener('blur', done); };
                    window.addEventListener('mouseup', done, true);
                    window.addEventListener('blur', done);
                });
                // The page may have been cleared and redrawn (presentation mode, zoom) while its text was being laid out.
                if (annotate && layer.parentNode === entry.wrap) {
                    try { await annotate.attachPage(entry, page, viewport, layer); } catch (error) { console.error('[UltimateViewer] PDF annotation layer failed:', error); }
                }
                entry.rendered = true;
                paintHighlights(entry);
            } catch (error) {
                if (!(error && error.name === 'RenderingCancelledException')) console.error('[UltimateViewer] PDF page render failed:', error);
            } finally {
                entry.rendering = false;
                if (entry.renderAgain) {
                    entry.renderAgain = false;
                    void renderPage(entry);
                }
            }
        }

        function updateCurrentFromScroll() {
            const best = modes ? modes.pageUnderView(current) : current;
            if (best !== null && best !== current) setCurrent(best);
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
            setCurrent(n);
            if (modes && modes.isPage()) {
                modes.show(n);
                pagesEl.scrollTo({ top: 0, left: 0, behavior: 'auto' });
                renderPage(entry);
                return;
            }
            const target = modes ? modes.scrollTarget(entry) : { top: entry.wrap.offsetTop - pagesEl.offsetTop - 12, left: pagesEl.scrollLeft };
            pagesEl.scrollTo({ top: target.top, left: target.left, behavior: smooth === false ? 'auto' : 'smooth' });
        }

        /** Outlines a box on a page. Values up to 1 are fractions of the page, larger ones are points at 100% zoom. */
        function markRect(entry, rect) {
            pagesEl.querySelectorAll('.uv-cite-rect').forEach((el) => el.remove());
            const fraction = rect.every((n) => n <= 1);
            const [x, y, w, h] = fraction ? rect.map((n) => n * 100) : [rect[0] / entry.baseViewport.width * 100, rect[1] / entry.baseViewport.height * 100, rect[2] / entry.baseViewport.width * 100, rect[3] / entry.baseViewport.height * 100];
            const box = document.createElement('div');
            box.className = 'uv-cite-rect';
            box.setAttribute('aria-hidden', 'true');
            box.style.cssText = 'left:' + x + '%;top:' + y + '%;width:' + w + '%;height:' + h + '%';
            entry.wrap.appendChild(box);
        }

        // SyncTeX: Ctrl or Cmd + click, or a double click, tells the host which point of which page was hit (page points from the top-left).
        function reportPoint(event) {
            if (!deps.post || !event.target || !event.target.closest) return;
            const wrap = event.target.closest('.pdf-page');
            const entry = wrap ? pages[Number(wrap.dataset.page) - 1] : null;
            if (!entry || !entry.baseViewport) return;
            const box = wrap.getBoundingClientRect();
            if (box.width <= 0 || box.height <= 0) return;
            deps.post({ type: 'pdfPoint', page: entry.num, x: ((event.clientX - box.left) / box.width) * entry.baseViewport.width, y: ((event.clientY - box.top) / box.height) * entry.baseViewport.height });
        }
        pagesEl.addEventListener('dblclick', reportPoint);
        pagesEl.addEventListener('click', (event) => { if (event.ctrlKey || event.metaKey) reportPoint(event); });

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
            $('pdf-prev').onclick = () => goTo(modes ? modes.step(current, -1) : current - 1, true);
            $('pdf-next').onclick = () => goTo(modes ? modes.step(current, 1) : current + 1, true);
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

        const parseSettings = (raw) => window.UVPdfViewModes.parseViewSettings(raw);

        /** Builds the view bar (layout modes, tools, presentation, properties, page tools) and applies the person's default settings. */
        async function setupView() {
            const win = window;
            win.UVSkew.need(win, ['UVPdfViewModes', 'UVPdfPresent', 'UVPdfDocInfo', 'UVPdfPagesUi', 'UVPdfDialog']);
            const defaults = parseSettings(deps.viewSettings);
            modes = win.UVPdfViewModes.create({
                doc: document, pagesEl, pages, t, say,
                onChange: () => { rotationRelayout(); },
            });
            const getBytes = async () => (annotate && annotate.editable ? annotate.save() : deps.bytes);
            present = win.UVPdfPresent.create({
                doc: document, host: $('pdf-viewer'), t, say,
                hooks: {
                    enter() {
                        const saved = { ...modes.get(), scale, page: current };
                        modes.set({ scroll: 'page', spread: 'none' }, true);
                        return saved;
                    },
                    exit(saved) {
                        modes.set({ scroll: saved.scroll, spread: saved.spread }, true);
                        setScale(saved.scale);
                        goTo(saved.page, false);
                    },
                    fit: () => { void fitPage(); },
                    goTo: (n) => goTo(n, false),
                    step: (direction) => modes.step(current, direction),
                    current: () => current,
                    pageCount: () => pdf.numPages,
                },
            });
            const info = document.createElement('button');
            info.type = 'button';
            info.className = 'tb-btn';
            info.id = 'pdf-properties';
            info.title = t('Document properties');
            info.setAttribute('aria-label', t('Document properties'));
            // The icon markup is constant, never file content.
            info.innerHTML = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.01"/></svg>';
            info.addEventListener('click', () => { void win.UVPdfDocInfo.show({ pdf, doc: document, host: $('pdf-viewer'), t, size: deps.size === undefined ? null : deps.size, locale: document.documentElement.lang }); });
            const pageTools = win.UVPdfPagesUi.create({
                doc: document, host: $('pdf-viewer'), t, say, pdf, fileName: deps.fileName,
                available: Boolean(deps.bytes) && deps.bytes.byteLength <= win.UVPdfPagesCore.MAX_SOURCE_BYTES,
                getBytes, current: () => current, post: deps.post || (() => {}),
            });
            viewBar = document.createElement('div');
            viewBar.id = 'pdf-view-bar';
            viewBar.className = 'pdf-controls pdf-view-bar';
            viewBar.setAttribute('role', 'toolbar');
            viewBar.setAttribute('aria-label', t('View and page tools'));
            viewBar.append(...modes.controls(), present.button, info, pageTools.button);
            $('pdf-viewer').querySelector('.pdf-controls').after(viewBar);
            modes.set({ scroll: defaults.scroll, spread: defaults.spread }, true);
            if (defaults.zoom === 'fitWidth') await fitWidth();
            else if (defaults.zoom === 'fitPage') await fitPage();
            else if (defaults.zoom !== 'actual') setScale(Number(defaults.zoom) / 100 * 1.25);
            if (defaults.sidebar === 'thumbnails') toggleThumbs();
            else if (defaults.sidebar === 'outline' && !$('pdf-outline-toggle').classList.contains('hidden')) $('pdf-outline-toggle').click();
            goTo(1, false);
        }

        function rotationRelayout() { layout(); }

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
            const dialog = window.UVPasswordPrompt.create({ doc: document, host: $('pdf-viewer'), t, title: 'This PDF is password-protected', className: 'uv-pdf-password', idPrefix: 'uv-pdf-password' });
            closePrompt = () => dialog.close();
            return dialog.ask(incorrect ? 'The password is incorrect. Try again.' : '').then((password) => {
                dialog.close();
                closePrompt = null;
                return password;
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
                        reject(new Error('The PDF engine did not start. Reopen the file, or check the FileGrix log.'));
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
                    post: deps.post || (() => {}), relayout: layout, goToDestination, goToPage: (n) => goTo(n, true), entry: (n) => pages[n - 1],
                });
            }
            const first = await pdf.getPage(1);
            const base = first.getViewport({ scale: 1 });
            renderObserver = new IntersectionObserver((entries) => {
                for (const e of entries) {
                    if (e.isIntersecting) renderPage(pages[Number(e.target.dataset.page) - 1]);
                }
            }, { root: pagesEl, rootMargin: '900px' });
            for (let n = 1; n <= pdf.numPages; n++) {
                const wrap = document.createElement('div');
                wrap.className = 'pdf-page';
                wrap.dataset.page = String(n);
                wrap.setAttribute('role', 'group');
                wrap.setAttribute('aria-label', t('Page {n}', { n }));
                pagesEl.appendChild(wrap);
                const entry = { num: n, wrap, baseViewport: base, viewport: null, rendered: false, rendering: false, renderAgain: false, generation: 0, task: null, textDivs: null };
                pages.push(entry);
                sizeWrap(entry);
                renderObserver.observe(wrap);
            }
            zoomLabel.textContent = '100%';
            bind();
            await setupOutline();
            setCurrent(1);
            await setupView();
            return {
                pageCount: pdf.numPages,
                /** The page on screen (1 based), for the Convert menu. */
                currentPage: () => current,
                /** The size of a page in points at scale 1 (its own rotation applied), for the Convert menu's size caps. */
                async pageSize(num) {
                    const viewport = (await pdf.getPage(num)).getViewport({ scale: 1 });
                    return { width: viewport.width, height: viewport.height };
                },
                /** Draws a page on a new canvas at a scale (CSS pixels per point), over white when asked; the caller frees the canvas. */
                async renderPage(num, factor, onWhite) {
                    const viewport = (await pdf.getPage(num)).getViewport({ scale: factor });
                    const canvas = document.createElement('canvas');
                    canvas.width = Math.ceil(viewport.width);
                    canvas.height = Math.ceil(viewport.height);
                    const g = canvas.getContext('2d');
                    if (onWhite) { g.fillStyle = '#ffffff'; g.fillRect(0, 0, canvas.width, canvas.height); }
                    await (await pdf.getPage(num)).render({ canvas, canvasContext: g, viewport }).promise;
                    return canvas;
                },
                /** Where the reader is, for remembering across a hidden tab: the current page, the zoom factor and the layout. */
                getState: () => ({ page: current, zoom: scale, ...modes.get() }),
                restoreState(state) {
                    if (state && modes) modes.set(parseSettings({ ...modes.get(), scroll: state.scroll, spread: state.spread }), true);
                    if (state && state.zoom > 0 && state.zoom !== scale) setScale(state.zoom);
                    if (state && state.page >= 1) goTo(state.page, false);
                },
                /** Opens at a place: { page, search?, rect? }. Resolves to { ok: true } or { ok: false, pageCount } when the page does not exist. */
                async goToLocation(location) {
                    if (location.page > pdf.numPages) return { ok: false, pageCount: pdf.numPages };
                    goTo(location.page, false);
                    if (location.search) {
                        searchInput.value = location.search;
                        searchInput.dataset.last = location.search;
                        await runSearch(location.search);
                        const index = matches.findIndex((m) => m.page === location.page);
                        if (index >= 0) showMatch(index);
                        goTo(location.page, false);
                    }
                    if (location.rect) {
                        markRect(pages[location.page - 1], location.rect);
                        const mark = pagesEl.querySelector('.uv-cite-rect');
                        if (mark && mark.scrollIntoView) mark.scrollIntoView({ block: 'center', behavior: 'auto' });
                    }
                    return { ok: true, pageCount: pdf.numPages };
                },
                /** The place on screen, in the form goToLocation reads. */
                getLocation: () => ({ page: current }),
                editable: Boolean(annotate && annotate.editable),
                save: () => annotate.save(),
                undo: () => { if (annotate) annotate.undo(); },
                redo: () => { if (annotate) annotate.redo(); },
                destroy() {
                    if (present) present.destroy();
                    if (modes) modes.destroy();
                    if (viewBar) viewBar.remove();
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
