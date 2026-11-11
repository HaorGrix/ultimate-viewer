/* Scientific array viewer (HDF5, NetCDF, MATLAB, FITS): a keyboard-operable structure tree beside a detail panel with
 * type, dimensions, attributes, a short value preview and plain notes about what is not decoded. The parsing is in
 * sciCore.js; everything from the file is inserted as text. Loaded as a classic script (window.UVSciView). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else {
        root.UVSciView = factory();
        if (root.UVRegistry) root.UVSciView.registerWith(root.UVRegistry, () => root);
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const EXTENSIONS = ['hdf5', 'h5', 'hdf', 'nc', 'netcdf', 'mat', 'fits'];

    function createSciView(ctx, win) {
        const doc = win.document;
        const t = ctx.t;
        const rootEl = () => doc.getElementById('sci-root');
        let listeners = [];
        let epoch = 0;
        let pendingState = null;
        let selected = null;
        let model = null;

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

        function destroy() {
            epoch++;
            for (const [node, type, fn] of listeners) node.removeEventListener(type, fn);
            listeners = [];
            model = null;
            selected = null;
            const r = rootEl();
            if (r) r.textContent = '';
        }

        const dl = (rows) => {
            const list = el('dl', { class: 'sci-dl' });
            rows.forEach(([k, v]) => list.append(el('dt', { text: t(k) }), el('dd', { text: String(v) })));
            return list;
        };

        const KIND_LABELS = { group: 'Group', dataset: 'Dataset', variable: 'Variable', matrix: 'Variable', hdu: 'HDU', column: 'Column', link: 'Link', datatype: 'Datatype' };

        function renderDetail(node, panel) {
            panel.textContent = '';
            const dims = win.UVSciBytes.dimsText(node.dims);
            panel.append(el('h2', { class: 'sci-title', text: node.path === '/' ? t('Root') : node.path }));
            const rows = [['Kind', t(KIND_LABELS[node.kind] || node.kind)]];
            if (node.dtype) rows.push(['Type', node.dtype]);
            if (dims) rows.push(['Dimensions', dims]);
            panel.append(dl(rows.concat(node.rows)));
            if (node.preview) {
                const shown = node.preview.values.length;
                const text = node.preview.text ? node.preview.values.join(' ') : node.preview.values.join(', ');
                panel.append(
                    el('h3', { text: t('Data preview') }),
                    el('p', { class: 'sci-note', text: node.preview.text ? t('Text value.') : t('First {shown} of {total} values.', { shown, total: node.preview.total }) }),
                    el('pre', { class: 'sci-preview', tabindex: '0', 'aria-label': t('Data preview'), text }),
                );
            }
            if (node.attrs.length) {
                const table = el('table', { class: 'sci-attrs' });
                table.append(el('caption', { text: t('Attributes') }));
                table.append(el('thead', {}, el('tr', {}, el('th', { scope: 'col', text: t('Name') }), el('th', { scope: 'col', text: t('Type') }), el('th', { scope: 'col', text: t('Value') }))));
                const body = el('tbody');
                node.attrs.forEach((a) => body.append(el('tr', {}, el('th', { scope: 'row', text: a.name }), el('td', { text: a.type }), el('td', { text: a.value }))));
                table.append(body);
                panel.append(el('div', { class: 'sci-attrs-wrap', tabindex: '0', role: 'region', 'aria-label': t('Attributes') }, table));
            }
            if (node.notes.length) {
                panel.append(el('h3', { text: t('Not decoded or limited') }));
                const ul = el('ul', { class: 'sci-notes' });
                node.notes.forEach((n) => ul.append(el('li', { text: n })));
                panel.append(ul);
            }
        }

        function renderModel(m, state) {
            const r = rootEl();
            r.textContent = '';
            model = m;
            r.append(el('header', { class: 'sci-head' }, el('h1', { class: 'sci-format', text: m.title }), dl(m.summary)));
            if (m.notes.length) {
                const box = el('details', { class: 'sci-notes-box' }, el('summary', { text: t('Not decoded or limited ({n})', { n: m.notes.length }) }));
                const ul = el('ul', { class: 'sci-notes' });
                m.notes.forEach((n) => ul.append(el('li', { text: n })));
                box.append(ul);
                r.append(box);
            }
            const tree = el('div', { class: 'sci-tree', role: 'tree', 'aria-label': t('File structure') });
            const panel = el('div', { class: 'sci-detail', role: 'region', 'aria-label': t('Details'), 'aria-live': 'polite' });
            r.append(el('div', { class: 'sci-main' }, tree, panel));

            const expanded = new Set(['/']);
            const flat = [];
            const walk = (node, level, parent) => {
                flat.push({ node, level, parent });
                if (expanded.has(node.path)) node.children.forEach((c) => walk(c, level + 1, node));
            };
            const find = (path) => { let hit = null; const f = (n) => { if (n.path === path) hit = n; else n.children.forEach(f); }; f(m.root); return hit; };
            selected = (state && state.sel && find(state.sel)) || m.root;
            if (state && Array.isArray(state.open)) state.open.forEach((p) => expanded.add(p));

            function draw(focusPath) {
                tree.textContent = '';
                flat.length = 0;
                walk(m.root, 1, null);
                flat.forEach(({ node, level }) => {
                    const hasKids = node.children.length > 0;
                    const label = node.path === '/' ? t('Root') : node.name;
                    const info = [node.dtype, win.UVSciBytes.dimsText(node.dims)].filter(Boolean).join(' ');
                    const item = el('div', {
                        class: 'sci-item' + (node === selected ? ' sci-selected' : ''), role: 'treeitem', 'aria-level': String(level), 'aria-selected': node === selected ? 'true' : 'false',
                        tabindex: node === selected ? '0' : '-1', 'data-path': node.path, style: '--sci-level:' + (level - 1),
                    }, el('span', { class: 'sci-twisty', 'aria-hidden': 'true', text: hasKids ? (expanded.has(node.path) ? '▾' : '▸') : '' }), el('span', { class: 'sci-name', text: label }), el('span', { class: 'sci-meta', text: (node.kind !== 'group' ? t(KIND_LABELS[node.kind] || node.kind) + (info ? ', ' : '') : '') + info }));
                    if (hasKids) item.setAttribute('aria-expanded', expanded.has(node.path) ? 'true' : 'false');
                    item.addEventListener('click', () => select(node, false));
                    tree.append(item);
                });
                renderDetail(selected, panel);
                if (focusPath) {
                    const target = tree.querySelector('[data-path="' + win.CSS.escape(focusPath) + '"]');
                    if (target) target.focus();
                }
            }
            function select(node, fromKey) {
                selected = node;
                if (!fromKey && node.children.length) { if (expanded.has(node.path)) expanded.delete(node.path); else expanded.add(node.path); }
                draw(node.path);
            }
            function onKey(e) {
                const i = flat.findIndex((f) => f.node === selected);
                if (i < 0) return;
                const cur = flat[i];
                const open = expanded.has(cur.node.path);
                let handled = true;
                if (e.key === 'ArrowDown') { if (flat[i + 1]) select(flat[i + 1].node, true); } else if (e.key === 'ArrowUp') { if (flat[i - 1]) select(flat[i - 1].node, true); } else if (e.key === 'Home') select(flat[0].node, true);
                else if (e.key === 'End') select(flat[flat.length - 1].node, true);
                else if (e.key === 'ArrowRight') {
                    if (cur.node.children.length && !open) { expanded.add(cur.node.path); draw(cur.node.path); } else if (cur.node.children.length) select(cur.node.children[0], true);
                } else if (e.key === 'ArrowLeft') {
                    if (cur.node.children.length && open) { expanded.delete(cur.node.path); draw(cur.node.path); } else if (cur.parent) select(cur.parent, true);
                } else if (e.key === 'Enter' || e.key === ' ') {
                    if (cur.node.children.length) { if (open) expanded.delete(cur.node.path); else expanded.add(cur.node.path); draw(cur.node.path); }
                } else handled = false;
                if (handled) e.preventDefault();
            }
            tree.addEventListener('keydown', onKey);
            listeners.push([tree, 'keydown', onKey]);
            draw(null);
        }

        async function render() {
            win.UVSkew.need(win, ['UVSciCore', 'UVSciBytes']);
            destroy();
            const my = epoch;
            const bytes = ctx.fileData.bytes;
            if (!bytes) throw new Error('No file data.');
            const ext = String(ctx.fileData.originalExt || ctx.fileData.ext || '').toLowerCase();
            const m = await win.UVSciCore.parse(bytes, ext, { inflate: win.UVSciBytes.inflatePrefix });
            if (my !== epoch) return;
            const state = pendingState;
            pendingState = null;
            ctx.showPane('sci-viewer');
            renderModel(m, state);
        }

        const capture = () => {
            if (!model || !selected) return null;
            return { sel: selected.path };
        };
        const restore = (state) => { pendingState = state; };

        return { render, destroy, capture, restore };
    }

    function registerWith(registry, getWin) {
        let view = null;
        const get = (ctx) => {
            if (!view) view = createSciView(ctx, getWin());
            return view;
        };
        registry.register({
            id: 'sci',
            extensions: EXTENSIONS,
            kinds: ['sci'],
            paneId: 'sci-viewer',
            detect: (ctx) => {
                const w = getWin();
                const bytes = ctx.fileData.bytes;
                if (!bytes || !w.UVSciCore) return null;
                return w.UVSciCore.detect(bytes, String(ctx.fileData.originalExt || '').toLowerCase()) ? 'sci' : null;
            },
            // A FITS file whose header is all ASCII (no image data) reads as text, so the text pass must offer it too.
            detectText: (ctx) => {
                const w = getWin();
                const bytes = ctx.fileData.bytes;
                if (!bytes || !w.UVSciCore) return null;
                return w.UVSciCore.detect(bytes, String(ctx.fileData.originalExt || '').toLowerCase()) === 'fits' ? 'sci' : null;
            },
            extensionFor: (kind, current) => current,
            render: (ctx) => get(ctx).render(),
            destroy: () => view && view.destroy(),
            captureState: () => (view ? view.capture() : null),
            restoreState: (state) => view && view.restore(state),
        });
    }

    return { createSciView, registerWith, EXTENSIONS };
});
