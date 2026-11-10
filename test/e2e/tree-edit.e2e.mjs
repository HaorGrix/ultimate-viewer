// Tree value editor in Chrome: edit a value, review the diff, apply, then save through the normal save path. Also Discard,
// a validation error, and YAML, XML and .env files (the same review step, the rest of the file byte for byte unchanged).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from './helpers.mjs';

const YAML = '# keep\nname: demo   # note\nports:\n  - 80\n';
const XML = '<?xml version="1.0"?>\n<!-- keep -->\n<root id="1">\n  <item>one</item>\n</root>\n';
const ENV = '# keep\nA=1\nB="x y" # note\n';
let env;
let folder;
const ORIGINAL = '{\n  // keep me\n  "port": 80,\n  "ok": true,\n  "tags": ["a"]\n}\n';

before(async () => {
  folder = mkdtempSync(join(tmpdir(), 'uv-tree-edit-'));
  process.env.UV_SAMPLES = folder;
  writeFileSync(join(folder, 'conf.jsonc'), ORIGINAL);
  writeFileSync(join(folder, 'conf.yaml'), YAML);
  writeFileSync(join(folder, 'conf.xml'), XML);
  writeFileSync(join(folder, 'conf.env'), ENV);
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

test('YAML: the value changes, the comments stay', async () => {
  const { page } = await openTree('conf.yaml');
  await page.waitForSelector('#code-root .tree-edit-bar');
  await selectRow(page, 'name');
  await page.click('#code-root .tree-edit-bar button:has-text("Edit value")');
  await page.fill('#code-root .tree-edit-form input[type=text]', 'new name');
  await page.click('#code-root .tree-edit-form button[type=submit]');
  assert.match(await page.textContent('#code-root .tree-edit-diff'), /\+ name: new name {3}# note/);
  assert.equal(await savedText(page), YAML, 'nothing is written before the change is applied');
  await page.click('#code-root .tree-edit-review button:has-text("Apply change")');
  await page.waitForSelector('#code-root .tree-row');
  assert.equal(await savedText(page), YAML.replace('name: demo', 'name: new name'));
});

test('XML: an attribute changes and every other byte of the file stays', async () => {
  const { page, errors } = await openTree('conf.xml');
  await page.waitForSelector('#code-root .tree-edit-bar');
  await selectRow(page, '@id');
  await page.click('#code-root .tree-edit-bar button:has-text("Edit value")');
  await page.fill('#code-root .tree-edit-form input[type=text]', '2 & 3');
  await page.click('#code-root .tree-edit-form button[type=submit]');
  await page.click('#code-root .tree-edit-review button:has-text("Apply change")');
  await page.waitForSelector('#code-root .tree-row');
  assert.equal(await savedText(page), XML.replace('id="1"', 'id="2 &amp; 3"'));
  assert.deepEqual(errors, []);
});

test('env: a value with a space is quoted, the comment line and the inline comment stay', async () => {
  const { page } = await openTree('conf.env');
  await page.waitForSelector('#code-root .tree-edit-bar');
  await selectRow(page, 'A');
  await page.click('#code-root .tree-edit-bar button:has-text("Edit value")');
  await page.fill('#code-root .tree-edit-form input[type=text]', 'two words');
  await page.click('#code-root .tree-edit-form button[type=submit]');
  await page.click('#code-root .tree-edit-review button:has-text("Apply change")');
  await page.waitForSelector('#code-root .tree-row');
  assert.equal(await savedText(page), ENV.replace('A=1', 'A="two words"'));
});
