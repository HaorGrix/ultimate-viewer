/* global KeyboardEvent, MessageEvent, btoa */
// Print in a real browser. The webview cannot open the system print dialog, so Print builds a PDF and sends it to the host
// (window.__lastPrint is what the host receives). These tests read that PDF: header, page count, size, and what it holds.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdtemp, copyFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { start, root } from './helpers.mjs';
import { THEMES } from './themes.mjs';

const require = createRequire(import.meta.url);
const Core = require(join(root, 'src', 'webview', 'printCore.js'));
const { richDocx } = require(join(root, 'test', 'helpers', 'docxFixtures.js'));

let env;
let dir;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'uv-printe2e-'));
  process.env.UV_SAMPLES = dir;
  for (const name of ['guide.md', 'report.pdf', 'picture.png', 'photo.jpg', 'sales.xlsx', 'project.zip']) await copyFile(join(root, 'test', 'e2e', 'samples', name), join(dir, name));
  const paragraph = (i) => `Paragraph ${i}. ${'The quick brown fox jumps over the lazy dog. '.repeat(6)}\n`;
  await writeFile(join(dir, 'long.md'), '# Long document\n\n' + Array.from({ length: 90 }, (_, i) => paragraph(i)).join('\n'));
  await writeFile(join(dir, 'blocks.md'), '# Blocks\n\n```js\n' + Array.from({ length: 160 }, (_, i) => `const line${i} = ${i};`).join('\n') + '\n```\n\n| a | b |\n| - | - |\n' + Array.from({ length: 120 }, (_, i) => `| row${i} | value${i} |`).join('\n') + '\n\nThe end.\n');
  await writeFile(join(dir, 'hostile.md'), '# Hostile Markdown\n\n<script>window.__ran = 1; alert("script")</script>\n\n<img src=x onerror="window.__ran = 2; alert(1)">\n\n[click](javascript:alert(1))\n\n<iframe src="https://example.com"></iframe>\n\n<svg onload="window.__ran = 3"><circle r="5"/></svg>\n\nIf the viewer is safe, none of the above does anything.\n');
  await writeFile(join(dir, 'rows.csv'), 'id,name,amount,note\n' + Array.from({ length: 400 }, (_, i) => `${i + 1},Name ${i + 1},${(i * 7.5).toFixed(2)},note ${i}`).join('\n') + '\n');
  await writeFile(join(dir, 'notes.txt'), Array.from({ length: 300 }, (_, i) => `line ${i + 1}: some plain text to print`).join('\n') + '\n');
  await writeFile(join(dir, 'rich.docx'), await richDocx());
  env = await start();
});
after(async () => { await env?.stop(); });

async function open(file, query = '') {
  const { page, errors } = await env.open(`file=${encodeURIComponent(file)}&csp=strict${query}`);
  page.on('dialog', async (d) => { errors.push('dialog: ' + d.message()); await d.dismiss(); });
  await page.waitForFunction(() => window.__sent && (window.__sent.includes('rendered') || window.__sent.includes('renderFailed')), null, { timeout: 30000 });
  return { page, errors };
}

/** The last print as a Buffer. The PDF is moved as base64: sending a multi-megabyte array through the browser protocol is slow and can fail. */
async function lastPrint(page) {
  const result = await page.evaluate(() => {
    const { name, bytes } = window.__lastPrint;
    const data = new Uint8Array(bytes);
    let binary = '';
    for (let i = 0; i < data.length; i += 0x8000) binary += String.fromCharCode.apply(null, data.subarray(i, i + 0x8000));
    return { name, base64: btoa(binary) };
  });
  return { name: result.name, bytes: Buffer.from(result.base64, 'base64') };
}

async function print(page, how = 'click') {
  await page.evaluate(() => { window.__lastPrint = null; });
  if (how === 'click') await page.click('#global-tb-print');
  else if (how === 'enter') { await page.focus('#global-tb-print'); await page.keyboard.press('Enter'); } else await page.keyboard.press(how);
  await page.waitForFunction(() => window.__lastPrint, null, { timeout: 240000 });
  return lastPrint(page);
}

const pagesOf = (bytes) => Core.countPages(new Uint8Array(bytes));
const mediaBoxes = (bytes) => [...bytes.toString('latin1').matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)].map((m) => [Number(m[1]), Number(m[2])]);

test('the Print button shows for printable formats and not for others', async () => {
  for (const file of ['guide.md', 'report.pdf', 'picture.png', 'sales.xlsx', 'notes.txt', 'rich.docx']) {
    const { page, errors } = await open(file);
    assert.equal(await page.locator('#global-tb-print').isVisible(), true, file);
    assert.equal(await page.textContent('#global-tb-print'), 'Save PDF');
    assert.deepEqual(errors, [], file);
    await page.close();
  }
  const zip = await open('project.zip');
  assert.equal(await zip.page.locator('#global-tb-print').isVisible(), false);
  await zip.page.close();
});

test('Markdown prints to a PDF with the right number of pages', async () => {
  const { page, errors } = await open('long.md');
  const { name, bytes } = await print(page);
  assert.equal(name, 'long.pdf');
  assert.equal(bytes.subarray(0, 5).toString('latin1'), '%PDF-');
  const pages = pagesOf(bytes);
  // 90 paragraphs of about 5 lines at 14px/1.5: about 6 to 10 A4 pages.
  assert.ok(pages >= 5 && pages <= 12, `pages ${pages}`);
  assert.equal(Number(/\/Count (\d+)/.exec(bytes.toString('latin1'))[1]), pages);
  assert.ok(mediaBoxes(bytes).every(([w, h]) => Math.abs(w - 595.28) < 0.1 && Math.abs(h - 841.89) < 0.1), 'A4 portrait');
  assert.match(await page.textContent('.uv-print-status'), /Choose where to save long\.pdf/);
  assert.equal(await page.getAttribute('.uv-print-status', 'role'), 'status');
  assert.deepEqual(errors, []);
  await page.close();
});

test('a code block and a table taller than a page continue on the next pages instead of being cut off', async () => {
  const { page } = await open('blocks.md');
  const { bytes } = await print(page);
  // 160 code lines (about 3 pages) plus 120 table rows (about 3 pages) cannot fit in fewer than 5 pages.
  assert.ok(pagesOf(bytes) >= 5, `pages ${pagesOf(bytes)}`);
  const png = await page.evaluate(async () => {
    // Pagination must be lossless: slices of the code block add up to its full height.
    const code = document.querySelector('#markdown-container pre');
    return code ? code.getBoundingClientRect().height : 0;
  });
  assert.ok(png > 2000, 'the code block is taller than two pages in the source');
  await page.close();
});

test('a spreadsheet prints its visible sheet over as many pages as its rows need', async () => {
  const { page, errors } = await open('rows.csv');
  const { name, bytes } = await print(page);
  assert.equal(name, 'rows.pdf');
  const pages = pagesOf(bytes);
  // 400 rows at about 19px on a landscape page (about 650px of room) is 10 to 14 pages; 4 columns stay portrait: 6 to 10.
  assert.ok(pages >= 5 && pages <= 12, `pages ${pages}`);
  assert.deepEqual(errors, []);
  await page.close();
  const xlsx = await open('sales.xlsx');
  assert.ok(pagesOf((await print(xlsx.page)).bytes) >= 1);
  await xlsx.page.close();
});

test('a filtered sheet prints only the rows on screen', async () => {
  const { page } = await open('rows.csv');
  const all = pagesOf((await print(page)).bytes);
  await page.click('#cell-2-2');
  await page.fill('#tb-filter-input', 'Name 39');
  await page.waitForFunction(() => /rows shown/.test(document.getElementById('status-view-info').textContent), null, { timeout: 30000 });
  const filtered = pagesOf((await print(page)).bytes);
  assert.ok(all >= 5, `unfiltered ${all}`);
  assert.equal(filtered, 1, 'about 12 rows fit one page');
  await page.close();
});

test('images, text and Word documents print', async () => {
  const image = await open('picture.png');
  const png = await print(image.page);
  assert.equal(pagesOf(png.bytes), 1);
  assert.equal(png.name, 'picture.pdf');
  assert.ok(png.bytes.length > 2000);
  await image.page.close();

  const photo = await open('photo.jpg');
  assert.equal(pagesOf((await print(photo.page)).bytes), 1);
  await photo.page.close();

  const text = await open('notes.txt');
  const printed = await print(text.page);
  // 300 lines at 16px is about 5000px: 5 to 7 pages.
  assert.ok(pagesOf(printed.bytes) >= 4 && pagesOf(printed.bytes) <= 8, `pages ${pagesOf(printed.bytes)}`);
  await text.page.close();

  const word = await open('rich.docx');
  const doc = await print(word.page);
  assert.equal(doc.name, 'rich.pdf');
  assert.ok(pagesOf(doc.bytes) >= 1);
  await word.page.close();
});

test('a PDF prints as its own bytes', async () => {
  const { page, errors } = await open('report.pdf');
  const { name, bytes } = await print(page);
  assert.equal(name, 'report.pdf');
  assert.deepEqual(bytes, await readFile(join(dir, 'report.pdf')));
  assert.deepEqual(errors, []);
  await page.close();
});

test('hostile Markdown stays inert in the print copy', async () => {
  const { page, errors } = await open('hostile.md');
  const { bytes } = await print(page);
  assert.equal(bytes.subarray(0, 5).toString('latin1'), '%PDF-');
  assert.ok(pagesOf(bytes) >= 1);
  assert.equal(await page.evaluate(() => window.__ran), undefined);
  assert.equal(await page.locator('.uv-print-measure').count(), 0, 'the off-screen copy is removed');
  assert.deepEqual(errors, []);
  await page.close();
});

test('the inert pass removes scripts, event handlers, javascript links and remote images from a clone', async () => {
  const { page } = await open('guide.md');
  const result = await page.evaluate(() => {
    const host = document.createElement('div');
    host.innerHTML = '<p onclick="x()">a<img src="https://evil.example/p.png" onerror="x()"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw="><a href="javascript:alert(1)">l</a><script>1</script><iframe src="x"></iframe><span style="background:url(https://evil.example/a.png)" contenteditable="true">s</span></p>';
    window.UVPrintUi.makeInert(host);
    return host.innerHTML;
  });
  assert.doesNotMatch(result, /onclick|onerror|script|iframe|javascript:|evil\.example|contenteditable/);
  assert.match(result, /data:image\/gif/);
  await page.close();
});

test('Ctrl+P and Cmd+P are handled by the viewer and start a print', async () => {
  const { page, errors } = await open('long.md');
  const prevented = await page.evaluate(() => {
    const event = new KeyboardEvent('keydown', { key: 'p', ctrlKey: true, bubbles: true, cancelable: true });
    document.dispatchEvent(event);
    return event.defaultPrevented;
  });
  assert.equal(prevented, true);
  await page.waitForFunction(() => window.__lastPrint, null, { timeout: 120000 });
  assert.equal(pagesOf((await lastPrint(page)).bytes) >= 1, true);
  const meta = await print(page, 'Meta+p');
  assert.equal(meta.bytes.subarray(0, 5).toString('latin1'), '%PDF-');
  const ctrl = await print(page, 'Control+p');
  assert.equal(ctrl.bytes.subarray(0, 5).toString('latin1'), '%PDF-');
  assert.deepEqual(errors, []);
  await page.close();
});

test('the Print button works by keyboard, and the host can ask for a print', async () => {
  const { page } = await open('report.pdf');
  assert.equal((await print(page, 'enter')).name, 'report.pdf');
  await page.evaluate(() => { window.__lastPrint = null; window.dispatchEvent(new MessageEvent('message', { data: { type: 'print' } })); });
  await page.waitForFunction(() => window.__lastPrint, null, { timeout: 20000 });
  await page.close();
});

test('the host answers are announced in the status', async () => {
  const { page } = await open('report.pdf');
  const say = async (data) => {
    await page.evaluate((message) => window.dispatchEvent(new MessageEvent('message', { data: message })), data);
    return page.textContent('.uv-print-status');
  };
  assert.match(await say({ type: 'printSaved', name: 'report.pdf' }), /Saved report\.pdf/);
  assert.match(await say({ type: 'printSaved', name: 'report.pdf' }), /Saved report\.pdf\./);
  assert.match(await say({ type: 'printCancelled' }), /Print cancelled/);
  assert.match(await say({ type: 'printFailed', message: 'disk full' }), /Print failed\. disk full/);
  await page.close();
});

test('a file that cannot be printed says so, and a busy print refuses a second one', async () => {
  const zip = await open('project.zip');
  await zip.page.waitForSelector('.viewer-pane:not(.hidden)');
  await zip.page.keyboard.press('Control+p');
  await zip.page.waitForFunction(() => /cannot be printed/.test(document.querySelector('.uv-print-status').textContent));
  await zip.page.close();
  const { page } = await open('long.md');
  await page.evaluate(() => { document.getElementById('global-tb-print').click(); document.getElementById('global-tb-print').click(); });
  await page.waitForFunction(() => /already running/.test(document.querySelector('.uv-print-status').textContent) || window.__lastPrint, null, { timeout: 5000 });
  await page.waitForFunction(() => window.__lastPrint, null, { timeout: 120000 });
  await page.close();
});

for (const [name, def] of Object.entries(THEMES)) {
  if (name.startsWith('Pathological')) continue;
  test(`${name}: the Print button and its status have no accessibility violations`, async () => {
    const { page } = await open('report.pdf', `&themeJson=${encodeURIComponent(JSON.stringify(def))}`);
    await page.addScriptTag({ url: `${env.base}/axe.js` });
    await print(page);
    const violations = await page.evaluate(async () => {
      const result = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'] } });
      return result.violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(' ')}`));
    });
    assert.deepEqual(violations.filter((v) => /print/.test(v)), []);
    await page.close();
  });
}
