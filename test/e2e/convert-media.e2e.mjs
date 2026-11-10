/* global createImageBitmap, Blob, OffscreenCanvas */
// Picture, PDF page and font conversion through the Convert menu: loss dialog first, then the Save dialog request with
// real bytes, which the test decodes again (round trip).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdtemp, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { start, root } from './helpers.mjs';
import { makeFont } from '../../scripts/format-samples.mjs';

let env;
let dir;

function crc32(buf) {
  let c; let crc = ~0;
  for (const byte of buf) { c = (crc ^ byte) & 255; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; crc = (crc >>> 8) ^ c; }
  return ~crc >>> 0;
}
function png(width, height) {
  const chunk = (type, data) => { const out = Buffer.alloc(12 + data.length); out.writeUInt32BE(data.length, 0); out.write(type, 4); data.copy(out, 8); out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length); return out; };
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 6;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const o = y * (width * 4 + 1) + 1 + x * 4; raw[o] = 200; raw[o + 1] = 30; raw[o + 2] = 30; raw[o + 3] = x < width / 2 ? 255 : 0; }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'uv-cm-e2e-'));
  process.env.UV_SAMPLES = dir;
  await writeFile(join(dir, 'pic.png'), png(40, 20));
  await writeFile(join(dir, 'art.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><rect width="40" height="20" fill="#08f"/></svg>');
  await writeFile(join(dir, 'face.ttf'), makeFont({ count: 40 }));
  await copyFile(join(root, 'test', 'extract', 'fixtures', 'document.pdf'), join(dir, 'doc.pdf'));
  env = await start();
});
after(async () => { await env?.stop(); });

async function open(file) {
  const { page, errors } = await env.open(`file=${encodeURIComponent(file)}&csp=strict`);
  await page.waitForFunction(() => window.__sent && window.__sent.includes('rendered'), null, { timeout: 60000 });
  return { page, errors };
}
const labels = (page) => page.evaluate(() => { document.getElementById('global-tb-convert').click(); return Array.from(document.querySelectorAll('.uv-convert-menu [role="menuitem"]')).map((e) => e.textContent); });
// The Convert menu keeps growing; the original items must stay first and in order.
const assertMenuLeads = async (page, expected) => assert.deepEqual((await labels(page)).slice(0, expected.length), expected);
async function pick(page, text) {
  await page.evaluate((t) => { const b = Array.from(document.querySelectorAll('.uv-convert-menu [role="menuitem"]')).find((e) => e.textContent === t); b.click(); }, text);
}
const lastExport = (page) => page.waitForFunction(() => window.__lastExport, null, { timeout: 20000 }).then(() => page.evaluate(() => ({ name: window.__lastExport.name, format: window.__lastExport.format, bytes: Array.from(new Uint8Array(window.__lastExport.bytes)) })));

test('PNG converts to JPEG: options, loss dialog, then bytes that decode to the same size with transparency on white', async () => {
  const { page, errors } = await open('pic.png');
  await assertMenuLeads(page, ['Convert to JPEG...', 'Convert to WebP...']);
  await page.evaluate(() => { window.__lastExport = null; });
  await pick(page, 'Convert to JPEG...');
  await page.waitForSelector('.uv-cv-fields');
  await page.fill('#uv-cm-0', '80');
  await page.click('.uv-cv-actions .tb-primary');
  await page.waitForSelector('.uv-cv-notes');
  assert.match(await page.textContent('.uv-cv-notes'), /transparent areas become white/);
  assert.equal(await page.evaluate(() => window.__lastExport), null, 'nothing is sent before the person agrees');
  await page.click('.uv-cv-actions .tb-primary');
  const sent = await lastExport(page);
  assert.equal(sent.name, 'pic.jpg');
  assert.equal(sent.format, 'jpg');
  const decoded = await page.evaluate(async (bytes) => {
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' }));
    const c = new OffscreenCanvas(bitmap.width, bitmap.height); const g = c.getContext('2d'); g.drawImage(bitmap, 0, 0);
    const right = g.getImageData(35, 10, 1, 1).data;
    return { w: bitmap.width, h: bitmap.height, right: Array.from(right) };
  }, sent.bytes);
  assert.equal(decoded.w, 40);
  assert.equal(decoded.h, 20);
  assert.ok(decoded.right[0] > 230 && decoded.right[1] > 230 && decoded.right[2] > 230, 'the transparent half is white: ' + decoded.right);
  assert.deepEqual(errors, []);
  await page.close();
});

test('SVG converts to PNG at a chosen width and the result re-opens at that size', async () => {
  const { page } = await open('art.svg');
  await assertMenuLeads(page, ['Convert to PNG...', 'Convert to JPEG...', 'Convert to WebP...']);
  await page.evaluate(() => { window.__lastExport = null; });
  await pick(page, 'Convert to PNG...');
  await page.waitForSelector('.uv-cv-fields');
  assert.equal(await page.inputValue('#uv-cm-0'), '40');
  await page.fill('#uv-cm-0', '400');
  await page.click('.uv-cv-actions .tb-primary');
  await page.waitForSelector('.uv-cv-notes');
  await page.click('.uv-cv-actions .tb-primary');
  const sent = await lastExport(page);
  assert.equal(sent.name, 'art.png');
  const size = await page.evaluate(async (bytes) => { const b = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' })); return [b.width, b.height]; }, sent.bytes);
  assert.deepEqual(size, [400, 200]);
  await page.close();
});

test('an out-of-range width is refused in the dialog and nothing is sent', async () => {
  const { page } = await open('art.svg');
  await labels(page);
  await page.evaluate(() => { window.__lastExport = null; });
  await pick(page, 'Convert to PNG...');
  await page.waitForSelector('.uv-cv-fields');
  await page.fill('#uv-cm-0', '16000');
  await page.click('.uv-cv-actions .tb-primary');
  await page.waitForFunction(() => /megapixels/.test(document.querySelector('.uv-cv-error')?.textContent || ''));
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => window.__lastExport || null), null);
  await page.close();
});

test('TTF converts to WOFF and the WOFF converts back to the same tables', async () => {
  const { page } = await open('face.ttf');
  await assertMenuLeads(page, ['Convert to WOFF...']);
  await page.evaluate(() => { window.__lastExport = null; });
  await pick(page, 'Convert to WOFF...');
  await page.waitForSelector('.uv-cv-notes');
  await page.click('.uv-cv-actions .tb-primary');
  const sent = await lastExport(page);
  assert.equal(sent.name, 'face.woff');
  assert.equal(sent.format, 'woff');
  assert.equal(String.fromCharCode(...sent.bytes.slice(0, 4)), 'wOFF');
  await writeFile(join(dir, 'face2.woff'), Buffer.from(sent.bytes));
  await page.close();
  const second = await open('face2.woff');
  await assertMenuLeads(second.page, ['Convert to TrueType or OpenType...']);
  await second.page.evaluate(() => { window.__lastExport = null; });
  await pick(second.page, 'Convert to TrueType or OpenType...');
  await second.page.waitForSelector('.uv-cv-notes');
  await second.page.click('.uv-cv-actions .tb-primary');
  const back = await lastExport(second.page);
  assert.equal(back.name, 'face2.otf');
  const original = await import('node:fs/promises').then((m) => m.readFile(join(dir, 'face.ttf')));
  const tables = (buf) => {
    const out = {};
    for (let i = 0; i < buf.readUInt16BE(4); i++) {
      const at = 12 + i * 16;
      out[buf.toString('latin1', at, at + 4)] = [buf.readUInt32BE(at + 4), buf.subarray(buf.readUInt32BE(at + 8), buf.readUInt32BE(at + 8) + buf.readUInt32BE(at + 12)).toString('hex')];
    }
    return out;
  };
  const after = tables(Buffer.from(back.bytes));
  assert.deepEqual(Object.keys(after), Object.keys(tables(original)).sort());
  assert.deepEqual(after, tables(original), 'every table comes back with the same checksum and bytes');
  await second.page.close();
});

test('PDF pages save as pictures: current page as one PNG, all pages as a zip', async () => {
  const { page } = await open('doc.pdf');
  const items = await labels(page);
  assert.ok(items.includes('Save this page as a picture...') && items.includes('Save pages as pictures...'), items.join('|'));
  await page.evaluate(() => { window.__lastExport = null; });
  await pick(page, 'Save this page as a picture...');
  await page.waitForSelector('.uv-cv-fields');
  await page.click('.uv-cv-actions .tb-primary');
  await page.waitForSelector('.uv-cv-notes');
  await page.click('.uv-cv-actions .tb-primary');
  const one = await lastExport(page);
  assert.equal(one.format, 'png');
  assert.match(one.name, /^doc-page-\d+\.png$/);
  assert.deepEqual(one.bytes.slice(1, 4), [0x50, 0x4e, 0x47]);
  await page.close();
});

test('a page range saves as a zip of pictures that re-opens with one PNG per page, and a bad range is refused', async () => {
  const { page } = await open('doc.pdf');
  await labels(page);
  await page.evaluate(() => { window.__lastExport = null; });
  await pick(page, 'Save pages as pictures...');
  await page.waitForSelector('.uv-cv-fields');
  const rangeId = await page.evaluate(() => Array.from(document.querySelectorAll('.uv-cv-field input')).find((i) => i.placeholder === 'All pages').id);
  await page.fill('#' + rangeId, '9');
  await page.click('.uv-cv-actions .tb-primary');
  await page.waitForFunction(() => /between 1 and 3/.test(document.querySelector('.uv-cv-error')?.textContent || ''));
  await page.fill('#' + rangeId, '1-2');
  await page.click('.uv-cv-actions .tb-primary');
  await page.waitForSelector('.uv-cv-notes');
  assert.match(await page.textContent('.uv-cv-notes'), /2 pages are saved as one zip/);
  await page.click('.uv-cv-actions .tb-primary');
  const sent = await lastExport(page);
  assert.equal(sent.format, 'zip');
  assert.equal(sent.name, 'doc-pages.zip');
  const names = await page.evaluate(async (bytes) => Object.keys((await window.JSZip.loadAsync(new Uint8Array(bytes))).files), sent.bytes);
  assert.deepEqual(names, ['doc-page-1.png', 'doc-page-2.png']);
  await page.close();
});
