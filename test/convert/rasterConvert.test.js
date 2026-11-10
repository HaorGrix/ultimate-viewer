import { describe, expect, it, beforeEach } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { deflateSync } from 'node:zlib';

const req = createRequire(import.meta.url);
const R = req('../../src/webview/engines/convert/rasterConvert.js');
const libText = (f) => readFileSync(new URL('../../src/webview/libs/' + f, import.meta.url), 'utf8');
const dec = (b) => new TextDecoder().decode(b);

// A host that records what would be encoded instead of using a canvas.
function fakeHost(extra = {}) {
    const seen = { encoded: [] };
    const host = {
        seen,
        async encode(rgba, width, height, mime) { seen.encoded.push({ rgba: Uint8ClampedArray.from(rgba), width, height, mime }); return new Uint8Array([1, 2, 3]); },
        async decodeImage(bytes) {
            const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
            const width = v.getUint32(16); const height = v.getUint32(20);
            return { width, height, rgba: new Uint8ClampedArray(width * height * 4).fill(200) };
        },
        async loadLib(file, global) { const ctx = {}; runInNewContext(libText(file), ctx); return ctx[global]; },
        async loadPsd() {
            const ctx = { Uint8Array, Uint8ClampedArray, console };
            runInNewContext(libText('ag-psd.min.js'), ctx);
            class ImageData { constructor(w, h) { this.width = w; this.height = h; this.data = new Uint8ClampedArray(w * h * 4); } }
            ctx.AgPsd.initializeCanvas((w, h) => ({ width: w, height: h, getContext: () => ({ createImageData: (cw, ch) => new ImageData(cw, ch) }) }), undefined, (w, h) => new ImageData(w, h));
            return ctx.AgPsd;
        },
        canPlayVideo: () => true,
        async captureFrames(bytes, mime, fractions, maxWidth) { return { width: 2, height: 2, frames: fractions.map((f, i) => new Uint8ClampedArray(16).fill(i + 1)), maxWidth }; },
        ...extra,
    };
    return host;
}

// ---- fixture builders (tiny, built here)
function tiff(w, h, rgb) {
    const n = w * h * 3; const entries = 9; const ifdAt = 8 + n;
    const b = Buffer.alloc(ifdAt + 2 + entries * 12 + 4 + 6);
    b.write('II', 0); b.writeUInt16LE(42, 2); b.writeUInt32LE(ifdAt, 4); Buffer.from(rgb).copy(b, 8);
    let p = ifdAt; b.writeUInt16LE(entries, p); p += 2;
    const bpsAt = ifdAt + 2 + entries * 12 + 4;
    [[256, 3, 1, w], [257, 3, 1, h], [258, 3, 3, bpsAt], [259, 3, 1, 1], [262, 3, 1, 2], [273, 4, 1, 8], [277, 3, 1, 3], [278, 3, 1, h], [279, 4, 1, n]].forEach(([t, ty, c, v]) => {
        b.writeUInt16LE(t, p); b.writeUInt16LE(ty, p + 2); b.writeUInt32LE(c, p + 4);
        if (ty === 3 && c === 1) b.writeUInt16LE(v, p + 8); else b.writeUInt32LE(v, p + 8);
        p += 12;
    });
    b.writeUInt16LE(8, bpsAt); b.writeUInt16LE(8, bpsAt + 2); b.writeUInt16LE(8, bpsAt + 4);
    return new Uint8Array(b);
}
function psd(w, h, rgb) {
    const head = Buffer.alloc(26); head.write('8BPS', 0); head.writeUInt16BE(1, 4); head.writeUInt16BE(3, 12); head.writeUInt32BE(h, 14); head.writeUInt32BE(w, 18); head.writeUInt16BE(8, 22); head.writeUInt16BE(3, 24);
    const planes = Buffer.alloc(w * h * 3);
    for (let i = 0; i < w * h; i++) for (let c = 0; c < 3; c++) planes[c * w * h + i] = rgb[i * 3 + c];
    return new Uint8Array(Buffer.concat([head, Buffer.alloc(12), Buffer.from([0, 0]), planes]));
}
function icnsRaw() {
    const rle = (v) => Buffer.concat([Buffer.from([127]), Buffer.alloc(128, v), Buffer.from([127]), Buffer.alloc(128, v)]);
    const chunk = (t, d) => { const h = Buffer.alloc(8); h.write(t, 0); h.writeUInt32BE(d.length + 8, 4); return Buffer.concat([h, d]); };
    const body = Buffer.concat([chunk('is32', Buffer.concat([rle(10), rle(20), rle(30)])), chunk('s8mk', Buffer.alloc(256, 255))]);
    const top = Buffer.alloc(8); top.write('icns', 0); top.writeUInt32BE(body.length + 8, 4);
    return new Uint8Array(Buffer.concat([top, body]));
}
function dds(w, h) {
    const b = Buffer.alloc(128 + w * h * 4); b.write('DDS ', 0); b.writeUInt32LE(124, 4); b.writeUInt32LE(h, 12); b.writeUInt32LE(w, 16); b.writeUInt32LE(32, 76);
    b.writeUInt32LE(0x41, 80); b.writeUInt32LE(32, 88); b.writeUInt32LE(0xff0000, 92); b.writeUInt32LE(0xff00, 96); b.writeUInt32LE(0xff, 100); b.writeUInt32LE(0xff000000, 104);
    for (let i = 0; i < w * h; i++) { b[128 + i * 4] = 30; b[129 + i * 4] = 20; b[130 + i * 4] = 10; b[131 + i * 4] = 255; }
    return new Uint8Array(b);
}
function hdr(w, h) {
    const px = Buffer.alloc(w * h * 4); for (let i = 0; i < w * h; i++) px.set([128, 128, 128, 129], i * 4);
    return new Uint8Array(Buffer.concat([Buffer.from(`#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${h} +X ${w}\n`, 'latin1'), px]));
}
function pngHeader(w, h, frames) {
    const c = (t, d) => { const o = Buffer.alloc(12 + d.length); o.writeUInt32BE(d.length, 0); o.write(t, 4); d.copy(o, 8); return o; };
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
    const ac = Buffer.alloc(8); ac.writeUInt32BE(frames, 0);
    return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), c('IHDR', ihdr), frames ? c('acTL', ac) : Buffer.alloc(0), c('IDAT', deflateSync(Buffer.alloc(1))), c('IEND', Buffer.alloc(0))]));
}
function midi() {
    const vl = (n) => (n < 128 ? [n] : [0x80 | (n >> 7), n & 0x7f]);
    const trk = [0, 0xff, 0x51, 3, 0x07, 0xa1, 0x20, 0, 0x90, 60, 100, ...vl(96), 0x80, 60, 0, 0, 0x90, 64, 80, ...vl(48), 0x80, 64, 0, 0, 0xff, 0x2f, 0];
    const head = Buffer.alloc(14); head.write('MThd', 0); head.writeUInt32BE(6, 4); head.writeUInt16BE(0, 8); head.writeUInt16BE(1, 10); head.writeUInt16BE(96, 12);
    const t = Buffer.alloc(8); t.write('MTrk', 0); t.writeUInt32BE(trk.length, 4);
    return new Uint8Array(Buffer.concat([head, t, Buffer.from(trk)]));
}
function fits() {
    const card = (s) => s.padEnd(80, ' ');
    const hdrText = [card('SIMPLE  =                    T'), card('BITPIX  =                    8'), card('NAXIS   =                    0'), card("OBJECT  = 'M31'"), card('END')].join('').padEnd(2880, ' ');
    return new Uint8Array(Buffer.from(hdrText, 'latin1'));
}

beforeEach(() => R.setHost(fakeHost()));

describe('targets', () => {
    it('offers pictures for decodable types and reports for containers, nothing else', () => {
        expect(R.targetsFor('tif').map((t) => t.format)).toEqual(['png', 'jpg', 'webp']);
        expect(R.targetsFor('apng')).toHaveLength(3);
        expect(R.targetsFor('mkv').map((t) => t.format)).toEqual(['report-json', 'report-txt']);
        expect(R.targetsFor('mid').map((t) => t.format)).toContain('midi-csv');
        expect(R.targetsFor('mp4').map((t) => t.format)).toContain('sheet-png');
        expect(R.targetsFor('fits').map((t) => t.format)).toEqual(['fits-json']);
        expect(R.targetsFor('txt')).toEqual([]);
        expect(R.targetsFor('png')).toEqual([]);
    });
    it('hides video frames when the page cannot play the type', () => {
        R.setHost(fakeHost({ canPlayVideo: () => false }));
        expect(R.targetsFor('webm').map((t) => t.format)).toEqual(['report-json', 'report-txt']);
    });
    it('offers browser-decoded types only after a probe succeeds, and nothing when it fails', async () => {
        const bytes = pngHeader(2, 2);
        expect(R.targetsFor('avif', bytes)).toEqual([]);
        await new Promise((r) => setTimeout(r, 5));
        expect(R.targetsFor('avif', bytes)).toHaveLength(3);
        R.setHost(fakeHost({ async decodeImage() { throw new Error('no'); } }));
        const other = pngHeader(3, 3);
        R.targetsFor('heic', other);
        await new Promise((r) => setTimeout(r, 5));
        expect(R.targetsFor('heic', other)).toEqual([]);
    });
});

describe('pictures', () => {
    it('converts a real TIFF to PNG with the right pixels', async () => {
        const out = await R.convert('tif', 'png', tiff(2, 1, [255, 0, 0, 0, 0, 255]));
        expect(out.ok).toBe(true);
        expect(out.ext).toBe('png');
    });
    it('passes TIFF pixels to the encoder', async () => {
        const h = fakeHost(); R.setHost(h);
        await R.convert('tiff', 'png', tiff(2, 1, [255, 0, 0, 0, 0, 255]));
        expect(Array.from(h.seen.encoded[0].rgba)).toEqual([255, 0, 0, 255, 0, 0, 255, 255]);
        expect(h.seen.encoded[0].mime).toBe('image/png');
    });
    it('converts PSD merged image, ICNS largest icon, DDS and HDR', async () => {
        const h = fakeHost(); R.setHost(h);
        expect((await R.convert('psd', 'png', psd(2, 1, [9, 8, 7, 1, 2, 3]))).ok).toBe(true);
        expect(Array.from(h.seen.encoded[0].rgba.slice(0, 4))).toEqual([9, 8, 7, 255]);
        const icns = await R.convert('icns', 'png', icnsRaw());
        expect(icns.ok).toBe(true);
        expect(h.seen.encoded[1]).toMatchObject({ width: 16, height: 16 });
        expect(Array.from(h.seen.encoded[1].rgba.slice(0, 4))).toEqual([10, 20, 30, 255]);
        expect((await R.convert('dds', 'png', dds(2, 2))).ok).toBe(true);
        expect(Array.from(h.seen.encoded[2].rgba.slice(0, 4))).toEqual([10, 20, 30, 255]);
        const hd = await R.convert('hdr', 'webp', hdr(2, 2));
        expect(hd.ok).toBe(true);
        expect(hd.warnings.join(' ')).toMatch(/tone mapped/);
        expect(h.seen.encoded[3].mime).toBe('image/webp');
    });
    it('flattens transparency on white for JPEG and says so', async () => {
        const h = fakeHost({ async decodeImage() { return { width: 1, height: 1, rgba: new Uint8ClampedArray([0, 0, 0, 0]) }; } }); R.setHost(h);
        const out = await R.convert('apng', 'jpg', pngHeader(1, 1, 3));
        expect(Array.from(h.seen.encoded[0].rgba)).toEqual([255, 255, 255, 255]);
        expect(out.warnings.join(' ')).toMatch(/white/);
        expect(out.warnings.join(' ')).toMatch(/3 frames/);
    });
});

describe('media', () => {
    it('writes MIDI notes to JSON and CSV', async () => {
        const json = await R.convert('mid', 'midi-json', midi());
        expect(json.ok).toBe(true);
        const doc = JSON.parse(dec(json.data));
        expect(doc.ticksPerQuarterNote).toBe(96);
        expect(doc.notes).toHaveLength(2);
        expect(doc.notes[0]).toMatchObject({ note: 60, name: 'C4', startTick: 0, endTick: 96, velocity: 100 });
        const csv = await R.convert('midi', 'midi-csv', midi());
        expect(dec(csv.data).split('\n').slice(0, 3)).toEqual(['track,tick,note,velocity,duration', '1,0,60,100,96', '1,96,64,80,48']);
    });
    it('writes a JSON and a text report', async () => {
        const j = await R.convert('mid', 'report-json', midi());
        expect(JSON.parse(dec(j.data)).container).toBe('Standard MIDI');
        const t = await R.convert('mid', 'report-txt', midi());
        expect(t.ext).toBe('txt');
        expect(dec(t.data)).toContain('Container: Standard MIDI');
    });
    it('builds a 3 x 3 contact sheet and a first-frame picture', async () => {
        const h = fakeHost(); R.setHost(h);
        const mp4 = new Uint8Array([0, 0, 0, 16, 0x66, 0x74, 0x79, 0x70, 0, 0, 0, 0, 0, 0, 0, 0]);
        expect((await R.convert('mp4', 'sheet-png', mp4)).ok).toBe(true);
        expect(h.seen.encoded[0]).toMatchObject({ width: 3 * 2 + 4 * 4, height: 3 * 2 + 4 * 4 });
        expect((await R.convert('webm', 'frame-png', mp4)).ok).toBe(true);
        expect(h.seen.encoded[1]).toMatchObject({ width: 2, height: 2 });
    });
    it('reports a video timeout as an error, not a throw', async () => {
        R.setHost(fakeHost({ async captureFrames() { throw new R.ConvertError('timeout', 'Moving to a point in the video took too long.'); } }));
        const out = await R.convert('mp4', 'sheet-png', new Uint8Array(16));
        expect(out).toEqual({ ok: false, error: { message: 'Moving to a point in the video took too long.' } });
    });
    it('writes FITS header cards as JSON', async () => {
        const out = await R.convert('fits', 'fits-json', fits());
        expect(out.ok).toBe(true);
        const doc = JSON.parse(dec(out.data));
        expect(doc.hdus[0].cards.some((c) => c.keyword === 'OBJECT')).toBe(true);
    });
});

describe('hostile input', () => {
    it('refuses empty, truncated and wrong-type bytes without throwing', async () => {
        for (const [ext, fmt] of [['tif', 'png'], ['psd', 'png'], ['icns', 'png'], ['dds', 'png'], ['exr', 'png'], ['hdr', 'png'], ['mkv', 'report-json'], ['mid', 'midi-csv'], ['fits', 'fits-json']]) {
            expect((await R.convert(ext, fmt, new Uint8Array(0))).ok).toBe(false);
            expect((await R.convert(ext, fmt, Uint8Array.from({ length: 40 }, (_, i) => (i * 37) & 255))).ok).toBe(false);
        }
        expect((await R.convert('tif', 'png', tiff(2, 1, [1, 2, 3, 4, 5, 6]).subarray(0, 20))).ok).toBe(false);
        expect((await R.convert('psd', 'png', psd(2, 1, [1, 2, 3, 4, 5, 6]).subarray(0, 30))).ok).toBe(false);
    });
    it('refuses pictures over 50 megapixels before decoding', async () => {
        const big = dds(2, 2); big.set([0xff, 0xff, 0x00, 0x00], 16); big.set([0xff, 0xff, 0x00, 0x00], 12);
        const out = await R.convert('dds', 'png', big);
        expect(out.ok).toBe(false);
        expect(out.error.message).toMatch(/megapixels/);
        const psdHuge = psd(2, 1, [1, 2, 3, 4, 5, 6]); psdHuge.set([0, 0, 0x75, 0x30], 18); psdHuge.set([0, 0, 0x75, 0x30], 14);
        expect((await R.convert('psd', 'png', psdHuge)).ok).toBe(false);
    });
    it('rejects an unsupported target and an unknown type', async () => {
        expect((await R.convert('tif', 'report-json', tiff(1, 1, [1, 2, 3]))).ok).toBe(false);
        expect((await R.convert('zip', 'png', new Uint8Array(8))).error.message).toMatch(/cannot be converted/);
    });
    it('caps the contact sheet size', () => {
        expect(() => R.composeSheet(new Array(9).fill(new Uint8ClampedArray(4)), 40000, 40000, 3, 4)).toThrow(/pixel limit/);
    });
});
