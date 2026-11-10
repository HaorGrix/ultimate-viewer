import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { parquetBytes, arrowBytes, avroBytes, hostile, bigParquetBytes, BIG_INT } from '../../scripts/data-samples.mjs';

vi.setConfig({ testTimeout: 60000 });

const require = createRequire(import.meta.url);
const T = require('../../src/webview/engines/convert/tableConvert.js');
const M = require('../../src/webview/engines/convert/tableModel.js');
const Q = require('../../src/webview/engines/convert/tableSqlite.js');
const Sources = require('../../src/webview/dataSources.js');
const XLSX = require('../../src/webview/libs/xlsx.full.min.js');
const initSqlJs = require('../../src/webview/libs/sql-wasm-browser.js');

const libs = join(__dirname, '..', '..', 'src', 'webview', 'libs');
const lib = (file, name) => { new vm.Script(readFileSync(join(libs, file), 'utf8')).runInThisContext(); return globalThis[name]; };
const enc = (s) => new TextEncoder().encode(s);
const dec = (b) => new TextDecoder().decode(b);
let SQL;

beforeAll(async () => {
    SQL = await initSqlJs({ wasmBinary: readFileSync(join(libs, 'sqljs', 'sql-wasm-browser.wasm')) });
    T.configure({ SQL, XLSX, Sources, win: { UVParquetLib: lib('hyparquet.iife.js', 'UVParquetLib'), UVArrowLib: lib('arrow.iife.js', 'UVArrowLib') } });
});

const ok = async (ext, format, bytes) => {
    const r = await T.convert(ext, format, bytes);
    if (!r.ok) throw new Error(r.error.message);
    return r;
};
const CSV = 'id,name,score,when\r\n1,Ann,1.5,2024-01-02\r\n2,"Bob, Jr.",-3,2024-02-03\r\n3,"Line\nbreak",,2024-03-04\r\n';

describe('menu', () => {
    it('offers table targets for table sources and nothing for others', () => {
        const csv = T.targetsFor('csv').map((t) => t.format);
        expect(csv).toEqual(expect.arrayContaining(['csv-bom', 'csv-semicolon', 'tsv', 'json', 'jsonl', 'sql', 'md', 'html', 'xlsx', 'ods', 'schema']));
        expect(T.targetsFor('tsv').map((t) => t.format)).not.toContain('tsv');
        expect(T.targetsFor('jsonl').map((t) => t.format)).not.toContain('jsonl');
        expect(T.targetsFor('parquet').map((t) => t.format)).not.toContain('xlsx');
        for (const e of ['pq', 'parq', 'feather', 'arrows', 'avro', 'ndjson', 'xls', 'xlsm', 'ods']) expect(T.targetsFor(e).length, e).toBeGreaterThan(5);
        expect(T.targetsFor('png')).toEqual([]);
        expect(T.targetsFor('orc')).toEqual([]);
    });
});

describe('CSV, TSV, JSON and JSON Lines', () => {
    it('csv to json: values keep their meaning and the guessed types are reported', async () => {
        const r = await ok('csv', 'json', enc(CSV));
        const rows = JSON.parse(dec(r.data));
        expect(rows).toEqual([{ id: 1, name: 'Ann', score: 1.5, when: '2024-01-02' }, { id: 2, name: 'Bob, Jr.', score: -3, when: '2024-02-03' }, { id: 3, name: 'Line\nbreak', score: null, when: '2024-03-04' }]);
        expect(r.warnings.join(' ')).toMatch(/Text has no types/);
    });

    it('round trips csv to jsonl to csv', async () => {
        const jl = await ok('csv', 'jsonl', enc(CSV));
        const back = await ok('jsonl', 'csv', jl.data);
        const a = M.parseDelimited(dec(back.data), ',', 100).rows;
        expect(a[0]).toEqual(['id', 'name', 'score', 'when']);
        expect(a[2][1]).toBe('Bob, Jr.');
        expect(a[3][1]).toBe('Line\nbreak');
        expect(a[3][2]).toBe('');
    });

    it('leading zeros stay text and a plain minus sign number is not mangled by the formula guard', async () => {
        const r = await ok('csv', 'tsv', enc('zip,delta\n00123,-5\n02134,=1+1\n'));
        const text = dec(r.data);
        expect(text).toContain('00123\t-5');
        expect(text).toContain("'=1+1");
        expect(r.warnings.join(' ')).toMatch(/leading apostrophe/);
    });

    it('64-bit integers beyond 2^53 become strings in JSON with a warning, and stay exact in SQL', async () => {
        const src = enc('{"id": 9007199254740993, "n": 1}\n{"id": 12345678901234567890, "n": 2}\n');
        const j = await ok('jsonl', 'json', src);
        const rows = JSON.parse(dec(j.data));
        expect(rows[0].id).toBe('9007199254740993');
        expect(rows[1].id).toBe('12345678901234567890');
        expect(rows[0].n).toBe(1);
        expect(j.warnings.join(' ')).toMatch(/2 integers beyond 2\^53/);
        const s = await ok('jsonl', 'sql', src);
        expect(dec(s.data)).toContain('(9007199254740993, 1)');
    });

    it('reads utf-16, windows-1252 and utf-8 with BOM, and writes utf-8 with or without a BOM', async () => {
        const u16 = new Uint8Array(2 + CSV.length * 2);
        u16.set([0xff, 0xfe]);
        for (let i = 0; i < CSV.length; i++) { u16[2 + i * 2] = CSV.charCodeAt(i) & 255; u16[3 + i * 2] = CSV.charCodeAt(i) >> 8; }
        expect(dec((await ok('csv', 'csv', u16)).data)).toContain('"Bob, Jr."');
        const latin = Uint8Array.from([...enc('name\n'), 0x63, 0x61, 0x66, 0xe9, 0x0a]);
        const l = await ok('csv', 'csv-bom', latin);
        expect(Array.from(l.data.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
        expect(dec(l.data.slice(3))).toContain('café');
        expect(l.warnings.join(' ')).toMatch(/Windows-1252/);
        const noBom = await ok('csv', 'csv', latin);
        expect(noBom.data[0]).not.toBe(0xef);
        const semi = await ok('csv', 'csv-semicolon', enc('a;b\n1;2\n'));
        expect(dec(semi.data)).toBe('a;b\r\n1;2\r\n');
    });

    it('writes markdown and html with escaping and sql with escaped literals', async () => {
        const src = enc('t\n"a|b <script>&\'x\'"\n');
        const md = dec((await ok('csv', 'md', src)).data);
        expect(md).toContain('a\\|b \\<script>\\&');
        const html = dec((await ok('csv', 'html', src)).data);
        expect(html).toContain('a|b &lt;script&gt;&amp;&#39;x&#39;');
        expect(html).not.toContain('<script>');
        const sql = dec((await ok('csv', 'sql', src)).data);
        expect(sql).toContain("'a|b <script>&''x'''");
        const db = new SQL.Database();
        db.exec(sql);
        expect(db.exec('SELECT t FROM data')[0].values[0][0]).toBe("a|b <script>&'x'");
        db.close();
    });

    it('rejects malformed input with a plain message and never throws', async () => {
        for (const [ext, text] of [['json', '{"a":1}'], ['json', '[1,2'], ['json', ''], ['jsonl', 'not json\n{bad'], ['csv', '']]) {
            const r = await T.convert(ext, 'csv', enc(text));
            expect(r.ok, ext + text).toBe(false);
            expect(typeof r.error.message).toBe('string');
        }
        expect((await T.convert('csv', 'nope', enc('a\n1\n'))).ok).toBe(false);
        expect((await T.convert('csv', 'csv', new Uint8Array(0))).ok).toBe(false);
    });

    it('survives hostile shapes: unterminated quotes, ragged rows, deep JSON, proto keys, huge cells and many columns', async () => {
        const open = await ok('csv', 'json', enc('a,b\n1,"never closed\n2,3\n'));
        expect(open.warnings.join(' ')).toMatch(/never closed/);
        const ragged = await ok('csv', 'json', enc('a,b\n1\n2,3,4\n'));
        expect(JSON.parse(dec(ragged.data))[1].column_3).toBe(4);
        expect(ragged.warnings.join(' ')).toMatch(/different number of cells/);
        expect((await T.convert('json', 'csv', enc('['.repeat(200) + ']'.repeat(200)))).ok).toBe(false);
        const proto = await ok('jsonl', 'json', enc('{"__proto__": {"x": 1}, "constructor": 2}\n'));
        expect(Object.keys(JSON.parse(dec(proto.data))[0])).toEqual(['__proto__', 'constructor']);
        const big = 'x'.repeat(8 * 1024 * 1024);
        const cell = await ok('csv', 'jsonl', enc('c\n' + big + '\n'));
        expect(dec(cell.data).length).toBeGreaterThan(big.length);
        const wide = Array.from({ length: 3000 }, (_, i) => 'c' + i).join(',') + '\n' + Array.from({ length: 3000 }, (_, i) => i).join(',') + '\n';
        const w = await ok('csv', 'json', enc(wide));
        expect(Object.keys(JSON.parse(dec(w.data))[0]).length).toBe(2000);
        expect(w.warnings.join(' ')).toMatch(/2000 columns/);
        const longSheet = await ok('csv', 'xlsx', enc('c\n' + 'y'.repeat(40000) + '\n'));
        expect(longSheet.warnings.join(' ')).toMatch(/32,767/);
    });

    it('rows past the text row cap are cut and the warning says so', async () => {
        const lines = ['n'];
        for (let i = 0; i < 1000005; i++) lines.push(String(i));
        const r = await ok('csv', 'jsonl', enc(lines.join('\n')));
        expect(dec(r.data).split('\n').length - 1).toBe(1000000);
        expect(r.warnings.join(' ')).toMatch(/first 1,000,000 rows/);
    });
});

describe('spreadsheets', () => {
    it('csv to xlsx and ods and back: values, numbers and text survive; formulas are not created', async () => {
        const src = enc('id,name,flag\n1,Ann,true\n2,=SUM(A1),false\n9007199254740993,x,\n');
        for (const fmt of ['xlsx', 'ods']) {
            const r = await ok('csv', fmt, src);
            const wb = XLSX.read(r.data, { type: 'array', cellDates: true });
            const aoa = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null });
            expect(aoa[0]).toEqual(['id', 'name', 'flag']);
            expect(aoa[1]).toEqual([1, 'Ann', true]);
            expect(aoa[2][1]).toBe('=SUM(A1)');
            expect(wb.Sheets[wb.SheetNames[0]].B3.f).toBeUndefined();
            expect(aoa[3][0]).toBe('9007199254740993');
            expect(r.warnings.join(' ')).toMatch(/2\^53/);
            const back = await ok(fmt, 'csv', r.data);
            expect(dec(back.data)).toContain('Ann');
        }
    });

    it('reads xlsx as a source and says only the first sheet is used', async () => {
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['a', 'b'], [1, 'x']]), 'One');
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['z'], [2]]), 'Two');
        const bytes = new Uint8Array(XLSX.write(wb, { bookType: 'xlsx', type: 'array' }));
        const r = await ok('xlsx', 'json', bytes);
        expect(JSON.parse(dec(r.data))).toEqual([{ a: 1, b: 'x' }]);
        expect(r.warnings.join(' ')).toMatch(/2 sheets/);
        expect((await T.convert('xlsx', 'csv', bytes.slice(0, 40))).ok).toBe(false);
    });
});

describe('Parquet, Arrow and Avro', () => {
    it('parquet converts to csv, json, jsonl, sql, md and html with exact 64-bit handling', async () => {
        const bytes = parquetBytes(50);
        const j = await ok('parquet', 'json', bytes);
        const rows = JSON.parse(dec(j.data));
        expect(rows).toHaveLength(50);
        expect(rows[0].id).toBe(BIG_INT.toString());
        expect(rows[1].id).toBe(2);
        expect(j.warnings.join(' ')).toMatch(/beyond 2\^53/);
        expect(Array.isArray(rows[1].tags)).toBe(true);
        const c = await ok('parquet', 'csv', bytes);
        const parsed = M.parseDelimited(dec(c.data), ',', 1000).rows;
        expect(parsed).toHaveLength(51);
        expect(parsed[1][0]).toBe(BIG_INT.toString());
        expect(c.warnings.join(' ')).toMatch(/Column types are not kept/);
        for (const f of ['jsonl', 'sql', 'md', 'html', 'tsv', 'schema']) expect((await ok('parquet', f, bytes)).data.length, f).toBeGreaterThan(100);
        const sql = dec((await ok('parquet', 'sql', bytes)).data);
        const db = new SQL.Database();
        db.exec(sql);
        expect(db.exec('SELECT count(*) FROM data')[0].values[0][0]).toBe(50);
        db.close();
    });

    it('arrow file, arrow stream and avro convert, and a damaged file is refused', async () => {
        for (const [ext, bytes] of [['arrow', arrowBytes('file', 30)], ['feather', arrowBytes('file', 30)], ['arrows', arrowBytes('stream', 30)], ['avro', await avroBytes('null', 30)]]) {
            const r = await ok(ext, 'jsonl', bytes);
            expect(dec(r.data).trim().split('\n'), ext).toHaveLength(30);
        }
        for (const [ext, bytes] of [['parquet', hostile.parquetTruncated()], ['parquet', hostile.parquetBadMagic()], ['arrow', hostile.arrowJunk()], ['arrow', hostile.arrowTruncated()]]) {
            const r = await T.convert(ext, 'csv', bytes);
            expect(r.ok, ext).toBe(false);
            expect(r.error.message.length).toBeGreaterThan(5);
        }
        expect((await T.convert('parquet', 'csv', parquetBytes(5).slice(0, 30))).ok).toBe(false);
    });

    it('says "first N rows" when the viewer row cap cuts the table', async () => {
        const r = await ok('parquet', 'csv', bigParquetBytes(120000));
        expect(r.warnings.join(' ')).toMatch(/first 100,000 of 120,000 rows/);
        expect(dec(r.data).trimEnd().split('\r\n')).toHaveLength(100001);
    });
});

describe('schema export', () => {
    it('infers types, nullability, enums under 20 values, dates and required keys', async () => {
        const lines = [];
        for (let i = 0; i < 12; i++) lines.push(JSON.stringify({ id: i, status: ['a', 'b', 'c'][i % 3], day: '2024-01-' + String(i + 1).padStart(2, '0'), note: i % 2 ? null : 'x', ratio: i + 0.5, mixed: i % 2 ? 1 : 'one', optional: i === 0 ? 1 : undefined }));
        const r = await ok('jsonl', 'schema', enc(lines.join('\n')));
        const s = JSON.parse(dec(r.data));
        expect(s.$schema).toMatch(/2020-12/);
        const p = s.items.properties;
        expect(p.id).toEqual({ type: 'integer' });
        expect(p.status).toEqual({ type: 'string', enum: ['a', 'b', 'c'] });
        expect(p.day).toEqual({ type: 'string', format: 'date' });
        expect(p.note.type).toEqual(['string', 'null']);
        expect(p.ratio.type).toBe('number');
        expect(p.mixed.type).toEqual(['integer', 'string']);
        expect(s.items.required).toEqual(['id', 'status', 'day', 'ratio', 'mixed']);
        expect(p.id.enum).toBeUndefined();
        expect(r.warnings.join(' ')).toMatch(/enum/);
    });

    it('does not make an enum from a column with 20 or more values', async () => {
        const lines = ['v'];
        for (let r = 0; r < 4; r++) for (let i = 0; i < 20; i++) lines.push('s' + i);
        const s = JSON.parse(dec((await ok('csv', 'schema', enc(lines.join('\n')))).data));
        expect(s.items.properties.v.enum).toBeUndefined();
    });
});

// ---------------------------------------------------------------------------------------------------- SQLite and GeoPackage

function sqliteBytes(statements) {
    const db = new SQL.Database();
    db.exec(statements);
    const bytes = db.export();
    db.close();
    return bytes;
}
const DB = "CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, big INTEGER, score REAL, pic BLOB); CREATE INDEX users_name ON users(name);"
    + "INSERT INTO users VALUES (1, 'O''Brien', 9007199254740993, 1.5, X'00ff10'), (2, 'multi' || char(10) || 'line', 5, NULL, NULL), (3, NULL, -9223372036854775807, 2.25, X'');"
    + 'CREATE TABLE "odd ""name""" (a, b); INSERT INTO "odd ""name""" VALUES (1, \'x\');'
    + 'CREATE VIEW v AS SELECT name FROM users; CREATE TABLE t2 (k TEXT);';

describe('SQLite', () => {
    it('lists tables without loading the engine, in order, and refuses non-databases', () => {
        const bytes = sqliteBytes(DB);
        const items = T.targetsFor('sqlite', bytes);
        expect(items[0].format).toBe('dump');
        const names = Q.listTables(bytes, 'db').map((t) => t.name);
        expect(names).toEqual(['users', 'odd "name"', 't2']);
        expect(items.filter((i) => i.format.startsWith('tbl:csv:'))).toHaveLength(3);
        expect(T.targetsFor('db', enc('not a database at all'.repeat(20)))).toEqual([]);
        expect(T.targetsFor('db')).toEqual([]);
        expect(Q.listTables(bytes.slice(0, 5000), 'db')).not.toBeUndefined();
    });

    it('caps the table list at 50', () => {
        const bytes = sqliteBytes(Array.from({ length: 80 }, (_, i) => 'CREATE TABLE t' + String(i).padStart(2, '0') + ' (a);').join(''));
        expect(Q.listTables(bytes, 'sqlite')).toHaveLength(50);
    });

    it('a table to csv, json, jsonl and sql keeps text, blobs and 64-bit integers', async () => {
        const bytes = sqliteBytes(DB);
        const json = JSON.parse(dec((await ok('sqlite', 'tbl:json:users', bytes)).data));
        expect(json[0]).toMatchObject({ id: 1, name: "O'Brien", big: '9007199254740993', score: 1.5, pic: '00ff10' });
        expect(json[1].name).toBe('multi\nline');
        expect(json[2].big).toBe('-9223372036854775807');
        const csv = await ok('sqlite', 'tbl:csv:users', bytes);
        expect(M.parseDelimited(dec(csv.data), ',', 10).rows[1][2]).toBe('9007199254740993');
        expect(csv.warnings.join(' ')).toMatch(/hexadecimal/);
        const jl = await ok('sqlite', 'tbl:jsonl:odd "name"', bytes);
        expect(dec(jl.data).trim()).toBe('{"a":1,"b":"x"}');
        const sql = await ok('sqlite', 'tbl:sql:users', bytes);
        const copy = new SQL.Database();
        copy.exec(dec(sql.data));
        const original = new SQL.Database(bytes);
        const q = 'SELECT id, name, CAST(big AS TEXT), score, hex(pic) FROM users ORDER BY id';
        expect(copy.exec(q)[0].values).toEqual(original.exec(q)[0].values);
        expect(copy.exec("SELECT name FROM sqlite_master WHERE type='index'")[0].values).toEqual([['users_name']]);
        copy.close(); original.close();
    });

    it('the whole database dumps to SQL that rebuilds it, with views, and warns about what it leaves out', async () => {
        const bytes = sqliteBytes(DB + "PRAGMA writable_schema=ON; INSERT INTO sqlite_master VALUES ('table','ft','ft',0,'CREATE VIRTUAL TABLE ft USING fts5(x)');");
        const r = await ok('sqlite', 'dump', bytes);
        const copy = new SQL.Database();
        const text = dec(r.data);
        expect(text).toMatch(/^PRAGMA foreign_keys=OFF;/);
        copy.exec(text);
        expect(copy.exec("SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'ft%' ORDER BY name")[0].values.flat()).toEqual(['odd "name"', 't2', 'users', 'v']);
        expect(copy.exec('SELECT count(*) FROM users')[0].values[0][0]).toBe(3);
        expect(r.warnings.join(' ')).toMatch(/virtual table/);
        copy.close();
    });

    it('refuses a missing table, a truncated file and garbage without throwing', async () => {
        const bytes = sqliteBytes(DB);
        expect((await T.convert('sqlite', 'tbl:csv:missing', bytes)).ok).toBe(false);
        expect((await T.convert('sqlite', 'tbl:csv:users', bytes.slice(0, 5000))).ok).toBe(false);
        expect((await T.convert('sqlite', 'dump', enc('SQLite format 3\u0000' + 'x'.repeat(200)))).ok).toBe(false);
        expect((await T.convert('sqlite', 'tbl:exe:users', bytes)).ok).toBe(false);
        expect((await T.convert('sqlite', "tbl:csv:users'; DROP TABLE users;--", bytes)).ok).toBe(false);
    });

    it('stops the dump at the size limit and says where', async () => {
        const db = new SQL.Database();
        db.exec('CREATE TABLE big (v TEXT); CREATE TABLE after (v TEXT); INSERT INTO after VALUES (1);');
        db.exec('WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 30000) INSERT INTO big SELECT hex(zeroblob(1000)) FROM n;');
        const bytes = db.export();
        db.close();
        const r = await ok('sqlite', 'dump', bytes);
        expect(r.warnings.join(' ')).toMatch(/stopped inside the table "big" at the 50 MB limit/);
        expect(dec(r.data).trimEnd().endsWith('COMMIT;')).toBe(true);
        expect(r.data.length).toBeLessThan(52 * 1048576);
    });
});

function wkb(type, build) {
    const parts = [];
    const dv = new DataView(new ArrayBuffer(8));
    const u32 = (n) => { dv.setUint32(0, n, true); parts.push(...new Uint8Array(dv.buffer, 0, 4)); };
    const f64 = (n) => { dv.setFloat64(0, n, true); parts.push(...new Uint8Array(dv.buffer, 0, 8)); };
    parts.push(1);
    u32(type);
    build({ u32, f64 });
    return parts;
}
const pt = (x, y) => wkb(1, (w) => { w.f64(x); w.f64(y); });
const line = (cs) => wkb(2, (w) => { w.u32(cs.length); cs.forEach(([x, y]) => { w.f64(x); w.f64(y); }); });
const poly = (rings) => wkb(3, (w) => { w.u32(rings.length); rings.forEach((r) => { w.u32(r.length); r.forEach(([x, y]) => { w.f64(x); w.f64(y); }); }); });
const multi = (type, geoms) => wkb(type, (w) => { w.u32(geoms.length); });
const gp = (srs, wkbParts, flags = 0x01) => { const h = [0x47, 0x50, 0, flags, srs & 255, (srs >> 8) & 255, 0, 0]; return Uint8Array.from(h.concat(wkbParts)); };

function gpkgBytes() {
    const db = new SQL.Database();
    db.exec(`CREATE TABLE gpkg_spatial_ref_sys (srs_name TEXT, srs_id INTEGER, organization TEXT, organization_coordsys_id INTEGER, definition TEXT);
INSERT INTO gpkg_spatial_ref_sys VALUES ('WGS 84', 4326, 'EPSG', 4326, 'x'), ('WGS 84 / Pseudo-Mercator', 3857, 'EPSG', 3857, 'x');
CREATE TABLE gpkg_contents (table_name TEXT, data_type TEXT, srs_id INTEGER);
CREATE TABLE gpkg_geometry_columns (table_name TEXT, column_name TEXT, geometry_type_name TEXT, srs_id INTEGER, z INTEGER, m INTEGER);
CREATE TABLE places (fid INTEGER PRIMARY KEY, name TEXT, geom BLOB);
CREATE TABLE notes (id INTEGER, txt TEXT);
INSERT INTO gpkg_geometry_columns VALUES ('places', 'geom', 'GEOMETRY', 3857, 0, 0);
INSERT INTO gpkg_contents VALUES ('places', 'features', 3857), ('notes', 'attributes', 0);`);
    const rows = [
        ['pt', gp(3857, pt(90.5, 23.5))],
        ['ln', gp(3857, line([[0, 0], [1, 1], [2, 0]]))],
        ['pg', gp(3857, poly([[[0, 0], [4, 0], [4, 4], [0, 0]], [[1, 1], [2, 1], [2, 2], [1, 1]]]))],
        ['mp', gp(3857, [...multi(6, [1]), ...poly([[[0, 0], [1, 0], [1, 1], [0, 0]]])])],
        ['empty', gp(3857, pt(NaN, NaN))],
        ['bad', Uint8Array.from([0x47, 0x50, 0, 1, 0, 0, 0, 0, 1, 2, 0, 0])],
        ['nogeom', null],
    ];
    const ins = db.prepare('INSERT INTO places (name, geom) VALUES (?, ?)');
    for (const r of rows) ins.run(r);
    ins.free();
    db.exec("INSERT INTO notes VALUES (1, 'n')");
    const bytes = db.export();
    db.close();
    return bytes;
}

describe('GeoPackage', () => {
    it('lists geojson only for feature tables', () => {
        const items = T.targetsFor('gpkg', gpkgBytes());
        expect(items.map((i) => i.format)).toContain('tbl:geojson:places');
        expect(items.map((i) => i.format)).not.toContain('tbl:geojson:notes');
        expect(items.some((i) => /gpkg_/.test(i.format))).toBe(false);
    });

    it('decodes points, lines, polygons and multi geometries to GeoJSON and names the spatial reference', async () => {
        const r = await ok('gpkg', 'tbl:geojson:places', gpkgBytes());
        const fc = JSON.parse(dec(r.data));
        expect(fc.type).toBe('FeatureCollection');
        const by = Object.fromEntries(fc.features.map((f) => [f.properties.name, f]));
        expect(by.pt.geometry).toEqual({ type: 'Point', coordinates: [90.5, 23.5] });
        expect(by.ln.geometry.type).toBe('LineString');
        expect(by.pg.geometry.coordinates).toHaveLength(2);
        expect(by.mp.geometry.type).toBe('MultiPolygon');
        expect(by.empty.geometry).toBeNull();
        expect(by.bad.geometry).toBeNull();
        expect(by.nogeom.geometry).toBeNull();
        expect(by.pt.properties.fid).toBe(1);
        const w = r.warnings.join(' ');
        expect(w).toMatch(/WGS 84 \/ Pseudo-Mercator \(EPSG:3857\)/);
        expect(w).toMatch(/not converted to longitude and latitude/);
        expect(w).toMatch(/1 geometry could not be read/);
    });

    it('writes a feature table as csv with WKT and refuses geojson for a plain table', async () => {
        const csv = dec((await ok('gpkg', 'tbl:csv:places', gpkgBytes())).data);
        expect(csv).toContain('POINT (90.5 23.5)');
        expect(csv).toContain('POLYGON ((0 0, 4 0, 4 4, 0 0), (1 1, 2 1, 2 2, 1 1))');
        expect((await T.convert('gpkg', 'tbl:geojson:notes', gpkgBytes())).ok).toBe(false);
    });

    it('refuses geometry that claims huge counts', () => {
        const stats = { badGeometry: 0, droppedM: 0 };
        const evil = gp(4326, wkb(2, (w) => { w.u32(0xffffffff); }));
        expect(Q.decodeGeometry(evil, stats).error).toMatch(/more coordinates|cut short/);
        const deep = gp(4326, wkb(7, (w) => { w.u32(1); }));
        expect(Q.decodeGeometry(deep, stats).error).toBeTruthy();
        expect(Q.decodeGeometry(Uint8Array.from([0x47, 0x50]), stats).error).toBeTruthy();
    });
});
