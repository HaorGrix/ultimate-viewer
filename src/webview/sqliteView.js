/* SQLite database viewer (read-only, offline). The database is opened by sql.js (WebAssembly) inside a Worker built
 * from a Blob, so a hostile query can be stopped by ending the worker and the page never freezes. Opened with
 * PRAGMA query_only=ON; the SQL box accepts one SELECT, WITH, VALUES, EXPLAIN or read-only PRAGMA statement.
 * sql.js and its .wasm are fetched from the extension folder on the first database only (see render()).
 * Loaded as a classic script (window.UVSqliteView) and in Node tests through module.exports. */
(function (root, factory) {
    const scriptUrl = typeof document !== 'undefined' && document.currentScript ? document.currentScript.src : '';
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('./sqliteCore.js'), require('./sqliteGrid.js'), '');
    } else {
        root.UVSqliteView = factory(root.UVSqliteCore, root.UVSqliteGrid, scriptUrl);
        if (root.UVRegistry) root.UVSqliteView.registerWith(root.UVRegistry, () => root);
    }
})(typeof self !== 'undefined' ? self : this, function (core, gridLib, scriptUrl) {
    'use strict';

    const MAX_LISTED = 1000;
    const BACKGROUND_COUNT_TABLES = 200;
    const OPEN_TIME_LIMIT_MS = 120000;
    const EXTENSIONS = ['db', 'sqlite', 'sqlite3', 'db3', 's3db', 'sl3', 'gpkg', 'sdb'];

    class QueryError extends Error {
        constructor(kind, message) {
            super(message);
            this.kind = kind;
        }
    }

    /** The files the worker is built from, next to this script. */
    function assetUrls(url) {
        const base = String(url || '').split('?')[0].replace(/[^/]*$/, '');
        return {
            lib: base + 'libs/sql-wasm-browser.js',
            wasm: base + 'libs/sqljs/sql-wasm-browser.wasm',
            core: base + 'sqliteCore.js',
            edit: base + 'sqliteEdit.js',
            worker: base + 'sqliteWorker.js',
        };
    }

    /**
     * Talks to the database worker. Requests run one at a time. A request that runs past its time limit, or is cancelled,
     * ends the worker; the next request starts a new one and opens the database again from the page's copy of the bytes.
     * @param {{ win: object, bytes: Uint8Array, urls: { lib: string, wasm: string, core: string, edit: string, worker: string } }} deps
     */
    function createClient(deps) {
        const { win, urls } = deps;
        let bytes = deps.bytes;
        let assets = null;
        let worker = null;
        let workerUrl = null;
        let sequence = 0;
        let chain = Promise.resolve();
        let current = false;
        let userPending = 0;
        let closed = false;
        const waiting = new Map();

        const fetchChecked = async (url) => {
            const response = await win.fetch(url);
            if (!response.ok) throw new Error('Could not load ' + url.split('/').pop());
            return response;
        };

        function loadAssets() {
            if (!assets) {
                assets = Promise.all([
                    fetchChecked(urls.lib).then((r) => r.text()),
                    fetchChecked(urls.core).then((r) => r.text()),
                    fetchChecked(urls.edit).then((r) => r.text()),
                    fetchChecked(urls.worker).then((r) => r.text()),
                    fetchChecked(urls.wasm).then((r) => r.arrayBuffer()),
                ]).then(([lib, coreText, editText, workerText, wasm]) => ({ source: [lib, coreText, editText, workerText].join('\n;\n'), wasm }));
                assets.catch(() => { assets = null; });
            }
            return assets;
        }

        function failAll(error) {
            for (const entry of waiting.values()) entry.reject(error);
            waiting.clear();
        }

        function kill() {
            if (worker) worker.terminate();
            worker = null;
            if (workerUrl) win.URL.revokeObjectURL(workerUrl);
            workerUrl = null;
        }

        function post(op, payload, transfer) {
            return new Promise((resolve, reject) => {
                const id = ++sequence;
                waiting.set(id, { resolve, reject });
                worker.postMessage({ id, op, payload }, transfer || []);
            });
        }

        async function ensureWorker() {
            if (worker) return;
            const { source, wasm } = await loadAssets();
            workerUrl = win.URL.createObjectURL(new win.Blob([source], { type: 'text/javascript' }));
            worker = new win.Worker(workerUrl);
            worker.onmessage = (event) => {
                const entry = waiting.get(event.data.id);
                if (!entry) return;
                waiting.delete(event.data.id);
                if (event.data.ok) entry.resolve(event.data.result);
                else entry.reject(new QueryError('database', event.data.error));
            };
            worker.onerror = (event) => {
                failAll(new QueryError('crashed', event.message || 'The database worker stopped'));
                kill();
            };
            const copy = bytes.slice();
            const wasmCopy = wasm.slice(0);
            try {
                await withTimeout(post('open', { bytes: copy, wasm: wasmCopy }, [copy.buffer, wasmCopy]), OPEN_TIME_LIMIT_MS);
            } catch (error) {
                failAll(error);
                kill();
                throw error;
            }
        }

        /** Rejects with a timeout error, and ends the worker, when the promise does not settle in time. */
        function withTimeout(promise, ms) {
            return new Promise((resolve, reject) => {
                const timer = win.setTimeout(() => {
                    failAll(new QueryError('timeout', 'timeout'));
                    kill();
                }, ms);
                current = true;
                promise.then(
                    (value) => { win.clearTimeout(timer); current = false; resolve(value); },
                    (error) => { win.clearTimeout(timer); current = false; reject(error); },
                );
            });
        }

        /**
         * Runs one request. `timeoutMs` bounds the statement itself; `background` marks low-priority work (row counts).
         */
        function call(op, payload, options) {
            const opts = options || {};
            if (closed) return Promise.reject(new QueryError('closed', 'closed'));
            if (!opts.background) userPending += 1;
            const task = async () => {
                try {
                    if (closed) throw new QueryError('closed', 'closed');
                    await ensureWorker();
                    return await withTimeout(post(op, payload), opts.timeoutMs || core.DEFAULT_TIME_LIMIT_MS);
                } finally {
                    if (!opts.background) userPending -= 1;
                }
            };
            const run = chain.then(task, task);
            chain = run.catch(() => undefined);
            return run;
        }

        return {
            call,
            /** Ends the running request, if any. */
            cancel() {
                if (!current) return;
                failAll(new QueryError('cancelled', 'cancelled'));
                kill();
            },
            userPending: () => userPending,
            /** After edits are applied: a restarted worker must open the edited database, not the original bytes. */
            replaceBytes(next) { bytes = next; },
            /** Starts the worker and opens the database, so a bad file is reported before the viewer is shown. */
            start() {
                const run = chain.then(ensureWorker, ensureWorker);
                chain = run.catch(() => undefined);
                return run;
            },
            destroy() {
                closed = true;
                failAll(new QueryError('closed', 'closed'));
                kill();
            },
        };
    }

    /** Builds one DOM element: `h('div', { class: 'x', 'aria-label': 'y' }, 'text', childNode)`. Strings are inserted as text. */
    function h(doc, tag, props, ...children) {
        const node = doc.createElement(tag);
        for (const [name, value] of Object.entries(props || {})) {
            if (value === undefined || value === null || value === false) continue;
            if (name === 'class') node.className = value;
            else if (name === 'text') node.textContent = value;
            else node.setAttribute(name, value === true ? '' : String(value));
        }
        for (const child of children) if (child !== null && child !== undefined) node.append(child);
        return node;
    }

    /** The viewer, bound to the shared viewer context (see registry.js). `win` is the page's global object. */
    function createSqliteView(ctx, win) {
        const doc = win.document;
        const t = ctx.t;
        const fileData = ctx.fileData;
        const baseName = fileData.name.replace(/\.[^.]+$/, '');
        const pane = doc.getElementById('sqlite-viewer');
        const state = {
            objects: [], selected: null, tab: 'data', page: 1, pageSize: core.DEFAULT_PAGE_SIZE, sort: null, filter: '',
            total: null, dataToken: 0, lastSql: '', running: false,
        };
        let client = null;
        let ui = null;
        let dataGrid = null;
        let sqlGrid = null;
        let imageUrl = null;
        let filterTimer = 0;
        let runTimer = 0;
        let detail = null;
        let editUi = null;
        let rowids = null;
        let currentBytes = null;
        let destroyed = false;
        const counts = new Map();

        const timeLimit = () => Number(ui.limit.value) || core.DEFAULT_TIME_LIMIT_MS;
        const num = (n) => Number(n).toLocaleString('en-US');

        function announce(message) {
            ui.status.textContent = '';
            win.setTimeout(() => { if (!destroyed) ui.status.textContent = message; }, 30);
        }

        /** A message for a failed request: the time limit, a cancel, or the database's own words. */
        function describeError(error) {
            if (error && error.kind === 'timeout') return t('Stopped after {n} seconds. The query took too long. Add a LIMIT, or choose a longer time limit.', { n: timeLimit() / 1000 });
            if (error && error.kind === 'cancelled') return t('Cancelled.');
            if (error && error.kind === 'crashed') return t('The database engine stopped. Try again.');
            return String((error && error.message) || error);
        }

        // ------------------------------------------------------------------ sidebar

        function renderObjects() {
            const needle = ui.objectFilter.value.trim().toLowerCase();
            ui.objects.textContent = '';
            const groups = [['table', t('Tables')], ['view', t('Views')], ['index', t('Indexes')]];
            let listed = 0;
            let hidden = 0;
            for (const [type, title] of groups) {
                const all = state.objects.filter((o) => o.type === type && (!needle || o.name.toLowerCase().includes(needle)));
                if (all.length === 0) continue;
                const heading = h(doc, 'h3', { class: 'sq-group', text: title + ' (' + num(all.length) + ')' });
                const list = h(doc, 'ul', { class: 'sq-list', 'aria-label': title });
                for (const object of all) {
                    if (listed >= MAX_LISTED) { hidden += 1; continue; }
                    listed += 1;
                    const selected = state.selected && state.selected.name === object.name && state.selected.type === object.type;
                    const countText = counts.has(object.name) && object.type !== 'index' ? core.formatCount(counts.get(object.name)) : '';
                    const button = h(doc, 'button', { type: 'button', class: 'sq-item' + (selected ? ' active' : ''), 'aria-current': selected ? 'true' : null, 'data-name': object.name, 'data-type': object.type },
                        h(doc, 'span', { class: 'sq-item-name', text: object.name }),
                        countText ? h(doc, 'span', { class: 'sq-count', text: countText }) : null);
                    button.addEventListener('click', () => selectObject(object));
                    list.appendChild(h(doc, 'li', {}, button));
                }
                ui.objects.append(heading, list);
            }
            if (state.objects.length === 0) ui.objects.appendChild(h(doc, 'p', { class: 'sq-empty', text: t('This database has no tables.') }));
            else if (listed === 0) ui.objects.appendChild(h(doc, 'p', { class: 'sq-empty', text: t('No objects match.') }));
            if (hidden > 0) ui.objects.appendChild(h(doc, 'p', { class: 'sq-empty', text: t('Showing the first {n} objects. Type to search.', { n: num(MAX_LISTED) }) }));
        }

        async function countInBackground() {
            const tables = state.objects.filter((o) => o.type === 'table').slice(0, BACKGROUND_COUNT_TABLES);
            for (const table of tables) {
                while (!destroyed && client.userPending() > 0) await new Promise((r) => win.setTimeout(r, 100));
                if (destroyed) return;
                if (counts.has(table.name)) continue;
                try {
                    counts.set(table.name, await client.call('count', { table: table.name }, { background: true, timeoutMs: core.COUNT_TIME_LIMIT_MS }));
                    if (!ui.objectFilter.matches(':focus')) renderObjects();
                    else updateCountBadge(table.name);
                } catch (error) {
                    if (error && error.kind === 'closed') return;
                }
            }
        }

        function updateCountBadge(name) {
            const button = Array.from(ui.objects.querySelectorAll('.sq-item')).find((b) => b.getAttribute('data-name') === name && b.getAttribute('data-type') !== 'index');
            if (!button) return;
            let badge = button.querySelector('.sq-count');
            if (!badge) { badge = h(doc, 'span', { class: 'sq-count' }); button.appendChild(badge); }
            badge.textContent = core.formatCount(counts.get(name));
        }

        // ------------------------------------------------------------------ tabs

        function showTab(name) {
            state.tab = name;
            for (const [key, tab] of Object.entries(ui.tabs)) {
                const on = key === name;
                tab.setAttribute('aria-selected', on ? 'true' : 'false');
                tab.setAttribute('tabindex', on ? '0' : '-1');
                ui.panels[key].classList.toggle('hidden', !on);
            }
            closeDetail();
            if (name === 'data') return loadData();
            if (name === 'schema') void loadSchema();
            if (name === 'info') void loadInfo();
            return undefined;
        }

        // ------------------------------------------------------------------ info tab

        /** One read-only pragma, answered as its first value. */
        async function readPragma(name) {
            return win.UVSqliteInfo.firstValue(await client.call('sql', { sql: 'PRAGMA ' + name }, { timeoutMs: timeLimit() }));
        }

        async function loadInfo() {
            win.UVSkew.need(win, ['UVSqliteInfo']);
            const I = win.UVSqliteInfo;
            ui.info.textContent = '';
            ui.info.appendChild(h(doc, 'p', { class: 'sq-empty', text: t('Loading...') }));
            const answers = {};
            try {
                for (const name of I.INFO_PRAGMAS) answers[name] = await readPragma(name);
            } catch (error) {
                if (destroyed) return;
                ui.info.textContent = '';
                ui.info.appendChild(h(doc, 'p', { class: 'sq-error', role: 'alert', text: describeError(error) }));
                return;
            }
            if (destroyed) return;
            const rows = I.infoRows(answers, core.formatBytes).map((r) => [t(r.label), r.value]);
            ui.info.textContent = '';
            ui.info.appendChild(simpleTable(t('Database information'), [t('Setting'), t('Value')], rows));
            const result = h(doc, 'div', { class: 'sq-integrity', role: 'status' });
            const check = h(doc, 'button', { type: 'button', class: 'tb-btn', id: 'sq-integrity', text: t('Run integrity check') });
            check.addEventListener('click', async () => {
                check.disabled = true;
                result.textContent = t('Checking...');
                try {
                    const summary = I.integritySummary(await client.call('sql', { sql: 'PRAGMA integrity_check' }, { timeoutMs: timeLimit() }));
                    if (destroyed) return;
                    result.textContent = '';
                    if (summary.ok) {
                        result.appendChild(h(doc, 'p', { text: t('The integrity check found no problems.') }));
                    } else {
                        result.appendChild(h(doc, 'p', { class: 'sq-error', text: t('The integrity check found problems:') }));
                        result.appendChild(h(doc, 'ul', {}, ...summary.problems.map((m) => h(doc, 'li', { text: m }))));
                        if (summary.more) result.appendChild(h(doc, 'p', { class: 'sq-note', text: t('There are more problems than are listed here.') }));
                    }
                } catch (error) {
                    if (!destroyed) result.textContent = describeError(error);
                } finally {
                    check.disabled = false;
                }
            });
            ui.info.append(check, result);
            announce(t('Database information loaded.'));
        }

        function selectObject(object) {
            if (editUi && editUi.hasPending() && object.name !== editUi.pendingTable()) {
                announce(t('Apply or discard the pending changes in {table} first.', { table: editUi.pendingTable() }));
                return;
            }
            if (state.selected && state.selected.name === object.name && state.selected.type === object.type) return;
            state.selected = object;
            state.page = 1;
            state.sort = null;
            state.filter = '';
            state.total = null;
            ui.filter.value = '';
            renderObjects();
            const isIndex = object.type === 'index';
            ui.tabs.data.disabled = isIndex;
            if (isIndex && state.tab === 'data') showTab('schema');
            else if (state.tab === 'data') void loadData();
            else if (state.tab === 'schema') void loadSchema();
        }

        // ------------------------------------------------------------------ data tab

        function pagerText(rowsOnPage) {
            if (rowsOnPage === 0) return state.filter ? t('No rows match the filter.') : t('This table is empty.');
            const from = core.offsetFor(state.page, state.pageSize) + 1;
            const to = from + rowsOnPage - 1;
            if (state.total) return t('Rows {from} to {to} of {total}', { from: num(from), to: num(to), total: core.formatCount(state.total) });
            return t('Rows {from} to {to}', { from: num(from), to: num(to) });
        }

        /** A disabled button says why, so keyboard and screen reader users are not left guessing. */
        function syncReasons() {
            const reasons = [[ui.prev, t('You are on the first page.')], [ui.next, t('There are no more rows after this page.')], [ui.exportData, t('There are no rows to export.')], [ui.exportSql, t('Run a query that returns rows first.')]];
            for (const [button, reason] of reasons) {
                if (!button) continue;
                if (button.disabled) button.setAttribute('title', reason); else button.removeAttribute('title');
            }
        }

        function updatePager(rowsOnPage) {
            ui.range.textContent = pagerText(rowsOnPage);
            const pages = state.total ? core.pageCount(state.total.n, state.pageSize) : null;
            ui.prev.disabled = state.page <= 1;
            syncReasons();
            ui.next.disabled = pages !== null ? state.page >= pages && !state.total.capped : rowsOnPage < state.pageSize;
            syncReasons();
        }

        function showDataError(message) {
            ui.dataNote.textContent = message;
            ui.dataNote.classList.remove('hidden');
        }

        async function loadData() {
            const object = state.selected;
            if (!object || object.type === 'index') return;
            const token = ++state.dataToken;
            ui.dataNote.classList.add('hidden');
            ui.dataBusy.classList.remove('hidden');
            ui.exportData.disabled = true;
            syncReasons();
            const request = { table: object.name, sort: state.sort, filter: state.filter, limit: state.pageSize, offset: core.offsetFor(state.page, state.pageSize), withRowid: Boolean(editUi && editUi.isOn()) };
            let result;
            try {
                result = await client.call('page', request, { timeoutMs: timeLimit() });
            } catch (error) {
                if (token !== state.dataToken || destroyed) return;
                ui.dataBusy.classList.add('hidden');
                dataGrid.setData({ columns: [], rows: [], startNumber: 1 });
                ui.range.textContent = '';
                ui.prev.disabled = true;
                syncReasons();
                ui.next.disabled = true;
                syncReasons();
                showDataError(describeError(error));
                announce(describeError(error));
                return;
            }
            if (token !== state.dataToken || destroyed) return;
            rowids = result.rowids || null;
            ui.dataBusy.classList.add('hidden');
            const sortIndex = state.sort ? result.columns.indexOf(state.sort.column) : -1;
            dataGrid.setData({ columns: result.columns, rows: result.rows, startNumber: core.offsetFor(state.page, state.pageSize) + 1, totalRows: state.total ? state.total.n : -1, sort: sortIndex >= 0 ? { column: sortIndex, dir: state.sort.dir } : null });
            if (result.columnCount > result.columns.length) showDataError(t('Showing the first {n} of {total} columns. Use the SQL tab to see the rest.', { n: result.columns.length, total: num(result.columnCount) }));
            ui.exportData.disabled = result.rows.length === 0;
            syncReasons();
            updatePager(result.rows.length);
            announce(pagerText(result.rows.length));
            void loadCount(object, token);
            if (editUi) void editUi.refresh();
        }

        async function loadCount(object, token) {
            try {
                const total = await client.call('count', { table: object.name, filter: state.filter }, { timeoutMs: core.COUNT_TIME_LIMIT_MS });
                if (token !== state.dataToken || destroyed) return;
                state.total = total;
                if (!state.filter) { counts.set(object.name, total); updateCountBadge(object.name); }
                dataGrid.setTotalRows(total.n);
                updatePager(dataGrid.getRowCount());
            } catch (error) {
                if (error && error.kind === 'closed') return;
                if (token === state.dataToken) updatePager(dataGrid.getRowCount());
            }
        }

        function changePage(delta) {
            const target = state.page + delta;
            if (target < 1) return;
            state.page = target;
            void loadData();
        }

        function cycleSort(columnIndex) {
            const name = dataGrid.getColumns()[columnIndex];
            if (name === undefined) return;
            if (!state.sort || state.sort.column !== name) state.sort = { column: name, dir: 'asc' };
            else if (state.sort.dir === 'asc') state.sort = { column: name, dir: 'desc' };
            else state.sort = null;
            state.page = 1;
            announce(state.sort ? t(state.sort.dir === 'asc' ? 'Sorted by {name}, ascending' : 'Sorted by {name}, descending', { name }) : t('Sorting cleared'));
            void loadData();
        }

        function onFilterInput() {
            win.clearTimeout(filterTimer);
            filterTimer = win.setTimeout(applyFilter, 350);
        }

        function applyFilter() {
            win.clearTimeout(filterTimer);
            const text = ui.filter.value;
            if (text === state.filter) return;
            state.filter = text;
            state.page = 1;
            state.total = null;
            void loadData();
        }

        // ------------------------------------------------------------------ schema tab

        function simpleTable(caption, headers, body) {
            const table = h(doc, 'table', { class: 'sq-table' }, h(doc, 'caption', { text: caption }));
            table.appendChild(h(doc, 'thead', {}, h(doc, 'tr', {}, ...headers.map((x) => h(doc, 'th', { scope: 'col', text: x })))));
            table.appendChild(h(doc, 'tbody', {}, ...body.map((row) => h(doc, 'tr', {}, ...row.map((cell) => h(doc, 'td', { text: cell === null || cell === undefined ? '' : String(cell) }))))));
            return table;
        }

        async function loadSchema() {
            const object = state.selected;
            ui.schema.textContent = '';
            if (!object) return;
            ui.schema.appendChild(h(doc, 'p', { class: 'sq-empty', text: t('Loading...') }));
            let info;
            try {
                info = await client.call('objectInfo', { name: object.name }, { timeoutMs: timeLimit() });
            } catch (error) {
                if (destroyed) return;
                ui.schema.textContent = '';
                ui.schema.appendChild(h(doc, 'p', { class: 'sq-error', role: 'alert', text: describeError(error) }));
                return;
            }
            if (destroyed || state.selected !== object || state.tab !== 'schema') return;
            const typeLabel = { table: t('Table'), view: t('View'), index: t('Index') }[info.type] || info.type;
            ui.schema.textContent = '';
            ui.schema.appendChild(h(doc, 'h2', { class: 'sq-schema-title', text: typeLabel + ': ' + info.name }));
            if (info.type === 'index') ui.schema.appendChild(h(doc, 'p', { text: t('On table {table}.', { table: info.tbl }) + (info.unique ? ' ' + t('Unique.') : '') }));
            ui.schema.appendChild(h(doc, 'h3', { text: t('Definition') }));
            ui.schema.appendChild(info.sql === null
                ? h(doc, 'p', { class: 'sq-empty', text: t('The database keeps no definition for this object (it was created automatically).') })
                : h(doc, 'pre', { class: 'sq-sql', tabindex: '0', 'aria-label': t('Definition') }, info.sql));
            if (info.columns.length) {
                const rows = info.columns.map((c) => info.type === 'index' ? [c.name] : [c.name, c.type || '', c.not_null ? t('Yes') : '', c.dflt_value === null || c.dflt_value === undefined ? '' : c.dflt_value, c.pk ? t('Yes') + (c.pk > 1 ? ' (' + c.pk + ')' : '') : '']);
                ui.schema.appendChild(simpleTable(t('Columns'), info.type === 'index' ? [t('Name')] : [t('Name'), t('Type'), t('Not null'), t('Default'), t('Primary key')], rows));
            }
            if (info.foreignKeys.length) {
                ui.schema.appendChild(simpleTable(t('Foreign keys'), [t('Column'), t('References'), t('On update'), t('On delete')], info.foreignKeys.map((f) => [f.src, f.ref + (f.dst ? ' (' + f.dst + ')' : ''), f.on_update, f.on_delete])));
            }
            if (info.indexes.length) {
                ui.schema.appendChild(simpleTable(t('Indexes'), [t('Name'), t('Unique'), t('Columns')], info.indexes.map((ix) => [ix.name, ix.unique ? t('Yes') : '', ix.columns.join(', ')])));
            }
            announce(typeLabel + ': ' + info.name);
        }

        // ------------------------------------------------------------------ SQL tab

        function setSqlMessage(message, isError) {
            ui.sqlMessage.textContent = message;
            ui.sqlMessage.classList.toggle('sq-error', Boolean(isError));
            ui.sqlMessage.setAttribute('role', isError ? 'alert' : 'status');
        }

        function setRunning(on) {
            state.running = on;
            ui.run.disabled = on;
            ui.cancel.classList.toggle('hidden', !on);
            ui.sqlBusy.classList.toggle('hidden', !on);
            ui.sqlInput.setAttribute('aria-busy', on ? 'true' : 'false');
            win.clearInterval(runTimer);
            if (on) {
                const started = Date.now();
                const tick = () => setSqlMessage(t('Running... {n} s', { n: Math.floor((Date.now() - started) / 1000) }), false);
                tick();
                runTimer = win.setInterval(tick, 500);
            }
        }

        async function runSql() {
            if (state.running) return;
            const sql = ui.sqlInput.value;
            const verdict = core.classifyStatement(sql);
            if (!verdict.ok) {
                setSqlMessage(t(core.REASONS[verdict.code], verdict.vars), true);
                announce(t(core.REASONS[verdict.code], verdict.vars));
                return;
            }
            setRunning(true);
            ui.exportSql.disabled = true;
            syncReasons();
            try {
                const result = await client.call('sql', { sql }, { timeoutMs: timeLimit() });
                if (destroyed) return;
                setRunning(false);
                state.lastSql = sql;
                sqlGrid.setData({ columns: result.columns, rows: result.rows, startNumber: 1, totalRows: result.truncated ? -1 : result.rows.length });
                ui.exportSql.disabled = false;
                syncReasons();
                let message = t('{n} rows in {ms} ms', { n: num(result.rows.length), ms: num(result.elapsedMs) });
                if (result.truncated) message += '. ' + t('Showing the first {n} rows; the query has more.', { n: num(result.rows.length) });
                if (result.columnCount > result.columns.length) message += ' ' + t('Showing the first {n} of {total} columns.', { n: result.columns.length, total: num(result.columnCount) });
                setSqlMessage(message, false);
                announce(message);
            } catch (error) {
                if (destroyed) return;
                setRunning(false);
                setSqlMessage(describeError(error), true);
                announce(describeError(error));
            }
        }

        // ------------------------------------------------------------------ cell detail, copy, export

        function releaseImage() {
            if (imageUrl) win.URL.revokeObjectURL(imageUrl);
            imageUrl = null;
        }

        function closeDetail() {
            releaseImage();
            detail = null;
            ui.detail.classList.add('hidden');
        }

        function openDetail(grid, row, column) {
            const cell = grid.getCell(row, column);
            const name = grid.getColumns()[column];
            detail = { grid, row, column };
            releaseImage();
            ui.detailTitle.textContent = t('Row {row}, column {name}', { row: num(row + 1), name });
            ui.detailBody.textContent = '';
            if (cell === null) {
                ui.detailBody.appendChild(h(doc, 'p', { class: 'sq-null-note', text: 'NULL' }));
            } else if (typeof cell === 'number') {
                ui.detailBody.appendChild(h(doc, 'pre', { class: 'sq-value', tabindex: '0', 'aria-label': t('Cell value'), text: String(cell) }));
            } else if (typeof cell === 'string' || cell.t === 'text' || cell.t === 'big') {
                const text = typeof cell === 'string' ? cell : cell.s;
                const complete = typeof cell === 'string' || cell.t === 'big' || cell.s.length === cell.n;
                win.UVSkew.need(win, ['UVSqliteInfo']);
                const formatted = complete ? win.UVSqliteInfo.prettyJson(text) : null;
                const value = h(doc, 'pre', { class: 'sq-value', tabindex: '0', 'aria-label': formatted ? t('Cell value as formatted JSON') : t('Cell value'), text: formatted || text });
                if (formatted) {
                    const toggle = h(doc, 'button', { type: 'button', class: 'tb-btn', id: 'sq-json-toggle', 'aria-pressed': 'true', text: t('Show raw text') });
                    toggle.addEventListener('click', () => {
                        const raw = toggle.getAttribute('aria-pressed') === 'true';
                        toggle.setAttribute('aria-pressed', raw ? 'false' : 'true');
                        toggle.textContent = raw ? t('Show formatted JSON') : t('Show raw text');
                        value.textContent = raw ? text : formatted;
                    });
                    ui.detailBody.appendChild(toggle);
                }
                ui.detailBody.appendChild(value);
                if (cell.t === 'text') ui.detailBody.appendChild(h(doc, 'p', { class: 'sq-note', text: t('Showing the first {n} of {total} characters.', { n: num(cell.s.length), total: num(cell.n) }) }));
            } else if (cell.t === 'blob') {
                ui.detailBody.appendChild(h(doc, 'p', { text: t('BLOB, {size}', { size: core.formatBytes(cell.n) }) + (cell.img ? ' (' + cell.img + ')' : '') }));
                if (cell.img && cell.data) {
                    imageUrl = win.URL.createObjectURL(new win.Blob([cell.data], { type: cell.img }));
                    ui.detailBody.appendChild(h(doc, 'img', { class: 'sq-image', src: imageUrl, alt: t('Image stored in {name}', { name }) }));
                } else if (cell.img) {
                    ui.detailBody.appendChild(h(doc, 'p', { class: 'sq-note', text: t('The image is larger than {size}, so it is not drawn.', { size: core.formatBytes(core.IMAGE_MAX_BYTES) }) }));
                }
                ui.detailBody.appendChild(h(doc, 'pre', { class: 'sq-value', tabindex: '0', 'aria-label': t('Hexadecimal preview'), text: core.hexDump(cell.head) }));
                if (cell.n > cell.head.length) ui.detailBody.appendChild(h(doc, 'p', { class: 'sq-note', text: t('Showing the first {n} bytes.', { n: num(cell.head.length) }) }));
            }
            ui.detail.classList.remove('hidden');
            announce(ui.detailTitle.textContent);
        }

        async function copyText(text) {
            try {
                if (win.navigator.clipboard && win.navigator.clipboard.writeText) {
                    await win.navigator.clipboard.writeText(text);
                    return true;
                }
            } catch (error) {
                console.warn('Clipboard API refused the copy:', error);
            }
            const area = h(doc, 'textarea', { class: 'sq-offscreen', 'aria-hidden': 'true', tabindex: '-1' });
            area.value = text;
            doc.body.appendChild(area);
            area.select();
            try { return doc.execCommand('copy'); } finally { area.remove(); }
        }

        async function copyFrom(grid, kind, row, column) {
            const text = kind === 'row'
                ? Array.from({ length: grid.getColumns().length }, (_, c) => core.cellCopyText(grid.getCell(row, c))).join('\t')
                : core.cellCopyText(grid.getCell(row, column));
            const done = await copyText(text);
            announce(done ? (kind === 'row' ? t('Row copied') : t('Cell copied')) : t('Could not copy'));
        }

        async function exportCsv(source) {
            const label = source === 'table' ? state.selected.name : 'query';
            const request = source === 'table' ? { source, table: state.selected.name, sort: state.sort, filter: state.filter } : { source, sql: state.lastSql };
            announce(t('Building the CSV file...'));
            let result;
            try {
                result = await client.call('exportCsv', request, { timeoutMs: Math.max(timeLimit(), 30000) });
            } catch (error) {
                if (!destroyed) announce(describeError(error));
                if (!destroyed && source === 'sql') setSqlMessage(describeError(error), true);
                if (!destroyed && source === 'table') showDataError(describeError(error));
                return;
            }
            const name = core.exportFileName(baseName + '-' + label, 'csv');
            const buffer = result.bytes.buffer.slice(result.bytes.byteOffset, result.bytes.byteOffset + result.bytes.byteLength);
            ctx.postMessage({ type: 'exportFile', name, format: 'csv', data: buffer });
            announce(t('Choose where to save {name}', { name }) + (result.truncated ? '. ' + t('The file holds the first {n} rows.', { n: num(result.rows) }) : ''));
        }

        function onHostMessage(event) {
            const message = event.data;
            if (!message || typeof message.type !== 'string') return;
            if (message.type === 'exportSaved') announce(t('Saved {name}', { name: String(message.name || '') }));
            else if (message.type === 'exportCancelled') announce(t('Export cancelled.'));
        }

        // ------------------------------------------------------------------ construction

        function build() {
            const sideTitle = h(doc, 'label', { class: 'sq-side-title', for: 'sq-object-filter', text: t('Objects') });
            const objectFilter = h(doc, 'input', { id: 'sq-object-filter', class: 'tb-input', type: 'search', placeholder: t('Search objects'), autocomplete: 'off' });
            const objects = h(doc, 'div', { class: 'sq-objects' });
            const side = h(doc, 'nav', { class: 'sq-side', 'aria-label': t('Database objects') }, sideTitle, objectFilter, objects);

            const tabNames = [['data', t('Data')], ['schema', t('Schema')], ['sql', t('SQL')], ['info', t('Info')]];
            const tabs = {};
            const tabList = h(doc, 'div', { class: 'sq-tabs', role: 'tablist', 'aria-label': t('Views of the database') });
            for (const [key, label] of tabNames) {
                tabs[key] = h(doc, 'button', { type: 'button', class: 'tb-btn sq-tab', role: 'tab', id: 'sq-tab-' + key, 'aria-controls': 'sq-panel-' + key, 'aria-selected': key === 'data' ? 'true' : 'false', tabindex: key === 'data' ? '0' : '-1', text: label });
                tabList.appendChild(tabs[key]);
            }
            const limit = h(doc, 'select', { id: 'sq-limit', class: 'tb-select' });
            for (const ms of core.TIME_LIMITS_MS) limit.appendChild(h(doc, 'option', { value: String(ms), text: t('{n} seconds', { n: ms / 1000 }), selected: ms === core.DEFAULT_TIME_LIMIT_MS ? true : null }));
            const limitBox = h(doc, 'span', { class: 'sq-limit' }, h(doc, 'label', { for: 'sq-limit', text: t('Time limit') }), limit);
            const top = h(doc, 'div', { class: 'sq-top' }, tabList, limitBox);

            // Data panel
            const filter = h(doc, 'input', { id: 'sq-filter', class: 'tb-input', type: 'search', placeholder: t('Filter rows'), autocomplete: 'off' });
            const prev = h(doc, 'button', { type: 'button', class: 'tb-btn', id: 'sq-prev', text: t('Previous page') });
            const next = h(doc, 'button', { type: 'button', class: 'tb-btn', id: 'sq-next', text: t('Next page') });
            const range = h(doc, 'span', { class: 'sq-range', id: 'sq-range' });
            const size = h(doc, 'select', { id: 'sq-page-size', class: 'tb-select' });
            for (const n of core.PAGE_SIZES) size.appendChild(h(doc, 'option', { value: String(n), text: String(n), selected: n === core.DEFAULT_PAGE_SIZE ? true : null }));
            const exportData = h(doc, 'button', { type: 'button', class: 'tb-btn', id: 'sq-export-data', text: t('Export CSV'), disabled: true });
            const dataBar = h(doc, 'div', { class: 'sq-bar' },
                h(doc, 'label', { class: 'sq-lab', for: 'sq-filter', text: t('Filter') }), filter, prev, next, range,
                h(doc, 'label', { class: 'sq-lab', for: 'sq-page-size', text: t('Rows per page') }), size, exportData);
            const editHost = h(doc, 'div', { class: 'sq-edit hidden', id: 'sq-edit' });
            const dataBusy = h(doc, 'p', { class: 'sq-busy hidden', role: 'status', text: t('Loading...') });
            const dataNote = h(doc, 'p', { class: 'sq-error hidden', role: 'alert', id: 'sq-data-note' });
            const dataHost = h(doc, 'div', { class: 'sq-grid-host', id: 'sq-data-grid' });
            const dataPanel = h(doc, 'div', { class: 'sq-panel', id: 'sq-panel-data', role: 'tabpanel', 'aria-labelledby': 'sq-tab-data' }, dataBar, editHost, dataBusy, dataNote, dataHost);

            const info = h(doc, 'div', { class: 'sq-info', id: 'sq-info' });
            const infoPanel = h(doc, 'div', { class: 'sq-panel hidden', id: 'sq-panel-info', role: 'tabpanel', 'aria-labelledby': 'sq-tab-info' }, info);

            const schema = h(doc, 'div', { class: 'sq-schema' });
            const schemaPanel = h(doc, 'div', { class: 'sq-panel hidden', id: 'sq-panel-schema', role: 'tabpanel', 'aria-labelledby': 'sq-tab-schema' }, schema);

            // SQL panel
            const sqlInput = h(doc, 'textarea', { id: 'sq-sql', class: 'sq-sql-input', rows: '5', spellcheck: 'false', autocomplete: 'off', 'aria-describedby': 'sq-sql-help' });
            const run = h(doc, 'button', { type: 'button', class: 'tb-btn tb-primary', id: 'sq-run', text: t('Run'), 'aria-keyshortcuts': 'Control+Enter' });
            const cancel = h(doc, 'button', { type: 'button', class: 'tb-btn hidden', id: 'sq-cancel', text: t('Cancel') });
            const exportSql = h(doc, 'button', { type: 'button', class: 'tb-btn', id: 'sq-export-sql', text: t('Export CSV'), disabled: true });
            const sqlBusy = h(doc, 'span', { class: 'sq-spinner hidden', 'aria-hidden': 'true' });
            const sqlMessage = h(doc, 'p', { class: 'sq-sql-message', id: 'sq-sql-message', role: 'status' });
            const help = h(doc, 'p', { class: 'sq-note', id: 'sq-sql-help', text: t('Read-only. One SELECT, WITH, VALUES, EXPLAIN or read-only PRAGMA statement. At most {n} rows are shown.', { n: num(core.RESULT_ROW_CAP) }) });
            const sqlHost = h(doc, 'div', { class: 'sq-grid-host', id: 'sq-sql-grid' });
            const sqlPanel = h(doc, 'div', { class: 'sq-panel hidden', id: 'sq-panel-sql', role: 'tabpanel', 'aria-labelledby': 'sq-tab-sql' },
                h(doc, 'label', { class: 'sq-lab', for: 'sq-sql', text: t('SQL statement') }), sqlInput, help,
                h(doc, 'div', { class: 'sq-bar' }, run, cancel, exportSql, sqlBusy, sqlMessage), sqlHost);

            // Cell detail
            const detailTitle = h(doc, 'h2', { class: 'sq-detail-title', id: 'sq-detail-title' });
            const copyCell = h(doc, 'button', { type: 'button', class: 'tb-btn', id: 'sq-copy-cell', text: t('Copy cell') });
            const copyRow = h(doc, 'button', { type: 'button', class: 'tb-btn', id: 'sq-copy-row', text: t('Copy row') });
            const closeButton = h(doc, 'button', { type: 'button', class: 'tb-btn', id: 'sq-detail-close', text: t('Close') });
            const detailBody = h(doc, 'div', { class: 'sq-detail-body', id: 'sq-detail-body' });
            const detailEl = h(doc, 'section', { class: 'sq-detail hidden', id: 'sq-detail', 'aria-labelledby': 'sq-detail-title' },
                h(doc, 'div', { class: 'sq-bar' }, detailTitle, copyCell, copyRow, closeButton), detailBody);

            const status = h(doc, 'div', { class: 'sq-status', id: 'sq-status', role: 'status', 'aria-live': 'polite' });
            const main = h(doc, 'div', { class: 'sq-main' }, top, dataPanel, schemaPanel, sqlPanel, infoPanel, detailEl, status);
            pane.textContent = '';
            pane.appendChild(h(doc, 'div', { class: 'sq-layout' }, side, main));

            ui = {
                objectFilter, objects, tabs, panels: { data: dataPanel, schema: schemaPanel, sql: sqlPanel, info: infoPanel }, info, limit, filter, prev, next, range, size,
                exportData, editHost, dataBusy, dataNote, schema, sqlInput, run, cancel, exportSql, sqlBusy, sqlMessage, detail: detailEl, detailTitle,
                detailBody, status,
            };

            dataGrid = gridLib.createGrid(doc, {
                label: t('Table rows'), t, display: core.cellDisplay, onSort: cycleSort,
                onOpen: (r, c) => openDetail(dataGrid, r, c), onCopy: (kind, r, c) => void copyFrom(dataGrid, kind, r, c),
            });
            dataHost.appendChild(dataGrid.el);
            dataGrid.setData({ columns: [], rows: [], startNumber: 1 });
            sqlGrid = gridLib.createGrid(doc, {
                label: t('Query result'), t, display: core.cellDisplay,
                onOpen: (r, c) => openDetail(sqlGrid, r, c), onCopy: (kind, r, c) => void copyFrom(sqlGrid, kind, r, c),
            });
            sqlHost.appendChild(sqlGrid.el);
            sqlGrid.setData({ columns: [], rows: [], startNumber: 1 });

            objectFilter.addEventListener('input', renderObjects);
            for (const [key, tab] of Object.entries(tabs)) tab.addEventListener('click', () => showTab(key));
            tabList.addEventListener('keydown', (event) => {
                const keys = Object.keys(tabs);
                const focused = keys.findIndex((k) => tabs[k] === event.target);
                const at = focused >= 0 ? focused : keys.indexOf(state.tab);
                let target = -1;
                if (event.key === 'ArrowRight') target = (at + 1) % keys.length;
                else if (event.key === 'ArrowLeft') target = (at - 1 + keys.length) % keys.length;
                else if (event.key === 'Home') target = 0;
                else if (event.key === 'End') target = keys.length - 1;
                if (target < 0) return;
                event.preventDefault();
                if (tabs[keys[target]].disabled) return;
                showTab(keys[target]);
                tabs[keys[target]].focus();
            });
            filter.addEventListener('input', onFilterInput);
            filter.addEventListener('keydown', (event) => { if (event.key === 'Enter') applyFilter(); });
            prev.addEventListener('click', () => changePage(-1));
            next.addEventListener('click', () => changePage(1));
            size.addEventListener('change', () => { state.pageSize = Number(size.value) || core.DEFAULT_PAGE_SIZE; state.page = 1; void loadData(); });
            exportData.addEventListener('click', () => void exportCsv('table'));
            exportSql.addEventListener('click', () => void exportCsv('sql'));
            run.addEventListener('click', () => void runSql());
            cancel.addEventListener('click', () => client.cancel());
            sqlInput.addEventListener('keydown', (event) => {
                if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void runSql(); }
            });
            copyCell.addEventListener('click', () => { if (detail) void copyFrom(detail.grid, 'cell', detail.row, detail.column); });
            copyRow.addEventListener('click', () => { if (detail) void copyFrom(detail.grid, 'row', detail.row, detail.column); });
            closeButton.addEventListener('click', () => { const grid = detail && detail.grid; closeDetail(); if (grid) grid.focus(); });
            main.addEventListener('keydown', (event) => {
                if (event.key === 'Escape' && detail) { const grid = detail.grid; closeDetail(); grid.focus(); }
            });
            win.addEventListener('message', onHostMessage);
        }

        async function render() {
            const bytes = fileData.bytes;
            if (!bytes) throw new Error('No file content loaded');
            if (bytes.length > core.MAX_DB_BYTES) {
                throw new Error(t('This database is {size}. Databases above {limit} are not opened, because the whole file is held in memory.', { size: core.formatBytes(bytes.length), limit: core.formatBytes(core.MAX_DB_BYTES) }));
            }
            if (!core.isSqliteHeader(bytes)) throw new Error(t('This file does not start with the SQLite header, so it is not a database.'));
            if (!pane || !win.Worker) throw new Error(t('This page cannot run the database engine.'));
            build();
            client = createClient({ win, bytes, urls: assetUrls(scriptUrl) });
            currentBytes = bytes;
            if (!ctx.readOnly && win.UVSqliteEdit && win.UVSqliteEditUi) {
                editUi = win.UVSqliteEditUi.create({
                    win, t, Edit: win.UVSqliteEdit, host: ui.editHost, call: (op, payload) => client.call(op, payload, { timeoutMs: core.DEFAULT_TIME_LIMIT_MS * 3 }),
                    getTable: () => state.selected, getGrid: () => dataGrid, getRowids: () => rowids, reload: () => loadData(), say: announce,
                    onApplied: (next) => { currentBytes = next; client.replaceBytes(next); ctx.postMessage({ type: 'contentChanged' }); },
                });
            }
            let schema;
            try {
                await client.start();
                schema = await client.call('schema', undefined, { timeoutMs: core.DEFAULT_TIME_LIMIT_MS * 3 });
                state.objects = schema.objects;
                if (schema.truncated) console.warn('The database lists more than ' + core.MAX_OBJECTS + ' objects; the rest are not shown.');
            } catch (error) {
                destroy();
                throw error.kind === 'timeout' ? new Error(t('Reading the database took too long.')) : error;
            }
            ctx.showPane('sqlite-viewer');
            dataGrid.refresh();
            sqlGrid.refresh();
            renderObjects();
            const first = state.objects.find((o) => o.type === 'table') || state.objects[0];
            announce(t('{n} objects', { n: num(state.objects.length) }) + (schema.truncated ? ', ' + t('Showing the first {n} objects. Type to search.', { n: num(core.MAX_OBJECTS) }) : ''));
            if (first) selectObject(first);
            else { dataGrid.setData({ columns: [], rows: [], startNumber: 1 }); ui.range.textContent = t('This database has no tables.'); }
            void countInBackground();
        }

        function destroy() {
            destroyed = true;
            win.clearTimeout(filterTimer);
            win.clearInterval(runTimer);
            releaseImage();
            win.removeEventListener('message', onHostMessage);
            if (client) client.destroy();
            if (dataGrid) dataGrid.destroy();
            if (sqlGrid) sqlGrid.destroy();
            client = null;
        }

        /** Opens a table or view in the data tab, on the page that holds a row, and focuses that row. Says why and returns false when it cannot. */
        async function goTo(location) {
            if (destroyed || !client) return false;
            const queryable = state.objects.filter((o) => o.type === 'table' || o.type === 'view');
            const object = queryable.find((o) => o.name === location.table) || queryable.find((o) => o.name.toLowerCase() === location.table.toLowerCase());
            if (!object) {
                ctx.say(t('Could not find the table {name}.', { name: location.table }));
                return false;
            }
            const same = state.selected && state.selected.name === object.name && state.selected.type === object.type;
            if (!same) {
                state.selected = object;
                state.sort = null;
                state.filter = '';
                state.total = null;
                ui.filter.value = '';
                ui.tabs.data.disabled = false;
                renderObjects();
            }
            state.page = location.row === undefined ? (same ? state.page : 1) : Math.ceil(location.row / state.pageSize);
            if (state.tab === 'data') await loadData(); else await showTab('data');
            if (destroyed || location.row === undefined) return true;
            const index = location.row - core.offsetFor(state.page, state.pageSize) - 1;
            if (index < 0 || index >= dataGrid.getRowCount()) {
                ctx.say(t('Could not find row {row} in {table}.', { row: location.row, table: object.name }));
                return false;
            }
            dataGrid.focusCell(index, 0);
            return true;
        }

        /** The table on screen and the focused row (a number counted from 1 over the whole table), or null outside the data tab. */
        function currentLocation() {
            if (destroyed || !state.selected || state.tab !== 'data' || state.selected.type === 'index') return null;
            const active = dataGrid.getActive();
            return { table: state.selected.name, ...(active.r >= 0 ? { row: core.offsetFor(state.page, state.pageSize) + active.r + 1 } : {}) };
        }

        /** The Edit button: starts or stops row editing. Stopping is refused while changes are waiting. */
        async function toggleEdit() {
            if (!editUi) return;
            const button = doc.getElementById('global-tb-edit');
            const was = editUi.isOn();
            const now = await editUi.toggle();
            if (now === was) return;
            button.textContent = now ? t('View') : t('Edit');
            button.classList.toggle('tb-primary', now);
            button.setAttribute('aria-pressed', now ? 'true' : 'false');
            if (state.tab === 'data') await loadData(); else await showTab('data');
        }

        /** The database as it is now: the opened bytes, or the bytes after applied edits. */
        function save() {
            ctx.postSave(currentBytes);
        }

        return { render, destroy, goTo, currentLocation, toggleEdit, save };
    }

    function registerWith(registry, getWin) {
        let view = null;
        return registry.register({
            id: 'sqlite',
            extensions: EXTENSIONS,
            kinds: ['sqlite'],
            paneId: 'sqlite-viewer',
            /** A renamed database opens right: the 16-byte header decides, whatever the extension says. */
            detect: (ctx) => (core.isSqliteHeader(ctx.fileData.bytes) ? 'sqlite' : null),
            async render(ctx) {
                if (view) view.destroy();
                view = createSqliteView(ctx, getWin());
                await view.render();
            },
            toolbar: ['edit', 'save'],
            save: () => view && view.save(),
            toggleEdit: () => view && view.toggleEdit(),
            locations: ['table'],
            goTo: (ctx, location) => (view ? view.goTo(location) : false),
            currentLocation: () => (view ? view.currentLocation() : null),
            destroy() {
                if (view) view.destroy();
                view = null;
            },
        });
    }

    return { createSqliteView, createClient, assetUrls, registerWith, EXTENSIONS, QueryError };
});
