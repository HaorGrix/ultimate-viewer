/* Tree view: shows a parsed tree (see treeParse.js) as a collapsible, searchable outline. Only the rows on screen exist in the
 * page (a window of at most MAX_PAINTED rows), so a tree of 100,000 nodes stays fast. Keyboard: Up/Down, Left/Right to close, open or
 * move to the parent, Home/End, PageUp/PageDown, Enter or Space to toggle. The view is read-only.
 * Loaded as a classic script (window.UVTreeView). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVTreeView = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const ROW_HEIGHT = 26;
    const OVERSCAN = 6;
    const MAX_PAINTED = 120;
    const MAX_MATCHES = 5000;
    const SEARCH_DELAY_MS = 150;
    /** Trees with at most this many nodes open fully down to depth 3. */
    const SMALL_TREE = 300;

    const TYPE_LABELS = {
        object: 'object', array: 'array', string: 'string', number: 'number', boolean: 'boolean', null: 'null', datetime: 'date and time',
        element: 'element', attribute: 'attribute', text: 'text', summary: 'info', package: 'package', error: 'error', limit: 'limit', binary: 'binary',
    };

    /**
     * @param {Window} win the page's global object
     * @param {{t: Function, pathOf: Function, copy: (text: string) => Promise<boolean>}} deps translation, path builder and clipboard writer
     */
    function createTreeView(win, deps) {
        const doc = win.document;
        const { t, pathOf, copy } = deps;
        const fmt = (n) => Number(n).toLocaleString('en-US');

        let listeners = [];
        let timers = [];
        let host = null;
        let dom = null;
        let state = null;
        let resizeObserver = null;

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
        const listen = (node, type, fn) => { node.addEventListener(type, fn); listeners.push([node, type, fn]); };
        const later = (fn, ms) => { const id = win.setTimeout(fn, ms); timers.push(id); return id; };

        // ---- model --------------------------------------------------------------------------------

        const isContainer = (n) => n.c !== null && n.c.length > 0;

        /** The nodes in view, in order: a node's children follow it when it is open. */
        function flatten() {
            const rows = [];
            const stack = [state.root];
            while (stack.length) {
                const n = stack.pop();
                rows.push(n);
                if (n.o && n.c) for (let i = n.c.length - 1; i >= 0; i--) stack.push(n.c[i]);
            }
            state.rows = rows;
        }

        function eachNode(fn) {
            const stack = [state.root];
            while (stack.length) {
                const n = stack.pop();
                fn(n);
                if (n.c) for (let i = n.c.length - 1; i >= 0; i--) stack.push(n.c[i]);
            }
        }

        function setAll(open) {
            eachNode((n) => { if (n.c) n.o = open; });
            state.root.o = true;
            flatten();
            repaint();
            announce(open ? t('All levels are open.') : t('All levels are closed.'));
        }

        function openAncestors(node) {
            for (let n = node.p; n; n = n.p) n.o = true;
        }

        // ---- text of a row -------------------------------------------------------------------------

        const oneLine = (s) => String(s).replace(/\s+/g, ' ');

        function valueText(n) {
            if (n.c !== null) {
                const text = n.v ? oneLine(n.v) + '  ' : '';
                return text + (n.c.length === 1 ? t('1 item') : t('{n} items', { n: fmt(n.c.length) }));
            }
            if (n.t === 'string') return '"' + oneLine(n.v) + '"' + (n.tr ? ' ... ' + t('({n} characters)', { n: fmt(n.len) }) : '');
            return oneLine(n.v) + (n.tr ? ' ...' : '');
        }

        const keyText = (n) => (n.k === null ? (n.v && n.c ? n.v : t('root')) : typeof n.k === 'number' ? '[' + n.k + ']' : String(n.k));

        function matches(n, q) {
            if (n.k !== null && String(n.k).toLowerCase().includes(q)) return true;
            if (n.v && String(n.v).toLowerCase().includes(q)) return true;
            return Boolean(n.hint && n.hint.toLowerCase().includes(q));
        }

        // ---- painting ------------------------------------------------------------------------------

        function buildRow(n, index) {
            const container = isContainer(n);
            const active = n === state.active;
            const classes = ['tree-row', 'tree-t-' + n.t];
            if (active) classes.push('tree-active');
            if (state.matchSet.has(n)) classes.push(n === state.matches[state.current] ? 'tree-hit tree-hit-cur' : 'tree-hit');
            const row = el('div', {
                class: classes.join(' '), role: 'treeitem', id: 'uvt-' + index, 'aria-level': String(n.d + 1),
                'aria-selected': active ? 'true' : 'false', 'data-i': String(index),
                style: 'top:' + index * ROW_HEIGHT + 'px;height:' + ROW_HEIGHT + 'px;padding-left:' + (8 + Math.min(n.d, 40) * 16) + 'px',
            });
            if (container) row.setAttribute('aria-expanded', n.o ? 'true' : 'false');
            row.append(el('span', { class: 'tree-tw', 'aria-hidden': 'true', text: container ? (n.o ? '▾' : '▸') : '' }));
            row.append(el('span', { class: 'tree-key', text: keyText(n) }));
            row.append(el('span', { class: 'tree-badge', text: t(TYPE_LABELS[n.t] || n.t) }));
            const text = valueText(n);
            if (text) row.append(el('span', { class: 'tree-val tree-v-' + n.t, text }));
            if (n.hint) row.append(el('span', { class: 'tree-hint', text: n.hint }));
            row.title = keyText(n) + (n.v && !container ? ': ' + oneLine(n.v) : '');
            return row;
        }

        function repaint() {
            if (!state) return;
            const { scroller, sizer, rowsEl } = dom;
            sizer.style.height = state.rows.length * ROW_HEIGHT + 'px';
            const viewport = scroller.clientHeight || 400;
            const first = Math.max(0, Math.floor(scroller.scrollTop / ROW_HEIGHT) - OVERSCAN);
            const last = Math.min(state.rows.length, first + Math.min(MAX_PAINTED, Math.ceil(viewport / ROW_HEIGHT) + OVERSCAN * 2));
            rowsEl.textContent = '';
            const fragment = doc.createDocumentFragment();
            for (let i = first; i < last; i++) fragment.append(buildRow(state.rows[i], i));
            rowsEl.append(fragment);
            const activeIndex = state.active ? state.rows.indexOf(state.active) : -1;
            if (activeIndex >= first && activeIndex < last) scroller.setAttribute('aria-activedescendant', 'uvt-' + activeIndex);
            else scroller.removeAttribute('aria-activedescendant');
            dom.pathLine.textContent = state.active ? pathOf(state.active, state.style) : '';
        }

        function scrollToIndex(index) {
            const { scroller } = dom;
            const top = index * ROW_HEIGHT;
            const viewport = scroller.clientHeight || 400;
            if (top < scroller.scrollTop) scroller.scrollTop = top;
            else if (top + ROW_HEIGHT > scroller.scrollTop + viewport) scroller.scrollTop = top + ROW_HEIGHT - viewport;
        }

        function activate(node, reveal) {
            state.active = node;
            if (reveal) {
                openAncestors(node);
                flatten();
                scrollToIndex(state.rows.indexOf(node));
            }
            repaint();
        }

        function announce(message) { dom.note.textContent = message; }

        // ---- actions -------------------------------------------------------------------------------

        function toggle(node) {
            if (!node.c) return;
            node.o = !node.o;
            flatten();
            repaint();
        }

        function move(delta) {
            const index = Math.max(0, state.rows.indexOf(state.active));
            const next = Math.min(state.rows.length - 1, Math.max(0, index + delta));
            activate(state.rows[next], false);
            scrollToIndex(next);
            repaint();
        }

        function onKey(event) {
            if (!state || event.ctrlKey || event.metaKey || event.altKey) return;
            const node = state.active;
            const page = Math.max(1, Math.floor((dom.scroller.clientHeight || 400) / ROW_HEIGHT) - 1);
            switch (event.key) {
                case 'ArrowDown': move(1); break;
                case 'ArrowUp': move(-1); break;
                case 'PageDown': move(page); break;
                case 'PageUp': move(-page); break;
                case 'Home': move(-state.rows.length); break;
                case 'End': move(state.rows.length); break;
                case 'ArrowRight':
                    if (node && isContainer(node) && !node.o) toggle(node);
                    else if (node && node.o && node.c.length) move(1);
                    break;
                case 'ArrowLeft':
                    if (node && node.o && node.c) toggle(node);
                    else if (node && node.p) activate(node.p, true);
                    break;
                case 'Enter': case ' ':
                    if (node && node.c) toggle(node);
                    break;
                default: return;
            }
            event.preventDefault();
        }

        function onClick(event) {
            const row = event.target.closest ? event.target.closest('.tree-row') : null;
            if (!row || !state) return;
            const node = state.rows[Number(row.getAttribute('data-i'))];
            if (!node) return;
            const onArrow = event.target.classList && event.target.classList.contains('tree-tw');
            state.active = node;
            if (onArrow || event.detail === 2) toggle(node); else repaint();
            dom.scroller.focus();
        }

        async function copyPath() {
            if (!state || !state.active) { announce(t('Select a row first.')); return; }
            const path = pathOf(state.active, state.style);
            const ok = await copy(path);
            announce(ok ? t('Copied the path {path}.', { path }) : t('Copying was not allowed here. Select the path shown below the tree and copy it instead.'));
        }

        function runSearch(jump) {
            const q = dom.find.value.trim().toLowerCase();
            state.matches = [];
            state.matchSet = new Set();
            state.current = -1;
            state.truncatedMatches = false;
            if (q) {
                eachNode((n) => {
                    if (state.matches.length >= MAX_MATCHES) { state.truncatedMatches = true; return; }
                    if (matches(n, q)) { state.matches.push(n); state.matchSet.add(n); }
                });
            }
            if (jump && state.matches.length) { state.current = 0; activate(state.matches[0], true); } else repaint();
            updateCount(q);
        }

        function updateCount(q) {
            if (!q) dom.count.textContent = '';
            else if (state.matches.length === 0) dom.count.textContent = t('No matches');
            else dom.count.textContent = t('{current} of {total}', { current: fmt(state.current + 1), total: fmt(state.matches.length) + (state.truncatedMatches ? '+' : '') });
        }

        function stepMatch(direction) {
            if (!state.matches.length) { updateCount(dom.find.value.trim()); return; }
            state.current = (state.current + direction + state.matches.length) % state.matches.length;
            activate(state.matches[state.current], true);
            updateCount(dom.find.value.trim());
        }

        // ---- mount ---------------------------------------------------------------------------------

        function button(text, onClick, extra) {
            return el('button', Object.assign({ type: 'button', class: 'tb-btn', text, onclick: onClick }, extra || {}));
        }

        /**
         * Shows a parsed tree inside `container`.
         * @param {HTMLElement} container where to draw
         * @param {{root: object, style: string, count: number, problem: object|null, limit: string, label: string}} result from parseTree
         */
        function mount(container, result) {
            destroy();
            host = container;
            state = { root: result.root, style: result.style, rows: [], active: result.root, matches: [], matchSet: new Set(), current: -1, truncatedMatches: false };
            let total = 0;
            eachNode((n) => { total++; n.o = false; });
            state.root.o = true;
            if (total <= SMALL_TREE) eachNode((n) => { if (n.c && n.d < 3) n.o = true; });
            else if (state.root.c) state.root.c.forEach((c) => { if (c.c && c.c.length <= 12 && state.root.c.length <= 12) c.o = true; });

            const find = el('input', { class: 'tb-input tree-find', type: 'search', autocomplete: 'off', spellcheck: 'false', 'aria-label': t('Search the tree'), placeholder: t('Search'), size: '16' });
            const count = el('span', { class: 'code-count', role: 'status', 'aria-live': 'polite' });
            const bar = el('div', { class: 'tree-bar', role: 'toolbar', 'aria-label': t('Tree tools') },
                el('div', { class: 'code-group' }, find, button(t('Previous'), () => stepMatch(-1), { title: t('Previous match') }), button(t('Next'), () => stepMatch(1), { title: t('Next match') }), count),
                el('div', { class: 'code-group' },
                    button(t('Expand all'), () => setAll(true), { title: t('Open every level') }),
                    button(t('Collapse all'), () => setAll(false), { title: t('Close every level') }),
                    button(t('Copy path'), () => void copyPath(), { title: t('Copy the path of the selected row') })));
            const rowsEl = el('div', { class: 'tree-rows' });
            const sizer = el('div', { class: 'tree-sizer' }, rowsEl);
            const scroller = el('div', { class: 'tree-scroll', role: 'tree', tabindex: '0', 'aria-label': t('Tree of the file contents') }, sizer);
            const pathLine = el('p', { class: 'tree-path', 'aria-label': t('Path of the selected row') });
            const note = el('p', { class: 'tree-note', role: 'status' });
            container.textContent = '';
            container.append(bar, scroller, pathLine, note);
            dom = { find, count, scroller, sizer, rowsEl, pathLine, note };

            listen(find, 'input', () => { later(() => runSearch(true), SEARCH_DELAY_MS); });
            listen(find, 'keydown', (event) => {
                if (event.key === 'Enter') { event.preventDefault(); stepMatch(event.shiftKey ? -1 : 1); }
                if (event.key === 'Escape') { find.value = ''; runSearch(false); scroller.focus(); }
            });
            listen(scroller, 'scroll', () => repaint());
            listen(scroller, 'keydown', onKey);
            listen(scroller, 'click', onClick);
            if (win.ResizeObserver) { resizeObserver = new win.ResizeObserver(() => repaint()); resizeObserver.observe(scroller); }

            flatten();
            repaint();
            const notes = [];
            if (result.label) notes.push(result.label + '.');
            notes.push(t('{n} nodes.', { n: fmt(result.count) }));
            if (result.limit === 'nodes') notes.push(t('Only the first {n} nodes are shown.', { n: fmt(result.count - 1) }));
            else if (result.limit === 'time') notes.push(t('Reading took too long, so only the first part is shown.'));
            else if (result.problem) notes.push(t('The file is not valid, so only the part before the problem is shown: {message} (line {line}).', { message: result.problem.message, line: result.problem.line || 1 }));
            announce(notes.join(' '));
        }

        function focus() { if (dom) dom.scroller.focus(); }

        function destroy() {
            for (const [node, type, fn] of listeners) node.removeEventListener(type, fn);
            listeners = [];
            timers.forEach((id) => win.clearTimeout(id));
            timers = [];
            if (resizeObserver) { resizeObserver.disconnect(); resizeObserver = null; }
            if (host) host.textContent = '';
            host = null;
            dom = null;
            state = null;
        }

        return { mount, destroy, focus, selected: () => (state ? state.active : null) };
    }

    return { createTreeView, ROW_HEIGHT, MAX_PAINTED };
});
