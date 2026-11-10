/* Binary viewer: draws the model from binAnalyze.js as tabs (summary, one table per list, and an inspector with the
 * entropy chart, printable strings and a hex preview). Used for executables, libraries, archives, debug files, class
 * files, WebAssembly, compiled Python, and for unknown binary types (inspector only). Everything from the file is
 * inserted as text. Classic script (window.UVBinView). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else {
        root.UVBinView = factory();
        if (root.UVRegistry) root.UVBinView.registerWith(root.UVRegistry, () => root);
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const REQUIRED = ['UVBinUtil', 'UVBinAnalyze', 'UVBinInspect', 'UVFormats'];
    const PAGE = 300;
    const MIN_LENGTHS = [4, 6, 8, 12];
    const KIND = 'binfile';

    function createBinView(ctx, win) {
        const doc = win.document;
        const t = ctx.t;
        const rootEl = () => doc.getElementById('binary-root');
        let listeners = [];
        let pendingState = null;
        let tabs = [];
        let current = 0;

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
            for (const [node, type, fn] of listeners) node.removeEventListener(type, fn);
            listeners = [];
            tabs = [];
            const r = rootEl();
            if (r) r.textContent = '';
        }

        const dl = (rows) => {
            const list = el('dl', { class: 'bin-dl' });
            rows.forEach(([k, v]) => list.append(el('dt', { text: t(k) }), el('dd', { text: v })));
            return list;
        };

        const notesBox = (notes) => {
            if (!notes.length) return null;
            const box = el('ul', { class: 'bin-notes', 'aria-label': t('Notes') });
            notes.forEach((n) => box.append(el('li', { text: n })));
            return box;
        };

        /** A filterable table that draws PAGE rows at a time. */
        function filterTable(title, columns, rows, total, truncated) {
            const wrap = el('div', { class: 'bin-table-wrap' });
            const inputId = 'bin-filter-' + tabs.length;
            const input = el('input', { type: 'search', id: inputId, class: 'bin-filter', 'aria-label': t('Filter the rows of {name}', { name: title }), placeholder: t('Filter') });
            const count = el('span', { class: 'bin-count', role: 'status' });
            const more = el('button', { type: 'button', class: 'tb-btn bin-more' });
            const table = el('table', { class: 'bin-table' });
            table.append(el('caption', { class: 'bin-sr', text: title }));
            const head = el('tr');
            columns.forEach((c) => head.append(el('th', { scope: 'col', text: t(c) })));
            table.append(el('thead', {}, head));
            const body = el('tbody');
            table.append(body);
            const lower = rows.map((r) => r.join('\u0001').toLowerCase());
            let matches = rows.map((_, i) => i);
            let shown = 0;
            const draw = (more1) => {
                if (!more1) { body.textContent = ''; shown = 0; }
                const end = Math.min(matches.length, shown + PAGE);
                for (let i = shown; i < end; i++) {
                    const tr = el('tr');
                    rows[matches[i]].forEach((cell) => tr.append(el('td', { text: cell })));
                    body.append(tr);
                }
                shown = end;
                count.textContent = t('{shown} of {total} rows', { shown: String(shown), total: String(matches.length) }) + (truncated && matches.length === rows.length ? t(' (the list was cut at {count} of {all} entries)', { count: String(rows.length), all: String(total) }) : '');
                more.hidden = shown >= matches.length;
                more.textContent = t('Show {n} more rows', { n: String(Math.min(PAGE, matches.length - shown)) });
            };
            const onFilter = () => {
                const q = input.value.trim().toLowerCase();
                matches = q ? rows.reduce((acc, _, i) => (lower[i].includes(q) ? (acc.push(i), acc) : acc), []) : rows.map((_, i) => i);
                draw(false);
            };
            input.addEventListener('input', onFilter);
            listeners.push([input, 'input', onFilter]);
            more.addEventListener('click', () => draw(true));
            listeners.push([more, 'click', () => draw(true)]);
            wrap.append(el('div', { class: 'bin-bar' }, input, count), el('div', { class: 'bin-scroll', tabindex: '0', role: 'region', 'aria-label': title }, table), more);
            draw(false);
            return wrap;
        }

        function entropyChart(blocks, average) {
            const ns = 'http://www.w3.org/2000/svg';
            const W = 256; const H = 64;
            const svg = doc.createElementNS(ns, 'svg');
            svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
            svg.setAttribute('class', 'bin-chart');
            svg.setAttribute('role', 'img');
            const high = blocks.values.filter((v) => v > 7.5).length;
            svg.setAttribute('aria-label', t('Entropy across the file in {n} blocks of {size} bytes. Average {avg} bits per byte. {high} blocks are above 7.5, which suggests compressed or encrypted data.', { n: String(blocks.values.length), size: String(blocks.blockSize), avg: average.toFixed(2), high: String(high) }));
            const line = doc.createElementNS(ns, 'line');
            [['x1', 0], ['x2', W], ['y1', H - (7.5 / 8) * H], ['y2', H - (7.5 / 8) * H]].forEach(([k, v]) => line.setAttribute(k, String(v)));
            line.setAttribute('class', 'bin-chart-ref');
            svg.append(line);
            const n = blocks.values.length;
            const step = W / Math.max(1, n);
            blocks.values.forEach((v, i) => {
                const h = Math.max(0.5, (v / 8) * H);
                const bar = doc.createElementNS(ns, 'rect');
                [['x', i * step], ['y', H - h], ['width', Math.max(0.5, step)], ['height', h]].forEach(([k, val]) => bar.setAttribute(k, String(val)));
                bar.setAttribute('class', 'bin-chart-bar');
                svg.append(bar);
            });
            return svg;
        }

        function inspector(bytes, openHex) {
            const I = win.UVBinInspect;
            const info = I.analyze(bytes, 4);
            const panel = el('div', { class: 'bin-inspector' });
            panel.append(dl([
                ['Size', win.UVBinUtil.formatSize(info.size)],
                ['Detected content', info.magic || 'No known signature'],
                ['Overall entropy', info.entropy.toFixed(3) + ' bits per byte (0 is uniform, 8 is random or compressed)'],
            ]));
            if (bytes.length) {
                panel.append(el('h3', { text: t('Entropy by block') }), entropyChart(info.blocks, info.entropy));
                panel.append(el('p', { class: 'bin-muted', text: t('Each bar is {size} bytes. The dashed line marks 7.5 bits per byte.', { size: String(info.blocks.blockSize) }) }));
            }
            panel.append(el('h3', { text: t('Printable strings') }));
            const holder = el('div', { class: 'bin-strings' });
            const select = el('select', { 'aria-label': t('Minimum string length'), class: 'bin-select' });
            MIN_LENGTHS.forEach((n) => select.append(el('option', { value: String(n), text: t('{n} or more characters', { n: String(n) }) })));
            const draw = () => {
                const found = I.extractStrings(bytes, Number(select.value));
                holder.textContent = '';
                if (found.partial) holder.append(el('p', { class: 'bin-muted', text: t('Only the first {mb} MiB were scanned.', { mb: String(found.scanned / 1048576) }) }));
                if (found.truncated) holder.append(el('p', { class: 'bin-muted', text: t('The list stops at {n} strings.', { n: String(found.strings.length) }) }));
                holder.append(found.strings.length
                    ? filterTable(t('Printable strings'), ['Offset', 'Encoding', 'Text'], found.strings.map((s) => [win.UVBinUtil.hex(s.offset, 8), s.encoding, s.text]), found.strings.length, false)
                    : el('p', { text: t('No printable strings of this length were found.') }));
            };
            select.addEventListener('change', draw);
            listeners.push([select, 'change', draw]);
            panel.append(el('div', { class: 'bin-bar' }, select), holder);
            draw();
            panel.append(el('h3', { text: t('First 512 bytes') }), el('pre', { class: 'bin-hex', tabindex: '0', 'aria-label': t('Hex preview of the first 512 bytes'), text: win.UVFormats.hexDump(bytes, { offset: 0, length: 512 }) }));
            panel.append(el('button', { type: 'button', class: 'tb-btn bin-hexlink', onclick: openHex, text: t('Open the full hex view') }));
            return panel;
        }

        function select(index) {
            current = Math.max(0, Math.min(tabs.length - 1, index));
            tabs.forEach((tab, i) => {
                tab.button.setAttribute('aria-selected', String(i === current));
                tab.button.tabIndex = i === current ? 0 : -1;
                tab.panel.hidden = i !== current;
            });
        }

        async function render() {
            destroy();
            const bytes = ctx.fileData.bytes;
            if (!bytes) throw new Error('No file content loaded');
            const U = win.UVBinUtil;
            const A = win.UVBinAnalyze;
            const container = rootEl();
            ctx.showPane('binary-viewer');
            const ext = String(ctx.fileData.ext || '').toLowerCase();
            const generic = A.GENERIC.includes(ext);
            const result = generic ? null : A.analyze(bytes, ext);
            const model = result ? result.model : null;
            const openHex = () => {
                ctx.renderAs('hex').then(() => ctx.postMessage({ type: 'rendered' }), (err) => ctx.say(String((err && err.message) || err)));
            };

            const heading = el('div', { class: 'bin-head' },
                el('h2', { class: 'bin-title', text: model ? model.format : t('Binary file') }),
                el('span', { class: 'bin-muted', text: U.formatSize(bytes.length) }));
            const tablist = el('div', { class: 'bin-tabs', role: 'tablist', 'aria-label': t('Sections of the file') });
            const panels = el('div', { class: 'bin-panels' });
            container.append(heading, tablist, panels);

            const add = (name, build) => {
                const i = tabs.length;
                const button = el('button', { type: 'button', role: 'tab', id: 'bin-tab-' + i, 'aria-controls': 'bin-panel-' + i, class: 'tb-btn bin-tab', text: name });
                const panel = el('div', { role: 'tabpanel', id: 'bin-panel-' + i, 'aria-labelledby': 'bin-tab-' + i, class: 'bin-panel', hidden: '' });
                panel.hidden = true;
                button.addEventListener('click', () => select(i));
                listeners.push([button, 'click', () => select(i)]);
                tablist.append(button);
                panels.append(panel);
                tabs.push({ button, panel, build, built: false });
                return panel;
            };
            if (model) {
                add(t('Summary'), (panel) => {
                    if (model.summary.length) panel.append(dl(model.summary));
                    else panel.append(el('p', { text: t('No header fields could be read from this file.') }));
                    const box = notesBox(model.notes);
                    if (box) panel.append(box);
                });
                model.tables.forEach((table) => add(t(table.title) + ' (' + table.total + ')', (panel) => panel.append(filterTable(t(table.title), table.columns, table.rows, table.total, table.truncated))));
            }
            add(t('Inspector'), (panel) => panel.append(inspector(bytes, openHex)));

            const onKey = (e) => {
                const keys = { ArrowRight: current + 1, ArrowLeft: current - 1, Home: 0, End: tabs.length - 1 };
                if (!(e.key in keys)) return;
                select((keys[e.key] + tabs.length) % tabs.length);
                tabs[current].button.focus();
                build(current);
                e.preventDefault();
            };
            tablist.addEventListener('keydown', onKey);
            listeners.push([tablist, 'keydown', onKey]);
            const build = (i) => {
                const tab = tabs[i];
                if (tab && !tab.built) { tab.built = true; tab.build(tab.panel); }
            };
            tabs.forEach((tab, i) => {
                const show = () => build(i);
                tab.button.addEventListener('click', show);
                listeners.push([tab.button, 'click', show]);
            });
            const start = pendingState && Number.isInteger(pendingState.tab) ? pendingState.tab : 0;
            pendingState = null;
            select(start);
            build(current);
            if (generic) container.insertBefore(el('p', { class: 'bin-muted bin-lead', text: t('This file type has no public structure that FileGrix decodes. The inspector shows what the bytes contain.') }), tablist);
            else if (result && !result.id) container.insertBefore(el('p', { class: 'bin-muted bin-lead', role: 'status', text: model.notes[0] }), tablist);
        }

        return { render, destroy, capture: () => ({ tab: current }), restore: (state) => { pendingState = state; } };
    }

    function registerWith(registry, getWin) {
        let view = null;
        const get = (ctx) => {
            if (!view) {
                getWin().UVSkew.need(getWin(), REQUIRED);
                view = createBinView(ctx, getWin());
            }
            return view;
        };
        const extensions = ['exe', 'dll', 'so', 'elf', 'o', 'dylib', 'a', 'lib', 'pdb', 'class', 'dex', 'wasm', 'pyc', 'core',
            'crdownload', 'crf', 'del', 'len', 'priors', 'stat', 'tab_i', 'nbc', 'nbi', 'keystream', 'ap_'];
        registry.register({
            id: 'binaries',
            extensions,
            kinds: [KIND],
            paneId: 'binary-viewer',
            detect: (ctx) => {
                const bytes = ctx.fileData.bytes;
                const ext = String(ctx.fileData.ext || '').toLowerCase();
                if (!bytes) return null;
                if (extensions.includes(ext)) return KIND;
                return !registry.forExtension(ext) && getWin().UVBinAnalyze.detect(bytes) ? KIND : null;
            },
            extensionFor: (kind, current) => current,
            render: (ctx) => get(ctx).render(),
            destroy: () => view && view.destroy(),
            captureState: () => (view ? view.capture() : null),
            restoreState: (state) => view && view.restore(state),
        });
    }

    return { createBinView, registerWith, KIND };
});
