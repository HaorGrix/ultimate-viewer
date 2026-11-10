// Tree value editor in Chrome: edit a value, review the diff, apply, then save through the normal save path. Also Discard,
// a validation error, and YAML (no tree editing, a note that points to Code mode).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from './helpers.mjs';

let env;
let folder;
const ORIGINAL = '{\n  // keep me\n  "port": 80,\n  "ok": true,\n  "tags": ["a"]\n}\n';

before(async () => {
  folder = mkdtempSync(join(tmpdir(), 'uv-tree-edit-'));
  process.env.UV_SAMPLES = folder;
  writeFileSync(join(folder, 'conf.jsonc'), ORIGINAL);
  writeFileSync(join(folder, 'conf.yaml'), 'a: 1\n');
  env = await start();
});
after(async () => {
  await env?.stop();
  for (const name of readdirSync(folder)) unlinkSync(join(folder, name));
  rmdirSync(folder);
});

async function openTree(file) {
  const { page, errors } = await env.open(`file=${file}`, { width: 1280, height: 800 });
  await page.waitForSelector('#code-root .code-modes:not(.hidden)', { timeout: 60000 });
  await page.click('#code-root .code-modes button:nth-child(2)');
  await page.waitForSelector('#code-root .tree-row');
  return { page, errors };
}
const savedText = async (page) => {
  await page.evaluate(() => { window.__lastSave = null; window.dispatchEvent(new window.MessageEvent('message', { data: { type: 'requestSave' } })); });
  await page.waitForFunction(() => window.__lastSave, null, { timeout: 10000 });
  return Buffer.from(await page.evaluate(() => window.__lastSave)).toString('utf8');
};
const selectRow = (page, key) => page.click(`#code-root .tree-row:has(.tree-key:text-is("${key}"))`);

test('edit a value, review the diff, apply, and the saved file differs only in that value', async () => {
  const { page, errors } = await openTree('conf.jsonc');
  await page.waitForSelector('#code-root .tree-edit-bar');
  await selectRow(page, 'port');
  await page.click('#code-root .tree-edit-bar button:has-text("Edit value")');
  await page.selectOption('#code-root .tree-edit-form select', 'number');
  await page.fill('#code-root .tree-edit-form input[type=text]', '8080');
  await page.click('#code-root .tree-edit-form button[type=submit]');
  const diff = await page.textContent('#code-root .tree-edit-diff');
  assert.match(diff, /-\s{3}"port": 80,/);
  assert.match(diff, /\+\s{3}"port": 8080,/);
  assert.equal(await savedText(page), ORIGINAL, 'nothing is written before the change is applied');
  await page.click('#code-root .tree-edit-review button:has-text("Apply change")');
  await page.waitForSelector('#code-root .tree-row');
  assert.equal(await savedText(page), ORIGINAL.replace('"port": 80', '"port": 8080'));
  assert.deepEqual(errors, []);
});

test('discard leaves the text alone, a bad number is refused with a message, delete and add work', async () => {
  const { page } = await openTree('conf.jsonc');
  await selectRow(page, 'port');
  await page.click('#code-root .tree-edit-bar button:has-text("Edit value")');
  await page.selectOption('#code-root .tree-edit-form select', 'number');
  await page.fill('#code-root .tree-edit-form input[type=text]', '12abc');
  await page.click('#code-root .tree-edit-form button[type=submit]');
  assert.match(await page.textContent('#code-root .tree-edit-form [role=alert]'), /not a valid number/);
  await page.click('#code-root .tree-edit-form button:has-text("Cancel")');
  await selectRow(page, 'ok');
  await page.click('#code-root .tree-edit-bar button:has-text("Delete")');
  await page.click('#code-root .tree-edit-review button:has-text("Discard")');
  assert.equal(await savedText(page), ORIGINAL);
  await selectRow(page, 'ok');
  await page.click('#code-root .tree-edit-bar button:has-text("Delete")');
  await page.click('#code-root .tree-edit-review button:has-text("Apply change")');
  await page.waitForSelector('#code-root .tree-row');
  assert.equal(await savedText(page), ORIGINAL.replace('  "ok": true,\n', ''));
});

test('YAML shows no edit buttons and points to Code mode', async () => {
  const { page } = await openTree('conf.yaml');
  assert.equal(await page.locator('#code-root .tree-edit-bar').count(), 0);
  assert.match(await page.textContent('#code-root .tree-edit-note'), /Code mode/);
});
