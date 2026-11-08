import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const JSZip = require('jszip');
const Z = require('../src/webview/docxZip.js');
const M = require('../src/webview/docxModel.js');
const { richDocx, realSample, DOCUMENT_XML } = require('./helpers/docxFixtures.js');

const enc = (s) => new TextEncoder().encode(s);
const dec = (b) => new TextDecoder().decode(b);

/** Local header plus data of every entry, by name: the bytes that must not change for an untouched part. */
function extents(bytes) {
  const dir = Z.readDirectory(bytes);
  const sorted = dir.entries.slice().sort((a, b) => a.lho - b.lho);
  const map = new Map();
  sorted.forEach((e, i) => map.set(e.name, bytes.subarray(e.lho, i + 1 < sorted.length ? sorted[i + 1].lho : dir.cdOffset)));
  return { dir, map };
}

const central = (bytes, e) => {
  const copy = Uint8Array.from(bytes.subarray(e.cdStart, e.cdStart + e.cdLen));
  new DataView(copy.buffer).setUint32(42, 0, true);
  return copy;
};

async function replaceAndCompare(original, replacement) {
  const out = await Z.replaceEntry(original, 'word/document.xml', enc(replacement), JSZip);
  const before = extents(original);
  const after = extents(out);
  expect(after.dir.entries.map((e) => e.name)).toEqual(before.dir.entries.map((e) => e.name));
  for (const [name, bytes] of before.map) {
    if (name === 'word/document.xml') continue;
    expect(Buffer.from(after.map.get(name)).equals(Buffer.from(bytes)), `${name} unchanged`).toBe(true);
  }
  before.dir.entries.forEach((e, i) => {
    if (e.name === 'word/document.xml') return;
    expect(Buffer.from(central(out, after.dir.entries[i])).equals(Buffer.from(central(original, e))), `${e.name} directory record`).toBe(true);
  });
  return { out, before, after };
}

describe('replacing one part of a docx', () => {
  it('copies every other entry byte for byte (data, header, directory record, order) and stores the new part correctly', async () => {
    const original = new Uint8Array(await richDocx());
    const model = M.createModel(DOCUMENT_XML);
    const edited = M.applyDomState(model, model.paras.map((p, i) => ({ key: i, text: i === 1 ? 'Changed text' : p.text }))).xml;
    const { out, before, after } = await replaceAndCompare(original, edited);

    const zip = await JSZip.loadAsync(out, { checkCRC32: true });
    expect(await zip.file('word/document.xml').async('string')).toBe(edited);
    for (const name of Object.keys(zip.files)) {
      if (name === 'word/document.xml' || name.endsWith('/')) continue;
      const a = await (await JSZip.loadAsync(original)).file(name).async('uint8array');
      expect(Buffer.from(await zip.file(name).async('uint8array')).equals(Buffer.from(a)), name).toBe(true);
    }
    const old = before.dir.entries.find((e) => e.name === 'word/document.xml');
    const now = after.dir.entries.find((e) => e.name === 'word/document.xml');
    expect(now.method).toBe(old.method);
    expect(now.name).toBe(old.name);
    expect(out.length).not.toBe(original.length);
  });

  it('keeps stored (uncompressed) parts stored, and a stored target stays stored', async () => {
    const original = new Uint8Array(await richDocx());
    const png = extents(original).dir.entries.find((e) => e.name === 'word/media/pixel.png');
    expect(png.method).toBe(0);
    const out = await Z.replaceEntry(original, 'docProps/core.xml', enc('<x/>'), JSZip);
    const core = Z.readDirectory(out).entries.find((e) => e.name === 'docProps/core.xml');
    expect(core.method).toBe(0);
    expect(dec(await (await JSZip.loadAsync(out, { checkCRC32: true })).file('docProps/core.xml').async('uint8array'))).toBe('<x/>');
  });

  it('works on the real report.docx from scripts/make-samples.mjs', async () => {
    const original = new Uint8Array(realSample());
    const zip = await JSZip.loadAsync(original);
    const xml = await zip.file('word/document.xml').async('string');
    const model = M.createModel(xml);
    expect(model.paras.length).toBeGreaterThan(5);
    const edited = M.applyDomState(model, model.paras.map((p, i) => ({ key: i, text: i === 0 ? 'Annual report' : p.text }))).xml;
    const { out } = await replaceAndCompare(original, edited);
    const back = await JSZip.loadAsync(out, { checkCRC32: true });
    expect(M.createModel(await back.file('word/document.xml').async('string')).paras[0].text).toBe('Annual report');
  }, 60000);

  it('copies entries that carry a data descriptor (streamed zips) unchanged', async () => {
    const zip = new JSZip();
    zip.file('[Content_Types].xml', '<Types/>');
    zip.file('word/document.xml', DOCUMENT_XML);
    zip.file('word/other.xml', '<o>' + 'x'.repeat(5000) + '</o>');
    const original = new Uint8Array(await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', streamFiles: true }));
    expect(Z.readDirectory(original).entries.filter((e) => !e.name.endsWith('/')).every((e) => (e.flags & 8) !== 0)).toBe(true);
    const { out } = await replaceAndCompare(original, DOCUMENT_XML.replace('Quarterly', 'Annual'));
    await JSZip.loadAsync(out, { checkCRC32: true });
  });

  it('keeps bytes in front of the first entry and a comment after the directory', async () => {
    const zip = new JSZip();
    zip.file('word/document.xml', DOCUMENT_XML);
    zip.file('a.txt', 'a');
    const base = new Uint8Array(await zip.generateAsync({ type: 'uint8array', comment: 'keep me' }));
    const out = await Z.replaceEntry(base, 'word/document.xml', enc('<w:document/>'), JSZip);
    const loaded = await JSZip.loadAsync(out, { checkCRC32: true });
    expect(loaded.comment).toBe('keep me');
    expect(await loaded.file('a.txt').async('string')).toBe('a');
  });
});

describe('zip safety', () => {
  it('refuses damaged, truncated, empty and non-zip input', async () => {
    const good = new Uint8Array(await richDocx());
    expect(() => Z.readDirectory(new Uint8Array(0))).toThrow(Z.DocxZipError);
    expect(() => Z.readDirectory(enc('not a zip file at all, just text'))).toThrow(Z.DocxZipError);
    expect(() => Z.readDirectory(good.subarray(0, good.length - 30))).toThrow(Z.DocxZipError);
    const broken = Uint8Array.from(good);
    new DataView(broken.buffer).setUint32(Z.readDirectory(good).cdOffset, 0, true);
    expect(() => Z.readDirectory(broken)).toThrow(Z.DocxZipError);
    await expect(Z.replaceEntry(good, 'word/missing.xml', enc('x'), JSZip)).rejects.toThrow(/missing/);
  });

  it('refuses more entries than the limit', async () => {
    const zip = new JSZip();
    for (let i = 0; i <= Z.LIMITS.entries; i++) zip.file(`f${i}.txt`, '');
    const bytes = new Uint8Array(await zip.generateAsync({ type: 'uint8array' }));
    expect(() => Z.readDirectory(bytes)).toThrow(/too many/);
  });

  it('refuses zip64 and encrypted parts', async () => {
    const good = new Uint8Array(await richDocx());
    const dir = Z.readDirectory(good);
    const zip64 = Uint8Array.from(good);
    new DataView(zip64.buffer).setUint32(dir.eocd + 16, 0xffffffff, true);
    expect(() => Z.readDirectory(zip64)).toThrow(/Zip64/);
    const encrypted = Uint8Array.from(good);
    const target = dir.entries.find((e) => e.name === 'word/document.xml');
    new DataView(encrypted.buffer).setUint16(target.cdStart + 8, target.flags | 1, true);
    await expect(Z.replaceEntry(encrypted, 'word/document.xml', enc('x'), JSZip)).rejects.toThrow(/encrypted/);
  });
});
