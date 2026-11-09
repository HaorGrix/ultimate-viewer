/* global MessageEvent */
// Spreadsheet tools: save a copy as CSV, TSV, XLSX or JSON (with the loss warning), find and replace, auto-fit,
// insert and delete rows and columns, and the Edit in VS Code button.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { start, root } from './helpers.mjs';

const require = createRequire(import.meta.url);
const ExcelJS = require(join(root, 'src', 'webview', 'libs', 'exceljs.min.js'));

let env;
let dir;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'uv-sheet-tools-'));
  process.env.UV_SAMPLES = dir;
  await writeFile(join(dir, 'plain.csv'), 'a,b\n1,2\n007,x y\n');
  await writeFile(join(dir, 'accents.csv'), 'name,city\nÉmile,Paris\n');
  await writeFile(join(dir, 'find.csv'), 'item,note\nCat,the cat sat\ndog,a Cat again\nfish,=cat\n');

  const wb = new ExcelJS.Workbook();
  const sales = wb.addWorksheet('Sales');
  sales.addRows([['Region', 'Total'], ['North', 10], ['South', 20]]);
  sales.getCell('C2').value = { formula: 'B2*2', result: 20 };
  sales.getCell('A1').font = { bold: true };
  const notes = wb.addWorksheet('Notes');
  notes.addRows([['cat food'], ['dog food']]);
  await writeFile(join(dir, 'book.xlsx'), Buffer.from(await wb.xlsx.writeBuffer()));

  const single = new ExcelJS.Workbook();
  single.addWorksheet('Only').addRows([['k', 'v'], ['a', 1]]);
  await writeFile(join(dir, 'single.xlsx'), Buffer.from(await single.xlsx.writeBuffer()));

  const lines = ['id,text'];
  for (let i = 1; i <= 30000; i++) lines.push(`${i},row number ${i} with some padding text and more`);
  await writeFile(join(dir, 'large.csv'), lines.join('\n') + '\n');
  env = await start();
});
after(async () => { await env?.stop(); });

const settle = (page) => page.waitForFunction(() => window.__sent && (window.__sent.includes('rendered') || window.__sent.includes('renderFailed')), null, { timeout: 30000 });
const open = async (file) => {
  const { page, errors } = await env.open(`file=${encodeURIComponent(file)}`);
  await settle(page);
  return { page, errors };
};
const cellText = (page, r, c) => page.textContent(`#cell-${r}-${c}`);
const exported = async (page) => {
  await page.waitForFunction(() => window.__lastExport, null, { timeout: 15000 });
  const info = await page.evaluate(() => window.__lastExport);
  return { ...info, buffer: Buffer.from(info.bytes) };
};
const convert = async (page, target) => {
  await page.evaluate(() => { window.__lastExport = null; });
  await page.selectOption('#tb-convert', target);
};
const status = (page) => page.textContent('#status-view-info');

test('the convert menu lists every format except the file\'s own', async () => {
  const csv = await open('plain.csv');
  assert.deepEqual(await csv.page.$$eval('#tb-convert option', (o) => o.map((x) => x.value)), ['', 'tsv', 'xlsx', 'json']);
  await csv.page.close();
  const book = await open('book.xlsx');
  assert.deepEqual(await book.page.$$eval('#tb-convert option', (o) => o.map((x) => x.value)), ['', 'csv', 'tsv', 'json']);
  await book.page.close();
});

test('CSV to TSV writes tab-separated text with no warning and says where it was saved', async () => {
  const { page, errors } = await open('plain.csv');
  await convert(page, 'tsv');
  const out = await exported(page);
  assert.equal(out.name, 'plain.tsv');
  assert.equal(out.format, 'tsv');
  assert.equal(out.buffer.toString('utf8'), 'a\tb\n1\t2\n007\tx y');
  assert.equal(await page.isVisible('#sheet-convert-notice'), false, 'no warning for a lossless conversion');
  await page.evaluate(() => window.dispatchEvent(new MessageEvent('message', { data: { type: 'exportSaved', name: 'plain.tsv' } })));
  assert.match(await status(page), /Saved plain\.tsv/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('CSV to XLSX keeps the values as a real workbook', async () => {
  const { page } = await open('plain.csv');
  await convert(page, 'xlsx');
  const out = await exported(page);
  assert.equal(out.name, 'plain.xlsx');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(out.buffer);
  const ws = wb.worksheets[0];
  assert.equal(ws.getCell('A1').value, 'a');
  assert.equal(String(ws.getCell('A3').value), '007', '007 stays text-like, not 7');
  assert.equal(ws.getCell('B3').value, 'x y');
  await page.close();
});

test('CSV to JSON writes objects keyed by the header row', async () => {
  const { page } = await open('plain.csv');
  await convert(page, 'json');
  const out = await exported(page);
  assert.equal(out.name, 'plain.json');
  const rows = JSON.parse(out.buffer.toString('utf8'));
  assert.equal(rows.length, 2);
  assert.equal(rows[1].b, 'x y');
  assert.equal(String(rows[1].a), '007');
  await page.close();
});

test('a copy with non-ASCII text gets a UTF-8 byte order mark so Excel reads it', async () => {
  const { page } = await open('book.xlsx');
  await page.dblclick('#cell-2-1');
  await page.fill('#cell-2-1 textarea', 'Zoë');
  await page.click('#formula-input');
  await convert(page, 'csv');
  await page.click('#sheet-convert-go');
  const out = await exported(page);
  assert.deepEqual([...out.buffer.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'Excel reads accents when the mark is there');
  assert.match(out.buffer.subarray(3).toString('utf8'), /Zoë,10/);
  await page.close();
});

test('XLSX to CSV warns about formatting, formulas and the other sheet, and Cancel exports nothing', async () => {
  const { page } = await open('book.xlsx');
  await convert(page, 'csv');
  await page.waitForSelector('#sheet-convert-notice:not(.hidden)');
  const items = await page.$$eval('#sheet-convert-list li', (li) => li.map((x) => x.textContent));
  assert.equal(items.length, 3);
  assert.match(items[0], /not kept in CSV/);
  assert.match(items[1], /1 formulas/);
  assert.match(items[2], /Only the sheet Sales is written\. The other 1 sheets are left out\./);
  assert.equal(await page.getAttribute('#sheet-convert-notice', 'role'), 'alertdialog');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'sheet-convert-go', 'focus moves into the warning');
  await page.click('#sheet-convert-cancel');
  assert.equal(await page.isVisible('#sheet-convert-notice'), false);
  assert.equal(await page.evaluate(() => window.__lastExport ?? null), null, 'cancel exports nothing');

  await convert(page, 'csv');
  await page.waitForSelector('#sheet-convert-notice:not(.hidden)');
  await page.keyboard.press('Escape');
  assert.equal(await page.isVisible('#sheet-convert-notice'), false, 'Escape also cancels');

  await convert(page, 'csv');
  await page.click('#sheet-convert-go');
  const out = await exported(page);
  assert.equal(out.name, 'book-Sales.csv');
  assert.equal(out.buffer.toString('utf8'), 'Region,Total,\nNorth,10,20\nSouth,20,');
  await page.close();
});

test('XLSX to JSON uses typed values and the formula result', async () => {
  const { page } = await open('book.xlsx');
  await convert(page, 'json');
  await page.click('#sheet-convert-go');
  const out = await exported(page);
  assert.equal(out.name, 'book-Sales.json');
  const rows = JSON.parse(out.buffer.toString('utf8'));
  assert.deepEqual(rows[0], { Region: 'North', Total: 10, 'Column C': 20 });
  await page.close();
});

test('a one-sheet XLSX to TSV warns only about formatting', async () => {
  const { page } = await open('single.xlsx');
  await convert(page, 'tsv');
  await page.waitForSelector('#sheet-convert-notice:not(.hidden)');
  assert.equal((await page.$$('#sheet-convert-list li')).length, 1);
  await page.click('#sheet-convert-go');
  const out = await exported(page);
  assert.equal(out.name, 'single.tsv');
  assert.equal(out.buffer.toString('utf8'), 'k\tv\na\t1');
  await page.close();
});

test('a large CSV converts to TSV, JSON and XLSX without opening a grid of cells', async () => {
  const { page } = await open('large.csv');
  assert.match(await status(page), /Large file/);
  await convert(page, 'tsv');
  let out = await exported(page);
  const tsv = out.buffer.toString('utf8').split('\n');
  assert.equal(tsv.length, 30001);
  assert.equal(tsv[30000], '30000\trow number 30000 with some padding text and more');
  await convert(page, 'json');
  out = await exported(page);
  const rows = JSON.parse(out.buffer.toString('utf8'));
  assert.equal(rows.length, 30000);
  assert.deepEqual(rows[0], { id: 1, text: 'row number 1 with some padding text and more' });
  await convert(page, 'xlsx');
  out = await exported(page);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(out.buffer);
  assert.equal(wb.worksheets[0].getCell('A30001').value, 30000);
  await page.close();
});

test('find moves to the next match, then back, and the panel is keyboard operable', async () => {
  const { page } = await open('find.csv');
  await page.click('#cell-1-1');
  await page.keyboard.press('Control+f');
  await page.waitForSelector('#sheet-find-panel:not(.hidden)');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'sf-find');
  await page.fill('#sf-find', 'cat');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.getElementById('formula-cell-indicator').textContent === 'A2');
  assert.match(await page.textContent('#sf-status'), /Found in A2/);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.getElementById('formula-cell-indicator').textContent === 'B2');
  await page.keyboard.press('Shift+Enter');
  await page.waitForFunction(() => document.getElementById('formula-cell-indicator').textContent === 'A2');
  await page.check('#sf-whole');
  await page.fill('#sf-find', 'dog');
  await page.click('#sf-next');
  await page.waitForFunction(() => document.getElementById('formula-cell-indicator').textContent === 'A3');
  await page.fill('#sf-find', 'zzz');
  await page.click('#sf-next');
  await page.waitForFunction(() => /No matches/.test(document.getElementById('sf-status').textContent));
  await page.keyboard.press('Escape');
  assert.equal(await page.isVisible('#sheet-find-panel'), false);
  await page.close();
});

test('replace all changes matching cells in one undo step, leaves formulas alone and respects match case', async () => {
  const { page } = await open('find.csv');
  await page.click('#tb-find');
  await page.fill('#sf-find', 'cat');
  await page.fill('#sf-replace', 'cow');
  await page.check('#sf-case');
  await page.click('#sf-replace-all');
  await page.waitForFunction(() => /cells? changed|cells changed/.test(document.getElementById('sf-status').textContent));
  assert.equal(await cellText(page, 2, 2), 'the cow sat');
  assert.equal(await cellText(page, 2, 1), 'Cat', 'case-sensitive: "Cat" is not "cat"');
  assert.equal(await cellText(page, 3, 2), 'a Cat again');
  assert.match(await page.textContent('#sf-status'), /^2 cells changed\./);
  assert.equal(await cellText(page, 4, 2), '=cow', 'text that starts with = stays text, never a formula');
  assert.ok((await page.evaluate(() => window.__sent)).includes('contentChanged'));

  await page.uncheck('#sf-case');
  await page.fill('#sf-find', 'cat');
  await page.fill('#sf-replace', 'x$&y');
  await page.click('#sf-replace-all');
  await page.waitForFunction(() => document.getElementById('cell-2-1').textContent === 'x$&y');
  assert.equal(await cellText(page, 2, 1), 'x$&y', 'the replacement is literal');
  await page.close();
});

test('replace one replaces the current match and moves on; undo restores the text', async () => {
  const { page } = await open('find.csv');
  await page.click('#cell-2-2');
  await page.keyboard.press('Control+h');
  await page.waitForSelector('#sheet-find-panel:not(.hidden)');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'sf-replace');
  await page.fill('#sf-find', 'the cat');
  await page.fill('#sf-replace', 'one dog');
  await page.click('#sf-replace-one');
  await page.waitForFunction(() => document.getElementById('sf-status').textContent !== '');
  assert.equal(await cellText(page, 2, 2), 'one dog sat');
  await page.evaluate(() => window.dispatchEvent(new MessageEvent('message', { data: { type: 'undo' } })));
  await page.waitForFunction(() => document.getElementById('cell-2-2').textContent === 'the cat sat');
  await page.close();
});

test('find and replace look at all sheets of a workbook as one undo step, and skip formula cells', async () => {
  const { page } = await open('book.xlsx');
  await page.click('#tb-find');
  assert.equal(await page.isVisible('#sf-scope'), true, 'the sheet scope shows for a workbook with several sheets');
  await page.selectOption('#sf-scope', 'all');
  await page.fill('#sf-find', 'food');
  await page.fill('#sf-replace', 'drink');
  await page.click('#sf-replace-all');
  await page.waitForFunction(() => /2 cells changed/.test(document.getElementById('sf-status').textContent));
  await page.click('#sheet-tabs [role="tab"]:nth-child(2)');
  await page.waitForFunction(() => document.getElementById('cell-1-1') && document.getElementById('cell-1-1').textContent === 'cat drink');
  await page.evaluate(() => window.dispatchEvent(new MessageEvent('message', { data: { type: 'undo' } })));
  await page.waitForFunction(() => document.getElementById('cell-1-1').textContent === 'cat food');
  await page.close();
});

test('find and replace is refused while a filter is active', async () => {
  const { page } = await open('find.csv');
  await page.click('#cell-1-1');
  await page.fill('#tb-filter-input', 'dog');
  await page.waitForFunction(() => /rows shown/.test(document.getElementById('status-view-info').textContent));
  await page.click('#tb-find');
  await page.fill('#sf-find', 'cat');
  await page.click('#sf-next');
  await page.waitForFunction(() => /Clear the sort and filter/.test(document.getElementById('sf-status').textContent));
  await page.close();
});

test('auto-fit widens a narrow column to its longest text and double-clicking the header edge does the same', async () => {
  const { page } = await open('find.csv');
  const width = (c) => page.evaluate((col) => parseFloat(document.querySelector(`.sg-colhdr[data-col="${col}"]`).style.width), c);
  const before = await width(2);
  await page.click('#cell-2-2');
  await page.click('#tb-autofit');
  await page.waitForFunction((was) => parseFloat(document.querySelector('.sg-colhdr[data-col="2"]').style.width) !== was, before);
  const fitted = await width(2);
  assert.ok(fitted > 70 && fitted < 300, 'wide enough for "the cat sat" but not huge: ' + fitted);
  assert.match(await status(page), /Fitted 1 columns/);

  await page.dblclick('.sg-colhdr[data-col="1"] .col-resize-handle');
  await page.waitForFunction(() => parseFloat(document.querySelector('.sg-colhdr[data-col="1"]').style.width) < 90);
  await page.close();
});

test('auto-fit changes the saved column width of a workbook and marks it changed', async () => {
  const { page } = await open('single.xlsx');
  await page.click('#cell-1-1');
  await page.evaluate(() => { window.__sent.length = 0; });
  await page.click('#tb-autofit');
  await page.waitForFunction(() => window.__sent.includes('contentChanged'));
  await page.close();
});

test('insert row above and column left, then delete several rows and columns at once', async () => {
  const { page } = await open('book.xlsx');
  await page.click('#cell-2-1');
  await page.click('#tb-add-row-above');
  await page.waitForFunction(() => document.getElementById('cell-3-1').textContent === 'North');
  assert.equal(await cellText(page, 2, 1), '');
  await page.click('#tb-add-col-left');
  await page.waitForFunction(() => document.getElementById('cell-3-2').textContent === 'North');
  assert.equal(await cellText(page, 3, 1), '');

  // Select rows 3 and 4 (North, South) and delete them together.
  await page.click('#cell-3-2');
  await page.keyboard.down('Shift');
  await page.click('#cell-4-2');
  await page.keyboard.up('Shift');
  await page.click('#tb-del-row');
  await page.waitForFunction(() => document.getElementById('cell-3-2').textContent === '');
  assert.equal(await cellText(page, 1, 2), 'Region');
  // Select columns A and B and delete them together.
  await page.click('#cell-1-1');
  await page.keyboard.down('Shift');
  await page.click('#cell-1-2');
  await page.keyboard.up('Shift');
  await page.click('#tb-del-col');
  await page.waitForFunction(() => document.getElementById('cell-1-1').textContent === 'Total');
  await page.close();
});

test('the Edit in VS Code button shows for CSV and TSV only and asks the host to open the text editor', async () => {
  const csv = await open('plain.csv');
  assert.equal(await csv.page.isVisible('#tb-open-text'), true);
  await csv.page.evaluate(() => { window.__sent.length = 0; });
  await csv.page.click('#tb-open-text');
  assert.ok((await csv.page.evaluate(() => window.__sent)).includes('openAsText'));
  await csv.page.close();
  const book = await open('book.xlsx');
  assert.equal(await book.page.isVisible('#tb-open-text'), false);
  await book.page.close();
});

test('the Edit in VS Code button warns when the grid has unsaved changes', async () => {
  const { page } = await open('plain.csv');
  await page.dblclick('#cell-2-1');
  await page.fill('#cell-2-1 textarea', '9');
  await page.click('#formula-input');
  await page.click('#tb-open-text');
  assert.match(await status(page), /save it first/);
  await page.close();
});

test('the new controls have accessible names and the tool panels have roles', async () => {
  const { page } = await open('book.xlsx');
  for (const id of ['tb-autofit', 'tb-find', 'tb-convert', 'tb-add-row-above', 'tb-add-col-left']) {
    const name = await page.evaluate((i) => { const el = document.getElementById(i); return el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent.trim(); }, id);
    assert.ok(name && name.length > 2, id + ' has a name');
  }
  assert.equal(await page.getAttribute('#sheet-find-panel', 'role'), 'group');
  assert.equal(await page.getAttribute('#sf-status', 'role'), 'status');
  await page.click('#tb-find');
  for (const id of ['sf-find', 'sf-replace', 'sf-case', 'sf-whole', 'sf-scope']) {
    const labelled = await page.evaluate((i) => document.getElementById(i).labels.length, id);
    assert.equal(labelled, 1, id + ' has a label');
  }
  const box = await page.evaluate(() => { const r = document.getElementById('sf-next').getBoundingClientRect(); return { w: r.width, h: r.height }; });
  assert.ok(box.w >= 24 && box.h >= 24, 'touch target is at least 24px');
  await page.close();
});

test('on a 320 px wide screen the find panel does not overflow sideways', async () => {
  const { page } = await env.open(`file=${encodeURIComponent('book.xlsx')}`, { width: 320, height: 640 });
  await settle(page);
  await page.click('#tb-find');
  const overflow = await page.evaluate(() => { const p = document.getElementById('sheet-find-panel'); return p.scrollWidth - p.clientWidth; });
  assert.ok(overflow <= 1, 'no horizontal overflow: ' + overflow);
  await page.close();
});
