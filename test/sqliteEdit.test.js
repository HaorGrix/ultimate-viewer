import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const E = require('../src/webview/sqliteEdit.js');

const col = (name, pk = 0, hidden = 0) => ({ name, pk, hidden });
const table = (columns, extra = {}) => E.describeTable({ type: 'table', sql: 'CREATE TABLE t (x)', columns, hasRowid: true, ...extra });
const text = (s) => ({ kind: 'text', text: s });

describe('sqlite edit: which tables can be edited', () => {
    it('edits a rowid table by rowid and a keyed WITHOUT ROWID table by key', () => {
        expect(table([col('id', 1), col('name')])).toMatchObject({ editable: true, by: 'rowid', keyColumns: ['id'] });
        expect(table([col('a', 2), col('b', 1)], { hasRowid: false })).toMatchObject({ editable: true, by: 'key', keyColumns: ['b', 'a'] });
    });
    it('refuses views, virtual tables, no-key tables and says why', () => {
        const view = E.describeTable({ type: 'view', sql: 'CREATE VIEW v AS SELECT 1', columns: [col('a')], hasRowid: false });
        expect(view.editable).toBe(false);
        expect(view.reason).toMatch(/view/);
        expect(E.describeTable({ type: 'table', sql: 'CREATE VIRTUAL TABLE f USING fts5(a)', columns: [col('a')], hasRowid: true }).editable).toBe(false);
        const none = table([col('a')], { hasRowid: false });
        expect(none.editable).toBe(false);
        expect(none.reason).toMatch(/WITHOUT ROWID/);
        expect(E.describeTable({ type: 'index', sql: null, columns: [], hasRowid: false }).editable).toBe(false);
    });
    it('does not trust the word rowid when a column is named like it', () => {
        expect(table([col('rowid'), col('x')]).editable).toBe(false);
        expect(table([col('oid'), col('id', 1)])).toMatchObject({ editable: true, by: 'key' });
    });
    it('marks generated columns and skips hidden ones', () => {
        const plan = table([col('a'), col('g', 0, 3), col('h', 0, 1)]);
        expect(plan.columns).toEqual([{ name: 'a', generated: false }, { name: 'g', generated: true }]);
    });
});

describe('sqlite edit: statements', () => {
    const plan = table([col('id', 1), col('name'), col('g', 0, 2)]);
    it('builds parameterised update, insert and delete', () => {
        const [u, i, d, def] = E.buildStatements('t', plan, [
            { op: 'update', key: [7], column: 'name', value: text("O'Brien") },
            { op: 'insert', values: [{ column: 'id', value: { kind: 'number', text: '5' } }, { column: 'name', value: { kind: 'null' } }] },
            { op: 'delete', key: [7] },
            { op: 'insert', values: [] },
        ]);
        expect(u).toMatchObject({ sql: 'UPDATE "t" SET "name" = ? WHERE rowid = ?', params: ["O'Brien", 7], text: `UPDATE "t" SET "name" = 'O''Brien' WHERE rowid = 7` });
        expect(i).toMatchObject({ sql: 'INSERT INTO "t" ("id", "name") VALUES (?, ?)', params: [5, null] });
        expect(d).toMatchObject({ sql: 'DELETE FROM "t" WHERE rowid = ?', params: [7] });
        expect(def.sql).toBe('INSERT INTO "t" DEFAULT VALUES');
    });
    it('uses the primary key for WITHOUT ROWID tables', () => {
        const keyed = table([col('a', 1), col('b', 2), col('c')], { hasRowid: false });
        const [u] = E.buildStatements('t', keyed, [{ op: 'update', key: ['x', 2], column: 'c', value: text('v') }]);
        expect(u.sql).toBe('UPDATE "t" SET "c" = ? WHERE "a" = ? AND "b" = ?');
        expect(u.params).toEqual(['v', 'x', 2]);
        expect(() => E.buildStatements('t', keyed, [{ op: 'delete', key: [{ t: 'blob' }, 1] }])).toThrow(/key/);
        expect(() => E.buildStatements('t', keyed, [{ op: 'delete', key: ['x'] }])).toThrow(/primary key/);
    });
    it('quotes hostile table and column names and never puts values into the SQL', () => {
        const names = ['x"; DROP TABLE t; --', 'a" OR "1"="1', "o'x", 'q?mark', 'é 中', ' '];
        const hostile = table(names.map((n, i) => col(n, i === 0 ? 1 : 0)));
        for (const name of names) {
            const [u] = E.buildStatements('t"; DELETE FROM u; --', hostile, [{ op: 'update', key: [1], column: name, value: text("'); DROP TABLE t; --") }]);
            expect(u.sql).toBe('UPDATE "t""; DELETE FROM u; --" SET "' + name.replace(/"/g, '""') + '" = ? WHERE rowid = ?');
            expect(u.sql).not.toContain('DROP TABLE t; --\'');
            expect(u.params[0]).toBe("'); DROP TABLE t; --");
            expect(u.text).toContain("'''); DROP TABLE t; --'");
        }
        const [i] = E.buildStatements('t', hostile, [{ op: 'insert', values: [{ column: names[0], value: text('1') }] }]);
        expect(i.sql).toBe('INSERT INTO "t" ("x""; DROP TABLE t; --") VALUES (?)');
    });
    it('rejects unknown, generated and repeated columns, bad numbers and bad shapes', () => {
        const bad = [
            { op: 'update', key: [1], column: 'nope', value: text('x') },
            { op: 'update', key: [1], column: 'g', value: text('x') },
            { op: 'insert', values: [{ column: 'name', value: text('a') }, { column: 'name', value: text('b') }] },
            { op: 'update', key: [1], column: 'name', value: { kind: 'number', text: '1; DROP TABLE t' } },
            { op: 'update', key: [1], column: 'name', value: { kind: 'number', text: '9007199254740993' } },
            { op: 'update', key: [1], column: 'name', value: { kind: 'number', text: '1e999' } },
            { op: 'update', key: [1], column: 'name', value: { kind: 'blob', text: 'x' } },
            { op: 'update', key: [1.5], column: 'name', value: text('x') },
            { op: 'update', key: ['1'], column: 'name', value: text('x') },
            { op: 'update', key: [], column: 'name', value: text('x') },
            { op: 'update', column: 'name', value: text('x') },
            { op: 'drop' }, null, 'x',
        ];
        for (const op of bad) expect(() => E.buildStatements('t', plan, [op]), JSON.stringify(op)).toThrow(E.EditError);
        expect(() => E.buildStatements('t', plan, [])).toThrow();
        expect(() => E.buildStatements('t', plan, new Array(5001).fill({ op: 'delete', key: [1] }))).toThrow(/too many/);
        expect(() => E.buildStatements('t', { editable: false, reason: 'A view has no rows.' }, [{ op: 'delete', key: [1] }])).toThrow(/view/);
    });
    it('keeps numbers as numbers', () => {
        expect(E.bindValue({ kind: 'number', text: ' -1.5e3 ' })).toBe(-1500);
        expect(E.bindValue({ kind: 'number', text: '.5' })).toBe(0.5);
    });
});
