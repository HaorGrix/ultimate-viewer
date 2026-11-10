/* Controls of the data editor: an Edit button that loads the first rows into an editable page grid, cell, row and column
 * edits with undo, and a confirmation that lists the changes before the copy is saved through the editor's Save dialog.
 * Logic is in tableEditCore.js. Loaded as a classic script (window.UVTableEditUi). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVTableEditUi = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const ROWS_PER_PAGE = 50;
    const COLS_PER_PAGE = 12;

    /**
     * @param {Document} doc
     * @param {{ t: Function, ext: string, fileName: string, load: () => Promise<{columns: Array, rows: Array, totalRows?: number}>, save: (name: string, format: string, text: string) => void, say?: (text: string) => void }} hooks
     * @returns {{ button: HTMLElement, panel: HTMLElement, destroy: () => void }}
     */
    function create(doc, hooks) {
        const C = doc.defaultView.UVTableEdit;
        const t = hooks.t;
        const el = (tag, props, ...kids) => {
            const n = doc.createElement(tag);
            Object.entries(props || {}).forEach(([k, v]) => { if (k === 'text') n.textContent = v; else if (k === 'class') n.className = v; else n.setAttribute(k, String(v)); });
            kids.forEach((k) => k && n.append(k));
            return n;
        };
        const btn = (label, onClick, props) => {
            const b = el('button', Object.assign({ type: 'button', class: 'tb-btn', text: label }, props));
            b.addEventListener('click', onClick);
            return b;
        };
        const plan = C.savePlan(hooks.ext);

        let model = null;
        let page = 0;
        let colPage = 0;
        let selected = new Set();
        let open = false;
        let busy = false;

        const button = btn(t('Edit table'), () => { void toggle(); }, { 'aria-expanded': 'false', 'aria-controls': 'dted-panel', class: 'tb-btn dted-open' });
        const panel = el('section', { id: 'dted-panel', class: 'dted hidden', 'aria-label': t('Table editor') });
        const status = el('p', { class: 'dted-status', role: 'status', 'aria-live': 'polite' });
        const alertEl = el('p', { class: 'dted-alert', role: 'alert' });
        const note = el('p', { class: 'dted-note' });
        const bar = el('div', { class: 'dted-bar', role: 'toolbar', 'aria-label': t('Table edit actions') });
        const formWrap = el('div', { class: 'dted-form hidden' });
        const gridWrap = el('div', { class: 'dted-grid-wrap' });
        const pager = el('div', { class: 'dted-pager', role: 'group', 'aria-label': t('Table pages') });
        const confirm = el('div', { class: 'dted-confirm hidden', role: 'dialog', 'aria-modal': 'false', 'aria-label': t('Confirm the changes') });
        panel.append(note, bar, formWrap, status, alertEl, gridWrap, pager, confirm);

        const formatSelect = el('select', { class: 'dted-select', 'aria-label': t('Save as') });
        plan.formats.forEach((f) => formatSelect.append(Object.assign(el('option', { value: f }), { textContent: f === 'csv' ? 'CSV' : f === 'jsonl' ? 'JSON Lines' : 'JSON' })));
        const undoBtn = btn(t('Undo'), () => { if (model && model.undo()) { selected = new Set(); redraw(); say(t('Undone')); } });
        const resetBtn = btn(t('Reset'), () => { if (model) { model.reset(); selected = new Set(); redraw(); say(t('All changes undone')); } });
        const addBtn = btn(t('Add row'), () => {
            if (!model) return;
            const at = selected.size ? Math.max(...selected) + 1 : undefined;
            const r = model.addRow(at);
            if (!r.ok) { fail(r.reason); return; }
            page = Math.floor(r.index / ROWS_PER_PAGE);
            selected = new Set();
            redraw();
            say(t('Row added at position {n}', { n: r.index + 1 }));
        });
        const delBtn = btn(t('Delete selected rows'), () => {
            if (!model) return;
            const r = model.deleteRows(Array.from(selected));
            if (!r.ok) { fail(r.reason); return; }
            selected = new Set();
            page = Math.min(page, Math.max(0, Math.ceil(model.rows.length / ROWS_PER_PAGE) - 1));
            redraw();
            say(t('{n} rows deleted', { n: r.count }));
        });
        const saveBtn = btn(t('Save as a new file'), () => showConfirm());
        bar.append(addBtn, delBtn, undoBtn, resetBtn, el('label', { class: 'dted-field' }, el('span', { text: t('Save as') }), formatSelect), saveBtn);

        function say(text) { status.textContent = text; alertEl.textContent = ''; if (hooks.say) hooks.say(text); }
        function fail(reason) { alertEl.textContent = t(reason); }

        async function toggle() {
            if (busy) return;
            if (open) { open = false; panel.classList.add('hidden'); button.setAttribute('aria-expanded', 'false'); button.focus(); return; }
            open = true;
            panel.classList.remove('hidden');
            button.setAttribute('aria-expanded', 'true');
            if (!model) await load();
        }

        async function load() {
            busy = true;
            status.textContent = t('Reading the rows...');
            try {
                const table = await hooks.load();
                model = C.createModel(table);
                page = 0; colPage = 0; selected = new Set();
                note.textContent = t(plan.note) + ' ' + t('The original file is never changed.') + ' '
                    + (model.cutRows > 0 ? t('Only the first {n} rows can be edited; the other {m} rows are not in the copy.', { n: C.MAX_ROWS.toLocaleString('en-US'), m: model.cutRows.toLocaleString('en-US') })
                        : t('Editing is limited to the first {n} rows.', { n: C.MAX_ROWS.toLocaleString('en-US') }));
                redraw();
                status.textContent = t('{rows} rows, {cols} columns', { rows: model.rows.length.toLocaleString('en-US'), cols: model.columns.length });
            } catch (error) {
                model = null;
                status.textContent = '';
                alertEl.textContent = t('The table could not be opened for editing: {reason}', { reason: String((error && error.message) || error).slice(0, 300) });
            } finally {
                busy = false;
            }
        }

        function showForm(c) {
            formWrap.replaceChildren();
            const input = el('input', { class: 'dted-input', type: 'text', value: model.columns[c].name, 'aria-label': t('New name for column {name}', { name: model.columns[c].name }) });
            const apply = btn(t('Rename'), () => {
                const r = model.renameColumn(c, input.value);
                if (!r.ok) { fail(r.reason); input.focus(); return; }
                formWrap.classList.add('hidden');
                redraw();
                say(t('Column renamed'));
            });
            input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); apply.click(); } if (e.key === 'Escape') { formWrap.classList.add('hidden'); } });
            formWrap.append(el('label', { class: 'dted-field' }, el('span', { text: t('Column name') }), input), apply, btn(t('Cancel'), () => formWrap.classList.add('hidden')));
            formWrap.classList.remove('hidden');
            input.focus();
            input.select();
        }

        function redraw() {
            if (!model) return;
            const cols = model.columns;
            const colStart = colPage * COLS_PER_PAGE;
            const colEnd = Math.min(cols.length, colStart + COLS_PER_PAGE);
            const rowStart = page * ROWS_PER_PAGE;
            const rowEnd = Math.min(model.rows.length, rowStart + ROWS_PER_PAGE);
            const head = el('tr', null, el('th', { scope: 'col', text: t('Pick') }), el('th', { scope: 'col', text: '#' }));
            for (let c = colStart; c < colEnd; c++) {
                const col = cols[c];
                head.append(el('th', { scope: 'col', title: col.name + ' (' + col.type + ')' },
                    el('span', { class: 'dted-colname', text: col.name }), el('span', { class: 'dted-type', text: col.type + (col.kind ? '' : ' ' + t('(read only)')) }),
                    btn(t('Rename'), () => showForm(c), { 'aria-label': t('Rename column {name}', { name: col.name }) }),
                    btn(t('Delete'), () => {
                        const r = model.deleteColumn(c);
                        if (!r.ok) { fail(r.reason); return; }
                        colPage = Math.min(colPage, Math.max(0, Math.ceil(model.columns.length / COLS_PER_PAGE) - 1));
                        redraw();
                        say(t('Column {name} deleted', { name: col.name }));
                    }, { 'aria-label': t('Delete column {name}', { name: col.name }) })));
            }
            const body = el('tbody');
            for (let r = rowStart; r < rowEnd; r++) {
                const tr = el('tr');
                const box = el('input', { type: 'checkbox', 'aria-label': t('Pick row {n}', { n: r + 1 }) });
                box.checked = selected.has(r);
                box.addEventListener('change', () => { if (box.checked) selected.add(r); else selected.delete(r); });
                tr.append(el('td', null, box), el('th', { scope: 'row', text: String(r + 1) }));
                for (let c = colStart; c < colEnd; c++) {
                    const v = model.rows[r][c];
                    const shown = v instanceof Uint8Array ? t('(binary, {n} bytes)', { n: v.length }) : C.cellText(v);
                    const input = el('input', { class: 'dted-cell', type: 'text', value: shown, 'aria-label': t('Row {r}, column {c}', { r: r + 1, c: cols[c].name }), placeholder: v === null && cols[c].kind ? t('missing') : '' });
                    if (!cols[c].kind) input.setAttribute('readonly', 'readonly');
                    input.addEventListener('change', () => {
                        const res = model.setCell(r, c, input.value);
                        if (!res.ok) { fail(res.reason); input.value = shown; input.focus(); return; }
                        redraw();
                        say(t('Cell changed'));
                    });
                    tr.append(el('td', null, input));
                }
                body.append(tr);
            }
            const table = el('table', { class: 'dted-table' }, el('thead', null, head), body);
            gridWrap.replaceChildren(table);
            const pages = Math.max(1, Math.ceil(model.rows.length / ROWS_PER_PAGE));
            const colPages = Math.max(1, Math.ceil(cols.length / COLS_PER_PAGE));
            const move = (which, delta) => () => {
                if (which === 'row') page = Math.min(pages - 1, Math.max(0, page + delta)); else colPage = Math.min(colPages - 1, Math.max(0, colPage + delta));
                redraw();
            };
            const prevRows = btn(t('Previous rows'), move('row', -1)); prevRows.disabled = page === 0;
            const nextRows = btn(t('Next rows'), move('row', 1)); nextRows.disabled = page >= pages - 1;
            const prevCols = btn(t('Previous columns'), move('col', -1)); prevCols.disabled = colPage === 0;
            const nextCols = btn(t('Next columns'), move('col', 1)); nextCols.disabled = colPage >= colPages - 1;
            pager.replaceChildren(prevRows, nextRows, el('span', { text: t('Rows {a} to {b} of {n}', { a: model.rows.length ? rowStart + 1 : 0, b: rowEnd, n: model.rows.length }) }),
                prevCols, nextCols, el('span', { text: t('Columns {a} to {b} of {n}', { a: colStart + 1, b: colEnd, n: cols.length }) }));
            undoBtn.disabled = !model.canUndo();
            resetBtn.disabled = !model.canUndo();
        }

        function showConfirm() {
            if (!model) return;
            const list = el('ul', { class: 'dted-changes' });
            const changes = model.changes();
            if (changes.length === 0) list.append(el('li', { text: t('No edits. The copy will hold the same values as the file.') }));
            changes.forEach((c) => list.append(el('li', { text: c })));
            const format = formatSelect.value;
            const name = C.saveName(hooks.fileName, format);
            const go = btn(t('Save {name}', { name }), () => {
                try {
                    hooks.save(name, format, C.serialize(model, format));
                    confirm.classList.add('hidden');
                    say(t('Choose where to save {name}', { name }));
                } catch (error) {
                    confirm.classList.add('hidden');
                    fail(t('The copy could not be saved: {reason}', { reason: String((error && error.message) || error).slice(0, 300) }));
                }
            });
            confirm.replaceChildren(el('h2', { text: t('Save a copy with {n} changes?', { n: model.changeCount() }) }), list,
                el('p', { class: 'dted-note', text: t(plan.formats.length > 1 ? 'Saved as ' + (format === 'csv' ? 'CSV' : 'JSON Lines') + ': the original binary format is not rewritten.' : plan.note) }),
                model.cutRows > 0 ? el('p', { class: 'dted-note', text: t('The other {m} rows are not in the copy.', { m: model.cutRows.toLocaleString('en-US') }) }) : null,
                el('div', { class: 'dted-bar' }, go, btn(t('Back'), () => { confirm.classList.add('hidden'); saveBtn.focus(); })));
            confirm.classList.remove('hidden');
            go.focus();
        }

        return { button, panel, destroy: () => { model = null; open = false; } };
    }

    return { create };
});
