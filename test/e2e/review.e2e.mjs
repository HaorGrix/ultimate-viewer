/* global MessageEvent */
// Review changes in a real browser. The host is faked as in the other e2e files: the test sends the same reviewState
// and reviewImageData messages the real host sends and checks what the page draws and posts back.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdtemp, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { createRequire } from 'node:module';
import { start, root } from './helpers.mjs';

const require = createRequire(import.meta.url);
const ExcelJS = require(join(root, 'src', 'webview', 'libs', 'exceljs.min.js'));

let env;
let dir;

function crc32(buf) {
  let c;
  let crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
const chunk = (type, data) => {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
};
/** A synthetic RGBA PNG: solid colour with optional rectangles { x, y, w, h, rgba }. */
function png(width, height, base, rects = []) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    for (let x = 0; x < width; x++) {
      const hit = rects.find((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);
      const px = hit ? hit.rgba : base;
      raw.set(px, y * (width * 4 + 1) + 1 + x * 4);
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'uv-review-'));
  process.env.UV_SAMPLES = dir;
  await copyFile(join(root, 'test', 'e2e', 'samples', 'report.pdf'), join(dir, 'report.pdf'));
  await writeFile(join(dir, 'notes.md'), '# Notes\n\nline one\nline two\n');
  await writeFile(join(dir, 'rows.csv'), 'id,name\n1,a\n2,b\n3,c\n');
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet('First').addRows([['a', 'b'], [1, 2]]);
  wb.addWorksheet('Second').addRows([['x', 'y'], [3, 4]]);
  await writeFile(join(dir, 'book.xlsx'), Buffer.from(await wb.xlsx.writeBuffer()));
  await writeFile(join(dir, 'pic.png'), png(16, 16, [0, 0, 255, 255], [{ x: 2, y: 2, w: 4, h: 4, rgba: [255, 0, 0, 255] }]));
  env = await start();
});
after(async () => { await env?.stop(); });

const settle = (page, from = 0) => page.waitForFunction((n) => window.__sent.filter((t) => t === 'rendered' || t === 'renderFailed').length > n, from, { timeout: 20000 });
async function open(file, query = '') {
  const { page, errors } = await env.open(`file=${encodeURIComponent(file)}${query}`);
  await settle(page);
  return { page, errors };
}
const host = (page, data) => page.evaluate((d) => window.dispatchEvent(new MessageEvent('message', { data: d })), data);
const posted = (page, type) => page.evaluate((t) => (window.__posted || []).filter((m) => m.type === t), type);
const baselines = [{ kind: 'previous', available: true, bytes: 10 }, { kind: 'git', available: false }, { kind: 'saved', available: true, bytes: 12 }];
const state = (extra) => ({ type: 'reviewState', enabled: true, autoShowChip: true, baselines, undoRevert: false, textual: true, ...extra });
const lineSummary = {
  status: 'changed', engine: 'lines', headline: { area: 'lines', count: 2 }, sizeBefore: 10, sizeAfter: 12,
  groups: [{ area: 'lines', total: 2, items: [
    { change: 'changed', location: 'line 3', before: 'line one', after: 'LINE ONE', place: { kind: 'line', line: 3 } },
    { change: 'added', location: 'line 5', after: 'new', place: { kind: 'line', line: 5 } },
  ] }],
  unified: '--- a/notes.md\n+++ b/notes.md\n@@ -1 +1 @@\n-line one\n+LINE ONE\n',
};

test('the Changes button stays hidden until the host enables review, then a reload shows the chip and announces it', async () => {
  const { page, errors } = await open('notes.md');
  assert.equal(await page.isHidden('#global-tb-review'), true);
  await host(page, state({ baselines: baselines.slice(0, 1) }));
  assert.equal(await page.isVisible('#global-tb-review'), true);
  assert.equal(await page.isHidden('#uv-review-chip'), true);
  await host(page, state({ auto: true, baseline: 'previous', summary: lineSummary }));
  assert.equal(await page.textContent('#uv-review-chip'), 'Changed lines: 2');
  assert.match(await page.textContent('#uv-review-live'), /The file changed\. Changed lines: 2/);
  assert.equal(await page.getAttribute('#uv-review-live', 'aria-live'), 'polite');
  assert.match(await page.textContent('#global-tb-review'), /Changes.*Changed lines: 2/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('autoShowChip off keeps the chip hidden', async () => {
  const { page } = await open('notes.md');
  await host(page, state({ autoShowChip: false, auto: true, baseline: 'previous', summary: lineSummary }));
  assert.equal(await page.isHidden('#uv-review-chip'), true);
  await page.close();
});

test('the panel lists changes with old and new text, is a labelled dialog and works from the keyboard', async () => {
  const { page } = await open('notes.md');
  await host(page, state({ auto: true, baseline: 'previous', summary: lineSummary }));
  await page.focus('#global-tb-review');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#uv-review:not(.hidden)');
  assert.equal(await page.getAttribute('#uv-review', 'role'), 'dialog');
  assert.ok(await page.getAttribute('#uv-review', 'aria-label'));
  assert.equal(await page.getAttribute('#global-tb-review', 'aria-expanded'), 'true');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'uv-review-baseline');
  const text = await page.textContent('#uv-review-body');
  assert.match(text, /Lines \(2\)/);
  assert.match(text, /line one/);
  assert.match(text, /LINE ONE/);
  assert.equal(await page.textContent('#uv-review-headline'), 'Changed lines: 2');
  const options = await page.$$eval('#uv-review-baseline option', (o) => o.map((x) => `${x.value}:${x.disabled}`));
  assert.deepEqual(options, ['previous:false', 'git:true', 'saved:false']);
  await page.keyboard.press('Escape');
  await page.waitForSelector('#uv-review.hidden', { state: 'attached' });
  assert.equal(await page.evaluate(() => document.activeElement.id), 'global-tb-review');
  await page.close();
});

test('Go to shows the place as text when the viewer has no goTo, and calls goTo when it has', async () => {
  const { page } = await open('notes.md');
  await host(page, state({ baseline: 'previous', summary: lineSummary }));
  // Text files now have a goTo hook of their own (links to a place): take it away to test the viewer without one.
  await page.evaluate(() => {
    const entry = window.UVRegistry.all().find((e) => e.paneId === document.querySelector('.viewer-pane:not(.hidden)').id);
    delete entry.goTo;
  });
  await page.click('#global-tb-review');
  await page.click('.uv-review-go >> nth=0');
  assert.equal(await page.textContent('#uv-review-live'), 'line 3');
  await page.evaluate(() => {
    window.__goto = [];
    const entry = window.UVRegistry.all().find((e) => e.paneId === document.querySelector('.viewer-pane:not(.hidden)').id);
    entry.goTo = (ctx, place) => window.__goto.push(place);
  });
  await page.click('.uv-review-go >> nth=1');
  assert.deepEqual(await page.evaluate(() => window.__goto), [{ kind: 'line', line: 5 }]);
  await page.close();
});

test('Accept, Revert, Undo revert and the copy buttons post and copy the right things', async () => {
  const { page } = await open('notes.md');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => undefined);
  await host(page, state({ auto: true, baseline: 'previous', summary: lineSummary }));
  await page.click('#global-tb-review');
  await page.selectOption('#uv-review-baseline', 'saved');
  assert.deepEqual((await posted(page, 'reviewCompare')).at(-1), { type: 'reviewCompare', baseline: 'saved' });
  await host(page, state({ baseline: 'saved', summary: lineSummary }));
  await page.click('#uv-review-revert');
  assert.equal((await posted(page, 'reviewRevert')).at(-1).baseline, 'saved');
  await host(page, state({ baseline: 'saved', summary: lineSummary, undoRevert: true, notice: { code: 'reverted' } }));
  assert.match(await page.textContent('#uv-review-notice'), /reverted/);
  await page.click('#uv-review-undo');
  assert.equal((await posted(page, 'reviewUndoRevert')).length, 1);
  await page.click('#uv-review-copy-diff');
  await page.waitForFunction(() => /Copied the unified diff|Could not copy/.test(document.getElementById('uv-review-notice').textContent));
  await page.click('#uv-review-accept');
  assert.equal((await posted(page, 'reviewAccept')).length, 1);
  assert.equal(await page.isHidden('#uv-review-chip'), true);
  await host(page, state({ baseline: 'previous', summary: { status: 'identical', engine: 'lines', headline: { area: 'mixed', count: 0 }, groups: [], sizeBefore: 1, sizeAfter: 1 }, notice: { code: 'accepted' } }));
  assert.match(await page.textContent('#uv-review-headline'), /No changes against this version/);
  await page.close();
});

test('too large, failed and unsupported results are explained, with the cap shown', async () => {
  const { page } = await open('notes.md');
  await host(page, state({ baseline: 'previous', summary: { status: 'too-large', engine: 'lines', headline: { area: 'mixed', count: 0 }, groups: [], cap: 200000, capUnit: 'lines', message: 'Too large to compare.', sizeBefore: 1, sizeAfter: 2 } }));
  await page.click('#global-tb-review');
  assert.match(await page.textContent('#uv-review-headline'), /Too large to compare\. Limit: 200000 lines\./);
  await host(page, state({ baseline: 'previous', summary: { status: 'failed', engine: 'pages', headline: { area: 'mixed', count: 0 }, groups: [], message: 'The PDF is damaged.', sizeBefore: 1, sizeAfter: 2 } }));
  assert.match(await page.textContent('#uv-review-headline'), /Could not compare: The PDF is damaged\./);
  await page.close();
});

test('a CSV change outlines the changed cells with a theme token and Clear highlights removes them', async () => {
  const { page } = await open('rows.csv');
  const summary = { status: 'changed', engine: 'cells', headline: { area: 'cells', count: 1 }, sizeBefore: 1, sizeAfter: 2, marks: [{ sheet: '', cells: [[3, 2]] }], groups: [{ area: 'cells', total: 1, items: [{ change: 'changed', location: 'B3', before: 'b', after: 'B', place: { kind: 'cell', sheet: '', row: 3, col: 2 } }] }] };
  await host(page, state({ auto: true, baseline: 'previous', summary }));
  assert.equal(await page.textContent('#uv-review-chip'), 'Changed cells: 1');
  await page.waitForSelector('#uv-review-marks', { state: 'attached' });
  assert.match(await page.textContent('#uv-review-marks'), /#cell-3-2 \{ outline: 2px solid var\(--uv-accent\)/);
  assert.match(await page.$eval('#cell-3-2', (el) => getComputedStyle(el).outlineStyle), /solid/);
  await page.click('#global-tb-review');
  await page.click('#uv-review-clear');
  assert.equal(await page.$('#uv-review-marks'), null);
  await page.close();
});

test('workbook marks apply to the sheet on screen and follow the sheet tabs', async () => {
  const { page } = await open('book.xlsx');
  const summary = { status: 'changed', engine: 'cells', headline: { area: 'cells', count: 1 }, sizeBefore: 1, sizeAfter: 2, marks: [{ sheet: 'Second', cells: [[2, 1]] }], groups: [{ area: 'cells', total: 1, items: [{ change: 'changed', location: 'Second!A2', before: '3', after: '9', place: { kind: 'cell', sheet: 'Second', row: 2, col: 1 } }] }] };
  await host(page, state({ auto: true, baseline: 'previous', summary }));
  assert.equal(await page.$('#uv-review-marks'), null, 'first sheet is on screen, nothing marked');
  await page.click('#sheet-tabs .tab:nth-child(2)');
  await page.waitForSelector('#uv-review-marks', { state: 'attached' });
  assert.match(await page.textContent('#uv-review-marks'), /#cell-2-1/);
  await page.close();
});

test('a PDF result lists the changed pages in the chip', async () => {
  const { page } = await open('report.pdf');
  const summary = { status: 'changed', engine: 'pages', headline: { area: 'pages', count: 2, list: [2, 5] }, sizeBefore: 1, sizeAfter: 2, groups: [{ area: 'pages', total: 2, items: [{ change: 'changed', location: 'page 2', before: 'a', after: 'b', place: { kind: 'page', page: 2 } }, { change: 'changed', location: 'page 5', before: 'c', after: 'd', place: { kind: 'page', page: 5 } }] }] };
  await host(page, state({ auto: true, baseline: 'previous', summary }));
  assert.equal(await page.textContent('#uv-review-chip'), 'Changed pages: 2, 5');
  await page.close();
});

test('a picture change: the pixel count is exact and the three views work', async () => {
  const { page } = await open('pic.png');
  const summary = { status: 'changed', engine: 'image', headline: { area: 'image', count: 1 }, sizeBefore: 1, sizeAfter: 2, image: { before: { format: 'png', width: 16, height: 16 }, after: { format: 'png', width: 16, height: 16 } }, groups: [] };
  await host(page, state({ auto: true, baseline: 'previous', summary }));
  await page.click('#global-tb-review');
  await page.waitForFunction(() => (window.__posted || []).some((m) => m.type === 'reviewImage'));
  assert.equal((await posted(page, 'reviewImage')).at(-1).baseline, 'previous');
  // The earlier picture is the current one with a 3 x 3 block (9 pixels) moved: red 4 x 4 at (2,2) becomes red 4 x 4 at (3,3).
  const earlier = png(16, 16, [0, 0, 255, 255], [{ x: 3, y: 3, w: 4, h: 4, rgba: [255, 0, 0, 255] }]).toString('base64');
  await host(page, { type: 'reviewImageData', baseline: 'previous', base64: earlier });
  await page.waitForSelector('#uv-review-pixels');
  // Two 4 x 4 squares overlapping in a 3 x 3 area: 16 + 16 - 2 * 9 = 14 pixels differ.
  assert.match(await page.textContent('#uv-review-pixels'), /Changed pixels: 14 \(5\.5%\)/);
  assert.equal(await page.$$eval('#uv-review-stage canvas', (c) => c.length), 2);
  await page.click('#uv-review-image button:has-text("Swipe")');
  assert.equal(await page.isVisible('#uv-review-slider'), true);
  await page.fill('#uv-review-slider', '25');
  assert.match(await page.$eval('#uv-review-stage canvas:last-child', (c) => c.style.clipPath), /75%/);
  await page.click('#uv-review-image button:has-text("Difference")');
  assert.equal(await page.$eval('#uv-review-stage canvas.uv-review-heat', (c) => c.getAttribute('aria-label')), 'Difference heat map');
  const heat = await page.$eval('#uv-review-stage canvas.uv-review-heat', (c) => {
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
    return n;
  });
  assert.equal(heat, 14);
  await page.close();
});

test('a missing or oversized earlier picture is explained', async () => {
  const { page } = await open('pic.png');
  await host(page, state({ baseline: 'previous', summary: { status: 'changed', engine: 'image', headline: { area: 'image', count: 1 }, sizeBefore: 1, sizeAfter: 2, groups: [], image: { before: null, after: null } } }));
  await page.click('#global-tb-review');
  await host(page, { type: 'reviewImageData', baseline: 'previous', base64: null, reason: 'too-large' });
  assert.match(await page.textContent('#uv-review-image'), /too large to compare here/);
  await page.close();
});

test('the panel fits a 320 px wide window and Bengali strings are used', async () => {
  const { page } = await env.open('file=notes.md&lang=bn', { width: 320, height: 640 });
  await settle(page);
  await host(page, state({ auto: true, baseline: 'previous', summary: lineSummary }));
  assert.equal(await page.textContent('#uv-review-chip'), 'বদলানো লাইন: 2');
  await page.click('#global-tb-review');
  const box = await page.$eval('#uv-review', (el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right }; });
  assert.ok(box.left >= 0 && box.right <= 320, JSON.stringify(box));
  const wide = await page.evaluate(() => Array.from(document.querySelectorAll('#uv-review, #uv-review *')).filter((e) => e.getBoundingClientRect().right > 321 && e.offsetParent).map((e) => e.id || e.className).slice(0, 8));
  assert.deepEqual(wide, []);
  assert.equal(await page.textContent('#uv-review-accept'), 'গ্রহণ করুন');
  const small = await page.$$eval('#uv-review button', (b) => b.filter((x) => x.offsetParent && x.getBoundingClientRect().height < 24).length);
  assert.equal(small, 0);
  await page.close();
});
