import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import * as S from '../scripts/format-samples.mjs';

const require = createRequire(import.meta.url);
const C = require('../src/webview/fontCore.js');
const u8 = (b) => new Uint8Array(b);

describe('font detection', () => {
    it('tells the containers apart by magic number', () => {
        const sfnt = S.makeFont({ count: 5 });
        expect(C.detectFont(u8(sfnt))).toBe('otf');
        expect(C.detectFont(u8(S.makeWoff(sfnt)))).toBe('woff');
        expect(C.detectFont(u8(Buffer.concat([Buffer.from('wOF2'), Buffer.alloc(60)])))).toBe('woff2');
        expect(C.detectFont(u8(Buffer.concat([Buffer.from([0, 1, 0, 0]), Buffer.alloc(60)])))).toBe('ttf');
        expect(C.detectFont(u8(Buffer.concat([Buffer.from('ttcf'), Buffer.alloc(60)])))).toBe('ttc');
        expect(C.detectFont(u8(Buffer.from('plain text file here')))).toBeNull();
        expect(C.detectFont(u8(Buffer.alloc(4)))).toBeNull();
    });
});

describe('WOFF2 header', () => {
    it('reads version, outline flavour and table count', () => {
        const h = Buffer.alloc(48);
        h.write('wOF2', 0); h.write('OTTO', 4); h.writeUInt32BE(1000, 8); h.writeUInt16BE(9, 12); h.writeUInt32BE(5000, 16); h.writeUInt16BE(1, 24); h.writeUInt16BE(2, 26);
        expect(C.readWoff2Header(u8(h))).toEqual({ flavor: 'CFF', length: 1000, numTables: 9, totalSfntSize: 5000, version: '1.2' });
    });
    it('refuses a header with no tables or too many', () => {
        const h = Buffer.alloc(48);
        h.write('wOF2', 0);
        expect(C.readWoff2Header(u8(h))).toBeNull();
        h.writeUInt16BE(60000, 12);
        expect(C.readWoff2Header(u8(h))).toBeNull();
        expect(C.readWoff2Header(u8(Buffer.alloc(10)))).toBeNull();
    });
});

describe('text from the font', () => {
    it('strips control characters and caps the length', () => {
        expect(C.cleanText('Name\u0000\u0007 here\r\n')).toBe('Name here');
        expect(C.cleanText('x'.repeat(10000)).length).toBe(C.MAX_TEXT + 3);
        expect(C.cleanText(undefined)).toBe('');
    });
    it('describes a code point', () => {
        expect(C.codePointRows(0x41, 'A', 36)).toEqual([['Code point', 'U+0041'], ['Decimal', '65'], ['Block', 'Basic Latin'], ['UTF-8', '41'], ['Glyph index', '36'], ['Glyph name', 'A']]);
        expect(C.utf8Bytes(0x09ac)).toBe('E0 A6 AC');
        expect(C.unicodeBlock(0x09ac)).toBe('Bengali');
        expect(C.utf8Bytes(0xd800)).toBe('');
        expect(C.unicodeBlock(0x10ffff)).toBe('Other');
    });
    it('draws a dot for code points that must not be inserted raw', () => {
        expect(C.displayChar(0x0a)).toBe('·');
        expect(C.displayChar(0xd800)).toBe('·');
        expect(C.displayChar(0x41)).toBe('A');
        expect(C.displayChar(0x1f600)).toBe('\u{1f600}');
    });
    it('names common OpenType features and passes unknown tags through as clean text', () => {
        expect(C.featureLabel('liga')).toBe('liga - Standard ligatures');
        expect(C.featureLabel('zzzz')).toBe('zzzz');
        expect(C.featureLabel('<script>alert(1)</script>')).toBe('<scr');
    });
});

describe('metadata rows', () => {
    it('skips empty values and includes axes', () => {
        const rows = C.infoRows({ family: 'Fam', style: '', designer: 'D', glyphCount: 300, unitsPerEm: 1000, axes: [{ tag: 'wght', min: 100, max: 900 }] });
        expect(rows).toEqual([['Family', 'Fam'], ['Designer', 'D'], ['Glyphs', '300'], ['Units per em', '1000'], ['Variable axes', 'wght 100-900']]);
    });
});

describe('variable axes', () => {
    const axes = [{ tag: 'wght', min: 100, max: 900 }, { tag: 'wdth', min: 75, max: 125 }];
    it('builds a CSS list and clamps to the axis range', () => {
        expect(C.variationSettings(axes, { wght: 700, wdth: 90 })).toBe('"wght" 700, "wdth" 90');
        expect(C.variationSettings(axes, { wght: 5000, wdth: 1 })).toBe('"wght" 900, "wdth" 75');
    });
    it('drops axes with unsafe tags or missing values', () => {
        expect(C.variationSettings([{ tag: 'a";b', min: 0, max: 1 }, ...axes], { 'a";b': 1, wght: 400 })).toBe('"wght" 400');
    });
});

describe('grid window', () => {
    it('shows only the visible rows plus a margin', () => {
        expect(C.windowRange(0, 400, 84, 1000)).toEqual({ first: 0, last: 7 });
        expect(C.windowRange(8400, 400, 84, 1000)).toEqual({ first: 98, last: 107 });
        expect(C.windowRange(0, 400, 84, 3)).toEqual({ first: 0, last: 2 });
    });
    it('computes columns, never below one', () => {
        expect(C.columnsFor(720, 72)).toBe(10);
        expect(C.columnsFor(10, 72)).toBe(1);
    });
});
