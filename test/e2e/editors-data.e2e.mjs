// Data editor (cell, row and column edits, undo, confirmation, save as a copy) for parquet and JSON Lines in a real browser.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parquetBytes } from '../../scripts/data-samples.mjs';

const dir = mkdtempSync(join(tmpdir(), 'uv-editors-data-'));
writeFileSync(join(dir, 'sample.parquet'), parquetBytes(5));
writeFileSync(join(dir, 'rows.jsonl'), '{"id":1,"name":"ann"}\n{"id":2,"name":"bob"}\n');
process.env.UV_SAMPLES = dir;

const { start } = await import('./helpers.mjs');
let env;
before(async () => { env = await start(); });
after(async () => { await env?.stop(); });

async function open(query, viewport) {
  const { page, errors } = await env.open(query + '&csp=strict', viewport);
  await page.waitForFunction(() => window.__sent && (window.__sent.includes('rendered') || window.__sent.includes('renderFailed')), null, { timeout: 30000 });
  await page.waitForTimeout(200);
  return { page, errors };
}
const cell = (page, r, c) => page.locator('.dted-cell[aria-label="Row ' + r + ', column ' + c + '"]');

test('data editor is hidden unless editing is allowed', async () => {
  const { page } = await open('file=rows.jsonl');
  assert.equal(await page.locator('.dted-open').count(), 0);
  await page.close();
});

test('jsonl: edit, type check, add row, delete column, undo, confirm and save as JSON Lines', async () => {
  const { page, errors } = await open('file=rows.jsonl&copyEditing=1');
  await page.click('.dted-open');
  await cell(page, 1, 'id').waitFor();
  await cell(page, 1, 'id').fill('abc');
  await cell(page, 1, 'id').press('Tab');
  assert.match(await page.textContent('.dted-alert'), /number/);
  await cell(page, 1, 'id').fill('10');
  await cell(page, 1, 'id').press('Tab');
  await page.click('button:has-text("Add row")');
  assert.equal(await page.locator('.dted-table tbody tr').count(), 3);
  await page.click('button[aria-label="Delete column name"]');
  assert.equal(await page.locator('.dted-cell[aria-label$="column name"]').count(), 0);
  await page.click('button:has-text("Undo")');
  assert.equal(await page.locator('.dted-cell[aria-label$="column name"]').count(), 3);

  await page.click('button:has-text("Save as a new file")');
  const listed = await page.textContent('.dted-confirm');
  assert.match(listed, /Row 1, id: "1" to "10"/);
  assert.match(listed, /Added a row/);
  assert.equal(await page.evaluate(() => window.__lastExport), undefined, 'nothing is sent before the confirmation');
  await page.click('.dted-confirm button:has-text("Save rows-edited.jsonl")');
  const saved = await page.evaluate(() => ({ ...window.__lastExport, text: new TextDecoder().decode(new Uint8Array(window.__lastExport.bytes)) }));
  assert.equal(saved.format, 'jsonl');
  assert.equal(saved.name, 'rows-edited.jsonl');
  assert.deepEqual(saved.text.trim().split('\n').map((l) => JSON.parse(l)), [{ id: 10, name: 'ann' }, { id: 2, name: 'bob' }, { id: null, name: '' }]);
  assert.deepEqual(errors, []);
  await page.close();
});

test('parquet: saved as CSV with the plain notice, at 320 px', async () => {
  const { page, errors } = await open('file=sample.parquet&copyEditing=1', { width: 320, height: 640 });
  await page.click('.dted-open');
  await cell(page, 1, 'id').waitFor();
  assert.match(await page.textContent('.dted-note'), /original binary format is not rewritten/);
  await cell(page, 1, 'id').fill('77');
  await cell(page, 1, 'id').press('Tab');
  await page.click('button:has-text("Save as a new file")');
  assert.match(await page.textContent('.dted-confirm'), /original binary format is not rewritten/);
  await page.click('.dted-confirm button:has-text("Save sample-edited.csv")');
  const saved = await page.evaluate(() => ({ ...window.__lastExport, text: new TextDecoder().decode(new Uint8Array(window.__lastExport.bytes)) }));
  assert.equal(saved.format, 'csv');
  assert.match(saved.text.split('\r\n')[1], /^77,/);
  assert.equal(saved.text.trim().split('\r\n').length, 6);
  assert.deepEqual(errors, []);
  await page.close();
});
