// Subtitle, picture and 3D conversions from the Convert button: the loss dialog comes first, then the Save request carries a valid result (a conversion with nothing lost goes straight to the Save request).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { start } from './helpers.mjs';

let env;
let dir;
const SRT = '1\n00:00:01,000 --> 00:00:03,500\nHello\n\n2\n00:00:05,000 --> 00:00:06,000\nBye\n';
const STL = 'solid t\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid t\n';

function crc32(buf) {
  let c; let crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) { c = (crc ^ buf[n]) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; }
  return (crc ^ 0xffffffff) >>> 0;
}
function png(width, height) {
  const chunk = (type, data) => { const out = Buffer.alloc(12 + data.length); out.writeUInt32BE(data.length, 0); out.write(type, 4, 'ascii'); data.copy(out, 8); out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length); return out; };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) raw.set([x * 10, y * 10, 99, 255], y * (width * 4 + 1) + 1 + x * 4);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'uv-convert-media2-'));
  process.env.UV_SAMPLES = dir;
  await writeFile(join(dir, 'talk.srt'), SRT);
  await writeFile(join(dir, 'part.stl'), STL);
  await writeFile(join(dir, 'pic.png'), png(20, 10));
  env = await start();
});
after(async () => { await env?.stop(); });

async function open(file) {
  const { page, errors } = await env.open(`file=${encodeURIComponent(file)}&csp=strict`);
  await page.waitForFunction(() => window.__sent && window.__sent.includes('rendered'), null, { timeout: 60000 });
  return { page, errors };
}
const labels = (page) => page.evaluate(() => { document.getElementById('global-tb-convert').click(); return Array.from(document.querySelectorAll('.uv-convert-menu [role="menuitem"]')).map((e) => e.textContent); });

async function run(file, label) {
  const { page, errors } = await open(file);
  const items = await labels(page);
  const at = items.indexOf(label);
  assert.ok(at >= 0, items.join('|'));
  await page.evaluate(() => { window.__lastExport = null; });
  await page.click(`.uv-convert-menu [role="menuitem"]:nth-child(${at + 1})`);
  await page.waitForFunction(() => window.__lastExport || document.querySelector('[role="dialog"].uv-cv-dialog'), null, { timeout: 15000 });
  if (await page.evaluate(() => !window.__lastExport)) await page.click('.uv-cv-actions .tb-primary');
  await page.waitForFunction(() => window.__lastExport, null, { timeout: 15000 });
  const sent = await page.evaluate(() => ({ name: window.__lastExport.name, format: window.__lastExport.format, bytes: Array.from(new Uint8Array(window.__lastExport.bytes)) }));
  assert.deepEqual(errors, []);
  await page.close();
  return { ...sent, bytes: Buffer.from(sent.bytes) };
}

test('an SRT converts to WebVTT with the same times', async () => {
  const sent = await run('talk.srt', 'Convert to WebVTT (.vtt)...');
  assert.equal(sent.name, 'talk.vtt'); assert.equal(sent.format, 'vtt');
  const text = sent.bytes.toString('utf8');
  assert.match(text, /^WEBVTT/);
  assert.match(text, /00:00:01\.000 --> 00:00:03\.500\nHello/);
});

test('a PNG converts to an icon with six PNG images, decoded by the browser canvas', async () => {
  const sent = await run('pic.png', 'Convert to Icon with 6 sizes (.ico)...');
  assert.equal(sent.name, 'pic.ico'); assert.equal(sent.format, 'ico');
  assert.equal(sent.bytes.readUInt16LE(4), 6);
  const first = sent.bytes.readUInt32LE(6 + 12);
  assert.deepEqual(Array.from(sent.bytes.subarray(first, first + 4)), [0x89, 0x50, 0x4e, 0x47]);
});

test('a PNG converts to a 24-bit BMP and a PDF with the exact size', async () => {
  const bmp = await run('pic.png', 'Convert to BMP, 24-bit (.bmp)...');
  assert.equal(bmp.name, 'pic.bmp'); assert.equal(bmp.bytes.readInt32LE(18), 20); assert.equal(bmp.bytes.readInt32LE(22), 10);
  const pdf = await run('pic.png', 'Convert to PDF, one page (.pdf)...');
  assert.equal(pdf.format, 'pdf'); assert.match(pdf.bytes.toString('latin1'), /\/MediaBox \[0 0 20 10\]/);
});

test('an STL converts to GLB', async () => {
  const sent = await run('part.stl', 'Convert to GLB (.glb)...');
  assert.equal(sent.name, 'part.glb'); assert.equal(sent.bytes.readUInt32LE(0), 0x46546c67);
});
