/* SQLite row editing, pure logic: decides whether a table can be edited, checks a list of changes, and builds the statements.
 * Every statement is made here from names the database itself reported (quoted with quoteIdent) and bound parameters; no value
 * and no name from the person is ever joined into SQL as text. A table is edited by its rowid when it has one, otherwise by its
 * primary key; a view, a virtual table and a table with neither are refused with the reason. Each statement also carries a
 * readable copy of itself (values shown as literals) for the confirm step. No DOM.
 * Loaded in the page and, inside the worker's Blob, as self.UVSqliteEdit; in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./sqliteCore.js'));
    else root.UVSqliteEdit = factory(root.UVSqliteCore);
})(typeof self !== 'undefined' ? self : this, function (core) {
    'use strict';

    const LIMITS = Object.freeze({ maxOps: 5000, maxText: 1000000, maxKeyText: 100000, maxShown: 60 });
    const ROWID_NAMES = ['rowid', '_rowid_', 'oid'];
    const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

    class EditError extends Error {}
    const fail = (message) => { throw new EditError(message); };

    /**
     * Whether a table can be edited, and how rows are told apart.
     * @param {{ type: string, sql: string|null, columns: Array<{name: string, pk: number, hidden: number}>, hasRowid: boolean }} info
     *   from the database: sqlite_master type and sql, pragma table_xinfo (hidden 2 and 3 are generated), and whether `rowid` can be read
     * @returns {{ editable: boolean, reason: string, by: 'rowid'|'key'|'', keyColumns: string[], columns: Array<{name: string, generated: boolean}> }}
     */
    function describeTable(info) {
        const columns = (info.columns || []).filter((c) => c.hidden !== 1).map((c) => ({ name: c.name, generated: c.hidden === 2 || c.hidden === 3, pk: c.pk }));
        const out = { editable: false, reason: '', by: '', keyColumns: [], columns: columns.map((c) => ({ name: c.name, generated: c.generated })) };
        if (info.type === 'view') { out.reason = 'A view has no rows of its own, so it cannot be edited. Edit the table behind it.'; return out; }
        if (info.type !== 'table') { out.reason = 'Only tables can be edited.'; return out; }
        if (/^\s*create\s+virtual\s+table/i.test(String(info.sql || ''))) { out.reason = 'A virtual table is managed by its module and cannot be edited here.'; return out; }
        const keyColumns = columns.filter((c) => c.pk > 0).sort((a, b) => a.pk - b.pk).map((c) => c.name);
        const shadowed = columns.some((c) => ROWID_NAMES.includes(c.name.toLowerCase()));
        if (info.hasRowid && !shadowed) return Object.assign(out, { editable: true, by: 'rowid', keyColumns });
        if (keyColumns.length > 0) return Object.assign(out, { editable: true, by: 'key', keyColumns });
        out.reason = info.hasRowid
            ? 'This table has a column named like the row id and no primary key, so rows cannot be told apart safely. It cannot be edited.'
            : 'This table has no row id (WITHOUT ROWID) and no primary key, so rows cannot be told apart. It cannot be edited.';
        return out;
    }

    /** A value as the person gave it: { kind: 'null' } or { kind: 'text'|'number', text }. Returns the value to bind. */
    function bindValue(spec) {
        if (!spec || typeof spec.kind !== 'string') fail('Choose a value type.');
        if (spec.kind === 'null') return null;
        if (typeof spec.text !== 'string') fail('Enter a value.');
        if (spec.kind === 'text') {
            if (spec.text.length > LIMITS.maxText) fail('The text is too long.');
            return spec.text;
        }
        if (spec.kind === 'number') {
            const raw = spec.text.trim();
            if (!NUMBER.test(raw) || !Number.isFinite(Number(raw))) fail('"' + raw.slice(0, 40) + '" is not a valid number.');
            const n = Number(raw);
            if (/^[+-]?\d+$/.test(raw) && !Number.isSafeInteger(n)) fail('That integer is too large to enter here.');
            return n;
        }
        return fail('That value type cannot be written.');
    }

    function literal(value) {
        if (value === null) return 'NULL';
        if (typeof value === 'number') return String(value);
        const shown = value.length > LIMITS.maxShown ? value.slice(0, LIMITS.maxShown) + '...' : value;
        return "'" + shown.replace(/'/g, "''").replace(/\n/g, '\\n') + "'";
    }

    /** Builds SQL text and a readable copy together, so placeholders are never searched for inside names. */
    function writer() {
        const w = { sql: '', text: '', params: [] };
        w.raw = (s) => { w.sql += s; w.text += s; return w; };
        w.bind = (value) => { w.sql += '?'; w.text += literal(value); w.params.push(value); return w; };
        return w;
    }

    function keyClause(w, plan, key) {
        if (!Array.isArray(key)) fail('A row key is missing.');
        if (plan.by === 'rowid') {
            if (key.length !== 1 || typeof key[0] !== 'number' || !Number.isSafeInteger(key[0])) fail('The row id is not valid.');
            w.raw(' WHERE rowid = ').bind(key[0]);
            return;
        }
        if (key.length !== plan.keyColumns.length) fail('The primary key does not match the table.');
        w.raw(' WHERE ');
        key.forEach((v, i) => {
            const textKey = typeof v === 'string';
            if (!(textKey || (typeof v === 'number' && Number.isFinite(v))) || (textKey && v.length > LIMITS.maxKeyText)) fail('This row has a key that is too long or not plain text or a number, so it cannot be edited here.');
            if (i > 0) w.raw(' AND ');
            w.raw(core.quoteIdent(plan.keyColumns[i])).raw(' = ').bind(v);
        });
    }

    function writableColumn(plan, name) {
        const column = plan.columns.find((c) => c.name === name);
        if (!column) fail('The table has no column named "' + String(name).slice(0, 60) + '".');
        if (column.generated) fail('The column "' + column.name + '" is generated and cannot be changed.');
        return column;
    }

    /**
     * Builds the statements for a list of changes: { op: 'update', key, column, value } | { op: 'insert', values: [{ column, value }] } |
     * { op: 'delete', key }. Returns [{ sql, params, text, expect }] where `expect` is the number of rows the statement must change.
     * Throws EditError for anything not valid.
     */
    function buildStatements(table, plan, ops) {
        if (!plan || !plan.editable) fail(plan && plan.reason ? plan.reason : 'This table cannot be edited.');
        if (!Array.isArray(ops) || ops.length === 0) fail('There are no changes to apply.');
        if (ops.length > LIMITS.maxOps) fail('There are too many changes at once.');
        const t = core.quoteIdent(table);
        return ops.map((op) => {
            if (!op || typeof op !== 'object') fail('A change is not valid.');
            const w = writer();
            if (op.op === 'update') {
                const column = writableColumn(plan, op.column);
                w.raw('UPDATE ' + t + ' SET ' + core.quoteIdent(column.name) + ' = ').bind(bindValue(op.value));
                keyClause(w, plan, op.key);
                return { sql: w.sql, params: w.params, text: w.text, expect: 1 };
            }
            if (op.op === 'delete') {
                w.raw('DELETE FROM ' + t);
                keyClause(w, plan, op.key);
                return { sql: w.sql, params: w.params, text: w.text, expect: 1 };
            }
            if (op.op === 'insert') {
                const values = Array.isArray(op.values) ? op.values : [];
                if (values.length === 0) { w.raw('INSERT INTO ' + t + ' DEFAULT VALUES'); return { sql: w.sql, params: w.params, text: w.text, expect: 1 }; }
                const seen = new Set();
                const names = values.map((v) => {
                    if (!v || typeof v !== 'object') fail('A change is not valid.');
                    const column = writableColumn(plan, v.column);
                    if (seen.has(column.name)) fail('The column "' + column.name + '" is given twice.');
                    seen.add(column.name);
                    return column.name;
                });
                w.raw('INSERT INTO ' + t + ' (' + names.map(core.quoteIdent).join(', ') + ') VALUES (');
                values.forEach((v, i) => { if (i > 0) w.raw(', '); w.bind(bindValue(v.value)); });
                w.raw(')');
                return { sql: w.sql, params: w.params, text: w.text, expect: 1 };
            }
            return fail('A change is not valid.');
        });
    }

    return { LIMITS, EditError, describeTable, bindValue, buildStatements };
});
