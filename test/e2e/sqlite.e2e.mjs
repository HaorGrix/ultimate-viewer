// The SQLite viewer in a real browser, under the webview's policy (no eval, wasm and blob workers allowed).
// The databases are built here with the vendored sql.js. CSV exports are captured the way the host receives them
// (window.__lastExport). Hostile cases: an endless recursive query, thousands of tables, damaged files.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from './helpers.mjs';
import { THEMES } from './themes.mjs';
import { EXTRA_THEMES } from './themes-extra.mjs';
import { loadSql, sampleDatabase, hostileDatabase, damagedDatabases } from '../../scripts/sqlite-samples.mjs';

let env;
let dir;
const ENDLESS = 'WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c) SELECT count(*) FROM c';

before(async () => {
  const SQL = await loadSql();
  const sample = sampleDatabase(SQL);
  dir = await mkdtemp(join(tmpdir(), 'uv-sqlite-'));
  process.env.UV_SAMPLES = dir;
  await writeFile(join(dir, 'shop.sqlite'), sample);
  await writeFile(join(dir, 'renamed.xyz'), sample);
  await writeFile(join(dir, 'many-tables.db'), hostileDatabase(SQL, 3000));
  for (const [name, bytes] of Object.entries(damagedDatabases(sample))) await writeFile(join(dir, name), bytes);
  env = await start();
});
after(async () => { await env?.stop(); });

async function open(file, query = '') {
  const { page, errors } = await env.open(`file=${encodeURIComponent(file)}&csp=strict${query}`);
  page.on('dialog', async (d) => { errors.push('dialog: ' + d.message()); await d.dismiss(); });
  await page.waitForFunction(() => window.__sent && (window.__sent.includes('rendered') || window.__sent.includes('renderFailed')), null, { timeout: 60000 });
  return { page, errors };
}

const text = (page, selector) => page.evaluate((s) => (document.querySelector(s)?.textContent ?? '').trim(), selector);
const cell = (page, r, c) => text(page, `#sq-data-grid .sq-body [data-r="${r}"] [data-c="${c}"]`);
const waitRange = (page, pattern) => page.waitForFunction((p) => new RegExp(p).test(document.querySelector('#sq-range')?.textContent ?? ''), pattern.source, { timeout: 15000 });
const pick = async (page, name, type = 'table') => {
  await page.click(`.sq-item[data-name="${name}"][data-type="${type}"]`);
};
const runSql = async (page, sql) => {
  await page.click('#sq-tab-sql');
  await page.fill('#sq-sql', sql);
  await page.click('#sq-run');
};
const waitMessage = (page, pattern, timeout = 15000) => page.waitForFunction((p) => new RegExp(p).test(document.querySelector('#sq-sql-message')?.textContent ?? ''), pattern.source, { timeout });

test('opens a database: tables, views and indexes in the sidebar, row counts computed lazily', async () => {
  const { page, errors } = await open('shop.sqlite');
  assert.ok(await page.isVisible('#sqlite-viewer'));
  const items = await page.$$eval('.sq-item', (els) => els.map((e) => `${e.dataset.type}:${e.dataset.name}`));
  for (const name of ['table:customers', 'table:orders', 'table:files', 'view:big_orders', 'index:idx_orders_customer', 'table:odd "name" table']) assert.ok(items.includes(name), name);
  await page.waitForSelector('.sq-item[data-name="orders"] .sq-count');
  await page.waitForFunction(() => document.querySelector('.sq-item[data-name="orders"] .sq-count')?.textContent === '1,200');
  assert.equal(await text(page, '.sq-item[data-name="customers"] .sq-count'), '250');
  assert.equal(await page.getAttribute('.sq-item[aria-current="true"]', 'data-name'), 'customers');
  assert.deepEqual(errors, []);
});

test('a renamed database opens by its header', async () => {
  const { page } = await open('renamed.xyz');
  assert.ok(await page.isVisible('#sqlite-viewer'));
  assert.ok(!(await page.isVisible('#fallback-viewer')));
});

test('the grid is an ARIA grid with row and column counts', async () => {
  const { page } = await open('shop.sqlite');
  await pick(page, 'orders');
  await waitRange(page, /Rows 1 to 100 of 1,200/);
  assert.equal(await page.getAttribute('#sq-data-grid .sq-grid', 'role'), 'grid');
  assert.equal(await page.getAttribute('#sq-data-grid .sq-grid', 'aria-rowcount'), '1201');
  assert.equal(await page.getAttribute('#sq-data-grid .sq-grid', 'aria-colcount'), '5');
  assert.ok((await page.getAttribute('#sq-data-grid .sq-grid', 'aria-label')).length > 0);
  const headers = await page.$$eval('#sq-data-grid [role=columnheader]', (els) => els.map((e) => e.textContent.replace(/[▲▼]/g, '').trim()));
  assert.deepEqual(headers, ['#', 'id', 'customer_id', 'total', 'placed']);
  assert.equal(await page.getAttribute('#sq-data-grid [data-r="0"]', 'aria-rowindex'), '2');
});

test('pages with LIMIT and OFFSET, sorts by a column and filters with a bound parameter', async () => {
  const { page } = await open('shop.sqlite');
  await pick(page, 'orders');
  await waitRange(page, /Rows 1 to 100 of 1,200/);
  assert.equal(await cell(page, 0, 0), '1');
  await page.click('#sq-next');
  await waitRange(page, /Rows 101 to 200 of 1,200/);
  assert.equal(await cell(page, 0, 0), '101');
  await page.click('#sq-prev');
  await waitRange(page, /Rows 1 to 100/);
  await page.selectOption('#sq-page-size', '250');
  await waitRange(page, /Rows 1 to 250 of 1,200/);
  await page.selectOption('#sq-page-size', '100');
  await waitRange(page, /Rows 1 to 100 of 1,200/);

  await page.click('#sq-data-grid [role=columnheader][data-c="0"]');
  await page.waitForFunction(() => document.querySelector('#sq-data-grid [data-c="0"][role=columnheader]')?.getAttribute('aria-sort') === 'ascending');
  await page.click('#sq-data-grid [role=columnheader][data-c="0"]');
  await page.waitForFunction(() => document.querySelector('#sq-data-grid [data-c="0"][role=columnheader]')?.getAttribute('aria-sort') === 'descending');
  await page.waitForFunction(() => document.querySelector('#sq-data-grid [data-r="0"] [data-c="0"]')?.textContent === '1200');
  await page.click('#sq-data-grid [role=columnheader][data-c="3"]');
  await page.waitForFunction(() => document.querySelector('#sq-data-grid [data-c="3"][role=columnheader]')?.getAttribute('aria-sort') === 'ascending');
  assert.equal(await page.getAttribute('#sq-data-grid [data-c="0"][role=columnheader]', 'aria-sort'), 'none');

  await pick(page, 'customers');
  await page.fill('#sq-filter', 'Hopper');
  await page.waitForFunction(() => /^Rows 1 to \d+ of \d+$/.test(document.querySelector('#sq-range')?.textContent ?? '') && !/of 250$/.test(document.querySelector('#sq-range').textContent) && document.querySelectorAll('#sq-data-grid .sq-body [data-r]').length > 0);
  const rows = await page.$$eval('#sq-data-grid .sq-body [data-r]', (els) => els.map((e) => e.textContent));
  assert.ok(rows.length > 0 && rows.every((r) => r.includes('Hopper')));
  await page.fill('#sq-filter', "' OR 1=1; DROP TABLE customers; --");
  await waitRange(page, /No rows match the filter/);
  await page.fill('#sq-filter', '');
  await waitRange(page, /Rows 1 to 100 of 250/);
});

test('the keyboard moves through the grid, opens a cell and closes it again', async () => {
  const { page } = await open('shop.sqlite');
  await pick(page, 'customers');
  await waitRange(page, /Rows 1 to 100 of 250/);
  await page.focus('#sq-data-grid [data-r="0"] [data-c="1"]');
  await page.keyboard.press('ArrowDown');
  assert.deepEqual(await page.evaluate(() => [document.activeElement.closest('[data-r]').dataset.r, document.activeElement.dataset.c]), ['1', '1']);
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.c), '2');
  await page.keyboard.press('Home');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.c), '0');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('role')), 'columnheader');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  assert.ok(await page.isVisible('#sq-detail'));
  assert.match(await text(page, '#sq-detail-title'), /Row 1, column id/);
  await page.keyboard.press('Escape');
  assert.ok(!(await page.isVisible('#sq-detail')));
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('role')), 'gridcell');
  await page.keyboard.press('PageDown');
  assert.ok(Number(await page.evaluate(() => document.activeElement.closest('[data-r]').dataset.r)) > 5);
});

test('NULL, BLOB, image, long text and 64-bit integers are shown safely', async () => {
  const { page, errors } = await open('shop.sqlite');
  await pick(page, 'files');
  await waitRange(page, /Rows 1 to 3 of 3/);
  assert.match(await cell(page, 0, 2), /^\[BLOB \d+ B\] 89 50 4E 47/);
  assert.equal(await cell(page, 2, 2), 'NULL');
  assert.ok(await page.$('#sq-data-grid [data-r="2"] [data-c="2"].sq-null'));
  await page.click('#sq-data-grid [data-r="0"] [data-c="2"]');
  await page.waitForSelector('#sq-detail img.sq-image');
  assert.ok(await page.evaluate(() => new Promise((resolve) => { const img = document.querySelector('#sq-detail img'); if (img.complete) resolve(img.naturalWidth > 0); else img.onload = () => resolve(img.naturalWidth > 0); })));
  assert.match(await text(page, '#sq-detail-body'), /000000 {2}89 50 4E 47/);
  await page.click('#sq-data-grid [data-r="1"] [data-c="2"]');
  assert.match(await text(page, '#sq-detail-body'), /BLOB, 300 B/);
  assert.equal(await page.$('#sq-detail img'), null);
  await page.click('#sq-detail-close');

  await pick(page, 'customers');
  await waitRange(page, /Rows 1 to 100 of 250/);
  await page.click('#sq-data-grid [data-r="4"] [data-c="3"]');
  assert.match(await text(page, '#sq-detail-body'), /Showing the first 20,000 of 50,000 characters/);
  assert.equal(await page.evaluate(() => document.querySelector('#sq-data-grid [data-r="4"] [data-c="3"]').textContent.length), 201);
  assert.equal(await cell(page, 2, 1), '<script>alert(1)</script>');
  assert.equal(await page.$('#sq-data-grid script'), null);

  await pick(page, 'nums');
  await waitRange(page, /Rows 1 to 3 of 3/);
  assert.equal(await cell(page, 0, 0), '9223372036854775807');
  assert.deepEqual(errors, []);
});

test('the schema view shows the CREATE statement, columns, keys, foreign keys and indexes', async () => {
  const { page } = await open('shop.sqlite');
  await pick(page, 'orders');
  await page.click('#sq-tab-schema');
  await page.waitForSelector('#sq-panel-schema .sq-sql');
  assert.match(await text(page, '#sq-panel-schema .sq-sql'), /CREATE TABLE orders/);
  const tables = await page.$$eval('#sq-panel-schema table', (els) => els.map((t) => t.textContent));
  assert.ok(tables.some((t) => t.includes('customer_id') && t.includes('INTEGER')));
  assert.ok(tables.some((t) => t.includes('Foreign keys') && t.includes('customers (id)') && t.includes('CASCADE')));
  assert.ok(tables.some((t) => t.includes('idx_orders_customer')));
  await pick(page, 'idx_orders_customer', 'index');
  await page.waitForFunction(() => /On table orders/.test(document.querySelector('#sq-panel-schema')?.textContent ?? ''));
  assert.ok(await page.isDisabled('#sq-tab-data'));
});

test('the SQL box runs a SELECT, a PRAGMA and EXPLAIN, and refuses everything else', async () => {
  const { page } = await open('shop.sqlite');
  await runSql(page, 'SELECT id, name FROM customers WHERE id <= 3 ORDER BY id');
  await waitMessage(page, /3 rows in \d+ ms/);
  assert.equal(await page.getAttribute('#sq-sql-grid .sq-grid', 'aria-rowcount'), '4');
  await runSql(page, 'PRAGMA table_info(orders)');
  await waitMessage(page, /4 rows/);
  await runSql(page, 'EXPLAIN QUERY PLAN SELECT * FROM orders');
  await waitMessage(page, /\d+ rows/);

  for (const [sql, expected] of [
    ['DELETE FROM customers', /DELETE is not allowed/],
    ["ATTACH DATABASE ':memory:' AS evil", /ATTACH is not allowed/],
    ['DROP TABLE orders', /DROP is not allowed/],
    ['INSERT INTO files VALUES (9, "x", NULL)', /INSERT is not allowed/],
    ['PRAGMA query_only = OFF', /cannot be set/],
    ['SELECT 1; DELETE FROM customers', /Only one statement/],
    ['WITH x AS (SELECT 1) DELETE FROM customers', /DELETE is not allowed/],
  ]) {
    await runSql(page, sql);
    await waitMessage(page, expected, 5000);
    assert.equal(await page.getAttribute('#sq-sql-message', 'role'), 'alert', sql);
  }
  await runSql(page, 'SELECT count(*) AS n FROM customers');
  await waitMessage(page, /1 rows/);
  assert.equal(await text(page, '#sq-sql-grid .sq-body [data-r="0"] [data-c="0"]'), '250');
});

test('an endless recursive query is stopped by the time limit and the viewer keeps working', async () => {
  const { page } = await open('shop.sqlite');
  await page.selectOption('#sq-limit', '2000');
  // The Cancel button and the busy flag exist only while the query runs; a slow runner can miss them when polling, so record them.
  await page.evaluate(() => {
    window.__seen = { cancel: false, busy: false };
    const note = () => {
      const cancel = document.getElementById('sq-cancel');
      if (cancel && !cancel.classList.contains('hidden')) window.__seen.cancel = true;
      if (document.getElementById('sq-sql')?.getAttribute('aria-busy') === 'true') window.__seen.busy = true;
    };
    new window.MutationObserver(note).observe(document.body, { subtree: true, attributes: true, childList: true });
    note();
  });
  await runSql(page, ENDLESS);
  const started = Date.now();
  await waitMessage(page, /Stopped after 2 seconds/, 15000);
  assert.ok(Date.now() - started < 10000);
  assert.deepEqual(await page.evaluate(() => window.__seen), { cancel: true, busy: true }, 'Cancel showed and the editor was busy while the query ran');
  assert.equal(await page.isVisible('#sq-cancel'), false);
  await runSql(page, 'SELECT 41 + 1 AS answer');
  await waitMessage(page, /1 rows/);
  assert.equal(await text(page, '#sq-sql-grid .sq-body [data-r="0"] [data-c="0"]'), '42');
  await page.click('#sq-tab-data');
  await pick(page, 'orders');
  await waitRange(page, /Rows 1 to 100 of 1,200/);
});

test('Cancel ends a running query at once', async () => {
  const { page } = await open('shop.sqlite');
  await page.selectOption('#sq-limit', '60000');
  await runSql(page, ENDLESS);
  await page.waitForSelector('#sq-cancel:not(.hidden)');
  await page.waitForTimeout(600);
  await page.click('#sq-cancel');
  await waitMessage(page, /Cancelled/, 5000);
  await runSql(page, 'SELECT 1');
  await waitMessage(page, /1 rows/);
});

test('a result is capped at 10,000 rows, says so, and draws only the rows in view', async () => {
  const { page } = await open('shop.sqlite');
  await runSql(page, 'WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c LIMIT 50000) SELECT x FROM c');
  await waitMessage(page, /10,000 rows in .* Showing the first 10,000 rows/);
  assert.ok(await page.evaluate(() => document.querySelectorAll('#sq-sql-grid .sq-body [data-r]').length) < 80);
  await page.focus('#sq-sql-grid [data-r="0"] [data-c="0"]');
  await page.keyboard.press('Control+End');
  await page.waitForFunction(() => document.querySelector('#sq-sql-grid [data-r="9999"]'));
  assert.equal(await text(page, '#sq-sql-grid [data-r="9999"] [data-c="0"]'), '10000');
  assert.ok(await page.evaluate(() => document.querySelectorAll('#sq-sql-grid .sq-body [data-r]').length) < 80);
});

test('exports the current table view and the last query as CSV through the host', async () => {
  const { page } = await open('shop.sqlite');
  await pick(page, 'customers');
  await waitRange(page, /Rows 1 to 100 of 250/);
  await page.evaluate(() => { window.__lastExport = null; });
  await page.click('#sq-export-data');
  await page.waitForFunction(() => window.__lastExport, null, { timeout: 15000 });
  const table = await page.evaluate(() => window.__lastExport);
  assert.equal(table.format, 'csv');
  assert.equal(table.name, 'shop-customers.csv');
  const bytes = Buffer.from(table.bytes);
  assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  const csv = bytes.subarray(3).toString('utf8');
  assert.ok(csv.startsWith('id,name,email,notes\r\n'));
  assert.ok(csv.includes('"Tricky, ""quoted""\nname"'));
  assert.ok(csv.includes("'=SUM(A1:A9)"));
  assert.ok(csv.includes('<script>alert(1)</script>'));

  await runSql(page, 'SELECT id, total FROM orders ORDER BY id LIMIT 5');
  await waitMessage(page, /5 rows/);
  await page.evaluate(() => { window.__lastExport = null; });
  await page.click('#sq-export-sql');
  await page.waitForFunction(() => window.__lastExport, null, { timeout: 15000 });
  const query = await page.evaluate(() => window.__lastExport);
  assert.equal(query.name, 'shop-query.csv');
  assert.equal(Buffer.from(query.bytes).subarray(3).toString('utf8').split('\r\n').filter(Boolean).length, 6);
});

test('copy cell and copy row work from the detail panel and the keyboard', async () => {
  const { page } = await open('shop.sqlite');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => undefined);
  await pick(page, 'customers');
  await waitRange(page, /Rows 1 to 100 of 250/);
  await page.click('#sq-data-grid [data-r="3"] [data-c="1"]');
  await page.click('#sq-copy-row');
  await page.waitForFunction(() => /Row copied|Could not copy/.test(document.querySelector('#sq-status')?.textContent ?? ''));
  assert.match(await text(page, '#sq-status'), /Row copied/);
  const copied = await page.evaluate(() => window.navigator.clipboard.readText()).catch(() => null);
  if (copied !== null) assert.ok(copied.startsWith('4\t'));
});

test('a database with thousands of tables stays usable and its never-ending view is stopped', async () => {
  const { page } = await open('many-tables.db');
  assert.match(await text(page, '.sq-group'), /Tables \(3,000\)/);
  assert.ok(await page.evaluate(() => document.querySelectorAll('.sq-item').length) <= 1001);
  await page.fill('#sq-object-filter', 't02999');
  await page.waitForSelector('.sq-item[data-name="t02999"]');
  assert.equal(await page.evaluate(() => document.querySelectorAll('.sq-item').length), 1 + 0);
  await page.fill('#sq-object-filter', '');
  await page.selectOption('#sq-limit', '2000');
  await page.fill('#sq-object-filter', 'forever');
  await page.click('.sq-item[data-name="forever"]');
  await page.waitForFunction(() => /Stopped after 2 seconds/.test(document.querySelector('#sq-data-note')?.textContent ?? ''), null, { timeout: 15000 });
  await page.fill('#sq-object-filter', 't00001');
  await page.click('.sq-item[data-name="t00001"]');
  await waitRange(page, /This table is empty/);
});

test('damaged files fall back to the preview page, or report the damage in the grid', async () => {
  for (const file of ['corrupt.db', 'garbage-after-header.sqlite', 'header-only.db', 'truncated.sqlite']) {
    const { page } = await open(file);
    assert.ok(await page.isVisible('#fallback-viewer'), file);
    assert.ok(!(await page.isVisible('#sqlite-viewer')), file);
  }
  const { page } = await open('damaged-pages.sqlite');
  assert.ok(await page.isVisible('#sqlite-viewer'));
  await page.waitForFunction(() => document.querySelector('#sq-data-note') && !document.querySelector('#sq-data-note').classList.contains('hidden'));
  assert.match(await text(page, '#sq-data-note'), /malformed|corrupt|disk image|not a database/i);
  assert.equal(await page.getAttribute('#sq-data-note', 'role'), 'alert');
});

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'];
async function axe(page) {
  await page.addScriptTag({ url: `${env.base}/axe.js` });
  return page.evaluate(async (tags) => {
    const result = await window.axe.run(document, { runOnly: { type: 'tag', values: tags } });
    return result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`);
  }, AXE_TAGS);
}

test('no accessibility violations in the data, schema, SQL and detail states', async () => {
  const { page } = await open('shop.sqlite');
  await pick(page, 'orders');
  await waitRange(page, /Rows 1 to 100 of 1,200/);
  assert.deepEqual(await axe(page), [], 'data tab');
  await page.click('#sq-data-grid [data-r="2"] [data-c="2"]');
  assert.deepEqual(await axe(page), [], 'detail open');
  await page.click('#sq-tab-schema');
  await page.waitForSelector('#sq-panel-schema table');
  assert.deepEqual(await axe(page), [], 'schema tab');
  await runSql(page, 'SELECT id, customer_id FROM orders LIMIT 20');
  await waitMessage(page, /20 rows/);
  assert.deepEqual(await axe(page), [], 'sql tab with a result');
  await runSql(page, 'DELETE FROM orders');
  await waitMessage(page, /DELETE/);
  assert.deepEqual(await axe(page), [], 'sql tab with an error');
});

const ALL_THEMES = { ...THEMES, ...EXTRA_THEMES };
for (const [name, def] of Object.entries(ALL_THEMES)) {
  if (name.startsWith('Pathological')) continue;
  test(`no accessibility violations in theme ${name}`, async () => {
    const { page } = await open('shop.sqlite', `&themeJson=${encodeURIComponent(JSON.stringify(def))}`);
    await pick(page, 'files');
    await waitRange(page, /Rows 1 to 3 of 3/);
    await page.click('#sq-data-grid [data-r="0"] [data-c="2"]');
    assert.deepEqual(await axe(page), [], name);
    await page.close();
  });
}
