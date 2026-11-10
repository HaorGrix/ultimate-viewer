// SQLite row editor in Chrome: edit a cell, review the statements, apply, then save; a view is refused with the reason.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from './helpers.mjs';
import { loadSql } from '../../scripts/sqlite-samples.mjs';

let env;
let folder;
let SQL;

before(async () => {
  SQL = await loadSql();
  folder = mkdtempSync(join(tmpdir(), 'uv-sqlite-edit-'));
  process.env.UV_SAMPLES = folder;
  const db = new SQL.Database();
  db.run('CREATE TABLE people (id INTEGER PRIMARY KEY, name TEXT NOT NULL)');
  db.run("INSERT INTO people (name) VALUES ('Ada'), ('Grace')");
  db.run('CREATE VIEW people_view AS SELECT * FROM people');
  writeFileSync(join(folder, 'people.db'), Buffer.from(db.export()));
  db.close();
  env = await start();
});
after(async () => {
  await env?.stop();
  for (const name of readdirSync(folder)) unlinkSync(join(folder, name));
  rmdirSync(folder);
});

const savedDb = async (page) => {
  await page.evaluate(() => { window.__lastSave = null; window.dispatchEvent(new window.MessageEvent('message', { data: { type: 'requestSave' } })); });
  await page.waitForFunction(() => window.__lastSave, null, { timeout: 10000 });
  const db = new SQL.Database(new Uint8Array(await page.evaluate(() => window.__lastSave)));
  const names = db.exec('SELECT name FROM people ORDER BY id')[0].values.map((r) => r[0]);
  db.close();
  return names;
};

async function openEditing() {
  const { page, errors } = await env.open('file=people.db', { width: 1280, height: 800 });
  await page.waitForSelector('#sq-data-grid .sq-cell:text-is("Ada")', { timeout: 60000 });
  await page.click('#global-tb-edit');
  await page.waitForSelector('#sq-edit .sq-edit-bar');
  return { page, errors };
}

test('edit a cell, review the statement, apply, and the saved database has the new value', async () => {
  const { page, errors } = await openEditing();
  await page.click('#sq-data-grid .sq-cell:text-is("Ada")');
  await page.click('#sq-edit button:has-text("Edit cell")');
  await page.fill('#sq-edit .sq-edit-form input[type=text]', "Ada'; DROP TABLE people; --");
  await page.click('#sq-edit .sq-edit-form button[type=submit]');
  await page.click('#sq-edit button:has-text("Review and apply")');
  const sql = await page.textContent('#sq-edit .sq-edit-sql');
  assert.match(sql, /UPDATE "people" SET "name" = 'Ada''; DROP TABLE people; --' WHERE rowid = 1;/);
  assert.deepEqual(await savedDb(page), ['Ada', 'Grace'], 'nothing is written before Apply');
  await page.click('#sq-edit button:has-text("Apply changes")');
  await page.waitForSelector('#sq-data-grid .sq-cell:text-is("Ada\'; DROP TABLE people; --")');
  assert.deepEqual(await savedDb(page), ["Ada'; DROP TABLE people; --", 'Grace']);
  assert.deepEqual(errors, []);
});

test('insert and delete rows, and Discard drops the pending changes', async () => {
  const { page } = await openEditing();
  await page.click('#sq-edit button:has-text("Insert row")');
  await page.locator('#sq-edit .sq-edit-form select').nth(1).selectOption('text');
  await page.locator('#sq-edit .sq-edit-form input[type=text]').nth(1).fill('Linus');
  await page.click('#sq-edit .sq-edit-form button[type=submit]');
  await page.click('#sq-data-grid .sq-cell:text-is("Grace")');
  await page.click('#sq-edit button:has-text("Delete row")');
  await page.click('#sq-edit button:has-text("Discard")');
  assert.deepEqual(await savedDb(page), ['Ada', 'Grace']);
  await page.click('#sq-edit button:has-text("Insert row")');
  await page.locator('#sq-edit .sq-edit-form select').nth(1).selectOption('text');
  await page.locator('#sq-edit .sq-edit-form input[type=text]').nth(1).fill('Linus');
  await page.click('#sq-edit .sq-edit-form button[type=submit]');
  await page.click('#sq-data-grid .sq-cell:text-is("Grace")');
  await page.click('#sq-edit button:has-text("Delete row")');
  await page.click('#sq-edit button:has-text("Review and apply")');
  await page.click('#sq-edit button:has-text("Apply changes")');
  await page.waitForSelector('#sq-data-grid .sq-cell:text-is("Linus")');
  assert.deepEqual(await savedDb(page), ['Ada', 'Linus']);
});

test('a view cannot be edited and the reason is shown', async () => {
  const { page } = await openEditing();
  await page.click('.sq-objects :text("people_view")');
  await page.waitForSelector('#sq-edit:has-text("so it cannot be edited")');
  assert.equal(await page.locator('#sq-edit button:has-text("Edit cell")').count(), 0);
});
