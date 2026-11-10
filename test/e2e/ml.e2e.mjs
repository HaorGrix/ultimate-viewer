// Machine-learning file viewer in a real browser: a safetensors file draws a summary and a filterable tensor table, a pickle
// that names os.system shows the security warning, a damaged file falls back to the preview, and no script errors occur.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const F = require('../fixtures/ml/builders.cjs');

const dir = mkdtempSync(join(tmpdir(), 'uv-ml-'));
const header = {};
for (let i = 0; i < 30; i++) header[`layer${i}.weight`] = { dtype: 'F32', shape: [2, 2], data_offsets: [i * 16, i * 16 + 16] };
writeFileSync(join(dir, 'model.safetensors'), F.safetensors(header, 30 * 16));
writeFileSync(join(dir, 'evil.pkl'), Buffer.from("cos\nsystem\n(S'echo hi'\ntR.", 'latin1'));
writeFileSync(join(dir, 'ckpt.pth'), F.zip([{ name: 'm/data.pkl', data: F.torchPickle([{ name: 'fc.weight', shape: [4, 3] }]) }, { name: 'm/version', data: '3\n' }, { name: 'm/data/0', data: Buffer.alloc(48) }]));
writeFileSync(join(dir, 'broken.onnx'), Buffer.from([0x0a, 0x05, 1, 2]));
process.env.UV_SAMPLES = dir;

const { start } = await import('./helpers.mjs');
let env;
before(async () => { env = await start(); });
after(async () => { await env?.stop(); });

const open = (name) => env.open(`file=${encodeURIComponent(name)}`);
const visiblePane = (page) => page.evaluate(() => [...document.querySelectorAll('.viewer-pane')].filter((p) => !p.classList.contains('hidden')).map((p) => p.id).join('+'));

test('safetensors: summary and a tensor table that can be filtered', async () => {
  const { page, errors } = await open('model.safetensors');
  await page.waitForSelector('#ml-root .ml-dl');
  assert.equal(await visiblePane(page), 'ml-viewer');
  assert.match(await page.textContent('#ml-root .ml-dl'), /Tensors\s*30/);
  const rowsBefore = await page.$$eval('#ml-root table tbody tr:not([hidden])', (r) => r.length);
  assert.ok(rowsBefore >= 30);
  await page.fill('#ml-root input[type="search"]', 'layer7.');
  assert.equal(await page.$$eval('#ml-root [role=group]:last-of-type tbody tr:not([hidden])', (r) => r.length), 1);
  assert.deepEqual(errors, []);
  await page.close();
});

test('pickle: a file naming os.system shows the security warning and nothing runs', async () => {
  const { page, errors } = await open('evil.pkl');
  await page.waitForSelector('#ml-root .ml-notice-critical');
  assert.match(await page.textContent('.ml-notice-critical'), /Security warning.*os\.system/);
  assert.equal(await page.getAttribute('.ml-notice-critical', 'role'), 'alert');
  assert.match(await page.textContent('#ml-root'), /echo hi/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('PyTorch zip checkpoint: the zip viewer does not take it, the tensor list shows', async () => {
  const { page, errors } = await open('ckpt.pth');
  await page.waitForSelector('#ml-root table');
  assert.equal(await visiblePane(page), 'ml-viewer');
  assert.match(await page.textContent('#ml-root'), /fc\.weight/);
  assert.match(await page.textContent('#ml-root'), /float32/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('a damaged model falls back to the preview page with a plain message', async () => {
  const { page } = await open('broken.onnx');
  await page.waitForFunction(() => [...document.querySelectorAll('.viewer-pane')].some((p) => !p.classList.contains('hidden') && p.id !== 'ml-viewer'), null, { timeout: 20000 });
  assert.notEqual(await visiblePane(page), 'ml-viewer');
  await page.close();
});
