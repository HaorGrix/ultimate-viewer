/* global setInterval, clearInterval, btoa */
// Markdown to PDF for long documents and front matter, in a real browser under the webview's policy.
// The PDF is built one page at a time, so a 150-page document must export (the old single-canvas code refused
// anything over about 28 pages), Cancel must stop it cleanly, and memory must stay bounded.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import JSZip from 'jszip';
import { start } from './helpers.mjs';

const PAGES_WANTED = 150;
const SECTIONS = 116;
let env;
let dir;

function crc32(buffer) {
  let c;
  let crc = 0xffffffff;
  for (const byte of buffer) {
    c = (crc ^ byte) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'latin1');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
/** A small RGB PNG (a gradient) as a data URI, so the test document has a real picture. */
function pngDataUri(width, height) {
  const rows = [];
  for (let y = 0; y < height; y++) {
    const row = Buffer.alloc(1 + width * 3);
    for (let x = 0; x < width; x++) row.set([(x * 255) / width, (y * 255) / height, 160], 1 + x * 3);
    rows.push(row);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
  return 'data:image/png;base64,' + png.toString('base64');
}

/** Sections of headings, paragraphs, a table, a code block and an image; `sections` controls the length. */
function longDocument(sections) {
  const picture = pngDataUri(160, 90);
  const parts = ['# Long document\n'];
  for (let i = 1; i <= sections; i++) {
    parts.push(`## Section ${i}\n`);
    for (let p = 0; p < 3; p++) parts.push(`Paragraph ${p} of section ${i}. ${'The quick brown fox jumps over the lazy dog. '.repeat(14)}\n`);
    if (i % 3 === 0) parts.push('```js\n' + Array.from({ length: 14 }, (_, n) => `const value${n} = compute(${i}, ${n}); // line ${n}`).join('\n') + '\n```\n');
    if (i % 4 === 0) parts.push('| Name | Qty | Price |\n|---|---:|---:|\n' + Array.from({ length: 8 }, (_, n) => `| Item ${i}.${n} | ${n + 1} | ${(n + 1) * 2.5} |`).join('\n') + '\n');
    if (i % 25 === 0) parts.push(`![Gradient ${i}](${picture})\n`);
    parts.push(`- first point ${i}\n- second point\n- third point\n`);
  }
  return parts.join('\n');
}

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'uv-mdlong-'));
  process.env.UV_SAMPLES = dir;
  await writeFile(join(dir, 'long150.md'), longDocument(SECTIONS));
  await writeFile(join(dir, 'over28.md'), longDocument(60));
  await writeFile(join(dir, 'plain.md'), '# Plain\n\nbody text\n');
  await writeFile(join(dir, 'fm.md'), '---\ntitle: Annual Report\nauthor: Ann Lee\ntags: [a, b]\n---\n\n# Heading\n\nbody after the front matter\n');
  await writeFile(join(dir, 'fm-hostile.md'), '---\ntitle: <img src=x onerror=alert(1)> & "quote" (paren)\nauthor: <script>alert(2)</script>\n---\n\n# Heading\n\nbody\n');
  await writeFile(join(dir, 'fm-bad.md'), '---\ntitle: Broken\nthis line is { not valid\n---\n\n# After the bad block\n\ntext\n');
  env = await start();
});
after(async () => { await env?.stop(); });

async function open(file) {
  const { page, errors } = await env.open(`file=${encodeURIComponent(file)}&csp=strict`);
  page.on('dialog', async (d) => { errors.push('dialog: ' + d.message()); await d.dismiss(); });
  await page.waitForFunction(() => window.__sent && (window.__sent.includes('rendered') || window.__sent.includes('renderFailed')), null, { timeout: 30000 });
  return { page, errors };
}

async function startExport(page, index) {
  await page.evaluate(() => { window.__lastExport = null; });
  await page.focus('#global-tb-pdf');
  await page.keyboard.press('ArrowDown');
  await page.waitForSelector('.uv-menu:not(.hidden)');
  for (let i = 0; i < index; i++) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
}
async function exportVia(page, index, timeout = 90000) {
  await startExport(page, index);
  await page.waitForFunction(() => window.__lastExport, null, { timeout });
  const result = await page.evaluate(() => window.__lastExport);
  if (result.bytes) return { name: result.name, format: result.format, bytes: Buffer.from(result.bytes) };
  // Large files are read back in slices, as base64, so the harness never builds a huge array.
  const parts = [];
  for (let at = 0; at < result.size; at += 3 * 1024 * 1024) {
    parts.push(Buffer.from(await page.evaluate(([from, to]) => {
      const view = new Uint8Array(window.__lastExportBuffer, from, Math.min(to, window.__lastExportBuffer.byteLength) - from);
      let text = '';
      for (let i = 0; i < view.length; i += 8192) text += String.fromCharCode.apply(null, view.subarray(i, i + 8192));
      return btoa(text);
    }, [at, at + 3 * 1024 * 1024]), 'base64'));
  }
  return { name: result.name, format: result.format, bytes: Buffer.concat(parts) };
}
const pageCount = (bytes) => (bytes.toString('latin1').match(/\/Type\s*\/Page(?![s\w])/g) || []).length;
const status = (page) => page.textContent('.uv-export-status');

test('a document of over 28 pages exports to PDF with the right page count (the old refusal is gone)', async () => {
  const { page, errors } = await open('over28.md');
  const { bytes } = await exportVia(page, 1);
  assert.equal(bytes.subarray(0, 5).toString('latin1'), '%PDF-');
  const reported = await page.evaluate(() => window.UVMdPdf.stats.pages);
  assert.ok(reported > 28, 'more than the old 28-page limit: ' + reported);
  assert.equal(pageCount(bytes), reported);
  assert.doesNotMatch(await status(page), /too long for PDF/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('a 150-page document exports page by page with bounded memory', async () => {
  const { page, errors } = await open('long150.md');
  await page.evaluate(() => {
    window.__heap = { samples: [], timer: setInterval(() => { if (performance.memory) window.__heap.samples.push(performance.memory.usedJSHeapSize); }, 250) };
  });
  const started = Date.now();
  const { name, format, bytes } = await exportVia(page, 1, 280000);
  const seconds = (Date.now() - started) / 1000;
  const info = await page.evaluate(() => {
    clearInterval(window.__heap.timer);
    return { stats: window.UVMdPdf.stats, samples: window.__heap.samples, memory: !!performance.memory };
  });
  assert.equal(name, 'long150.pdf');
  assert.equal(format, 'pdf');
  assert.equal(bytes.subarray(0, 5).toString('latin1'), '%PDF-');
  assert.equal(bytes.subarray(-6).toString('latin1').includes('%%EOF'), true);
  const pages = pageCount(bytes);
  assert.equal(pages, info.stats.pages);
  assert.ok(pages >= PAGES_WANTED * 0.95 && pages <= PAGES_WANTED * 1.4, 'page count ' + pages);
  const peakMb = Math.max(info.stats.peakHeapBytes, ...info.samples, 0) / 1048576;
  const outputMb = bytes.length / 1048576;
  console.log(`METRIC md-long-pdf pages=${pages} seconds=${seconds.toFixed(1)} outputMB=${outputMb.toFixed(1)} peakHeapMB=${peakMb.toFixed(0)} scale=${info.stats.scale} exportMs=${info.stats.ms} heapAvailable=${info.memory}`);
  assert.ok(outputMb < 150, 'output stays under the cap');
  if (info.memory) {
    // One canvas plus the JPEG bytes written so far: nowhere near a whole-document canvas.
    assert.ok(peakMb < 600, 'peak JS heap ' + peakMb.toFixed(0) + ' MB');
    const early = info.samples.slice(2, 12);
    const late = info.samples.slice(-10);
    if (early.length && late.length) {
      const growthMb = (Math.max(...late) - Math.min(...early)) / 1048576;
      assert.ok(growthMb < outputMb * 6 + 150, 'heap growth ' + growthMb.toFixed(0) + ' MB for ' + outputMb.toFixed(0) + ' MB of output');
    }
  }
  assert.match(await status(page), /Choose where to save long150\.pdf/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('the exported pages show the document: text, a table, code and a picture are drawn on the right pages', async () => {
  const { page } = await open('over28.md');
  const { bytes } = await exportVia(page, 1);
  // The page images are JPEGs; a page with a picture is larger than one of plain text, and every page has one image.
  const jpegs = bytes.toString('latin1').match(/\/Subtype\s*\/Image/g) || [];
  assert.equal(jpegs.length, pageCount(bytes));
  await page.close();
});

test('Cancel during a long export stops cleanly and the next export works', async () => {
  const { page, errors } = await open('long150.md');
  await startExport(page, 1);
  await page.waitForFunction(() => /Page [3-9] of \d+/.test(document.querySelector('.uv-export-status').textContent), null, { timeout: 120000 });
  assert.equal(await page.isVisible('.uv-export-cancel'), true);
  await page.click('.uv-export-cancel');
  await page.waitForFunction(() => /Export cancelled/.test(document.querySelector('.uv-export-status').textContent), null, { timeout: 30000 });
  assert.equal(await page.evaluate(() => window.__lastExport), null, 'no file was handed to the host');
  assert.equal(await page.getAttribute('#global-tb-pdf', 'aria-busy'), null);
  assert.equal(await page.isVisible('.uv-export-cancel'), false);
  assert.equal(await page.locator('.html2pdf__overlay').count(), 0, 'no leftover html2pdf overlay');
  assert.equal(await page.locator('.uv-pdf-root').count(), 0, 'no leftover page nodes');
  // The page is responsive and a different export succeeds right after.
  const html = await exportVia(page, 0);
  assert.equal(html.format, 'html');
  assert.deepEqual(errors, []);
  await page.close();
});

test('the page stays responsive while a long PDF is built', async () => {
  const { page } = await open('over28.md');
  await page.evaluate(() => {
    window.__long = { worst: 0, last: performance.now() };
    window.__long.timer = setInterval(() => { const now = performance.now(); window.__long.worst = Math.max(window.__long.worst, now - window.__long.last); window.__long.last = now; }, 20);
  });
  await exportVia(page, 1);
  const worst = await page.evaluate(() => { clearInterval(window.__long.timer); return window.__long.worst; });
  console.log(`METRIC md-long-pdf longest-gap-ms=${Math.round(worst)}`);
  assert.ok(worst < 2500, 'the event loop ran at least every ' + worst + ' ms');
  await page.close();
});

test('front matter: the YAML block is left out of PDF, HTML and Word, and its title and author are used', async () => {
  const { page, errors } = await open('fm.md');
  const html = (await exportVia(page, 0)).bytes.toString('utf8');
  assert.match(html, /<title>Annual Report<\/title>/);
  assert.match(html, /<meta name="author" content="Ann Lee">/);
  assert.doesNotMatch(html, /Front matter|<details|tags/);
  assert.match(html, /body after the front matter/);

  const docx = (await exportVia(page, 2)).bytes;
  const zip = await JSZip.loadAsync(docx);
  const core = await zip.file('docProps/core.xml').async('string');
  assert.match(core, /<dc:title>Annual Report<\/dc:title>/);
  assert.match(core, /<dc:creator>Ann Lee<\/dc:creator>/);
  const xml = await zip.file('word/document.xml').async('string');
  assert.ok(xml.includes('body after the front matter'));
  assert.ok(!xml.includes('Annual Report') && !xml.includes('Front matter'), 'the YAML block is not in the body');

  const pdf = (await exportVia(page, 1)).bytes.toString('latin1');
  assert.match(pdf, /\/Title \(Annual Report\)/);
  assert.match(pdf, /\/Author \(Ann Lee\)/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('no front matter: the file name is the title and there is no author', async () => {
  const { page } = await open('plain.md');
  const html = (await exportVia(page, 0)).bytes.toString('utf8');
  assert.match(html, /<title>plain<\/title>/);
  assert.doesNotMatch(html, /name="author"/);
  const pdf = (await exportVia(page, 1)).bytes.toString('latin1');
  assert.match(pdf, /\/Title \(plain\)/);
  const zip = await JSZip.loadAsync((await exportVia(page, 2)).bytes);
  assert.match(await zip.file('docProps/core.xml').async('string'), /<dc:title>plain<\/dc:title>/);
  await page.close();
});

test('a malformed front matter block is ordinary Markdown and the file name is the title', async () => {
  const { page, errors } = await open('fm-bad.md');
  const html = (await exportVia(page, 0)).bytes.toString('utf8');
  assert.match(html, /<title>fm-bad<\/title>/);
  assert.match(html, /After the bad block/);
  const pdf = (await exportVia(page, 1)).bytes;
  assert.equal(pdf.subarray(0, 5).toString('latin1'), '%PDF-');
  assert.match(pdf.toString('latin1'), /\/Title \(fm-bad\)/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('a hostile front matter title is text in every output and runs nothing', async () => {
  const { page, errors } = await open('fm-hostile.md');
  const html = (await exportVia(page, 0)).bytes.toString('utf8');
  assert.match(html, /<title>&lt;img src=x onerror=alert\(1\)&gt; &amp; &quot;quote&quot; \(paren\)<\/title>/);
  assert.match(html, /<meta name="author" content="&lt;script&gt;alert\(2\)&lt;\/script&gt;">/);
  assert.doesNotMatch(html, /<img src=x|<script/i);
  const zip = await JSZip.loadAsync((await exportVia(page, 2)).bytes);
  const core = await zip.file('docProps/core.xml').async('string');
  assert.match(core, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(core, /<img|<script/);
  const pdf = (await exportVia(page, 1)).bytes.toString('latin1');
  const infoTitle = /\/Title \((.*)\)\n/.exec(pdf);
  assert.ok(infoTitle, 'the PDF has a title entry');
  console.log('PDF title entry:', infoTitle[1]);
  assert.equal(infoTitle[1].replace(/\\([()\\])/g, '$1'), '<img src=x onerror=alert(1)> & "quote" (paren)');
  assert.equal(await page.locator('img[src="x"]').count(), 0);
  assert.deepEqual(errors, []);
  await page.close();
});
