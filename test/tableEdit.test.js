import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const T = require('../src/webview/engines/editorsData/tableEditCore.js');

const table = () => ({
    columns: [{ name: 'id', type: 'int64' }, { name: 'name', type: 'string' }, { name: 'score', type: 'double' }, { name: 'ok', type: 'boolean' }, { name: 'when', type: 'timestamp[ms]' }],
    rows: [[1, 'ann', 1.5, true, new Date(0)], [2, 'bob', null, false, null], [3, 'cy', 3, null, null]],
});

describe('kindOf and coerce', () => {
    it('maps type names to kinds', () => {
        expect(T.kindOf('int32')).toBe('int');
        expect(T.kindOf('uint8')).toBe('int');
        expect(T.kindOf('double')).toBe('float');
        expect(T.kindOf('str12')).toBe('string');
        expect(T.kindOf('logical')).toBe('bool');
        expect(T.kindOf('timestamp[ms]')).toBeNull();
        expect(T.kindOf('struct<a:int>')).toBeNull();
        expect(T.kindOf(undefined)).toBeNull();
    });
    it('checks integers and refuses hostile numbers', () => {
        expect(T.coerce('int', ' 42 ')).toEqual({ ok: true, value: 42 });
        expect(T.coerce('int', '')).toEqual({ ok: true, value: null });
        for (const bad of ['1.5', '1e3', '0x10', 'NaN', 'Infinity', '9007199254740993', '12345678901234567890', '--1', '1 2']) expect(T.coerce('int', bad).ok).toBe(false);
    });
    it('checks floats', () => {
        expect(T.coerce('float', '-1.5e3')).toEqual({ ok: true, value: -1500 });
        for (const bad of ['NaN', 'Infinity', '1e999', 'abc', '1,5', '.']) expect(T.coerce('float', bad).ok).toBe(false);
    });
    it('checks booleans and strings and read-only kinds', () => {
        expect(T.coerce('bool', 'YES').value).toBe(true);
        expect(T.coerce('bool', '0').value).toBe(false);
        expect(T.coerce('bool', 'maybe').ok).toBe(false);
        expect(T.coerce('string', '').value).toBe('');
        expect(T.coerce('string', 'x'.repeat(T.MAX_CELL_CHARS + 1)).ok).toBe(false);
        expect(T.coerce(null, '1').ok).toBe(false);
    });
});

describe('model edits and undo', () => {
    it('edits a cell, lists the change and undoes it', () => {
        const m = T.createModel(table());
        expect(m.setCell(0, 0, '10')).toEqual({ ok: true, changed: true });
        expect(m.rows[0][0]).toBe(10);
        expect(m.changes()[0]).toContain('Row 1, id');
        expect(m.setCell(0, 0, '10').changed).toBe(false);
        expect(m.changeCount()).toBe(1);
        expect(m.undo()).toBe(true);
        expect(m.rows[0][0]).toBe(1);
        expect(m.undo()).toBe(false);
    });
    it('refuses wrong types, read-only columns and out-of-range cells without changing anything', () => {
        const m = T.createModel(table());
        expect(m.setCell(0, 0, 'abc').ok).toBe(false);
        expect(m.setCell(0, 4, '2020').ok).toBe(false);
        expect(m.setCell(99, 0, '1').ok).toBe(false);
        expect(m.setCell(0, -1, '1').ok).toBe(false);
        expect(m.setCell(1.5, 0, '1').ok).toBe(false);
        expect(m.changeCount()).toBe(0);
    });
    it('adds and deletes rows and restores them in place', () => {
        const m = T.createModel(table());
        expect(m.addRow(1)).toEqual({ ok: true, index: 1 });
        expect(m.rows).toHaveLength(4);
        expect(m.rows[1]).toEqual([null, '', null, null, null]);
        expect(m.deleteRows([0, 3, 3, 99, -1])).toEqual({ ok: true, count: 2 });
        expect(m.rows.map((r) => r[1])).toEqual(['', 'bob']);
        m.undo();
        expect(m.rows.map((r) => r[1])).toEqual(['ann', '', 'bob', 'cy']);
        m.undo();
        expect(m.rows).toHaveLength(3);
        expect(m.deleteRows([]).ok).toBe(false);
    });
    it('renames and deletes columns with checks', () => {
        const m = T.createModel(table());
        expect(m.renameColumn(1, 'id').ok).toBe(false);
        expect(m.renameColumn(1, '  ').ok).toBe(false);
        expect(m.renameColumn(1, 'a\nb').ok).toBe(false);
        expect(m.renameColumn(1, 'x'.repeat(201)).ok).toBe(false);
        expect(m.renameColumn(1, 'full name').ok).toBe(true);
        expect(m.deleteColumn(2).ok).toBe(true);
        expect(m.columns.map((c) => c.name)).toEqual(['id', 'full name', 'ok', 'when']);
        expect(m.rows[0]).toHaveLength(4);
        m.reset();
        expect(m.columns.map((c) => c.name)).toEqual(['id', 'name', 'score', 'ok', 'when']);
        expect(m.rows[0][2]).toBe(1.5);
        expect(m.changeCount()).toBe(0);
    });
    it('keeps at least one column', () => {
        const m = T.createModel({ columns: [{ name: 'a', type: 'string' }], rows: [['x']] });
        expect(m.deleteColumn(0).ok).toBe(false);
    });
    it('caps the edit window at 100000 rows and says how many were left out', () => {
        const rows = Array.from({ length: T.MAX_ROWS + 5 }, (_, i) => [i]);
        const m = T.createModel({ columns: [{ name: 'n', type: 'int32' }], rows, totalRows: 250000 });
        expect(m.rows).toHaveLength(T.MAX_ROWS);
        expect(m.cutRows).toBe(150000);
        expect(m.addRow().ok).toBe(false);
    });
    it('rejects unreadable tables', () => {
        expect(() => T.createModel(null)).toThrow();
        expect(() => T.createModel({ columns: [], rows: [] })).toThrow();
        expect(() => T.createModel({ columns: Array.from({ length: T.MAX_COLUMNS + 1 }, (_, i) => ({ name: 'c' + i, type: 'int' })), rows: [] })).toThrow();
    });
    it('limits the change list', () => {
        const m = T.createModel({ columns: [{ name: 'n', type: 'int32' }], rows: Array.from({ length: 300 }, (_, i) => [i]) });
        for (let i = 0; i < 300; i++) m.setCell(i, 0, String(i + 1000));
        const list = m.changes();
        expect(list).toHaveLength(201);
        expect(list[200]).toContain('100 more');
    });
});

describe('writers', () => {
    it('writes csv with quoting, bigint, dates and bytes', () => {
        const m = T.createModel({ columns: [{ name: 'a,b', type: 'string' }, { name: 'n', type: 'int64' }, { name: 'd', type: 'timestamp' }, { name: 'raw', type: 'binary' }], rows: [['he said "hi"\nok', 10n, new Date(0), new Uint8Array([1, 255])]] });
        const csv = T.serialize(m, 'csv');
        expect(csv).toBe('"a,b",n,d,raw\r\n"he said ""hi""\nok",10,1970-01-01T00:00:00.000Z,01ff\r\n');
    });
    it('writes jsonl and json that parse back, with hostile keys kept as data', () => {
        const m = T.createModel({ columns: [{ name: '__proto__', type: 'string' }, { name: 'n', type: 'double' }], rows: [['x', 1.5], ['y', null]] });
        const lines = T.serialize(m, 'jsonl').trim().split('\n').map((l) => JSON.parse(l));
        expect(Object.keys(lines[0])).toEqual(['__proto__', 'n']);
        expect(lines[1].n).toBeNull();
        expect(({}).x).toBeUndefined();
        const arr = JSON.parse(T.serialize(m, 'json'));
        expect(arr).toHaveLength(2);
        expect(JSON.parse(T.serialize(T.createModel({ columns: [{ name: 'a', type: 'int' }], rows: [] }), 'json'))).toEqual([]);
    });
    it('writes big integers exactly and shows cells as text', () => {
        const m = T.createModel({ columns: [{ name: 'n', type: 'int64' }], rows: [[5n], [9007199254740993n]] });
        expect(T.serialize(m, 'jsonl')).toBe('{"n":5}\n{"n":"9007199254740993"}\n');
        expect(T.cellText(9007199254740993n)).toBe('9007199254740993');
        expect(T.cellText(null)).toBe('');
        expect(T.cellText({ a: 1n })).toBe('{"a":"1"}');
        expect(m.setCell(0, 0, '5').changed).toBe(false);
    });
    it('refuses unknown formats', () => {
        expect(() => T.serialize(T.createModel(table()), 'xlsx')).toThrow();
    });
    it('plans the save by extension', () => {
        expect(T.savePlan('ndjson').formats).toEqual(['jsonl']);
        expect(T.savePlan('json').formats).toEqual(['json']);
        expect(T.savePlan('parquet').formats).toEqual(['csv', 'jsonl']);
        expect(T.savePlan('parquet').note).toContain('original binary format is not rewritten');
        expect(T.saveName('../a/b.parquet', 'csv')).toBe('_a_b-edited.csv');
        expect(T.saveName('.hidden.dta', 'jsonl')).toBe('hidden-edited.jsonl');
    });
});

describe('tableFromJson', () => {
    it('accepts an array of flat objects', () => {
        const t = T.tableFromJson('[{"a":1,"b":"x"},{"a":2.5,"c":true}]');
        expect(t.columns.map((c) => c.name)).toEqual(['a', 'b', 'c']);
        expect(t.columns.map((c) => c.type)).toEqual(['double', 'string', 'boolean']);
        expect(t.rows[1]).toEqual([2.5, null, true]);
    });
    it('rejects nested, non-array, empty and malformed input', () => {
        for (const bad of ['[{"a":{"b":1}}]', '[{"a":[1]}]', '{"a":1}', '[]', '[1,2]', '[null]', '[{}]', '{bad', '']) expect(T.tableFromJson(bad)).toBeNull();
    });
    it('marks mixed types as not editable', () => {
        const t = T.tableFromJson('[{"a":1},{"a":"x"}]');
        expect(T.kindOf(t.columns[0].type)).toBeNull();
    });
});
