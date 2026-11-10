import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import zlibNode from 'node:zlib';

const require = createRequire(import.meta.url);
const M = require('../../src/webview/convertMediaCore.js');
const F = require('../../src/webview/fontConvertCore.js');
const fflate = require('../../src/webview/libs/fflate.min.js');

const be32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };

describe('image targets and caps', () => {
    it('offers the other two formats, never the source format', () => {
        expect(M.imageTargets('png').map((t) => t.format)).toEqual(['jpg', 'webp']);
        expect(M.imageTargets('JPEG').map((t) => t.format)).toEqual(['png', 'webp']);
        expect(M.imageTargets('svg').map((t) => t.format)).toEqual(['png', 'jpg', 'webp']);
        expect(M.imageTargets('txt')).toEqual([]);
    });
    it('caps at 50 megapixels and 16384 on a side', () => {
        expect(M.checkPixels(7000, 7142).ok).toBe(true);
        expect(M.checkPixels(7100, 7100).ok).toBe(false);
        expect(M.checkPixels(20000, 10).ok).toBe(false);
        expect(M.checkPixels(0, 5).ok).toBe(false);
        expect(M.checkPixels(1.5, 5).ok).toBe(false);
    });
    it('reads sizes from headers and refuses a huge PNG before decoding', () => {
        const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), be32(13), Buffer.from('IHDR'), be32(9000), be32(9000), Buffer.alloc(10)]);
        expect(M.headerSize(new Uint8Array(png))).toEqual({ width: 9000, height: 9000 });
        expect(M.checkBytes(new Uint8Array(png)).ok).toBe(false);
        const gif = Buffer.concat([Buffer.from('GIF89a'), Buffer.from([4, 0, 3, 0]), Buffer.alloc(10)]);
        expect(M.headerSize(new Uint8Array(gif))).toEqual({ width: 4, height: 3 });
    });
    it('survives truncated and unknown headers', () => {
        expect(M.headerSize(new Uint8Array(5))).toBeNull();
        expect(M.headerSize(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13]))).toBeNull();
        expect(M.headerSize(new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 0, 0]))).toBeNull();
        expect(M.checkBytes(new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 0, 0, 0, 0])).ok).toBe(false);
        expect(M.headerSize(new Uint8Array(40))).toBeNull();
        expect(M.checkBytes(new Uint8Array(40)).ok).toBe(true);
    });
});

describe('svg sizing', () => {
    it('uses width and height, then viewBox, then the browser default', () => {
        expect(M.svgSize('<svg width="120" height="60"/>')).toEqual({ width: 120, height: 60 });
        expect(M.svgSize('<svg viewBox="0 0 40 20"/>')).toEqual({ width: 40, height: 20 });
        expect(M.svgSize('<svg width="100" viewBox="0 0 40 20"/>')).toEqual({ width: 100, height: 50 });
        expect(M.svgSize('<svg width="1in" height="1in"/>')).toEqual({ width: 96, height: 96 });
        expect(M.svgSize('not svg')).toEqual({ width: 300, height: 150 });
    });
    it('keeps proportions for a chosen width and rejects nonsense', () => {
        expect(M.sizeForWidth({ width: 40, height: 20 }, 400)).toEqual({ width: 400, height: 200 });
        expect(M.sizeForWidth({ width: 40, height: 20 }, 0)).toBeNull();
        expect(M.sizeForWidth({ width: 40, height: 20 }, 'x')).toBeNull();
    });
});

describe('pdf page selection', () => {
    it('parses ranges and rejects bad ones', () => {
        expect(M.parseRange('', 4)).toEqual({ ok: true, pages: [1, 2, 3, 4] });
        expect(M.parseRange('3, 1-2, 2', 5).pages).toEqual([1, 2, 3]);
        expect(M.parseRange('4-', 6).pages).toEqual([4, 5, 6]);
        expect(M.parseRange('-2', 6).pages).toEqual([1, 2]);
        for (const bad of ['0', '7', '3-2', 'a', '1;2', '-', '1-2-3']) expect(M.parseRange(bad, 6).ok).toBe(false);
        expect(M.parseRange('1', 0).ok).toBe(false);
        expect(M.parseRange('1,'.repeat(150), 6).ok).toBe(false);
    });
    it('scales pages and enforces the pixel and page caps', () => {
        expect(M.pageSizeAt({ width: 595, height: 842 }, 2)).toEqual({ width: 1190, height: 1684 });
        const a4 = () => ({ width: 595, height: 842 });
        expect(M.planPages([1, 2], 3, a4).ok).toBe(true);
        expect(M.planPages([1], 4, a4).ok).toBe(false);
        expect(M.planPages([], 1, a4).ok).toBe(false);
        expect(M.planPages(Array.from({ length: 201 }, (_, i) => i + 1), 1, a4).ok).toBe(false);
        expect(M.planPages([1], 3, () => ({ width: 5000, height: 5000 })).ok).toBe(false);
        expect(M.planPages([1], 1, () => null).ok).toBe(false);
    });
    it('names files safely and in order', () => {
        expect(M.pageFileName('My: report.pdf', 3, 12, 'png')).toBe('My_ report-page-03.png');
        expect(M.zipFileName('a/b.pdf')).toBe('a_b-pages.zip');
        expect(M.imageFileName('.hidden.svg', 'png')).toBe('hidden.png');
    });
    it('lists the losses honestly', () => {
        expect(M.imageLoss('gif', 'jpg').join(' ')).toMatch(/first frame/);
        expect(M.imageLoss('gif', 'jpg').join(' ')).toMatch(/transparent areas become white/);
        expect(M.imageLoss('svg', 'png').join(' ')).toMatch(/pixels/);
        expect(M.pdfLoss('png', 3).join(' ')).toMatch(/3 pages/);
        expect(M.clampQuality(500)).toBe(1);
        expect(M.clampQuality('x')).toBe(0.9);
    });
});

const zlib = {
    deflate: (b) => new Uint8Array(zlibNode.deflateSync(b)),
    inflate: (b) => new Uint8Array(zlibNode.inflateSync(b)),
};
const fflateZlib = {
    deflate: (b) => fflate.zlibSync(b, { level: 9 }),
    inflate: (b, size) => fflate.unzlibSync(b, { out: new Uint8Array(size) }),
};

/** A tiny but structurally valid sfnt with named tables. */
function sfnt(flavor, tables) {
    const names = Object.keys(tables).sort();
    const head = Buffer.alloc(12 + names.length * 16);
    head.write(flavor, 0, 'latin1');
    head.writeUInt16BE(names.length, 4);
    let offset = head.length;
    const bodies = [];
    names.forEach((name, i) => {
        const data = Buffer.from(tables[name]);
        head.write(name, 12 + i * 16, 'latin1');
        head.writeUInt32BE(0xabc00 + i, 12 + i * 16 + 4);
        head.writeUInt32BE(offset, 12 + i * 16 + 8);
        head.writeUInt32BE(data.length, 12 + i * 16 + 12);
        const padded = Buffer.alloc((data.length + 3) & ~3);
        data.copy(padded);
        bodies.push(padded);
        offset += padded.length;
    });
    return new Uint8Array(Buffer.concat([head, ...bodies]));
}
const tables = { head: 'h'.repeat(54), 'OS/2': 'o'.repeat(96), glyf: 'glyph data '.repeat(400), cmap: 'xyz' };

describe('woff conversion', () => {
    for (const [label, codec] of [['node zlib', zlib], ['fflate', fflateZlib]]) {
        it(`round-trips ttf to woff to ttf with ${label}`, () => {
            const src = sfnt('\u0000\u0001\u0000\u0000', tables);
            const woff = F.sfntToWoff(src, codec);
            expect(F.kindOf(woff)).toBe('woff');
            expect(woff.length).toBeLessThan(src.length);
            const back = F.woffToSfnt(woff, codec);
            expect(back.ext).toBe('ttf');
            expect(F.kindOf(back.bytes)).toBe('ttf');
            // every table comes back with identical bytes and checksum
            const a = new DataView(src.buffer);
            const b = new DataView(back.bytes.buffer);
            expect(b.getUint16(4)).toBe(a.getUint16(4));
            for (let i = 0; i < a.getUint16(4); i++) {
                const ra = 12 + i * 16;
                expect(b.getUint32(ra + 4)).toBe(a.getUint32(ra + 4));
                const len = a.getUint32(ra + 12);
                expect(b.getUint32(ra + 12)).toBe(len);
                expect(Buffer.from(back.bytes.subarray(b.getUint32(ra + 8), b.getUint32(ra + 8) + len)).equals(Buffer.from(src.subarray(a.getUint32(ra + 8), a.getUint32(ra + 8) + len)))).toBe(true);
            }
        });
    }
    it('keeps the OpenType flavor and stores incompressible tables raw', () => {
        const src = sfnt('OTTO', { CFF: Buffer.from(Array.from({ length: 64 }, (_, i) => (i * 37 + 11) & 255)) });
        const woff = F.sfntToWoff(src, zlib);
        expect(F.woffToSfnt(woff, zlib).ext).toBe('otf');
        expect(new DataView(woff.buffer).getUint32(WOFF_COMP_AT(0))).toBe(new DataView(woff.buffer).getUint32(WOFF_COMP_AT(0) + 4));
    });
    it('refuses collections, woff2 and non-fonts', () => {
        const ttc = new Uint8Array(40); ttc.set(Buffer.from('ttcf'));
        expect(() => F.sfntToWoff(ttc, zlib)).toThrow(/collection/i);
        const w2 = new Uint8Array(60); w2.set(Buffer.from('wOF2'));
        expect(() => F.woffToSfnt(w2, zlib)).toThrow(/WOFF2/);
        expect(() => F.sfntToWoff(new Uint8Array(40), zlib)).toThrow(/not a TrueType/);
        expect(() => F.woffToSfnt(new Uint8Array(40), zlib)).toThrow(/not a WOFF/);
        expect(F.targetsFor('woff2')).toEqual([]);
    });
    it('rejects truncated and malformed fonts without throwing anything else', () => {
        const src = sfnt('\u0000\u0001\u0000\u0000', tables);
        const woff = F.sfntToWoff(src, zlib);
        for (const cut of [0, 5, 20, 43, 60, woff.length - 1]) {
            expect(() => F.woffToSfnt(woff.subarray(0, cut), zlib)).toThrow(F.FontConvertError);
        }
        for (const cut of [4, 11, 13, 30, 100]) {
            expect(() => F.sfntToWoff(src.subarray(0, cut), zlib)).toThrow(F.FontConvertError);
        }
        const lying = Uint8Array.from(woff);
        new DataView(lying.buffer).setUint32(44 + 12, 0xffffff); // orig length of the first table
        expect(() => F.woffToSfnt(lying, zlib)).toThrow(F.FontConvertError);
        const badCount = Uint8Array.from(woff);
        new DataView(badCount.buffer).setUint16(12, 5000);
        expect(() => F.woffToSfnt(badCount, zlib)).toThrow(/table count/);
    });
    it('does not expand a table beyond its declared size (fflate with a fixed output buffer)', () => {
        const bomb = Buffer.from(zlibNode.deflateSync(Buffer.alloc(200000)));
        const woff = Buffer.alloc(44 + 20 + ((bomb.length + 3) & ~3));
        woff.write('wOFF', 0); woff.writeUInt32BE(0x00010000, 4); woff.writeUInt32BE(woff.length, 8); woff.writeUInt16BE(1, 12);
        woff.writeUInt32BE(12 + 16 + 100, 16);
        woff.write('glyf', 44); woff.writeUInt32BE(64, 48); woff.writeUInt32BE(bomb.length, 52); woff.writeUInt32BE(100, 56);
        bomb.copy(woff, 64);
        expect(() => F.woffToSfnt(new Uint8Array(woff), fflateZlib)).toThrow(F.FontConvertError);
    });
});

function WOFF_COMP_AT() { return 44 + 8; }
