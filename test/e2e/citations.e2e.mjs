/* global MessageEvent, getSelection */
// Click-to-open places in the browser build: the page receives { type: 'goTo', location } the way the extension host sends it,
// and each viewer moves there or says calmly why it could not. Also the "Copy link to this place" button.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, readdirSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { start, root } from './helpers.mjs';
import { loadSql, sampleDatabase } from '../../scripts/sqlite-samples.mjs';

const require = createRequire(import.meta.url);
const { richDocx } = require(join(root, 'test', 'helpers', 'docxFixtures.js'));

let env;
let folder;
before(async () => {
  folder = mkdtempSync(join(tmpdir(), 'uv-cite-'));
  process.env.UV_SAMPLES = folder;
  for (const name of ['report.pdf', 'guide.md', 'sales.xlsx', 'deck.pptx', 'project.zip', 'picture.png']) copyFileSync(join(root, 'test', 'e2e', 'samples', name), join(folder, name));
  const rows = ['id,name,city'];
  for (let i = 1; i <= 40; i++) rows.push(`${i},person ${i},city ${i}`);
  writeFileSync(join(folder, 'people.csv'), rows.join('\n') + '\n');
  writeFileSync(join(folder, 'notes.txt'), Array.from({ length: 600 }, (_, i) => `line ${i + 1} of the notes`).join('\n') + '\n');
  writeFileSync(join(folder, 'ramp.bin'), Buffer.from(Array.from({ length: 4096 }, (_, i) => i % 256)));
  writeFileSync(join(folder, 'rich.docx'), await richDocx());
  writeFileSync(join(folder, 'shop.sqlite'), sampleDatabase(await loadSql()));
  env = await start();
});
after(async () => {
  await env?.stop();
  for (const name of readdirSync(folder)) unlinkSync(join(folder, name));
  rmdirSync(folder);
});

async function open(file, query = '', waitFor = 'rendered') {
  const { page, errors } = await env.open(`file=${encodeURIComponent(file)}${query}`, { width: 1100, height: 800 });
  await page.waitForFunction((type) => window.__sent && window.__sent.includes(type), waitFor, { timeout: 60000 });
  return { page, errors };
}

/** Sends goTo the way the host does and waits for the page to answer. */
async function goTo(page, location) {
  const before = await page.evaluate(() => (window.__navigated || []).length);
  await page.evaluate((loc) => window.dispatchEvent(new MessageEvent('message', { data: { type: 'goTo', location: loc, id: 7 } })), location);
  await page.waitForFunction((n) => (window.__navigated || []).length > n, before, { timeout: 30000 });
  return page.evaluate(() => window.__navigated[window.__navigated.length - 1]);
}

const status = (page) => page.evaluate(() => document.getElementById('uv-nav-status').textContent);
const copied = async (page) => {
  await page.evaluate(() => { window.__lastCopyLink = undefined; });
  await page.click('#global-tb-copylink');
  await page.waitForFunction(() => window.__lastCopyLink !== undefined, null, { timeout: 5000 });
  return page.evaluate(() => window.__lastCopyLink);
};

test('PDF: goes to a page, highlights a search and a box, refuses a missing page, and copies the page link', async () => {
  const { page, errors } = await open('report.pdf');
  await page.waitForSelector('.pdf-page');
  const total = await page.evaluate(() => document.querySelectorAll('.pdf-page').length);
  assert.ok(total >= 2, 'the sample has several pages');
  const answer = await goTo(page, { page: 2 });
  assert.deepEqual(answer, { ok: true, id: 7 });
  assert.equal(await page.inputValue('#pdf-page-input'), '2');
  assert.deepEqual(await copied(page), { page: 2 });

  assert.equal((await goTo(page, { page: 1, search: 'Annual' })).ok, true);
  assert.match(await page.textContent('#pdf-search-status'), /Match 1 of/);
  assert.equal((await goTo(page, { page: 1, rect: [0.1, 0.1, 0.3, 0.05] })).ok, true);
  assert.equal(await page.locator('.uv-cite-rect').count(), 1);

  const missing = await goTo(page, { page: 99 });
  assert.equal(missing.ok, false);
  assert.equal(await status(page), `Could not find page 99. The document has ${total} pages.`);
  assert.equal(await page.inputValue('#pdf-page-input'), '1', 'the reader stays where it was');
  assert.deepEqual(errors, []);
  await page.close();
});

test('spreadsheet: switches sheet, selects a cell and a range, refuses a missing sheet and a far cell', async () => {
  const { page, errors } = await open('sales.xlsx');
  await page.waitForSelector('#sheet-tabs .tab, .tab[role="tab"]');
  assert.equal((await goTo(page, { sheet: 'Forecast', cell: 'B3' })).ok, true);
  assert.equal(await page.textContent('.tab.active'), 'Forecast');
  assert.equal(await page.locator('.selected-cell').count(), 1);
  assert.deepEqual(await copied(page), { sheet: 'Forecast', cell: 'B3' });

  assert.equal((await goTo(page, { sheet: 'Sales', cell: 'A1:C2' })).ok, true);
  assert.equal(await page.textContent('.tab.active'), 'Sales');
  assert.deepEqual(await copied(page), { sheet: 'Sales', cell: 'A1:C2' });

  assert.equal((await goTo(page, { sheet: 'Nope', cell: 'A1' })).ok, false);
  assert.equal(await status(page), 'Could not find the sheet Nope. The workbook has 2 sheets.');
  assert.equal(await page.textContent('.tab.active'), 'Sales', 'the sheet stays');
  assert.equal((await goTo(page, { sheet: 'Sales', cell: 'ZZ9999' })).ok, false);
  assert.match(await status(page), /^Could not find ZZ9999\. The sheet has \d+ rows and \d+ columns\.$/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('CSV: selects a row and column and copies the place back', async () => {
  const { page, errors } = await open('people.csv');
  await page.waitForSelector('.selected-cell');
  assert.equal((await goTo(page, { row: 30, column: 2 })).ok, true);
  assert.equal(await page.textContent('.selected-cell'), 'person 29');
  assert.deepEqual(await copied(page), { row: 30, column: 2 });
  assert.equal((await goTo(page, { sheet: 'Sheet1', cell: 'C5' })).ok, true);
  assert.equal(await page.textContent('.selected-cell'), 'city 4');
  assert.equal((await goTo(page, { row: 500, column: 1 })).ok, false);
  assert.match(await status(page), /^Could not find R500C1\. The sheet has \d+ rows and \d+ columns\.$/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('Markdown: goes to a heading and a line and marks the block, and copies the line', async () => {
  const { page, errors } = await open('guide.md');
  await page.waitForSelector('#markdown-container h2');
  assert.equal((await goTo(page, { heading: 'Roadmap' })).ok, true);
  assert.match(await page.textContent('#markdown-container .uv-cite-flash'), /Roadmap/);
  const inView = await page.evaluate(() => {
    const box = document.querySelector('#markdown-container .uv-cite-flash').getBoundingClientRect();
    const wrapper = document.getElementById('markdown-body-wrapper').getBoundingClientRect();
    return box.top >= wrapper.top - 1 && box.bottom <= wrapper.bottom + 1;
  });
  assert.equal(inView, true, 'the heading is on screen');
  assert.equal((await goTo(page, { line: 7 })).ok, true);
  assert.match(await page.textContent('#markdown-container .uv-cite-flash'), /Highlights/);
  assert.equal((await goTo(page, { heading: 'No such heading' })).ok, false);
  assert.equal(await status(page), 'Could not find the heading No such heading.');
  assert.equal((await goTo(page, { line: 9999 })).ok, false);
  assert.match(await status(page), /^Could not find line 9999\. The file has \d+ lines\.$/);
  assert.equal((await goTo(page, { line: 7 })).ok, true);
  const place = await copied(page);
  assert.ok(Number.isInteger(place.line) && place.line >= 1);
  assert.deepEqual(errors, []);
  await page.close();
});

test('Markdown: the mark is a still outline when the person asks for less motion', async () => {
  const { page } = await open('guide.md');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForSelector('#markdown-container h2');
  await goTo(page, { heading: 'Highlights' });
  const animation = await page.$eval('#markdown-container .uv-cite-flash', (el) => getComputedStyle(el).animationName);
  assert.equal(animation, 'none');
  await page.close();
});

test('text preview: selects a line, loads more of the file when the line is further down, refuses a missing line, copies the line', async () => {
  const { page, errors } = await open('notes.txt', '', 'rendered');
  await page.waitForSelector('#fallback-preview:not(.hidden)');
  assert.equal((await goTo(page, { line: 300 })).ok, true);
  assert.equal(await page.evaluate(() => getSelection().toString()), 'line 300 of the notes');
  assert.equal((await goTo(page, { line: 40, endLine: 41 })).ok, true);
  assert.equal(await page.evaluate(() => getSelection().toString()), 'line 40 of the notes\nline 41 of the notes');
  assert.equal((await goTo(page, { line: 601 })).ok, false);
  assert.equal(await status(page), 'Could not find line 601. The file has 600 lines.');
  assert.ok(((await copied(page)).line) >= 1);
  assert.deepEqual(errors, []);
  await page.close();
});

test('hex: selects a byte range; a byte offset on a binary file switches to the hex view', async () => {
  const { page, errors } = await open('ramp.bin');
  await page.waitForSelector('#fb-open-hex:not(.hidden)');
  assert.equal((await goTo(page, { offset: 0x100, length: 4 })).ok, true);
  await page.waitForSelector('#hex-grid .hex-row');
  assert.match(await page.textContent('#hex-status'), /Offset 0x0*103, 4 selected/);
  assert.equal((await goTo(page, { offset: 0x10 })).ok, true);
  assert.match(await page.textContent('#hex-status'), /Offset 0x0*10, 1 selected, value 0x10/);
  assert.deepEqual(await copied(page), { offset: 0x10 });
  assert.equal((await goTo(page, { offset: 0x5000 })).ok, false);
  assert.equal(await status(page), 'Could not find offset 0x5000. The file has 4,096 bytes.');
  assert.deepEqual(errors, []);
  await page.close();
});

test('PowerPoint: scrolls to a slide and refuses a missing one', async () => {
  const { page, errors } = await open('deck.pptx');
  await page.waitForSelector('.uv-pptx-item');
  assert.equal((await goTo(page, { slide: 3 })).ok, true);
  assert.equal(await page.evaluate(() => Array.from(document.querySelectorAll('.uv-pptx-item')).findIndex((el) => el.classList.contains('uv-cite-flash')) + 1), 3);
  assert.deepEqual(await copied(page), { slide: 3 });
  assert.equal((await goTo(page, { slide: 40 })).ok, false);
  assert.equal(await status(page), 'Could not find slide 40. The deck has 4 slides.');
  assert.deepEqual(errors, []);
  await page.close();
});

test('Word: goes to a heading and a paragraph and refuses a missing one', async () => {
  const { page, errors } = await open('rich.docx');
  await page.waitForSelector('#docx-container section article p');
  assert.equal((await goTo(page, { heading: 'Quarterly report' })).ok, true);
  assert.match(await page.textContent('#docx-container .uv-cite-flash'), /Quarterly report/);
  assert.equal((await goTo(page, { paragraph: 2 })).ok, true);
  assert.ok((await copied(page)).paragraph >= 1);
  assert.equal((await goTo(page, { paragraph: 900 })).ok, false);
  assert.match(await status(page), /^Could not find paragraph 900\. The document has \d+ paragraphs\.$/);
  assert.equal((await goTo(page, { heading: 'Absent' })).ok, false);
  assert.deepEqual(errors, []);
  await page.close();
});

test('archive: selects an entry and refuses a missing one', async () => {
  const { page, errors } = await open('project.zip');
  await page.waitForSelector('#zip-tree .tree-item');
  assert.equal((await goTo(page, { entry: 'project/src/index.ts' })).ok, true);
  assert.equal(await page.getAttribute('#zip-tree li.active button', 'title'), 'project/src/index.ts');
  assert.deepEqual(await copied(page), { entry: 'project/src/index.ts' });
  assert.equal((await goTo(page, { entry: 'project/missing.txt' })).ok, false);
  assert.equal(await status(page), 'Could not find project/missing.txt in this archive.');
  assert.deepEqual(errors, []);
  await page.close();
});

test('SQLite: opens a table on the page with a row and focuses it, refuses a missing table', async () => {
  const { page, errors } = await open('shop.sqlite', '&csp=strict');
  await page.waitForSelector('#sq-data-grid .sq-body [data-r="0"]', { timeout: 30000 });
  assert.equal((await goTo(page, { table: 'orders', row: 3 })).ok, true);
  assert.equal(await page.evaluate(() => document.querySelector('#sq-data-grid .sq-active')?.closest('[data-r]')?.dataset.r), '2');
  assert.deepEqual(await copied(page), { table: 'orders', row: 3 });
  assert.equal((await goTo(page, { table: 'customers', row: 120 })).ok, true);
  assert.deepEqual(await copied(page), { table: 'customers', row: 120 });
  assert.equal((await goTo(page, { table: 'nothing' })).ok, false);
  assert.equal(await status(page), 'Could not find the table nothing.');
  assert.deepEqual(errors, []);
  await page.close();
});

test('image: any place succeeds because there is nothing to move to', async () => {
  const { page } = await open('picture.png');
  assert.equal((await goTo(page, { page: 4 })).ok, true);
  assert.equal(await page.evaluate(() => document.getElementById('global-tb-copylink').classList.contains('hidden')), true);
  await page.close();
});

test('a place that is not valid, or that a view cannot reach, gets a calm message and no error page', async () => {
  const { page, errors } = await open('people.csv');
  await page.waitForSelector('.selected-cell');
  assert.equal((await goTo(page, { page: 0 })).ok, false);
  assert.equal(await status(page), 'This place in the file is not valid.');
  assert.equal((await goTo(page, { slide: 2 })).ok, false);
  assert.equal(await status(page), 'This view cannot jump to slide 2.');
  assert.equal(await page.locator('#fallback-viewer:not(.hidden)').count(), 0);
  assert.deepEqual(errors, []);
  await page.close();
});

test('the copy link button is a real, focusable button with an accessible name, and Bengali is translated', async () => {
  const { page } = await open('people.csv', '&lang=bn');
  await page.waitForSelector('.selected-cell');
  const info = await page.$eval('#global-tb-copylink', (el) => ({ tag: el.tagName, name: el.textContent, label: el.title, hidden: el.classList.contains('hidden'), tab: el.tabIndex }));
  assert.equal(info.tag, 'BUTTON');
  assert.equal(info.hidden, false);
  assert.equal(info.tab, 0);
  assert.equal(info.name, 'লিংক কপি করুন');
  await goTo(page, { row: 500, column: 1 });
  assert.match(await status(page), /শিটে/);
  await page.close();
});
