import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import zlib from 'node:zlib';

const require = createRequire(import.meta.url);
const E = require('../src/webview/engines/editmedia/exifCore.js');
const P = require('../src/webview/engines/editmedia/pngTextCore.js');
const W = require('../src/webview/engines/editmedia/webpMetaCore.js');
const B = require('../src/webview/engines/editmedia/tagsBytes.js');

const cat = (...p) => B.concat(p.map((x) => (typeof x === 'string' ? B.latin1Bytes(x) : x)));
const err = (fn) => { try { fn(); } catch (e) { return e instanceof B.TagError ? e.message : 'other:' + e.message; } return null; };
const ascii = (s) => cat(s, Uint8Array.of(0));
const ent = (tag, type, raw, count) => ({ tag, type, count: count === undefined ? raw.length : count, raw });
const u16 = (n) => Uint8Array.of(n & 255, n >> 8);
const u32 = (n) => B.put32le(n);

function exifModel(extra = {}) {
  return {
    little: true, notes: [],
    ifd0: [ent(0x010f, 2, ascii('Canon')), ent(0x013b, 2, ascii('Old Artist')), ent(0x0112, 3, u16(1), 1)],
    exif: [ent(0x9003, 2, ascii('2020:01:02 03:04:05')), ent(0x927c, 7, Uint8Array.from({ length: 40 }, (_, i) => i)), ent(0x829a, 5, cat(u32(1), u32(250)), 1)],
    gps: [ent(1, 2, ascii('N')), ent(2, 5, cat(u32(40), u32(1), u32(26), u32(1), u32(46), u32(1)), 3)],
    interop: null, ifd1: [ent(0x0103, 3, u16(6), 1)], thumb: Uint8Array.of(0xff, 0xd8, 1, 2, 3, 0xff, 0xd9),
    ...extra,
  };
}
const seg = (marker, data) => cat(Uint8Array.of(0xff, marker), B.put16be(data.length + 2), data);
const SCAN = Uint8Array.of(0xff, 0xda, 0, 4, 1, 2, 0x12, 0x34, 0xff, 0x00, 0x56, 0xff, 0xd9);
function jpeg({ exif = exifModel(), xmp = 'xmp exif:GPSLatitude here', iptc = true } = {}) {
  const parts = [Uint8Array.of(0xff, 0xd8), seg(0xe0, cat('JFIF\0', Uint8Array.of(1, 1, 0, 0, 1, 0, 1, 0, 0)))];
  if (exif) parts.push(seg(0xe1, cat('Exif\0\0', E.serializeTiff(exif))));
  if (xmp) parts.push(seg(0xe1, cat('http://ns.adobe.com/xap/1.0/\0', xmp)));
  if (iptc) parts.push(seg(0xed, cat('Photoshop 3.0\0', Uint8Array.of(1, 2, 3))));
  parts.push(seg(0xfe, B.ascii('a comment')), seg(0xe2, cat('ICC_PROFILE\0', Uint8Array.of(1, 1, 9, 9))), seg(0xdb, new Uint8Array(65)), seg(0xc0, new Uint8Array(15)), SCAN);
  return cat(...parts);
}
const scanOf = (bytes) => bytes.subarray(E.segments(bytes).scanStart);

describe('exif: reading', () => {
  it('parses a hand built little endian TIFF', () => {
    const tiff = cat('II', Uint8Array.of(42, 0), u32(8), u16(1), u16(0x010f), u16(2), u32(4), ascii('Abc'), u32(0));
    const m = E.parseTiff(tiff);
    expect(m.little).toBe(true);
    expect(B.latin1(m.ifd0[0].raw)).toBe('Abc\0');
  });
  it('lists tags with names, values, and the editable keys', () => {
    const r = E.read(jpeg());
    const by = (n) => r.rows.find((x) => x.name === n);
    expect(by('Make').value).toBe('Canon');
    expect(by('Artist').editable).toBe('Artist');
    expect(by('ExposureTime').value).toContain('1/250');
    expect(by('GPSLatitude').value).toContain('40/1');
    expect(r).toMatchObject({ hasExif: true, hasGps: true, hasXmp: true, xmpHasGps: true, hasIptc: true, thumbnailBytes: 7 });
    expect(r.comments).toEqual(['a comment']);
  });
  it('reports a file without metadata', () => {
    expect(E.read(jpeg({ exif: null, xmp: '', iptc: false })).hasExif).toBe(false);
  });
});

describe('exif: writing', () => {
  it('edits text tags, drops the MakerNote with a note, keeps thumbnail and GPS, and leaves the scan identical', () => {
    const src = jpeg();
    const out = E.write(src, { set: { Artist: 'New Artist', Copyright: '(c) Me', DateTimeOriginal: '2024:05:17 14:30:00', UserComment: 'hello' } });
    const r = E.read(out.bytes);
    const by = (n) => r.rows.find((x) => x.name === n).value;
    expect(by('Artist')).toBe('New Artist');
    expect(by('Copyright')).toBe('(c) Me');
    expect(by('DateTimeOriginal')).toBe('2024:05:17 14:30:00');
    expect(by('UserComment')).toBe('hello');
    expect(by('Make')).toBe('Canon');
    expect(r.hasGps).toBe(true);
    expect(r.thumbnailBytes).toBe(7);
    expect(r.rows.find((x) => x.name === 'MakerNote')).toBeUndefined();
    expect(out.notes.join(' ')).toMatch(/MakerNote/);
    expect(B.equalBytes(scanOf(out.bytes), scanOf(src))).toBe(true);
    expect(B.latin1(out.bytes)).toContain('a comment');
  });
  it('removes a tag with an empty value and edits a big endian file', () => {
    const be = exifModel({ little: false, ifd0: [ent(0x013b, 2, ascii('X Artist')), ent(0x0112, 3, Uint8Array.of(0, 1), 1)], gps: null, thumb: null, ifd1: null });
    const src = jpeg({ exif: be });
    expect(E.read(src).rows.find((x) => x.name === 'Orientation').value).toBe('1');
    const out = E.write(src, { set: { Artist: '' } });
    expect(E.read(out.bytes).rows.find((x) => x.name === 'Artist')).toBeUndefined();
  });
  it('removes GPS, and the XMP block when it holds GPS too', () => {
    const out = E.write(jpeg(), { removeGps: true });
    const r = E.read(out.bytes);
    expect(r.hasGps).toBe(false);
    expect(r.hasXmp).toBe(false);
    expect(r.rows.find((x) => x.name === 'Make')).toBeDefined();
    expect(out.notes.join(' ')).toMatch(/XMP/);
  });
  it('removes all metadata but keeps the colour profile and the scan', () => {
    const src = jpeg();
    const out = E.write(src, { removeAll: true });
    const r = E.read(out.bytes);
    expect(r).toMatchObject({ hasExif: false, hasXmp: false, hasIptc: false, comments: [] });
    expect(B.latin1(out.bytes)).toContain('ICC_PROFILE');
    expect(B.equalBytes(scanOf(out.bytes), scanOf(src))).toBe(true);
  });
  it('adds EXIF to a picture that has none, after the JFIF header', () => {
    const src = jpeg({ exif: null, xmp: '', iptc: false });
    const out = E.write(src, { set: { Artist: 'Brand new' } });
    expect(E.read(out.bytes).rows.find((x) => x.name === 'Artist').value).toBe('Brand new');
    expect(E.segments(out.bytes).segs[0].marker).toBe(0xe0);
  });
  it('refuses bad values', () => {
    const src = jpeg();
    expect(err(() => E.write(src, { set: { Artist: 'Zoë' } }))).toMatch(/plain English/);
    expect(err(() => E.write(src, { set: { DateTime: 'yesterday' } }))).toMatch(/must look like/);
    expect(err(() => E.write(src, { set: { Nope: 'x' } }))).toMatch(/not a tag/);
    expect(err(() => E.write(src, { set: { Artist: 'a'.repeat(5000) } }))).toMatch(/too long/);
  });
});

describe('exif: hostile input', () => {
  it('rejects non JPEG, cut segments and impossible lengths', () => {
    expect(err(() => E.read(B.ascii('hello world!')))).toMatch(/not a JPEG/);
    const src = jpeg();
    expect(err(() => E.read(src.subarray(0, 30)))).toMatch(/cut off/);
    const bad = src.slice(); bad[4] = 0; bad[5] = 1;
    expect(err(() => E.read(bad))).toMatch(/impossible/);
  });
  it('survives truncated EXIF at every length without an unexpected error', () => {
    const src = jpeg();
    for (let n = 0; n < src.length; n += 5) {
      const m = err(() => E.read(src.subarray(0, n)));
      expect(m === null || !m.startsWith('other:')).toBe(true);
    }
  });
  it('notes values that point outside the block, a loop of lists, and huge counts', () => {
    const lie = cat('II', Uint8Array.of(42, 0), u32(8), u16(2), u16(0x010f), u16(2), u32(500), u32(9999), u16(0x0131), u16(2), u32(4), ascii('ok'), Uint8Array.of(0), u32(8));
    const m = E.parseTiff(lie);
    expect(m.ifd0.map((e) => e.tag)).toEqual([0x0131]);
    expect(m.notes.join(' ')).toMatch(/outside/);
    const count = cat('II', Uint8Array.of(42, 0), u32(8), u16(65000), new Uint8Array(30));
    expect(E.parseTiff(count).notes.join(' ')).toMatch(/cut off or too long/);
    expect(err(() => E.parseTiff(cat('XX', Uint8Array.of(42, 0), u32(8))))).toMatch(/byte order/);
  });
  it('will not rewrite a damaged EXIF block', () => {
    const lie = cat('II', Uint8Array.of(42, 0), u32(8), u16(1), u16(0x010f), u16(2), u32(500), u32(9999), u32(0));
    const src = cat(Uint8Array.of(0xff, 0xd8), seg(0xe1, cat('Exif\0\0', lie)), SCAN);
    expect(err(() => E.write(src, { set: { Artist: 'x' } }))).toMatch(/damaged/);
    expect(E.write(src, { removeAll: true }).bytes.length).toBeLessThan(src.length);
  });
});

describe('png text', () => {
  const chunk = (type, data) => P.write ? cat(B.put32be(data.length), type, data, B.put32be(P.crc32(cat(type, data)))) : null;
  const ihdr = chunk('IHDR', cat(B.put32be(1), B.put32be(1), Uint8Array.of(8, 2, 0, 0, 0)));
  const idat = chunk('IDAT', zlib.deflateSync(Uint8Array.of(0, 1, 2, 3)));
  const iend = chunk('IEND', new Uint8Array(0));
  const sig = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
  const inflate = (data, max) => zlib.inflateSync(data, { maxOutputLength: max });
  const src = () => cat(sig, ihdr, chunk('tEXt', cat('Author\0Old')), chunk('zTXt', cat('Comment\0', Uint8Array.of(0), zlib.deflateSync(B.ascii('packed')))),
    chunk('iTXt', cat('Title\0', Uint8Array.of(0, 0), 'fr\0', B.utf8Bytes('Titre'), Uint8Array.of(0), B.utf8Bytes('Été'))), chunk('eXIf', cat('II', Uint8Array.of(42, 0), u32(8), u16(0), u32(0))), idat, iend);

  it('lists all three text kinds, compressed text and other metadata chunks', () => {
    const r = P.read(src(), inflate);
    expect(r.entries.map((x) => [x.keyword, x.text])).toEqual([['Author', 'Old'], ['Comment', 'packed'], ['Title', 'Été']]);
    expect(r.entries[2]).toMatchObject({ lang: 'fr', translated: 'Titre' });
    expect(r.hasExif).toBe(true);
    expect(P.read(src()).entries[1].text).toBeNull();
  });
  it('edits, adds and removes while the pixel chunk stays byte identical', () => {
    const s = src();
    const r = P.read(s, inflate);
    const out = P.write(s, { replace: { [r.entries[0].index]: { keyword: 'Author', text: 'New' }, [r.entries[2].index]: { keyword: 'Title', text: 'Nouveau' } }, remove: [r.entries[1].index], add: [{ keyword: 'Copyright', text: 'Moi' }, { keyword: 'Note', text: 'Zażółć' }] }, r.entries);
    const o = P.read(out, inflate);
    expect(o.entries.map((x) => [x.keyword, x.text, x.chunk]).sort()).toEqual([['Author', 'New', 'tEXt'], ['Copyright', 'Moi', 'tEXt'], ['Note', 'Zażółć', 'iTXt'], ['Title', 'Nouveau', 'iTXt']]);
    expect(o.entries.find((x) => x.keyword === 'Title')).toMatchObject({ lang: 'fr', translated: 'Titre' });
    expect(o.notes).toEqual([]);
    const idatBytes = (b) => { const c = P.chunks(b).list.find((x) => x.type === 'IDAT'); return b.subarray(c.start, c.end); };
    expect(B.equalBytes(idatBytes(out), idatBytes(s))).toBe(true);
    const types = P.chunks(out).list.map((c) => c.type);
    expect(types.indexOf('tEXt')).toBeLessThan(types.indexOf('IDAT'));
  });
  it('removes all text and the EXIF chunk', () => {
    const out = P.write(src(), { removeAllText: true, removeExif: true });
    expect(P.chunks(out).list.map((c) => c.type)).toEqual(['IHDR', 'IDAT', 'IEND']);
  });
  it('rejects bad keywords and values', () => {
    expect(err(() => P.write(src(), { add: [{ keyword: '', text: 'x' }] }))).toMatch(/1 to 79/);
    expect(err(() => P.write(src(), { add: [{ keyword: ' pad', text: 'x' }] }))).toMatch(/start or end/);
    expect(err(() => P.write(src(), { add: [{ keyword: 'k', text: 'a\0b' }] }))).toMatch(/NUL/);
    expect(err(() => P.write(src(), { replace: { 0: { keyword: 'k', text: 'x' } } }))).toMatch(/not a text chunk/);
  });
  it('rejects a wrong signature, a cut chunk and a lying length; flags a bad checksum', () => {
    expect(err(() => P.read(B.ascii('not a png at all')))).toMatch(/signature/);
    const s = src();
    expect(err(() => P.read(s.subarray(0, s.length - 20)))).toMatch(/cut off/);
    const lie = s.slice(); lie.set(B.put32be(0x7ffffff0), 8);
    expect(err(() => P.read(lie))).toMatch(/cut off/);
    const crc = s.slice(); crc[crc.length - 20] ^= 1;
    expect(P.read(crc).notes.join(' ')).toMatch(/checksum/);
  });
  it('turns a corrupt compressed chunk into a note, not a crash, and caps inflated size', () => {
    const bad = cat(sig, ihdr, chunk('zTXt', cat('K\0', Uint8Array.of(0, 1, 2, 3, 4))), idat, iend);
    const r = P.read(bad, inflate);
    expect(r.entries[0].note).toBeTruthy();
    const bomb = cat(sig, ihdr, chunk('zTXt', cat('K\0', Uint8Array.of(0), zlib.deflateSync(new Uint8Array(20 * 1024 * 1024)))), idat, iend);
    expect(P.read(bomb, inflate).entries[0].note).toBeTruthy();
  });
});

describe('webp metadata', () => {
  const ck = (id, data) => cat(id, u32(data.length), data, data.length & 1 ? Uint8Array.of(0) : new Uint8Array(0));
  const exif = cat('Exif\0\0', E.serializeTiff(exifModel({ gps: null, thumb: null, ifd1: null })));
  const webp = () => { const body = cat('WEBP', ck('VP8X', Uint8Array.of(0x0c, 0, 0, 0, 1, 0, 0, 1, 0, 0)), ck('VP8 ', B.ascii('picdata')), ck('EXIF', exif), ck('XMP ', B.ascii('<x/>'))); return cat('RIFF', u32(body.length), body); };
  it('shows EXIF rows and XMP', () => {
    const r = W.read(webp());
    expect(r).toMatchObject({ hasExif: true, hasXmp: true });
    expect(r.rows.find((x) => x.name === 'Make').value).toBe('Canon');
  });
  it('removes EXIF and XMP, fixes the flags and the size, and keeps the picture chunk', () => {
    const out = W.write(webp(), { removeExif: true, removeXmp: true });
    const r = W.read(out);
    expect(r).toMatchObject({ hasExif: false, hasXmp: false });
    expect(r.chunks.map((c) => c.id)).toEqual(['VP8X', 'VP8 ']);
    expect(out[20]).toBe(0);
    expect(B.le32(out, 4)).toBe(out.length - 8);
    expect(B.latin1(out)).toContain('picdata');
  });
  it('removes only one kind when asked', () => {
    const out = W.write(webp(), { removeXmp: true });
    expect(W.read(out)).toMatchObject({ hasExif: true, hasXmp: false });
    expect(out[20]).toBe(0x08);
  });
  it('rejects wrong headers, a lying size and a lying chunk', () => {
    expect(err(() => W.read(B.ascii('RIFF....WAVE1234567890')))).toMatch(/not a WebP/);
    const s = webp();
    expect(err(() => W.read(s.subarray(0, 40)))).toMatch(/cut off/);
    const lie = s.slice(); lie.set(u32(0x7fffff), 16);
    expect(err(() => W.read(lie))).toMatch(/larger than the file/);
  });
});
