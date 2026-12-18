/* global MessageEvent, Event */
// The session protocol in a real browser: a file sent in chunks, a remembered reading position, and a spreadsheet
// that is really named .csv.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdtemp, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { start, root } from './helpers.mjs';

const require = createRequire(import.meta.url);
const ExcelJS = require(join(root, 'src', 'webview', 'libs', 'exceljs.min.js'));

let env;
let dir;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'uv-session-'));
  process.env.UV_SAMPLES = dir;
  for (const name of ['sales.xlsx', 'guide.md', 'report.pdf', 'picture.png', 'project.zip']) await copyFile(join(root, 'test', 'e2e', 'samples', name), join(dir, name));
  // Real spreadsheets that have been given a .csv name: one with a single sheet, one with several.
  const single = new ExcelJS.Workbook();
  single.addWorksheet('Only').addRows([['a', 'b'], [1, 2]]);
  await writeFile(join(dir, 'renamed.csv'), Buffer.from(await single.xlsx.writeBuffer()));
  await copyFile(join(root, 'test', 'e2e', 'samples', 'sales.xlsx'), join(dir, 'several.csv'));
  await writeFile(join(dir, 'long.md'), '# Top\n\n' + 'A line of text.\n\n'.repeat(400) + '# Bottom\n');
  env = await start();
});
after(async () => { await env?.stop(); });

const settle = (page) => page.waitForFunction(() => window.__sent && (window.__sent.includes('rendered') || window.__sent.includes('renderFailed')), null, { timeout: 20000 });
const open = async (file, query = '') => {
  const { page, errors } = await env.open(`file=${encodeURIComponent(file)}${query}`);
  await settle(page);
  return { page, errors };
};
const savedBytes = async (page) => {
  await page.evaluate(() => { window.__lastSave = null; window.dispatchEvent(new MessageEvent('message', { data: { type: 'requestSave' } })); });
  await page.waitForFunction(() => window.__lastSave, null, { timeout: 10000 });
  return Buffer.from(await page.evaluate(() => window.__lastSave));
};

test('files sent in chunks render exactly like files sent in one message', async () => {
  for (const file of ['sales.xlsx', 'guide.md', 'project.zip', 'picture.png']) {
    const single = await open(file);
    const chunked = await open(file, '&chunked=1');
    // The image size label is filled in after the render signal; wait for it so both pages are compared complete.
    const sized = (page) => page.waitForFunction(() => document.getElementById('image-viewer')?.classList.contains('hidden') !== false || (document.getElementById('img-size')?.textContent.trim() ?? '') !== '');
    await sized(single.page);
    await sized(chunked.page);
    const visible = (page) => page.evaluate(() => {
      const pane = [...document.querySelectorAll('.viewer-pane')].find((p) => !p.classList.contains('hidden'));
      return pane.id + '|' + pane.innerText.replace(/\s+/g, ' ').slice(0, 400);
    });
    assert.equal(await visible(chunked.page), await visible(single.page), file);
    assert.deepEqual(chunked.errors, []);
    await single.page.close();
    await chunked.page.close();
  }
});

test('a PDF sent in chunks opens with every page', async () => {
  const { page } = await open('report.pdf', '&chunked=1');
  await page.waitForSelector('#pdf-pages .textLayer');
  assert.equal(await page.textContent('#pdf-page-total'), '/ 3');
  await page.close();
});

test('a PDF opens at the remembered page and zoom, and reports them back', async () => {
  const state = JSON.stringify({ v: 1, name: 'report.pdf', viewer: { page: 3, zoom: 1.875 }, scroll: {} });
  const { page } = await open('report.pdf', `&state=${encodeURIComponent(state)}`);
  await page.waitForSelector('#pdf-pages .textLayer');
  await page.waitForFunction(() => document.querySelector('#pdf-page-input').value === '3');
  assert.equal(await page.textContent('#pdf-zoom-level'), '150%');
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  const saved = await page.evaluate(() => window.__state);
  assert.equal(saved.name, 'report.pdf');
  assert.equal(saved.viewer.page, 3);
  assert.equal(saved.viewer.zoom, 1.875);
  await page.close();
});

test('a remembered state for another file is ignored', async () => {
  const state = JSON.stringify({ v: 1, name: 'other.pdf', viewer: { page: 3, zoom: 3 }, scroll: {} });
  const { page } = await open('report.pdf', `&state=${encodeURIComponent(state)}`);
  await page.waitForSelector('#pdf-pages .textLayer');
  assert.equal(await page.inputValue('#pdf-page-input'), '1');
  await page.close();
});

test('Markdown reopens at the remembered scroll position', async () => {
  const first = await open('long.md');
  await first.page.evaluate(() => { document.getElementById('markdown-body-wrapper').scrollTop = 900; });
  await first.page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  const state = await first.page.evaluate(() => window.__state);
  assert.ok(state.scroll['markdown-body-wrapper'].top > 800);
  await first.page.close();
  const second = await open('long.md', `&state=${encodeURIComponent(JSON.stringify(state))}`);
  const top = await second.page.evaluate(() => document.getElementById('markdown-body-wrapper').scrollTop);
  assert.ok(top > 800, 'scrolled back, got ' + top);
  await second.page.close();
});

test('a spreadsheet reopens on the same sheet and cell', async () => {
  const state = JSON.stringify({ v: 1, name: 'sales.xlsx', viewer: { sheet: 0, row: 3, col: 2, endRow: 3, endCol: 2 }, scroll: {} });
  const { page } = await open('sales.xlsx', `&state=${encodeURIComponent(state)}`);
  await page.waitForSelector('#cell-3-2.selected-cell');
  assert.equal(await page.textContent('#formula-cell-indicator'), 'B3');
  await page.close();
});

test('a file named .csv that is really a spreadsheet is saved as CSV text, not as spreadsheet bytes', async () => {
  const { page } = await open('renamed.csv');
  assert.equal((await savedBytes(page)).toString('utf8'), 'a,b\n1,2');
  await page.close();
});

test('a multi-sheet spreadsheet named .csv is not saved, and the user is told why', async () => {
  const { page } = await open('several.csv');
  await page.evaluate(() => { window.__lastSave = null; window.dispatchEvent(new MessageEvent('message', { data: { type: 'requestSave' } })); });
  await page.waitForFunction(() => window.__sent.includes('error'));
  assert.equal(await page.evaluate(() => window.__lastSave), null);
  await page.close();
});

test('the same edit made twice keeps working after undo and redo from the host', async () => {
  const { page } = await open('sales.xlsx');
  await page.click('#cell-2-1');
  await page.fill('#formula-input', 'first');
  await page.press('#formula-input', 'Enter');
  await page.press('body', 'Escape');
  assert.equal(await page.textContent('#cell-2-1'), 'first');
  await page.click('#cell-2-1');
  await page.fill('#formula-input', 'second');
  await page.press('#formula-input', 'Enter');
  await page.press('body', 'Escape');
  assert.equal(await page.textContent('#cell-2-1'), 'second');
  await page.evaluate(() => window.dispatchEvent(new MessageEvent('message', { data: { type: 'undo' } })));
  await page.waitForFunction(() => document.querySelector('#cell-2-1').textContent === 'first');
  await page.evaluate(() => window.dispatchEvent(new MessageEvent('message', { data: { type: 'redo' } })));
  await page.waitForFunction(() => document.querySelector('#cell-2-1').textContent === 'second');
  await page.close();
});
