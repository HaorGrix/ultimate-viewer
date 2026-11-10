// Medical image and 3D scene formats in a real browser: DICOM (identifying fields hidden by default, frames, window keys), NIfTI (planes,
// gzip), and the tables of tck, splat, Babylon.js and Blockbench files. WebGL may be missing in the test browser, so scenes are checked by their tables.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, copyFileSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'uv-med3d-'));
const fixtures = join(import.meta.dirname, '..', 'fixtures', 'med3d');
for (const name of ['sample.dcm', 'sample.nii', 'sample.nii.gz', 'sample.tck', 'sample.splat', 'sample.babylon', 'sample.bbmodel']) copyFileSync(join(fixtures, name), join(dir, name));
copyFileSync(join(fixtures, 'sample.splat'), join(dir, 'sample.gsplat'));
const cut = readFileSync(join(fixtures, 'sample.dcm')).subarray(0, 200);
writeFileSync(join(dir, 'cut.dcm'), cut);
process.env.UV_SAMPLES = dir;

const { start } = await import('./helpers.mjs');
let env;
before(async () => { env = await start(); });
after(async () => { await env?.stop(); });

async function open(name) {
  const { page, errors } = await env.open(`file=${encodeURIComponent(name)}`);
  await page.waitForFunction(() => window.__sent && window.__sent.includes('rendered'), null, { timeout: 30000 });
  return { page, errors };
}
const visiblePane = (page) => page.evaluate(() => [...document.querySelectorAll('.viewer-pane')].filter((p) => !p.classList.contains('hidden')).map((p) => p.id).join('+'));
const text = (page) => page.textContent('#med3d-root');
const lit = (page) => page.evaluate(() => { const c = document.querySelector('#med3d-root canvas.md3-canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 0) n++; return { w: c.width, h: c.height, lit: n }; });

test('DICOM draws the picture, hides identifying fields until asked, and steps frames and window by key', async () => {
  const { page, errors } = await open('sample.dcm');
  assert.equal(await visiblePane(page), 'med3d-viewer');
  const first = await lit(page);
  assert.deepEqual([first.w, first.h], [16, 16]);
  assert.ok(first.lit > 50);
  let body = await text(page);
  assert.match(body, /Explicit VR Little Endian/);
  assert.match(body, /Frame 1 of 2/);
  assert.doesNotMatch(body, /Test Synthetic|ID-000000|19700101/);
  assert.match(body, /3 identifying fields/);
  await page.click('button:has-text("Show identifying fields")');
  body = await text(page);
  assert.match(body, /Test Synthetic/);
  await page.click('button:has-text("Hide identifying fields")');
  assert.doesNotMatch(await text(page), /Test Synthetic/);
  await page.focus('canvas.md3-canvas');
  await page.keyboard.press('PageUp');
  await page.waitForFunction(() => /Frame 2 of 2/.test(document.getElementById('med3d-root').textContent));
  const before = await page.textContent('.md3-readout');
  await page.keyboard.press('ArrowUp');
  await page.waitForFunction((b) => document.querySelector('.md3-readout').textContent !== b, before);
  assert.deepEqual(errors, []);
  await page.close();
});

test('a truncated DICOM file shows what was read and says there is no picture', async () => {
  const { page, errors } = await open('cut.dcm');
  assert.equal(await visiblePane(page), 'med3d-viewer');
  assert.match(await text(page), /No picture is shown/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('NIfTI and NIfTI gzip draw all three planes', async () => {
  for (const name of ['sample.nii', 'sample.nii.gz']) {
    const { page, errors } = await open(name);
    assert.equal(await visiblePane(page), 'med3d-viewer');
    const axial = await lit(page);
    assert.deepEqual([axial.w, axial.h], [12, 10]);
    assert.ok(axial.lit > 10);
    await page.click('button:has-text("coronal")');
    await page.waitForFunction(() => document.querySelector('canvas.md3-canvas').height === 6);
    await page.click('button:has-text("sagittal")');
    await page.waitForFunction(() => document.querySelector('canvas.md3-canvas').width === 10);
    assert.match(await text(page), /Synthetic phantom/);
    assert.deepEqual(errors, []);
    await page.close();
  }
});

test('tck, splat, Babylon.js and Blockbench files show their tables', async () => {
  const cases = [['sample.tck', /Streamlines[\s\S]*40/], ['sample.splat', /Splats in file[\s\S]*1,000/], ['sample.gsplat', /Splats in file/], ['sample.babylon', /box1[\s\S]*box2/], ['sample.bbmodel', /sample_creature[\s\S]*idle/]];
  for (const [name, pattern] of cases) {
    const { page, errors } = await open(name);
    assert.equal(await visiblePane(page), 'med3d-viewer', name);
    assert.match(await text(page), pattern, name);
    assert.deepEqual(errors, [], name);
    await page.close();
  }
});
