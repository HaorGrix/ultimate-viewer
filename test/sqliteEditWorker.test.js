import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadSql } from '../scripts/sqlite-samples.mjs';

const require = createRequire(import.meta.url);
const web = join(import.meta.dirname, '..', 'src', 'webview');
const libs = join(web, 'libs');
const read = (name) => readFileSync(join(web, name), 'utf8');

/** The real worker with the real sql.js, answering like the page's client. */
function startWorker() {
    const fakeSelf = {};
    new Function('self', 'module', read('sqliteCore.js'))(fakeSelf, undefined);
    new Function('self', 'module', read('sqliteEdit.js'))(fakeSelf, undefined);
    const init = require(join(libs, 'sql-wasm-browser.js'));
    const wasm = readFileSync(join(libs, 'sqljs', 'sql-wasm-browser.wasm'));
    fakeSelf.initSqlJs = (config) => init({ ...config, wasmBinary: wasm });
    new Function('self', read('sqliteWorker.js'))(fakeSelf);
    let id = 0;
    const ask = (op, payload) => new Promise((resolve) => {
        const mine = ++id;
        fakeSelf.postMessage = (message) => { if (message.id === mine) resolve(message); };
        fakeSelf.onmessage({ data: { id: mine, op, payload } });
    });
    return { ask, wasm };
}

const text = (s) => ({ kind: 'text', text: s });

describe('database worker: row editing', () => {
    let SQL;
    let w;
    beforeAll(async () => {
        SQL = await loadSql();
        const db = new SQL.Database();
        db.run('CREATE TABLE people (id INTEGER PRIMARY KEY, name TEXT NOT NULL, note TEXT)');
        db.run("INSERT INTO people (name, note) VALUES ('Ada', 'a'), ('Grace', 'g')");
        db.run('CREATE TABLE loose (a, b)');
        db.run("INSERT INTO loose VALUES (1, 'x'), (1, 'x')");
        db.run('CREATE TABLE keyed (k TEXT PRIMARY KEY, v) WITHOUT ROWID');
        db.run("INSERT INTO keyed VALUES ('one', 1)");
        db.run('CREATE TABLE "x"" ; DROP TABLE people; --" (id INTEGER PRIMARY KEY, "c""d" TEXT)');
        db.run('CREATE VIEW v AS SELECT * FROM people');
        db.run('CREATE TABLE child (id INTEGER PRIMARY KEY, p INTEGER REFERENCES people(id))');
        const bytes = db.export();
        db.close();
        w = startWorker();
        const opened = await w.ask('open', { bytes, wasm: w.wasm.buffer.slice(w.wasm.byteOffset, w.wasm.byteOffset + w.wasm.byteLength) });
        expect(opened.ok).toBe(true);
    });

    it('reports a plan per table and refuses views with a reason', async () => {
        expect((await w.ask('editPlan', { table: 'people' })).result).toMatchObject({ editable: true, by: 'rowid', keyColumns: ['id'] });
        expect((await w.ask('editPlan', { table: 'keyed' })).result).toMatchObject({ editable: true, by: 'key', keyColumns: ['k'] });
        expect((await w.ask('editPlan', { table: 'loose' })).result).toMatchObject({ editable: true, by: 'rowid', keyColumns: [] });
        const view = (await w.ask('editPlan', { table: 'v' })).result;
        expect(view.editable).toBe(false);
        expect(view.reason).toMatch(/view/);
        expect((await w.ask('editPlan', { table: 'missing' })).ok).toBe(false);
    });

    it('pages with row ids for rowid tables', async () => {
        const { result } = await w.ask('page', { table: 'people', limit: 10, offset: 0, withRowid: true });
        expect(result.columns).toEqual(['id', 'name', 'note']);
        expect(result.rowids).toEqual([1, 2]);
        expect(result.rows[0]).toEqual([1, 'Ada', 'a']);
        const keyed = (await w.ask('page', { table: 'keyed', limit: 10, offset: 0, withRowid: true })).result;
        expect(keyed.rowids).toBeUndefined();
    });

    it('stays read-only for everything except applyEdits', async () => {
        const answer = await w.ask('sql', { sql: "UPDATE people SET name = 'x'" });
        expect(answer.ok).toBe(false);
        expect((await w.ask('lockState')).result.queryOnly).toBe(true);
    });

    it('applies updates, inserts and deletes in one transaction and exports the result', async () => {
        const done = await w.ask('applyEdits', {
            table: 'people',
            ops: [
                { op: 'update', key: [1], column: 'name', value: text("Ada L'; DROP TABLE people; --") },
                { op: 'insert', values: [{ column: 'name', value: text('Linus') }, { column: 'note', value: { kind: 'null' } }] },
                { op: 'delete', key: [2] },
            ],
        });
        expect(done.error).toBeUndefined();
        expect(done.result.applied).toBe(3);
        const page = (await w.ask('page', { table: 'people', limit: 10, offset: 0 })).result;
        expect(page.rows.map((r) => r[1])).toEqual(["Ada L'; DROP TABLE people; --", 'Linus']);
        expect((await w.ask('lockState')).result.queryOnly).toBe(true);
        const exported = (await w.ask('exportDb')).result.bytes;
        const copy = new SQL.Database(exported);
        expect(copy.exec('SELECT name FROM people ORDER BY id')[0].values.map((r) => r[0])).toEqual(["Ada L'; DROP TABLE people; --", 'Linus']);
        expect(copy.exec('PRAGMA integrity_check')[0].values[0][0]).toBe('ok');
        copy.close();
        expect((await w.ask('lockState')).result.queryOnly).toBe(true);
    });

    it('rolls everything back when one change fails', async () => {
        const before = (await w.ask('page', { table: 'people', limit: 10, offset: 0 })).result.rows;
        const failed = await w.ask('applyEdits', {
            table: 'people',
            ops: [{ op: 'update', key: [1], column: 'name', value: text('changed') }, { op: 'update', key: [999], column: 'name', value: text('ghost') }],
        });
        expect(failed.ok).toBe(false);
        expect(failed.error).toMatch(/exactly one row/);
        const notNull = await w.ask('applyEdits', { table: 'people', ops: [{ op: 'update', key: [1], column: 'name', value: { kind: 'null' } }] });
        expect(notNull.ok).toBe(false);
        expect((await w.ask('page', { table: 'people', limit: 10, offset: 0 })).result.rows).toEqual(before);
        expect((await w.ask('lockState')).result.queryOnly).toBe(true);
    });

    it('enforces foreign keys during an edit', async () => {
        const bad = await w.ask('applyEdits', { table: 'child', ops: [{ op: 'insert', values: [{ column: 'p', value: { kind: 'number', text: '12345' } }] }] });
        expect(bad.ok).toBe(false);
        expect(bad.error).toMatch(/FOREIGN KEY/i);
    });

    it('edits key-based and key-less rowid tables, and hostile names', async () => {
        expect((await w.ask('applyEdits', { table: 'keyed', ops: [{ op: 'update', key: ['one'], column: 'v', value: { kind: 'number', text: '2' } }] })).ok).toBe(true);
        expect((await w.ask('page', { table: 'keyed', limit: 5, offset: 0 })).result.rows).toEqual([['one', 2]]);
        const hostile = 'x" ; DROP TABLE people; --';
        expect((await w.ask('applyEdits', { table: hostile, ops: [{ op: 'insert', values: [{ column: 'c"d', value: text('v') }] }] })).ok).toBe(true);
        expect((await w.ask('page', { table: hostile, limit: 5, offset: 0 })).result.rows).toEqual([[1, 'v']]);
        expect((await w.ask('count', { table: 'people' })).ok).toBe(true);
        const loose = await w.ask('applyEdits', { table: 'loose', ops: [{ op: 'delete', key: [1] }] });
        expect(loose.ok).toBe(true);
        expect((await w.ask('count', { table: 'loose' })).result.n).toBe(1);
    });

    it('refuses edits to views and bad requests, and trusts nothing from the page', async () => {
        for (const table of ['v', 'missing']) {
            expect((await w.ask('applyEdits', { table, ops: [{ op: 'insert', values: [] }] })).ok, table).toBe(false);
        }
        const bad = [
            { table: 'people', ops: [{ op: 'update', key: [1], column: 'name"; DROP TABLE people; --', value: text('x') }] },
            { table: 'people', ops: [{ op: 'raw', sql: 'DROP TABLE people' }] },
            { table: 'people', ops: [] },
            { table: 'people' },
            { table: 'people', ops: [{ op: 'delete', key: ['1 OR 1=1'] }] },
        ];
        for (const payload of bad) expect((await w.ask('applyEdits', payload)).ok, JSON.stringify(payload)).toBe(false);
        expect((await w.ask('count', { table: 'people' })).result.n).toBe(2);
    });
});
