// Extra image and media formats in a real browser: bitmaps in the image pane, svgz, and the information pane for metadata only
// formats, media containers and MIDI. Checks the pane, the text shown, and that no page error is raised.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const dir = mkdtempSync(join(tmpdir(), 'uv-extra-'));
const fixtures = join(import.meta.dirname, '..', 'fixtures', 'media');
const text = (s) => [...s].map((c) => c.charCodeAt(0));
const tga = Buffer.from([0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 2, 0, 24, 0x20, 0, 0, 255, 0, 255, 0, 255, 0, 0, 0, 0, 255, 255, 255, 255]);
writeFileSync(join(dir, 'pixel.tga'), tga);
writeFileSync(join(dir, 'map.ppm'), Buffer.from([...text('P6\n2 1\n255\n'), 255, 0, 0, 0, 0, 255]));
writeFileSync(join(dir, 'logo.svgz'), gzipSync(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="red"/></svg>')));
writeFileSync(join(dir, 'fake.svgz'), gzipSync(Buffer.from('not an image')));
writeFileSync(join(dir, 'photo.heic'), Buffer.from([0, 0, 0, 24, ...text('ftypheic'), 0, 0, 0, 0, ...text('mif1')]));
writeFileSync(join(dir, 'art.eps'), Buffer.from('%!PS-Adobe-3.0 EPSF-3.0\n%%Title: Sample art\n%%BoundingBox: 0 0 10 10\n%%EndComments\n0 0 moveto\n'));
for (const name of ['sample.mkv', 'sample.mid', 'sample.wmv']) copyFileSync(join(fixtures, name), join(dir, name));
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
const imageReady = (page) => page.waitForFunction(() => { const i = document.getElementById('image-preview'); return i && i.complete && i.naturalWidth > 0 && !i.classList.contains('hidden'); }, null, { timeout: 20000 });

test('TGA and PPM bitmaps open in the image pane at their real size', async () => {
  for (const [name, size] of [['pixel.tga', '2 x 2'], ['map.ppm', '2 x 1']]) {
    const { page, errors } = await open(name);
    await imageReady(page);
    assert.equal(await visiblePane(page), 'image-viewer');
    assert.equal(await page.textContent('#img-size'), size);
    assert.deepEqual(errors, []);
    await page.close();
  }
});

test('svgz is unzipped and drawn; a gzip file that is not an SVG says so', async () => {
  const good = await open('logo.svgz');
  await imageReady(good.page);
  assert.equal(await good.page.textContent('#img-size'), '40 x 20');
  await good.page.close();
  const bad = await open('fake.svgz');
  assert.match(await bad.page.textContent('#xraster-message'), /not an SVG/);
  await bad.page.close();
});

test('HEIC shows its details honestly and EPS shows header comments and the text', async () => {
  const heic = await open('photo.heic');
  assert.equal(await visiblePane(heic.page), 'xinfo-viewer');
  const body = await heic.page.textContent('#xinfo-root');
  assert.match(body, /HEIC/);
  assert.match(body, /Not decoded/);
  assert.deepEqual(heic.errors, []);
  await heic.page.close();
  const eps = await open('art.eps');
  const epsText = await eps.page.textContent('#xinfo-root');
  assert.match(epsText, /Sample art/);
  assert.match(epsText, /0 0 moveto/);
  await eps.page.close();
});

test('Matroska and Windows Media list their tracks; MIDI draws a piano roll and a note list', async () => {
  const mkv = await open('sample.mkv');
  assert.equal(await visiblePane(mkv.page), 'xinfo-viewer');
  const rows = await mkv.page.$$eval('#xinfo-root table[aria-label="Tracks"] tbody tr', (r) => r.map((x) => x.textContent));
  assert.equal(rows.length, 2);
  assert.match(rows[0], /Video/);
  assert.deepEqual(mkv.errors, []);
  await mkv.page.close();
  const wmv = await open('sample.wmv');
  assert.match(await wmv.page.textContent('#xinfo-root'), /WMV2/);
  await wmv.page.close();
  const mid = await open('sample.mid');
  assert.ok(await mid.page.$('canvas.xinfo-roll'));
  assert.equal((await mid.page.$$('#xinfo-root table[aria-label="Notes"] tbody tr')).length, 4);
  assert.deepEqual(mid.errors, []);
  await mid.page.close();
});

test('the information pane is named and fits 320 px', async () => {
  const { page } = await open('sample.mkv');
  await page.setViewportSize({ width: 320, height: 640 });
  const overflow = await page.evaluate(() => { const r = document.getElementById('xinfo-root'); return r.scrollWidth - r.clientWidth; });
  assert.ok(overflow <= 1, 'no horizontal overflow, got ' + overflow);
  const named = await page.$$eval('#xinfo-root [role="region"], #xinfo-root section', (n) => n.every((x) => x.getAttribute('aria-label') || x.getAttribute('aria-labelledby')));
  assert.ok(named);
  await page.close();
});
