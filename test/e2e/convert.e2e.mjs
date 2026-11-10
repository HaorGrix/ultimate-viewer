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

test('the Convert button shows for a PDF and a CSV but not for a font', async () => {
  for (const [file, shown] of [['doc.pdf', true], ['rows.csv', true], ['font.woff2', false]]) {
    const { page, errors } = await open(file);
    assert.equal(await page.isVisible('#global-tb-convert'), shown, file);
    assert.deepEqual(errors, [], file);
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
  assert.equal(labels.length, 3);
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
