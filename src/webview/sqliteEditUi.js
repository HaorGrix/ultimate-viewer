/* SQLite row editor, interface: edit a cell, insert a row, delete a row of the table on screen. Changes are collected, never run
 * one by one. Review lists the exact statements; Apply runs them in one transaction in the database worker (all or none) and then
 * takes the new database bytes, which the page writes only when the person saves. Discard drops the collection. Statements are
 * built by sqliteEdit.js; this file never joins a value into SQL. Text is set with textContent, never as HTML.
 * Loaded as a classic script (window.UVSqliteEditUi). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVSqliteEditUi = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MAX_FORM_COLUMNS = 60;

    /**
     * @param {{ win: Window, t: Function, Edit: object, host: HTMLElement, call: (op: string, payload?: object) => Promise<any>,
     *   getTable: () => ({name: string, type: string}|null), getGrid: () => object, getRowids: () => (Array|null),
     *   reload: () => Promise<void>, onApplied: (bytes: Uint8Array) => void, say: (message: string) => void }} deps
     */
    function create(deps) {
        const { win, t, Edit, host, call, getTable, getGrid, getRowids, reload, onApplied, say } = deps;
        const doc = win.document;
        let on = false;
        let plan = null;
        let tableName = '';
        let ops = [];
        let busy = false;

        const el = (tag, props, ...children) => {
            const node = doc.createElement(tag);
            Object.entries(props || {}).forEach(([k, v]) => {
                if (k === 'class') node.className = v;
                else if (k === 'text') node.textContent = v;
                else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
                else if (v !== null && v !== undefined) node.setAttribute(k, v);
            });
            children.forEach((c) => node.append(c));
            return node;
        };
        const btn = (text, fn, props) => el('button', Object.assign({ type: 'button', class: 'tb-btn', text, onclick: fn }, props || {}));
        let uid = 0;
        const field = (label, control) => {
            const id = 'sq-edit-' + (++uid);
            control.setAttribute('id', id);
            return el('div', { class: 'sq-edit-field' }, el('label', { for: id, text: label }), control);
        };

        let bar = null;
        let panel = null;
        let message = null;

        function show(text, isError) {
            message.textContent = text;
            message.setAttribute('role', isError ? 'alert' : 'status');
        }

        function counts() { return ops.length === 0 ? t('No pending changes.') : t('{n} pending changes.', { n: ops.length }); }

        function paintBar() {
            host.textContent = '';
            if (!on) { host.classList.add('hidden'); return; }
            host.classList.remove('hidden');
            message = el('p', { class: 'sq-edit-msg', role: 'status' });
            panel = el('div', { class: 'sq-edit-panel' });
            if (!plan || !plan.editable) {
                host.append(el('p', { class: 'sq-edit-msg', role: 'status', text: plan ? t(plan.reason) : t('Reading the table...') }));
                return;
            }
            const how = plan.by === 'rowid' ? t('Rows are told apart by their row id.') : t('Rows are told apart by their primary key.');
            bar = el('div', { class: 'sq-bar sq-edit-bar', role: 'toolbar', 'aria-label': t('Row editing tools') },
                btn(t('Edit cell'), editCell, { title: t('Change the focused cell') }),
                btn(t('Insert row'), insertRow),
                btn(t('Delete row'), deleteRow, { title: t('Delete the focused row') }),
                btn(t('Review and apply'), review, { disabled: ops.length === 0 ? 'disabled' : null }),
                btn(t('Discard'), discard, { disabled: ops.length === 0 ? 'disabled' : null }));
            host.append(bar, el('p', { class: 'sq-note', text: how + ' ' + counts() }), message, panel);
        }

        function active() {
            const grid = getGrid();
            const a = grid.getActive();
            if (a.r < 0 || a.r >= grid.getRowCount()) { show(t('Focus a row in the table first.'), true); return null; }
            return { grid, r: a.r, c: Math.max(0, a.c) };
        }

        /** The key that identifies row r: its row id, or its primary key values. Null (with a message) when it cannot be used. */
        function keyOf(grid, r) {
            if (plan.by === 'rowid') {
                const ids = getRowids();
                if (!ids || typeof ids[r] !== 'number') { show(t('This row has no usable row id.'), true); return null; }
                return [ids[r]];
            }
            const names = grid.getColumns();
            const key = [];
            for (const name of plan.keyColumns) {
                const at = names.indexOf(name);
                const v = at < 0 ? undefined : grid.getCell(r, at);
                if (typeof v !== 'string' && typeof v !== 'number') { show(t('The key of this row is too long or not plain text or a number, so it cannot be edited here.'), true); return null; }
                key.push(v);
            }
            return key;
        }

        function valueControls(initialKind, initialText, kinds) {
            const kind = el('select', { class: 'tb-select' });
            kinds.forEach(([value, label]) => { const o = el('option', { value, text: label }); if (value === initialKind) o.selected = true; kind.append(o); });
            const text = el('input', { class: 'tb-input', type: 'text', autocomplete: 'off', spellcheck: 'false', size: '30' });
            text.value = initialText;
            const sync = () => { text.disabled = kind.value === 'null' || kind.value === 'default'; };
            kind.addEventListener('change', sync);
            sync();
            return { kind, text, read: () => ({ kind: kind.value, text: text.value }) };
        }

        function form(title, nodes, first, submit) {
            panel.textContent = '';
            const error = el('p', { class: 'sq-error', role: 'alert' });
            const f = el('form', { class: 'sq-edit-form', 'aria-label': title }, el('p', { class: 'sq-edit-title', text: title }), ...nodes, error,
                el('div', { class: 'sq-bar' }, el('button', { type: 'submit', class: 'tb-btn', text: t('Add to pending changes') }), btn(t('Cancel'), () => { panel.textContent = ''; getGrid().focus(); })));
            f.addEventListener('submit', (event) => {
                event.preventDefault();
                try {
                    submit();
                } catch (e) {
                    if (!(e instanceof Edit.EditError)) throw e;
                    error.textContent = e.message;
                    return;
                }
                panel.textContent = '';
                paintBar();
                show(t('Added. Review and apply when you are ready.'), false);
            });
            panel.append(f);
            first.focus();
        }

        function editCell() {
            const a = active();
            if (!a) return;
            const name = a.grid.getColumns()[a.c];
            const column = plan.columns.find((c) => c.name === name);
            const cell = a.grid.getCell(a.r, a.c);
            if (!column || column.generated) { show(t('This column is generated and cannot be changed.'), true); return; }
            if (cell !== null && typeof cell === 'object') { show(cell.t === 'blob' ? t('Binary values cannot be edited here.') : t('This value is long or very large and is only partly shown, so it cannot be edited here.'), true); return; }
            const key = keyOf(a.grid, a.r);
            if (!key) return;
            const c = valueControls(cell === null ? 'null' : typeof cell === 'number' ? 'number' : 'text', cell === null ? '' : String(cell), [['text', t('Text')], ['number', t('Number')], ['null', 'NULL']]);
            form(t('Change {column} in row {row}', { column: name, row: a.r + 1 }), [field(t('Type'), c.kind), field(t('Value'), c.text)], c.text.disabled ? c.kind : c.text, () => {
                const value = c.read();
                Edit.bindValue(value);
                ops.push({ op: 'update', key, column: name, value });
            });
        }

        function insertRow() {
            const columns = plan.columns.filter((c) => !c.generated).slice(0, MAX_FORM_COLUMNS);
            const controls = columns.map(() => valueControls('default', '', [['default', t('Default')], ['null', 'NULL'], ['text', t('Text')], ['number', t('Number')]]));
            const nodes = columns.map((c, i) => el('div', { class: 'sq-edit-field' }, el('span', { class: 'sq-edit-name', text: c.name }), field(t('Type'), controls[i].kind), field(t('Value'), controls[i].text)));
            form(t('Insert a row'), nodes, controls.length ? controls[0].kind : panel, () => {
                const values = [];
                columns.forEach((c, i) => { const v = controls[i].read(); if (v.kind !== 'default') { Edit.bindValue(v); values.push({ column: c.name, value: v }); } });
                ops.push({ op: 'insert', values });
            });
        }

        function deleteRow() {
            const a = active();
            if (!a) return;
            const key = keyOf(a.grid, a.r);
            if (!key) return;
            ops.push({ op: 'delete', key });
            paintBar();
            show(t('Row {row} will be deleted when you apply. Review and apply when you are ready.', { row: a.r + 1 }), false);
        }

        function discard() {
            ops = [];
            paintBar();
            show(t('Pending changes discarded.'), false);
            getGrid().focus();
        }

        function review() {
            let statements;
            try {
                statements = Edit.buildStatements(tableName, plan, ops);
            } catch (e) {
                if (!(e instanceof Edit.EditError)) throw e;
                show(e.message, true);
                return;
            }
            panel.textContent = '';
            const list = el('pre', { class: 'sq-edit-sql', tabindex: '0', role: 'region', 'aria-label': t('Statements that will run') });
            statements.forEach((s) => list.append(el('span', { class: 'sq-edit-stmt', text: s.text + ';\n' })));
            const apply = btn(t('Apply changes'), async () => {
                if (busy) return;
                busy = true;
                apply.disabled = true;
                try {
                    const done = await call('applyEdits', { table: tableName, ops });
                    const exported = await call('exportDb');
                    onApplied(exported.bytes);
                    ops = [];
                    panel.textContent = '';
                    await reload();
                    paintBar();
                    show(t('{n} changes applied to the open database. Save the file to write them to disk.', { n: done.applied }), false);
                } catch (error) {
                    show(t('Nothing was changed: {message}', { message: error && error.message ? error.message : String(error) }), true);
                    apply.disabled = false;
                } finally {
                    busy = false;
                }
            });
            panel.append(el('div', { class: 'sq-edit-review', role: 'group', 'aria-label': t('Review changes') },
                el('p', { class: 'sq-edit-title', text: t('{n} statements on {table}', { n: statements.length, table: tableName }) }), list,
                el('p', { class: 'sq-note', text: t('All statements run in one transaction: if one fails, none is applied. The changes are made to the open database; save the file to write them to disk.') }),
                el('div', { class: 'sq-bar' }, apply, btn(t('Back'), () => { panel.textContent = ''; }), btn(t('Discard'), discard))));
            apply.focus();
        }

        /** Loads the plan of the table on screen; called when edit mode starts and whenever another table is shown. */
        async function refresh() {
            if (!on) return;
            const table = getTable();
            if (!table || table.type === 'index') { plan = null; paintBar(); return; }
            if (table.name === tableName && plan) return;
            tableName = table.name;
            ops = [];
            plan = null;
            paintBar();
            try {
                plan = await call('editPlan', { table: tableName });
            } catch (error) {
                plan = { editable: false, reason: error && error.message ? error.message : String(error) };
            }
            paintBar();
        }

        async function toggle() {
            if (on && ops.length > 0) { show(t('Apply or discard the pending changes first.'), true); say(t('Apply or discard the pending changes first.')); return on; }
            on = !on;
            tableName = '';
            plan = null;
            paintBar();
            await refresh();
            return on;
        }

        return { toggle, refresh, isOn: () => on, hasPending: () => ops.length > 0, pendingTable: () => tableName };
    }

    return { create };
});
