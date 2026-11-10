/* global MessageEvent */
// Metadata editors in a real browser: audio tags (wav, fetched from the streamed address), JPEG EXIF, the subtitle timing
// editor and the SVG editor, with the page policy that has no unsafe-eval. Each saves through the same path the editor uses.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Exif = require('../../src/webview/engines/editmedia/exifCore.js');
const Audio = require('../../src/webview/engines/editmedia/audioTagCore.js');

const dir = mkdtempSync(join(tmpdir(), 'uv-editmedia-'));
const u32 = (n) => Buffer.from([n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >> 24) & 255]);
const chunk = (id, data) => Buffer.concat([Buffer.from(id), u32(data.length), data, data.length & 1 ? Buffer.from([0]) : Buffer.alloc(0)]);
const pcm = Buffer.alloc(800, 128);
const fmt = Buffer.concat([Buffer.from([1, 0, 1, 0]), u32(8000), u32(8000), Buffer.from([1, 0, 8, 0])]);
const info = chunk('LIST', Buffer.concat([Buffer.from('INFO'), chunk('INAM', Buffer.from('Old title\0'))]));
const wavBody = Buffer.concat([Buffer.from('WAVE'), chunk('fmt ', fmt), chunk('data', pcm), info]);
writeFileSync(join(dir, 'tune.wav'), Buffer.concat([Buffer.from('RIFF'), u32(wavBody.length), wavBody]));
const samples = join(import.meta.dirname, 'samples');
writeFileSync(join(dir, 'photo.jpg'), readFileSync(join(samples, 'photo.jpg')));
writeFileSync(join(dir, 'movie.srt'), '1\n00:00:01,000 --> 00:00:02,500\nHello\n\n2\n00:00:04,000 --> 00:00:06,000\nWorld\n');
writeFileSync(join(dir, 'logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><script>window.__pwned = 1</script><circle cx="20" cy="20" r="10" fill="red"/></svg>\n');
process.env.UV_SAMPLES = dir;

const { start } = await import('./helpers.mjs');
let env;
before(async () => { env = await start(); });
after(async () => { await env?.stop(); });

async function open(query, viewport, strict = true) {
  const { page, errors } = await env.open(query + (strict ? '&csp=strict' : ''), viewport);
  await page.waitForFunction(() => window.__sent && (window.__sent.includes('rendered') || window.__sent.includes('renderFailed')), null, { timeout: 30000 });
  await page.waitForTimeout(200);
  return { page, errors };
}
const hostSays = (page, data) => page.evaluate((message) => window.dispatchEvent(new MessageEvent('message', { data: message })), data);
const exported = (page) => page.waitForFunction(() => window.__lastExport, null, { timeout: 15000 }).then(() => page.evaluate(() => window.__lastExport));
const saved = (page) => page.waitForFunction(() => window.__lastSave, null, { timeout: 15000 }).then(() => page.evaluate(() => window.__lastSave)).then((bytes) => Buffer.from(bytes).toString('utf8'));

test('audio tags: only offered when editing is allowed; edits a streamed wav and saves a tagged copy', async () => {
  let { page } = await open('file=tune.wav&stream=1', undefined, false);
  assert.equal(await page.isVisible('#meta-edit-toggle'), false);
  await page.close();
  const opened = await open('file=tune.wav&stream=1&copyEditing=1', undefined, false);
  page = opened.page;
  await page.click('#meta-edit-toggle');
  await page.waitForSelector('#meta-title');
  assert.equal(await page.inputValue('#meta-title'), 'Old title');
  assert.equal(await page.isVisible('#meta-cover-replace'), false);
  await page.fill('#meta-title', 'New title');
  await page.fill('#meta-artist', 'Some Band');
  await page.click('#meta-edit-save');
  await page.waitForSelector('#meta-confirm-ok');
  const listed = await page.textContent('.meta-changes');
  assert.match(listed, /Title: Old title > New title/);
  assert.match(listed, /Artist:  ?\(empty\) > Some Band/);
  await page.click('#meta-confirm-ok');
  const out = await exported(page);
  assert.equal(out.name, 'tune-tagged.wav');
  assert.equal(out.format, 'wav');
  const result = Audio.read('wav', Uint8Array.from(out.bytes));
  assert.equal(result.tags.title, 'New title');
  assert.equal(result.tags.artist, 'Some Band');
  assert.ok(Buffer.from(out.bytes).includes(readFileSync(join(dir, 'tune.wav')).subarray(44, 844)), 'audio data is unchanged');
  assert.deepEqual(opened.errors, []);
  await page.close();
});

test('JPEG metadata: edits the artist, keeps the picture bytes, and fits 320 px', async () => {
  const original = readFileSync(join(dir, 'photo.jpg'));
  const { page, errors } = await open('file=photo.jpg&copyEditing=1', { width: 320, height: 640 });
  await page.click('#meta-edit-toggle');
  await page.waitForSelector('#meta-Artist');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 321), 'no horizontal scroll at 320 px');
  await page.fill('#meta-Artist', 'Test Artist');
  await page.click('#meta-edit-save');
  await page.waitForSelector('#meta-confirm-ok');
  await page.click('#meta-confirm-ok');
  const out = await exported(page);
  assert.equal(out.name, 'photo-clean.jpg');
  const bytes = Uint8Array.from(out.bytes);
  assert.equal(Exif.read(bytes).rows.find((r) => r.name === 'Artist').value, 'Test Artist');
  const scan = (b) => Buffer.from(b.subarray(Exif.segments(b).scanStart));
  assert.ok(scan(bytes).equals(scan(original)), 'pixel data is byte identical');
  assert.deepEqual(errors, []);
  await page.close();
});

test('subtitle timing editor: shifts every cue, edits a text, and saves the file in place', async () => {
  const { page, errors } = await open('file=movie.srt');
  await page.click('#subedit-toggle');
  await page.waitForSelector('#subedit-offset');
  await page.fill('#subedit-offset', '+2');
  await page.click('#subedit-shift');
  assert.match(await page.textContent('#subedit-status'), /Moved 2 cues/);
  const text = page.locator('tr[data-index="1"] input[data-field="text"]');
  await text.fill('Everyone');
  await text.dispatchEvent('change');
  await page.click('#subedit-save');
  const body = await saved(page);
  assert.equal(body, '1\n00:00:03,000 --> 00:00:04,500\nHello\n\n2\n00:00:06,000 --> 00:00:08,000\nEveryone\n');
  assert.deepEqual(errors, []);
  await page.close();
});

test('SVG editor: live preview through an image, scripts never run, save writes the source; read-only keeps the image viewer', async () => {
  const { page, errors } = await open('file=logo.svg');
  assert.equal(await page.evaluate(() => [...document.querySelectorAll('.viewer-pane')].filter((p) => !p.classList.contains('hidden')).map((p) => p.id).join('+')), 'svgedit-viewer');
  assert.match(await page.textContent('#svgedit-status'), /script element/);
  await page.fill('#svgedit-source', '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="blue"/></svg>\n');
  await page.waitForFunction(() => document.getElementById('svgedit-dirty').textContent === 'Unsaved changes');
  assert.match(await page.getAttribute('#svgedit-image', 'src'), /^blob:/);
  assert.equal(await page.evaluate(() => window.__pwned), undefined);
  await hostSays(page, { type: 'requestSave' });
  assert.match(await saved(page), /<rect width="40"/);
  assert.deepEqual(errors, []);
  await page.close();
  const readOnly = await open('file=logo.svg&readonly=1');
  assert.equal(await readOnly.page.isVisible('#image-viewer'), true);
  await readOnly.page.close();
});
