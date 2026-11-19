/* global MessageEvent */
// PDF view modes, hand tool, presentation mode, document properties and page tools in the real webview (Chrome).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from './helpers.mjs';
import { annotatedPdf } from '../../scripts/pdf-samples.mjs';

let env;
let dir;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'uv-pdf-view-'));
  process.env.UV_SAMPLES = dir;
  await writeFile(join(dir, 'two.pdf'), annotatedPdf());
  env = await start();
});
after(async () => { await env?.stop(); });

const open = async (query = '') => {
  const { page, errors } = await env.open(`file=two.pdf${query}`);
  await page.waitForSelector('#pdf-pages .textLayer', { timeout: 20000 });
  await page.waitForSelector('#pdf-view-bar', { timeout: 10000 });
  await page.waitForTimeout(300);
  return { page, errors };
};
const exported = async (page) => {
  await page.waitForFunction(() => window.__lastExport, null, { timeout: 15000 });
  return page.evaluate(() => ({ ...window.__lastExport }));
};
const pageCountOf = (page, bytes) => page.evaluate(async (list) => {
  const pdfjs = await window.__pdfjsReady;
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(list), isEvalSupported: false, enableXfa: false, wasmUrl: '/libs/pdfjs/wasm/', cMapUrl: '/libs/pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: '/libs/pdfjs/standard_fonts/' }).promise;
  const first = await pdf.getPage(pdf.numPages);
  const text = (await first.getTextContent()).items.map((i) => i.str).join(' ');
  return { pages: pdf.numPages, lastText: text, rotate: first.rotate };
}, bytes);

test('scroll modes and spread modes lay the pages out as asked', async () => {
  const { page, errors } = await open();
  await page.selectOption('#pdf-spread-mode', 'odd');
  await page.waitForSelector('.pdf-spread');
  const sameRow = await page.evaluate(() => { const [a, b] = [...document.querySelectorAll('.pdf-page')].map((p) => p.getBoundingClientRect()); return Math.abs(a.top - b.top) < 2 && b.left > a.right - 1; });
  assert.equal(sameRow, true);
  await page.selectOption('#pdf-spread-mode', 'none');
  await page.selectOption('#pdf-scroll-mode', 'horizontal');
  const side = await page.evaluate(() => { const [a, b] = [...document.querySelectorAll('.pdf-page')].map((p) => p.getBoundingClientRect()); return Math.abs(a.top - b.top) < 2 && b.left >= a.right; });
  assert.equal(side, true);
  await page.selectOption('#pdf-scroll-mode', 'page');
  await page.waitForFunction(() => document.querySelectorAll('.pdf-page:not(.uv-off)').length === 1);
  await page.click('#pdf-next');
  await page.waitForFunction(() => document.querySelector('.pdf-page[data-page="2"]:not(.uv-off)') && document.querySelector('.pdf-page[data-page="1"].uv-off'));
  await page.waitForSelector('.pdf-page[data-page="2"] .textLayer');
  assert.deepEqual(errors, []);
  await page.close();
});

test('the default view settings from the host are applied when the file opens', async () => {
  const { page } = await env.open('file=two.pdf');
  await page.waitForSelector('#pdf-pages .textLayer');
  await page.evaluate(() => window.dispatchEvent(new MessageEvent('message', { data: { type: 'noop' } })));
  await page.close();
  const { page: p2 } = await env.open('file=two.pdf&pdfView=' + encodeURIComponent(JSON.stringify({ scroll: 'page', spread: 'even', zoom: 'fitPage', sidebar: 'thumbnails' })));
  await p2.waitForSelector('#pdf-view-bar');
  assert.equal(await p2.inputValue('#pdf-scroll-mode'), 'page');
  assert.equal(await p2.inputValue('#pdf-spread-mode'), 'even');
  assert.equal(await p2.getAttribute('#pdf-thumbs-toggle', 'aria-pressed'), 'true');
  await p2.close();
});

test('the hand tool scrolls by dragging and the text tool is the default', async () => {
  const { page } = await open();
  assert.equal(await page.getAttribute('#pdf-tool-select', 'aria-pressed'), 'true');
  await page.click('#pdf-tool-hand');
  assert.equal(await page.getAttribute('#pdf-tool-hand', 'aria-pressed'), 'true');
  const before = await page.evaluate(() => document.getElementById('pdf-pages').scrollTop);
  const box = await page.locator('#pdf-pages').boundingBox();
  await page.mouse.move(box.x + 300, box.y + 400);
  await page.mouse.down();
  await page.mouse.move(box.x + 300, box.y + 150, { steps: 6 });
  await page.mouse.up();
  assert.ok(await page.evaluate(() => document.getElementById('pdf-pages').scrollTop) > before);
  await page.click('#pdf-tool-select');
  assert.equal(await page.getAttribute('#pdf-tool-hand', 'aria-pressed'), 'false');
  await page.close();
});

test('presentation mode shows one page, moves with keys and leaves with Escape', async () => {
  const { page } = await open();
  await page.click('#pdf-present');
  await page.waitForSelector('#pdf-viewer.uv-presenting');
  assert.equal(await page.locator('.pdf-page:not(.uv-off)').count(), 1);
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(() => document.querySelector('.uv-present-position').textContent.includes('2'));
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('#pdf-viewer.uv-presenting'));
  assert.equal(await page.locator('.pdf-page.uv-off').count(), 0);
  await page.close();
});

test('document properties lists the file facts as plain text', async () => {
  const { page } = await open();
  await page.click('#pdf-properties');
  await page.waitForSelector('.uv-pdf-info');
  const text = await page.textContent('.uv-pdf-info');
  assert.match(text, /Pages/);
  assert.match(text, /Letter/);
  assert.equal(await page.getAttribute('.uv-pdf-dialog-card', 'role'), 'dialog');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.uv-pdf-dialog'));
  await page.close();
});

test('page tools: extract, delete and rotate produce a new PDF through the export path', async () => {
  const { page } = await open();
  const run = async (action, pages) => {
    await page.evaluate(() => { window.__lastExport = null; });
    await page.click('#pdf-page-tools');
    await page.check(`input[name="uv-pt-action"][value="${action}"]`);
    if (pages) await page.fill('#uv-pt-pages', pages);
    await page.click('text=Save as new PDF...');
    const out = await exported(page);
    await page.keyboard.press('Escape');
    return out;
  };
  const extract = await run('extract', '2');
  assert.equal(extract.format, 'pdf');
  assert.match(extract.name, /two-pages-2\.pdf/);
  const e = await pageCountOf(page, extract.bytes);
  assert.equal(e.pages, 1);
  assert.match(e.lastText, /Second page/);
  const del = await run('delete', '1');
  assert.equal((await pageCountOf(page, del.bytes)).pages, 1);
  const rot = await run('rotate', '1-2');
  assert.equal((await pageCountOf(page, rot.bytes)).rotate, 90);
  await page.close();
});

test('page tools: a wrong page list is reported and nothing is exported', async () => {
  const { page } = await open();
  await page.evaluate(() => { window.__lastExport = null; });
  await page.click('#pdf-page-tools');
  await page.fill('#uv-pt-pages', '9');
  await page.click('text=Save as new PDF...');
  await page.waitForFunction(() => document.querySelector('.uv-pt-status').textContent.includes('outside'));
  assert.equal(await page.evaluate(() => window.__lastExport), null);
  await page.close();
});

test('page tools: merge joins another PDF after this one, and reorder follows the keyboard', async () => {
  const { page } = await open();
  await page.click('#pdf-page-tools');
  await page.check('input[name="uv-pt-action"][value="merge"]');
  await page.setInputFiles('#uv-pt-files', join(dir, 'two.pdf'));
  await page.waitForFunction(() => document.querySelectorAll('#uv-pt-merge li').length === 2);
  await page.evaluate(() => { window.__lastExport = null; });
  await page.click('text=Save as new PDF...');
  assert.equal((await pageCountOf(page, (await exported(page)).bytes)).pages, 4);
  await page.check('input[name="uv-pt-action"][value="reorder"]');
  await page.waitForSelector('.uv-pt-item');
  await page.focus('.uv-pt-cell:first-child .uv-pt-item');
  await page.keyboard.press('Alt+ArrowRight');
  assert.match(await page.getAttribute('.uv-pt-cell:nth-child(2) .uv-pt-item', 'aria-label'), /Page 1, position 2 of 2/);
  await page.evaluate(() => { window.__lastExport = null; });
  await page.click('text=Save as new PDF...');
  const re = await pageCountOf(page, (await exported(page)).bytes);
  assert.equal(re.pages, 2);
  assert.match(re.lastText, /Existing annotations/);
  await page.close();
});

test('refreshing several times in a row ends with one toolbar and the pages on screen', async () => {
  const { page, errors } = await open();
  const bytes = [...annotatedPdf()];
  await page.evaluate((list) => {
    for (let i = 0; i < 4; i += 1) {
      window.dispatchEvent(new MessageEvent('message', { data: { type: 'init', fileName: 'two.pdf', fileExtension: 'pdf', fileBytes: new Uint8Array(list) } }));
    }
  }, bytes);
  await page.waitForFunction(() => document.querySelectorAll('#pdf-pages .textLayer').length > 0, null, { timeout: 20000 });
  await page.waitForTimeout(1500);
  const state = await page.evaluate(() => ({
    bars: document.querySelectorAll('#pdf-view-bar').length,
    scrollModes: document.querySelectorAll('#pdf-scroll-mode').length,
    pages: document.querySelectorAll('.pdf-page').length,
    drawn: document.querySelectorAll('#pdf-pages canvas').length,
  }));
  assert.equal(state.bars, 1);
  assert.equal(state.scrollModes, 1);
  assert.ok(state.pages >= 2);
  assert.ok(state.drawn >= 1);
  assert.deepEqual(errors, []);
  await page.close();
});

test('reloads that arrive while the page is still being built, as when a file is rewritten by a tool, end on the pages', async () => {
  const { page, errors } = await open();
  const bytes = [...annotatedPdf()];
  for (const wait of [0, 40, 120, 300, 700]) {
    await page.waitForTimeout(wait);
    await page.evaluate((list) => window.dispatchEvent(new MessageEvent('message', { data: { type: 'init', fileName: 'two.pdf', fileExtension: 'pdf', fileBytes: new Uint8Array(list) } })), bytes);
  }
  await page.waitForFunction(() => document.querySelectorAll('#pdf-pages canvas').length > 0, null, { timeout: 20000 });
  await page.waitForTimeout(1500);
  const state = await page.evaluate(() => ({ bars: document.querySelectorAll('#pdf-view-bar').length, pages: document.querySelectorAll('.pdf-page').length, drawn: document.querySelectorAll('#pdf-pages canvas').length }));
  assert.equal(state.bars, 1);
  assert.ok(state.pages >= 2);
  assert.ok(state.drawn >= 1);
  assert.deepEqual(errors, []);
  await page.close();
});

test('the text layer carries the scale, has an end-of-content guard, and a drag across lines selects whole text', async () => {
  const { page } = await open();
  const info = await page.evaluate(() => {
    const layer = document.querySelector('#pdf-pages .textLayer');
    const span = layer.querySelector('span[role="presentation"], span:not(.markedContent)');
    return {
      total: layer.style.getPropertyValue('--total-scale-factor'),
      guard: Boolean(layer.querySelector('.endOfContent')),
      guardStyle: layer.querySelector('.endOfContent') ? getComputedStyle(layer.querySelector('.endOfContent')).userSelect : '',
      fontSize: span ? parseFloat(getComputedStyle(span).fontSize) : 0,
    };
  });
  assert.ok(Number(info.total) > 0, 'scale variable set');
  assert.ok(info.guard, 'end-of-content guard exists');
  assert.equal(info.guardStyle, 'none');
  assert.ok(info.fontSize > 1, 'text spans have a real font size');
  const copied = await page.evaluate(() => {
    const spans = [...document.querySelectorAll('#pdf-pages .textLayer span:not(.markedContent)')].filter((s) => s.textContent.trim());
    const range = document.createRange();
    range.setStart(spans[0].firstChild, 0);
    const last = spans[spans.length - 1];
    range.setEnd(last.firstChild, last.firstChild.length);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    return { got: sel.toString(), want: spans.map((s) => s.textContent).join('') };
  });
  assert.ok(copied.got.replace(/\s/g, '').includes(copied.want.replace(/\s/g, '')), 'selection returns all the text');
  await page.close();
});
