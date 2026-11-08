/* Draw.io viewer (.drawio, .dio, and .drawio.xml by content): page tabs, zoom, pan, fit, text search, a list of
 * approximated styles, and export of the current page as SVG through the host. The drawing comes from drawioCore.js
 * (our own renderer, offline). The SVG is sanitised with DOMPurify before it enters the page. fflate is loaded only
 * when a page is stored in the compressed form. Loaded as a classic script (window.UVDrawioView). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.UVDrawioView = factory();
        if (root.UVRegistry) root.UVDrawioView.registerWith(root.UVRegistry, () => root);
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MIN_ZOOM = 0.05;
    const MAX_ZOOM = 8;

    function createDrawioView(ctx, win) {
        const D = win.UVDrawio;
        const doc = win.document;
        const t = ctx.t;
        let listeners = [];
        let epoch = 0;
        let state = null;
        let pendingState = null;

        const el = (tag, props, ...children) => {
            const node = doc.createElement(tag);
            Object.entries(props || {}).forEach(([k, v]) => {
                if (k === 'class') node.className = v;
                else if (k === 'text') node.textContent = v;
                else if (k.startsWith('on')) { node.addEventListener(k.slice(2), v); listeners.push([node, k.slice(2), v]); } else node.setAttribute(k, v);
            });
            children.forEach((c) => node.append(c));
            return node;
        };
        const on = (target, type, fn, options) => { target.addEventListener(type, fn, options); listeners.push([target, type, fn]); };

        function destroy() {
            epoch++;
            for (const [node, type, fn] of listeners) node.removeEventListener(type, fn);
            listeners = [];
            win.removeEventListener('message', onHostMessage);
            state = null;
            const r = doc.getElementById('drawio-root');
            if (r) r.textContent = '';
        }

        function onHostMessage(event) {
            const m = event.data;
            if (!m || typeof m !== 'object' || !state) return;
            if (m.type === 'exportSaved') state.say(t('Saved {name}', { name: String(m.name || '') }));
            else if (m.type === 'exportCancelled') state.say(t('Export cancelled.'));
        }

        function loadFflate() {
            if (win.fflate) return Promise.resolve();
            return new Promise((resolve, reject) => {
                const s = doc.createElement('script');
                s.src = new win.URL((win.__uvLibBase || 'libs/') + 'fflate.min.js', win.location.href).href;
                s.onload = resolve;
                s.onerror = () => reject(new Error('The decompression library could not be loaded.'));
                doc.head.appendChild(s);
            });
        }

        const parseXml = (text) => new win.DOMParser().parseFromString(text, 'application/xml');

        async function render() {
            destroy();
            const bytes = ctx.fileData.bytes;
            if (!bytes) throw new Error('No file content loaded');
            const mine = ++epoch;
            const container = doc.getElementById('drawio-root');
            ctx.showPane('drawio-viewer');
            const messages = el('div', { class: 'drawio-messages', role: 'alert' });
            const fail = (text) => { messages.appendChild(el('p', { text })); container.appendChild(messages); };
            if (bytes.length > D.MAX_FILE_BYTES) return fail(t('This diagram is {size} MB. The viewer opens diagrams up to {limit} MB.', { size: (bytes.length / 1048576).toFixed(1), limit: D.MAX_FILE_BYTES / 1048576 }));

            let file;
            try {
                const text = new win.TextDecoder('utf-8').decode(bytes);
                if (/<diagram[\s>]/.test(text) && !/<diagram[^>]*>\s*<mxGraphModel/.test(text)) await loadFflate();
                file = D.openDrawio(text, parseXml, win.fflate);
            } catch (error) {
                return fail(t('This diagram could not be opened: {reason}', { reason: error.message }));
            }
            if (mine !== epoch) return;

            const toolbar = el('div', { class: 'drawio-toolbar pdf-controls', role: 'toolbar', 'aria-label': t('Diagram controls') });
            const tabs = el('div', { class: 'drawio-tabs', role: 'tablist', 'aria-label': t('Diagram pages') });
            const btn = (text, label, fn, id) => el('button', { type: 'button', class: 'tb-btn', title: label, 'aria-label': label, text, id, onclick: fn });
            const zoomOut = btn('-', t('Zoom Out'), () => setZoom(zoom / 1.25), 'drawio-zoom-out');
            const zoomIn = btn('+', t('Zoom In'), () => setZoom(zoom * 1.25), 'drawio-zoom-in');
            const fitBtn = btn(t('Fit'), t('Fit to window'), () => fit(), 'drawio-fit');
            const actualBtn = btn('1:1', '1:1 ' + t('Actual size'), () => { panX = 0; panY = 0; setZoom(1); }, 'drawio-actual');
            const zoomLabel = el('span', { class: 'pdf-total', 'aria-live': 'polite', id: 'drawio-zoom-level', text: '100%' });
            const search = el('input', { type: 'search', id: 'drawio-search', class: 'drawio-search', placeholder: t('Search in diagram...'), 'aria-label': t('Search in diagram') });
            const prev = btn('<', t('Previous match'), () => step(-1), 'drawio-prev');
            const next = btn('>', t('Next match'), () => step(1), 'drawio-next');
            const count = el('span', { class: 'pdf-total', id: 'drawio-count', role: 'status' });
            const exportBtn = btn(t('Export SVG'), t('Export SVG') + ': ' + t('Export this page as SVG'), () => exportSvg(), 'drawio-export');
            const status = el('span', { class: 'pdf-total', id: 'drawio-status', role: 'status' });
            toolbar.append(tabs, zoomOut, zoomLabel, zoomIn, fitBtn, actualBtn, search, prev, next, count, exportBtn, status);
            const stage = el('div', { class: 'drawio-stage', id: 'drawio-stage', tabindex: '0', role: 'application', 'aria-label': t('Diagram. Arrow keys pan, plus and minus zoom, zero fits.') });
            const canvas = el('div', { class: 'drawio-canvas' });
            stage.appendChild(canvas);
            const notesBox = el('details', { class: 'drawio-notes hidden' }, el('summary', { text: t('Approximations') }));
            container.append(toolbar, stage, notesBox);
            if (file.truncated) { messages.appendChild(el('p', { text: t('Only the first {n} pages are shown.', { n: D.MAX_PAGES }) })); container.insertBefore(messages, toolbar); }

            let zoom = 1;
            let panX = 0;
            let panY = 0;
            let page = 0;
            let svgText = '';
            let rendered = null;
            let hits = [];
            let hitIndex = -1;
            let pageSize = { width: 1, height: 1 };

            const apply = () => {
                canvas.style.transform = `translate(${panX}px, ${panY}px) scale(${zoom})`;
                zoomLabel.textContent = Math.round(zoom * 100) + '%';
            };
            function setZoom(value) { zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value)); apply(); }
            function fit() {
                panX = 0; panY = 0;
                setZoom(Math.min(1, (stage.clientWidth - 24) / pageSize.width, (stage.clientHeight - 24) / pageSize.height) || 1);
            }

            on(stage, 'wheel', (e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); setZoom(zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1)); } }, { passive: false });
            let drag = null;
            on(stage, 'pointerdown', (e) => { drag = { x: e.clientX - panX, y: e.clientY - panY }; stage.setPointerCapture(e.pointerId); stage.classList.add('dragging'); });
            on(stage, 'pointermove', (e) => { if (drag) { panX = e.clientX - drag.x; panY = e.clientY - drag.y; apply(); } });
            const release = () => { drag = null; stage.classList.remove('dragging'); };
            on(stage, 'pointerup', release);
            on(stage, 'pointercancel', release);
            on(stage, 'keydown', (e) => {
                const k = e.key;
                if (k === 'ArrowLeft') panX += 40; else if (k === 'ArrowRight') panX -= 40; else if (k === 'ArrowUp') panY += 40; else if (k === 'ArrowDown') panY -= 40;
                else if (k === '+' || k === '=') setZoom(zoom * 1.25); else if (k === '-') setZoom(zoom / 1.25); else if (k === '0') fit(); else return;
                e.preventDefault();
                apply();
            });

            function clearHits() {
                canvas.querySelectorAll('.drawio-hit').forEach((n) => n.remove());
            }
            function markHits() {
                clearHits();
                const svg = canvas.querySelector('svg');
                if (!svg) return;
                hits.forEach((id, i) => {
                    const g = Array.from(svg.querySelectorAll('[data-cell]')).find((n) => n.getAttribute('data-cell') === id);
                    if (!g || typeof g.getBBox !== 'function') return;
                    let box;
                    try { box = g.getBBox(); } catch { return; }
                    const rect = doc.createElementNS('http://www.w3.org/2000/svg', 'rect');
                    rect.setAttribute('x', String(box.x - 3)); rect.setAttribute('y', String(box.y - 3));
                    rect.setAttribute('width', String(box.width + 6)); rect.setAttribute('height', String(box.height + 6));
                    rect.setAttribute('class', 'drawio-hit' + (i === hitIndex ? ' current' : ''));
                    svg.appendChild(rect);
                });
            }
            function runSearch() {
                hits = rendered ? D.searchTexts(rendered.texts, search.value) : [];
                hitIndex = hits.length ? 0 : -1;
                count.textContent = search.value.trim() ? (hits.length ? t('{n} of {total}', { n: 1, total: hits.length }) : t('No matches')) : '';
                markHits();
                if (hitIndex >= 0) reveal();
            }
            function reveal() {
                const rect = canvas.querySelector('.drawio-hit.current');
                if (!rect) return;
                const svg = canvas.querySelector('svg');
                const view = svg.viewBox.baseVal;
                const cx = Number(rect.getAttribute('x')) + Number(rect.getAttribute('width')) / 2 - view.x;
                const cy = Number(rect.getAttribute('y')) + Number(rect.getAttribute('height')) / 2 - view.y;
                panX = stage.clientWidth / 2 - cx * zoom;
                panY = stage.clientHeight / 2 - cy * zoom;
                apply();
            }
            function step(delta) {
                if (!hits.length) return;
                hitIndex = (hitIndex + delta + hits.length) % hits.length;
                count.textContent = t('{n} of {total}', { n: hitIndex + 1, total: hits.length });
                markHits();
                reveal();
            }
            on(search, 'input', runSearch);
            on(search, 'keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); step(e.shiftKey ? -1 : 1); } });

            function showNotes(list) {
                notesBox.classList.toggle('hidden', !list.length);
                Array.from(notesBox.querySelectorAll('ul')).forEach((n) => n.remove());
                if (list.length) notesBox.appendChild(el('ul', null, ...list.map((text) => el('li', { text: t(text) }))));
                notesBox.querySelector('summary').textContent = t('Approximations') + ' (' + list.length + ')';
            }

            async function showPage(index) {
                page = index;
                const entry = file.pages[index];
                tabs.querySelectorAll('[role=tab]').forEach((b, i) => { b.setAttribute('aria-selected', String(i === index)); b.tabIndex = i === index ? 0 : -1; });
                status.textContent = t('Drawing...');
                await new Promise((resolve) => win.setTimeout(resolve, 0));
                const run = epoch;
                try {
                    if (entry.decode && !entry.model) entry.model = entry.decode();
                    rendered = D.renderPage(entry.model, {});
                    svgText = win.DOMPurify.sanitize(rendered.svg, D.SANITIZE_OPTIONS);
                    if (run !== epoch) return;
                    canvas.innerHTML = svgText;
                    const svg = canvas.querySelector('svg');
                    if (!svg) throw new Error('The drawing was removed by the safety filter.');
                    svg.setAttribute('aria-label', entry.name);
                    pageSize = { width: rendered.width, height: rendered.height };
                    canvas.style.width = rendered.width + 'px';
                    canvas.style.height = rendered.height + 'px';
                    showNotes(rendered.notes);
                    fit();
                    runSearch();
                    status.textContent = '';
                } catch (error) {
                    rendered = null;
                    svgText = '';
                    canvas.textContent = '';
                    showNotes([]);
                    status.textContent = '';
                    messages.textContent = '';
                    messages.appendChild(el('p', { text: t('This page could not be drawn: {reason}', { reason: error.message }) }));
                    if (!messages.parentNode) container.insertBefore(messages, toolbar);
                }
            }

            file.pages.forEach((entry, i) => {
                const tab = el('button', { type: 'button', role: 'tab', class: 'tb-btn drawio-tab', 'aria-selected': 'false', tabindex: '-1', text: entry.name });
                on(tab, 'click', () => { void showPage(i); });
                on(tab, 'keydown', (e) => {
                    const n = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? file.pages.length - 1 : null;
                    if (n === null) return;
                    e.preventDefault();
                    const target = (n + file.pages.length) % file.pages.length;
                    void showPage(target);
                    tabs.querySelectorAll('[role=tab]')[target].focus();
                });
                tabs.appendChild(tab);
            });

            function exportSvg() {
                if (!svgText) return;
                // File names for the Save dialog: no path separators or control characters (the host checks again).
                // eslint-disable-next-line no-control-regex
                const unsafe = /[\\/:*?"<>|\u0000-\u001f]/g;
                const base = (ctx.fileData.name || 'diagram').replace(/(\.drawio)?\.(drawio|dio|xml)$/i, '').replace(unsafe, '_') || 'diagram';
                const pageName = file.pages.length > 1 ? '-' + file.pages[page].name.replace(unsafe, '_') : '';
                const data = new win.TextEncoder().encode('<?xml version="1.0" encoding="UTF-8"?>\n' + svgText);
                ctx.postMessage({ type: 'exportFile', name: (base + pageName).slice(0, 150) + '.svg', format: 'svg', data });
                status.textContent = t('Choose where to save the SVG...');
            }

            state = { say: (text) => { status.textContent = text; win.setTimeout(() => { if (status.textContent === text) status.textContent = ''; }, 8000); } };
            win.addEventListener('message', onHostMessage);
            const saved = pendingState || {};
            pendingState = null;
            await showPage(Number.isInteger(saved.page) && saved.page >= 0 && saved.page < file.pages.length ? saved.page : 0);
            if (saved.zoom > 0) setZoom(saved.zoom);
            api.capture = () => ({ page, zoom });
            api.restore = (s) => {
                if (!s || typeof s !== 'object') return;
                if (Number.isInteger(s.page) && s.page >= 0 && s.page < file.pages.length && s.page !== page) void showPage(s.page).then(() => { if (s.zoom > 0) setZoom(s.zoom); });
                else if (s.zoom > 0) setZoom(s.zoom);
            };
            stage.focus({ preventScroll: true });
        }

        const api = { render, destroy, capture: () => null, restore: (s) => { pendingState = s && typeof s === 'object' ? s : null; } };
        const innerDestroy = destroy;
        api.destroy = () => { innerDestroy(); api.capture = () => null; api.restore = (s) => { pendingState = s && typeof s === 'object' ? s : null; }; };
        return api;
    }

    function registerWith(registry, getWin) {
        let view = null;
        const get = (ctx) => {
            if (!view) view = createDrawioView(ctx, getWin());
            return view;
        };
        registry.register({
            id: 'drawio',
            extensions: ['drawio', 'dio'],
            kinds: ['drawio'],
            paneId: 'drawio-viewer',
            /** Called for plain-text files: a draw.io file is XML that starts with mxfile or mxGraphModel. */
            detectText: (ctx) => {
                const bytes = ctx.fileData.bytes;
                if (!bytes) return null;
                const head = new TextDecoder('utf-8').decode(bytes.subarray(0, 4096));
                return /<mxfile[\s>]|<mxGraphModel[\s>]/.test(head) ? 'drawio' : null;
            },
            extensionFor: (kind, current) => current,
            render: (ctx) => get(ctx).render(),
            destroy: () => view && view.destroy(),
            captureState: () => (view ? view.capture() : null),
            restoreState: (state) => view && view.restore(state),
        });
    }

    return { createDrawioView, registerWith };
});
