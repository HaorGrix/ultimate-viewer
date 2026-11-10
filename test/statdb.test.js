import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import zlib from 'node:zlib';
import * as F from './helpers/statFixtures.js';

const require = createRequire(import.meta.url);
const Core = require('../src/webview/engines/statdb/statCore.js');
const Parse = require('../src/webview/engines/statdb/statParse.js');
const Xpt = require('../src/webview/engines/statdb/xptReader.js');
const Bzip2 = require('../src/webview/engines/statdb/bzip2.js');
const Db = require('../src/webview/engines/statdb/dbReaders.js');

const only = (r) => r.tables[0];

describe('Stata dta', () => {
    for (const [name, make] of [['114', F.dta114Bytes], ['118 (tagged)', F.dta118Bytes]]) {
        it('reads format ' + name, async () => {
            const r = await Parse.parse(make(), 'dta');
            const t = only(r);
            expect(t.variables.map((v) => v.name)).toEqual(['price', 'n', 'name']);
            expect(t.variables.map((v) => v.type)).toEqual(['double', 'int', 'str5']);
            expect(t.variables[0].label).toBe('Unit price');
            expect(t.rows[0]).toEqual([9.5, 1, 'ab']);
            expect(t.rows[1]).toEqual([null, null, 'abcde']);
            expect(t.variables[1].valueLabels).toEqual([[1, 'Young'], [2, 'Old']]);
            expect(t.totalRows).toBe(2);
            expect(r.meta.find(([k]) => k === 'Data label')[1]).toBe('Test data');
        });
        it('reports a truncated file honestly (' + name + ')', async () => {
            const bytes = make();
            const cut = bytes.subarray(0, 140);
            await expect(Parse.parse(cut, 'dta')).rejects.toThrow();
        });
    }
    it('notes missing rows when the data is cut', async () => {
        const bytes = F.dta114Bytes();
        const header = 109 + 3 + 3 * 33 + 8 + 3 * 49 + 3 * 33 + 3 * 81 + 5;
        const r = await Parse.parse(bytes.subarray(0, header + 15 + 14), 'dta');
        expect(only(r).rows.length).toBe(1);
        expect(r.notes.join(' ')).toMatch(/ends after 1 rows/);
    });
});

describe('SPSS sav', () => {
    for (const compressed of [false, true]) {
        it('reads ' + (compressed ? 'bytecode compressed' : 'uncompressed') + ' cases', async () => {
            const r = await Parse.parse(F.savBytes(compressed), 'sav');
            const t = only(r);
            expect(t.variables.map((v) => v.name)).toEqual(['age_years', 'city_name']);
            expect(t.variables[0].label).toBe('Age in years');
            expect(t.variables[0].valueLabels).toEqual([['30', 'Adult']]);
            expect(t.variables[1].type).toBe('string(8)');
            expect(t.rows).toEqual([[25, 'Dhaka'], [30, 'Khulna']]);
            expect(r.meta.find(([k]) => k === 'Compression')[1]).toBe(compressed ? 'bytecode' : 'none');
        });
    }
    it('keeps the dictionary when the cases are cut', async () => {
        const bytes = F.savBytes(false);
        const r = await Parse.parse(bytes.subarray(0, bytes.length - 8), 'sav');
        expect(only(r).variables.length).toBe(2);
        expect(only(r).rows.length).toBe(1);
        expect(r.notes.join(' ')).toMatch(/could not be read fully/);
    });
    it('refuses a dictionary that never ends', async () => {
        const bytes = F.savBytes(false);
        await expect(Parse.parse(bytes.subarray(0, 300), 'sav')).rejects.toThrow();
    });
});

describe('SAS', () => {
    it('reads a sas7bdat file', async () => {
        const r = await Parse.parse(F.sasBytes(), 'sas7bdat');
        const t = only(r);
        expect(t.variables.map((v) => [v.name, v.type])).toEqual([['name', 'string(6)'], ['score', 'numeric']]);
        expect(t.rows).toEqual([['Karim', 88.5], ['Salma', null]]);
        expect(r.meta.find(([k]) => k === 'Data set name')[1]).toBe('CLASS');
    });
    it('does not read past a cut sas7bdat file', async () => {
        const bytes = F.sasBytes();
        const r = await Parse.parse(bytes.subarray(0, 1024 + 4096 + 100), 'sas7bdat');
        expect(only(r).rows.length).toBeLessThanOrEqual(2);
    });
    it('reads a transport file', async () => {
        const r = await Parse.parse(F.xptBytes(), 'xpt');
        const t = only(r);
        expect(t.variables.map((v) => v.name)).toEqual(['WEIGHT', 'NAME']);
        expect(t.rows).toEqual([[70.5, 'Abul'], [null, 'Rina']]);
        expect(t.totalRows).toBe(2);
        expect(r.meta.find(([k]) => k === 'Data set label')[1]).toBe('Survey data');
    });
    it('converts IBM floats', () => {
        expect(Xpt.ibmToNumber(Uint8Array.from([0x41, 0x10, 0, 0, 0, 0, 0, 0]), 0, 8)).toBe(1);
        expect(Xpt.ibmToNumber(Uint8Array.from([0xc2, 0x76, 0x40, 0, 0, 0, 0, 0]), 0, 8)).toBe(-118.25);
        expect(Xpt.ibmToNumber(Uint8Array.from([0x5f, 0, 0, 0, 0, 0, 0, 0]), 0, 8)).toBeNull();
    });
});

describe('R serialization', () => {
    it('reads a gzip data frame with a factor', async () => {
        const r = await Parse.parse(F.rdsGzip(), 'rds');
        const t = only(r);
        expect(t.variables.map((v) => [v.name, v.type])).toEqual([['grp', 'factor'], ['x', 'double'], ['label', 'character']]);
        expect(t.rows).toEqual([['a', 1.5, 'u'], ['b', 2.5, 'v'], ['a', null, 'w']]);
        expect(t.totalRows).toBe(3);
    });
    it('lists the objects of an RData file', async () => {
        const r = await Parse.parse(F.rdataGzip(), 'rdata');
        expect(r.tables[0].rows.map((x) => x.slice(0, 2))).toEqual([['df', 'data frame'], ['n', 'double']]);
        expect(r.tables.map((t) => t.name)).toEqual(['Objects', 'df', 'n']);
    });
    it('reads bzip2 compressed data', async () => {
        const raw = Buffer.from('hello hello hello bzip2 world '.repeat(30));
        const bz = Buffer.from(BZ_HELLO, 'base64');
        expect(Buffer.from(Bzip2.decompress(new Uint8Array(bz), 1 << 20)).toString()).toBe(raw.toString());
    });
    it('refuses a gzip bomb', async () => {
        const bomb = new Uint8Array(zlib.gzipSync(Buffer.alloc(8 * 1024 * 1024)));
        await expect(Core.inflate(bomb, 'gzip', 1024 * 1024)).rejects.toThrow(/expands to more/);
    });
    it('names xz files without unpacking them', async () => {
        const xz = Uint8Array.from([0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00, 0, 0, 0, 0]);
        const r = await Parse.parse(xz, 'rds');
        expect(r.notes[0]).toMatch(/xz/);
    });
    it('refuses functions and environments without running anything', async () => {
        const body = Buffer.concat([Buffer.from('X\n'), Buffer.from([0, 0, 0, 2, 0, 4, 4, 1, 0, 3, 5, 0]), Buffer.from([0, 0, 0, 3])]);
        await expect(Parse.parse(new Uint8Array(zlib.gzipSync(body)), 'rds')).rejects.toThrow();
    });
    it('refuses damaged streams', async () => {
        const bytes = F.rdsGzip();
        await expect(Parse.parse(bytes.subarray(0, 20), 'rds')).rejects.toThrow();
        await expect(Parse.parse(Uint8Array.from([0x42, 0x5a, 0x68, 0x39, 1, 2, 3, 4, 5, 6, 7, 8]), 'rds')).rejects.toThrow();
    });
    it('stops at a deeply nested list', async () => {
        const parts = [Buffer.from('X\n'), Buffer.from([0, 0, 0, 2, 0, 4, 4, 1, 0, 3, 5, 0])];
        for (let i = 0; i < 200; i++) parts.push(Buffer.from([0, 0, 0, 19, 0, 0, 0, 1]));
        await expect(Parse.parse(new Uint8Array(zlib.gzipSync(Buffer.concat(parts))), 'rds')).rejects.toThrow(/deeper/);
    });
});

describe('database files', () => {
    it('reads the ORC footer and schema', async () => {
        const r = await Parse.parse(F.orcBytes(), 'orc');
        expect(r.meta.find(([k]) => k === 'Rows')[1]).toBe('2');
        const schema = r.tables.find((t) => t.name === 'Schema');
        expect(schema.rows.map((x) => [x[0].trim(), x[1]])).toEqual([['root', 'struct'], ['id', 'bigint'], ['name', 'string']]);
        expect(r.tables.find((t) => t.name === 'Metadata').rows).toEqual([['writer', 'test']]);
        expect(r.notes[0]).toMatch(/not decoded/);
    });
    it('reports a cut ORC footer', async () => {
        const bytes = F.orcBytes();
        const cut = new Uint8Array([...bytes.subarray(0, 40), ...bytes.subarray(bytes.length - 20)]);
        await expect(Parse.parse(cut, 'orc')).rejects.toThrow();
    });
    it('reads the DuckDB header', async () => {
        const r = await Parse.parse(F.duckBytes(), 'duckdb');
        expect(r.meta[0]).toEqual(['Storage format version', '64']);
        expect(r.meta[2][1]).toContain('v1.1.3');
        expect(r.notes[0]).toMatch(/not decoded/);
    });
    it('reads Access catalog names', async () => {
        const mdb = await Parse.parse(F.jetBytes(false), 'mdb');
        expect(mdb.tables[0].rows).toEqual([['Customers', 'user object'], ['MSysObjects', 'system']]);
        expect(mdb.meta.find(([k]) => k === 'Format')[1]).toMatch(/Jet 4/);
        const acc = await Parse.parse(F.jetBytes(true), 'accdb');
        expect(acc.meta.find(([k]) => k === 'Engine')[1]).toMatch(/ACE/);
    });
    it('does not guess names from a garbage catalog', async () => {
        const bytes = F.jetBytes(false).slice();
        for (let i = 4096 * 3 + 20; i < 4096 * 4; i += 3) bytes[i] = 0xff;
        const r = await Parse.parse(bytes, 'mdb');
        expect(r.tables.length).toBe(0);
    });
    it('refuses a file whose content does not match', async () => {
        await expect(Parse.parse(new Uint8Array(64), 'sav')).rejects.toThrow(/does not match/);
    });
    it('parses protobuf fields with limits', () => {
        expect(() => Db.protoFields(Uint8Array.from([0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80]))).toThrow();
    });
});

describe('core helpers', () => {
    it('windows fixed size items', () => {
        expect(Core.windowRange(0, 100, 10, 1000)).toEqual({ first: 0, last: 11 });
        expect(Core.windowRange(500, 100, 10, 52)).toEqual({ first: 49, last: 51 });
        expect(Core.windowRange(0, 100, 10, 0).last).toBe(-1);
    });
    it('refuses files above the size limit', async () => {
        const big = { length: Core.LIMITS.maxFileBytes + 1 };
        await expect(Parse.parse(big, 'dta')).rejects.toThrow(/opens files up to/);
    });
});

const BZ_HELLO = require('node:child_process').execFileSync('python3', ['-I', '-c', "import bz2,base64,sys;sys.stdout.write(base64.b64encode(bz2.compress(b'hello hello hello bzip2 world '*30)).decode())"]).toString();
