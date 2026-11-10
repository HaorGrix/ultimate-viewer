// Batch 9 binary editors in a real browser with the strict page policy: MIDI note editor, a decoded raster type (PPM) in the
// image editor, and a zip-family type (IPA) in the archive editor, with the crx type left read-only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const JSZip = require('jszip');
const M = require(join(import.meta.dirname, '..', '..', 'src', 'webview', 'engines', 'editors2', 'midiEditCore.js'));

const dir = mkdtempSync(join(tmpdir(), 'uv-bin-edit-'));
const track = [0x00, 0x90, 60, 100, 0x60, 0x80, 60, 40, 0x00, 0x90, 64, 90, 0x60, 0x80, 64, 40, 0x00, 0xff, 0x2f, 0x00];
writeFileSync(join(dir, 'tune.mid'), Uint8Array.from([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96, 0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, track.length, ...track]));
writeFileSync(join(dir, 'tiny.ppm'), Buffer.concat([Buffer.from('P6\n4 3\n255\n'), Buffer.alloc(4 * 3 * 3, 200)]));
const ipa = new JSZip();
ipa.file('Payload/App.app/Info.plist', '<plist/>');
const ipaBytes = await ipa.generateAsync({ type: 'uint8array' });
writeFileSync(join(dir, 'app.ipa'), ipaBytes);
writeFileSync(join(dir, 'ext.crx'), Buffer.concat([Buffer.from('Cr24'), Buffer.from([2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), ipaBytes]));
process.env.UV_SAMPLES = dir;

const { start } = await import('./helpers.mjs');
let env;
before(async () => { env = await start(); });
after(async () => { await env?.stop(); });

async function open(query, viewport) {
  const { page, errors } = await env.open(query + '&csp=strict', viewport);
  await page.waitForFunction(() => window.__sent && (window.__sent.includes('rendered') || window.__sent.includes('renderFailed')), null, { timeout: 60000 });
  await page.waitForTimeout(200);
  return { page, errors };
}
const exported = (page) => page.waitForFunction(() => window.__lastExport, null, { timeout: 15000 }).then(() => page.evaluate(() => window.__lastExport));

test('midi editor: not offered without the host flag; transpose, tempo, delete and save a new .mid', async () => {
  let { page } = await open('file=tune.mid');
  assert.equal(await page.isVisible('#midi-edit'), false);
  await page.close();

  const { page: p, errors } = await open('file=tune.mid&copyEditing=1');
  assert.equal(await p.isVisible('#midi-edit'), true);
  assert.equal(await p.locator('#midi-edit-table tbody tr').count(), 2);
  await p.fill('#midi-edit-semis', '2');
  await p.click('#midi-edit-transpose');
  assert.equal(await p.inputValue('#midi-edit-table tbody tr:nth-child(1) input[aria-label^="Pitch"]'), '62');
  await p.fill('#midi-edit-tempo', '60');
  await p.click('#midi-edit-set-tempo');
  await p.fill('#midi-edit-table tbody tr:nth-child(1) input[aria-label^="Velocity"]', '200');
  await p.press('#midi-edit-table tbody tr:nth-child(1) input[aria-label^="Velocity"]', 'Tab');
  assert.match(await p.textContent('#midi-edit-status'), /must be from 1 to 127/);
  await p.check('#midi-edit-table tbody tr:nth-child(2) input[type="checkbox"]');
  await p.click('#midi-edit-delete');
  assert.equal(await p.locator('#midi-edit-table tbody tr').count(), 1);
  await p.click('#midi-edit-save');
  await p.waitForSelector('#midi-edit-confirm:not(.hidden)');
  assert.match(await p.textContent('#midi-edit-confirm'), /Delete 1 note/);
  assert.match(await p.textContent('#midi-edit-confirm'), /60 beats per minute/);
  await p.click('#midi-edit-confirm button:has-text("Choose where to save")');
  const out = await exported(p);
  assert.equal(out.name, 'tune-edited.mid');
  assert.equal(out.format, 'mid');
  const back = M.parse(Uint8Array.from(out.bytes));
  assert.deepEqual(back.notes.map((n) => n.key), [62]);
  assert.equal(back.tempoUs, 1000000);
  assert.deepEqual(errors, []);
  await p.close();
});

test('image editor: a PPM is edited from the decoded picture and saved as PNG, said plainly', async () => {
  const { page, errors } = await open('file=tiny.ppm&copyEditing=1');
  await page.waitForFunction(() => { const i = document.getElementById('image-preview'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 20000 });
  await page.waitForSelector('#img-edit-toggle', { state: 'visible' });
  await page.click('#img-edit-toggle');
  await page.waitForSelector('#img-edit-canvas', { state: 'visible' });
  assert.match(await page.textContent('#img-edit'), /PPM file is not rewritten/);
  await page.click('#img-edit-rotate-right');
  assert.equal(await page.evaluate(() => document.getElementById('img-edit-canvas').width), 3);
  assert.equal(await page.inputValue('#img-edit-format'), 'png');
  await page.click('#img-edit-save');
  const out = await exported(page);
  assert.equal(out.name, 'tiny-edited.png');
  assert.deepEqual(out.bytes.slice(0, 4), [0x89, 0x50, 0x4e, 0x47]);
  assert.deepEqual(errors, []);
  await page.close();
});

test('archive editor: an IPA warns that its signature is invalidated, a CRX stays read-only', async () => {
  let { page } = await open('file=app.ipa&copyEditing=1');
  assert.equal(await page.isVisible('#zip-edit'), true);
  await page.locator('#zip-tree li button.tree-item', { hasText: 'Info.plist' }).first().click();
  await page.click('#zip-edit-delete');
  await page.click('#zip-edit-save');
  await page.waitForSelector('#zip-edit-confirm:not(.hidden)');
  assert.match(await page.textContent('#zip-edit-confirm'), /signature of this ipa file is invalidated/);
  await page.close();
  ({ page } = await open('file=ext.crx&copyEditing=1'));
  assert.equal(await page.isVisible('#zip-edit'), false);
  await page.close();
});
