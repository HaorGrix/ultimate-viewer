import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';

const require = createRequire(import.meta.url);
const F = require('../src/webview/engines/bin6/bin6Formats.js');
const fixture = (name) => new Uint8Array(readFileSync(join(import.meta.dirname, 'fixtures', 'bin6', name)));
const value = (m, label) => (m.rows.find((r) => r[0] === label) || [])[1];

/** Every strict prefix of the file must either parse or throw a RangeError or Error, never hang or crash otherwise. */
function survivesTruncation(parse, bytes, step) {
    for (let n = 0; n < bytes.length; n += step) {
        try { parse(bytes.subarray(0, n)); } catch (e) { expect(e).toBeInstanceOf(Error); }
    }
}

describe('riv', () => {
    it('reads version, id and the property table', () => {
        const m = F.parseRiv(fixture('sample.riv'));
        expect(value(m, 'Runtime version')).toBe('7.0');
        expect(value(m, 'Property keys in the header table')).toBe('2');
        expect(m.tables[0].rows).toEqual([['4', 'float'], ['5', 'string / bytes']]);
    });
    it('refuses a wrong signature and survives truncation', () => {
        expect(() => F.parseRiv(new Uint8Array([1, 2, 3, 4, 5]))).toThrow(/RIVE/);
        survivesTruncation(F.parseRiv, fixture('sample.riv'), 1);
        expect(() => F.parseRiv(fixture('sample.riv').subarray(0, 8))).toThrow(RangeError);
    });
    it('rejects an endless variable-length number', () => {
        expect(() => F.parseRiv(new Uint8Array([82, 73, 86, 69, ...new Array(12).fill(0xff)]))).toThrow(/too long/);
    });
});

describe('binlog', () => {
    const inflated = new Uint8Array(gunzipSync(Buffer.from(fixture('sample.binlog'))));
    it('counts record kinds', () => {
        const m = F.parseBinlogStream(inflated, { compressed: 45, inflated: inflated.length });
        expect(value(m, 'Format version')).toBe('28');
        expect(value(m, 'Event records')).toBe('4');
        expect(value(m, 'String records')).toBe('1');
        expect(value(m, 'Reached end-of-file record')).toBe('yes');
        expect(m.tables[0].rows[0]).toEqual(['ProjectStarted', '2']);
    });
    it('reports a log cut inside a record without failing', () => {
        const m = F.parseBinlogStream(inflated.subarray(0, inflated.length - 5), { compressed: 1, inflated: 1 });
        expect(value(m, 'Reached end-of-file record')).toBe('no');
        expect(m.notes.join(' ')).toMatch(/middle of a record/);
    });
    it('survives truncation and a bad version', () => {
        survivesTruncation((b) => F.parseBinlogStream(b, { compressed: 1, inflated: 1 }), inflated, 1);
        expect(() => F.parseBinlogStream(new Uint8Array([0xff, 0xff, 0xff, 0x7f, 0, 0, 0, 0]), { compressed: 1, inflated: 8 })).toThrow(/plausible/);
    });
});

describe('ytd', () => {
    it('reads the resource header and says the payload is not decoded', () => {
        const m = F.parseYtd(fixture('sample.ytd'));
        expect(value(m, 'Resource version')).toBe('13');
        expect(value(m, 'Graphics flags')).toBe('0x90000000');
        expect(m.notes.join(' ')).toMatch(/not shown/);
    });
    it('refuses other data and short files', () => {
        expect(() => F.parseYtd(new Uint8Array(32))).toThrow(/RSC7/);
        expect(() => F.parseYtd(fixture('sample.ytd').subarray(0, 10))).toThrow(RangeError);
    });
});

describe('nex', () => {
    it('reads the NeuroExplorer header and variables', () => {
        const m = F.parseNex(fixture('sample.nex'));
        expect(value(m, 'Version')).toBe('106');
        expect(value(m, 'Timestamp frequency')).toBe('40000 Hz');
        expect(value(m, 'Variables')).toBe('2');
        expect(m.tables[0].rows).toEqual([['Neuron', 'unit1', '1000', '5'], ['Event', 'event1', '1001', '10']]);
    });
    it('names NEXUS text and ZX Spectrum Next files without decoding them', () => {
        expect(F.parseNex(new TextEncoder().encode('#NEXUS\nbegin taxa;')).title).toMatch(/NEXUS/);
        expect(F.parseNex(new TextEncoder().encode('Next V1.2')).title).toMatch(/Spectrum Next/);
    });
    it('rejects other data, truncation and an absurd variable count', () => {
        expect(() => F.parseNex(new Uint8Array(400))).toThrow(/not a NeuroExplorer/);
        expect(() => F.parseNex(fixture('sample.nex').subarray(0, 100))).toThrow(RangeError);
        const bad = Uint8Array.from(fixture('sample.nex')); new DataView(bad.buffer).setInt32(280, 2e9, true);
        expect(() => F.parseNex(bad)).toThrow(/plausible/);
        const cut = F.parseNex(fixture('sample.nex').subarray(0, 600));
        expect(cut.notes.join(' ')).toMatch(/ends before/);
    });
});

describe('sna', () => {
    it('reads a 48K snapshot header', () => {
        const m = F.parseSna(fixture('sample.sna'));
        expect(value(m, 'Model')).toBe('48K');
        expect(value(m, 'Stack pointer')).toBe('7FFF');
        expect(value(m, 'Program counter')).toMatch(/^8000/);
        expect(value(m, 'Interrupt mode')).toBe('1');
        expect(value(m, 'R')).toBe('99');
    });
    it('reads a 128K snapshot', () => {
        const b = new Uint8Array(131103);
        b[27 + 49152] = 0x34; b[27 + 49152 + 1] = 0x12; b[27 + 49152 + 2] = 0x10;
        const m = F.parseSna(b);
        expect(value(m, 'Program counter')).toBe('1234');
        expect(value(m, 'Extra 16K banks stored')).toBe('5');
    });
    it('refuses wrong sizes', () => {
        expect(() => F.parseSna(new Uint8Array(1000))).toThrow(/49179/);
        expect(() => F.parseSna(new Uint8Array(49178))).toThrow(/49179/);
    });
});

describe('inspector for s7dcl and udt', () => {
    it('calls text text and lists strings', () => {
        const m = F.inspect(fixture('sample.udt'), 'a.udt');
        expect(value(m, 'Looks like')).toBe('text');
        expect(m.tables[0].rows.some((r) => r[1].includes('END_STRUCT'))).toBe(true);
    });
    it('handles binary, empty and large input', () => {
        expect(value(F.inspect(Uint8Array.from({ length: 4096 }, (_, i) => (i * 37) & 255), 'x'), 'Looks like')).toBe('binary data');
        expect(F.inspect(new Uint8Array(0), 'e').rows.length).toBeGreaterThan(0);
        const big = F.inspect(new Uint8Array(300000).fill(65), 'b');
        expect(big.tables[0].rows.length).toBeLessThanOrEqual(200);
    });
});
