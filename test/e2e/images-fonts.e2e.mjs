/* global Event */
// TIFF, PSD, ICNS and font viewers in a real browser: rendering, page and size pickers, details, windowed glyph grid,
// hostile files for each family, the strict page policy (no unsafe-eval) and an axe pass in two themes.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as S from '../../scripts/format-samples.mjs';

const dir = mkdtempSync(join(tmpdir(), 'uv-imgfonts-'));
const katex = join(import.meta.dirname, '..', '..', 'src', 'webview', 'libs', 'katex', 'fonts');
const files = {
  'one.tif': S.tiffSingle(), 'multi.tiff': S.tiffMulti(), 'huge.tif': S.tiffHuge(), 'loop.tif': S.tiffLoop(),
  'doc.psd': S.makePsd(), 'huge.psd': S.psdHuge(), 'cap.psd': S.psdOverCap(),
  'app.icns': S.makeIcns(), 'damaged.icns': S.icnsDamaged(),
  'big.otf': S.makeFont({ count: 3000 }), 'small.ttf': S.makeFont({ count: 40, family: 'Small Sample' }), 'wrapped.woff': S.makeWoff(S.makeFont({ count: 60, family: 'Wrapped Sample' })),
  'truncated.otf': S.fontTruncated(), 'absurd.ttf': S.fontAbsurdGlyphs(),
  'Main.woff2': readFileSync(join(katex, readdirSync(katex).find((f) => f === 'KaTeX_Main-Regular.woff2'))),
};
for (const [name, data] of Object.entries(files)) writeFileSync(join(dir, name), data);
process.env.UV_SAMPLES = dir;

const { start } = await import('./helpers.mjs');
const { THEMES } = await import('./themes.mjs');
let env;
before(async () => { env = await start(); });
after(async () => { await env?.stop(); });

async function open(name, extra = '') {
  const { page, errors } = await env.open(`file=${encodeURIComponent(name)}${extra}`);
  return { page, errors };
}
const visiblePane = (page) => page.evaluate(() => [...document.querySelectorAll('.viewer-pane')].filter((p) => !p.classList.contains('hidden')).map((p) => p.id).join('+'));
const imageReady = (page) => page.waitForFunction(() => { const i = document.getElementById('image-preview'); return i && i.complete && i.naturalWidth > 0 && !i.classList.contains('hidden'); }, null, { timeout: 20000 });
const sizeText = (page) => page.textContent('#img-size');

test('TIFF: a single page opens in the image pane at its real size', async () => {
  const { page, errors } = await open('one.tif');
  await imageReady(page);
  assert.equal(await visiblePane(page), 'image-viewer');
  assert.equal(await sizeText(page), '64 x 48');
  assert.equal(await page.$('#raster-picker'), null);
  assert.deepEqual(errors, []);
  await page.close();
});

test('TIFF: multi-page file has a page switcher; every supported colour layout decodes; an unsupported one says why', async () => {
  const { page, errors } = await open('multi.tiff');
  await imageReady(page);
  assert.equal(await page.$$eval('#raster-picker option', (o) => o.length), 6);
  const expected = { 0: '64 x 48', 1: '40 x 40', 2: '32 x 32', 3: '32 x 24', 4: '32 x 32' };
  for (const [index, size] of Object.entries(expected)) {
    await page.selectOption('#raster-picker', index);
    await page.waitForFunction((s) => document.getElementById('img-size').textContent === s && !document.getElementById('image-preview').classList.contains('hidden'), size, { timeout: 20000 });
  }
  await page.selectOption('#raster-picker', '5');
  await page.waitForSelector('#raster-message');
  assert.match(await page.textContent('#raster-message'), /JPEG 2000 compression/);
  await page.selectOption('#raster-picker', '0');
  await imageReady(page);
  await page.click('#img-details-toggle');
  const details = await page.textContent('#img-details');
  for (const word of ['TIFF', 'Pages', 'Compression', 'Uncompressed', 'Software', 'Ultimate Viewer samples']) assert.ok(details.includes(word), word);
  assert.deepEqual(errors, []);
  await page.close();
});

test('TIFF: a page that claims 100000 x 100000 pixels is refused with a clear message and no work', async () => {
  const { page, errors } = await open('huge.tif');
  await page.waitForSelector('#raster-message');
  assert.match(await page.textContent('#raster-message'), /10000 megapixels.*at most 100 megapixels/);
  assert.equal(await visiblePane(page), 'image-viewer');
  assert.deepEqual(errors, []);
  await page.close();
});

test('TIFF: a directory chain that loops back on itself still opens', async () => {
  const { page } = await open('loop.tif');
  await imageReady(page);
  assert.equal(await sizeText(page), '64 x 48');
  await page.close();
});

test('PSD: shows the merged image and a read-only layer list with visibility, blend mode and opacity', async () => {
  const { page, errors } = await open('doc.psd');
  await imageReady(page);
  assert.equal(await sizeText(page), '64 x 48');
  await page.click('#img-details-toggle');
  await page.waitForSelector('.raster-layers');
  const layers = await page.textContent('.raster-layers');
  assert.match(layers, /Background .*visible, normal, 100%/);
  assert.match(layers, /Hidden shape .*hidden, multiply, 50%/);
  assert.match(layers, /\[group\] Group 1/);
  assert.match(await page.textContent('#img-details'), /Colour mode\s*RGB/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('PSD: a header claiming 300000 x 300000 or 900 megapixels is refused before decoding', async () => {
  for (const name of ['huge.psd', 'cap.psd']) {
    const { page } = await open(name);
    await page.waitForSelector('#raster-message');
    assert.match(await page.textContent('#raster-message'), /megapixels/);
    await page.close();
  }
});

test('ICNS: opens the largest decodable icon, lists sizes, decodes the raw formats and explains JPEG 2000', async () => {
  const { page, errors } = await open('app.icns');
  await imageReady(page);
  assert.equal(await sizeText(page), '256 x 256');
  const options = await page.$$eval('#raster-picker option', (o) => o.map((x) => x.textContent));
  assert.equal(options.length, 5);
  assert.match(options[0], /512 x 512.*not shown/);
  for (const [index, size] of [[3, '16 x 16'], [4, '16 x 16'], [2, '128 x 128']]) {
    await page.selectOption('#raster-picker', String(index));
    await page.waitForFunction((s) => document.getElementById('img-size').textContent === s && !document.getElementById('image-preview').classList.contains('hidden'), size);
  }
  await page.selectOption('#raster-picker', '0');
  await page.waitForSelector('#raster-message');
  assert.match(await page.textContent('#raster-message'), /JPEG 2000/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('ICNS: a chunk table that runs past the end of the file gives a message, not a crash', async () => {
  const { page, errors } = await open('damaged.icns');
  await page.waitForSelector('#raster-message');
  assert.match(await page.textContent('#raster-message'), /damaged or truncated/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('raster formats work under the strict page policy (no unsafe-eval, worker from a blob)', async () => {
  for (const name of ['multi.tiff', 'doc.psd', 'app.icns']) {
    const { page, errors } = await open(name, '&csp=strict');
    await imageReady(page);
    assert.deepEqual(errors, [], name);
    await page.close();
  }
});

test('font: metadata, specimen, character map and details for an OpenType file', async () => {
  const { page, errors } = await open('small.ttf');
  await page.waitForSelector('.font-tabs');
  assert.equal(await visiblePane(page), 'font-viewer');
  await page.fill('.font-text', 'Hello <b>bold</b>');
  assert.equal(await page.textContent('.font-specimen'), 'Hello <b>bold</b>');
  assert.equal(await page.$('.font-specimen b'), null, 'specimen text is text, not HTML');
  await page.$eval('input[aria-label="Size in pixels"]', (el) => { el.value = '96'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  assert.equal(await page.$eval('.font-specimen', (el) => el.style.fontSize), '96px');
  assert.equal(await page.evaluate(() => [...document.fonts].some((f) => f.family.startsWith('uv-font-') && f.status === 'loaded')), true);
  await page.click('#font-tab-details');
  const details = await page.textContent('#font-panel-details');
  for (const word of ['Small Sample', 'Ultimate Viewer test author', 'Public domain', 'Version 1.000', 'Glyphs', '40', 'CFF outlines']) assert.ok(details.includes(word), word);
  await page.click('#font-tab-characters');
  await page.click('#font-cell-0');
  assert.match(await page.textContent('.font-detail'), /U\+0041/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('font: the glyph grid is windowed, so 3000 glyphs do not make 3000 cells', async () => {
  const { page, errors } = await open('big.otf');
  await page.waitForSelector('.font-tabs');
  await page.click('#font-tab-glyphs');
  await page.waitForSelector('.font-cell');
  const first = await page.$$eval('.font-cell', (c) => c.length);
  assert.ok(first > 10 && first < 400, `rendered ${first} cells`);
  assert.equal(await page.getAttribute('.font-cell', 'aria-setsize'), '3000');
  await page.$eval('#font-panel-glyphs .font-grid', (g) => { g.scrollTop = 50000; g.dispatchEvent(new Event('scroll')); });
  await page.waitForFunction(() => Number(document.querySelector('.font-cell').getAttribute('aria-posinset')) > 1000);
  assert.ok((await page.$$eval('.font-cell', (c) => c.length)) < 400);
  await page.focus('#font-panel-glyphs .font-grid');
  await page.keyboard.press('End');
  assert.match(await page.textContent('.font-detail'), /Glyph index\s*2999/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('font: WOFF is read by opentype.js and WOFF2 is drawn by the browser with a header-only details panel', async () => {
  const woff = await open('wrapped.woff');
  await woff.page.waitForSelector('.font-tabs');
  await woff.page.click('#font-tab-details');
  assert.match(await woff.page.textContent('#font-panel-details'), /Wrapped Sample/);
  await woff.page.close();

  const { page, errors } = await open('Main.woff2');
  await page.waitForSelector('.font-tabs');
  assert.equal(await page.evaluate(() => [...document.fonts].some((f) => f.status === 'loaded')), true);
  await page.click('#font-tab-details');
  const details = await page.textContent('#font-panel-details');
  assert.match(details, /WOFF2/);
  assert.match(details, /cannot be read from this container/);
  await page.click('#font-tab-characters');
  await page.waitForSelector('#font-panel-characters .font-cell');
  assert.deepEqual(errors, []);
  await page.close();
});

test('font: truncated and absurd-glyph-count files give a message or a bounded grid, never a hang', async () => {
  const cut = await open('truncated.otf');
  await cut.page.waitForSelector('.font-messages p');
  assert.match(await cut.page.textContent('.font-messages'), /could not/i);
  await cut.page.close();

  const { page } = await open('absurd.ttf');
  await page.waitForFunction(() => document.querySelector('.font-tabs') || document.querySelector('.font-messages p'), null, { timeout: 15000 });
  if (await page.$('.font-tabs')) {
    await page.click('#font-tab-glyphs').catch(() => {});
    assert.ok((await page.$$eval('.font-cell', (c) => c.length)) < 400);
  }
  await page.close();
});

test('fonts work under the strict page policy', async () => {
  for (const name of ['big.otf', 'Main.woff2']) {
    const { page, errors } = await open(name, '&csp=strict');
    await page.waitForSelector('.font-tabs');
    assert.deepEqual(errors, [], name);
    await page.close();
  }
});

for (const theme of ['Dark+', 'Light+']) {
  test(`${theme}: axe finds no violations in the image, font and details views`, async () => {
    const themeJson = `&themeJson=${encodeURIComponent(JSON.stringify(THEMES[theme]))}`;
    const run = async (page) => {
      await page.waitForTimeout(500); // button colour transitions must finish before contrast is measured
      await page.addScriptTag({ url: `${env.base}/axe.js` });
      return page.evaluate(async () => {
        const r = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'] } });
        return r.violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(' ')}`));
      });
    };
    const tiff = await open('multi.tiff', themeJson);
    await imageReady(tiff.page);
    await tiff.page.click('#img-details-toggle');
    assert.deepEqual(await run(tiff.page), [], 'tiff');
    await tiff.page.close();
    const psd = await open('doc.psd', themeJson);
    await imageReady(psd.page);
    await psd.page.click('#img-details-toggle');
    await psd.page.waitForSelector('.raster-layers');
    assert.deepEqual(await run(psd.page), [], 'psd');
    await psd.page.close();
    const font = await open('small.ttf', themeJson);
    await font.page.waitForSelector('.font-tabs');
    for (const tab of ['specimen', 'glyphs', 'characters', 'details']) {
      await font.page.click(`#font-tab-${tab}`);
      assert.deepEqual(await run(font.page), [], `font ${tab}`);
    }
    await font.page.close();
  });
}
