/* global MessageEvent, getSelection */
// Underline and strikethrough in the real webview (Chrome): select text, mark it, see it at once, save, and read the
// saved file back with pdf.js (annotation type, position, and the pixels its appearance draws). The original bytes
// must stay as they were, undo must take a markup back, and a read-only PDF has no such buttons.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from './helpers.mjs';
import { formPdf } from '../../scripts/pdf-samples.mjs';

let env;
let dir;
const original = formPdf();

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'uv-pdf-markup-'));
  process.env.UV_SAMPLES = dir;
  await writeFile(join(dir, 'form.pdf'), original);
  env = await start();
});
after(async () => { await env?.stop(); });

const open = async (file, query = '') => {
  const { page, errors } = await env.open(`file=${encodeURIComponent(file)}${query}`);
  await page.waitForSelector('#pdf-pages .textLayer', { timeout: 20000 });
  await page.waitForSelector('.annotationLayer', { timeout: 10000 });
  await page.waitForTimeout(300);
  return { page, errors };
};

const requestSave = async (page) => {
  await page.evaluate(() => { window.__lastSave = null; window.dispatchEvent(new MessageEvent('message', { data: { type: 'requestSave' } })); });
  await page.waitForFunction(() => window.__lastSave, null, { timeout: 15000 });
  return Buffer.from(await page.evaluate(() => window.__lastSave));
};

/** Opens saved bytes in pdf.js, lists page 1's annotations and counts the coloured pixels the page draws. */
const inspect = (page, bytes) => page.evaluate(async (list) => {
  const pdfjs = await window.__pdfjsReady;
  const pdf = await pdfjs.getDocument({
    data: new Uint8Array(list), isEvalSupported: false, enableXfa: false,
    wasmUrl: '/libs/pdfjs/wasm/', cMapUrl: '/libs/pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: '/libs/pdfjs/standard_fonts/',
  }).promise;
  const first = await pdf.getPage(1);
  const annotations = (await first.getAnnotations()).map((a) => ({ subtype: a.subtype, quads: a.quadPoints ? a.quadPoints.length : 0, field: a.fieldName || null }));
  const viewport = first.getViewport({ scale: 1 });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  await first.render({ canvasContext: canvas.getContext('2d'), canvas, viewport }).promise;
  const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
  let blue = 0; let red = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 2] > 150 && data[i + 2] - data[i] > 50) blue++;
    if (data[i] > 150 && data[i] - data[i + 2] > 50 && data[i] - data[i + 1] > 50) red++;
  }
  return { pages: pdf.numPages, annotations, blue, red };
}, Array.from(bytes));

const select = (page, text) => page.evaluate((needle) => {
  const span = [...document.querySelectorAll('.textLayer span')].find((s) => s.textContent.includes(needle));
  getSelection().setBaseAndExtent(span.firstChild, 0, span.firstChild, span.firstChild.length);
}, text);

const baseline = async (page) => requestSave(page);

test('underlining selected text shows at once and is saved as an Underline annotation that draws a line', async () => {
  const { page, errors } = await open('form.pdf');
  const plain = await inspect(page, await baseline(page));
  await select(page, 'Agree');
  await page.click('#pdf-annotate-underline');
  assert.equal(await page.locator('.pdf-page .uv-markup-underline').count(), 1);
  assert.match(await page.textContent('#pdf-annotate-status'), /Underline added/);
  const saved = await requestSave(page);
  assert.equal(Buffer.compare(saved.subarray(0, original.length), Buffer.from(original)), 0, 'the original bytes stay at the start of the file');
  const info = await inspect(page, saved);
  assert.equal(info.pages, plain.pages);
  assert.equal(info.annotations.filter((a) => a.subtype === 'Underline').length, 1);
  assert.ok(info.annotations.find((a) => a.subtype === 'Underline').quads >= 1);
  assert.equal(info.annotations.length, plain.annotations.length + 1, 'every other annotation and field is still there');
  assert.ok(info.blue > plain.blue + 20, 'the appearance draws a blue line');
  assert.deepEqual(errors, []);
  await page.close();
});

test('strikethrough is saved with its own type and colour, beside an underline and the other edits', async () => {
  const { page } = await open('form.pdf');
  const plain = await inspect(page, await baseline(page));
  await page.fill('.textWidgetAnnotation input', 'Kept');
  await select(page, 'Agree');
  await page.click('#pdf-annotate-strikeout');
  await select(page, 'Agree');
  await page.click('#pdf-annotate-underline');
  const info = await inspect(page, await requestSave(page));
  assert.deepEqual(info.annotations.filter((a) => a.subtype === 'StrikeOut' || a.subtype === 'Underline').map((a) => a.subtype).sort(), ['StrikeOut', 'Underline']);
  assert.ok(info.red > plain.red + 20, 'the strikethrough draws a red line');
  assert.ok(info.annotations.some((a) => a.field && a.field.length), 'the form fields are kept');
  await page.close();
});

test('without a selection nothing is added and the person is told what to do', async () => {
  const { page } = await open('form.pdf');
  await page.evaluate(() => getSelection().removeAllRanges());
  await page.click('#pdf-annotate-underline');
  assert.equal(await page.locator('.uv-markup').count(), 0);
  assert.match(await page.textContent('#pdf-annotate-status'), /Select some text first/);
  await page.close();
});

test('undo from the toolbar and from the host takes the newest markup back, redo puts it back', async () => {
  const { page } = await open('form.pdf');
  const plain = await baseline(page);
  await select(page, 'Agree');
  await page.click('#pdf-annotate-underline');
  assert.equal(await page.isDisabled('#pdf-annotate-undo'), false);
  await page.click('#pdf-annotate-undo');
  assert.equal(await page.locator('.uv-markup').count(), 0);
  assert.equal(await page.isDisabled('#pdf-annotate-redo'), false);
  await page.click('#pdf-annotate-redo');
  assert.equal(await page.locator('.uv-markup').count(), 1);
  await page.evaluate(() => window.dispatchEvent(new MessageEvent('message', { data: { type: 'undo' } })));
  await page.waitForFunction(() => document.querySelectorAll('.uv-markup').length === 0);
  const saved = await requestSave(page);
  assert.equal((await inspect(page, saved)).annotations.filter((a) => a.subtype === 'Underline').length, 0);
  assert.ok(saved.length <= plain.length + 64, 'with the markup undone the file is the plain save');
  await page.close();
});

test('markups follow the page when it is zoomed and rotated, and the buttons are named', async () => {
  const { page } = await open('form.pdf');
  await select(page, 'Agree');
  await page.click('#pdf-annotate-underline');
  const fraction = () => page.evaluate(() => {
    const box = document.querySelector('.uv-markup').getBoundingClientRect();
    const wrap = document.querySelector('.pdf-page').getBoundingClientRect();
    return [(box.left - wrap.left) / wrap.width, (box.top - wrap.top) / wrap.height];
  });
  const before = await fraction();
  await page.click('#pdf-zoom-in');
  await page.waitForFunction(() => document.querySelector('.uv-markup') && document.querySelector('.pdf-page .textLayer'));
  const zoomed = await fraction();
  assert.ok(Math.abs(zoomed[0] - before[0]) < 0.01 && Math.abs(zoomed[1] - before[1]) < 0.01, 'same place on the page after zooming');
  await page.click('#pdf-rotate');
  await page.waitForFunction(() => document.querySelector('.uv-markup') && document.querySelector('.pdf-page .textLayer'));
  const turned = await page.evaluate(() => { const b = document.querySelector('.uv-markup').getBoundingClientRect(); return [b.width, b.height]; });
  assert.ok(turned[1] > turned[0], 'the box turned with the page');
  for (const id of ['underline', 'strikeout']) assert.ok((await page.getAttribute(`#pdf-annotate-${id}`, 'aria-label')).length > 3);
  await page.close();
});

test('a read-only PDF has no underline or strikethrough buttons', async () => {
  const { page } = await open('form.pdf', '&readonly=1');
  assert.equal(await page.locator('#pdf-annotate-underline').count(), 0);
  assert.equal(await page.locator('#pdf-annotate-strikeout').count(), 0);
  await page.close();
});
