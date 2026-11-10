/* Viewer for statistics and database files (Stata, SPSS, SAS, R, ORC, DuckDB, Access). It parses the file with
 * statParse.js and shows the file details, then a windowed grid of the first rows, the variable list and the value
 * labels. Everything from the file is inserted as text. Nothing in the file is run. Loaded as a classic script
 * (window.UVStatView). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else {
        root.UVStatView = factory();
        if (root.UVRegistry) root.UVStatView.registerWith(root.UVRegistry, () => root);
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const CELL_W = 160;
    const CELL_H = 30;
    const EDIT_EXTENSIONS = ['dta', 'sav', 'rds', 'orc'];
    const EXTENSIONS = ['dta', 'sav', 'sas7bdat', 'xpt', 'rds', 'rdata', 'rda', 'orc', 'duckdb', 'accdb', 'mdb'];

    function createStatView(ctx, win) {
        const doc = win.document;
        const t = ctx.t;
        const rootEl = () => doc.getElementById('statdb-root');
        let listeners = [];
        let epoch = 0;
        let pending = null;
        let current = { table: 0, tab: 'Data' };
        let editors = new Map();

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
            editors.forEach((e) => e.destroy());
            editors = new Map();
            for (const [node, type, fn] of listeners) node.removeEventListener(type, fn);
            listeners = [];
            const r = rootEl();
            if (r) r.textContent = '';
        }

        /** A windowed grid: only the visible cells exist in the page. `columns` are header strings; `rows` are arrays of cell values. */
        function grid(label, columns, rows, cellText) {
            const C = win.UVStatCore;
            const scroller = el('div', { class: 'stat-grid', role: 'table', tabindex: '0', 'aria-label': label, 'aria-rowcount': String(rows.length + 1), 'aria-colcount': String(columns.length) });
            const spacer = el('div', { class: 'stat-spacer' });
            spacer.style.width = columns.length * CELL_W + 'px';
            spacer.style.height = (rows.length + 1) * CELL_H + 'px';
            const head = el('div', columns.length ? { class: 'stat-head', role: 'row' } : { class: 'stat-head' });
            head.style.width = columns.length * CELL_W + 'px';
            const body = el('div', { class: 'stat-body' });
            spacer.append(head, body);
            scroller.append(spacer);
            function paint() {
                const cols = C.windowRange(scroller.scrollLeft, scroller.clientWidth || 600, CELL_W, columns.length);
                const rws = C.windowRange(scroller.scrollTop, scroller.clientHeight || 400, CELL_H, rows.length);
                head.textContent = '';
                for (let c = cols.first; c <= cols.last; c++) {
                    const h = el('div', { class: 'stat-cell stat-hcell', role: 'columnheader', 'aria-colindex': String(c + 1), title: columns[c], text: columns[c] });
                    h.style.left = c * CELL_W + 'px';
                    head.appendChild(h);
                }
                body.textContent = '';
                for (let r = rws.first; r <= rws.last; r++) {
                    const row = el('div', { class: 'stat-row', role: 'row', 'aria-rowindex': String(r + 2) });
                    row.style.top = (r + 1) * CELL_H + 'px';
                    for (let c = cols.first; c <= cols.last; c++) {
                        const text = cellText(rows[r][c], r, c);
                        const cell = el('div', { class: 'stat-cell' + (text === '.' ? ' stat-missing' : ''), role: 'cell', 'aria-colindex': String(c + 1), title: text, text });
                        cell.style.left = c * CELL_W + 'px';
                        row.appendChild(cell);
                    }
                    body.appendChild(row);
                }
            }
            scroller.addEventListener('scroll', paint);
            listeners.push([scroller, 'scroll', paint]);
            return { node: scroller, paint };
        }

        const plainText = (v) => (v === null || v === undefined ? '.' : typeof v === 'number' ? win.UVStatCore.formatNumber(v) : String(v));

        function dataPanel(table) {
            if (table.plain) {
                return grid(t('Structure listing'), table.columns, table.rows, plainText);
            }
            const lookups = table.variables.map((v) => (v.valueLabels && v.valueLabels.length ? new Map(v.valueLabels.map(([k, l]) => [String(k), l])) : null));
            const columns = table.variables.map((v) => v.name + (v.label ? ' - ' + v.label : ''));
            return grid(t('Data rows'), columns, table.rows, (v, r, c) => {
                const base = plainText(v);
                const lookup = lookups[c];
                return lookup && v !== null && lookup.has(String(v)) ? base + ' (' + lookup.get(String(v)) + ')' : base;
            });
        }

        function variablePanel(table) {
            const rows = table.variables.map((v, i) => [i + 1, v.name, v.label, v.type, v.format, v.valueLabels ? v.valueLabels.length : 0]);
            return grid(t('Variables'), ['#', t('Name'), t('Label'), t('Type'), t('Format'), t('Value labels')], rows, plainText);
        }

        function labelPanel(table) {
            const rows = [];
            table.variables.forEach((v) => (v.valueLabels || []).forEach(([value, label]) => { if (rows.length < 5000) rows.push([v.name, value, label]); }));
            return grid(t('Value labels'), [t('Variable'), t('Value'), t('Label')], rows, plainText);
        }

        const guessType = (rows, c) => {
            const v = rows.slice(0, 200).map((r) => r[c]).find((x) => x !== null && x !== undefined);
            return typeof v === 'number' ? 'double' : typeof v === 'boolean' ? 'boolean' : typeof v === 'string' ? 'string' : '';
        };

        /** The table editor for one table (opt-in, saves a copy). Kept per table so a tab switch does not lose the edits. */
        function editorFor(table, index) {
            const data = ctx.fileData;
            if (data.copyEditing !== true || data.readOnly || !EDIT_EXTENSIONS.includes(String(data.ext).toLowerCase()) || !win.UVTableEditUi || !win.UVTableEdit) return null;
            if (!editors.has(index)) {
                const columns = table.plain ? table.columns.map((name, c) => ({ name, type: guessType(table.rows, c) })) : table.variables.map((v) => ({ name: v.name, type: v.type }));
                editors.set(index, win.UVTableEditUi.create(doc, {
                    t, ext: String(data.ext).toLowerCase(), fileName: data.name,
                    load: async () => ({ columns, rows: table.rows, totalRows: table.totalRows === null || table.totalRows === undefined ? table.rows.length : table.totalRows }),
                    save: (name, format, text) => {
                        const bytes = new win.TextEncoder().encode(text);
                        const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
                        ctx.postMessage({ type: 'exportFile', name, format, data: buffer }, [buffer]);
                    },
                }));
            }
            return editors.get(index);
        }

        function showError(container, message) {
            container.appendChild(el('p', { class: 'stat-error', role: 'alert', text: message }));
        }

        async function render() {
            destroy();
            const bytes = ctx.fileData.bytes;
            if (!bytes) throw new Error('No file content loaded');
            const mine = ++epoch;
            const container = rootEl();
            ctx.showPane('statdb-viewer');
            if (win.UVSkew) win.UVSkew.need(win, ['UVStatParse', 'UVStatCore']);
            let result;
            try {
                result = await win.UVStatParse.parse(bytes, ctx.fileData.ext);
            } catch (error) {
                if (mine !== epoch) return;
                showError(container, t('This file could not be read: {reason}', { reason: String(error && error.message ? error.message : error).slice(0, 300) }));
                return;
            }
            if (mine !== epoch) return;
            container.appendChild(el('h2', { class: 'stat-title', text: t(result.title) }));
            const dl = el('dl', { class: 'stat-dl' });
            result.meta.filter(([, v]) => v !== '' && v !== undefined).forEach(([k, v]) => dl.append(el('dt', { text: t(k) }), el('dd', { text: String(v) })));
            const details = el('details', { class: 'stat-details' }, el('summary', { text: t('File details') }), dl);
            details.open = true;
            container.appendChild(details);
            if (result.notes.length) {
                const list = el('ul', { class: 'stat-notes-list' });
                result.notes.forEach((n) => list.appendChild(el('li', { text: t(n) })));
                const notes = el('div', { class: 'stat-notes', role: 'status' }, list);
                container.appendChild(notes);
            }
            if (!result.tables.length) return;

            const controls = el('div', { class: 'stat-controls' });
            const tablist = el('div', { class: 'stat-tabs', role: 'tablist', 'aria-label': t('Views') });
            const panelHost = el('div', { class: 'stat-panel' });
            let select = null;
            if (result.tables.length > 1) {
                select = el('select', { 'aria-label': t('Table') });
                result.tables.forEach((tb, i) => select.appendChild(el('option', { value: String(i), text: tb.name })));
                const onSelect = () => { current.table = Number(select.value); current.tab = 'Data'; build(); };
                select.addEventListener('change', onSelect);
                listeners.push([select, 'change', onSelect]);
                controls.appendChild(select);
            }
            controls.appendChild(tablist);
            container.append(controls, panelHost);

            function build() {
                const table = result.tables[current.table] || result.tables[0];
                tablist.textContent = '';
                panelHost.textContent = '';
                const tabs = table.plain ? ['Data'] : ['Data', 'Variables'].concat(table.variables.some((v) => v.valueLabels && v.valueLabels.length) ? ['Value labels'] : []);
                if (!tabs.includes(current.tab)) current.tab = 'Data';
                const caption = table.plain ? t('Rows: {count}', { count: table.rows.length }) : t('Showing {shown} of {total} rows, {vars} variables', { shown: table.rows.length, total: table.totalRows === null ? '?' : table.totalRows, vars: table.variables.length });
                if (table.rowsNote) panelHost.appendChild(el('p', { class: 'stat-caption', text: t(table.rowsNote) }));
                tabs.forEach((name, idx) => {
                    const b = el('button', { type: 'button', role: 'tab', class: 'tb-btn stat-tab', text: t(name), 'aria-selected': String(name === current.tab), tabindex: name === current.tab ? '0' : '-1' });
                    const activate = () => { current.tab = name; build(); };
                    const key = (e) => {
                        const next = e.key === 'ArrowRight' ? idx + 1 : e.key === 'ArrowLeft' ? idx - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : null;
                        if (next === null) return;
                        e.preventDefault();
                        current.tab = tabs[(next + tabs.length) % tabs.length];
                        build();
                        const buttons = tablist.querySelectorAll('button');
                        buttons[tabs.indexOf(current.tab)].focus();
                    };
                    b.addEventListener('click', activate);
                    b.addEventListener('keydown', key);
                    listeners.push([b, 'click', activate], [b, 'keydown', key]);
                    tablist.appendChild(b);
                });
                panelHost.appendChild(el('p', { class: 'stat-caption', text: caption }));
                const editor = current.tab === 'Data' ? editorFor(table, current.table) : null;
                if (editor) panelHost.append(editor.button, editor.panel);
                const g = current.tab === 'Variables' ? variablePanel(table) : current.tab === 'Value labels' ? labelPanel(table) : dataPanel(table);
                panelHost.appendChild(g.node);
                g.paint();
                if (select) select.value = String(current.table);
            }
            if (pending && Number.isInteger(pending.table) && pending.table >= 0 && pending.table < result.tables.length && typeof pending.tab === 'string') current = { table: pending.table, tab: pending.tab };
            else current = { table: 0, tab: 'Data' };
            pending = null;
            build();
        }

        return {
            render, destroy,
            capture: () => ({ table: current.table, tab: current.tab }),
            restore: (s) => { pending = s && typeof s === 'object' ? s : null; },
        };
    }

    function registerWith(registry, getWin) {
        let view = null;
        const detectKind = (ctx) => (ctx.fileData.bytes && getWin().UVStatParse && getWin().UVStatParse.kindOf(ctx.fileData.bytes, ctx.fileData.ext) ? 'statdb' : null);
        const get = (ctx) => {
            if (!view) view = createStatView(ctx, getWin());
            return view;
        };
        registry.register({
            id: 'statdb',
            extensions: EXTENSIONS,
            kinds: ['statdb'],
            paneId: 'statdb-viewer',
            containerExtensions: ['rds', 'rdata', 'rda'],
            detect: (ctx) => detectKind(ctx),
            detectText: (ctx) => (String(ctx.fileData.ext).toLowerCase() === 'xpt' ? detectKind(ctx) : null),
            extensionFor: (kind, current) => current,
            render: (ctx) => get(ctx).render(),
            destroy: () => view && view.destroy(),
            captureState: () => (view ? view.capture() : null),
            restoreState: (state) => view && view.restore(state),
        });
    }

    return { createStatView, registerWith, EXTENSIONS };
});
