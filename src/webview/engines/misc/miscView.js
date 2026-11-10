/* Small-format viewer: one pane that draws the model a parser returns (summary list, notes, filterable tables and the
 * start of the source text). It serves LevelDB tables, SQLite WAL and SHM files, Type 1 fonts, font metrics, embedded
 * OpenType, ICC profiles, binary CMaps, serialized diagnostics, animated cursors, tiktoken tables, G-code, torrents,
 * Windows and Internet shortcuts, and RSS and Atom feeds. An embedded OpenType font whose data is stored uncompressed is
 * handed to the font viewer. Everything from the file is inserted as text; nothing is fetched, opened or launched.
 * Loaded as a classic script (window.UVMiscView). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else {
        root.UVMiscView = factory();
        if (root.UVRegistry) root.UVMiscView.registerWith(root.UVRegistry, () => root);
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const PAGE = 500;
    const TRUNCATED = 'The file ends before the structure it describes is complete.';

    /** The formats: which parser reads them and whether the editor sees them as text or binary. */
    const FORMATS = [
        { id: 'sst', module: 'UVMiscStore', parse: 'parseSst', label: 'LevelDB table' },
        { id: 'db-wal', module: 'UVMiscStore', parse: 'parseWal', label: 'SQLite write-ahead log' },
        { id: 'db-shm', module: 'UVMiscStore', parse: 'parseShm', label: 'SQLite shared-memory index' },
        { id: 'pfb', module: 'UVMiscFont', parse: 'parsePfb', label: 'Type 1 font' },
        { id: 'afm', module: 'UVMiscFont', parse: 'parseAfm', label: 'Font metrics' },
        { id: 'eot', module: 'UVMiscFont', parse: 'parseEot', label: 'Embedded OpenType' },
        { id: 'icc', module: 'UVMiscMedia', parse: 'parseIcc', label: 'ICC colour profile' },
        { id: 'bcmap', module: 'UVMiscMedia', parse: 'parseBcmap', label: 'PDF binary CMap' },
        { id: 'dia', module: 'UVMiscMedia', parse: 'parseDia', label: 'Serialized diagnostics' },
        { id: 'ani', module: 'UVMiscMedia', parse: 'parseAni', label: 'Animated cursor' },
        { id: 'tiktoken', module: 'UVMiscText', parse: 'parseTiktoken', label: 'Tokenizer rank table' },
        { id: 'gcode', module: 'UVMiscText', parse: 'parseGcode', label: 'G-code' },
        { id: 'torrent', module: 'UVMiscDocs', parse: 'parseTorrent', label: 'BitTorrent file' },
        { id: 'lnk', module: 'UVMiscDocs', parse: 'parseLnk', label: 'Windows shortcut' },
        { id: 'url', module: 'UVMiscDocs', parse: 'parseUrlFile', label: 'Internet shortcut' },
        { id: 'atom', module: 'UVMiscDocs', parse: 'parseFeed', label: 'News feed' },
        { id: 'rss', module: 'UVMiscDocs', parse: 'parseFeed', label: 'News feed' },
    ];

    function createMiscView(ctx, win) {
        const doc = win.document;
        const t = ctx.t;
        const rootEl = () => doc.getElementById('misc-root');
        let delegated = null;

        const el = (tag, props, ...children) => {
            const node = doc.createElement(tag);
            Object.entries(props || {}).forEach(([k, v]) => {
                if (k === 'class') node.className = v;
                else if (k === 'text') node.textContent = v;
                else node.setAttribute(k, v);
            });
            children.forEach((c) => node.append(c));
            return node;
        };

        function destroy() {
            if (delegated) { delegated.destroy(); delegated = null; }
            const r = rootEl();
            if (r) r.textContent = '';
        }

        function tableSection(table, index) {
            const id = 'misc-table-' + index;
            const section = el('section', { class: 'misc-section', 'aria-labelledby': id + '-h' });
            section.append(el('h3', { id: id + '-h', text: t(table.title) }));
            if (table.note) section.append(el('p', { class: 'misc-note', text: t(table.note) }));
            const filter = el('input', { type: 'search', class: 'misc-filter', 'aria-label': t('Filter {table}', { table: t(table.title) }), placeholder: t('Filter rows') });
            const status = el('p', { class: 'misc-status', role: 'status' });
            const body = el('tbody');
            const head = el('tr');
            table.columns.forEach((c) => head.append(el('th', { scope: 'col', text: t(c) })));
            const grid = el('table', { class: 'misc-table' }, el('thead', null, head), body);
            const wrap = el('div', { class: 'misc-scroll', tabindex: '0', role: 'region', 'aria-label': t('{table} table', { table: t(table.title) }) }, grid);
            const lower = table.rows.map((r) => r.join('\u0001').toLowerCase());
            let shown = PAGE;
            const draw = () => {
                const q = filter.value.trim().toLowerCase();
                const hits = [];
                for (let i = 0; i < table.rows.length; i++) if (!q || lower[i].includes(q)) hits.push(i);
                body.textContent = '';
                hits.slice(0, shown).forEach((i) => { const tr = el('tr'); table.rows[i].forEach((c) => tr.append(el('td', { text: c }))); body.append(tr); });
                status.textContent = t('Showing {shown} of {matching} matching rows ({total} in the file).', { shown: Math.min(shown, hits.length), matching: hits.length, total: table.total });
                more.hidden = hits.length <= shown;
            };
            const more = el('button', { type: 'button', class: 'tb-btn misc-more', text: t('Show more rows') });
            more.addEventListener('click', () => { shown += PAGE; draw(); });
            filter.addEventListener('input', () => { shown = PAGE; draw(); });
            section.append(filter, status, wrap, more);
            draw();
            return section;
        }

        function drawModel(container, format, model) {
            container.append(el('h2', { class: 'misc-title', text: t(model.title || format.label) }));
            if (model.rows.length) {
                const dl = el('dl', { class: 'misc-dl' });
                model.rows.forEach(([k, v]) => dl.append(el('dt', { text: t(k) }), el('dd', { text: v })));
                container.append(dl);
            }
            model.notes.forEach((n) => container.append(el('p', { class: 'misc-note', text: t(n) })));
            model.tables.forEach((table, i) => { if (table.rows.length) container.append(tableSection(table, i)); });
            if (model.source && model.source.text) {
                const details = el('details', { class: 'misc-source' }, el('summary', { text: t('Source text') }));
                if (model.source.note) details.append(el('p', { class: 'misc-note', text: t(model.source.note) }));
                details.append(el('pre', { class: 'misc-pre', tabindex: '0', text: model.source.text }));
                container.append(details);
            }
        }

        async function render(format) {
            destroy();
            const bytes = ctx.fileData.bytes;
            if (!bytes) throw new Error('No file content loaded');
            const library = win[format.module];
            if (!library) throw new Error('The reader for this format is not loaded.');
            const container = rootEl();
            let model;
            try {
                model = library[format.parse](bytes, ctx.fileData.name);
            } catch (error) {
                ctx.showPane('misc-viewer');
                container.append(el('h2', { class: 'misc-title', text: t(format.label) }));
                const message = error instanceof RangeError ? t(TRUNCATED) : t(String(error && error.message ? error.message : error));
                container.append(el('p', { class: 'misc-error', role: 'alert', text: t('This file could not be read as {type}: {reason}', { type: t(format.label), reason: message }) }));
                return;
            }
            if (format.id === 'eot' && model.font) {
                const fontEntry = win.UVRegistry.get('font');
                if (fontEntry) {
                    const inner = Object.assign({}, ctx, { fileData: Object.assign({}, ctx.fileData, { bytes: model.font, ext: 'ttf' }) });
                    await fontEntry.render(inner);
                    delegated = fontEntry;
                    const fontRoot = doc.getElementById('font-root');
                    const details = el('details', { class: 'misc-eot' }, el('summary', { text: t('Embedded OpenType header') }));
                    drawModel(details, format, model);
                    if (fontRoot) fontRoot.insertBefore(details, fontRoot.firstChild);
                    return;
                }
            }
            ctx.showPane('misc-viewer');
            drawModel(container, format, model);
        }

        return { render, destroy, delegatedEntry: () => delegated };
    }

    function registerWith(registry, getWin) {
        let view = null;
        const get = (ctx) => {
            if (!view) view = createMiscView(ctx, getWin());
            return view;
        };
        FORMATS.forEach((format) => {
            const claim = (ctx) => (ctx.fileData.ext === format.id ? format.id : null);
            registry.register({
                id: 'misc-' + format.id,
                extensions: [format.id],
                kinds: [format.id],
                paneId: format.id === 'eot' ? 'font-viewer' : 'misc-viewer',
                detect: claim,
                detectText: claim,
                extensionFor: (kind, current) => current,
                render: (ctx) => get(ctx).render(format),
                destroy: () => view && view.destroy(),
                captureState: () => { const d = view && view.delegatedEntry(); return d && d.captureState ? d.captureState() : null; },
                restoreState: (state) => { const d = view && view.delegatedEntry(); if (d && d.restoreState) d.restoreState(state); },
            });
        });
    }

    return { createMiscView, registerWith, FORMATS };
});
