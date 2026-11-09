import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Extract = require('../src/webview/archiveExtractCore.js');
const Jsonl = require('../src/webview/jsonlSource.js');
const Profile = require('../src/webview/dataProfile.js');
const Sources = require('../src/webview/dataSources.js');
const Fmt = require('../src/webview/dataFormat.js');
const Core = require('../src/webview/archiveCore.js');

const file = (size = 1, extra = {}) => ({ dir: false, size, symlink: false, special: false, duplicate: false, unsafe: false, ...extra });
const dir = () => ({ dir: true, size: 0 });
const enc = (text) => new TextEncoder().encode(text);

describe('selectEntries', () => {
    const files = { 'a/': dir(), 'a/x.txt': file(), 'a/y.txt': file(), 'b.txt': file(), 'link': file(0, { symlink: true }), '../evil': file(), '/abs': file(), 'dup (duplicate 3)': file(1, { duplicate: true }) };
    it('expands a selected folder and skips links, unsafe and repeated names with a reason', () => {
        const r = Extract.selectEntries(files, ['a/', 'link', '../evil'], false);
        expect(r.paths).toEqual(['a/x.txt', 'a/y.txt']);
        expect(r.skipped.map((s) => s.path).sort()).toEqual(['../evil', 'link']);
    });
    it('extract all takes every safe file', () => {
        const r = Extract.selectEntries(files, [], true);
        expect(r.paths).toEqual(['a/x.txt', 'a/y.txt', 'b.txt']);
        expect(r.skipped.map((s) => s.path).sort()).toEqual(['../evil', '/abs', 'dup (duplicate 3)', 'link']);
    });
    it('an empty selection selects nothing', () => {
        expect(Extract.selectEntries(files, [], false).paths).toEqual([]);
    });
});

describe('readEntries', () => {
    it('enforces the size limits, reports failures and stops when cancelled', async () => {
        const read = async (p) => { if (p === 'bad') throw new Error('boom'); return new Uint8Array(4); };
        const sizes = { a: 4, bad: 4, big: 100, c: 4 };
        const r = await Extract.readEntries(['a', 'bad', 'big', 'c'], { read, sizeOf: (p) => sizes[p] }, { maxEntryBytes: 10, maxTotalBytes: 6 });
        expect(r.items.map((i) => i.path)).toEqual(['a']);
        expect(r.skipped.map((s) => s.path)).toEqual(['bad', 'big', 'c']);
        let n = 0;
        const c = await Extract.readEntries(['a', 'a', 'a'], { read: async () => new Uint8Array(1), isCancelled: () => n++ > 0 });
        expect(c.cancelled).toBe(true);
        expect(c.items).toHaveLength(1);
    });
});

describe('visibleNames', () => {
    it('keeps matches and the folders above them, case-insensitively', () => {
        const v = Extract.visibleNames(['a/', 'a/b/', 'a/b/Readme.md', 'c.txt'], 'readme');
        expect([...v].sort()).toEqual(['a/', 'a/b/', 'a/b/Readme.md']);
        expect(Extract.visibleNames(['x'], '  ').has('x')).toBe(true);
    });
});

describe('zip aliases', () => {
    it('are known to the archive viewer', () => {
        for (const e of ['ear', 'aar', 'crx', 'cbz', 'kmz', 'ipa', 'appx', 'msix']) expect(Core.ARCHIVE_EXTENSIONS).toContain(e);
    });
});

describe('JSON Lines', () => {
    it('reads objects, unions keys, handles blank and bad lines', async () => {
        const p = await Jsonl.parseJsonl(enc('{"a":1,"b":"x"}\n\n{"a":2,"c":null}\r\nnot json\n[1,2]\n'));
        expect(p.columns).toEqual(['a', 'b', 'c', 'value']);
        expect(p.rows).toHaveLength(3);
        expect(p.bad).toBe(1);
        expect(p.badShown[0].line).toBe(5 - 1);
        expect(p.types).toEqual(['number', 'string', 'null', 'array']);
    });
    it('keeps a __proto__ key as a column and never pollutes', async () => {
        const p = await Jsonl.parseJsonl(enc('{"__proto__":{"x":1}}\n'));
        expect(p.columns).toEqual(['__proto__']);
        expect({}.x).toBeUndefined();
    });
    it('cuts at the row limit and refuses oversize input', async () => {
        const p = await Jsonl.parseJsonl(enc('{"a":1}\n{"a":2}\n{"a":3}\n'), { limits: { MAX_ROWS: 2 } });
        expect(p.truncated).toBe(true);
        expect(p.rows).toHaveLength(2);
        await expect(Jsonl.parseJsonl(new Uint8Array(20), { limits: { MAX_BYTES: 10 } })).rejects.toThrow(/limit/);
    });
    it('limits columns and works across slice boundaries with multibyte text', async () => {
        const text = '{"n":"বাংলা"}\n'.repeat(50) + '{"a":1,"b":2,"c":3}\n';
        const p = await Jsonl.parseJsonl(enc(text), { limits: { SLICE_BYTES: 7, MAX_COLUMNS: 2 } });
        expect(p.rows).toHaveLength(51);
        expect(p.rows[0][0]).toBe('বাংলা');
        expect(p.droppedKeys).toBe(true);
    });
    it('is served by the data sources as a table', async () => {
        const src = await Sources.open('jsonl', enc('{"id":1,"n":"a"}\n{"id":2}\n'), {});
        expect(src.numRows).toBe(2);
        expect(src.columns.map((c) => c.name)).toEqual(['id', 'n']);
        expect(await src.read(0, 2, [1, 0])).toEqual([['a', 1], [null, 2]]);
        expect(src.columns[1].nullable).toBe(true);
    });
    it('rejects a file with no valid line', async () => {
        await expect(Jsonl.openJsonl(enc('nope\nnope\n'))).rejects.toThrow(/No line/);
    });
});

describe('parq and pq', () => {
    it('map to the Parquet format', () => {
        expect(Fmt.FORMAT_BY_EXTENSION.parq).toBe('parquet');
        expect(Fmt.FORMAT_BY_EXTENSION.pq).toBe('parquet');
    });
});

describe('data profile', () => {
    it('counts types, nulls, distinct values, min and max', () => {
        const p = Profile.createProfiler(['n', 's', 'd', 'm'], { fromText: true });
        [['1', 'a', '2024-01-02', '1'], ['', 'b', '2024-01-01', 'x'], ['10', 'a', '', '2']].forEach((r) => p.add(r));
        const [n, s, d, m] = p.result().columns;
        expect(n).toMatchObject({ type: 'integer', nulls: 1, nonNull: 2, distinct: 2, min: '1', max: '10' });
        expect(s).toMatchObject({ type: 'string', distinct: 2, min: 'a', max: 'b' });
        expect(d).toMatchObject({ type: 'date', min: '2024-01-01', max: '2024-01-02' });
        expect(m.type).toBe('mixed');
        expect(m.min).toBeNull();
    });
    it('is bounded in rows and distinct values and says so', () => {
        const p = Profile.createProfiler(['a'], { limits: { MAX_ROWS: 3, MAX_DISTINCT: 2 } });
        const accepted = [1, 2, 3, 4, 5].map((v) => p.add([v]));
        expect(accepted).toEqual([true, true, true, false, false]);
        const r = p.result();
        expect(r.truncated).toBe(true);
        expect(r.columns[0].distinctExact).toBe(false);
    });
    it('treats typed values (bigint, dates, nested) without text guessing', () => {
        const p = Profile.createProfiler(['a', 'b', 'c']);
        p.add([5n, new Date('2024-01-01T00:00:00Z'), { x: 1 }]);
        p.add(['7', null, [1]]);
        const [a, b, c] = p.result().columns;
        expect(a.type).toBe('mixed');
        expect(b).toMatchObject({ type: 'datetime', nulls: 1 });
        expect(c).toMatchObject({ type: 'mixed', distinct: null });
    });
    it('profileSource reads in blocks, honours cancel, and flags unread rows', async () => {
        const rows = Array.from({ length: 10 }, (_, i) => [i]);
        const r = await Profile.profileSource(['a'], { total: 10, read: async (a, b) => rows.slice(a, b), block: 4, limits: { MAX_ROWS: 6 } });
        expect(r.rows).toBe(6);
        expect(r.truncated).toBe(true);
        let calls = 0;
        const c = await Profile.profileSource(['a'], { total: 10, read: async (a, b) => rows.slice(a, b), block: 2, isCancelled: () => calls++ > 1 });
        expect(c.cancelled).toBe(true);
    });
});

describe('CSV dialect', () => {
    const D = require('../src/webview/csvDialect.js');
    it('detects the delimiter, ignoring delimiters inside quotes', () => {
        expect(D.detectDelimiter('a;b;c\n1;2;3\n4;5;6\n')).toBe(';');
        expect(D.detectDelimiter('a\tb\n1\t2\n')).toBe('\t');
        expect(D.detectDelimiter('a|b\n"x,y,z"|2\n')).toBe('|');
        expect(D.detectDelimiter('plain text')).toBe(',');
    });
    it('parses quotes, doubled quotes, embedded newlines and CRLF', () => {
        const r = D.parse('a,"b ""q"" ,c"\r\n"line1\nline2",z\n', ',', '"');
        expect(r.rows).toEqual([['a', 'b "q" ,c'], ['line1\nline2', 'z']]);
        expect(D.parse("it's;'a;b'\n", ';', "'").rows).toEqual([["it's", 'a;b']]);
        expect(D.parse('"x";y\n', ';', '').rows).toEqual([['"x"', 'y']]);
    });
    it('round-trips to canonical comma text and bounds the rows', () => {
        const r = D.parse('a;b\n"x;1";"q""t"\n', ';', '"');
        expect(D.toCanonical(r.rows)).toBe('a,b\nx;1,"q""t"');
        expect(D.parse('1\n2\n3\n', ',', '"', { MAX_ROWS: 2 })).toMatchObject({ truncated: true });
    });
    it('decodes legacy encodings and counts replacement characters', () => {
        const gbk = new Uint8Array([0xc4, 0xe3, 0xba, 0xc3]);
        expect(D.decode(gbk, 'gbk').text).toBe('你好');
        expect(D.decode(new Uint8Array([0x82, 0xa0]), 'shift_jis').text).toBe('あ');
        expect(D.decode(new Uint8Array([0xff, 0xfe, 0x41, 0x00]), 'utf-16le').text).toBe('A');
        expect(D.decode(new Uint8Array([0xff, 0xff]), 'utf-8').replaced).toBeGreaterThan(0);
        expect(() => D.decode(gbk, 'nonsense')).toThrow();
    });
    it('apply decodes, splits, and decides on a header', () => {
        const bytes = new TextEncoder().encode('name;age\nAnn;30\n');
        const r = D.apply(bytes, D.defaults(), (b) => new TextDecoder().decode(b), 'csv');
        expect(r).toMatchObject({ delimiter: ';', header: true, text: 'name,age\nAnn,30' });
        expect(D.apply(bytes, { ...D.defaults(), header: 'no' }, (b) => new TextDecoder().decode(b), 'csv').header).toBe(false);
    });
    it('sanitises remembered state', () => {
        expect(D.sanitize({ encoding: 'evil', delimiter: 'custom', custom: 'ab', quote: 'x', header: 'maybe' })).toEqual(D.defaults());
        expect(D.sanitize({ delimiter: 'custom', custom: '~' }).custom).toBe('~');
        expect(D.isDefault(D.defaults())).toBe(true);
    });
});
