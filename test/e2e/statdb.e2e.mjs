// Statistics and database file viewer in a real browser: table, windowed cells, tabs, value labels, honest errors.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as F from '../helpers/statFixtures.js';

const dir = mkdtempSync(join(tmpdir(), 'uv-statdb-'));
const files = {
  'survey.sav': F.savBytes(true), 'test.dta': F.dta118Bytes(), 'frame.rds': F.rdsGzip(), 'file.orc': F.orcBytes(),
  'broken.dta': F.dta114Bytes().subarray(0, 50), 'big.duckdb': F.duckBytes(),
};
for (const [name, data] of Object.entries(files)) writeFileSync(join(dir, name), data);
process.env.UV_SAMPLES = dir;

const { start } = await import('./helpers.mjs');
let env;
before(async () => { env = await start(); });
after(async () => { await env?.stop(); });

const visiblePane = (page) => page.evaluate(() => [...document.querySelectorAll('.viewer-pane')].filter((p) => !p.classList.contains('hidden')).map((p) => p.id).join('+'));

test('SPSS: details, labelled data cells and the variable and value label tabs', async () => {
  const { page, errors } = await env.open(`file=${encodeURIComponent('survey.sav')}`);
  await page.waitForSelector('.stat-grid');
  assert.equal(await visiblePane(page), 'statdb-viewer');
  assert.match(await page.textContent('.stat-dl'), /bytecode/);
  const cells = await page.$$eval('.stat-body .stat-row .stat-cell', (els) => els.map((e) => e.textContent));
  assert.ok(cells.includes('25'), 'first row shows 25');
  assert.ok(cells.includes('30 (Adult)'), 'value label is shown beside the value');
  await page.click('.stat-tab:nth-child(2)');
  assert.match(await page.textContent('.stat-grid'), /Age in years/);
  await page.click('.stat-tab:nth-child(3)');
  assert.match(await page.textContent('.stat-grid'), /Adult/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('Stata and R open in the same pane; ORC lists its schema', async () => {
  for (const [name, expected] of [['test.dta', /Unit price/], ['frame.rds', /grp/], ['file.orc', /bigint/]]) {
    const { page, errors } = await env.open(`file=${encodeURIComponent(name)}`);
    await page.waitForSelector('.stat-grid');
    assert.match(await page.textContent('.stat-grid'), expected, name);
    assert.deepEqual(errors, [], name);
    await page.close();
  }
});

test('a damaged file shows a plain sentence, and a DuckDB file says its tables are not decoded', async () => {
  const bad = await env.open(`file=${encodeURIComponent('broken.dta')}`);
  await bad.page.waitForSelector('.stat-error');
  assert.match(await bad.page.textContent('.stat-error'), /could not be read/);
  await bad.page.close();
  const duck = await env.open(`file=${encodeURIComponent('big.duckdb')}`);
  await duck.page.waitForSelector('.stat-notes');
  assert.match(await duck.page.textContent('.stat-notes'), /not decoded/);
  await duck.page.close();
});
