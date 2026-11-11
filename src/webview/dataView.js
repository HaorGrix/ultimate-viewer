/* Columnar data viewer for Parquet, Arrow and Feather, and Avro files: schema panel, a windowed grid (only the visible
 * rows are in the page; scrolling is scaled for tables of hundreds of millions of rows), row detail tree, export.
 * Read only. Pure logic is in dataFormat.js, readers are in dataSources.js and avroReader.js.
 * Loaded as a classic script (window.UVDataView) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./dataFormat.js'), require('./dataSources.js'));
    else {
        root.UVDataView = factory(root.UVDataFormat, root.UVDataSources);
        if (root.UVRegistry) root.UVDataView.registerWith(root.UVRegistry, () => root);
    }
})(typeof self !== 'undefined' ? self : this, function (Fmt, Sources) {
    'use strict';

    const { LIMITS, ROW_HEIGHT } = Fmt;
    const HEADER_HEIGHT = 32;
    const ROWNUM_WIDTH = 84;
    const COLUMN_WIDTH = 170;
    const FETCH_BLOCK = 256;
    const LONG_TEXT_SHOWN = 2000;
    const LONG_TEXT_MAX = 1 << 20;
    const JSONL_EXTENSIONS = ['jsonl', 'ndjson'];
    const CODE_SUMMARY = {
        magic: 'The file does not start with the marker this format requires.',
        truncated: 'The file is cut short or damaged.',
        footer: 'The file is internally inconsistent, so it is damaged.',
        range: 'The file is internally inconsistent, so it is damaged.',
        rows: 'The file is internally inconsistent, so it is damaged.',
        schema: 'The file is internally inconsistent, so it is damaged.',
        corrupt: 'The file is internally inconsistent, so it is damaged.',
        sync: 'The file is internally inconsistent, so it is damaged.',
        limit: 'The file passes a safety limit of the viewer.',
        bomb: 'A compressed part claims an unsafe size once unpacked, so the file was refused.',
        encrypted: 'The file is encrypted, which the viewer does not support.',
        codec: 'The file uses a compression method the viewer does not support.',
        memory: 'The file needs more memory than is available.',
        parse: 'The file could not be read.',
    };

    function createDataView(ctx, win) {
        const doc = win.document;
        const t = (key, vars) => ctx.t(key, vars);
        const el = (tag, props, ...kids) => {
            const node = doc.createElement(tag);
            if (props) for (const [k, v] of Object.entries(props)) { if (k === 'class') node.className = v; else if (k === 'text') node.textContent = v; else if (v !== undefined && v !== null) node.setAttribute(k, String(v)); }
            kids.forEach((kid) => kid && node.append(kid));
            return node;
        };
        const button = (label, onClick, props) => {
            const b = el('button', Object.assign({ type: 'button', class: 'tb-btn dv-btn', text: label }, props));
            b.addEventListener('click', onClick);
            return b;
        };

        let source = null;
        let cache = null;
        let visible = [];
        let state = { first: 0, activeRow: 0, activeCol: 0 };
        let pool = [];
        let widths = [];
        let scroller = null;
        let rowsLayer = null;
        let spacer = null;
        let headerRow = null;
        let sizeTimer = 0;
        let fetchToken = 0;
        let fetching = false;
        let wantedRange = null;
        let materialised = null;
        let order = null;
        let sortState = null;
        let filterText = '';
        let pending = null;
        let ui = null;
        let resizeObserver = null;
        let listeners = [];
        let rowCount = 0;
        let tableEdit = null;
        const loaded = new Map();

        const on = (target, type, handler, options) => { target.addEventListener(type, handler, options); listeners.push([target, type, handler, options]); };
        const announce = (text) => { if (ui) ui.live.textContent = text; };

        // ---------------------------------------------------------------- open and error states

        function showError(error) {
            const panel = el('div', { class: 'dv-error', role: 'alert' },
                el('h2', { text: t('This file cannot be shown') }),
                el('p', { text: t(CODE_SUMMARY[error.code] || CODE_SUMMARY.parse) }),
                el('p', { class: 'dv-detail-text', text: String((error && error.message) || error) }),
                el('p', { class: 'dv-hint', text: t('The file was not changed. You can open it as text or with another program.') }));
            host.innerHTML = '';
            host.append(panel);
        }

        const host = doc.getElementById('data-root');

        async function render() {
            destroy();
            ctx.showPane('data-viewer');
            host.innerHTML = '';
            host.append(el('p', { class: 'dv-loading', role: 'status', text: t('Reading the file...') }));
            const bytes = ctx.fileData.bytes;
            if (!bytes) throw new Error('No file content loaded');
            try {
                source = await Sources.open(ctx.kind, bytes, win);
            } catch (error) {
                if (error && error.name === 'DataError') { showError(error); return; }
                throw error;
            }
            build();
            if (pending) { applyState(pending); pending = null; }
            requestWindow();
        }

        // ---------------------------------------------------------------- layout

        function columnIndexes() { return visible; }

        function build() {
            host.innerHTML = '';
            rowCount = source.numRows;
            visible = source.columns.map((_, i) => i).slice(0, LIMITS.DEFAULT_COLUMNS);
            widths = source.columns.map(() => COLUMN_WIDTH);
            cache = Fmt.createBlockCache((from, to) => source.read(from, to, columnIndexes()), { block: FETCH_BLOCK, max: 32 });

            const sortable = Fmt.canSortAndFilter(source.numRows, source.columns.length);
            ui = {};
            ui.live = el('div', { class: 'dv-live', role: 'status', 'aria-live': 'polite' });
            const toolbar = el('div', { class: 'dv-toolbar', role: 'toolbar', 'aria-label': t('Data table toolbar') });
            ui.summary = el('span', { class: 'dv-summary', text: summaryText() });
            ui.schemaBtn = button(t('Schema'), () => togglePanel('schema'), { 'aria-expanded': 'false', 'aria-controls': 'dv-schema' });
            ui.profileBtn = button(t('Profile'), () => togglePanel('profile'), { 'aria-expanded': 'false', 'aria-controls': 'dv-profile' });
            ui.columnsBtn = button(t('Columns'), toggleColumnsMenu, { 'aria-expanded': 'false', 'aria-controls': 'dv-columns-menu', 'aria-haspopup': 'true' });
            ui.gotoInput = el('input', { class: 'dv-input', type: 'number', min: 1, max: Math.max(1, source.numRows), 'aria-label': t('Go to row'), placeholder: t('Go to row') });
            on(ui.gotoInput, 'keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); goTo(); } });
            ui.gotoBtn = button(t('Go'), goTo);
            ui.exportRange = el('input', { class: 'dv-input dv-range', type: 'text', 'aria-label': t('Rows to export, for example 1-1000'), placeholder: t('Rows 1-1000') });
            ui.csvBtn = button(t('Export CSV'), () => exportRows('csv'));
            ui.jsonBtn = button(t('Export JSON'), () => exportRows('json'));
            ui.copyRowBtn = button(t('Copy row'), copyActiveRow);
            toolbar.append(ui.summary, ui.schemaBtn, ui.profileBtn, ui.columnsBtn, el('label', { class: 'dv-field' }, ui.gotoInput), ui.gotoBtn, el('span', { class: 'toolbar-separator' }), ui.exportRange, ui.csvBtn, ui.jsonBtn, ui.copyRowBtn);
            if (sortable) {
                ui.filter = el('input', { class: 'dv-input', type: 'search', 'aria-label': t('Filter all {n} rows', { n: source.numRows.toLocaleString('en-US') }), placeholder: t('Filter all rows') });
                on(ui.filter, 'input', () => { void applyFilter(ui.filter.value); });
                toolbar.append(ui.filter);
            }
            ui.menu = el('div', { id: 'dv-columns-menu', class: 'dv-menu hidden', role: 'group', 'aria-label': t('Visible columns') });
            const escapeMenu = (e) => { if (e.key === 'Escape' && !ui.menu.classList.contains('hidden')) { e.preventDefault(); e.stopPropagation(); closeColumnsMenu(); } };
            on(ui.menu, 'keydown', escapeMenu);
            on(ui.columnsBtn, 'keydown', escapeMenu);
            ui.notice = el('p', { class: 'dv-notice', role: 'note' });
            ui.notice.textContent = sortable
                ? t('Click a column title to sort. Sorting and filtering read every row, so they are available only up to {n} rows.', { n: LIMITS.SORT_ROWS.toLocaleString('en-US') })
                : t('Sorting and filtering are off for files over {n} rows or {c} cells: they would need every row in memory.', { n: LIMITS.SORT_ROWS.toLocaleString('en-US'), c: LIMITS.SORT_CELLS.toLocaleString('en-US') });
            const notes = [];
            if (source.columns.length > LIMITS.DEFAULT_COLUMNS) notes.push(t('Showing the first {n} of {m} columns. Use Columns to choose others.', { n: LIMITS.DEFAULT_COLUMNS, m: source.columns.length }));
            if (source.warnings.includes('truncated')) notes.push(t('This file is cut short. Only the complete blocks are shown.'));
            if (source.warnings.includes('rowlimit')) notes.push(t('Only the first {n} rows are shown.', { n: source.numRows.toLocaleString('en-US') }));
            if (source.warnings.includes('badlines')) notes.push(t('Some lines are not valid JSON and were skipped. The Schema panel lists the first ones.'));
            if (source.warnings.includes('columnlimit')) notes.push(t('Some columns were left out because the file has more keys than the viewer shows.'));
            if (notes.length) ui.notice.textContent += ' ' + notes.join(' ');
            tableEdit = buildTableEdit();
            if (tableEdit) toolbar.append(tableEdit.button);

            ui.schema = buildSchemaPanel();
            ui.profile = el('aside', { id: 'dv-profile', class: 'dv-side dv-schema dv-profile hidden', tabindex: '0', 'aria-label': t('Data profile') });
            ui.detail = el('aside', { id: 'dv-detail', class: 'dv-side dv-detail hidden', 'aria-label': t('Row details') });
            scroller = el('div', { class: 'dv-scroller', role: 'grid', tabindex: 0, 'aria-label': t('Data table'), 'aria-readonly': 'true' });
            spacer = el('div', { class: 'dv-spacer' });
            headerRow = el('div', { class: 'dv-header', role: 'row', 'aria-rowindex': 1 });
            rowsLayer = el('div', { class: 'dv-rows' });
            scroller.append(spacer, headerRow, rowsLayer);
            ui.status = el('div', { class: 'dv-status' });
            const main = el('div', { class: 'dv-main' }, ui.schema, ui.profile, el('div', { class: 'dv-gridwrap' }, scroller), ui.detail);
            host.append(toolbar, ui.menu, ui.notice, ...(tableEdit ? [tableEdit.panel] : []), main, ui.status, ui.live);
            buildColumns();
            on(scroller, 'scroll', scheduleRender, { passive: true });
            on(scroller, 'keydown', onKey);
            on(scroller, 'click', onGridClick);
            on(scroller, 'dblclick', onGridClick);
            if (win.ResizeObserver) { resizeObserver = new win.ResizeObserver(scheduleRender); resizeObserver.observe(scroller); }
            on(win, 'message', onHostMessage);
        }

        /** The table editor (opt-in, saves a copy): loads up to the edit window of rows with every column. Null when editing is off. */
        function buildTableEdit() {
            const data = ctx.fileData;
            if (data.copyEditing !== true || data.readOnly || !win.UVTableEditUi || !win.UVTableEdit) return null;
            return win.UVTableEditUi.create(doc, {
                t, ext: String(data.ext || '').toLowerCase(), fileName: data.name,
                load: async () => {
                    const all = source.columns.map((_, i) => i);
                    const total = source.numRows;
                    const want = Math.min(total, win.UVTableEdit.MAX_ROWS);
                    const rows = [];
                    for (let at = 0; at < want; at += 2000) rows.push(...await source.read(at, Math.min(want, at + 2000), all));
                    return { columns: source.columns, rows, totalRows: total };
                },
                save: (name, format, text) => {
                    const bytes = new win.TextEncoder().encode(text);
                    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
                    ctx.postMessage({ type: 'exportFile', name, format, data: buffer }, [buffer]);
                },
                say: announce,
            });
        }

        function summaryText() {
            return t('{rows} rows, {cols} columns', { rows: rowCount.toLocaleString('en-US'), cols: source.columns.length.toLocaleString('en-US') });
        }

        // ---------------------------------------------------------------- columns

        const totalWidth = () => ROWNUM_WIDTH + visible.reduce((s, c) => s + widths[c], 0);

        function buildColumns() {
            headerRow.innerHTML = '';
            headerRow.style.width = totalWidth() + 'px';
            rowsLayer.style.width = totalWidth() + 'px';
            spacer.style.width = totalWidth() + 'px';
            scroller.setAttribute('aria-colcount', String(visible.length + 1));
            headerRow.append(el('div', { class: 'dv-cell dv-head dv-rownum', role: 'columnheader', 'aria-colindex': 1, style: 'width:' + ROWNUM_WIDTH + 'px', text: '#' }));
            const sortable = Fmt.canSortAndFilter(source.numRows, source.columns.length);
            visible.forEach((c, i) => {
                const col = source.columns[c];
                const head = el('div', { class: 'dv-cell dv-head', role: 'columnheader', 'aria-colindex': i + 2, style: 'width:' + widths[c] + 'px', title: col.name + ' (' + col.type + (col.nullable ? ', ' + t('nullable') : '') + ')' });
                if (sortState && sortState.col === c) head.setAttribute('aria-sort', sortState.descending ? 'descending' : 'ascending');
                const label = sortable ? el('button', { type: 'button', class: 'dv-sort', text: col.name }) : el('span', { class: 'dv-colname', text: col.name });
                if (sortable) label.addEventListener('click', () => { void sortBy(c); });
                head.append(label, el('span', { class: 'dv-type', text: col.type }));
                headerRow.append(head);
            });
            pool = [];
            rowsLayer.innerHTML = '';
            updateSpacer();
        }

        function closeColumnsMenu() {
            ui.menu.classList.add('hidden');
            ui.columnsBtn.setAttribute('aria-expanded', 'false');
            ui.columnsBtn.focus();
        }

        function toggleColumnsMenu() {
            const open = ui.menu.classList.toggle('hidden') === false;
            ui.columnsBtn.setAttribute('aria-expanded', String(open));
            if (!open) return;
            ui.menu.innerHTML = '';
            const actions = el('div', { class: 'dv-menu-actions' },
                button(t('Show all'), () => setVisible(source.columns.map((_, i) => i).slice(0, LIMITS.COLUMNS))),
                button(t('First {n}', { n: LIMITS.DEFAULT_COLUMNS }), () => setVisible(source.columns.map((_, i) => i).slice(0, LIMITS.DEFAULT_COLUMNS))));
            const list = el('div', { class: 'dv-menu-list' });
            source.columns.slice(0, 2000).forEach((col, i) => {
                const box = el('input', { type: 'checkbox', id: 'dv-col-' + i });
                box.checked = visible.includes(i);
                box.addEventListener('change', () => {
                    const next = box.checked ? visible.concat(i).sort((a, b) => a - b) : visible.filter((v) => v !== i);
                    if (next.length === 0) { box.checked = true; return; }
                    setVisible(next, true);
                });
                list.append(el('label', { class: 'dv-menu-item', for: 'dv-col-' + i }, box, el('span', { text: col.name })));
            });
            ui.menu.append(actions, list);
        }

        function setVisible(next, keepMenu) {
            visible = next;
            profileDone = false;
            profileToken++;
            if (ui && ui.profile && !ui.profile.classList.contains('hidden')) void runProfile();
            cache.clear();
            loaded.clear();
            state.activeCol = Math.min(state.activeCol, visible.length - 1);
            buildColumns();
            if (!keepMenu) { ui.menu.classList.add('hidden'); ui.columnsBtn.setAttribute('aria-expanded', 'false'); }
            announce(t('{n} columns shown', { n: visible.length }));
            requestWindow();
        }

        // ---------------------------------------------------------------- schema panel

        function table(headers, rows, className) {
            const head = el('tr', null, ...headers.map((h) => el('th', { scope: 'col', text: h })));
            const body = rows.map((r) => el('tr', null, ...r.map((c) => (c instanceof win.Node ? c : el('td', { text: c })))));
            return el('table', { class: 'dv-table ' + (className || '') }, el('thead', null, head), el('tbody', null, ...body));
        }

        function buildSchemaPanel() {
            // A scrollable region needs keyboard focus, or someone without a mouse cannot read what is below the fold.
            const panel = el('aside', { id: 'dv-schema', class: 'dv-side dv-schema hidden', tabindex: '0', 'aria-label': t('Schema and file details') });
            panel.append(el('h2', { text: t('File') }), el('dl', { class: 'dv-info' }, ...source.info.flatMap(([k, v]) => [el('dt', { text: t(k) }), el('dd', { text: v })])));
            panel.append(el('h2', { text: t('Schema') }));
            const rows = source.schemaRows.slice(0, 5000).map((r) => [
                el('td', { class: 'dv-schema-name' }, el('span', { style: 'padding-inline-start:' + r.depth * 14 + 'px', text: r.name })),
                r.type, r.nullable ? t('yes') : t('no'), r.note || '',
            ]);
            panel.append(table([t('Name'), t('Type'), t('Nullable'), t('Note')], rows));
            if (source.schemaRows.length > 5000) panel.append(el('p', { class: 'dv-hint', text: t('Schema list cut at {n} entries.', { n: 5000 }) }));
            if (source.metadata.length) {
                panel.append(el('h2', { text: t('Metadata') }), table([t('Key'), t('Value')], source.metadata.map(([k, v]) => [k, v.length > 400 ? v.slice(0, 400) + '…' : v])));
            }
            if (source.groups.length) {
                const label = source.format === 'parquet' ? t('Row groups') : t('Record batches');
                panel.append(el('h2', { text: label }), table(
                    [t('Index'), t('Rows'), t('Size'), t('Compressed'), t('Compression')],
                    source.groups.slice(0, 200).map((g) => [String(g.index), g.rows.toLocaleString('en-US'), g.bytes == null ? '' : Fmt.formatBytes(g.bytes), g.compressed == null ? '' : Fmt.formatBytes(g.compressed), g.codecs || '']),
                ));
                if (source.groups.length >= 200) panel.append(el('p', { class: 'dv-hint', text: t('Only the first 200 are listed.') }));
            }
            return panel;
        }

        // ---------------------------------------------------------------- data profile

        let profileToken = 0;
        let profileDone = false;

        /** One value as the profile reads it: dates and timestamps become their text, everything else stays as it is. */
        function profileValue(value, hints) {
            if (value === null || value === undefined || typeof value !== 'object' || value instanceof Uint8Array || Array.isArray(value)) return value;
            const f = Fmt.formatScalar(value, hints);
            return f.kind === 'date' ? { iso: f.text } : value;
        }

        /** Reads the first rows of the shown columns, in blocks, and fills the profile panel. Runs once per file and column choice. */
        async function runProfile() {
            const Profile = win.UVDataProfile;
            const View = win.UVProfileView;
            const token = ++profileToken;
            ui.profile.replaceChildren(el('h2', { text: t('Data profile') }), el('p', { class: 'dv-hint', role: 'status', text: t('Reading rows...') }));
            if (!Profile || !View) {
                ui.profile.replaceChildren(el('p', { class: 'dv-hint', role: 'alert', text: t('The profile is not available. Reload the window.') }));
                return;
            }
            const columns = visible.map((c) => source.columns[c]);
            try {
                const result = await Profile.profileSource(columns.map((c) => c.name), {
                    total: rowCount,
                    read: async (from, to) => (await source.read(from, to, visible)).map((row) => row.map((v, i) => profileValue(v, columns[i].hints))),
                    isCancelled: () => token !== profileToken || !source,
                    onProgress: (done, total) => { const note = ui && ui.profile.querySelector('[role=status]'); if (note) note.textContent = t('Reading rows... {done} of {total}', { done: done.toLocaleString('en-US'), total: total.toLocaleString('en-US') }); },
                });
                if (result.cancelled || token !== profileToken || !ui) return;
                const holder = el('div', { class: 'dv-profile-body' });
                ui.profile.replaceChildren(el('h2', { text: t('Data profile') }), holder);
                View.render(doc, holder, result, (key, vars) => t(key, vars));
                if (visible.length < source.columns.length) holder.prepend(el('p', { class: 'dv-hint', text: t('Only the {n} shown columns are profiled. Use Columns to choose others.', { n: visible.length }) }));
                profileDone = true;
                announce(t('Data profile ready'));
            } catch (error) {
                if (token !== profileToken || !ui) return;
                ui.profile.replaceChildren(el('h2', { text: t('Data profile') }), el('p', { class: 'dv-hint', role: 'alert', text: String((error && error.message) || error) }));
            }
        }

        function togglePanel(which) {
            if (which === 'profile') {
                const open = ui.profile.classList.toggle('hidden') === false;
                ui.profileBtn.setAttribute('aria-expanded', String(open));
                if (open && !profileDone) void runProfile();
                scheduleRender();
                return;
            }
            if (which === 'schema') {
                const open = ui.schema.classList.toggle('hidden') === false;
                ui.schemaBtn.setAttribute('aria-expanded', String(open));
                // Reachable with Tab while open: the panel scrolls, so keyboard users need to be able to focus it.
                ui.schema.setAttribute('tabindex', '0');
                scheduleRender();
            }
        }

        // ---------------------------------------------------------------- windowing

        const unscaled = () => Fmt.spacerHeight(rowCount) === rowCount * ROW_HEIGHT;
        const viewHeight = () => Math.max(ROW_HEIGHT, (scroller.clientHeight || 400) - HEADER_HEIGHT);

        function updateSpacer() {
            spacer.style.height = (Fmt.spacerHeight(rowCount) + HEADER_HEIGHT) + 'px';
            scroller.setAttribute('aria-rowcount', String(rowCount + 1));
        }

        function currentFirst() {
            return Fmt.firstRowForScroll(scroller.scrollTop, rowCount, viewHeight());
        }

        function scheduleRender() {
            if (sizeTimer) return;
            sizeTimer = win.requestAnimationFrame ? win.requestAnimationFrame(() => { sizeTimer = 0; requestWindow(); }) : win.setTimeout(() => { sizeTimer = 0; requestWindow(); }, 16);
        }

        /** Rows that are on screen right now plus a margin, as a half-open range. */
        function currentWindow() {
            state.first = currentFirst();
            return Fmt.visibleWindow(state.first, viewHeight(), rowCount, ROW_HEIGHT, 6);
        }

        function requestWindow() {
            if (!source || !scroller) return;
            const w = currentWindow();
            wantedRange = w;
            paint();
            if (rowCount === 0) { ui.status.textContent = t('This file has no rows.'); return; }
            void fetchLoop();
        }

        function poolRow(index) {
            while (pool.length <= index) {
                const row = el('div', { class: 'dv-row', role: 'row' });
                row.append(el('div', { class: 'dv-cell dv-rownum', role: 'rowheader', 'aria-colindex': 1, style: 'width:' + ROWNUM_WIDTH + 'px' }));
                visible.forEach((c, i) => row.append(el('div', { class: 'dv-cell', role: 'gridcell', 'aria-colindex': i + 2, style: 'width:' + widths[c] + 'px' })));
                rowsLayer.append(row);
                pool.push(row);
            }
            return pool[index];
        }

        const displayCount = () => (order ? order.length : rowCount);

        /** Draws the cells for the wanted window from whatever is loaded. Missing rows show a placeholder. */
        function paint() {
            const w = wantedRange;
            // The rows layer rides with the viewport; each row sits at its distance from the first visible row.
            const offset = unscaled() ? scroller.scrollTop - state.first * ROW_HEIGHT : 0;
            rowsLayer.style.transform = 'translateY(' + (scroller.scrollTop + HEADER_HEIGHT) + 'px)';
            const count = w.end - w.start;
            for (let k = 0; k < count; k++) {
                const rowIndex = w.start + k;
                const rowEl = poolRow(k);
                rowEl.style.display = '';
                rowEl.style.top = ((rowIndex - state.first) * ROW_HEIGHT - offset) + 'px';
                rowEl.setAttribute('aria-rowindex', String(rowIndex + 2));
                rowEl.classList.toggle('dv-active-row', rowIndex === state.activeRow);
                rowEl.firstChild.textContent = String(order ? order[rowIndex] + 1 : rowIndex + 1);
                const data = loaded.get(rowIndex);
                for (let c = 0; c < visible.length; c++) paintCell(rowEl.children[c + 1], data, c, rowIndex);
            }
            for (let k = count; k < pool.length; k++) pool[k].style.display = 'none';
            const shown = displayCount();
            const last = Math.min(shown, state.first + Math.ceil(viewHeight() / ROW_HEIGHT));
            ui.status.textContent = t('Rows {from} to {to} of {total}', { from: (state.first + 1).toLocaleString('en-US'), to: last.toLocaleString('en-US'), total: shown.toLocaleString('en-US') })
                + (order && shown !== source.numRows ? ' ' + t('(filtered from {n})', { n: source.numRows.toLocaleString('en-US') }) : '');
            if (rowsLayer.querySelector('.dv-active-cell')) scroller.setAttribute('aria-activedescendant', 'dv-active-cell');
            else scroller.removeAttribute('aria-activedescendant');
        }

        function paintCell(cell, data, c, rowIndex) {
            const isActive = rowIndex === state.activeRow && c === state.activeCol;
            cell.classList.toggle('dv-active-cell', isActive);
            cell.setAttribute('aria-selected', isActive ? 'true' : 'false');
            if (isActive) cell.id = 'dv-active-cell'; else cell.removeAttribute('id');
            if (!data) {
                cell.className = 'dv-cell dv-loading-cell' + (isActive ? ' dv-active-cell' : '');
                cell.textContent = '…';
                cell.setAttribute('aria-busy', 'true');
                cell.removeAttribute('title');
                return;
            }
            cell.removeAttribute('aria-busy');
            const col = source.columns[visible[c]];
            const f = Fmt.cellText(data[c], col.hints);
            cell.className = 'dv-cell dv-k-' + f.kind + (f.truncated ? ' dv-cut' : '') + (isActive ? ' dv-active-cell' : '');
            if (f.kind === 'null') {
                cell.textContent = '';
                const mark = el('span', { class: 'dv-null', text: 'null' });
                cell.append(mark);
                cell.setAttribute('aria-label', t('null'));
            } else {
                cell.textContent = f.text;
                cell.removeAttribute('aria-label');
            }
            if (f.truncated) cell.title = t('{n} characters. Press Enter to read all of it.', { n: f.full.length.toLocaleString('en-US') });
            else if (f.title) cell.title = f.title;
            else cell.removeAttribute('title');
        }

        /** Fetches the wanted window, newest request wins, one read at a time. */
        async function fetchLoop() {
            if (fetching) return;
            fetching = true;
            try {
                for (;;) {
                    const w = wantedRange;
                    const token = ++fetchToken;
                    let need = false;
                    for (let r = w.start; r < w.end; r++) if (!loaded.has(r)) { need = true; break; }
                    if (!need) break;
                    ui.status.setAttribute('aria-busy', 'true');
                    let rows;
                    try {
                        rows = await getRows(w.start, w.end);
                    } catch (error) {
                        if (!ui) return;
                        ui.status.removeAttribute('aria-busy');
                        ui.status.textContent = String((error && error.message) || error);
                        announce(ui.status.textContent);
                        break;
                    }
                    if (!ui || !source) return;
                    rows.forEach((row, i) => loaded.set(w.start + i, row));
                    trimLoaded(w);
                    ui.status.removeAttribute('aria-busy');
                    if (token === fetchToken && wantedRange === w) { paint(); break; }
                    if (wantedRange === w) break;
                }
            } finally {
                fetching = false;
            }
        }

        async function getRows(start, end) {
            if (order) {
                return order.slice(start, end).map((i) => materialised[i]);
            }
            return cache.get(start, end, rowCount);
        }

        function trimLoaded(w) {
            if (loaded.size <= 4000) return;
            for (const key of Array.from(loaded.keys())) if (key < w.start - 1500 || key > w.end + 1500) loaded.delete(key);
        }

        // ---------------------------------------------------------------- navigation

        function scrollToRow(row) {
            const target = Math.min(Math.max(0, row), Math.max(0, displayCount() - 1));
            if (order === null) {
                const first = state.first;
                const visibleRows = Math.max(1, Math.floor(viewHeight() / ROW_HEIGHT));
                if (target < first) scroller.scrollTop = Fmt.scrollForFirstRow(target, rowCount, viewHeight());
                else if (target >= first + visibleRows) scroller.scrollTop = Fmt.scrollForFirstRow(target - visibleRows + 1, rowCount, viewHeight());
            } else {
                const visibleRows = Math.max(1, Math.floor(viewHeight() / ROW_HEIGHT));
                if (target < state.first) scroller.scrollTop = target * ROW_HEIGHT;
                else if (target >= state.first + visibleRows) scroller.scrollTop = (target - visibleRows + 1) * ROW_HEIGHT;
            }
        }

        function setActive(row, col) {
            state.activeRow = Math.min(Math.max(0, row), Math.max(0, displayCount() - 1));
            state.activeCol = Math.min(Math.max(0, col), Math.max(0, visible.length - 1));
            scrollToRow(state.activeRow);
            requestWindow();
            const cellLeft = ROWNUM_WIDTH + visible.slice(0, state.activeCol).reduce((s, c) => s + widths[c], 0);
            const cellRight = cellLeft + widths[visible[state.activeCol]];
            if (cellLeft < scroller.scrollLeft + ROWNUM_WIDTH) scroller.scrollLeft = Math.max(0, cellLeft - ROWNUM_WIDTH);
            else if (cellRight > scroller.scrollLeft + scroller.clientWidth) scroller.scrollLeft = cellRight - scroller.clientWidth;
            if (!ui.detail.classList.contains('hidden')) void openDetail();
        }

        function goTo() {
            const n = Number(ui.gotoInput.value);
            if (!Number.isInteger(n) || n < 1 || n > displayCount()) { announce(t('Enter a row number from 1 to {n}', { n: displayCount().toLocaleString('en-US') })); return; }
            setActive(n - 1, state.activeCol);
            scroller.focus();
        }

        function onKey(event) {
            const page = Math.max(1, Math.floor(viewHeight() / ROW_HEIGHT) - 1);
            const k = event.key;
            const mod = event.ctrlKey || event.metaKey;
            let handled = true;
            if (k === 'ArrowDown') setActive(state.activeRow + 1, state.activeCol);
            else if (k === 'ArrowUp') setActive(state.activeRow - 1, state.activeCol);
            else if (k === 'ArrowRight') setActive(state.activeRow, state.activeCol + 1);
            else if (k === 'ArrowLeft') setActive(state.activeRow, state.activeCol - 1);
            else if (k === 'PageDown') setActive(state.activeRow + page, state.activeCol);
            else if (k === 'PageUp') setActive(state.activeRow - page, state.activeCol);
            else if (k === 'Home') setActive(mod ? 0 : state.activeRow, 0);
            else if (k === 'End') setActive(mod ? displayCount() - 1 : state.activeRow, visible.length - 1);
            else if (k === 'Enter') void openDetail();
            else if (k === 'Escape' && !ui.detail.classList.contains('hidden')) closeDetail();
            else if ((k === 'c' || k === 'C') && mod && !event.shiftKey) void copyActiveCell();
            else handled = false;
            if (handled) event.preventDefault();
        }

        function onGridClick(event) {
            const cell = event.target.closest('.dv-cell');
            if (!cell || cell.classList.contains('dv-head') || cell.classList.contains('dv-rownum')) return;
            const rowEl = cell.parentElement;
            const rowIndex = Number(rowEl.getAttribute('aria-rowindex')) - 2;
            const colIndex = Number(cell.getAttribute('aria-colindex')) - 2;
            if (!(rowIndex >= 0 && colIndex >= 0)) return;
            state.activeRow = rowIndex;
            state.activeCol = colIndex;
            scroller.focus();
            requestWindow();
            if (event.type === 'dblclick' || cell.classList.contains('dv-cut')) void openDetail();
        }

        // ---------------------------------------------------------------- sorting and filtering (small files only)

        async function materialise() {
            if (materialised) return materialised;
            announce(t('Reading every row for sorting...'));
            ui.status.textContent = t('Reading every row for sorting...');
            materialised = await source.read(0, source.numRows, source.columns.map((_, i) => i));
            return materialised;
        }

        async function rebuildOrder() {
            if (!sortState && !filterText) { order = null; rowCount = source.numRows; }
            else {
                const all = await materialise();
                if (!ui) return;
                let idx = Array.from({ length: all.length }, (_, i) => i);
                if (filterText) {
                    const needle = filterText.toLowerCase();
                    idx = idx.filter((i) => all[i].some((v, c) => Fmt.cellText(v, source.columns[c].hints, 400).full.toLowerCase().includes(needle)));
                }
                if (sortState) {
                    const values = idx.map((i) => all[i][sortState.col]);
                    const perm = Fmt.sortedOrder(values, sortState.descending);
                    idx = perm.map((p) => idx[p]);
                }
                order = idx;
                rowCount = idx.length;
            }
            loaded.clear();
            cache.clear();
            state.activeRow = 0;
            scroller.scrollTop = 0;
            updateSpacer();
            ui.summary.textContent = summaryText();
            buildColumns();
            requestWindow();
        }

        async function sortBy(col) {
            if (sortState && sortState.col === col) sortState = sortState.descending ? null : { col, descending: true };
            else sortState = { col, descending: false };
            try { await rebuildOrder(); } catch (error) { ui.status.textContent = String((error && error.message) || error); return; }
            announce(sortState ? t('Sorted by {name}, {dir}', { name: source.columns[col].name, dir: sortState.descending ? t('descending') : t('ascending') }) : t('Sort cleared'));
        }

        async function applyFilter(text) {
            filterText = text.trim();
            try { await rebuildOrder(); } catch (error) { ui.status.textContent = String((error && error.message) || error); return; }
            announce(t('{n} rows match', { n: displayCount().toLocaleString('en-US') }));
        }

        // ---------------------------------------------------------------- row detail

        function sourceRowIndex(shown) { return order ? order[shown] : shown; }

        async function fullRow(shown) {
            const real = sourceRowIndex(shown);
            const all = source.columns.map((_, i) => i);
            const rows = materialised ? [materialised[real]] : await source.read(real, real + 1, all);
            return rows[0];
        }

        async function openDetail() {
            if (!source || displayCount() === 0) return;
            const shown = state.activeRow;
            ui.detail.classList.remove('hidden');
            ui.detail.innerHTML = '';
            ui.detail.append(el('p', { class: 'dv-loading', role: 'status', text: t('Reading the row...') }));
            let row;
            try { row = await fullRow(shown); } catch (error) {
                if (!ui) return;
                ui.detail.innerHTML = '';
                ui.detail.append(el('p', { class: 'dv-hint', role: 'alert', text: String((error && error.message) || error) }));
                return;
            }
            if (!ui || shown !== state.activeRow) return;
            ui.detail.innerHTML = '';
            const close = button(t('Close'), closeDetail);
            ui.detail.append(el('div', { class: 'dv-detail-head' }, el('h2', { text: t('Row {n}', { n: (sourceRowIndex(shown) + 1).toLocaleString('en-US') }) }), button(t('Copy row'), () => { void copyText(Fmt.toJsonRows(source.columns, [row]), t('Row copied')); }), close));
            const list = el('ul', { class: 'dv-tree', role: 'tree', 'aria-label': t('Row {n}', { n: sourceRowIndex(shown) + 1 }) });
            source.columns.forEach((col, i) => list.append(treeNode(col.name, row[i], col.hints, 0, i === state.activeCol ? col : null)));
            ui.detail.append(list);
            ui.detail.scrollTop = 0;
        }

        function closeDetail() {
            ui.detail.classList.add('hidden');
            ui.detail.innerHTML = '';
            scroller.focus();
            scheduleRender();
        }

        function isContainer(v) {
            return v !== null && typeof v === 'object' && !(v instanceof Date) && !(v instanceof Uint8Array) && !Fmt.isTimestamp(v);
        }

        /** One node of the detail tree: a value, or a collapsible group for a struct, list or map. */
        function treeNode(name, raw, hints, depth, focusColumn) {
            const value = depth === 0 && isContainer(raw) ? Fmt.toPlain(raw) : raw;
            const li = el('li', { role: 'treeitem', 'aria-expanded': isContainer(value) ? 'false' : undefined });
            if (isContainer(value) && depth < LIMITS.TREE_DEPTH) {
                const entries = value instanceof Map ? Array.from(value) : Array.isArray(value) ? value.map((v, i) => [i, v]) : Object.entries(value);
                const details = el('details', { class: 'dv-node' });
                if (focusColumn) details.open = true;
                const kind = Array.isArray(value) ? t('list of {n}', { n: entries.length }) : value instanceof Map ? t('map of {n}', { n: entries.length }) : t('struct of {n}', { n: entries.length });
                details.append(el('summary', null, el('span', { class: 'dv-key', text: String(name) }), el('span', { class: 'dv-meta', text: ' ' + kind })));
                details.addEventListener('toggle', () => li.setAttribute('aria-expanded', String(details.open)));
                const inner = el('ul', { role: 'group', class: 'dv-tree' });
                entries.slice(0, LIMITS.TREE_ITEMS).forEach(([k, v]) => inner.append(treeNode(k, Fmt.toPlain(v, depth + 1), hints, depth + 1, null)));
                if (entries.length > LIMITS.TREE_ITEMS) inner.append(el('li', { class: 'dv-meta', text: t('{n} more not shown', { n: entries.length - LIMITS.TREE_ITEMS }) }));
                details.append(inner);
                li.append(details);
                return li;
            }
            const f = Fmt.formatScalar(value, depth === 0 ? hints : {});
            const line = el('div', { class: 'dv-leaf' }, el('span', { class: 'dv-key', text: String(name) + ': ' }));
            appendLongText(line, f);
            line.append(button(t('Copy'), () => { void copyText(f.kind === 'null' ? '' : f.text, t('Value copied')); }, { class: 'dv-mini', 'aria-label': t('Copy value of {name}', { name: String(name) }) }));
            li.append(line);
            return li;
        }

        /** Strings are cut at LONG_TEXT_SHOWN characters with a control that shows more, up to LONG_TEXT_MAX. */
        function appendLongText(line, f) {
            const holder = el('span', { class: 'dv-value dv-k-' + f.kind });
            if (f.kind === 'null') { holder.append(el('span', { class: 'dv-null', text: 'null', 'aria-label': t('null') })); line.append(holder); return; }
            const full = f.text;
            const show = (n) => { holder.textContent = full.length > n ? full.slice(0, n) + '…' : full; };
            show(LONG_TEXT_SHOWN);
            line.append(holder);
            if (f.title) holder.title = f.title;
            if (full.length > LONG_TEXT_SHOWN) {
                const more = button(t('Show all ({n} characters)', { n: full.length.toLocaleString('en-US') }), () => {
                    show(LONG_TEXT_MAX);
                    more.remove();
                    if (full.length > LONG_TEXT_MAX) line.append(el('span', { class: 'dv-meta', text: ' ' + t('Cut at {n} characters.', { n: LONG_TEXT_MAX.toLocaleString('en-US') }) }));
                }, { class: 'dv-mini' });
                line.append(more);
            }
        }

        // ---------------------------------------------------------------- copy and export

        async function copyText(text, message) {
            try {
                if (win.navigator.clipboard && win.navigator.clipboard.writeText) await win.navigator.clipboard.writeText(text);
                else throw new Error('no clipboard');
            } catch {
                const area = el('textarea', { 'aria-hidden': 'true', tabindex: '-1', style: 'position:fixed;top:0;left:0;opacity:0' });
                area.value = text;
                doc.body.append(area);
                area.select();
                try { doc.execCommand('copy'); } finally { area.remove(); }
            }
            announce(message);
        }

        async function activeRowValues() {
            const row = await fullRow(state.activeRow);
            return row;
        }

        async function readActiveRow() {
            try { return await activeRowValues(); } catch (error) {
                announce(t('Could not read this row: {reason}', { reason: String((error && error.message) || error) }));
                return null;
            }
        }

        async function copyActiveCell() {
            const row = await readActiveRow();
            if (!row) return;
            const c = visible[state.activeCol];
            const f = Fmt.formatScalar(row[c], source.columns[c].hints);
            await copyText(f.kind === 'null' ? '' : f.text, t('Cell copied'));
        }

        async function copyActiveRow() {
            const row = await readActiveRow();
            if (!row) return;
            await copyText(Fmt.toJsonRows(source.columns, [row]), t('Row copied'));
        }

        async function exportRows(format) {
            const text = ui.exportRange.value.trim();
            let range;
            if (text) range = Fmt.parseRowRange(text, displayCount());
            else range = { start: state.first, end: Math.min(displayCount(), state.first + Math.ceil(viewHeight() / ROW_HEIGHT)) };
            if (!range) { announce(t('Enter rows like 5-20, within 1 to {n}.', { n: displayCount().toLocaleString('en-US') })); ui.exportRange.focus(); return; }
            if (range.error === 'cap') { announce(t('Export at most {n} rows at a time.', { n: LIMITS.EXPORT_ROWS.toLocaleString('en-US') })); ui.exportRange.focus(); return; }
            ui.csvBtn.disabled = ui.jsonBtn.disabled = true;
            announce(t('Preparing the export...'));
            try {
                const rows = [];
                for (let at = range.start; at < range.end; at += 2000) {
                    const slice = order ? order.slice(at, Math.min(range.end, at + 2000)).map((i) => materialised[i]) : await source.read(at, Math.min(range.end, at + 2000), source.columns.map((_, i) => i));
                    rows.push(...slice);
                }
                const content = format === 'csv' ? Fmt.toCsv(source.columns, rows) : Fmt.toJsonRows(source.columns, rows);
                const bytes = new win.TextEncoder().encode(content);
                // eslint-disable-next-line no-control-regex
                const base = ctx.fileData.name.replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '') || 'data';
                const name = base + '-rows-' + (range.start + 1) + '-' + range.end + '.' + format;
                const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
                ctx.postMessage({ type: 'exportFile', name, format, data: buffer }, [buffer]);
                announce(t('Choose where to save {name}', { name }));
            } catch (error) {
                announce(t('Export failed: {message}', { message: String((error && error.message) || error) }));
            } finally {
                ui.csvBtn.disabled = ui.jsonBtn.disabled = false;
            }
        }

        function onHostMessage(event) {
            const message = event.data;
            if (!message || typeof message !== 'object') return;
            if (message.type === 'exportSaved') announce(t('Saved {name}', { name: String(message.name || '') }));
            else if (message.type === 'exportCancelled') announce(t('Export cancelled.'));
        }

        // ---------------------------------------------------------------- state and teardown

        function applyState(saved) {
            if (!saved || typeof saved !== 'object') return;
            const row = Number.isSafeInteger(saved.row) ? Math.max(0, Math.min(saved.row, displayCount() - 1)) : 0;
            const col = Number.isSafeInteger(saved.col) ? Math.max(0, Math.min(saved.col, visible.length - 1)) : 0;
            state.activeRow = row;
            state.activeCol = col;
            scroller.scrollTop = Fmt.scrollForFirstRow(Number.isSafeInteger(saved.first) ? saved.first : row, rowCount, viewHeight());
        }

        function destroy() {
            fetchToken++;
            profileToken++;
            if (tableEdit) tableEdit.destroy();
            tableEdit = null;
            profileDone = false;
            wantedRange = null;
            listeners.forEach(([target, type, handler, options]) => target.removeEventListener(type, handler, options));
            listeners = [];
            if (resizeObserver) resizeObserver.disconnect();
            resizeObserver = null;
            if (source) source.destroy();
            source = null;
            cache = null;
            loaded.clear();
            materialised = null;
            order = null;
            sortState = null;
            filterText = '';
            pool = [];
            ui = null;
            scroller = null;
            state = { first: 0, activeRow: 0, activeCol: 0 };
            if (host) host.innerHTML = '';
        }

        return {
            render, destroy,
            captureState: () => (source ? { first: state.first, row: state.activeRow, col: state.activeCol } : null),
            restoreState: (saved) => { if (source && scroller) applyState(saved); else pending = saved; },
        };
    }

    /** Registers the data viewer. `getWin` returns the page's global object, looked up when first needed. */
    function registerWith(registry, getWin) {
        let view = null;
        const get = (ctx) => {
            if (!view) view = createDataView(ctx, getWin());
            return view;
        };
        return registry.register({
            id: 'data',
            extensions: ['parquet', 'parq', 'pq', 'arrow', 'feather', 'arrows', 'avro', 'jsonl', 'ndjson'],
            kinds: ['parquet', 'arrow', 'avro', 'jsonl'],
            paneId: 'data-viewer',
            detect: (ctx) => {
                const data = ctx.fileData;
                const ext = String(data.ext || '').toLowerCase();
                if (!data.bytes) return Fmt.FORMAT_BY_EXTENSION[ext] || null;
                const sniffed = Fmt.sniffData(data.bytes, ext);
                return sniffed || Fmt.FORMAT_BY_EXTENSION[ext] || null;
            },
            // JSON Lines is plain text, so the shell asks the viewers about text files it cannot place by content.
            detectText: (ctx) => (JSONL_EXTENSIONS.includes(String(ctx.fileData.ext || '').toLowerCase()) ? 'jsonl' : null),
            render: (ctx) => get(ctx).render(),
            destroy: () => view && view.destroy(),
            captureState: () => (view ? view.captureState() : null),
            restoreState: (state) => view && view.restoreState(state),
        });
    }

    return { createDataView, registerWith };
});
