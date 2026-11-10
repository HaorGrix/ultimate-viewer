import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const F = require('../src/webview/engines/small/smallFormats.js');
const fixture = (name) => new Uint8Array(readFileSync(join(import.meta.dirname, 'fixtures', 'small', name)));
const value = (m, label) => (m.rows.find((r) => r[0] === label) || [])[1];

/** Every strict prefix must parse or throw an Error (a RangeError for truncation); never hang or crash another way. */
function survivesTruncation(parse, bytes, step) {
    for (let n = 0; n < bytes.length; n += step) {
        try { parse(bytes.subarray(0, n)); } catch (e) { expect(e).toBeInstanceOf(Error); }
    }
}

/** A minimal bare CFF font named "Test" with three charstrings and one custom string ("Hello") used as the full name. */
function buildCff() {
    const header = [1, 0, 4, 1];
    const names = [0, 1, 1, 1, 5, 0x54, 0x65, 0x73, 0x74];
    const strings = [0, 1, 1, 1, 6, 0x48, 0x65, 0x6c, 0x6c, 0x6f];
    const subrs = [0, 0];
    const csAt = header.length + names.length + 15 + strings.length + subrs.length;
    const dict = [28, 0x01, 0x87, 2, 29, (csAt >>> 24) & 255, (csAt >>> 16) & 255, (csAt >>> 8) & 255, csAt & 255, 17];
    const top = [0, 1, 1, 1, 1 + dict.length, ...dict];
    const charstrings = [0, 3, 1, 1, 2, 3, 4, 0x0e, 0x0e, 0x0e];
    return new Uint8Array([...header, ...names, ...top, ...strings, ...subrs, ...charstrings]);
}

describe('cff', () => {
    it('reads the font name, full name and charstring count', () => {
        const m = F.parseCff(buildCff());
        expect(value(m, 'Fonts in the file')).toBe('1');
        expect(value(m, 'Full name')).toBe('Hello');
        expect(m.tables[0].rows[0].slice(1, 4)).toEqual(['Test', 'Name-keyed', '3']);
    });
    it('rejects a wrong header and survives truncation at every length', () => {
        expect(() => F.parseCff(new Uint8Array([2, 0, 4, 1, 0, 0]))).toThrow(/CFF 1 header/);
        expect(() => F.parseCff(new Uint8Array([1, 0, 4, 9, 0, 0]))).toThrow();
        survivesTruncation(F.parseCff, buildCff(), 1);
        expect(() => F.parseCff(buildCff().subarray(0, 12))).toThrow();
    });
    it('rejects offsets that are out of order or point outside the file', () => {
        const bad = buildCff();
        bad[4 + 4] = 0xff;
        expect(() => F.parseCff(bad)).toThrow();
        const outside = buildCff();
        outside.set([29, 0x7f, 0, 0, 0, 17], 4 + 9 + 5 + 4);
        expect(() => F.parseCff(outside)).toThrow();
    });
});

describe('swiftmodule and swiftdoc', () => {
    it('reads the module name, target and compiler from a real compiler output', () => {
        const m = F.parseSwiftmodule(fixture('DemoMod.swiftmodule'));
        expect(value(m, 'Module name')).toBe('DemoMod');
        expect(value(m, 'Target')).toMatch(/^[a-z0-9_]+-/);
        expect(value(m, 'Compiler')).toMatch(/Swift/);
        expect(m.tables[0].rows.map((r) => r[1])).toEqual(expect.arrayContaining(['0', '8', '9', '10']));
    });
    it('lists the blocks of a documentation file', () => {
        const m = F.parseSwiftdoc(fixture('DemoMod.swiftdoc'));
        expect(value(m, 'Blocks')).toBe('2');
        expect(value(m, 'Module name')).toBeUndefined();
    });
    it('rejects a wrong signature and the other kind of file', () => {
        expect(() => F.parseSwiftmodule(new Uint8Array([1, 2, 3, 4, 5]))).toThrow(/signature/);
        expect(() => F.parseSwiftmodule(fixture('DemoMod.swiftdoc'))).toThrow(/signature/);
        expect(() => F.parseSwiftdoc(new Uint8Array(2))).toThrow();
    });
    it('survives truncation and bit flips without hanging', () => {
        survivesTruncation(F.parseSwiftmodule, fixture('DemoMod.swiftmodule'), 97);
        survivesTruncation(F.parseSwiftdoc, fixture('DemoMod.swiftdoc'), 1);
        const flipped = fixture('DemoMod.swiftmodule').slice();
        for (let i = 4; i < 400; i += 3) flipped[i] ^= 0x5a;
        try { F.parseSwiftmodule(flipped); } catch (e) { expect(e).toBeInstanceOf(Error); }
    });
});

describe('swiftdeps', () => {
    it('summarises a text record by its keys', () => {
        const text = 'provides-top-level:\n  - foo\n  - bar\ndepends-member:\n  - [a, b]\ninterface-hash: abc\n';
        const m = F.parseSwiftdeps(new TextEncoder().encode(text), 'x.swiftdeps');
        expect(m.tables[0].rows).toEqual([['provides-top-level', '2', ''], ['depends-member', '1', ''], ['interface-hash', '0', 'abc']]);
    });
    it('names the binary form and survives truncation', () => {
        const bin = new Uint8Array([0x44, 0x44, 0x45, 0x50, 0x15, 0x08, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
        const m = F.parseSwiftdeps(bin, 'x.swiftdeps');
        expect(m.title).toMatch(/binary/);
        survivesTruncation((b) => F.parseSwiftdeps(b, 'x'), bin, 1);
    });
    it('falls back to the inspector for other binary data and empty input', () => {
        expect(F.parseSwiftdeps(new Uint8Array([0, 1, 2, 3, 4, 5]), 'x').title).toBe('File inspector');
        expect(F.parseSwiftdeps(new Uint8Array(0), 'x').title).toBe('File inspector');
    });
});

describe('inspect (rsc and zi)', () => {
    it('reports generic facts and says the structure is not decoded', () => {
        const m = F.inspect(new Uint8Array([0x52, 0x53, 0x43, 0, 1, 2, 3, 4]), 'a.rsc');
        expect(value(m, 'Looks like')).toBe('binary data');
        expect(m.notes.join(' ')).toMatch(/not decoded/);
    });
    it('handles an empty file', () => {
        expect(value(F.inspect(new Uint8Array(0), 'a.zi'), 'Size')).toBeDefined();
    });
});

describe('bitstream without blocks', () => {
    it('reports a signature with no block as truncated', () => {
        expect(() => F.parseSwiftmodule(new Uint8Array([0xe2, 0x9c, 0xa8, 0x0e]))).toThrow(RangeError);
        expect(() => F.parseSwiftdeps(new Uint8Array([0x44, 0x44, 0x45, 0x50, 1, 8]), 'x')).toThrow(RangeError);
    });
});
