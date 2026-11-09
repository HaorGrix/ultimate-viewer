// SQLite Info tab (page and encoding settings, integrity check), JSON in the cell detail, and the .gpkg and .sdb names.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from './helpers.mjs';
import { loadSql, sampleDatabase } from '../../scripts/sqlite-samples.mjs';

let env;

before(async () => {
  const SQL = await loadSql();
  const dir = await mkdtemp(join(tmpdir(), 'uv-sqlite-info-'));
  process.env.UV_SAMPLES = dir;
  const db = new SQL.Database();
  db.run(`PRAGMA user_version = 7; PRAGMA application_id = 1196444487; CREATE TABLE docs (id INTEGER PRIMARY KEY, body TEXT);`);
  db.run('INSERT INTO docs (body) VALUES (?), (?), (?)', ['{"name":"Ann","tags":["a","b"]}', '{not json', 'plain text']);
  const bytes = db.export();
  db.close();
  await writeFile(join(dir, 'maps.gpkg'), bytes);
  await writeFile(join(dir, 'survey.sdb'), bytes);
  await writeFile(join(dir, 'shop.sqlite'), sampleDatabase(SQL));
  env = await start();
});
after(async () => { await env?.stop(); });

async function open(file) {
  const { page, errors } = await env.open(`file=${encodeURIComponent(file)}&csp=strict`);
  await page.waitForFunction(() => window.__sent && (window.__sent.includes('rendered') || window.__sent.includes('renderFailed')), null, { timeout: 60000 });
  return { page, errors };
}

const rowValue = (page, label) => page.locator('#sq-info tbody tr', { has: page.locator(`td:text-is("${label}")`) }).locator("td").nth(1).textContent();

test('the Info tab shows page size, encoding, versions and journal mode', async () => {
  const { page, errors } = await open('maps.gpkg');
  assert.ok(await page.isVisible('#sqlite-viewer'), 'a .gpkg file opens as a database');
  await page.click('#sq-tab-info');
  await page.waitForSelector('#sq-info table');
  assert.equal(await rowValue(page, 'Page size'), '4096 bytes');
  assert.equal(await rowValue(page, 'Text encoding'), 'UTF-8');
  assert.equal(await rowValue(page, 'User version'), '7');
  assert.match(await rowValue(page, 'Application ID'), /0x47504B47, GeoPackage \(GPKG\)/);
  assert.match(await rowValue(page, 'Journal mode'), /\w+/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('the integrity check reports a healthy database', async () => {
  const { page } = await open('survey.sdb');
  assert.ok(await page.isVisible('#sqlite-viewer'), 'a .sdb file opens as a database');
  await page.click('#sq-tab-info');
  await page.click('#sq-integrity');
  await page.waitForFunction(() => /no problems/.test(document.querySelector('.sq-integrity')?.textContent ?? ''));
  await page.close();
});

test('the cell detail shows JSON formatted, can show the raw text, and leaves other text alone', async () => {
  const { page } = await open('maps.gpkg');
  await page.click('.sq-item[data-name="docs"][data-type="table"]');
  await page.waitForSelector('#sq-data-grid .sq-body [data-r="0"] [data-c="1"]');
  await page.click('#sq-data-grid .sq-body [data-r="0"] [data-c="1"]');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#sq-json-toggle');
  assert.equal(await page.textContent('#sq-detail-body pre'), JSON.stringify({ name: 'Ann', tags: ['a', 'b'] }, null, 2));
  await page.click('#sq-json-toggle');
  assert.equal(await page.textContent('#sq-detail-body pre'), '{"name":"Ann","tags":["a","b"]}');
  await page.click('#sq-detail-close');
  await page.click('#sq-data-grid .sq-body [data-r="1"] [data-c="1"]');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#sq-detail-body pre');
  assert.equal(await page.locator('#sq-json-toggle').count(), 0, 'text that is not valid JSON has no toggle');
  assert.equal(await page.textContent('#sq-detail-body pre'), '{not json');
  await page.close();
});
