// TIFF to PNG and a MIDI note CSV from the Convert button: the Save request carries a real PNG and the expected CSV.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from './helpers.mjs';

let env;
let dir;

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
  return b;
}
function midi() {
  const trk = [0, 0x90, 60, 100, 96, 0x80, 60, 0, 0, 0xff, 0x2f, 0];
  const head = Buffer.alloc(14); head.write('MThd', 0); head.writeUInt32BE(6, 4); head.writeUInt16BE(1, 10); head.writeUInt16BE(96, 12);
  const t = Buffer.alloc(8); t.write('MTrk', 0); t.writeUInt32BE(trk.length, 4);
  return Buffer.concat([head, t, Buffer.from(trk)]);
}

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'uv-convert-raster-'));
  process.env.UV_SAMPLES = dir;
  await writeFile(join(dir, 'pic.tif'), tiff(2, 1, [255, 0, 0, 0, 0, 255]));
  await writeFile(join(dir, 'song.mid'), midi());
  env = await start();
});
after(async () => { await env?.stop(); });

async function run(file, label) {
  const { page, errors } = await env.open(`file=${encodeURIComponent(file)}&csp=strict`);
  await page.waitForFunction(() => window.__sent && window.__sent.includes('rendered'), null, { timeout: 60000 });
  const items = await page.evaluate(() => { document.getElementById('global-tb-convert').click(); return Array.from(document.querySelectorAll('.uv-convert-menu [role="menuitem"]')).map((e) => e.textContent); });
  const at = items.findIndex((i) => i.includes(label));
  assert.ok(at >= 0, items.join('|'));
  await page.evaluate(() => { window.__lastExport = null; });
  await page.click(`.uv-convert-menu [role="menuitem"]:nth-child(${at + 1})`);
  await page.waitForFunction(() => window.__lastExport || document.querySelector('[role="dialog"].uv-cv-dialog'), null, { timeout: 20000 });
  if (await page.evaluate(() => !window.__lastExport)) await page.click('.uv-cv-actions .tb-primary');
  await page.waitForFunction(() => window.__lastExport, null, { timeout: 20000 });
  const sent = await page.evaluate(() => ({ name: window.__lastExport.name, format: window.__lastExport.format, bytes: Array.from(new Uint8Array(window.__lastExport.bytes)) }));
  assert.deepEqual(errors, []);
  await page.close();
  return { ...sent, bytes: Buffer.from(sent.bytes) };
}

test('a TIFF becomes a PNG', async () => {
  const out = await run('pic.tif', 'PNG picture');
  assert.equal(out.format, 'png');
  assert.equal(out.bytes.subarray(1, 4).toString(), 'PNG');
});

test('a MIDI file becomes a note CSV', async () => {
  const out = await run('song.mid', 'MIDI notes (CSV)');
  assert.equal(out.format, 'csv');
  assert.equal(out.bytes.toString(), 'track,tick,note,velocity,duration\n1,0,60,100,96\n');
});
