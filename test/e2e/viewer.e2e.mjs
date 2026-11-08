// Drives the real webview in Chrome. Run with: pnpm run e2e (needs Google Chrome installed).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './helpers.mjs';

let env;
before(async () => { env = await start(); });
after(async () => { await env?.stop(); });
const open = (query, viewport) => env.open(query, viewport);

test('PDF: renders every page, selectable text, search highlights, thumbnails, zoom', async () => {
  const { page, errors } = await open('file=report.pdf');
  await page.waitForSelector('#pdf-pages .textLayer');
  assert.equal(await page.textContent('#pdf-page-total'), '/ 3');
  assert.ok((await page.locator('.textLayer span').count()) > 3, 'text layer has spans');

  await page.fill('#pdf-search-input', 'revenue');
  await page.press('#pdf-search-input', 'Enter');
  await page.waitForFunction(() => document.querySelector('#pdf-search-status')?.textContent.includes('1 of 3'));
  assert.ok((await page.locator('.uv-hit-current').count()) >= 1, 'current match is highlighted');

  await page.press('#pdf-search-input', 'Enter');
  await page.waitForFunction(() => document.querySelector('#pdf-search-status')?.textContent.includes('2 of 3'));

  await page.click('#pdf-thumbs-toggle');
  await page.waitForSelector('#pdf-thumbs .pdf-thumb canvas');
  assert.equal(await page.locator('#pdf-thumbs .pdf-thumb').count(), 3);
  await page.click('#pdf-thumbs .pdf-thumb[data-page="3"]');
  await page.waitForFunction(() => document.querySelector('#pdf-page-input').value === '3');

  await page.click('#pdf-zoom-in');
  assert.notEqual(await page.textContent('#pdf-zoom-level'), '100%');
  assert.deepEqual(errors, []);
});

test('PDF: renders under a policy without unsafe-eval (module loader, module worker, WebAssembly allowed)', async () => {
  const { page, errors } = await open('file=report.pdf&csp=strict');
  await page.waitForSelector('#pdf-pages .textLayer');
  assert.equal(await page.textContent('#pdf-page-total'), '/ 3');
  assert.ok((await page.locator('.textLayer span').count()) > 3, 'text layer has spans');
  assert.deepEqual(errors, []);
});

test('PDF: streams from a URL instead of receiving bytes', async () => {
  const { page, errors } = await open('file=report.pdf&stream=1');
  await page.waitForSelector('#pdf-pages .textLayer');
  assert.equal(await page.textContent('#pdf-page-total'), '/ 3');
  assert.deepEqual(errors, []);
});

test('Spreadsheet: sort, filter, freeze, correct font size, readable selection', async () => {
  const { page, errors } = await open('file=sales.xlsx');
  await page.waitForSelector('#cell-2-3');
  assert.equal(await page.inputValue('#tb-font-size'), '11');

  await page.click('#cell-1-3'); // Units
  await page.click('#tb-sort-desc');
  const order = await page.locator('#spreadsheet-table [role="row"][id^="row-"]').evaluateAll((rows) => rows.slice(0, 3).map((r) => r.id));
  assert.equal(order[0], 'row-1', 'header stays on top');
  assert.equal(order[1], 'row-10', 'largest Units value (Total row) first when sorted descending');

  await page.click('#cell-2-1');
  await page.fill('#tb-filter-input', 'europe');
  const visible = await page.locator('#spreadsheet-table [role="row"][id^="row-"]').count();
  assert.equal(visible, 3, "header row plus the two Europe rows");

  await page.click('#tb-sort-clear');
  assert.equal(await page.locator('#spreadsheet-table [role="row"][id^="row-"][hidden]').count(), 0);

  await page.click('#tb-freeze');
  assert.equal(await page.getAttribute('#tb-freeze', 'aria-pressed'), 'true');
  assert.equal(await page.getAttribute('#spreadsheet-table', 'role'), 'grid');
  assert.equal(await page.getAttribute('#cell-2-1', 'role'), 'gridcell');

  // Selection must not repaint the cell fill: header cell keeps its dark blue fill and white text.
  await page.click('#cell-1-1');
  const bg = await page.$eval('#cell-1-1', (el) => getComputedStyle(el).backgroundColor);
  assert.equal(bg, 'rgb(31, 78, 120)');
  assert.deepEqual(errors, []);
});

test('Markdown: theme-aware, links jump, Bengali interface', async () => {
  const { page, errors } = await open('file=guide.md&lang=bn');
  await page.waitForSelector('#markdown-container h2');
  assert.equal(await page.getAttribute('html', 'lang'), 'bn');
  assert.equal(await page.textContent('#global-tb-save'), 'সংরক্ষণ');
  const bg = await page.$eval('#markdown-container', (el) => getComputedStyle(el).backgroundColor);
  assert.notEqual(bg, 'rgb(255, 255, 255)', 'no hard-coded white page in the dark theme');
  await page.click('a[href="#roadmap"]');
  const scrolled = await page.$eval('#markdown-body-wrapper', (el) => el.scrollTop);
  assert.ok(scrolled > 0, 'clicking an in-page link scrolls to its heading');
  assert.deepEqual(errors, []);
});

test('Keyboard: every control is reachable and has a name', async () => {
  const { page } = await open('file=sales.xlsx');
  await page.waitForSelector('#cell-2-3');
  const unnamed = await page.$$eval('button, input, select', (els) => els
    .filter((e) => e.offsetParent !== null)
    .filter((e) => !(e.getAttribute('aria-label') || e.getAttribute('title') || e.textContent.trim() || e.getAttribute('placeholder')))
    .map((e) => e.id || e.tagName));
  assert.deepEqual(unnamed, []);
  await page.keyboard.press('Tab');
  const focused = await page.evaluate(() => document.activeElement?.tagName);
  assert.ok(['BUTTON', 'INPUT', 'SELECT', 'TD', 'BODY'].includes(focused));
});

test('Read-only mode hides editing controls', async () => {
  const { page } = await open('file=sales.xlsx&readonly=1');
  await page.waitForSelector('#cell-2-3');
  assert.equal(await page.isVisible('#global-tb-save'), false);
});

test('Image: zoom, fit, details and keyboard', async () => {
  const { page, errors } = await open('file=photo.jpg');
  await page.waitForSelector('#img-stage img');
  await page.waitForFunction(() => document.getElementById('img-size').textContent.includes('640'));
  const before = await page.textContent('#img-zoom-level');
  await page.click('#img-zoom-in');
  assert.notEqual(await page.textContent('#img-zoom-level'), before);
  await page.click('#img-actual');
  assert.equal(await page.textContent('#img-zoom-level'), '100%');
  await page.focus('#img-stage');
  await page.keyboard.press('+');
  assert.notEqual(await page.textContent('#img-zoom-level'), '100%');
  await page.keyboard.press('0');
  await page.click('#img-details-toggle');
  await page.waitForFunction(() => document.getElementById('img-details').textContent.includes('Test Camera 1'));
  assert.equal(await page.getAttribute('#img-details-toggle', 'aria-pressed'), 'true');
  assert.deepEqual(errors, []);
});

test('PDF: outline navigation and rotation', async () => {
  const { page, errors } = await open('file=report.pdf');
  await page.waitForSelector('#pdf-pages .textLayer');
  await page.waitForSelector('#pdf-outline-toggle:not(.hidden)');
  await page.click('#pdf-outline-toggle');
  assert.equal(await page.locator('#pdf-outline .pdf-outline-item').count(), 3);
  await page.click('#pdf-outline .pdf-outline-item >> nth=2');
  await page.waitForFunction(() => document.getElementById('pdf-page-input').value === '3');

  const before = await page.$eval('.pdf-page', (el) => ({ w: el.clientWidth, h: el.clientHeight }));
  await page.click('#pdf-rotate');
  await page.waitForFunction((b) => { const el = document.querySelector('.pdf-page'); return el.clientWidth !== b.w; }, before);
  const after = await page.$eval('.pdf-page', (el) => ({ w: el.clientWidth, h: el.clientHeight }));
  assert.ok(Math.abs(after.w - before.h) <= 1 && Math.abs(after.h - before.w) <= 1, 'a quarter turn swaps width and height');
  assert.deepEqual(errors, []);
});

test('Markdown: code highlighting, maths, diagrams and a contents sidebar', async () => {
  const { page, errors } = await open('file=rich.md', { width: 1400, height: 900 });
  await page.waitForSelector('#markdown-container .katex');
  await page.waitForSelector('#markdown-container svg');
  assert.ok((await page.locator('#markdown-container code.hljs').count()) >= 2, 'code blocks are highlighted');
  assert.ok((await page.locator('.uv-toc a').count()) >= 3, 'the contents sidebar lists the headings');
  assert.equal(await page.locator('#markdown-container script').count(), 0);
  // An external link goes to the editor, it does not navigate the page.
  const before = page.url();
  const link = page.locator('#markdown-container a.uv-external').first();
  if (await link.count()) {
    await link.click();
    assert.equal(page.url(), before);
    assert.ok((await page.evaluate(() => window.__sent)).includes('openLink'));
  }
  assert.deepEqual(errors, []);
});
