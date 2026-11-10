/* global MessageEvent */
// Archive editor (rename, delete, add, save as a new zip) and image editor (rotate, crop, resize, light, undo, save as)
// in a real browser, with the page policy that has no unsafe-eval. Both editors only appear when the host allows editing.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const JSZip = require(join(import.meta.dirname, '..', '..', 'src', 'webview', 'libs', 'jszip.min.js'));

const dir = mkdtempSync(join(tmpdir(), 'uv-editors2-'));
const zip = new JSZip();
zip.file('a.txt', 'alpha alpha alpha alpha', { compression: 'DEFLATE', date: new Date(2021, 0, 2, 3, 4, 6) });
zip.file('b.txt', 'bravo', { compression: 'STORE' });
zip.file('sub/c.txt', 'charlie');
writeFileSync(join(dir, 'proj.zip'), await zip.generateAsync({ type: 'uint8array' }));
const epub = new JSZip();
epub.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
writeFileSync(join(dir, 'book.epub'), await epub.generateAsync({ type: 'uint8array' }));
const samples = join(import.meta.dirname, 'samples');
writeFileSync(join(dir, 'picture.png'), readFileSync(join(samples, 'picture.png')));
writeFileSync(join(dir, 'photo.jpg'), readFileSync(join(samples, 'photo.jpg')));
writeFileSync(join(dir, 'tiny.gif'), Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64'));
process.env.UV_SAMPLES = dir;

const { start } = await import('./helpers.mjs');
let env;
before(async () => { env = await start(); });
after(async () => { await env?.stop(); });

async function open(query, viewport) {
  const { page, errors } = await env.open(query + '&csp=strict', viewport);
  await page.waitForFunction(() => window.__sent && (window.__sent.includes('rendered') || window.__sent.includes('renderFailed')), null, { timeout: 30000 });
  await page.waitForTimeout(200);
  return { page, errors };
}
const rows = (page) => page.$$eval('#zip-tree li', (items) => items.map((li) => li.textContent.replace(/\s+/g, ' ').trim()));
const row = (page, label) => page.locator('#zip-tree li button.tree-item', { hasText: label }).first();
const hostSays = (page, data) => page.evaluate((message) => window.dispatchEvent(new MessageEvent('message', { data: message })), data);
const exported = (page) => page.waitForFunction(() => window.__lastExport, null, { timeout: 15000 }).then(() => page.evaluate(() => window.__lastExport));

test('archive editor: not offered unless the host allows editing, and never for epub', async () => {
  let { page } = await open('file=proj.zip');
  assert.equal(await page.isVisible('#zip-edit'), false);
  await page.close();
  ({ page } = await open('file=book.epub&copyEditing=1'));
  assert.equal(await page.isVisible('#zip-edit'), false);
  await page.close();
});

test('archive editor: rename, delete, add and save as a new zip with a confirmation', async () => {
  const { page, errors } = await open('file=proj.zip&copyEditing=1&readonly=1');
  assert.equal(await page.isVisible('#zip-edit'), true);

  await row(page, 'a.txt').click();
  await page.click('#zip-edit-rename');
  await page.fill('#zip-edit-name', 'renamed/a.txt');
  await page.press('#zip-edit-name', 'Enter');
  await page.waitForFunction(() => document.querySelector('#zip-tree').textContent.includes('renamed'));

  await row(page, 'b.txt').click();
  await page.click('#zip-edit-delete');
  assert.ok(!(await rows(page)).some((text) => text.includes('b.txt')));

  await page.click('#zip-edit-add');
  assert.ok((await page.evaluate(() => window.__posted.map((m) => m.type))).includes('pickFileToAdd'));
  await hostSays(page, { type: 'fileToAdd', name: 'new.bin', data: new Uint8Array([1, 2, 3, 4]) });
  await page.waitForSelector('#zip-edit-form:not(.hidden)');
  await page.press('#zip-edit-name', 'Enter');
  await page.waitForFunction(() => document.querySelector('#zip-tree').textContent.includes('new.bin'));

  await page.click('#zip-edit-save');
  await page.waitForSelector('#zip-edit-confirm:not(.hidden)');
  const listed = await page.textContent('#zip-edit-confirm');
  assert.match(listed, /Rename a\.txt to renamed\/a\.txt/);
  assert.match(listed, /Delete b\.txt/);
  assert.match(listed, /Add new\.bin \(4 bytes\)/);
  assert.equal(await page.evaluate(() => window.__lastExport), undefined, 'nothing is sent before the confirmation');
  await page.click('#zip-edit-confirm button:has-text("Choose where to save")');

  const result = await exported(page);
  assert.equal(result.format, 'zip');
  assert.equal(result.name, 'proj-edited.zip');
  const saved = await JSZip.loadAsync(Buffer.from(result.bytes));
  assert.deepEqual(Object.keys(saved.files).sort(), ['renamed/', 'renamed/a.txt', 'new.bin', 'sub/', 'sub/c.txt'].sort());
  assert.equal(await saved.files['renamed/a.txt'].async('string'), 'alpha alpha alpha alpha');
  assert.equal(saved.files['renamed/a.txt'].date.getTime(), new Date(2021, 0, 2, 3, 4, 6).getTime());
  assert.deepEqual(errors, []);
  await page.close();
});

test('archive editor: malicious names are refused and Cancel and Reset keep the archive', async () => {
  const { page } = await open('file=proj.zip&copyEditing=1');
  for (const bad of ['../evil.txt', '/etc/passwd', 'C:\\x', 'a/../../b']) {
    await row(page, 'a.txt').click();
    await page.click('#zip-edit-rename');
    await page.fill('#zip-edit-name', bad);
    await page.press('#zip-edit-name', 'Enter');
    assert.match(await page.textContent('#zip-edit-status'), /name|\.\./i, bad);
    await page.press('#zip-edit-name', 'Escape');
  }
  assert.ok((await rows(page)).some((text) => text.includes('a.txt')));
  await hostSays(page, { type: 'fileToAdd', name: 'x', data: new Uint8Array(1) });
  await row(page, 'b.txt').click();
  await page.click('#zip-edit-delete');
  await page.click('#zip-edit-reset');
  await page.waitForFunction(() => document.querySelector('#zip-tree').textContent.includes('b.txt'));
  await page.click('#zip-edit-save');
  assert.match(await page.textContent('#zip-edit-status'), /no changes/i);
  assert.equal(await page.isVisible('#zip-edit-confirm'), false);
  await page.close();
});

test('archive editor: works at 320 px without sideways scrolling', async () => {
  const { page } = await open('file=proj.zip&copyEditing=1', { width: 320, height: 640 });
  assert.equal(await page.isVisible('#zip-edit-save'), true);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 321));
  await page.close();
});

const imageReady = (page) => page.waitForFunction(() => { const i = document.getElementById('image-preview'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 20000 });
const canvasSize = (page) => page.evaluate(() => ({ w: document.getElementById('img-edit-canvas').width, h: document.getElementById('img-edit-canvas').height }));

test('image editor: rotate, crop, resize, light, undo, reset and save as other formats', async () => {
  const { page, errors } = await open('file=picture.png&copyEditing=1');
  await imageReady(page);
  assert.equal(await page.isVisible('#img-edit-toggle'), true);
  await page.click('#img-edit-toggle');
  await page.waitForSelector('#img-edit-canvas', { state: 'visible' });
  const start = await canvasSize(page);
  assert.match(await page.textContent('#img-edit'), /EXIF/);

  await page.click('#img-edit-rotate-right');
  assert.deepEqual(await canvasSize(page), { w: start.h, h: start.w });
  await page.click('#img-edit-undo');
  assert.deepEqual(await canvasSize(page), start);
  await page.click('#img-edit-redo');
  await page.click('#img-edit-reset');
  assert.deepEqual(await canvasSize(page), start);

  await page.fill('#img-edit-crop-x', '2');
  await page.fill('#img-edit-crop-y', '3');
  await page.fill('#img-edit-crop-w', '10');
  await page.fill('#img-edit-crop-h', '6');
  await page.click('#img-edit-crop-apply');
  assert.deepEqual(await canvasSize(page), { w: 10, h: 6 });

  await page.fill('#img-edit-resize-w', '20');
  assert.equal(await page.inputValue('#img-edit-resize-h'), '12', 'proportions are kept');
  await page.click('#img-edit-resize-apply');
  assert.deepEqual(await canvasSize(page), { w: 20, h: 12 });

  const before = await page.evaluate(() => Array.from(document.getElementById('img-edit-canvas').getContext('2d').getImageData(0, 0, 1, 1).data));
  await page.locator('#img-edit-brightness').fill('60');
  const after = await page.evaluate(() => Array.from(document.getElementById('img-edit-canvas').getContext('2d').getImageData(0, 0, 1, 1).data));
  assert.notDeepEqual(after, before, 'brightness changes the pixels');

  await page.selectOption('#img-edit-format', 'webp');
  await page.click('#img-edit-save');
  let result = await exported(page);
  assert.equal(result.format, 'webp');
  assert.equal(result.name, 'picture-edited.webp');
  assert.equal(String.fromCharCode(...result.bytes.slice(0, 4)), 'RIFF');

  await page.evaluate(() => { window.__lastExport = undefined; window.dispatchEvent(new MessageEvent('message', { data: { type: 'exportSaved', name: 'x' } })); });
  await page.selectOption('#img-edit-format', 'bmp');
  await page.click('#img-edit-save');
  result = await exported(page);
  assert.equal(result.format, 'bmp');
  assert.equal(String.fromCharCode(...result.bytes.slice(0, 2)), 'BM');
  assert.deepEqual(errors, []);
  await page.close();
});

test('image editor: the crop area moves and resizes from the keyboard', async () => {
  const { page } = await open('file=picture.png&copyEditing=1');
  await imageReady(page);
  await page.click('#img-edit-toggle');
  await page.waitForSelector('#img-edit-canvas', { state: 'visible' });
  await page.click('#img-edit-crop-all');
  await page.fill('#img-edit-crop-w', '10');
  await page.fill('#img-edit-crop-h', '10');
  await page.focus('#img-edit-crop');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.inputValue('#img-edit-crop-x'), '1');
  await page.keyboard.press('Alt+ArrowDown');
  assert.equal(await page.inputValue('#img-edit-crop-h'), '11');
  await page.close();
});

test('image editor: GIF says first frame only and cannot be saved as GIF; hidden when editing is not allowed', async () => {
  let { page } = await open('file=tiny.gif&copyEditing=1');
  await imageReady(page);
  await page.click('#img-edit-toggle');
  await page.waitForSelector('#img-edit-canvas', { state: 'visible' });
  assert.match(await page.textContent('#img-edit'), /first frame of a GIF/);
  const options = await page.$$eval('#img-edit-format option', (list) => list.map((o) => o.value));
  assert.deepEqual(options, ['png', 'jpg', 'webp', 'bmp']);
  await page.close();
  ({ page } = await open('file=photo.jpg'));
  await imageReady(page);
  assert.equal(await page.isVisible('#img-edit-toggle'), false);
  await page.close();
});

test('image editor: 320 px layout has no sideways scrolling', async () => {
  const { page } = await open('file=picture.png&copyEditing=1', { width: 320, height: 640 });
  await imageReady(page);
  await page.click('#img-edit-toggle');
  await page.waitForSelector('#img-edit-canvas', { state: 'visible' });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 321));
  await page.close();
});
