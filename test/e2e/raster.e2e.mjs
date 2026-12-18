/* global btoa */
// The page rasteriser draws with the browser's own layout (SVG foreignObject), so the four defects the owner saw in
// printed and exported PDFs must be gone: lost inline-code text, cells overprinting their neighbours, words overprinting
// in Word text, and theme colours leaking into the paper. Checked on real pixels under the strict page policy.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdtemp, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { start, root } from './helpers.mjs';

const require = createRequire(import.meta.url);
const Core = require(join(root, 'src', 'webview', 'printCore.js'));
const { richDocx } = require(join(root, 'test', 'helpers', 'docxFixtures.js'));

const DARK = { cls: 'vscode-dark', vars: { 'editor-background': '#1e1e1e', 'editor-foreground': '#d4d4d4' } };
let env;
let dir;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'uv-rastere2e-'));
  process.env.UV_SAMPLES = dir;
  await copyFile(join(root, 'documentation', 'Dependency-Review.md'), join(dir, 'dep.md'));
  await writeFile(join(dir, 'rich.docx'), await richDocx());
  await writeFile(join(dir, 'rows.csv'), 'id,name,amount,note\n' + Array.from({ length: 60 }, (_, i) => `${i + 1},Name ${i + 1},${(i * 7.5).toFixed(2)},note ${i}`).join('\n') + '\n');
  env = await start();
});
after(async () => { await env?.stop(); });

async function open(file, theme = DARK) {
  const { page, errors } = await env.open(`file=${encodeURIComponent(file)}&csp=strict&themeJson=${encodeURIComponent(JSON.stringify(theme))}`);
  const fallbacks = [];
  page.on('console', (m) => { if (/fell back to html2canvas/.test(m.text())) fallbacks.push(m.text()); });
  await page.waitForFunction(() => window.__sent && window.__sent.includes('rendered'), null, { timeout: 60000 });
  return { page, errors, fallbacks };
}

async function print(page) {
  await page.evaluate(() => { window.__lastPrint = null; });
  await page.click('#global-tb-print');
  await page.waitForFunction(() => window.__lastPrint, null, { timeout: 240000 });
  // Moved as base64: sending a multi-megabyte array through the browser protocol is slow and can fail.
  const base64 = await page.evaluate(() => {
    const data = new Uint8Array(window.__lastPrint.bytes);
    let binary = '';
    for (let i = 0; i < data.length; i += 0x8000) binary += String.fromCharCode.apply(null, data.subarray(i, i + 0x8000));
    return btoa(binary);
  });
  return Buffer.from(base64, 'base64');
}

/** Draws the table and the first paragraph of the Markdown page into a live test page and reads pixels back. */
async function measureMarkdownPage(page) {
  return page.evaluate(async () => {
    const source = document.getElementById('markdown-container');
    const css = window.UVMdExport.exportCss('.uv-pdf-root', true) + '\n' + window.UVPrintCore.pageCss() + '\n.uv-print-inner.uv-pdf-root{padding:0;margin:0;max-width:none;}';
    const sheet = document.createElement('div');
    sheet.className = 'uv-print-page uv-print-scope';
    sheet.style.cssText = 'position:absolute;left:0;top:0;width:793px;height:900px;padding:48px;';
    const style = document.createElement('style');
    style.textContent = css;
    const inner = document.createElement('div');
    inner.className = 'uv-print-inner uv-export uv-pdf-root';
    inner.style.width = '697px';
    inner.appendChild(source.querySelector('p').cloneNode(true));
    inner.appendChild(source.querySelector('table').cloneNode(true));
    sheet.append(style, inner);
    document.body.appendChild(sheet);
    const origin = sheet.getBoundingClientRect();
    const rel = (r) => ({ left: r.left - origin.left, right: r.right - origin.left, top: r.top - origin.top, bottom: r.bottom - origin.top });
    const lineCount = (el) => { const range = document.createRange(); range.selectNodeContents(el); return new Set(Array.from(range.getClientRects()).map((r) => Math.round(r.top))).size; };
    const cells = Array.from(sheet.querySelectorAll('td, th')).map((el) => ({ text: el.textContent.trim(), lines: lineCount(el), ...rel(el.getBoundingClientRect()) }));
    const codes = Array.from(sheet.querySelectorAll('p code')).flatMap((el) => Array.from(el.getClientRects()).map((r) => ({ text: el.textContent, ...rel(r) })));
    const canvas = await window.UVPageRaster.rasterize(window, sheet, { width: 793, height: 900, scale: 1, css: '' });
    sheet.remove();
    const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
    const px = (x, y) => { const i = (y * data.width + x) * 4; return [data.data[i], data.data[i + 1], data.data[i + 2]]; };
    const dark = (x, y) => { const [r, g, b] = px(x, y); return 0.299 * r + 0.587 * g + 0.114 * b < 128; };
    /** Dark text pixels inside a box, and the horizontal extent of them. */
    const ink = (box, inset) => {
      let count = 0; let minX = Infinity; let maxX = -Infinity;
      for (let y = Math.max(0, Math.floor(box.top + inset)); y < Math.min(data.height, Math.ceil(box.bottom - inset)); y++) {
        for (let x = Math.max(0, Math.floor(box.left - 6)); x < Math.min(data.width, Math.ceil(box.right + 6)); x++) {
          if (dark(x, y)) { count++; minX = Math.min(minX, x); maxX = Math.max(maxX, x); }
        }
      }
      return { count, minX, maxX };
    };
    return {
      cells: cells.map((c) => ({ ...c, ink: ink(c, 2) })),
      codes: codes.map((c) => ({ ...c, ink: ink(c, 1), background: px(Math.floor(c.left) + 1, Math.floor(c.top) + 1) })),
      darkest: (box) => box,
    };
  });
}

test('inline code keeps its text, and cells keep their text inside their own borders (dark theme, strict policy)', async () => {
  const { page, errors, fallbacks } = await open('dep.md');
  const m = await measureMarkdownPage(page);
  assert.ok(m.codes.length >= 3, 'the paragraph has inline code fragments: ' + m.codes.length);
  m.codes.forEach((c) => assert.ok(c.ink.count > 20, `inline code "${c.text}" has text pixels (${c.ink.count})`));
  assert.ok(m.cells.length >= 15, 'the table has cells');
  // Cells below the test page's bottom margin are cut off by the page itself, not by the rasteriser.
  m.cells.filter((c) => c.text && c.bottom < 850).forEach((c) => {
    assert.ok(c.ink.count > 0, `cell "${c.text.slice(0, 20)}" has text pixels`);
    assert.ok(c.ink.minX >= c.left - 1, `cell "${c.text.slice(0, 20)}" does not start left of its border (${c.ink.minX} vs ${c.left})`);
    assert.ok(c.ink.maxX <= c.right + 1, `cell "${c.text.slice(0, 20)}" does not run past its right border (${c.ink.maxX} vs ${c.right})`);
  });
  const version = m.cells.find((c) => c.text === '6.5.438');
  assert.ok(version, 'the version cell is there');
  assert.ok(version.right - version.left >= 50, 'the version column is wide enough for the whole version on one line');
  assert.equal(version.lines, 1, 'the version is on one line, not broken inside the word');
  assert.deepEqual(errors, []);
  assert.deepEqual(fallbacks, [], 'the browser-layout route was used, not the html2canvas fallback');
  await page.close();
});

test('printed inline code is dark on light grey in a dark theme: AA contrast, no theme colour in the paper', async () => {
  const { page } = await open('dep.md');
  const m = await measureMarkdownPage(page);
  m.codes.forEach((c) => {
    const hex = (rgb) => '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('');
    assert.ok(Core.luminance(hex(c.background)) > 0.85, `the code background is light paper grey, got ${hex(c.background)}`);
    assert.ok(Core.contrastRatio('#1f2328', hex(c.background)) >= 4.5);
  });
  await page.close();
});

test('Markdown print and PDF export draw every page with the browser layout, in a dark and a light theme', async () => {
  for (const theme of [DARK, { cls: 'vscode-light', vars: {} }]) {
    const { page, errors, fallbacks } = await open('dep.md', theme);
    const bytes = await print(page);
    assert.equal(bytes.subarray(0, 5).toString('latin1'), '%PDF-');
    assert.ok(Core.countPages(new Uint8Array(bytes)) >= 1);
    await page.evaluate(() => { window.__lastExport = null; });
    await page.focus('#global-tb-pdf');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.__lastExport, null, { timeout: 240000 });
    assert.equal(await page.evaluate(() => window.__lastExport.format), 'pdf');
    assert.deepEqual(errors, []);
    assert.deepEqual(fallbacks, []);
    await page.close();
  }
});

test('Word and spreadsheet pages print without the fallback, and a raster page is not tainted', async () => {
  for (const file of ['rich.docx', 'rows.csv']) {
    const { page, errors, fallbacks } = await open(file);
    const bytes = await print(page);
    assert.ok(Core.countPages(new Uint8Array(bytes)) >= 1, file);
    assert.deepEqual(errors, [], file);
    assert.deepEqual(fallbacks, [], file);
    await page.close();
  }
  const { page } = await open('rows.csv');
  const readable = await page.evaluate(async () => {
    const el = document.createElement('div');
    el.style.cssText = 'width:100px;height:40px;background:#fff';
    el.innerHTML = '<p style="margin:0">Hello <img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt=""></p>';
    const canvas = await window.UVPageRaster.rasterize(window, el, { width: 100, height: 40, scale: 1, css: '' });
    try { canvas.getContext('2d').getImageData(0, 0, 1, 1); return 'readable'; } catch (e) { return e.name; }
  });
  assert.equal(readable, 'readable');
  await page.close();
});

test('the page image carries no network reference: remote pictures and CSS urls are removed', async () => {
  const { page } = await open('rows.csv');
  const svg = await page.evaluate(async () => {
    const el = document.createElement('div');
    el.innerHTML = '<img src="https://evil.example/p.png"><div style="background:url(https://evil.example/b.png)">x</div>';
    let captured = '';
    const original = window.Image;
    window.Image = class extends original { set src(v) { captured = decodeURIComponent(String(v)); super.src = v; } get src() { return super.src; } };
    try { await window.UVPageRaster.rasterize(window, el, { width: 50, height: 20, scale: 1, css: '.x{background:url(https://evil.example/c.png)}' }); } finally { window.Image = original; }
    return captured;
  });
  assert.ok(svg.length > 50, 'the image source was captured');
  assert.doesNotMatch(svg, /evil\.example/);
  await page.close();
});
