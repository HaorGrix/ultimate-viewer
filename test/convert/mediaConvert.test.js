import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

const req = createRequire(import.meta.url);
const A = req('../../src/webview/engines/convert/mediaAudioCore.js');
const I = req('../../src/webview/engines/convert/mediaImageCore.js');
const S = req('../../src/webview/engines/convert/mediaSubtitleCore.js');
const G = req('../../src/webview/engines/convert/mediaGltfCore.js');
const M = req('../../src/webview/engines/convert/mediaConvert.js');
const Mesh = req('../../src/webview/engines/convert/meshConvert.js');
const enc = (s) => new TextEncoder().encode(s);
const dec = (b) => new TextDecoder().decode(b);

const sine = (n, rate, hz) => Float32Array.from({ length: n }, (_, i) => Math.sin((2 * Math.PI * hz * i) / rate) * 0.5);

describe('audio: WAV and AIFF', () => {
    it('round-trips 16-bit stereo WAV within one quantisation step', () => {
        const left = sine(800, 8000, 440); const right = sine(800, 8000, 880);
        const back = A.parseWav(A.writeWav([left, right], 8000));
        expect(back.sampleRate).toBe(8000);
        expect(back.channels).toHaveLength(2);
        for (let i = 0; i < 800; i++) { expect(Math.abs(back.channels[0][i] - left[i])).toBeLessThan(1 / 16000); expect(Math.abs(back.channels[1][i] - right[i])).toBeLessThan(1 / 16000); }
    });
    it('round-trips AIFF, and converts AIFF to WAV and WAV to AIFF by parsing', async () => {
        const ch = sine(500, 22050, 300);
        const aiff = A.writeAiff([ch], 22050);
        const parsed = A.parseAiff(aiff);
        expect(parsed.sampleRate).toBe(22050);
        expect(Math.abs(parsed.channels[0][100] - ch[100])).toBeLessThan(1 / 16000);
        const wav = await M.convert('aiff', 'wav', aiff);
        expect(wav.ok).toBe(true);
        expect(A.parseWav(wav.data).sampleRate).toBe(22050);
        const back = await M.convert('wav', 'aiff', wav.data);
        expect(back.ok).toBe(true);
        expect(A.parseAiff(back.data).channels[0].length).toBe(500);
    });
    it('writes an odd-length AIFF with a pad byte and reads 44100 exactly', () => {
        const aiff = A.writeAiff([new Float32Array(3)], 44100);
        expect(aiff.length % 2).toBe(0);
        expect(A.parseAiff(aiff).sampleRate).toBe(44100);
    });
    it('applies mono, sample rate and trim options', async () => {
        const wav = A.writeWav([sine(16000, 16000, 100), sine(16000, 16000, 200)], 16000);
        const r = await M.convert('wav', 'wav:rate=8000,mono=1,start=0.25,end=0.75', wav);
        expect(r.ok).toBe(true);
        const out = A.parseWav(r.data);
        expect(out.sampleRate).toBe(8000);
        expect(out.channels).toHaveLength(1);
        expect(out.channels[0].length).toBe(4000);
        expect(r.warnings.join(' ')).toMatch(/mixed into one/);
        expect(r.warnings.join(' ')).toMatch(/trimmed/);
    });
    it('refuses bad options and an empty trim range', async () => {
        const wav = A.writeWav([sine(100, 8000, 100)], 8000);
        expect((await M.convert('wav', 'wav:rate=12345', wav)).ok).toBe(false);
        expect((await M.convert('wav', 'wav:start=5,end=6', wav)).error.message).toMatch(/trim range is empty/);
        expect((await M.convert('wav', 'wav:bogus=1', wav)).ok).toBe(false);
    });
    it('reads 8, 24 and 32-bit integer and float WAV', () => {
        const make = (format, bits, write) => {
            const bytes = bits / 8; const out = new Uint8Array(44 + 2 * bytes); const dv = new DataView(out.buffer);
            enc('RIFF').forEach((c, i) => { out[i] = c; }); dv.setUint32(4, 36 + 2 * bytes, true); enc('WAVEfmt ').forEach((c, i) => { out[8 + i] = c; });
            dv.setUint32(16, 16, true); dv.setUint16(20, format, true); dv.setUint16(22, 1, true); dv.setUint32(24, 8000, true); dv.setUint32(28, 8000 * bytes, true); dv.setUint16(32, bytes, true); dv.setUint16(34, bits, true);
            enc('data').forEach((c, i) => { out[36 + i] = c; }); dv.setUint32(40, 2 * bytes, true);
            write(dv); return out;
        };
        expect(A.parseWav(make(1, 8, (dv) => { dv.setUint8(44, 255); dv.setUint8(45, 0); })).channels[0][0]).toBeCloseTo(127 / 128, 5);
        expect(A.parseWav(make(1, 24, (dv) => { dv.setUint8(44, 0); dv.setUint8(45, 0); dv.setUint8(46, 0x40); })).channels[0][0]).toBeCloseTo(0.5, 5);
        expect(A.parseWav(make(1, 32, (dv) => dv.setInt32(44, -1073741824, true))).channels[0][0]).toBeCloseTo(-0.5, 5);
        expect(A.parseWav(make(3, 32, (dv) => dv.setFloat32(44, 0.25, true))).channels[0][0]).toBeCloseTo(0.25, 5);
    });
    it('rejects malformed, truncated and compressed audio files', () => {
        expect(() => A.parseWav(enc('not a wav at all'))).toThrow(/not a WAV/);
        const good = A.writeWav([sine(100, 8000, 100)], 8000);
        expect(() => A.parseWav(good.subarray(0, 30))).toThrow();
        const adpcm = good.slice(); new DataView(adpcm.buffer).setUint16(20, 2, true);
        expect(() => A.parseWav(adpcm)).toThrow(/compression/);
        const noData = good.slice(0, 36);
        expect(() => A.parseWav(noData)).toThrow(/no audio data/);
        const aiff = A.writeAiff([sine(100, 8000, 100)], 8000);
        expect(() => A.parseAiff(aiff.subarray(0, 60))).toThrow(/cut short/);
        expect(() => A.parseAiff(enc('FORM\0\0\0\0JUNKJUNKJUNKJUNK'))).toThrow(/AIFF/);
    });
    it('caps channels, rate and length from a hostile header', () => {
        const wav = A.writeWav([sine(10, 8000, 100)], 8000);
        const many = wav.slice(); new DataView(many.buffer).setUint16(22, 200, true);
        expect(() => A.parseWav(many)).toThrow(/channels/);
        const rate = wav.slice(); new DataView(rate.buffer).setUint32(24, 4000000000, true);
        expect(() => A.parseWav(rate)).toThrow(/sample rate/);
        expect(() => A.resample([new Float32Array(10)], 8000, 48000)).not.toThrow();
        expect(() => A.writeWav([new Float32Array(0)], 8000)).not.toThrow();
    });
    it('says the editor cannot decode a compressed format when Web Audio is absent', async () => {
        const r = await M.convert('mp3', 'wav', enc('ID3 not audio'));
        expect(r.ok).toBe(false);
        expect(r.error.message).toBe('This editor cannot decode mp3 audio.');
    });
});

// ---- pictures

function rgba(w, h, fn) {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(fn(x, y), (y * w + x) * 4);
    return { width: w, height: h, data };
}

/** A small standard GIF LZW decoder so the encoder is checked against the format, not against itself. */
function gifDecode(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(dec(bytes.subarray(0, 6))).toBe('GIF89a');
    const w = dv.getUint16(6, true); const h = dv.getUint16(8, true);
    const flags = bytes[10]; const tableSize = 1 << ((flags & 7) + 1);
    let p = 13; const table = bytes.subarray(p, p + tableSize * 3); p += tableSize * 3;
    let transparent = -1;
    for (;;) {
        if (bytes[p] === 0x21) { if (bytes[p + 1] === 0xf9) { if (bytes[p + 3] & 1) transparent = bytes[p + 6]; } p += 2; while (bytes[p]) p += bytes[p] + 1; p++; } else break;
    }
    expect(bytes[p]).toBe(0x2c); p += 10;
    const minCode = bytes[p++]; const chunks = [];
    while (bytes[p]) { chunks.push(bytes.subarray(p + 1, p + 1 + bytes[p])); p += bytes[p] + 1; }
    expect(bytes[p + 1]).toBe(0x3b);
    const data = Uint8Array.from(chunks.flatMap((c) => Array.from(c)));
    const clear = 1 << minCode; const end = clear + 1;
    let size = minCode + 1; let dict = []; let bits = 0; let acc = 0; let at = 0; let prev = null; const out = [];
    const reset = () => { dict = []; for (let i = 0; i < clear; i++) dict.push([i]); dict.push(null, null); size = minCode + 1; prev = null; };
    reset();
    for (;;) {
        while (bits < size && at < data.length) { acc |= data[at++] << bits; bits += 8; }
        if (bits < size) break;
        const code = acc & ((1 << size) - 1); acc >>>= size; bits -= size;
        if (code === clear) { reset(); continue; }
        if (code === end) break;
        let entry;
        if (code < dict.length) entry = dict[code]; else entry = prev.concat(prev[0]);
        out.push(...entry);
        if (prev) dict.push(prev.concat(entry[0]));
        prev = entry;
        if (dict.length === (1 << size) && size < 12) size++;
    }
    return { w, h, table, indices: out, transparent };
}

describe('pictures', () => {
    it('writes a BMP that reads back (24-bit flattens alpha on white, 32-bit keeps it)', () => {
        const img = rgba(3, 2, (x, y) => [x * 80, y * 100, 7, x === 2 ? 0 : 255]);
        const b24 = I.writeBmp(img, 24); const dv24 = new DataView(b24.buffer);
        expect(dec(b24.subarray(0, 2))).toBe('BM');
        expect(dv24.getInt32(18, true)).toBe(3); expect(dv24.getInt32(22, true)).toBe(2); expect(dv24.getUint16(28, true)).toBe(24);
        expect(b24.length).toBe(54 + 12 * 2);
        const first = dv24.getUint32(10, true) + 12; // bottom row is the last source row, so row 0 comes second
        expect([b24[first + 2], b24[first + 1], b24[first]]).toEqual([0, 0, 7]);
        const tp = first + 6; expect([b24[tp], b24[tp + 1], b24[tp + 2]]).toEqual([255, 255, 255]);
        const b32 = I.writeBmp(img, 32); const dv32 = new DataView(b32.buffer);
        expect(dv32.getUint16(28, true)).toBe(32); expect(b32.length).toBe(122 + 24);
        expect(b32[122 + 3 + 12 + 8]).toBe(0);
    });
    it('writes a baseline TIFF with the right tags and pixel data', () => {
        const img = rgba(2, 2, (x, y) => [x * 100, y * 100, 50, 255]);
        const t = I.writeTiff(img); const dv = new DataView(t.buffer);
        expect(dv.getUint16(2, true)).toBe(42);
        expect(Array.from(t.subarray(8, 11))).toEqual([0, 0, 50]);
        const ifd = dv.getUint32(4, true); const n = dv.getUint16(ifd, true);
        expect(n).toBe(12);
        const tags = {}; for (let i = 0; i < n; i++) tags[dv.getUint16(ifd + 2 + i * 12, true)] = dv.getUint32(ifd + 2 + i * 12 + 8, true);
        expect(tags[256]).toBe(2); expect(tags[279]).toBe(12); expect(dv.getUint16(ifd + 2 + 4 * 12 + 8, true)).toBe(2);
        const alpha = I.writeTiff(rgba(2, 1, () => [1, 2, 3, 100]));
        const adv = new DataView(alpha.buffer); const aifd = adv.getUint32(4, true);
        expect(adv.getUint16(aifd, true)).toBe(13);
        const bitsAt = adv.getUint32(aifd + 2 + 2 * 12 + 8, true);
        expect([0, 1, 2, 3].map((i) => adv.getUint16(bitsAt + i * 2, true))).toEqual([8, 8, 8, 8]);
    });
    it('writes a GIF that decodes to the same indices (exact palette, transparency, and a many-colour image)', () => {
        const flat = rgba(5, 4, (x, y) => [x * 50, y * 60, 9, 255]);
        const g = I.writeGif(flat); const d = gifDecode(g.data);
        expect(d.w).toBe(5); expect(d.indices).toHaveLength(20);
        for (let i = 0; i < 20; i++) {
            const c = d.indices[i]; const x = i % 5; const y = Math.floor(i / 5);
            expect(Math.abs(d.table[c * 3] - x * 50)).toBeLessThanOrEqual(8); expect(Math.abs(d.table[c * 3 + 1] - y * 60)).toBeLessThanOrEqual(8);
        }
        const hole = rgba(4, 4, (x) => [200, 10, 10, x < 2 ? 0 : 255]);
        const h = I.writeGif(hole); const hd = gifDecode(h.data);
        expect(h.transparent).toBe(true); expect(hd.transparent).toBe(0);
        expect(hd.indices.slice(0, 4)).toEqual([0, 0, 1, 1]);
        const big = rgba(120, 120, (x, y) => [(x * 37 + y * 11) & 255, (x * 5 + y * 91) & 255, (x * y) & 255, 255]);
        const bd = gifDecode(I.writeGif(big).data);
        expect(bd.indices).toHaveLength(14400);
        let worst = 0;
        for (let i = 0; i < 14400; i++) { const c = bd.indices[i]; const o = i * 4; worst = Math.max(worst, Math.abs(bd.table[c * 3] - big.data[o]), Math.abs(bd.table[c * 3 + 1] - big.data[o + 1]), Math.abs(bd.table[c * 3 + 2] - big.data[o + 2])); }
        expect(worst).toBeLessThan(80);
    });
    it('writes an ICO directory with PNG payloads and size 256 stored as 0', () => {
        const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
        const ico = I.writeIco([{ size: 16, png }, { size: 256, png }]); const dv = new DataView(ico.buffer);
        expect(dv.getUint16(2, true)).toBe(1); expect(dv.getUint16(4, true)).toBe(2);
        expect(ico[6]).toBe(16); expect(ico[22]).toBe(0);
        expect(dv.getUint32(6 + 12, true)).toBe(38); expect(ico.subarray(38, 42)).toEqual(png.subarray(0, 4));
        expect(() => I.writeIco([{ size: 17, png }])).toThrow(/not allowed/);
        expect(() => I.writeIco([])).toThrow();
    });
    it('rejects a picture over the pixel cap or with short data', () => {
        expect(() => I.writeBmp({ width: 20000, height: 2, data: new Uint8ClampedArray(8) }, 24)).toThrow(/larger than/);
        expect(() => I.writeTiff({ width: 4, height: 4, data: new Uint8ClampedArray(8) })).toThrow(/cut short/);
        expect(() => I.writeGif({ width: 0, height: 4, data: new Uint8ClampedArray(0) })).toThrow(/no usable size/);
    });
    it('writes a PDF with a correct cross-reference table, JPEG passthrough and a Flate image with soft mask', async () => {
        const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 3, 0, 5, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xd9]);
        expect(I.jpegInfo(jpeg)).toEqual({ width: 5, height: 3, components: 3 });
        expect(I.jpegOrientation(jpeg)).toBe(1);
        const pdf = await I.writePdf([{ width: 5, height: 3, jpeg }, { width: 2, height: 2, rgba: rgba(2, 2, () => [9, 9, 9, 128]).data }]);
        const text = new TextDecoder('latin1').decode(pdf);
        expect(text.startsWith('%PDF-1.4')).toBe(true);
        expect(text).toMatch(/\/DCTDecode/); expect(text).toMatch(/\/SMask \d+ 0 R/); expect(text).toMatch(/\/Count 2/);
        expect(text).toMatch(/\/MediaBox \[0 0 5 3\]/);
        const xrefAt = Number(/startxref\n(\d+)/.exec(text)[1]);
        expect(text.slice(xrefAt, xrefAt + 4)).toBe('xref');
        const count = Number(/xref\n0 (\d+)/.exec(text)[1]);
        const rows = text.slice(xrefAt).split('\n').slice(3, 3 + count - 1);
        rows.forEach((row, i) => { expect(text.slice(Number(row.slice(0, 10)), Number(row.slice(0, 10)) + String(i + 1).length + 6)).toBe((i + 1) + ' 0 obj'); });
    });
    it('reads the EXIF orientation of a JPEG and refuses unusable JPEGs for passthrough', () => {
        const exif = Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0, 30, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0xff, 0xd9]);
        expect(I.jpegOrientation(exif)).toBe(6);
        expect(I.jpegInfo(Uint8Array.from([1, 2, 3, 4]))).toBeNull();
        expect(I.jpegInfo(Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 3, 0, 5, 4, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]))).toBeNull();
    });
});

// ---- subtitles

const SRT = '1\n00:00:01,000 --> 00:00:03,500\nHello <i>there</i>\nsecond line\n\n2\n00:01:00,250 --> 00:01:02,000\nBye\n';

describe('subtitles', () => {
    const times = (ext, bytes) => req('../../src/webview/engines/views/subtitleCore.js').parseSubtitles(ext, dec(bytes)).cues.map((c) => [c.start, c.text]);
    it('keeps timing through srt to vtt to ass to sub and back to srt', async () => {
        const vtt = await M.convert('srt', 'vtt', enc(SRT)); expect(vtt.ok).toBe(true);
        expect(dec(vtt.data).startsWith('WEBVTT')).toBe(true);
        const ass = await M.convert('vtt', 'ass', vtt.data); expect(ass.ok).toBe(true);
        expect(dec(ass.data)).toMatch(/Dialogue: 0,0:00:01\.00,0:00:03\.50,Default,,0,0,0,,Hello there\\Nsecond line/);
        const sub = await M.convert('ass', 'sub-25', ass.data); expect(sub.ok).toBe(true);
        expect(dec(sub.data)).toMatch(/^\{1\}\{1\}25\n\{25\}\{88\}Hello there\|second line/);
        const srt = await M.convert('sub', 'srt', sub.data); expect(srt.ok).toBe(true);
        expect(times('srt', srt.data)).toEqual([[1000, 'Hello there\nsecond line'], [60240, 'Bye']]); // 60.25 s is 1506.25 frames at 25 fps: MicroDVD keeps whole frames
        expect(sub.warnings.join(' ')).toMatch(/frames per second/);
        expect(ass.warnings.join(' ')).toMatch(/Styling/);
    });
    it('writes lrc with centisecond stamps, drops end times and says so', async () => {
        const lrc = await M.convert('srt', 'lrc', enc(SRT));
        expect(dec(lrc.data)).toBe('[00:01.00]Hello there\n[00:01.00]second line\n[01:00.25]Bye\n');
        expect(lrc.warnings.join(' ')).toMatch(/end times are dropped/);
        const back = await M.convert('lrc', 'srt', lrc.data);
        expect(dec(back.data)).toMatch(/00:00:01,000 --> 00:00:04,000/);
        expect(back.warnings.join(' ')).toMatch(/no end times/);
    });
    it('escapes markup in VTT and braces in ASS, and reads a Windows-1252 file with a warning', async () => {
        const tricky = await M.convert('srt', 'vtt', enc('1\n00:00:01,000 --> 00:00:02,000\n5 < 6 & 7\n'));
        expect(dec(tricky.data)).toMatch(/5 &lt; 6 &amp; 7/);
        const ass = await M.convert('srt', 'ass', enc('1\n00:00:01,000 --> 00:00:02,000\nx { y\n'));
        expect(dec(ass.data)).toMatch(/,,x \( y$/m);
        expect(ass.warnings.join(' ')).toMatch(/round brackets/);
        const cp = await M.convert('srt', 'vtt', Uint8Array.from([...enc('1\n00:00:01,000 --> 00:00:02,000\ncaf'), 0xe9, 10]));
        expect(dec(cp.data)).toMatch(/café/); expect(cp.warnings.join(' ')).toMatch(/Windows-1252/);
    });
    it('refuses empty, unknown and oversized input', async () => {
        expect((await M.convert('srt', 'vtt', enc('nothing here'))).error.message).toMatch(/No subtitle lines/);
        expect((await M.convert('srt', 'doc', enc(SRT))).ok).toBe(false);
        expect((await M.convert('srt', 'vtt', new Uint8Array(S.MAX_BYTES + 1))).error.code).toBe('too-large');
    });
    it('offers every other subtitle format and the five frame rates', () => {
        const formats = S.targetsFor('srt').map((t) => t.format);
        expect(formats).toEqual(['vtt', 'lrc', 'ass', 'sub-23.976', 'sub-24', 'sub-25', 'sub-29.97', 'sub-30']);
        expect(S.targetsFor('png')).toEqual([]);
    });
});

// ---- 3D

const TRI_ASCII = 'solid t\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid t\n';

describe('glTF and GLB', () => {
    it('converts STL to GLB and glTF, and the result reads back through the mesh reader', async () => {
        const glb = await M.convert('stl', 'glb', enc(TRI_ASCII)); expect(glb.ok).toBe(true);
        expect(Array.from(glb.data.subarray(0, 4))).toEqual([0x67, 0x6c, 0x54, 0x46]);
        const tris = Mesh.readMesh('glb', glb.data, new Set());
        expect(Array.from(tris)).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 0]);
        const gltf = await M.convert('obj', 'gltf', enc('v 0 0 0\nv 2 0 0\nv 0 2 0\nvt 0 0\nf 1 2 3\n')); expect(gltf.ok).toBe(true);
        const json = JSON.parse(dec(gltf.data));
        expect(json.accessors[0].max).toEqual([2, 2, 0]); expect(json.accessors[0].count).toBe(3);
        expect(Array.from(Mesh.readMesh('gltf', gltf.data, new Set()))).toEqual([0, 0, 0, 2, 0, 0, 0, 2, 0]);
        expect(gltf.warnings.join(' ')).toMatch(/flat normal/);
    });
    it('packs gltf to glb and unpacks it again with identical buffer bytes', async () => {
        const gltf = (await M.convert('stl', 'gltf', enc(TRI_ASCII))).data;
        const glb = await M.convert('gltf', 'glb', gltf); expect(glb.ok).toBe(true);
        const { json, bin } = G.unpackGlb(glb.data);
        expect(json.buffers[0].uri).toBeUndefined(); expect(bin.length).toBe(json.buffers[0].byteLength);
        const again = await M.convert('glb', 'gltf', glb.data); expect(again.ok).toBe(true);
        const a = JSON.parse(dec(gltf)); const b = JSON.parse(dec(again.data));
        expect(b.buffers[0].uri).toBe(a.buffers[0].uri); expect(b.accessors).toEqual(a.accessors);
        expect(again.warnings.join(' ')).toMatch(/third larger/);
    });
    it('joins several data-URI buffers and remaps the views', async () => {
        const b64 = (arr) => 'data:application/octet-stream;base64,' + Buffer.from(arr).toString('base64');
        const src = { asset: { version: '2.0' }, buffers: [{ byteLength: 3, uri: b64([1, 2, 3]) }, { byteLength: 2, uri: b64([9, 8]) }], bufferViews: [{ buffer: 0, byteLength: 3 }, { buffer: 1, byteLength: 2 }] };
        const r = await M.convert('gltf', 'glb', enc(JSON.stringify(src))); expect(r.ok).toBe(true);
        const { json, bin } = G.unpackGlb(r.data);
        expect(json.bufferViews).toEqual([{ buffer: 0, byteLength: 3, byteOffset: 0 }, { buffer: 0, byteLength: 2, byteOffset: 4 }]);
        expect(Array.from(bin.subarray(0, 6))).toEqual([1, 2, 3, 0, 9, 8]);
    });
    it('refuses external buffers, bad views, truncated GLB, missing asset and oversize', async () => {
        const ext = await M.convert('gltf', 'glb', enc('{"asset":{"version":"2.0"},"buffers":[{"byteLength":4,"uri":"mesh.bin"}]}'));
        expect(ext.ok).toBe(false); expect(ext.error.message).toMatch(/outside file/);
        const view = await M.convert('gltf', 'glb', enc('{"asset":{"version":"2.0"},"buffers":[],"bufferViews":[{"buffer":3,"byteLength":4}]}'));
        expect(view.error.message).toMatch(/does not exist/);
        const glb = (await M.convert('stl', 'glb', enc(TRI_ASCII))).data;
        expect((await M.convert('glb', 'gltf', glb.subarray(0, glb.length - 20))).error.message).toMatch(/cut short/);
        expect((await M.convert('gltf', 'glb', enc('{"nothing":1}'))).error.message).toMatch(/asset/);
        expect((await M.convert('gltf', 'glb', enc('[[['))).ok).toBe(false);
        expect((await M.convert('glb', 'gltf', enc('glTFxxxxxxxxxxxxxxxxxxxx'))).ok).toBe(false);
        expect((await M.convert('stl', 'glb', enc('solid x\nendsolid x\n'))).ok).toBe(false);
        expect((await M.convert('gltf', 'gltf', enc('{}'))).ok).toBe(false);
    });
    it('writes a unit normal even for a zero-area triangle', () => {
        const r = G.trianglesToGltf(Float64Array.from([0, 0, 0, 1, 1, 1, 2, 2, 2]), false);
        const json = JSON.parse(dec(r.data));
        const bin = Buffer.from(json.buffers[0].uri.split(',')[1], 'base64');
        expect(new Float32Array(bin.buffer.slice(bin.byteOffset + 36, bin.byteOffset + 48))[2]).toBe(1);
    });
});

describe('the converter group', () => {
    it('lists targets per type and none for others', () => {
        const f = (e) => M.targetsFor(e).map((t) => t.format);
        expect(f('mp3')).toContain('wav:rate=16000,mono=1');
        expect(f('mp3')).not.toContain('aiff');
        expect(f('wav')).toContain('aiff');
        expect(f('png')).toEqual(expect.arrayContaining(['ico', 'ico-small', 'gif', 'bmp-24', 'bmp-32', 'tiff', 'pdf']));
        expect(f('gif')).not.toContain('gif'); expect(f('bmp')).not.toContain('bmp-24');
        expect(f('ico')).not.toContain('ico');
        expect(f('srt')).toContain('vtt'); expect(f('stl')).toEqual(['glb', 'gltf']); expect(f('glb')).toEqual(['gltf']);
        expect(f('txt')).toEqual([]); expect(M.targetsFor(undefined)).toEqual([]);
    });
    it('never rejects: bad input gives a plain error', async () => {
        expect((await M.convert('png', 'gif', null)).ok).toBe(false);
        expect((await M.convert('txt', 'gif', enc('x'))).error.code).toBe('unsupported');
        expect((await M.convert('stl', 'pdf', enc('x'))).ok).toBe(false);
        const png = await M.convert('png', 'tiff', Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0xff, 0xff, 0, 0, 0xff, 0xff]));
        expect(png.ok).toBe(false);
    });
});
