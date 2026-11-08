// Columnar data viewer in a real browser: Parquet, Arrow, Feather and Avro open with their schema, a windowed grid
// (a million rows with a small DOM), nested values, exact 64-bit integers, export, keyboard and screen reader
// semantics, and damaged or hostile files that stop with a message.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from './helpers.mjs';
import { THEMES } from './themes.mjs';
import { parquetBytes, arrowBytes, avroBytes, bigParquetBytes, hostile } from '../../scripts/data-samples.mjs';

let env;
let dir;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'uv-data-'));
  process.env.UV_SAMPLES = dir;
  const put = (name, bytes) => writeFile(join(dir, name), bytes);
  await put('sample.parquet', parquetBytes(50));
  await put('sample.arrow', arrowBytes('file', 50));
  await put('sample.feather', arrowBytes('file', 50));
  await put('sample.arrows', arrowBytes('stream', 50));
  await put('sample.avro', await avroBytes('null', 50));
  await put('deflate.avro', await avroBytes('deflate', 50));
  await put('snappy.avro', await avroBytes('snappy', 50));
  await put('million.parquet', bigParquetBytes(1000000));
  await put('billions.parquet', hostile.parquetBillions());
  await put('billion-columns.parquet', hostile.parquetBillionColumns());
  await put('deep.parquet', hostile.parquetDeepSchema());
  await put('range.parquet', hostile.parquetBadRange());
  await put('bomb.parquet', hostile.parquetBomb());
  await put('badmagic.parquet', hostile.parquetBadMagic());
  await put('truncated.parquet', hostile.parquetTruncated());
  await put('badmagic.arrow', hostile.arrowBadMagic());
  await put('truncated.arrow', hostile.arrowTruncated());
  await put('badmagic.avro', await hostile.avroBadMagic());
  await put('truncated.avro', await hostile.avroTruncated());
  await put('bomb.avro', hostile.avroDeflateBomb());
  await put('deep.avro', hostile.avroDeepSchema());
  env = await start();
});
after(async () => { await env?.stop(); });

async function open(file, query = '') {
  const { page, errors } = await env.open(`file=${file}${query}`);
  await page.waitForSelector('#data-viewer:not(.hidden) .dv-scroller, #data-viewer:not(.hidden) .dv-error', { timeout: 30000 });
  return { page, errors };
}

/** Text of a cell in the grid: rowIndex is the 1-based data row, col the 0-based column. */
const cell = (page, row, col) => page.evaluate(([r, c]) => {
  const rowEl = document.querySelector(`.dv-row[aria-rowindex="${r + 1}"]`);
  return rowEl ? rowEl.children[c + 1].textContent : null;
}, [row, col]);

async function settled(page, row = 1, col = 0) {
  await page.waitForFunction(([r, c]) => {
    const rowEl = document.querySelector(`.dv-row[aria-rowindex="${r + 1}"]`);
    return rowEl && rowEl.children[c + 1].textContent !== '…' && !rowEl.children[c + 1].hasAttribute('aria-busy');
  }, [row, col], { timeout: 30000 });
}

const FORMATS = [
  ['sample.parquet', /INT64/, 'Parquet'],
  ['sample.arrow', /Int64/, 'Arrow IPC file'],
  ['sample.feather', /Int64/, 'Arrow IPC file'],
  ['sample.arrows', /Int64/, 'Arrow IPC stream'],
  ['sample.avro', /long/, 'Avro'],
  ['deflate.avro', /long/, 'Avro'],
  ['snappy.avro', /long/, 'Avro'],
];

for (const [file, typePattern, formatName] of FORMATS) {
  test(`${file}: schema, first and last rows, a 64-bit value, a nested value, null and NaN`, async () => {
    const { page, errors } = await open(file);
    await settled(page);
    assert.match(await page.textContent('.dv-summary'), /50 rows, 11 columns|50 rows, 13 columns/);
    // 2^53 + 1 survives to the screen
    assert.equal(await cell(page, 1, 0), '9007199254740993');
    // second row: NaN, nested list and struct, binary
    assert.equal(await cell(page, 2, 2), 'NaN');
    assert.ok(await page.$('.dv-row[aria-rowindex="3"] .dv-k-nan'));
    assert.match(await cell(page, 2, 8), /^<5 bytes> 01 01 02 03 FF/);
    // null is shown as its own marker, not as the text "null" in a string cell
    assert.ok(await page.$('.dv-row[aria-rowindex="2"] .dv-null'));
    assert.equal(await page.$eval('.dv-row[aria-rowindex="2"] .dv-null', (e) => e.parentElement.getAttribute('aria-label')), 'null');
    // schema panel
    await page.click('button[aria-controls="dv-schema"]');
    const panel = await page.textContent('#dv-schema');
    assert.match(panel, typePattern);
    assert.match(panel, new RegExp(formatName));
    assert.equal(await page.getAttribute('button[aria-controls="dv-schema"]', 'aria-expanded'), 'true');
    // last row by keyboard
    await page.focus('.dv-scroller');
    await page.keyboard.press('Control+End');
    await settled(page, 50);
    assert.equal(await cell(page, 50, 0), '50');
    assert.equal(await page.getAttribute('.dv-scroller', 'aria-rowcount'), '51');
    // nested value in the detail tree
    await page.keyboard.press('Control+Home');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await page.waitForSelector('#dv-detail .dv-tree');
    const detail = await page.textContent('#dv-detail');
    assert.match(detail, /Row 2/);
    assert.match(detail, /person/);
    assert.match(detail, /tags/);
    await page.click('#dv-detail summary:has-text("person")');
    assert.match(await page.textContent('#dv-detail'), /pname: .*Person 1/s);
    assert.deepEqual(errors, []);
    await page.close();
  });
}

test('a million rows: windowed grid with a small DOM, scaled scrolling reaches the last row', async () => {
  const { page, errors } = await open('million.parquet');
  await settled(page);
  assert.match(await page.textContent('.dv-summary'), /1,000,000 rows, 2 columns/);
  assert.equal(await page.getAttribute('.dv-scroller', 'aria-rowcount'), '1000001');
  const dom = () => page.evaluate(() => ({ rows: [...document.querySelectorAll('.dv-row')].filter((r) => r.style.display !== 'none').length, all: document.querySelectorAll('#data-viewer *').length, height: document.querySelector('.dv-spacer').getBoundingClientRect().height }));
  const first = await dom();
  assert.ok(first.rows < 80, `rows in the DOM: ${first.rows}`);
  assert.ok(first.all < 1500, `elements in the pane: ${first.all}`);
  assert.ok(first.height <= 10000100, `scroll height ${first.height} is capped`);
  await page.evaluate(() => { const s = document.querySelector('.dv-scroller'); s.scrollTop = s.scrollHeight; });
  await page.waitForSelector('.dv-row[aria-rowindex="1000001"]');
  await settled(page, 1000000);
  assert.equal(await cell(page, 1000000, 0), String(999999 * 3));
  await page.evaluate(() => { const s = document.querySelector('.dv-scroller'); s.scrollTop = (s.scrollHeight - s.clientHeight) / 2; });
  await page.waitForFunction(() => {
    const first = document.querySelector('.dv-row:not([style*="display: none"])');
    return first && Math.abs(Number(first.getAttribute('aria-rowindex')) - 2 - 500000) < 1500;
  });
  const mid = await page.evaluate(() => Number(document.querySelector('.dv-row:not([style*="display: none"])').getAttribute('aria-rowindex')) - 2);
  assert.ok(Math.abs(mid - 500000) < 1500, `middle of the scroll bar shows row ${mid}`);
  const after = await dom();
  assert.ok(after.rows < 80 && after.all < 1500);
  // go to a row
  await page.fill('input[aria-label="Go to row"]', '123456');
  await page.press('input[aria-label="Go to row"]', 'Enter');
  await settled(page, 123456);
  assert.equal(await cell(page, 123456, 0), String(123455 * 3));
  // sorting and filtering are off for a file this size, and the page says why
  assert.equal(await page.$('.dv-sort'), null);
  assert.equal(await page.$('#data-viewer input[type=search]'), null);
  assert.match(await page.textContent('.dv-notice'), /off for files over 100,000 rows/);
  // One export is limited to 100,000 rows, and the page says so.
  await page.fill('input[aria-label^="Rows to export"]', '1-200000');
  await page.click('button:text-is("Export CSV")');
  await page.waitForFunction(() => /at most 100,000/.test(document.querySelector('.dv-live').textContent));
  assert.deepEqual(errors, []);
  await page.close();
});

test('a small file sorts and filters on all of its rows', async () => {
  const { page } = await open('sample.parquet');
  await settled(page);
  await page.click('.dv-sort:text-is("id")');
  await page.waitForFunction(() => document.querySelector('.dv-head[aria-sort="ascending"]'));
  await settled(page);
  assert.equal(await cell(page, 1, 0), '2');
  await page.click('.dv-sort:text-is("id")');
  await page.waitForFunction(() => document.querySelector('.dv-head[aria-sort="descending"]'));
  await settled(page);
  assert.equal(await cell(page, 1, 0), '9007199254740993');
  await page.fill('#data-viewer input[type=search]', 'person 7');
  await page.waitForFunction(() => document.querySelector('.dv-summary').textContent.startsWith('1 rows') || document.querySelector('.dv-summary').textContent.startsWith('1,'));
  await settled(page);
  assert.match(await cell(page, 1, 1), /./);
  assert.match(await page.textContent('.dv-status'), /filtered from 50/);
  await page.close();
});

test('copy and export: a row range goes to the host as CSV and JSON with exact values', async () => {
  const { page } = await open('sample.avro');
  await settled(page);
  await page.fill('input[aria-label^="Rows to export"]', '1-3');
  await page.click('button:text-is("Export CSV")');
  await page.waitForFunction(() => window.__lastExport);
  const csv = await page.evaluate(() => ({ ...window.__lastExport, text: new TextDecoder().decode(new Uint8Array(window.__lastExport.bytes)) }));
  assert.equal(csv.format, 'csv');
  assert.match(csv.name, /^sample-rows-1-3\.csv$/);
  assert.match(csv.text, /9007199254740993/);
  assert.equal(csv.text.trim().split('\r\n').length, 4);
  await page.evaluate(() => { window.__lastExport = null; });
  await page.click('button:text-is("Export JSON")');
  await page.waitForFunction(() => window.__lastExport);
  const json = await page.evaluate(() => new TextDecoder().decode(new Uint8Array(window.__lastExport.bytes)));
  assert.match(json, /"id": 9007199254740993/);
  assert.equal(JSON.parse(json.replace(/9007199254740993/, '1')).length, 3);
  // A range past the end is clamped to the rows the file has.
  await page.evaluate(() => { window.__lastExport = null; });
  await page.fill('input[aria-label^="Rows to export"]', '1-999999');
  await page.click('button:text-is("Export CSV")');
  await page.waitForFunction(() => window.__lastExport);
  assert.equal(await page.evaluate(() => window.__lastExport.name), 'sample-rows-1-50.csv');
  await page.close();
});

test('keyboard and screen reader semantics: grid roles, row and column counts, active cell', async () => {
  const { page } = await open('sample.parquet');
  await settled(page);
  assert.equal(await page.getAttribute('.dv-scroller', 'role'), 'grid');
  assert.equal(await page.getAttribute('.dv-scroller', 'aria-rowcount'), '51');
  assert.equal(await page.getAttribute('.dv-scroller', 'aria-colcount'), '12');
  assert.equal(await page.getAttribute('.dv-header', 'aria-rowindex'), '1');
  assert.equal(await page.$$eval('.dv-header [role=columnheader]', (e) => e.length), 12);
  assert.equal(await page.getAttribute('.dv-row[aria-rowindex="2"]', 'role'), 'row');
  await page.focus('.dv-scroller');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  const active = await page.evaluate(() => { const a = document.getElementById(document.querySelector('.dv-scroller').getAttribute('aria-activedescendant')); return { role: a.getAttribute('role'), row: a.parentElement.getAttribute('aria-rowindex'), col: a.getAttribute('aria-colindex'), selected: a.getAttribute('aria-selected') }; });
  assert.deepEqual(active, { role: 'gridcell', row: '3', col: '3', selected: 'true' });
  await page.keyboard.press('PageDown');
  await page.waitForFunction(() => Number(document.getElementById(document.querySelector('.dv-scroller').getAttribute('aria-activedescendant')).parentElement.getAttribute('aria-rowindex')) > 10);
  await page.close();
});

test('long text is cut in the grid and can be read in full from the detail view', async () => {
  const { page } = await open('sample.parquet');
  await settled(page, 6, 1);
  const cut = await page.evaluate(() => { const c = document.querySelector('.dv-row[aria-rowindex="7"]').children[2]; return { text: c.textContent, cls: c.className, title: c.title }; });
  assert.ok(cut.cls.includes('dv-cut'), cut.cls);
  assert.ok(cut.text.length <= 170);
  assert.match(cut.title, /characters/);
  await page.click('.dv-row[aria-rowindex="7"] [aria-colindex="3"]');
  await page.waitForSelector('#dv-detail .dv-tree');
  const length = await page.evaluate(() => [...document.querySelectorAll('#dv-detail .dv-value')][1].textContent.length);
  assert.ok(length > 390, `detail shows ${length} characters`);
  await page.close();
});

test('column visibility: hiding a column removes it from the grid and the column count', async () => {
  const { page } = await open('sample.parquet');
  await settled(page);
  await page.click('button[aria-controls="dv-columns-menu"]');
  await page.uncheck('#dv-col-1');
  await settled(page);
  assert.equal(await page.getAttribute('.dv-scroller', 'aria-colcount'), '11');
  assert.equal(await page.$$eval('.dv-header [role=columnheader]', (e) => e.length), 11);
  assert.ok(!(await page.textContent('.dv-header')).includes('name'));
  await page.close();
});

const HOSTILE = [
  ['badmagic.parquet', /not a Parquet file/],
  ['truncated.parquet', /truncated or damaged/],
  ['billions.parquet', /more than 10,000,000,000 rows/],
  ['billion-columns.parquet', /child counts|limit/],
  ['deep.parquet', /nested more than 32 levels/],
  ['range.parquet', /outside the file/],
  ['badmagic.arrow', /./],
  ['truncated.arrow', /./],
  ['badmagic.avro', /not an Avro file/],
  ['deep.avro', /nested more than 32 levels/],
];

for (const [file, message] of HOSTILE) {
  test(`${file}: stops with a message and keeps the page usable`, async () => {
    const { page, errors } = await open(file);
    await page.waitForSelector('#data-viewer .dv-error');
    assert.equal(await page.getAttribute('#data-viewer .dv-error', 'role'), 'alert');
    assert.match(await page.textContent('#data-viewer .dv-error'), message);
    assert.equal(await page.$('.dv-scroller'), null);
    assert.deepEqual(errors, []);
    await page.close();
  });
}

test('a Parquet page that claims 2 GiB when decompressed is refused when read', async () => {
  const { page } = await open('bomb.parquet');
  await page.waitForFunction(() => /page limit|decompressed/.test(document.querySelector('.dv-status').textContent), null, { timeout: 30000 });
  await page.close();
});

test('a deflate Avro block that inflates past the cap is refused when read', async () => {
  const { page } = await open('bomb.avro');
  await page.waitForFunction(() => /size limit|inflated/.test(document.querySelector('.dv-status').textContent), null, { timeout: 60000 });
  await page.close();
});

test('a truncated Avro file shows its complete blocks and says it is cut short', async () => {
  const { page } = await open('truncated.avro');
  await settled(page);
  assert.match(await page.textContent('.dv-notice'), /cut short/);
  assert.equal(await cell(page, 1, 0), '9007199254740993');
  await page.close();
});

test('Bengali labels', async () => {
  const { page } = await open('sample.parquet', '&lang=bn');
  await settled(page);
  assert.equal(await page.textContent('button[aria-controls="dv-columns-menu"]'), 'কলামসমূহ');
  assert.equal(await page.textContent('button[aria-controls="dv-schema"]'), 'স্কিমা');
  await page.close();
});

for (const name of ['Dark+', 'Light+', 'High Contrast']) {
  test(`${name}: no accessibility violations with the schema panel and the detail view open`, async () => {
    const theme = encodeURIComponent(JSON.stringify(THEMES[name]));
    const { page, errors } = await open('sample.parquet', `&themeJson=${theme}`);
    await settled(page);
    await page.click('button[aria-controls="dv-schema"]');
    await page.focus('.dv-scroller');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await page.waitForSelector('#dv-detail .dv-tree');
    await page.addScriptTag({ url: `${env.base}/axe.js` });
    const violations = await page.evaluate(async () => {
      const r = await window.axe.run(document.getElementById('data-viewer'));
      return r.violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(' ')} ${n.any[0]?.message ?? ''}`));
    });
    assert.deepEqual(violations, []);
    assert.deepEqual(errors, []);
    await page.close();
  });
}
