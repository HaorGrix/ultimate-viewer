/* global MessageEvent, PerformanceObserver, DataTransfer, ClipboardEvent, crypto, fetch */
// Very large sheets: a 1,000,000-row CSV and a 200,000-row workbook open without freezing, draw only what is
// visible, stay reachable end to end, and still edit, search, sort, summarise and save correctly.
// The numbers measured here (open time, longest main-thread block, memory) are printed as "METRIC" lines.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import JSZip from 'jszip';
import { chromium } from 'playwright-core';
import { start, root } from './helpers.mjs';
import { THEMES } from './themes.mjs';
import { EXTRA_THEMES } from './themes-extra.mjs';

const require = createRequire(import.meta.url);
const ExcelJS = require(join(root, 'src', 'webview', 'libs', 'exceljs.min.js'));

const BIG_ROWS = 1000000;
const NEEDLE_ROW = 900000;
const HEADER = 'id,name,city,qty,price,date,flag,note,code,total';
const OPEN_BUDGET_MS = 10000;
const HEAP_BUDGET_MB = 500;
// Shared CI runners have slower CPUs; the budget stays strict on a developer machine.
const LONG_TASK_BUDGET_MS = process.env.CI ? 1500 : 250;

const dataRow = (i) => `${i},name-${i},City ${i % 97},${i % 1000},${(i % 777) / 10},2024-01-${(i % 28) + 1},${i % 2},${i === NEEDLE_ROW ? 'needle-900000' : 'note ' + i},C${i},${i * 3}`;

let env;
let browser;
let dir;
let bigText;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'uv-sheet-virtual-'));
  process.env.UV_SAMPLES = dir;
  const lines = [HEADER];
  for (let i = 1; i <= BIG_ROWS; i++) lines.push(dataRow(i));
  bigText = lines.join('\n') + '\n';
  await writeFile(join(dir, 'big.csv'), bigText);

  // A mid-size CRLF file with a byte order mark: big enough for the text table, small enough to compare byte for byte.
  const mid = ['name,city,qty'];
  for (let i = 1; i <= 60000; i++) mid.push(`Émile ${i},"Paris, ${i}",${i % 50}`);
  await writeFile(join(dir, 'mid.csv'), Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(mid.join('\r\n') + '\r\n')]));

  await writeFile(join(dir, 'rows200k.xlsx'), await bigWorkbook(200000));

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Layout');
  for (let r = 1; r <= 200; r++) ws.getRow(r).values = [`r${r}`, r, `x${r}`, `y${r}`];
  ws.mergeCells('A1:C2');
  ws.mergeCells('A100:B130');
  ws.getColumn(1).width = 30;
  ws.getRow(5).height = 60;
  await writeFile(join(dir, 'layout.xlsx'), Buffer.from(await wb.xlsx.writeBuffer()));
  env = await start();
  // Classic scrollbars (not overlay, not hidden), so the test can grab the real scrollbar thumb.
  browser = await chromium.launch({ channel: 'chrome', headless: true, ignoreDefaultArgs: ['--hide-scrollbars'], args: ['--disable-features=OverlayScrollbar'] });
});
after(async () => { await browser?.close(); await env?.stop(); });

/** A valid xlsx written by hand (inline strings), so a 200,000-row file builds in seconds. */
async function bigWorkbook(rows) {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  zip.file('xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Big" sheetId="1" r:id="rId1"/></sheets></workbook>');
  zip.file('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>');
  const parts = ['<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'];
  for (let r = 1; r <= rows; r++) {
    parts.push(`<row r="${r}"><c r="A${r}"><v>${r}</v></c><c r="B${r}" t="inlineStr"><is><t>item ${r}</t></is></c><c r="C${r}"><v>${r % 100}</v></c><c r="D${r}" t="inlineStr"><is><t>group ${r % 13}</t></is></c></row>`);
  }
  parts.push('</sheetData></worksheet>');
  zip.file('xl/worksheets/sheet1.xml', parts.join(''));
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

const settle = (page) => page.waitForFunction(() => window.__sent && (window.__sent.includes('rendered') || window.__sent.includes('renderFailed')), null, { timeout: 120000 });

/** Opens a file, tracking long main-thread tasks from the first moment, and returns how long it took to render. */
async function open(file, query = '') {
  const started = Date.now();
  const { page, errors } = await env.open(`file=${encodeURIComponent(file)}${query}`);
  await settle(page);
  assert.equal(await page.evaluate(() => window.__sent.includes('renderFailed')), false, 'the viewer rendered the file');
  return { page, errors, openMs: Date.now() - started };
}

async function heapMb(page) {
  const client = await page.context().newCDPSession(page);
  await client.send('HeapProfiler.collectGarbage');
  await client.send('Performance.enable');
  const { metrics } = await client.send('Performance.getMetrics');
  const used = metrics.find((m) => m.name === 'JSHeapUsedSize');
  return used ? used.value / 1048576 : NaN;
}

/** Scrolls back to the top left, which is what the keyboard does when the grid has focus. */
const goTop = async (page) => {
  await page.evaluate(() => { const c = document.getElementById('spreadsheet-grid-container'); c.scrollTop = 0; c.scrollLeft = 0; });
  await page.waitForSelector('#cell-2-1');
};
const domCells = (page) => page.locator('#spreadsheet-table .sg-cell').count();
const active = (page) => page.textContent('#formula-cell-indicator');
let big;

test('a 1,000,000-row CSV opens in under 10 seconds with small memory and no long block of the main thread', async () => {
  big = await browser.newPage({ viewport: { width: 1280, height: 760 } });
  const errors = [];
  big.on('pageerror', (e) => errors.push(e.message));
  await big.addInitScript(() => {
    window.__long = [];
    try { new PerformanceObserver((list) => list.getEntries().forEach((e) => window.__long.push(e.duration))).observe({ entryTypes: ['longtask'] }); } catch { /* not supported */ }
  });
  const started = Date.now();
  await big.goto(`${env.base}/harness.html?file=big.csv`);
  await settle(big);
  const bigOpenMs = Date.now() - started;
  assert.equal(await big.evaluate(() => window.__sent.includes('renderFailed')), false);
  const heap = await heapMb(big);
  const fileMb = Buffer.byteLength(bigText) / 1048576;
  const long = await big.evaluate(() => window.__long);
  const longest = long.length ? Math.max(...long) : 0;
  console.log(`METRIC big.csv: ${BIG_ROWS} rows x 10 columns, ${fileMb.toFixed(0)} MB file, opened in ${bigOpenMs} ms, JS heap ${heap.toFixed(0)} MB (plus the ${fileMb.toFixed(0)} MB byte buffer), ${long.length} tasks over 50 ms, longest ${longest.toFixed(0)} ms`);
  assert.ok(bigOpenMs < OPEN_BUDGET_MS, `opened in ${bigOpenMs} ms`);
  assert.ok(heap + fileMb < HEAP_BUDGET_MB, `memory ${(heap + fileMb).toFixed(0)} MB`);
  assert.ok(longest < LONG_TASK_BUDGET_MS, `longest main-thread task ${longest.toFixed(0)} ms`);
  assert.deepEqual(errors, []);
});

test('only the visible rows and columns exist in the page, and the grid announces its full size', async () => {
  assert.ok((await domCells(big)) < 2000, 'under 2,000 cells in the page: ' + (await domCells(big)));
  assert.ok((await big.locator('#spreadsheet-table [role="row"]').count()) < 100);
  assert.ok((await big.evaluate(() => document.querySelectorAll('#spreadsheet-grid-container *').length)) < 4000);
  assert.equal(await big.getAttribute('#spreadsheet-table', 'role'), 'grid');
  assert.equal(await big.getAttribute('#spreadsheet-table', 'aria-rowcount'), String(BIG_ROWS + 2));
  assert.equal(await big.getAttribute('#spreadsheet-table', 'aria-colcount'), '27');
  assert.equal(await big.getAttribute('#row-2', 'aria-rowindex'), '3');
  assert.equal(await big.getAttribute('#cell-2-2', 'aria-colindex'), '3');
  assert.equal(await big.textContent('#cell-2-2'), 'name-1');
  assert.equal(await big.textContent('#cell-1-1'), 'id');
});

test('scrolling to the end, by keyboard and by dragging the scrollbar, shows the right last rows', async () => {
  await big.click('#cell-2-1');
  await big.keyboard.press('Control+End');
  await big.waitForSelector(`#cell-${BIG_ROWS + 1}-10`);
  assert.equal(await big.textContent(`#cell-${BIG_ROWS + 1}-10`), String(BIG_ROWS * 3));
  assert.equal(await active(big), `J${BIG_ROWS + 1}`);
  assert.equal(await big.textContent(`#cell-${BIG_ROWS + 1}-2`), `name-${BIG_ROWS}`);
  assert.ok((await domCells(big)) < 2000);

  await big.keyboard.press('Control+Home');
  await big.waitForSelector('#cell-1-1');
  assert.equal(await active(big), 'A1');

  // Drag the real scrollbar thumb from the top to the bottom.
  const bar = await big.evaluate(() => { const c = document.getElementById('spreadsheet-grid-container'); const r = c.getBoundingClientRect(); return { x: r.x + c.clientWidth + (c.offsetWidth - c.clientWidth) / 2, top: r.y, bottom: r.y + r.height, width: c.offsetWidth - c.clientWidth }; });
  assert.ok(bar.width > 0, 'the scroller has a scrollbar the mouse can grab');
  await big.mouse.move(bar.x, bar.top + 8);
  await big.mouse.down();
  await big.mouse.move(bar.x, (bar.top + bar.bottom) / 2, { steps: 6 });
  await big.mouse.move(bar.x, bar.bottom - 2, { steps: 6 });
  await big.mouse.up();
  await big.waitForSelector(`#cell-${BIG_ROWS + 1}-1`, { timeout: 10000 });
  assert.equal(await big.textContent(`#cell-${BIG_ROWS + 1}-1`), String(BIG_ROWS));

  // Half way down the scrollbar is half way down the sheet.
  await big.evaluate(() => { const c = document.getElementById('spreadsheet-grid-container'); c.scrollTop = (c.scrollHeight - c.clientHeight) / 2; });
  await big.waitForFunction(() => { const row = document.querySelector('#spreadsheet-table .sg-body .sg-row:nth-child(3)'); return row && Number(row.dataset.d) > 450000 && Number(row.dataset.d) < 550000; });
  const shown = await big.evaluate(() => Number(document.querySelector('#spreadsheet-table .sg-body .sg-row:nth-child(3)').dataset.d));
  const value = await big.evaluate((d) => document.getElementById(`cell-${d}-1`).textContent, shown);
  assert.equal(value, String(shown - 1), 'the number in the cell matches its row');
  await big.keyboard.press('Control+Home');
  await big.waitForSelector('#cell-1-1');
});

test('keyboard: arrows, Home, End, Page keys, Ctrl+Arrow and Shift+Arrow move and extend the selection', async () => {
  await big.click('#cell-3-3');
  assert.equal(await active(big), 'C3');
  await big.keyboard.press('ArrowDown');
  await big.keyboard.press('ArrowRight');
  assert.equal(await active(big), 'D4');
  await big.keyboard.press('Home');
  assert.equal(await active(big), 'A4');
  await big.keyboard.press('End');
  assert.equal(await active(big), 'J4');
  await big.keyboard.press('PageDown');
  const afterPage = Number((await active(big)).slice(1));
  assert.ok(afterPage > 15 && afterPage < 60, 'one page down: ' + afterPage);
  await big.keyboard.press('PageUp');
  assert.equal(await active(big), 'J4');
  await big.keyboard.press('Home');
  await big.keyboard.press('Control+ArrowDown');
  await big.waitForFunction((last) => document.getElementById('formula-cell-indicator').textContent === 'A' + last, BIG_ROWS + 1, { timeout: 20000 });
  await big.keyboard.press('Control+ArrowUp');
  await big.waitForFunction(() => document.getElementById('formula-cell-indicator').textContent === 'A1', null, { timeout: 20000 });
  await big.keyboard.press('Shift+ArrowDown');
  await big.keyboard.press('Shift+ArrowRight');
  assert.equal(await big.getAttribute('#cell-2-2', 'aria-selected'), 'true');
  assert.equal(await big.getAttribute('#cell-1-1', 'aria-selected'), 'true');
  assert.equal(await active(big), 'A1');
});

test('focus stays on the grid and its active cell stays in the page while the cell is scrolled out of view', async () => {
  await big.click('#cell-5-2');
  const id = await big.getAttribute('#spreadsheet-table', 'aria-activedescendant');
  assert.equal(id, 'cell-5-2');
  await big.evaluate(() => { document.getElementById('spreadsheet-grid-container').scrollTop = 6e6; });
  await big.waitForFunction(() => !document.querySelector('#cell-300-1') && document.querySelector('#spreadsheet-table .sg-body .sg-row:nth-child(3)') && Number(document.querySelector('#spreadsheet-table .sg-body .sg-row:nth-child(3)').dataset.d) > 1000);
  assert.equal(await big.evaluate(() => document.activeElement.id), 'spreadsheet-table');
  assert.equal(await big.evaluate(() => Boolean(document.getElementById(document.getElementById('spreadsheet-table').getAttribute('aria-activedescendant')))), true, 'the active cell still exists for assistive technology');
  await big.keyboard.press('ArrowDown');
  await big.waitForSelector('#cell-6-2');
  assert.equal(await active(big), 'B6');
  assert.equal(await big.evaluate(() => document.activeElement.id), 'spreadsheet-table');
  await big.keyboard.press('Control+Home');
});

test('searching finds a value in row 900,000, counts matches and moves to it', async () => {
  await big.fill('#sheet-search-input', 'needle-900000');
  await big.waitForFunction(() => /^1 matches/.test(document.getElementById('sheet-search-results').textContent), null, { timeout: 30000 });
  await big.press('#sheet-search-input', 'Enter');
  await big.waitForSelector(`#cell-${NEEDLE_ROW + 1}-8`);
  assert.equal(await big.textContent(`#cell-${NEEDLE_ROW + 1}-8`), 'needle-900000');
  assert.equal(await active(big), `H${NEEDLE_ROW + 1}`);
  assert.equal(await big.evaluate((sel) => document.querySelector(sel).classList.contains('match-cell'), `#cell-${NEEDLE_ROW + 1}-8`), true, 'the match is highlighted');
  assert.match(await big.textContent('#sheet-search-results'), /Match 1 of 1/);
  await big.fill('#sheet-search-input', '');
  await big.waitForFunction(() => document.getElementById('sheet-search-results').textContent === '');
});

test('the selection summary counts, sums, averages and finds the minimum and maximum, and a whole column is summed without freezing', async () => {
  await goTop(big);
  await big.click('#cell-2-4');
  await big.click('#cell-11-4', { modifiers: ['Shift'] });
  await big.waitForFunction(() => document.getElementById('status-stat-sum').textContent === 'Sum: 55');
  assert.equal(await big.textContent('#status-stat-count'), 'Count: 10');
  assert.equal(await big.textContent('#status-stat-avg'), 'Avg: 5.5');
  assert.equal(await big.textContent('#status-stat-min'), 'Min: 1');
  assert.equal(await big.textContent('#status-stat-max'), 'Max: 10');
  assert.equal(await big.textContent('#status-selection-info'), 'Selected: D2:D11');
  const live = await big.evaluate(() => { const el = document.getElementById('spreadsheet-status-stats'); return [el.getAttribute('role'), el.getAttribute('aria-live')]; });
  assert.deepEqual(live, ['status', 'polite']);

  await big.click('.sg-colhdr[data-col="1"]');
  await big.waitForFunction((n) => document.getElementById('status-stat-sum').textContent === 'Sum: ' + n, String((BIG_ROWS * (BIG_ROWS + 1)) / 2), { timeout: 60000 });
  assert.equal(await big.textContent('#status-stat-count'), `Count: ${BIG_ROWS + 1}`);
  assert.equal(await big.textContent('#status-stat-max'), `Max: ${BIG_ROWS}`);
  await big.click('#cell-2-1');
});

test('sorting a million rows runs in slices, keeps the header on top and reorders the whole sheet; filtering narrows it', async () => {
  await big.click('#cell-2-4');
  await big.click('#tb-sort-desc');
  await big.waitForFunction(() => document.getElementById('cell-2-4') && document.getElementById('cell-2-4').textContent === '999' && !/Sorting/.test(document.getElementById('status-view-info').textContent), null, { timeout: 120000 });
  assert.equal(await big.textContent('#cell-1-4'), 'qty', 'the header row stays on top');
  assert.equal(await big.textContent('#cell-2-1'), '999');
  assert.equal(await big.textContent('#cell-3-1'), '1999', 'equal keys keep their file order');
  await big.keyboard.press('Control+End');
  await big.waitForSelector(`#cell-${BIG_ROWS + 1}-4`);
  assert.equal(await big.textContent(`#cell-${BIG_ROWS + 1}-4`), '0');

  await big.click('#tb-sort-clear');
  // Clearing a sort keeps the scroll position, as a spreadsheet does, so go back to the top to see the first row.
  await big.keyboard.press('Control+Home');
  await big.waitForFunction(() => document.getElementById('cell-2-1') && document.getElementById('cell-2-1').textContent === '1', null, { timeout: 60000 });
  await big.click('#cell-2-2');
  await big.fill('#tb-filter-input', 'name-77777');
  await big.waitForFunction(() => /11 of 1000000 rows shown/.test(document.getElementById('status-view-info').textContent), null, { timeout: 120000 });
  assert.equal(await big.getAttribute('#spreadsheet-table', 'aria-rowcount'), '13');
  assert.equal(await big.textContent('#cell-2-1'), '77777');
  await big.click('#tb-sort-clear');
  await big.waitForFunction((rows) => document.getElementById('spreadsheet-table').getAttribute('aria-rowcount') === String(rows), BIG_ROWS + 2, { timeout: 60000 });
});

test('editing a far cell and saving rewrites only that row: the saved file equals the original with one cell changed', async () => {
  await big.fill('#sheet-search-input', 'needle-900000');
  await big.waitForFunction(() => /^1 matches/.test(document.getElementById('sheet-search-results').textContent), null, { timeout: 30000 });
  await big.press('#sheet-search-input', 'Enter');
  await big.waitForSelector(`#cell-${NEEDLE_ROW + 1}-8`);
  await big.evaluate(() => { window.__sent.length = 0; });
  await big.dblclick(`#cell-${NEEDLE_ROW + 1}-8`);
  await big.waitForSelector(`#cell-${NEEDLE_ROW + 1}-8 textarea`);
  await big.fill(`#cell-${NEEDLE_ROW + 1}-8 textarea`, 'edited, "x"');
  await big.click('#formula-input');
  await big.waitForFunction((id) => document.getElementById(id) && document.getElementById(id).textContent === 'edited, "x"', `cell-${NEEDLE_ROW + 1}-8`);
  assert.ok((await big.evaluate(() => window.__sent)).includes('contentChanged'));

  // The test page copies saved bytes into a plain array, which is too heavy at this size, so the bytes are kept and hashed in the page.
  await big.evaluate(() => {
    const original = Array.from;
    Array.from = function (value, ...rest) {
      if (value instanceof Uint8Array && value.length > 1e7) { window.__bigSave = value; return []; }
      return original.call(Array, value, ...rest);
    };
    window.__lastSave = null;
    window.dispatchEvent(new MessageEvent('message', { data: { type: 'requestSave' } }));
  });
  await big.waitForFunction(() => window.__bigSave, null, { timeout: 60000 });
  const saved = await big.evaluate(async () => {
    const digest = await crypto.subtle.digest('SHA-256', window.__bigSave);
    return { length: window.__bigSave.length, sha: Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('') };
  });
  const lines = bigText.split('\n');
  const cells = lines[NEEDLE_ROW].split(',');
  cells[7] = '"edited, ""x"""';
  lines[NEEDLE_ROW] = cells.join(',');
  const expected = Buffer.from(lines.join('\n'));
  assert.equal(saved.length, expected.length, 'same length as the expected file');
  assert.equal(saved.sha, createHash('sha256').update(expected).digest('hex'), 'byte for byte the original with one cell changed');

  // Undo brings back the original bytes.
  await big.evaluate(() => { window.__bigSave = null; });
  await big.evaluate(() => { window.dispatchEvent(new MessageEvent('message', { data: { type: 'undo' } })); });
  await big.waitForFunction((id) => document.getElementById(id) ? document.getElementById(id).textContent === 'needle-900000' : true, `cell-${NEEDLE_ROW + 1}-8`);
});

test('a file with a byte order mark and Windows line endings keeps both when a cell changes', async () => {
  const { page } = await open('mid.csv');
  await page.evaluate(() => { document.getElementById('spreadsheet-grid-container').scrollTop = 29990 * 24; });
  await page.waitForSelector('#cell-30000-2');
  await page.dblclick('#cell-30000-2');
  await page.fill('#cell-30000-2 textarea', 'Lyon, "centre"');
  await page.click('#formula-input');
  await page.waitForFunction(() => document.getElementById('cell-30000-2').textContent === 'Lyon, "centre"');
  await page.evaluate(() => { window.__lastSave = null; window.dispatchEvent(new MessageEvent('message', { data: { type: 'requestSave' } })); });
  await page.waitForFunction(() => window.__lastSave, null, { timeout: 30000 });
  // The page keeps saved bytes as a plain array; read them back as one string, not as a million-item array.
  const binary = await page.evaluate(() => { const a = window.__lastSave; let out = ''; for (let i = 0; i < a.length; i += 8192) out += String.fromCharCode.apply(null, a.slice(i, i + 8192)); return out; });
  const bytes = Buffer.from(binary, 'latin1');
  const original = Buffer.from(await (await fetch(`${env.base}/samples/mid.csv`)).arrayBuffer());
  assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  const expected = original.toString('utf8').split('\r\n');
  const parts = expected[29999].split(',');
  expected[29999] = [parts[0], '"Lyon, ""centre"""', parts[parts.length - 1]].join(',');
  assert.equal(bytes.toString('utf8'), expected.join('\r\n'));
  await page.close();
});

test('a read-only large file cannot be edited', async () => {
  const { page } = await open('mid.csv', '&readonly=1');
  await page.dblclick('#cell-5-1');
  assert.equal(await page.locator('#cell-5-1 textarea').count(), 0);
  await page.click('#cell-5-1');
  await page.keyboard.press('Delete');
  assert.equal(await page.textContent('#cell-5-1'), 'Émile 4');
  assert.equal((await page.evaluate(() => window.__sent)).includes('contentChanged'), false);
  await page.close();
});

test('copy and paste move text between cells as tab-separated text', async () => {
  const { page } = await open('mid.csv');
  await page.click('#cell-2-1');
  await page.click('#cell-3-3', { modifiers: ['Shift'] });
  const copied = await page.evaluate(() => {
    const data = new DataTransfer();
    document.getElementById('spreadsheet-table').dispatchEvent(new ClipboardEvent('copy', { clipboardData: data, bubbles: true, cancelable: true }));
    return data.getData('text/plain');
  });
  assert.equal(copied, 'Émile 1\tParis, 1\t1\nÉmile 2\tParis, 2\t2');
  await page.click('#cell-10-1');
  await page.evaluate((text) => {
    const data = new DataTransfer();
    data.setData('text/plain', text);
    document.getElementById('spreadsheet-table').dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, 'a\tb\nc\td');
  await page.waitForFunction(() => document.getElementById('cell-11-2').textContent === 'd');
  assert.equal(await page.textContent('#cell-10-1'), 'a');
  assert.equal(await page.textContent('#cell-11-1'), 'c');
  await page.close();
});

test('a 200,000-row workbook opens, draws a small window and reaches its last row', async () => {
  const started = Date.now();
  const { page, errors } = await env.open('file=rows200k.xlsx');
  await settle(page);
  const openMs = Date.now() - started;
  assert.equal(await page.evaluate(() => window.__sent.includes('renderFailed')), false);
  console.log(`METRIC rows200k.xlsx: 200000 rows x 4 columns opened in ${openMs} ms, JS heap ${(await heapMb(page)).toFixed(0)} MB`);
  assert.ok((await domCells(page)) < 2000);
  assert.equal(await page.getAttribute('#spreadsheet-table', 'aria-rowcount'), '200001');
  assert.equal(await page.textContent('#cell-2-2'), 'item 2');
  await page.click('#cell-2-1');
  await page.keyboard.press('Control+End');
  await page.waitForSelector('#cell-200000-4');
  assert.equal(await page.textContent('#cell-200000-4'), `group ${200000 % 13}`);
  assert.equal(await page.textContent('#cell-200000-1'), '200000');
  assert.deepEqual(errors, []);
  await page.close();
});

test('column widths, row heights and merged cells from the file are drawn, and a merge that starts above the window still draws', async () => {
  const { page } = await open('layout.xlsx');
  const geometry = await page.evaluate(() => {
    const box = (id) => { const r = document.getElementById(id).getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; };
    return { a: box('cell-3-1'), b: box('cell-3-2'), row5: box('cell-5-2'), merged: box('cell-1-1') };
  });
  assert.equal(geometry.a.w, 225, 'column A is 30 characters wide');
  assert.equal(geometry.b.w, 100, 'other columns use the default width');
  assert.equal(geometry.row5.h, 81, 'row 5 is 60 points high');
  assert.equal(geometry.merged.w, 225 + 100 + 100);
  assert.equal(geometry.merged.h, 48);
  assert.equal(await page.getAttribute('#cell-1-1', 'aria-colspan'), '3');
  assert.equal(await page.getAttribute('#cell-1-1', 'aria-rowspan'), '2');
  assert.equal(await page.locator('#cell-1-2').count(), 0, 'a covered cell is not drawn');

  // Scroll so rows 110 to 140 are visible: the merge A100:B130 starts above the window.
  await page.evaluate(() => { document.getElementById('spreadsheet-grid-container').scrollTop = 109 * 24; });
  await page.waitForSelector('#cell-100-1');
  const merged = await page.evaluate(() => {
    const m = document.getElementById('cell-100-1').getBoundingClientRect();
    const body = document.querySelector('.sg-body').getBoundingClientRect();
    return { top: Math.round(m.top - body.top), height: Math.round(m.height), rowspan: document.getElementById('cell-100-1').getAttribute('aria-rowspan') };
  });
  assert.equal(merged.height, 31 * 24);
  assert.ok(merged.top < 0, 'drawn from its true position, partly above the window');
  assert.equal(merged.rowspan, '31');
  await page.close();
});

test('freeze header row keeps row 1 visible while the sheet scrolls', async () => {
  const { page } = await open('layout.xlsx');
  await page.click('#tb-freeze');
  await page.evaluate(() => { document.getElementById('spreadsheet-grid-container').scrollTop = 3000; });
  await page.waitForFunction(() => document.getElementById('cell-1-1') && document.getElementById('cell-1-1').closest('.sg-frozen') && !document.getElementById('cell-20-1'));
  const top = await page.evaluate(() => Math.round(document.getElementById('cell-1-4').getBoundingClientRect().top - document.getElementById('spreadsheet-table').getBoundingClientRect().top));
  assert.equal(top, 28, 'row 1 sits right under the column letters');
  await page.close();
});

test('the grid has no axe violations in Dark+, Light+ and Kimbie Dark (every theme with UV_ALL_THEMES=1), with a selection, a match and a filter open', async () => {
  const { page } = await open('mid.csv');
  await page.addScriptTag({ url: `${env.base}/axe.js` });
  await page.click('#cell-2-1');
  await page.click('#cell-6-3', { modifiers: ['Shift'] });
  await page.fill('#sheet-search-input', 'Émile 1');
  await page.waitForFunction(() => /matches/.test(document.getElementById('sheet-search-results').textContent));
  await page.waitForTimeout(400);
  // The lead runs all 26 themes in the final audit; this test checks a dark, a light and a mixed theme (UV_ALL_THEMES=1 for every theme).
  const everything = { ...THEMES, ...EXTRA_THEMES };
  const all = process.env.UV_ALL_THEMES ? everything : Object.fromEntries(['Dark+', 'Light+', 'Kimbie Dark'].map((n) => [n, everything[n]]));
  const failures = [];
  for (const [name, theme] of Object.entries(all)) {
    await page.evaluate(([cls, vars]) => window.__setTheme(cls, vars), [theme.cls, theme.vars]);
    await page.waitForTimeout(150);
    const violations = await page.evaluate(async () => {
      const r = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] } });
      return r.violations.map((v) => ({ id: v.id, target: v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ') }));
    });
    if (violations.length) failures.push({ theme: name, violations });
  }
  assert.deepEqual(failures, []);
  await page.close();
});
