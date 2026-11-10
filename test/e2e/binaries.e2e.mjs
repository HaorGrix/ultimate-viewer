// Binary viewers: a PE file shows its summary and tables; an unknown type shows the inspector only; the hex link works.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { copyFile, writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start, root } from './helpers.mjs';

let env;
let dir;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'uv-binaries-'));
  process.env.UV_SAMPLES = dir;
  await copyFile(join(root, 'test', 'fixtures', 'binaries', 'sample.exe'), join(dir, 'sample.exe'));
  const bytes = Buffer.alloc(4096);
  bytes.write('needle-in-a-haystack', 100, 'latin1');
  bytes.write('another printable line', 900, 'latin1');
  await writeFile(join(dir, 'blob.keystream'), bytes);
  env = await start();
});
after(async () => { await env?.stop(); });

async function open(file) {
  const { page, errors } = await env.open(`file=${encodeURIComponent(file)}&csp=strict`);
  await page.waitForFunction(() => window.__sent && (window.__sent.includes('rendered') || window.__sent.includes('renderFailed')), null, { timeout: 30000 });
  return { page, errors };
}

test('a PE file shows a summary, tabs and a filterable import table', async () => {
  const { page, errors } = await open('sample.exe');
  assert.match(await page.locator('#binary-root .bin-title').innerText(), /Portable Executable/);
  assert.ok(await page.locator('#binary-root [role=tab]').count() >= 4);
  assert.match(await page.locator('#binary-root .bin-dl').innerText(), /x86/);
  await page.getByRole('tab', { name: /^Imports/ }).click();
  const rows = page.locator('#bin-panel-3 tbody tr, [role=tabpanel]:not([hidden]) tbody tr');
  assert.ok(await rows.count() > 5);
  await page.locator('[role=tabpanel]:not([hidden]) .bin-filter').fill('KERNEL32');
  const after = await page.locator('[role=tabpanel]:not([hidden]) tbody tr').count();
  assert.ok(after > 0 && after < 61);
  assert.deepEqual(errors, []);
  await page.close();
});

test('arrow keys move between tabs', async () => {
  const { page } = await open('sample.exe');
  await page.getByRole('tab', { name: 'Summary' }).focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.locator('[role=tab][aria-selected=true]').innerText().then((s) => s.startsWith('Sections')), true);
  await page.close();
});

test('an unknown type shows only the inspector with strings, entropy and a hex link', async () => {
  const { page, errors } = await open('blob.keystream');
  assert.equal(await page.locator('#binary-root [role=tab]').count(), 1);
  const panel = page.locator('[role=tabpanel]:not([hidden])');
  assert.match(await panel.innerText(), /needle-in-a-haystack/);
  await panel.locator('.bin-filter').fill('another');
  assert.equal(await panel.locator('.bin-strings tbody tr').count(), 1);
  assert.ok(await panel.locator('svg.bin-chart[role=img]').count() === 1);
  assert.match(await panel.locator('pre.bin-hex').innerText(), /6e 65 65 64\s+6c 65 2d 69 6e 2d 61 2d/);
  await panel.getByRole('button', { name: 'Open the full hex view' }).click();
  await page.waitForSelector('#hex-viewer:not(.hidden)', { timeout: 10000 });
  assert.deepEqual(errors, []);
  await page.close();
});
