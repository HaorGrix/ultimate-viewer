import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import * as S from '../scripts/format-samples.mjs';

const require = createRequire(import.meta.url);
const F = require('../src/webview/imgFormats.js');
const u8 = (b) => new Uint8Array(b);

describe('pixel caps', () => {
    it('accepts a normal size and refuses one over the limit with a plain reason', () => {
        expect(F.checkPixels(4000, 3000, F.MAX_TIFF_PIXELS)).toBeNull();
        expect(F.checkPixels(100000, 100000, F.MAX_TIFF_PIXELS)).toMatch(/10000 megapixels.*at most 100 megapixels/);
        expect(F.checkPixels(0, 10, 1e6)).toMatch(/not valid/);
        expect(F.checkPixels(NaN, 10, 1e6)).toMatch(/not valid/);
    });
    it('the PSD cap is lower than the TIFF cap', () => {
        expect(F.MAX_PSD_PIXELS).toBeLessThan(F.MAX_TIFF_PIXELS);
    });
});

describe('TIFF scan', () => {
    it('reads page size, compression, bit depth and colour for every page', () => {
        const scan = F.scanTiff(u8(S.tiffMulti()));
        expect(scan.error).toBeNull();
        expect(scan.pages.map((p) => [p.width, p.height, p.compression, p.photometric, p.bitsPerSample, p.samples])).toEqual([
            [64, 48, 1, 2, 8, 3], [40, 40, 1, 1, 16, 1], [32, 32, 32773, 2, 8, 3], [32, 24, 1, 5, 8, 4], [32, 32, 1, 3, 8, 1], [16, 16, 34712, 1, 8, 1],
        ]);
    });
    it('formats tags for the details panel', () => {
        const tags = Object.fromEntries(F.scanTiff(u8(S.tiffSingle())).pages[0].tags);
        expect(tags.Compression).toBe('Uncompressed (1)');
        expect(tags.PhotometricInterpretation).toBe('RGB (2)');
        expect(tags.ResolutionUnit).toBe('Inch');
        expect(tags.Software).toBe('Ultimate Viewer samples');
        expect(tags.BitsPerSample).toBe('8, 8, 8');
    });
    it('says which pages cannot be drawn and why', () => {
        const pages = F.scanTiff(u8(S.tiffMulti())).pages;
        expect(F.tiffPageProblem(pages[0])).toBeNull();
        expect(F.tiffPageProblem(pages[5])).toMatch(/JPEG 2000 compression \(code 34712\)/);
        expect(F.tiffPageProblem(F.scanTiff(u8(S.tiffHuge())).pages[0])).toMatch(/megapixels/);
    });
    it('stops on a directory chain that loops', () => {
        expect(F.scanTiff(u8(S.tiffLoop())).pages).toHaveLength(1);
    });
    it('reports damage and BigTIFF instead of throwing', () => {
        expect(F.scanTiff(u8(Buffer.from('not a tiff at all'))).error).toMatch(/not a TIFF/);
        const truncated = S.tiffSingle().subarray(0, 12);
        expect(() => F.scanTiff(u8(truncated))).not.toThrow();
        expect(F.scanTiff(u8(truncated)).error).toBeTruthy();
        const big = Buffer.from([0x49, 0x49, 0x2b, 0, 8, 0, 0, 0, 16, 0, 0, 0, 0, 0, 0, 0]);
        expect(F.scanTiff(u8(big)).error).toMatch(/BigTIFF/);
    });
    it('survives random bytes after a valid header', () => {
        const bytes = Buffer.alloc(4096);
        bytes.write('II*\0', 0, 'latin1');
        bytes.writeUInt32LE(8, 4);
        for (let i = 8; i < bytes.length; i++) bytes[i] = (i * 197 + 13) & 255;
        expect(() => F.scanTiff(u8(bytes))).not.toThrow();
    });
});

describe('PSD header', () => {
    it('reads size, depth and colour mode', () => {
        expect(F.readPsdHeader(u8(S.makePsd()))).toMatchObject({ width: 64, height: 48, depth: 8, channels: 3, modeName: 'RGB' });
    });
    it('refuses a huge header and a 900 megapixel one', () => {
        expect(F.readPsdHeader(u8(S.psdHuge())).error).toMatch(/megapixels/);
        expect(F.readPsdHeader(u8(S.psdOverCap())).error).toMatch(/900 megapixels/);
    });
    it('refuses sizes the file version cannot hold, and bad depths', () => {
        const header = S.makePsd();
        header.writeUInt32BE(40000, 18);
        expect(F.readPsdHeader(u8(header)).error).toMatch(/not valid for this file version/);
        const depth = S.makePsd();
        depth.writeUInt16BE(7, 22);
        expect(F.readPsdHeader(u8(depth)).error).toMatch(/bits per channel/);
    });
    it('flattens a layer tree into text rows', () => {
        const rows = F.flattenLayers([{ name: 'A', blendMode: 'multiply', opacity: 0.5, hidden: true }, { name: 'G', children: [{ name: 'B' }] }]);
        expect(rows.map(F.layerLine)).toEqual(['A  (hidden, multiply, 50%)', '[group] G  (visible, normal, 100%)', '  B  (visible, normal, 100%)']);
    });
});

describe('ICNS', () => {
    const bytes = u8(S.makeIcns());
    const parsed = F.parseIcns(bytes);
    const entries = F.icnsEntries(bytes, parsed);
    it('lists chunks and entries largest first with their decoding', () => {
        expect(parsed.chunks.map((c) => c.type)).toEqual(['ic07', 'ic08', 'is32', 's8mk', 'ic04', 'ic09']);
        expect(entries.map((e) => [e.type, e.size, e.format])).toEqual([['ic09', 512, 'jp2'], ['ic08', 256, 'png'], ['ic07', 128, 'png'], ['is32', 16, 'rgb'], ['ic04', 16, 'argb']]);
        expect(entries[0].problem).toMatch(/JPEG 2000/);
        expect(entries[1].problem).toBeNull();
    });
    it('decodes RLE RGB with its mask and RLE ARGB', () => {
        const rgb = F.decodeIcnsRaw(bytes, entries.find((e) => e.type === 'is32'));
        expect([rgb.width, rgb.height]).toEqual([16, 16]);
        expect(Array.from(rgb.rgba.slice(0, 8))).toEqual([0, 0, 100, 128, 16, 0, 100, 255]);
        const argb = F.decodeIcnsRaw(bytes, entries.find((e) => e.type === 'ic04'));
        expect(Array.from(argb.rgba.slice(0, 4))).toEqual([255, 0, 60, 255]);
    });
    it('rejects damaged run-length data with a message', () => {
        const entry = { ...entries.find((e) => e.type === 'is32') };
        entry.chunk = { ...entry.chunk, length: 20 };
        expect(() => F.decodeIcnsRaw(bytes, entry)).toThrow(/damaged/);
        expect(F.unpackIcnsRle(u8([200]), 0, 1, 10)).toBeNull();
    });
    it('reports a chunk table that runs past the file', () => {
        const bad = F.parseIcns(u8(S.icnsDamaged()));
        expect(bad.error).toMatch(/damaged or truncated/);
        expect(F.parseIcns(u8(Buffer.from('nope'))).error).toBeTruthy();
    });
    it('caps the chunk count', () => {
        const chunk = Buffer.concat([Buffer.from('ic04'), Buffer.from([0, 0, 0, 8])]);
        const body = Buffer.concat(Array.from({ length: 1000 }, () => chunk));
        const file = Buffer.concat([Buffer.from('icns'), Buffer.from([0, 0, 0, 0]), body]);
        file.writeUInt32BE(file.length, 4);
        const out = F.parseIcns(u8(file));
        expect(out.chunks).toHaveLength(256);
        expect(out.truncated).toBe(true);
    });
});

describe('detection', () => {
    it('recognises the three signatures and nothing else', () => {
        expect(F.isTiff(u8(S.tiffSingle()))).toBe(true);
        expect(F.isPsd(u8(S.makePsd()))).toBe(true);
        expect(F.isIcns(u8(S.makeIcns()))).toBe(true);
        expect(F.isTiff(u8(S.makePsd()))).toBe(false);
        expect(F.isIcns(u8(Buffer.from('hello world, not an icon')))).toBe(false);
    });
});
