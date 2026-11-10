// The Convert button for tables: a CSV offers the table targets, the loss dialog comes first, then the Save request carries the exact
// result; a SQLite file lists one set of items per table and its CSV carries that table's rows.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { writeFile, mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from './helpers.mjs';

const require = createRequire(import.meta.url);
let env;
let dir;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'uv-convert-tables-'));
  process.env.UV_SAMPLES = dir;
  await writeFile(join(dir, 'people.csv'), 'id,name,big\n1,Ann,9007199254740993\n2,"Bob, Jr.",5\n');
  const initSqlJs = require('../../src/webview/libs/sql-wasm-browser.js');
  const SQL = await initSqlJs({ wasmBinary: await readFile(join(import.meta.dirname, '../../src/webview/libs/sqljs/sql-wasm-browser.wasm')) });
  const db = new SQL.Database();
  db.exec("CREATE TABLE pets (id INTEGER, kind TEXT); INSERT INTO pets VALUES (1, 'cat'), (2, 'dog'); CREATE TABLE toys (t TEXT);");
  await writeFile(join(dir, 'zoo.sqlite'), db.export());
  db.close();
  env = await start();
});
after(async () => { await env?.stop(); });

async function open(file) {
  const { page, errors } = await env.open(`file=${encodeURIComponent(file)}&csp=strict`);
  await page.waitForFunction(() => window.__sent && window.__sent.includes('rendered'), null, { timeout: 60000 });
  return { page, errors };
}
const labels = (page) => page.evaluate(() => { document.getElementById('global-tb-convert').click(); return Array.from(document.querySelectorAll('.uv-convert-menu [role="menuitem"]')).map((e) => e.textContent); });

async function convertWith(page, label) {
  const items = await labels(page);
  const at = items.indexOf(label);
  assert.ok(at >= 0, label + ' not in ' + items.join('|'));
  await page.evaluate(() => { window.__lastExport = null; });
  await page.click(`.uv-convert-menu [role="menuitem"]:nth-child(${at + 1})`);
}

test('a CSV converts to JSON: the loss dialog names the 64-bit change, then the Save request carries valid JSON', async () => {
  const { page, errors } = await open('people.csv');
  await convertWith(page, 'Convert to JSON, list of objects (.json)...');
  await page.waitForSelector('[role="dialog"].uv-cv-dialog');
  assert.equal(await page.evaluate(() => window.__lastExport), null);
  assert.match(await page.textContent('[role="dialog"].uv-cv-dialog'), /2\^53/);
  await page.click('.uv-cv-actions .tb-primary');
  await page.waitForFunction(() => window.__lastExport, null, { timeout: 5000 });
  const sent = await page.evaluate(() => ({ name: window.__lastExport.name, format: window.__lastExport.format, text: new TextDecoder().decode(new Uint8Array(window.__lastExport.bytes)) }));
  assert.deepEqual({ name: sent.name, format: sent.format }, { name: 'people.json', format: 'json' });
  assert.deepEqual(JSON.parse(sent.text), [{ id: 1, name: 'Ann', big: '9007199254740993' }, { id: 2, name: 'Bob, Jr.', big: 5 }]);
  assert.deepEqual(errors, []);
  await page.close();
});

test('a SQLite file lists each table and converts one to CSV with its rows', async () => {
  const { page, errors } = await open('zoo.sqlite');
  const items = await labels(page);
  assert.ok(items.includes('Convert to SQL dump of the whole database (.sql)...'), items.join('|'));
  assert.ok(items.includes('Convert to CSV of table "toys" (.csv)...'), items.join('|'));
  await page.keyboard.press('Escape');
  await convertWith(page, 'Convert to CSV of table "pets" (.csv)...');
  await page.waitForFunction(() => window.__lastExport || document.querySelector('[role="dialog"].uv-cv-dialog'), null, { timeout: 20000 });
  if (await page.$('[role="dialog"].uv-cv-dialog')) await page.click('.uv-cv-actions .tb-primary');
  await page.waitForFunction(() => window.__lastExport, null, { timeout: 5000 });
  const sent = await page.evaluate(() => ({ name: window.__lastExport.name, format: window.__lastExport.format, text: new TextDecoder().decode(new Uint8Array(window.__lastExport.bytes)) }));
  assert.deepEqual({ name: sent.name, format: sent.format }, { name: 'zoo.csv', format: 'csv' });
  assert.equal(sent.text, 'id,kind\r\n1,cat\r\n2,dog\r\n');
  assert.deepEqual(errors, []);
  await page.close();
});
