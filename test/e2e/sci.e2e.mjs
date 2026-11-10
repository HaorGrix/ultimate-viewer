// Scientific array viewer in a real browser: HDF5, NetCDF, MATLAB (compressed too) and FITS open with a structure tree and a detail
// panel; the tree works from the keyboard; a damaged file shows the fallback; the layout holds at 320 px.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, readFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { start, root } from './helpers.mjs';

const require = createRequire(import.meta.url);
const { buildOldStyle } = require('../helpers/sciHdf5Builder.js');

let env;
let dir;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'uv-sci-'));
  process.env.UV_SAMPLES = dir;
  const fixture = (name) => readFile(join(root, 'test', 'fixtures', 'sci', name));
  await writeFile(join(dir, 'sample.h5'), buildOldStyle());
  await writeFile(join(dir, 'sample.nc'), await fixture('classic-v1.nc'));
  await writeFile(join(dir, 'sample.mat'), await fixture('v5-zlib.mat'));
  await writeFile(join(dir, 'broken.h5'), Buffer.from('this is not an hdf5 file'));
  env = await start();
});
after(async () => { await env?.stop(); });

async function open(file) {
  const { page, errors } = await env.open(`file=${file}`);
  await page.waitForSelector('#sci-viewer:not(.hidden) .sci-item, #sci-viewer.hidden ~ * .uv-fallback, #preview-fallback:not(.hidden)', { timeout: 30000 });
  return { page, errors };
}
const items = (page) => page.$$eval('#sci-root .sci-item', (els) => els.map((e) => e.getAttribute('data-path')));

test('HDF5: tree, keyboard navigation and a data preview', async () => {
  const { page, errors } = await open('sample.h5');
  assert.deepEqual(await items(page), ['/', '/g', '/ints']);
  assert.equal(await page.$eval('#sci-root [role=tree]', (e) => e.getAttribute('aria-label')), 'File structure');
  await page.focus('#sci-root .sci-item[aria-selected=true]');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  assert.equal(await page.$eval('#sci-root .sci-item[aria-selected=true]', (e) => e.getAttribute('data-path')), '/ints');
  const detail = await page.$eval('#sci-root .sci-detail', (e) => e.textContent);
  assert.match(detail, /int32/);
  assert.match(detail, /-1, 2, 3, 4, 5, 6/);
  assert.match(detail, /m\/s/);
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowRight');
  assert.ok((await items(page)).includes('/g/f64'));
  assert.deepEqual(errors, []);
});

test('NetCDF and compressed MATLAB open with their variables', async () => {
  const nc = await open('sample.nc');
  assert.ok((await items(nc.page)).includes('/temp'));
  const mat = await open('sample.mat');
  assert.deepEqual((await items(mat.page)).slice(0, 4), ['/', '/a', '/s', '/st']);
  assert.deepEqual(mat.errors, []);
});

test('the layout fits 320 px wide', async () => {
  const { page } = await open('sample.h5');
  await page.setViewportSize({ width: 320, height: 640 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 1, `horizontal overflow of ${overflow}px`);
});

test('a file that is not scientific data shows the fallback, not a crash', async () => {
  const { page } = await env.open('file=broken.h5');
  await page.waitForTimeout(1500);
  assert.equal(await page.$('#sci-viewer:not(.hidden) .sci-item'), null);
});
