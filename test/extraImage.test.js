import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import zlib from 'node:zlib';

const require = createRequire(import.meta.url);
const D = require('../src/webview/engines/image/imgDecode.js');
const M = require('../src/webview/engines/image/imgMeta.js');
const JSZip = require('jszip');

const u8 = (a) => Uint8Array.from(a);
const le16 = (n) => [n & 255, n >> 8];
const le32 = (n) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
const be32 = (n) => le32(n).reverse();
const text = (s) => [...s].map((c) => c.charCodeAt(0));
const inflate = async (d) => new Uint8Array(zlib.inflateSync(d));

function tga(w, h, type, body, bpp = 24, desc = 0x20) {
    return u8([0, 0, type, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...le16(w), ...le16(h), bpp, desc, ...body]);
}

describe('TGA', () => {
    it('decodes an uncompressed 24 bit image, top left origin', () => {
        const r = D.decodeTga(tga(2, 1, 2, [0, 0, 255, 0, 255, 0]));
        expect([...r.rgba]).toEqual([255, 0, 0, 255, 0, 255, 0, 255]);
    });
    it('decodes run-length data and flips bottom left images', () => {
        const r = D.decodeTga(tga(2, 2, 10, [0x83, 255, 0, 0], 24, 0));
        expect(r.width).toBe(2);
        expect([...r.rgba.slice(0, 4)]).toEqual([0, 0, 255, 255]);
    });
    it('refuses truncated data, bad sizes and unknown types without throwing', () => {
        expect(D.decodeTga(tga(4, 4, 2, [1, 2, 3])).error).toMatch(/cut off/);
        expect(D.decodeTga(tga(0, 4, 2, [])).error).toMatch(/not valid/);
        expect(D.decodeTga(tga(60000, 60000, 2, [])).error).toMatch(/megapixels/);
        expect(D.decodeTga(u8([0, 0, 2])).error).toMatch(/too short/);
    });
});

function dds(w, h, pf, body) {
    const head = new Array(128).fill(0);
    head.splice(0, 4, ...text('DDS '));
    head.splice(4, 4, ...le32(124));
    head.splice(12, 4, ...le32(h));
    head.splice(16, 4, ...le32(w));
    head.splice(76, 4, ...le32(32));
    head.splice(80, 4, ...le32(pf.flags));
    if (pf.fourcc) head.splice(84, 4, ...text(pf.fourcc));
    head.splice(88, 4, ...le32(pf.bits || 0));
    (pf.masks || [0, 0, 0, 0]).forEach((m, i) => head.splice(92 + i * 4, 4, ...le32(m)));
    return u8([...head, ...body]);
}

describe('DDS', () => {
    it('decodes a DXT1 block (red and blue, 4 colour mode)', () => {
        const block = [0x00, 0xf8, 0x1f, 0x00, 0b00_00_00_00, 0b00_00_00_00, 0b01_01_01_01, 0b01_01_01_01];
        const r = D.decodeDds(dds(4, 4, { flags: 4, fourcc: 'DXT1' }, block));
        expect([...r.rgba.slice(0, 4)]).toEqual([255, 0, 0, 255]);
        expect([...r.rgba.slice(4 * 4 * 3, 4 * 4 * 3 + 4)]).toEqual([0, 0, 255, 255]);
    });
    it('decodes DXT5 alpha and DXT3 explicit alpha', () => {
        const color = [0x00, 0xf8, 0x00, 0xf8, 0, 0, 0, 0];
        const a5 = D.decodeDds(dds(4, 4, { flags: 4, fourcc: 'DXT5' }, [255, 0, 0, 0, 0, 0, 0, 0, ...color]));
        expect(a5.rgba[3]).toBe(255);
        const a3 = D.decodeDds(dds(4, 4, { flags: 4, fourcc: 'DXT3' }, [0x88, 0x88, 0, 0, 0, 0, 0, 0, ...color]));
        expect(a3.rgba[3]).toBe(136);
    });
    it('decodes uncompressed 32 bit data through the masks', () => {
        const r = D.decodeDds(dds(1, 1, { flags: 0x41, bits: 32, masks: [0xff0000, 0xff00, 0xff, 0xff000000] }, [10, 20, 30, 255]));
        expect([...r.rgba]).toEqual([30, 20, 10, 255]);
    });
    it('names unsupported compression and rejects truncation', () => {
        expect(D.decodeDds(dds(4, 4, { flags: 4, fourcc: 'ATI2' }, [])).error).toMatch(/ATI2/);
        expect(D.decodeDds(dds(4, 4, { flags: 4, fourcc: 'DXT1' }, [1, 2])).error).toMatch(/cut off/);
    });
});

describe('PNM', () => {
    it('reads ASCII and binary pixmaps, graymaps and bitmaps', () => {
        expect([...D.decodePnm(u8(text('P3\n# c\n1 1\n255\n255 0 0\n'))).rgba]).toEqual([255, 0, 0, 255]);
        expect([...D.decodePnm(u8([...text('P6\n1 1\n255\n'), 0, 255, 0])).rgba]).toEqual([0, 255, 0, 255]);
        expect(D.decodePnm(u8([...text('P5\n2 1\n255\n'), 0, 255])).rgba[4]).toBe(255);
        expect(D.decodePnm(u8(text('P1\n2 1\n1 0\n'))).rgba[0]).toBe(0);
        expect(D.decodePnm(u8(text('P1\n2 1\n1 0\n'))).rgba[4]).toBe(255);
    });
    it('reports truncated pixel data', () => {
        expect(D.decodePnm(u8([...text('P6\n4 4\n255\n'), 1, 2])).error).toMatch(/cut off/);
        expect(D.decodePnm(u8(text('P6\n4 4\n0\n'))).error).toMatch(/maximum/);
    });
});

describe('Radiance HDR', () => {
    it('decodes flat RGBE scanlines and tone maps them', () => {
        const bytes = u8([...text('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 1 +X 2\n'), 128, 128, 128, 129, 64, 64, 64, 129]);
        const r = D.decodeHdr(bytes);
        expect(r.width).toBe(2);
        expect(r.rgba[3]).toBe(255);
        expect(r.rgba[0]).toBeGreaterThan(0);
    });
    it('decodes new style run-length scanlines', () => {
        const w = 8;
        const rows = [2, 2, 0, w];
        for (let ch = 0; ch < 4; ch++) rows.push(128 + w, ch === 3 ? 129 : 100);
        const r = D.decodeHdr(u8([...text('#?RADIANCE\n\n-Y 1 +X 8\n'), ...rows]));
        expect(r.width).toBe(8);
        expect(r.error).toBeUndefined();
    });
    it('rejects a bad size line and cut off data', () => {
        expect(D.decodeHdr(u8(text('#?RADIANCE\n\nnonsense\n'))).error).toMatch(/size line/);
        expect(D.decodeHdr(u8([...text('#?RADIANCE\n\n-Y 2 +X 2\n'), 1, 2])).error).toMatch(/cut off/);
    });
});

function exr({ compression, w = 2, h = 1, half = false }) {
    const attr = (name, type, value) => [...text(name), 0, ...text(type), 0, ...le32(value.length), ...value];
    const chan = (n) => [...text(n), 0, ...le32(half ? 1 : 2), 0, 0, 0, 0, ...le32(1), ...le32(1)];
    const chlist = [...chan('B'), ...chan('G'), ...chan('R'), 0];
    const box = [...le32(0), ...le32(0), ...le32(w - 1), ...le32(h - 1)];
    const head = [0x76, 0x2f, 0x31, 0x01, 2, 0, 0, 0,
        ...attr('channels', 'chlist', chlist), ...attr('compression', 'compression', [compression]),
        ...attr('dataWindow', 'box2i', box), ...attr('displayWindow', 'box2i', box), 0];
    const perBlock = compression === 3 ? 16 : 1;
    const blocks = Math.ceil(h / perBlock);
    const f32 = (v) => { const dv = new DataView(new ArrayBuffer(4)); dv.setFloat32(0, v, true); return [...new Uint8Array(dv.buffer)]; };
    const lineFor = () => { const out = []; for (const v of [0.1, 0.5, 1.0]) for (let x = 0; x < w; x++) out.push(...f32(v)); return out; };
    const bodies = [];
    for (let b = 0; b < blocks; b++) {
        const rows = Math.min(perBlock, h - b * perBlock);
        let raw = [];
        for (let r = 0; r < rows; r++) raw = raw.concat(lineFor());
        if (compression !== 0) {
            const half2 = Math.ceil(raw.length / 2);
            const re = new Array(raw.length);
            for (let i = 0; i < raw.length; i++) re[i < half2 ? i * 2 : (i - half2) * 2 + 1] = 0;
            for (let i = 0; i < half2; i++) { re[i] = raw[2 * i]; if (2 * i + 1 < raw.length) re[i + half2] = raw[2 * i + 1]; }
            const pred = re.map((v, i) => (i === 0 ? v : (v - re[i - 1] + 128 + 256) & 255));
            raw = [...zlib.deflateSync(Buffer.from(pred))];
        }
        bodies.push([...le32(b * perBlock), ...le32(raw.length), ...raw]);
    }
    const table = []; let at = head.length + blocks * 8;
    for (const b of bodies) { table.push(...le32(at), 0, 0, 0, 0); at += b.length; }
    return u8([...head, ...table, ...bodies.flat()]);
}

describe('OpenEXR', () => {
    it('decodes uncompressed float scanlines', async () => {
        const r = await D.decodeExr(exr({ compression: 0 }), { inflate });
        expect(r.error).toBeUndefined();
        expect(r.width).toBe(2);
        expect(r.rgba[3]).toBe(255);
        expect(r.rgba[0]).toBeGreaterThan(r.rgba[2] - 1);
    });
    it('decodes ZIPS and ZIP blocks through the injected inflate', async () => {
        for (const compression of [2, 3]) {
            const r = await D.decodeExr(exr({ compression, w: 64, h: 18 }), { inflate });
            expect(r.error).toBeUndefined();
            expect(r.height).toBe(18);
            expect(r.rgba[(17 * 64 + 5) * 4 + 3]).toBe(255);
        }
    });
    it('shows the header only for PIZ and says so', async () => {
        const r = await D.decodeExr(exr({ compression: 4 }), { inflate });
        expect(r.error).toMatch(/PIZ/);
        expect(r.info.some(([k, v]) => k === 'Channels' && /R \(float\)/.test(v))).toBe(true);
    });
    it('rejects a truncated header and a missing decompressor', async () => {
        expect((await D.decodeExr(exr({ compression: 0 }).slice(0, 40), {})).error).toBeDefined();
        expect((await D.decodeExr(exr({ compression: 2, w: 64 }), {})).error).toMatch(/decompressor/);
    });
    it('converts half floats', () => {
        expect(D.halfToFloat(0x3c00)).toBe(1);
        expect(D.halfToFloat(0xc000)).toBe(-2);
        expect(D.halfToFloat(0x7c00)).toBe(Infinity);
    });
});

describe('sniff and decode', () => {
    it('recognises each format by content', () => {
        expect(D.sniff(u8(text('DDS xxxx')), 'dds')).toBe('dds');
        expect(D.sniff(u8(text('P6\n1 1\n255\n')), 'ppm')).toBe('pnm');
        expect(D.sniff(u8(text('#?RADIANCE\n')), 'hdr')).toBe('hdr');
        expect(D.sniff(u8([0x76, 0x2f, 0x31, 0x01, 0]), 'exr')).toBe('exr');
        expect(D.sniff(tga(1, 1, 2, [0, 0, 0]), 'tga')).toBe('tga');
        expect(D.sniff(tga(1, 1, 2, [0, 0, 0]), 'bin')).toBeNull();
    });
    it('never throws on prefixes of any fixture', async () => {
        const fixtures = [['tga', tga(2, 2, 2, new Array(12).fill(5))], ['pnm', u8([...text('P6\n1 1\n255\n'), 1, 2, 3])], ['hdr', u8([...text('#?RADIANCE\n\n-Y 1 +X 1\n'), 1, 1, 1, 130])], ['exr', exr({ compression: 2 })], ['dds', dds(4, 4, { flags: 4, fourcc: 'DXT1' }, new Array(8).fill(1))]];
        for (const [kind, bytes] of fixtures) {
            for (let n = 0; n < bytes.length; n += 3) {
                const r = await D.decode(kind, bytes.slice(0, n), { inflate });
                expect(r.error !== undefined || r.rgba !== undefined).toBe(true);
            }
        }
    });
});

// ---- metadata -------------------------------------------------------------------------------------------------

const box = (type, ...payload) => { const body = payload.flat(); return [...be32(8 + body.length), ...text(type), ...body]; };

describe('HEIF, JPEG 2000 and JPEG XL', () => {
    it('reads brands, image sizes and item types of a HEIC file', () => {
        const ispe = box('ispe', [0, 0, 0, 0], be32(4032), be32(3024));
        const file = u8([
            ...box('ftyp', text('heic'), be32(0), text('mif1')),
            ...box('meta', [0, 0, 0, 0], box('iinf', [0, 0, 0, 0, 0, 1], box('infe', [2, 0, 0, 0, 0, 1, 0, 0], text('hvc1'), [0])), box('iprp', box('ipco', ispe))),
        ]);
        const r = M.scanHeif(file);
        const rows = Object.fromEntries(r.rows);
        expect(rows.Format).toMatch(/HEIC/);
        expect(rows['Largest image']).toBe('4032 x 3024');
        expect(rows.Items).toMatch(/hvc1/);
    });
    it('survives truncation at every length', () => {
        const file = u8([...box('ftyp', text('heic'), be32(0)), ...box('meta', [0, 0, 0, 0], box('iprp', box('ipco', box('ispe', [0, 0, 0, 0], be32(8), be32(8)))))]);
        for (let n = 0; n <= file.length; n++) expect(() => M.scanHeif(file.slice(0, n))).not.toThrow();
    });
    it('reads JPEG 2000 header boxes and a bare codestream', () => {
        const ihdr = box('ihdr', be32(40), be32(30), [0, 3, 7, 7, 0, 0]);
        const file = u8([...be32(12), ...text('jP  '), 0x0d, 0x0a, 0x87, 0x0a, ...box('ftyp', text('jp2 '), be32(0)), ...box('jp2h', ihdr, box('colr', [1, 0, 0], be32(16))), ...box('jp2c', [0xff, 0x4f])]);
        const r = M.scanJp2(file);
        expect(r.rows).toContainEqual(['Size', '30 x 40']);
        expect(r.rows).toContainEqual(['Colour space', 'sRGB']);
        expect(M.scanJp2(u8([1, 2, 3])).ok).toBe(false);
    });
    it('reads the JPEG XL codestream size', () => {
        // small=1, ysize_div8_minus1=3 (32), ratio=1 (1:1): bits LSB first -> 1, 11000, 100
        const bits = [1, 1, 1, 0, 0, 0, 1, 0, 0];
        const bytes = [0xff, 0x0a, 0, 0];
        bits.forEach((v, i) => { bytes[2 + (i >> 3)] |= v << (i & 7); });
        expect(M.jxlSize(u8(bytes), 0)).toEqual({ width: 32, height: 32 });
        expect(M.scanJxl(u8(bytes)).rows).toContainEqual(['Size', '32 x 32']);
        expect(M.scanJxl(u8([1, 2, 3, 4])).ok).toBe(false);
    });
});

describe('XCF', () => {
    it('lists layers with their names and sizes', () => {
        const layer = [...be32(10), ...be32(20), ...be32(0), ...be32(6), ...text('Base\0'), 0];
        const head = [...text('gimp xcf v011\0'), ...be32(100), ...be32(200), ...be32(0), ...be32(100), 0, 0, 0, 0, 0, 0, 0, 0];
        const ptrAt = head.length + 8 + 4;
        const file = u8([...head, ...be32(0), ...be32(0), ...be32(0), ...be32(0), ...be32(0), ...be32(0), ...layer].slice(0, 0).concat(
            [...head], [0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, ...be32(ptrAt + 8)], [0, 0, 0, 0, 0, 0, 0, 0], ...layer));
        const r = M.scanXcf(file);
        expect(r.ok).toBe(true);
        expect(r.rows).toContainEqual(['Size', '100 x 200']);
        expect(M.scanXcf(u8(text('nope'))).ok).toBe(false);
    });
});

function jpegBytes(w, h) {
    return [0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, ...[h >> 8, h & 255, w >> 8, w & 255], 1, 1, 0x11, 0, 0xff, 0xda, 0, 4, 0, 0, ...new Array(2100).fill(7), 0xff, 0xd9];
}

describe('camera RAW', () => {
    function tiffWithThumb() {
        const jpg = jpegBytes(160, 120);
        const entries = [[0x010f, 2, 4, text('Cam\0')], [0x0201, 4, 1, null], [0x0202, 4, 1, null]];
        const ifdOffset = 8;
        const ifdSize = 2 + entries.length * 12 + 4;
        const jpgAt = ifdOffset + ifdSize;
        const out = [0x49, 0x49, 42, 0, ...le32(ifdOffset), ...le16(entries.length)];
        for (const [tag, type, count, v] of entries) {
            out.push(...le16(tag), ...le16(type), ...le32(count));
            out.push(...(v || (tag === 0x0201 ? le32(jpgAt) : le32(jpg.length))));
        }
        out.push(0, 0, 0, 0, ...jpg);
        return u8(out);
    }
    it('finds the make and the embedded JPEG preview of a TIFF based file', () => {
        const r = M.scanRaw(tiffWithThumb(), 'dng');
        expect(r.rows).toContainEqual(['Make', 'Cam']);
        expect(r.preview[0]).toBe(0xff);
        expect(M.jpegInfo(r.preview)).toMatchObject({ width: 160, height: 120 });
    });
    it('falls back to scanning for a JPEG and says when none exists', () => {
        const withJpeg = M.scanRaw(u8([0, 0, 0, ...jpegBytes(64, 48), 0, 0]), 'raw');
        expect(withJpeg.preview).not.toBeNull();
        const none = M.scanRaw(u8(new Array(64).fill(0)), 'raw');
        expect(none.preview).toBeNull();
        expect(none.rows).toContainEqual(['Preview', 'No embedded JPEG preview found']);
    });
    it('rejects a lossless JPEG (DNG raw data) as a preview', () => {
        const lossless = jpegBytes(16, 16);
        lossless[3] = 0xc3;
        expect(M.jpegInfo(u8(lossless)).lossless).toBe(true);
    });
});

describe('EPS and PostScript', () => {
    it('reads header comments and decodes an ASCII preview bitmap', () => {
        const eps = u8(text('%!PS-Adobe-3.0 EPSF-3.0\n%%Title: Logo\n%%BoundingBox: 0 0 8 2\n%%BeginPreview: 8 2 1 2\n% FF\n% 00\n%%EndPreview\n%%EndComments\n'));
        const r = M.scanPostScript(eps);
        expect(r.rows).toContainEqual(['Title', 'Logo']);
        expect(r.isEps).toBe(true);
        expect(r.preview.width).toBe(8);
        expect(r.preview.rgba[0]).toBe(255);
        expect(r.preview.rgba[8 * 4]).toBe(0);
    });
    it('uses the PostScript range of a DOS EPS wrapper and notes a TIFF preview', () => {
        const ps = text('%!PS-Adobe-3.0 EPSF-3.0\n%%Title: Wrapped\n');
        const head = [0xc5, 0xd0, 0xd3, 0xc6, ...le32(30), ...le32(ps.length), ...le32(0), ...le32(0), ...le32(30 + ps.length), ...le32(4), 0, 0];
        const r = M.scanPostScript(u8([...head, ...ps, 1, 2, 3, 4]));
        expect(r.textStart).toBe(30);
        expect(r.tiff).toEqual({ offset: 30 + ps.length, length: 4 });
        expect(r.rows).toContainEqual(['Title', 'Wrapped']);
    });
    it('refuses an oversized preview declaration', () => {
        expect(M.decodeAsciiPreview(['%%BeginPreview: 99999 99999 1 5'])).toBeNull();
    });
});

describe('design archives', () => {
    it('lists Sketch pages and artboards and returns the preview', async () => {
        const zip = new JSZip();
        zip.file('meta.json', JSON.stringify({ appVersion: '99', version: 136 }));
        zip.file('pages/p1.json', JSON.stringify({ name: 'Home', layers: [{ _class: 'artboard', name: 'iPhone', frame: { width: 375, height: 812 } }, { _class: 'rectangle', name: 'x' }] }));
        zip.file('previews/preview.png', u8([0x89, 0x50, 0x4e, 0x47]));
        const r = await M.readDesignZip(JSZip, await zip.generateAsync({ type: 'uint8array' }), 'sketch');
        expect(r.items).toContainEqual({ group: 'Artboard', name: 'iPhone', detail: '375 x 812' });
        expect(r.rows).toContainEqual(['Artboards', '1']);
        expect(r.preview[0]).toBe(0x89);
    });
    it('lists XD artboards from the manifest', async () => {
        const zip = new JSZip();
        zip.file('manifest', JSON.stringify({ 'component-type': 'application/vnd.adobe.sparkler.project+dcx', children: [{ name: 'artwork', children: [{ name: 'Login', path: 'artwork/artboard-1' }] }] }));
        const r = await M.readDesignZip(JSZip, await zip.generateAsync({ type: 'uint8array' }), 'xd');
        expect(r.items).toEqual([{ group: 'Artboard', name: 'Login', detail: 'artwork/artboard-1' }]);
    });
    it('rejects non-zip data and reads the fig-kiwi outer structure', async () => {
        expect((await M.readDesignZip(JSZip, u8([1, 2, 3, 4]), 'xd')).ok).toBe(false);
        const kiwi = M.scanFigKiwi(u8([...text('fig-kiwi'), ...le32(15), ...le32(3), 1, 2, 3]));
        expect(kiwi.rows).toContainEqual(['Version', '15']);
        expect(M.scanFigKiwi(u8(text('#FIG 3.2\n')))).toBeNull();
    });
});
