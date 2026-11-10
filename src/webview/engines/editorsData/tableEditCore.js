/* Table edit logic for the data editor: type-checked cell values, add and delete rows, rename and delete columns, an undo
 * stack, a plain list of the changes, and writers for CSV, JSON Lines and JSON. Pure: no page access, so it is tested in Node.
 * The edit window is the first MAX_ROWS rows; the original file is never rewritten, the result is a new text file.
 * Loaded as a classic script (window.UVTableEdit) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVTableEdit = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MAX_ROWS = 100000;
    const MAX_COLUMNS = 2000;
    const MAX_CELL_CHARS = 100000;
    const MAX_NAME_CHARS = 200;
    const MAX_CHANGES_LISTED = 200;
    const MAX_OUTPUT_CHARS = 512 * 1024 * 1024;
    // eslint-disable-next-line no-control-regex
    const CONTROL = /[\u0000-\u001f\u007f]/;
    const FORMATS = ['csv', 'jsonl', 'json'];

    /** The kind of edit a column type allows: int, float, bool, string, or null when the cell is shown but not editable. */
    function kindOf(type) {
        const s = String(type || '').toLowerCase().trim();
        if (/^(bool|boolean|logical)/.test(s)) return 'bool';
        if (/^(u?int\d*|integer|long|short|byte|tinyint|smallint|bigint|int)\b/.test(s) && !/(interval|time|date)/.test(s)) return 'int';
        if (/^(float\d*|double|real|numeric|number)\b/.test(s) && !/(interval|time|date)/.test(s)) return 'float';
        if (/^(string|large_?utf8|utf8|varchar|character|char|text|factor|str\d*)\b/.test(s)) return 'string';
        return null;
    }

    /** Checks one typed cell value against its column kind. Empty text is a missing value (an empty string for text columns). */
    function coerce(kind, text) {
        const s = String(text);
        if (s.length > MAX_CELL_CHARS) return { ok: false, reason: 'The value is longer than ' + MAX_CELL_CHARS + ' characters.' };
        if (kind === 'string') return { ok: true, value: s };
        if (kind === null || kind === undefined) return { ok: false, reason: 'This column type cannot be edited.' };
        const trimmed = s.trim();
        if (trimmed === '') return { ok: true, value: null };
        if (kind === 'int') {
            if (!/^[+-]?\d{1,16}$/.test(trimmed)) return { ok: false, reason: 'Enter a whole number.' };
            const n = Number(trimmed);
            return Number.isSafeInteger(n) ? { ok: true, value: n } : { ok: false, reason: 'The number is too large to keep exactly.' };
        }
        if (kind === 'float') {
            if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(trimmed)) return { ok: false, reason: 'Enter a number.' };
            const n = Number(trimmed);
            return Number.isFinite(n) ? { ok: true, value: n } : { ok: false, reason: 'The number is out of range.' };
        }
        if (kind === 'bool') {
            const v = trimmed.toLowerCase();
            if (v === 'true' || v === '1' || v === 'yes') return { ok: true, value: true };
            if (v === 'false' || v === '0' || v === 'no') return { ok: true, value: false };
            return { ok: false, reason: 'Enter true or false.' };
        }
        return { ok: false, reason: 'This column type cannot be edited.' };
    }

    /** A column name is accepted when it is not empty, short, free of control characters and not used by another column. */
    function checkName(name, columns, except) {
        const s = String(name);
        if (s.trim() === '') return 'The name is empty.';
        if (s.length > MAX_NAME_CHARS) return 'The name is longer than ' + MAX_NAME_CHARS + ' characters.';
        if (CONTROL.test(s)) return 'The name has control characters.';
        if (columns.some((c, i) => i !== except && c.name === s)) return 'Another column already has this name.';
        return null;
    }

    function cellShort(v) {
        const s = v === null || v === undefined ? 'missing' : String(v);
        return s.length > 40 ? '"' + s.slice(0, 40) + '..."' : v === null || v === undefined ? s : '"' + s + '"';
    }

    /**
     * Builds an editable model from a loaded table. `columns` are { name, type }, `rows` are arrays of values.
     * Only the first MAX_ROWS rows enter the model; `cutRows` says how many were left out.
     */
    function createModel(table) {
        if (!table || !Array.isArray(table.columns) || !Array.isArray(table.rows)) throw new Error('The table is not readable.');
        if (table.columns.length === 0) throw new Error('The table has no columns.');
        if (table.columns.length > MAX_COLUMNS) throw new Error('The table has more than ' + MAX_COLUMNS + ' columns.');
        const columns = table.columns.map((c) => ({ name: String(c.name), type: String(c.type || ''), kind: kindOf(c.type) }));
        const rows = table.rows.slice(0, MAX_ROWS).map((r) => columns.map((_, i) => (r[i] === undefined ? null : r[i])));
        const cutRows = Math.max(0, (Number.isFinite(table.totalRows) ? table.totalRows : table.rows.length) - rows.length);
        const original = { names: columns.map((c) => c.name), rows: rows.length };
        const undoStack = [];
        const log = [];

        const push = (undo, text) => { undoStack.push({ undo, text }); log.push(text); };

        function setCell(r, c, text) {
            if (!Number.isInteger(r) || !Number.isInteger(c) || r < 0 || r >= rows.length || c < 0 || c >= columns.length) return { ok: false, reason: 'That cell does not exist.' };
            const result = coerce(columns[c].kind, text);
            if (!result.ok) return result;
            const before = rows[r][c];
            if (Object.is(before, result.value) || (typeof before === 'bigint' && typeof result.value === 'number' && Number.isInteger(result.value) && before === BigInt(result.value))) return { ok: true, changed: false };
            rows[r][c] = result.value;
            push(() => { rows[r][c] = before; }, 'Row ' + (r + 1) + ', ' + columns[c].name + ': ' + cellShort(before) + ' to ' + cellShort(result.value));
            return { ok: true, changed: true };
        }

        function addRow(at) {
            if (rows.length >= MAX_ROWS) return { ok: false, reason: 'The edit window holds at most ' + MAX_ROWS + ' rows.' };
            const index = Number.isInteger(at) && at >= 0 && at <= rows.length ? at : rows.length;
            rows.splice(index, 0, columns.map((c) => (c.kind === 'string' ? '' : null)));
            push(() => { rows.splice(index, 1); }, 'Added a row at position ' + (index + 1));
            return { ok: true, index };
        }

        function deleteRows(indexes) {
            const unique = Array.from(new Set(indexes)).filter((i) => Number.isInteger(i) && i >= 0 && i < rows.length).sort((a, b) => a - b);
            if (unique.length === 0) return { ok: false, reason: 'Pick at least one row.' };
            const removed = unique.map((i) => ({ i, row: rows[i] }));
            for (let k = unique.length - 1; k >= 0; k--) { rows.splice(unique[k], 1); }
            push(() => { removed.forEach((x) => { rows.splice(x.i, 0, x.row); }); },
                'Deleted ' + unique.length + (unique.length === 1 ? ' row (row ' + (unique[0] + 1) + ')' : ' rows (from row ' + (unique[0] + 1) + ')'));
            return { ok: true, count: unique.length };
        }

        function renameColumn(c, name) {
            if (!Number.isInteger(c) || c < 0 || c >= columns.length) return { ok: false, reason: 'That column does not exist.' };
            const bad = checkName(name, columns, c);
            if (bad) return { ok: false, reason: bad };
            const before = columns[c].name;
            if (before === name) return { ok: true, changed: false };
            columns[c].name = String(name);
            push(() => { columns[c].name = before; }, 'Renamed column "' + before + '" to "' + name + '"');
            return { ok: true, changed: true };
        }

        function deleteColumn(c) {
            if (!Number.isInteger(c) || c < 0 || c >= columns.length) return { ok: false, reason: 'That column does not exist.' };
            if (columns.length === 1) return { ok: false, reason: 'A table needs at least one column.' };
            const col = columns[c];
            const values = rows.map((r) => r[c]);
            columns.splice(c, 1);
            rows.forEach((r) => r.splice(c, 1));
            push(() => { columns.splice(c, 0, col); rows.forEach((r, i) => r.splice(c, 0, values[i])); }, 'Deleted column "' + col.name + '"');
            return { ok: true };
        }

        function undo() {
            const step = undoStack.pop();
            if (!step) return false;
            step.undo();
            log.pop();
            return true;
        }

        function reset() { while (undo()); }

        return {
            columns, rows, cutRows, original,
            setCell, addRow, deleteRows, renameColumn, deleteColumn, undo, reset,
            canUndo: () => undoStack.length > 0,
            changeCount: () => log.length,
            /** Plain English lines for the confirmation; the list is cut at MAX_CHANGES_LISTED. */
            changes: () => (log.length > MAX_CHANGES_LISTED ? log.slice(0, MAX_CHANGES_LISTED).concat('... and ' + (log.length - MAX_CHANGES_LISTED) + ' more changes') : log.slice()),
        };
    }

    // ------------------------------------------------------------------ writers

    function plain(v) {
        if (v === null || v === undefined) return null;
        if (typeof v === 'bigint') return v >= BigInt(Number.MIN_SAFE_INTEGER) && v <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(v) : v.toString();
        if (typeof v === 'number') return Number.isFinite(v) ? v : String(v);
        if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString();
        if (v instanceof Uint8Array) return Array.from(v.subarray(0, 64), (b) => b.toString(16).padStart(2, '0')).join('') + (v.length > 64 ? '...' : '');
        if (typeof v === 'object') { try { return JSON.parse(JSON.stringify(v, (_, x) => (typeof x === 'bigint' ? x.toString() : x))); } catch { return String(v); } }
        return v;
    }

    function csvCell(v) {
        const p = plain(v);
        if (p === null) return '';
        let s = typeof p === 'object' ? JSON.stringify(p) : String(p);
        // Text a spreadsheet would run as a formula (=, +, -, @, tab, carriage return first) gets a leading apostrophe; numbers keep their sign.
        if (typeof p === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
        return /[",\r\n]/.test(s) || /^\s|\s$/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }

    /** The text a cell shows in the editor: no value is an empty string, big integers and dates are written out, bytes are hex. */
    function cellText(v) {
        const p = plain(v);
        if (p === null) return '';
        return typeof p === 'object' ? JSON.stringify(p) : String(p);
    }

    /** Serialises the model. Throws when the output would pass MAX_OUTPUT_CHARS. */
    function serialize(model, format) {
        if (!FORMATS.includes(format)) throw new Error('Unknown format ' + format);
        const names = model.columns.map((c) => c.name);
        const out = [];
        let size = 0;
        const add = (s) => { size += s.length + 2; if (size > MAX_OUTPUT_CHARS) throw new Error('The result is too large to save.'); out.push(s); };
        const object = (row) => { const o = Object.create(null); names.forEach((n, i) => { o[n] = plain(row[i]); }); return o; };
        if (format === 'csv') {
            add(names.map(csvCell).join(','));
            model.rows.forEach((r) => add(r.map(csvCell).join(',')));
            return out.join('\r\n') + '\r\n';
        }
        if (format === 'jsonl') {
            model.rows.forEach((r) => add(JSON.stringify(object(r))));
            return out.join('\n') + (out.length ? '\n' : '');
        }
        add('[');
        model.rows.forEach((r, i) => add('  ' + JSON.stringify(object(r)) + (i < model.rows.length - 1 ? ',' : '')));
        add(']');
        return out.join('\n') + '\n';
    }

    /** What can be written for a file extension: the default format, the choices, and the sentence the panel shows. */
    function savePlan(ext) {
        const e = String(ext || '').toLowerCase();
        if (e === 'jsonl' || e === 'ndjson') return { formats: ['jsonl'], note: 'Saved as JSON Lines, the same format as the original.' };
        if (e === 'json') return { formats: ['json'], note: 'Saved as JSON, an array of objects.' };
        return { formats: ['csv', 'jsonl'], note: 'The original binary format is not rewritten. The copy is saved as CSV or JSON Lines; column types, labels and file metadata are not kept. Text cells that start with =, +, - or @ get a leading apostrophe so a spreadsheet does not run them as formulas.' };
    }

    function saveName(fileName, format) {
        // eslint-disable-next-line no-control-regex
        const base = String(fileName || 'data').replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '').slice(0, 120) || 'data';
        return base + '-edited.' + format;
    }

    /** A JSON file qualifies for grid editing when it is an array of flat objects. Returns { columns, rows } or null. */
    function tableFromJson(text) {
        let value;
        try { value = JSON.parse(String(text)); } catch { return null; }
        if (!Array.isArray(value) || value.length === 0) return null;
        const names = [];
        const seen = new Set();
        for (const item of value.slice(0, MAX_ROWS)) {
            if (item === null || typeof item !== 'object' || Array.isArray(item)) return null;
            for (const k of Object.keys(item)) {
                const v = item[k];
                if (v !== null && typeof v === 'object') return null;
                if (!seen.has(k)) { if (names.length >= MAX_COLUMNS) return null; seen.add(k); names.push(k); }
            }
        }
        if (names.length === 0) return null;
        const typeOf = (k) => {
            const kinds = new Set(value.slice(0, MAX_ROWS).map((o) => (Object.prototype.hasOwnProperty.call(o, k) && o[k] !== null ? typeof o[k] : null)).filter(Boolean));
            if (kinds.size !== 1) return kinds.size === 0 ? 'string' : 'mixed';
            const only = Array.from(kinds)[0];
            return only === 'number' ? 'double' : only === 'boolean' ? 'boolean' : 'string';
        };
        return {
            columns: names.map((n) => ({ name: n, type: typeOf(n) })),
            rows: value.slice(0, MAX_ROWS).map((o) => names.map((n) => (Object.prototype.hasOwnProperty.call(o, n) ? o[n] : null))),
            totalRows: value.length,
        };
    }

    return { MAX_ROWS, MAX_COLUMNS, MAX_CELL_CHARS, FORMATS, kindOf, coerce, checkName, cellText, createModel, serialize, savePlan, saveName, tableFromJson };
});
