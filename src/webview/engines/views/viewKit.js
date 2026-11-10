/* Shared helpers for the special text views: reading the file as text, building elements with tracked listeners, and a
 * windowed list that keeps only the visible rows in the page. Loaded as a classic script (window.UVViewKit). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVViewKit = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** Most rows a windowed list draws at once. */
    const MAX_PAINTED = 120;
    /** Scroll height stays under what browsers can lay out. */
    const MAX_SCROLL_HEIGHT = 8000000;

    /** Which rows [first, last] (zero based, inclusive) to draw for a scroll position. last < first means none. */
    function windowRange(scrollTop, viewHeight, rowHeight, count, overscan) {
        if (count <= 0 || rowHeight <= 0) return { first: 0, last: -1 };
        const extra = overscan === undefined ? 10 : overscan;
        const first = Math.max(0, Math.floor(scrollTop / rowHeight) - extra);
        const last = Math.min(count - 1, Math.ceil((scrollTop + viewHeight) / rowHeight) + extra);
        return { first, last: Math.min(last, first + MAX_PAINTED - 1) };
    }

    /** Text of the file with every line break turned into "\n". Throws a plain sentence when the file is not text. */
    function readText(win, bytes) {
        win.UVSkew.need(win, ['UVTextCodec']);
        if (!bytes) throw new Error('No file content loaded');
        const info = win.UVTextCodec.detect(bytes);
        if (info.kind !== 'text') throw new Error(info.note || 'The file is not text.');
        return win.UVTextCodec.decode(bytes, info).replace(/\r\n?/g, '\n');
    }

    /** True when the file is one of `extensions` and its bytes read as text (used by detect and detectText). */
    function ownsFile(win, ctx, extensions) {
        const bytes = ctx.fileData.bytes;
        if (!bytes || !win.UVTextCodec || !extensions.includes(ctx.fileData.originalExt)) return false;
        return win.UVTextCodec.detect(bytes).kind === 'text';
    }

    /** An element builder whose listeners are removed by destroy(). */
    function createScope(doc, rootId) {
        let listeners = [];
        const el = (tag, props, ...children) => {
            const node = doc.createElement(tag);
            Object.entries(props || {}).forEach(([k, v]) => {
                if (v === undefined || v === null || v === false) return;
                if (k === 'class') node.className = v;
                else if (k === 'text') node.textContent = v;
                else if (k.startsWith('on')) { node.addEventListener(k.slice(2), v); listeners.push([node, k.slice(2), v]); } else node.setAttribute(k, v === true ? '' : String(v));
            });
            children.forEach((c) => node.append(c));
            return node;
        };
        const on = (node, type, fn) => { node.addEventListener(type, fn); listeners.push([node, type, fn]); };
        const rootEl = () => doc.getElementById(rootId);
        const destroy = () => {
            for (const [node, type, fn] of listeners) node.removeEventListener(type, fn);
            listeners = [];
            const r = rootEl();
            if (r) r.textContent = '';
        };
        return { el, on, rootEl, destroy };
    }

    /** A button that shows a pressed state; `set(true)` updates both the attribute and the class. */
    function toggleButton(scope, label, pressed, onChange) {
        const button = scope.el('button', { type: 'button', class: 'tb-btn views-toggle', 'aria-pressed': String(pressed), text: label });
        scope.on(button, 'click', () => {
            const next = button.getAttribute('aria-pressed') !== 'true';
            button.setAttribute('aria-pressed', String(next));
            button.classList.toggle('tb-primary', next);
            onChange(next);
        });
        button.classList.toggle('tb-primary', pressed);
        return button;
    }

    /**
     * A scroll area that draws only the rows in view. `renderRow(index, node)` fills a row element. The list is keyboard
     * operable (arrow keys, Page Up and Down, Home and End scroll it) and exposes scrollToIndex and setCount.
     */
    function windowedList(scope, options) {
        const { label, rowHeight, renderRow, role } = options;
        let count = options.count || 0;
        const spacer = scope.el('div', { class: 'views-spacer' });
        const rows = scope.el('div', { class: 'views-rows' });
        const box = scope.el('div', { class: 'views-list', tabindex: '0', role: role || 'region', 'aria-label': label }, spacer, rows);
        box.style.setProperty('--views-row', rowHeight + 'px');
        const scale = () => Math.max(1, (count * rowHeight) / MAX_SCROLL_HEIGHT);
        function paint() {
            spacer.style.height = Math.min(count * rowHeight, MAX_SCROLL_HEIGHT) + 'px';
            const k = scale();
            const range = windowRange(box.scrollTop * k, box.clientHeight || 400, rowHeight, count);
            rows.textContent = '';
            rows.style.top = (range.first * rowHeight) / k + 'px';
            for (let i = range.first; i <= range.last; i++) {
                const node = scope.el('div', { class: 'views-row' });
                renderRow(i, node);
                rows.append(node);
            }
        }
        scope.on(box, 'scroll', paint);
        scope.on(box, 'keydown', (e) => {
            const page = Math.max(rowHeight, box.clientHeight - rowHeight);
            const step = { ArrowDown: rowHeight, ArrowUp: -rowHeight, PageDown: page, PageUp: -page }[e.key];
            if (step !== undefined) { box.scrollTop += step; e.preventDefault(); } else if (e.key === 'Home') { box.scrollTop = 0; e.preventDefault(); } else if (e.key === 'End') { box.scrollTop = spacer.offsetHeight; e.preventDefault(); }
        });
        return {
            box,
            paint,
            setCount(n) { count = n; paint(); },
            /** Scrolls so that row i is in view: centred, or at the top edge when `atTop` is true. */
            scrollToIndex(i, atTop) {
                const k = scale();
                const top = (i * rowHeight) / k;
                const height = box.clientHeight || 400;
                if (atTop) box.scrollTop = Math.max(0, top);
                else if (top < box.scrollTop || top + rowHeight > box.scrollTop + height) box.scrollTop = Math.max(0, top - height / 2);
                paint();
            },
            /** The first row that is in view. */
            firstIndex() { return Math.min(Math.max(0, count - 1), Math.floor((box.scrollTop * scale()) / rowHeight)); },
        };
    }

    /** "1.5 KB" style size for the summary lines. */
    function formatBytes(n) {
        if (!Number.isFinite(n) || n < 0) return '';
        if (n < 1024) return n + ' B';
        if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
        if (n < 1073741824) return (n / 1048576).toFixed(1) + ' MB';
        return (n / 1073741824).toFixed(2) + ' GB';
    }

    return { MAX_PAINTED, MAX_SCROLL_HEIGHT, windowRange, readText, ownsFile, createScope, toggleButton, windowedList, formatBytes };
});
