/* global MessageEvent */
// The Convert button and menu: shown for the files that can be converted, keyboard operable, and each item asks the
// extension host for the right conversion. Host answers are shown calmly under the header.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdtemp, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start, root } from './helpers.mjs';

let env;
let dir;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'uv-convert-e2e-'));
  process.env.UV_SAMPLES = dir;
  await copyFile(join(root, 'test', 'extract', 'fixtures', 'document.pdf'), join(dir, 'doc.pdf'));
  await copyFile(join(root, 'test', 'extract', 'fixtures', 'katex-main.woff2'), join(dir, 'font.woff2'));
  await writeFile(join(dir, 'rows.csv'), 'id,name\n1,Ann\n2,Bob\n');
  env = await start();
});
after(async () => { await env?.stop(); });

async function open(file) {
  const { page, errors } = await env.open(`file=${encodeURIComponent(file)}&csp=strict`);
  await page.waitForFunction(() => window.__sent && window.__sent.includes('rendered'), null, { timeout: 60000 });
  return { page, errors };
}

test('the Convert button shows for a PDF, a CSV and a font, whose menu holds only the generic text conversions', async () => {
  for (const [file, shown] of [['doc.pdf', true], ['rows.csv', true], ['font.woff2', true]]) {
    const { page, errors } = await open(file);
    assert.equal(await page.isVisible('#global-tb-convert'), shown, file);
    assert.deepEqual(errors, [], file);
    if (file === 'font.woff2') {
      await page.click('#global-tb-convert');
      const items = await page.$$eval('.uv-convert-menu [role="menuitem"]', (els) => els.map((e) => e.textContent));
      assert.ok(items.length > 0 && items.every((l) => /Base64|Hex dump/.test(l)), items.join('|'));
    }
    await page.close();
  }
});

test('the menu opens by keyboard, each item posts the right request, and Escape closes it', async () => {
  const { page } = await open('doc.pdf');
  await page.focus('#global-tb-convert');
  await page.keyboard.press('ArrowDown');
  assert.equal(await page.getAttribute('#global-tb-convert', 'aria-expanded'), 'true');
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('role')), 'menuitem');
  const labels = await page.$$eval('.uv-convert-menu [role="menuitem"]', (els) => els.map((e) => e.textContent));
  assert.deepEqual(labels.slice(0, 5), ['Markdown file (.md)...', 'Plain text file (.txt)...', 'Open as new Markdown document', 'Save this page as a picture...', 'Save pages as pictures...']);
  await page.keyboard.press('Escape');
  assert.equal(await page.getAttribute('#global-tb-convert', 'aria-expanded'), 'false');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'global-tb-convert');
  const asked = [];
  for (let i = 0; i < 3; i++) {
    await page.evaluate(() => { window.__posted = []; });
    await page.click('#global-tb-convert');
    await page.click(`.uv-convert-menu [role="menuitem"]:nth-child(${i + 1})`);
    asked.push(await page.evaluate(() => window.__posted.find((m) => m.type === 'convertDocument')));
  }
  assert.deepEqual(asked, [
    { type: 'convertDocument', target: 'md', destination: 'save' },
    { type: 'convertDocument', target: 'txt', destination: 'save' },
    { type: 'convertDocument', target: 'md', destination: 'open' },
  ]);
  await page.close();
});

test('the answer from the host is shown', async () => {
  const { page } = await open('doc.pdf');
  const say = async (message) => {
    await page.evaluate((m) => window.dispatchEvent(new MessageEvent('message', { data: m })), message);
    return page.textContent('#uv-nav-status');
  };
  assert.match(await say({ type: 'convertDone', name: 'doc.md', destination: 'save' }), /Saved as doc\.md/);
  assert.match(await say({ type: 'convertFailed', message: 'Too big' }), /failed: Too big/);
  assert.match(await say({ type: 'convertCancelled' }), /cancelled/);
  await page.close();
});

test('a CSV converts to JSON: warnings are shown first, then the Save dialog request carries the exact result', async () => {
  const { page } = await open('rows.csv');
  const labels = await page.evaluate(() => { document.getElementById('global-tb-convert').click(); return Array.from(document.querySelectorAll('.uv-convert-menu [role="menuitem"]')).map((e) => e.textContent); });
  assert.deepEqual(labels.slice(3, 9), ['Convert to JSON...', 'Convert to JSON Lines...', 'Convert to YAML...', 'Convert to TOML...', 'Convert to XML...', 'Convert to TSV...']);
  await page.evaluate(() => { window.__lastExport = null; });
  await page.click('.uv-convert-menu [role="menuitem"]:nth-child(4)');
  await page.waitForSelector('[role="dialog"].uv-cv-dialog');
  const notes = await page.$$eval('.uv-cv-notes li', (els) => els.map((e) => e.textContent));
  assert.ok(notes.some((n) => /stays text|stay text/.test(n)), notes.join('|'));
  assert.ok(await page.evaluate(() => document.activeElement.textContent.startsWith('Save')));
  assert.equal(await page.evaluate(() => window.__lastExport), null, 'nothing is sent before the person agrees');
  await page.click('.uv-cv-actions .tb-primary');
  await page.waitForFunction(() => window.__lastExport, null, { timeout: 5000 });
  const sent = await page.evaluate(() => ({ name: window.__lastExport.name, format: window.__lastExport.format, text: new TextDecoder().decode(new Uint8Array(window.__lastExport.bytes)) }));
  assert.equal(sent.name, 'rows.json');
  assert.equal(sent.format, 'json');
  assert.deepEqual(JSON.parse(sent.text), [{ id: '1', name: 'Ann' }, { id: '2', name: 'Bob' }]);
  await page.close();
});

test('cancelling the warning dialog with Escape sends nothing and returns focus', async () => {
  const { page } = await open('rows.csv');
  await page.click('#global-tb-convert');
  await page.click('.uv-convert-menu [role="menuitem"]:nth-child(4)');
  await page.waitForSelector('.uv-cv-dialog');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.uv-cv-dialog').count(), 0);
  assert.equal(await page.evaluate(() => window.__lastExport || null), null);
  assert.match(await page.textContent('#uv-nav-status'), /cancelled/);
  await page.close();
});
