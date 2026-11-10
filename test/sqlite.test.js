import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadSql, sampleDatabase, hostileDatabase, damagedDatabases, TINY_PNG, pseudoRandomBytes } from '../scripts/sqlite-samples.mjs';
import { read } from './bootViewer.js';

const require = createRequire(import.meta.url);
const core = require('../src/webview/sqliteCore.js');
const gridLib = require('../src/webview/sqliteGrid.js');
const view = require('../src/webview/sqliteView.js');
const libs = join(import.meta.dirname, '..', 'src', 'webview', 'libs');

describe('SQLite header and names', () => {
    it('recognises the 16-byte header and nothing shorter or different', () => {
        const ok = new Uint8Array(100);
        ok.set(Array.from('SQLite format 3', (c) => c.charCodeAt(0)), 0);
        expect(core.isSqliteHeader(ok)).toBe(true);
        expect(core.isSqliteHeader(ok.slice(0, 99))).toBe(false);
        const wrong = ok.slice();
        wrong[15] = 0x20;
        expect(core.isSqliteHeader(wrong)).toBe(false);
        expect(core.isSqliteHeader(null)).toBe(false);
        expect(core.isSqliteHeader(new TextEncoder().encode('SQLite format 3 but text'.padEnd(200)))).toBe(false);
    });

    it('quotes identifiers by doubling quotes, and refuses NUL', () => {
        expect(core.quoteIdent('orders')).toBe('"orders"');
        expect(core.quoteIdent('a"b')).toBe('"a""b"');
        expect(core.quoteIdent('x"; DROP TABLE t; --')).toBe('"x""; DROP TABLE t; --"');
        expect(() => core.quoteIdent('a\u0000b')).toThrow();
    });

    it('escapes LIKE wildcards in the filter', () => {
        expect(core.likePattern('50%_off\\')).toBe('%50\\%\\_off\\\\%');
    });
});

describe('statement classifier', () => {
    const allowed = [
        ['select 1', 'select'], ['  SELECT * FROM t;  ', 'select'], ['WITH x AS (SELECT 1) SELECT * FROM x', 'with'], ['values (1), (2)', 'values'],
        ['EXPLAIN QUERY PLAN SELECT 1', 'explain'], ['explain select 1', 'explain'], ['PRAGMA table_info(t)', 'pragma'], ['pragma main.index_list("t")', 'pragma'],
        ["select 'a; b', \"c;d\" from t", 'select'], ['select 1 /* ; DELETE */', 'select'], ['select 1 -- ; DROP TABLE t', 'select'],
        ['select replace(name, "a", "b") from t', 'select'], ['select case when 1 then 2 end', 'select'], ['PRAGMA integrity_check', 'pragma'],
    ];
    it.each(allowed)('allows %s', (sql, kind) => {
        expect(core.classifyStatement(sql)).toEqual({ ok: true, kind });
    });

    const refused = [
        ['DELETE FROM t', 'forbidden'], ['insert into t values (1)', 'forbidden'], ['UPDATE t SET a = 1', 'forbidden'], ["ATTACH DATABASE 'x.db' AS x", 'forbidden'],
        ['DETACH x', 'forbidden'], ['DROP TABLE t', 'forbidden'], ['CREATE TABLE z (a)', 'forbidden'], ['ALTER TABLE t ADD c', 'forbidden'], ['VACUUM', 'forbidden'],
        ['VACUUM INTO "x"', 'forbidden'], ['REINDEX', 'forbidden'], ['ANALYZE', 'forbidden'], ['BEGIN', 'forbidden'], ['COMMIT', 'forbidden'], ['REPLACE INTO t VALUES (1)', 'forbidden'],
        ['WITH x AS (SELECT 1) DELETE FROM t', 'forbidden'], ['WITH x AS (SELECT 1) INSERT INTO t SELECT * FROM x', 'forbidden'], ['EXPLAIN DELETE FROM t', 'forbidden'],
        ["select load_extension('evil')", 'forbidden'], ['SELECT 1; DELETE FROM t', 'multiple'], ['SELECT 1; SELECT 2', 'multiple'],
        ['PRAGMA query_only = OFF', 'pragma-set'], ['PRAGMA query_only=0', 'pragma-set'], ['PRAGMA journal_mode=WAL', 'pragma-set'], ['PRAGMA wal_checkpoint', 'pragma-name'],
        ['PRAGMA writable_schema', 'pragma-name'], ['PRAGMA optimize', 'pragma-name'], ['', 'empty'], [' ; ; ', 'empty'], ['-- only a comment', 'empty'],
        ['select "unterminated', 'quote'], ['select 1 /* open', 'comment'], ['select [open', 'bracket'], ['EXPLAIN PRAGMA table_info(t)', 'explain'], ['(select 1)', 'start'], ['123', 'start'],
        ['SAVEPOINT a', 'forbidden'], ['ROLLBACK', 'forbidden'], ['RELEASE a', 'forbidden'], ['x'.repeat(100001), 'too-long'],
    ];
    it.each(refused)('refuses %s', (sql, code) => {
        const verdict = core.classifyStatement(sql);
        expect(verdict.ok).toBe(false);
        expect(verdict.code).toBe(code);
        expect(core.REASONS[code]).toBeTruthy();
    });

    it('refuses anything that is not text', () => {
        expect(core.classifyStatement(null).code).toBe('not-text');
        expect(core.classifyStatement(5).code).toBe('not-text');
    });

    it('names the forbidden word in the message', () => {
        expect(core.classifyStatement('delete from t').reason).toBe('This viewer is read-only. DELETE is not allowed.');
    });
});

describe('browse and count queries', () => {
    const columns = ['id', 'na"me', 'notes'];

    it('binds the filter, limit and offset, and quotes every name', () => {
        const q = core.buildBrowse({ table: 'my"table', columns, sort: { column: 'na"me', dir: 'desc' }, filter: "x' OR 1=1 --", limit: 100, offset: 200 });
        expect(q.sql).toBe('SELECT * FROM "my""table" WHERE (CAST("id" AS TEXT) LIKE :pattern ESCAPE \'\\\' OR CAST("na""me" AS TEXT) LIKE :pattern ESCAPE \'\\\' OR CAST("notes" AS TEXT) LIKE :pattern ESCAPE \'\\\') ORDER BY "na""me" DESC LIMIT :limit OFFSET :offset');
        expect(q.params).toEqual({ ':limit': 100, ':offset': 200, ':pattern': "%x' OR 1=1 --%" });
        expect(q.sql).not.toContain('1=1');
    });

    it('has no WHERE without a filter and no pattern parameter', () => {
        const q = core.buildBrowse({ table: 't', columns, limit: 50, offset: 0 });
        expect(q.sql).toBe('SELECT * FROM "t" LIMIT :limit OFFSET :offset');
        expect(q.params).toEqual({ ':limit': 50, ':offset': 0 });
    });

    it('refuses a sort column the table does not have and a bad page range', () => {
        expect(() => core.buildBrowse({ table: 't', columns, sort: { column: 'zzz', dir: 'asc' }, limit: 10, offset: 0 })).toThrow(/sort column/);
        expect(() => core.buildBrowse({ table: 't', columns, limit: 0, offset: 0 })).toThrow();
        expect(() => core.buildBrowse({ table: 't', columns, limit: 10, offset: -1 })).toThrow();
        expect(() => core.buildBrowse({ table: 't', columns, limit: 1.5, offset: 0 })).toThrow();
    });

    it('limits the filter to the first columns', () => {
        const many = Array.from({ length: 500 }, (_, i) => 'c' + i);
        const q = core.buildBrowse({ table: 't', columns: many, filter: 'a', limit: 10, offset: 0 });
        expect(q.sql.match(/LIKE/g)).toHaveLength(core.MAX_FILTER_COLUMNS);
    });

    it('bounds the count', () => {
        const q = core.buildCount({ table: 't', columns, filter: '' });
        expect(q.sql).toBe('SELECT COUNT(*) FROM (SELECT 1 FROM "t" LIMIT :cap)');
        expect(q.params[':cap']).toBe(core.COUNT_CAP + 1);
        expect(core.boundedCount(12)).toEqual({ n: 12, capped: false });
        expect(core.boundedCount(core.COUNT_CAP + 1)).toEqual({ n: core.COUNT_CAP, capped: true });
        expect(core.formatCount({ n: 1234, capped: false })).toBe('1,234');
        expect(core.formatCount({ n: core.COUNT_CAP, capped: true })).toBe('1,000,000+');
    });
});

describe('paging', () => {
    it('counts pages, clamps and gives offsets and ranges', () => {
        expect(core.pageCount(0, 100)).toBe(1);
        expect(core.pageCount(100, 100)).toBe(1);
        expect(core.pageCount(101, 100)).toBe(2);
        expect(core.clampPage(0, 250, 100)).toBe(1);
        expect(core.clampPage(9, 250, 100)).toBe(3);
        expect(core.clampPage('x', 250, 100)).toBe(1);
        expect(core.offsetFor(3, 100)).toBe(200);
        expect(core.pageRange(3, 100, 250)).toEqual({ from: 201, to: 250 });
        expect(core.pageRange(1, 100, 0)).toEqual({ from: 0, to: 0 });
    });

    it('draws only the rows in view', () => {
        expect(gridLib.visibleRange(0, 280, 10000, 28, 8)).toEqual({ first: 0, last: 18 });
        expect(gridLib.visibleRange(28000, 280, 10000, 28, 8)).toEqual({ first: 992, last: 1018 });
        expect(gridLib.visibleRange(0, 280, 5, 28, 8)).toEqual({ first: 0, last: 4 });
        expect(gridLib.visibleRange(0, 280, 0, 28, 8)).toEqual({ first: -1, last: -1 });
        expect(gridLib.columnWidth('a')).toBe(120);
        expect(gridLib.columnWidth('x'.repeat(100))).toBe(280);
    });
});

describe('values, BLOBs and CSV', () => {
    it('recognises raster images and never SVG', () => {
        expect(core.imageMime(TINY_PNG)).toBe('image/png');
        expect(core.imageMime(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0]))).toBe('image/jpeg');
        expect(core.imageMime(new TextEncoder().encode('GIF89a....'))).toBe('image/gif');
        expect(core.imageMime(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBeNull();
        expect(core.imageMime(pseudoRandomBytes(64, 99).fill(1, 0, 4))).toBeNull();
    });

    it('previews bytes as hex and as a dump', () => {
        expect(core.hexPreview(Uint8Array.from([0x89, 0x50, 0x4e, 0x47]), 16)).toBe('89 50 4E 47');
        expect(core.hexPreview(new Uint8Array(40), 4)).toBe('00 00 00 00 ...');
        const dump = core.hexDump(new TextEncoder().encode('Hello, SQLite world!'));
        expect(dump.split('\n')).toHaveLength(2);
        expect(dump.startsWith('000000  48 65 6C 6C 6F')).toBe(true);
        expect(dump).toContain('Hello, SQLite wo');
        expect(core.formatBytes(2048)).toBe('2.0 KB');
    });

    it('sends numbers and short text as they are, and tags long text, BLOBs and big integers', () => {
        const budget = { chars: 100000 };
        expect(core.wireValue(null, budget)).toBeNull();
        expect(core.wireValue(5, budget)).toBe(5);
        expect(core.wireValue('hi', budget)).toBe('hi');
        expect(core.wireValue(5n, budget)).toBe(5);
        expect(core.wireValue(9223372036854775807n, budget)).toEqual({ t: 'big', s: '9223372036854775807' });
        const long = core.wireValue('x'.repeat(30000), budget);
        expect(long.t).toBe('text');
        expect(long.s).toHaveLength(core.TEXT_CELL_MAX);
        expect(long.n).toBe(30000);
        const blob = core.wireValue(TINY_PNG, budget);
        expect(blob).toMatchObject({ t: 'blob', n: TINY_PNG.length, img: 'image/png' });
        expect(blob.data).toHaveLength(TINY_PNG.length);
        const big = core.wireValue(new Uint8Array(core.IMAGE_MAX_BYTES + 10).fill(1, 0, 3), budget);
        expect(big.head).toHaveLength(core.BLOB_HEAD_BYTES);
        expect(big.data).toBeUndefined();
        const image = new Uint8Array(core.IMAGE_MAX_BYTES + 10);
        image.set(TINY_PNG, 0);
        expect(core.wireValue(image, budget).data).toBeUndefined();
    });

    it('stops sending text when the result budget is spent', () => {
        const budget = { chars: 5 };
        expect(core.wireValue('abcdef', budget)).toBe('abcdef');
        expect(core.wireValue('more text', budget)).toEqual({ t: 'text', s: '', n: 9 });
    });

    it('shows NULL, numbers, text and BLOBs on one line', () => {
        expect(core.cellDisplay(null)).toBe('NULL');
        expect(core.cellDisplay(3.5)).toBe('3.5');
        expect(core.cellDisplay('a\nb\tc')).toBe('a b c');
        expect(core.cellDisplay('y'.repeat(500))).toHaveLength(core.TEXT_PREVIEW_CHARS + 1);
        expect(core.cellDisplay({ t: 'blob', n: 2048, head: Uint8Array.from([1, 2]), img: null })).toBe('[BLOB 2.0 KB] 01 02');
        expect(core.cellDisplay({ t: 'big', s: '99' })).toBe('99');
        expect(core.cellIsExpandable('short')).toBe(false);
        expect(core.cellIsExpandable('line\nbreak')).toBe(true);
        expect(core.cellIsExpandable({ t: 'blob', n: 1, head: new Uint8Array(1) })).toBe(true);
        expect(core.cellCopyText(null)).toBe('');
        expect(core.cellCopyText({ t: 'text', s: 'abc', n: 9 })).toBe('abc');
    });

    it('encodes CSV with quoting, a formula guard and BLOB markers', () => {
        expect(core.csvField(null)).toBe('');
        expect(core.csvField(12)).toBe('12');
        expect(core.csvField(-12)).toBe('-12');
        expect(core.csvField(-5n)).toBe('-5');
        expect(core.csvField('plain')).toBe('plain');
        expect(core.csvField('a,b')).toBe('"a,b"');
        expect(core.csvField('say "hi"\nnow')).toBe('"say ""hi""\nnow"');
        expect(core.csvField('=SUM(A1)')).toBe("'=SUM(A1)");
        expect(core.csvField('+1 555')).toBe("'+1 555");
        expect(core.csvField('-cmd')).toBe("'-cmd");
        expect(core.csvField('@here')).toBe("'@here");
        expect(core.csvField(new Uint8Array(7))).toBe('[BLOB 7 bytes]');
        expect(core.csvLine(['a', 1, null])).toBe('a,1,\r\n');
    });

    it('makes safe export file names', () => {
        expect(core.exportFileName('shop-orders', 'csv')).toBe('shop-orders.csv');
        expect(core.exportFileName('../../etc/passwd', 'csv')).toBe('.._.._etc_passwd.csv'.replace(/^\.+/, ''));
        expect(core.exportFileName('a:b*c?d', 'csv')).toBe('a_b_c_d.csv');
        expect(core.exportFileName('', 'csv')).toBe('export.csv');
        expect(core.exportFileName('.hidden', 'csv')).toBe('hidden.csv');
        expect(core.exportFileName('x'.repeat(300), 'csv')).toHaveLength(104);
    });
});

describe('view helpers', () => {
    it('finds the worker files next to the script, whatever the query string', () => {
        const urls = view.assetUrls('https://file+.vscode-resource.vscode-cdn.net/ext/src/webview/sqliteView.js?v=abc');
        expect(urls).toEqual({
            lib: 'https://file+.vscode-resource.vscode-cdn.net/ext/src/webview/libs/sql-wasm-browser.js',
            wasm: 'https://file+.vscode-resource.vscode-cdn.net/ext/src/webview/libs/sqljs/sql-wasm-browser.wasm',
            core: 'https://file+.vscode-resource.vscode-cdn.net/ext/src/webview/sqliteCore.js',
            edit: 'https://file+.vscode-resource.vscode-cdn.net/ext/src/webview/sqliteEdit.js',
            worker: 'https://file+.vscode-resource.vscode-cdn.net/ext/src/webview/sqliteWorker.js',
        });
    });

    it('registers one viewer for the eight extensions and detects a renamed database by its header', () => {
        const registry = require('../src/webview/registry.js').createRegistry();
        view.registerWith(registry, () => ({}));
        const entry = registry.get('sqlite');
        expect(entry.extensions).toEqual(['db', 'sqlite', 'sqlite3', 'db3', 's3db', 'sl3', 'gpkg', 'sdb']);
        const header = new Uint8Array(200);
        header.set(Array.from('SQLite format 3', (c) => c.charCodeAt(0)), 0);
        expect(entry.detect({ fileData: { bytes: header } })).toBe('sqlite');
        expect(entry.detect({ fileData: { bytes: new Uint8Array(200) } })).toBeNull();
        expect(entry.detect({ fileData: { bytes: null } })).toBeNull();
    });
});

describe('size cap and header check', () => {
    const t = (key, vars) => key.replace(/\{(\w+)\}/g, (m, name) => String(vars[name]));
    const win = { document: { getElementById: () => null } };
    const viewFor = (bytes) => view.createSqliteView({ t, fileData: { name: 'big.db', bytes }, showPane: () => undefined }, win);

    it('refuses a database above 200 MB with a clear message, before reading it', async () => {
        const bytes = new Uint8Array(core.MAX_DB_BYTES + 1);
        await expect(viewFor(bytes).render()).rejects.toThrow('This database is 200.0 MB. Databases above 200.0 MB are not opened, because the whole file is held in memory.');
    });

    it('refuses a file that lacks the SQLite header', async () => {
        await expect(viewFor(new Uint8Array(5000)).render()).rejects.toThrow(/does not start with the SQLite header/);
    });

    it('refuses an empty load', async () => {
        await expect(viewFor(null).render()).rejects.toThrow(/No file content/);
    });
});

/** Runs the real worker script in this process, with the real sql.js, and answers like the page's client would. */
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

describe('database worker, against a real database', () => {
    let SQL;
    let sample;
    let w;
    beforeAll(async () => {
        SQL = await loadSql();
        sample = sampleDatabase(SQL);
        w = startWorker();
        const opened = await w.ask('open', { bytes: sample.slice(), wasm: w.wasm.buffer.slice(w.wasm.byteOffset, w.wasm.byteOffset + w.wasm.byteLength) });
        expect(opened.ok).toBe(true);
    });

    it('lists tables, views and indexes, without the engine\'s own tables', async () => {
        const { result } = await w.ask('schema');
        const names = result.objects.map((o) => o.type + ':' + o.name);
        expect(names).toEqual(expect.arrayContaining(['table:customers', 'table:orders', 'table:files', 'view:big_orders', 'index:idx_orders_customer', 'table:odd "name" table']));
        expect(names.some((n) => n.includes('sqlite_'))).toBe(false);
        expect(result.truncated).toBe(false);
    });

    it('describes columns, keys, foreign keys and indexes', async () => {
        const answer = await w.ask('objectInfo', { name: 'orders' });
        expect(answer.error).toBeUndefined();
        const { result } = answer;
        expect(result.sql).toContain('CREATE TABLE orders');
        expect(result.columns.map((c) => c.name)).toEqual(['id', 'customer_id', 'total', 'placed']);
        expect(result.columns[0].pk).toBe(1);
        expect(result.columns[1].not_null).toBe(1);
        expect(result.foreignKeys[0]).toMatchObject({ ref: 'customers', src: 'customer_id', dst: 'id', on_delete: 'CASCADE' });
        expect(result.indexes.find((i) => i.name === 'idx_orders_customer').columns).toEqual(['customer_id']);
        const index = (await w.ask('objectInfo', { name: 'idx_orders_customer' })).result;
        expect(index).toMatchObject({ type: 'index', tbl: 'orders', unique: false });
        expect(index.columns).toEqual([{ name: 'customer_id' }]);
    });

    it('counts rows, bounded, with and without a filter', async () => {
        expect((await w.ask('count', { table: 'customers' })).result).toEqual({ n: 250, capped: false });
        expect((await w.ask('count', { table: 'orders' })).result).toEqual({ n: 1200, capped: false });
        expect((await w.ask('count', { table: 'customers', filter: 'Grace' })).result.n).toBeGreaterThan(0);
        expect((await w.ask('count', { table: 'nope' })).ok).toBe(false);
    });

    it('pages, sorts and filters', async () => {
        const first = (await w.ask('page', { table: 'orders', limit: 100, offset: 0 })).result;
        expect(first.columns).toEqual(['id', 'customer_id', 'total', 'placed']);
        expect(first.rows).toHaveLength(100);
        expect(first.rows[0][0]).toBe(1);
        const third = (await w.ask('page', { table: 'orders', limit: 100, offset: 200 })).result;
        expect(third.rows[0][0]).toBe(201);
        const sorted = (await w.ask('page', { table: 'orders', sort: { column: 'id', dir: 'desc' }, limit: 5, offset: 0 })).result;
        expect(sorted.rows.map((r) => r[0])).toEqual([1200, 1199, 1198, 1197, 1196]);
        const filtered = (await w.ask('page', { table: 'customers', filter: 'Hopper', limit: 100, offset: 0 })).result;
        expect(filtered.rows.length).toBeGreaterThan(0);
        expect(filtered.rows.every((r) => r.some((v) => typeof v === 'string' && v.includes('Hopper')))).toBe(true);
    });

    it('treats a filter as data, never as SQL', async () => {
        const attack = (await w.ask('page', { table: 'customers', filter: "' OR 1=1; DROP TABLE customers; --", limit: 100, offset: 0 })).result;
        expect(attack.rows).toHaveLength(0);
        expect((await w.ask('count', { table: 'customers' })).result.n).toBe(250);
        const percent = (await w.ask('page', { table: 'customers', filter: '%', limit: 100, offset: 0 })).result;
        expect(percent.rows).toHaveLength(0);
    });

    it('refuses a sort column or table that is not there', async () => {
        expect((await w.ask('page', { table: 'orders', sort: { column: 'id"; DROP TABLE orders; --', dir: 'asc' }, limit: 5, offset: 0 })).ok).toBe(false);
        expect((await w.ask('page', { table: 'sqlite_master"; --', limit: 5, offset: 0 })).ok).toBe(false);
        expect((await w.ask('page', { table: 'odd "name" table', limit: 5, offset: 0 })).result.rows).toHaveLength(2);
    });

    it('shows BLOBs, images, NULLs, long text and 64-bit integers', async () => {
        const files = (await w.ask('page', { table: 'files', limit: 10, offset: 0 })).result.rows;
        expect(files[0][2]).toMatchObject({ t: 'blob', img: 'image/png' });
        expect(files[1][2]).toMatchObject({ t: 'blob', n: 300, img: null });
        expect(files[2][2]).toBeNull();
        const long = (await w.ask('page', { table: 'customers', sort: { column: 'id', dir: 'asc' }, limit: 5, offset: 0 })).result.rows[4][3];
        expect(long).toMatchObject({ t: 'text', n: 50000 });
        const nums = (await w.ask('page', { table: 'nums', limit: 10, offset: 0 })).result.rows;
        expect(nums[0][0]).toEqual({ t: 'big', s: '9223372036854775807' });
        expect(nums[1][0]).toBe(-5);
    });

    it('runs a read statement and stops at the row cap', async () => {
        const small = (await w.ask('sql', { sql: 'SELECT id, name FROM customers WHERE id <= 3 ORDER BY id' })).result;
        expect(small.columns).toEqual(['id', 'name']);
        expect(small.rows).toHaveLength(3);
        expect(small.truncated).toBe(false);
        const capped = (await w.ask('sql', { sql: 'WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c LIMIT 50000) SELECT x FROM c' })).result;
        expect(capped.rows).toHaveLength(core.RESULT_ROW_CAP);
        expect(capped.truncated).toBe(true);
        expect(capped.rowCap).toBe(core.RESULT_ROW_CAP);
        expect((await w.ask('sql', { sql: 'PRAGMA table_info(orders)' })).result.rows).toHaveLength(4);
        expect((await w.ask('sql', { sql: 'EXPLAIN QUERY PLAN SELECT * FROM orders' })).result.rows.length).toBeGreaterThan(0);
    });

    it('refuses to change anything, in the classifier and in the engine', async () => {
        for (const sql of ['DELETE FROM customers', "ATTACH DATABASE ':memory:' AS x", 'DROP TABLE orders', 'INSERT INTO files VALUES (9, "x", NULL)', 'PRAGMA query_only = OFF', 'SELECT 1; SELECT 2', "SELECT load_extension('x')"]) {
            const answer = await w.ask('sql', { sql });
            expect(answer.ok, sql).toBe(false);
        }
        expect((await w.ask('count', { table: 'customers' })).result.n).toBe(250);
        const flag = (await w.ask('sql', { sql: 'PRAGMA journal_mode' })).result;
        expect(flag.rows).toHaveLength(1);
    });

    it('exports the current result as CSV with a BOM, quoting and the formula guard', async () => {
        const { result } = await w.ask('exportCsv', { source: 'table', table: 'customers', sort: { column: 'id', dir: 'asc' }, filter: '', limit: 1 });
        expect(Array.from(result.bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
        const text = new TextDecoder().decode(result.bytes.slice(3));
        const lines = text.split('\r\n');
        expect(lines[0]).toBe('id,name,email,notes');
        expect(text).toContain('"Tricky, ""quoted""\nname"');
        expect(text).toContain("'=SUM(A1:A9)");
        expect(result.rows).toBe(250);
        expect(result.truncated).toBe(false);
        const blobs = new TextDecoder().decode((await w.ask('exportCsv', { source: 'sql', sql: 'SELECT data FROM files ORDER BY id' })).result.bytes.slice(3));
        expect(blobs).toContain('[BLOB 300 bytes]');
        expect((await w.ask('exportCsv', { source: 'sql', sql: 'DELETE FROM files' })).ok).toBe(false);
    });

    it('rejects unknown requests', async () => {
        expect((await w.ask('constructor', {})).ok).toBe(false);
        expect((await w.ask('nothing', {})).ok).toBe(false);
    });
});

describe('database worker, against damaged and hostile files', () => {
    let SQL;
    beforeAll(async () => { SQL = await loadSql(); });

    const open = async (bytes) => {
        const w = startWorker();
        const wasm = w.wasm.buffer.slice(w.wasm.byteOffset, w.wasm.byteOffset + w.wasm.byteLength);
        return { w, opened: await w.ask('open', { bytes: bytes.slice(), wasm }) };
    };

    it('refuses a file of random bytes, a header followed by garbage, a bare header and a database cut in half', async () => {
        const damaged = damagedDatabases(sampleDatabase(SQL));
        for (const name of ['corrupt.db', 'garbage-after-header.sqlite', 'header-only.db', 'truncated.sqlite']) {
            const { opened } = await open(damaged[name]);
            expect(opened.ok, name).toBe(false);
            expect(opened.error, name).toMatch(/not a readable SQLite database/);
        }
    });

    it('opens a database whose data pages are noise and reports the damage when a table is read', async () => {
        const damaged = damagedDatabases(sampleDatabase(SQL));
        const { w, opened } = await open(damaged['damaged-pages.sqlite']);
        expect(opened.ok).toBe(true);
        const answers = [];
        for (const table of ['customers', 'orders', 'files']) answers.push(await w.ask('page', { table, limit: 100, offset: 0 }));
        expect(answers.every((a) => !a.ok)).toBe(true);
        expect(answers.some((a) => /malformed|corrupt|disk image|not a database/i.test(a.error))).toBe(true);
    });

    it('lists thousands of tables without trouble', async () => {
        const { w, opened } = await open(hostileDatabase(SQL, 1500));
        expect(opened.ok).toBe(true);
        const { result } = await w.ask('schema');
        expect(result.objects.filter((o) => o.type === 'table')).toHaveLength(1500);
        expect(result.objects.some((o) => o.name === 'forever' && o.type === 'view')).toBe(true);
    });
});
