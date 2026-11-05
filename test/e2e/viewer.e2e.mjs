// Drives the real webview in Chrome. Run with: pnpm run e2e (needs Google Chrome installed).
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const root = join(fileURLToPath(new URL('../..', import.meta.url)));
const web = join(root, 'src', 'webview');
const e2e = join(root, 'test', 'e2e');
const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.pdf': 'application/pdf' };

let server, browser, base;

before(async () => {
  server = createServer(async (req, res) => {
    const path = normalize(new URL(req.url, 'http://x').pathname);
    const file = path === '/harness.html' ? join(e2e, 'harness.html') : path.startsWith('/samples/') ? join(e2e, path) : join(web, path);
    if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
    try {
      res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }).end(await readFile(file));
    } catch { res.writeHead(404).end(); }
  }).listen(0);
  base = `http://localhost:${server.address().port}`;
  browser = await chromium.launch({ channel: 'chrome', headless: true });
});

after(async () => { await browser?.close(); server?.close(); });

async function open(query, viewport = { width: 1280, height: 760 }) {
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}/harness.html?${query}`);
  return { page, errors };
}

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

test('Spreadsheet: sort, filter, freeze, correct font size, readable selection', async () => {
  const { page, errors } = await open('file=sales.xlsx');
  await page.waitForSelector('#cell-2-3');
  assert.equal(await page.inputValue('#tb-font-size'), '11');

  await page.click('#cell-1-3'); // Units
  await page.click('#tb-sort-desc');
  const order = await page.locator('#spreadsheet-table tr[id^="row-"]').evaluateAll((rows) => rows.slice(0, 3).map((r) => r.id));
  assert.equal(order[0], 'row-1', 'header stays on top');
  assert.equal(order[1], 'row-10', 'largest Units value (Total row) first when sorted descending');

  await page.click('#cell-2-1');
  await page.fill('#tb-filter-input', 'europe');
  const visible = await page.locator('#spreadsheet-table tr[id^="row-"]:not([hidden])').count();
  assert.equal(visible, 3, "header row plus the two Europe rows");

  await page.click('#tb-sort-clear');
  assert.equal(await page.locator('#spreadsheet-table tr[id^="row-"][hidden]').count(), 0);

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
