/* global MessageEvent */
// Hex editor (overwrite by hex digits and by text, insert, fill, undo, change list, save as a new file) and tar editor
// (rename, delete, add, save as a new tar and tgz) in a real browser with the strict page policy.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { gzipSync, gunzipSync } from 'node:zlib';

const require = createRequire(import.meta.url);
const T = require(join(import.meta.dirname, '..', '..', 'src', 'webview', 'engines', 'editors2', 'tarEditCore.js'));
const enc = (s) => new TextEncoder().encode(s);
const entry = (name, text, type = 'file') => ({ name, type, mode: type === 'dir' ? 0o755 : 0o755, uid: 0, gid: 0, uname: '', gname: '', mtime: 1700000000, linkname: '', data: enc(text) });

const dir = mkdtempSync(join(tmpdir(), 'uv-hex-tar-'));
const original = Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 7) % 256));
writeFileSync(join(dir, 'small.dat'), original);
writeFileSync(join(dir, 'huge.bin'), Buffer.alloc(64 * 1024 * 1024 + 1));
const tar = T.writeTar([entry('docs/', '', 'dir'), entry('docs/a.txt', 'alpha'), entry('b.txt', 'bravo')]);
writeFileSync(join(dir, 'proj.tar'), tar);
writeFileSync(join(dir, 'proj.tgz'), gzipSync(Buffer.from(tar)));
process.env.UV_SAMPLES = dir;
const { start } = await import('./helpers.mjs');
let env;
before(async () => { env = await start(); });
after(async () => { await env?.stop(); });

async function open(query, viewport) {
  const { page, errors } = await env.open(query + '&csp=strict', viewport);
  await page.waitForFunction(() => window.__sent && (window.__sent.includes('rendered') || window.__sent.includes('renderFailed')), null, { timeout: 60000 });
  await page.waitForTimeout(200);
  return { page, errors };
}
const hostSays = (page, data) => page.evaluate((message) => window.dispatchEvent(new MessageEvent('message', { data: message })), data);
const exported = (page) => page.waitForFunction(() => window.__lastExport, null, { timeout: 15000 }).then(() => page.evaluate(() => window.__lastExport));
const cell = (page, offset) => page.textContent(`#hexb-${offset}`);

test('hex editor: not offered unless the host allows editing', async () => {
  const { page } = await open('file=small.dat&viewer=hex');
  assert.equal(await page.isVisible('#hex-edit-toggle'), false);
  await page.close();
});

test('hex editor: type hex and text, insert, fill, undo, list the changes and save a copy with the same extension', async () => {
  const { page, errors } = await open('file=small.dat&viewer=hex&hexEditing=1');
  assert.equal(await page.getAttribute('#hex-grid', 'aria-readonly'), 'true');
  await page.click('#hex-edit-toggle');
  assert.equal(await page.getAttribute('#hex-edit-toggle', 'aria-pressed'), 'true');
  assert.equal(await page.getAttribute('#hex-grid', 'aria-readonly'), 'false');

  await page.click('#hexb-0');
  await page.keyboard.press('4');
  await page.keyboard.press('1');
  assert.equal(await cell(page, 0), '41');
  assert.match(await page.textContent('#hex-status'), /Offset 0x00000001/);

  await page.click('.hex-c[data-o="2"]');
  await page.keyboard.press('Z');
  assert.equal(await cell(page, 2), '5A');
  await page.keyboard.press('Control+z');
  assert.equal(await cell(page, 2), original[2].toString(16).toUpperCase().padStart(2, '0'));

  await page.click('#hexb-1');
  await page.click('#hex-edit-insert');
  await page.fill('#hex-edit-value', '00 11');
  await page.press('#hex-edit-value', 'Enter');
  assert.equal(await cell(page, 1), '00');
  assert.equal(await cell(page, 2), '11');
  await page.click('#hex-edit-fill');
  await page.fill('#hex-edit-value', 'FF');
  await page.press('#hex-edit-value', 'Enter');
  assert.equal(await cell(page, 1), 'FF');
  assert.equal(await cell(page, 2), 'FF');

  await page.click('#hex-edit-changes-btn');
  const list = await page.$$eval('#hex-edit-changes li', (items) => items.map((li) => li.textContent));
  assert.equal(list.length, 3);
  assert.match(list[0], /Overwrite at 0x00000000: 00 to 41/);
  assert.match(list[1], /Insert at 0x00000001/);
  assert.match(list[2], /Fill at 0x00000001/);

  await page.click('#hex-edit-save');
  await page.waitForSelector('#hex-edit-confirm:not(.hidden)');
  assert.equal(await page.evaluate(() => window.__lastExport), undefined, 'nothing is sent before the confirmation');
  await page.click('#hex-edit-confirm button:has-text("Choose where to save")');
  const result = await exported(page);
  assert.equal(result.format, 'bin');
  assert.equal(result.name, 'small-edited.dat');
  const expected = [0x41, 0xff, 0xff, ...original.subarray(1)];
  assert.equal(result.size, 4098);
  assert.deepEqual(result.bytes, expected);
  assert.deepEqual(errors, []);
  await page.close();
});

test('hex editor: bad input is refused with a message, and a file over 64 MB stays read-only', async () => {
  let { page } = await open('file=small.dat&viewer=hex&hexEditing=1');
  await page.click('#hex-edit-toggle');
  await page.click('#hexb-0');
  await page.click('#hex-edit-insert');
  await page.fill('#hex-edit-value', 'abc');
  await page.press('#hex-edit-value', 'Enter');
  assert.match(await page.textContent('#hex-status'), /whole bytes/);
  assert.equal(await page.getAttribute('#hex-edit-value', 'aria-invalid'), 'true');
  await page.close();
  ({ page } = await open('file=huge.bin&viewer=hex&hexEditing=1'));
  assert.equal(await page.isDisabled('#hex-edit-toggle'), true);
  assert.match(await page.textContent('#hex-status'), /read-only/);
  await page.close();
});

test('hex editor: works at 320 px with 24 px targets and no sideways scroll', async () => {
  const { page } = await open('file=small.dat&viewer=hex&hexEditing=1', { width: 320, height: 700 });
  await page.click('#hex-edit-toggle');
  const sizes = await page.$$eval('#hex-edit-group button', (buttons) => buttons.map((b) => b.getBoundingClientRect().height));
  assert.ok(sizes.length >= 7 && sizes.every((h) => h >= 24), sizes.join(','));
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
  await page.close();
});

test('tar editor: rename, delete and add, then save as a new tar', async () => {
  const { page, errors } = await open('file=proj.tar&copyEditing=1');
  assert.equal(await page.isVisible('#tar-edit'), true);
  await page.waitForFunction(() => !document.querySelector('#tar-edit').hasAttribute('aria-busy'));
  await page.locator('#zip-tree li button.tree-item', { hasText: 'a.txt' }).first().click();
  await page.click('#tar-edit-rename');
  await page.fill('#tar-edit-name', 'moved/a.txt');
  await page.press('#tar-edit-name', 'Enter');
  await page.waitForFunction(() => document.querySelector('#zip-tree').textContent.includes('moved'));
  await page.locator('#zip-tree li button.tree-item', { hasText: 'b.txt' }).first().click();
  await page.click('#tar-edit-delete');
  await page.click('#tar-edit-add');
  await hostSays(page, { type: 'fileToAdd', name: 'new.bin', data: new Uint8Array([1, 2, 3, 4]) });
  await page.waitForSelector('#tar-edit-form:not(.hidden)');
  await page.press('#tar-edit-name', 'Enter');
  await page.waitForFunction(() => document.querySelector('#zip-tree').textContent.includes('new.bin'));

  for (const bad of ['../evil', '/etc/passwd']) {
    await page.locator('#zip-tree li button.tree-item', { hasText: 'new.bin' }).first().click();
    await page.click('#tar-edit-rename');
    await page.fill('#tar-edit-name', bad);
    await page.press('#tar-edit-name', 'Enter');
    assert.match(await page.textContent('#tar-edit-status'), /must not|must be relative/);
    await page.click('#tar-edit-form-cancel');
  }

  await page.click('#tar-edit-save-tar');
  await page.waitForSelector('#tar-edit-confirm:not(.hidden)');
  const listed = await page.textContent('#tar-edit-confirm');
  assert.match(listed, /Rename docs\/a\.txt to moved\/a\.txt/);
  assert.match(listed, /Delete b\.txt/);
  assert.match(listed, /Add new\.bin \(4 bytes\)/);
  assert.equal(await page.evaluate(() => window.__lastExport), undefined);
  await page.click('#tar-edit-confirm button:has-text("Choose where to save")');
  const result = await exported(page);
  assert.equal(result.format, 'tar');
  assert.equal(result.name, 'proj-edited.tar');
  const { entries } = T.parseTar(Uint8Array.from(result.bytes));
  assert.deepEqual(entries.map((e) => e.name).sort(), ['docs/', 'moved/', 'moved/a.txt', 'new.bin']);
  assert.equal(entries.find((e) => e.name === 'moved/a.txt').mode, 0o755);
  assert.deepEqual(errors, []);
  await page.close();
});

test('tar editor: a tgz opens, edits and saves as a gzip tar', async () => {
  const { page, errors } = await open('file=proj.tgz&copyEditing=1');
  assert.equal(await page.isVisible('#tar-edit'), true);
  await page.waitForFunction(() => !document.querySelector('#tar-edit').hasAttribute('aria-busy'));
  await page.locator('#zip-tree li button.tree-item', { hasText: 'b.txt' }).first().click();
  await page.click('#tar-edit-delete');
  await page.click('#tar-edit-save-tgz');
  await page.click('#tar-edit-confirm button:has-text("Choose where to save")');
  const result = await exported(page);
  assert.equal(result.format, 'tgz');
  assert.equal(result.name, 'proj-edited.tgz');
  const names = T.parseTar(new Uint8Array(gunzipSync(Buffer.from(result.bytes)))).entries.map((e) => e.name).sort();
  assert.deepEqual(names, ['docs/', 'docs/a.txt']);
  assert.deepEqual(errors, []);
  await page.close();
});

test('tar editor: not offered unless the host allows editing', async () => {
  const { page } = await open('file=proj.tar');
  assert.equal(await page.isVisible('#tar-edit'), false);
  await page.close();
});
