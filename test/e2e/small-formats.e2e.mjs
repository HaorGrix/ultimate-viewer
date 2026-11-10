// The compiler and font artefact types in a real browser: a Swift module shows its name from the bitstream, a bare CFF font
// shows its table, and an unidentified type says its structure is not decoded.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'uv-small-'));
const fixtures = join(import.meta.dirname, '..', 'fixtures', 'small');
copyFileSync(join(fixtures, 'DemoMod.swiftmodule'), join(dir, 'DemoMod.swiftmodule'));
writeFileSync(join(dir, 'font.cff'), Buffer.from([1, 0, 4, 1, 0, 1, 1, 1, 5, 0x54, 0x65, 0x73, 0x74, 0, 1, 1, 1, 6, 28, 0x01, 0x87, 2, 17, 0, 1, 1, 1, 6, 0x48, 0x65, 0x6c, 0x6c, 0x6f, 0, 0, 0, 3, 1, 1, 2, 3, 4, 14, 14, 14]));
writeFileSync(join(dir, 'blob.rsc'), Buffer.from([0x52, 0x53, 0x43, 0, 1, 2, 3, 4, 5, 6, 7, 8]));
writeFileSync(join(dir, 'broken.swiftmodule'), Buffer.from([0xe2, 0x9c, 0xa8, 0x0e, 0x01, 0x08]));
process.env.UV_SAMPLES = dir;

const { start } = await import('./helpers.mjs');
let env;
before(async () => { env = await start(); });
after(async () => { await env?.stop(); });

const open = (name) => env.open(`file=${encodeURIComponent(name)}`);
const visiblePane = (page) => page.evaluate(() => [...document.querySelectorAll('.viewer-pane')].filter((p) => !p.classList.contains('hidden')).map((p) => p.id).join('+'));

test('a Swift module shows its module name and blocks', async () => {
  const { page, errors } = await open('DemoMod.swiftmodule');
  await page.waitForSelector('.misc-title');
  assert.equal(await visiblePane(page), 'misc-viewer');
  const text = await page.textContent('#misc-root');
  assert.match(text, /Swift module/);
  assert.match(text, /DemoMod/);
  assert.match(text, /Control/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('a bare CFF font shows the font table', async () => {
  const { page } = await open('font.cff');
  await page.waitForSelector('.misc-title');
  const text = await page.textContent('#misc-root');
  assert.match(text, /Compact Font Format/);
  assert.match(text, /Test/);
  await page.close();
});

test('an unidentified type is inspected and says it is not decoded', async () => {
  const { page } = await open('blob.rsc');
  await page.waitForSelector('.misc-title');
  assert.match(await page.textContent('#misc-root'), /not decoded/);
  await page.close();
});

test('a truncated Swift module reports the truncation in the same pane', async () => {
  const { page } = await open('broken.swiftmodule');
  await page.waitForSelector('#misc-root');
  assert.equal(await visiblePane(page), 'misc-viewer');
  assert.match(await page.textContent('#misc-root'), /ends before/);
  await page.close();
});
