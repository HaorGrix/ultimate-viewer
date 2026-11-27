/* global CSS */
// Word reading tools in the browser: outline, search, zoom, comments and tracked changes.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, readFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { start, root } from './helpers.mjs';

const require = createRequire(import.meta.url);
const { richDocx } = require(join(root, 'test', 'helpers', 'docxFixtures.js'));

let env;
before(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'uv-wordview-'));
  process.env.UV_SAMPLES = dir;
  const rich = await richDocx();
  await writeFile(join(dir, 'rich.docx'), rich);
  await writeFile(join(dir, 'rich.dotx'), rich);
  env = await start();
});
after(async () => { await env?.stop(); });

const open = async (file) => {
  const { page, errors } = await env.open(`file=${encodeURIComponent(file)}`);
  await page.waitForSelector('#docx-reading-bar', { timeout: 30000 });
  await page.waitForSelector('#docx-container section article p');
  return { page, errors };
};

test('the outline lists the headings and jumps to one', async () => {
  const { page, errors } = await open('rich.docx');
  assert.equal(await page.getAttribute('#docx-outline-toggle', 'aria-expanded'), 'false');
  await page.click('#docx-outline-toggle');
  assert.equal(await page.getAttribute('#docx-outline-toggle', 'aria-expanded'), 'true');
  const items = await page.$$eval('#docx-outline .docx-outline-item', (els) => els.map((e) => e.textContent));
  assert.deepEqual(items, ['Quarterly report']);
  await page.click('#docx-outline .docx-outline-item');
  assert.deepEqual(errors, []);
  await page.close();
});

test('search counts matches, steps through them and marks them without changing the text', async () => {
  const { page } = await open('rich.docx');
  const before = await page.textContent('#docx-container');
  await page.fill('#docx-search', 'hello');
  assert.match(await page.textContent('#docx-search-count'), /Match 1 of 1/);
  assert.equal(await page.evaluate(() => CSS.highlights.get('uv-docx-match').size), 1);
  await page.fill('#docx-search', 'a');
  const text = await page.textContent('#docx-search-count');
  assert.match(text, /Match 1 of \d+/);
  await page.press('#docx-search', 'Enter');
  assert.match(await page.textContent('#docx-search-count'), /Match 2 of/);
  await page.press('#docx-search', 'Shift+Enter');
  assert.match(await page.textContent('#docx-search-count'), /Match 1 of/);
  await page.fill('#docx-search', 'zzzzqq');
  assert.equal(await page.textContent('#docx-search-count'), 'No matches');
  await page.fill('#docx-search', '');
  assert.equal(await page.textContent('#docx-container'), before, 'search leaves the document text alone');
  assert.equal(await page.evaluate(() => CSS.highlights.size), 0);
  await page.close();
});

test('zoom changes the page scale and can be reset', async () => {
  const { page } = await open('rich.docx');
  await page.click('#docx-zoom-in');
  assert.equal(await page.textContent('#docx-zoom-level'), '125%');
  assert.equal(await page.$eval('#docx-container', (e) => e.style.zoom), '1.25');
  await page.click('#docx-zoom-out');
  await page.click('#docx-zoom-out');
  assert.equal(await page.textContent('#docx-zoom-level'), '75%');
  await page.click('#docx-zoom-level');
  assert.equal(await page.textContent('#docx-zoom-level'), '100%');
  await page.close();
});

test('comments and tracked changes appear only when switched on', async () => {
  const { page } = await open('rich.docx');
  assert.equal((await page.textContent('#docx-container')).includes('COMMENT-MARKER'), false);
  assert.equal(await page.locator('#docx-container ins').count(), 0);
  await page.check('#docx-show-comments');
  await page.waitForFunction(() => document.getElementById('docx-container').textContent.includes('COMMENT-MARKER'));
  await page.uncheck('#docx-show-comments');
  await page.waitForFunction(() => !document.getElementById('docx-container').textContent.includes('COMMENT-MARKER'));
  await page.check('#docx-show-changes');
  await page.waitForFunction(() => document.querySelectorAll('#docx-container ins').length > 0 && document.querySelectorAll('#docx-container del').length > 0);
  assert.match(await page.textContent('#docx-container del'), /Deleted by Bob/);
  await page.close();
});

test('editing is refused while comments or changes are shown', async () => {
  const { page } = await open('rich.docx');
  await page.check('#docx-show-changes');
  await page.waitForSelector('#docx-container ins');
  await page.click('#global-tb-edit');
  assert.match(await page.textContent('#docx-notice'), /Turn off Show comments and Show tracked changes/);
  assert.equal(await page.locator('#docx-container.uv-editing').count(), 0);
  await page.close();
});

test('a Word template opens in the same viewer with the same tools', async () => {
  const { page, errors } = await open('rich.dotx');
  assert.match(await page.textContent('#docx-container'), /Quarterly report/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('the reading tools pass axe on the page chrome', async () => {
  const { page } = await open('rich.docx');
  await page.click('#docx-outline-toggle');
  await page.addScriptTag({ url: `${env.base}/axe.js` });
  const violations = await page.evaluate(async () => {
    const r = await window.axe.run(document.getElementById('docx-viewer'), { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } });
    return r.violations.filter((v) => v.nodes.some((n) => /docx-reading-bar|docx-outline/.test(n.target.join(' ')))).map((v) => v.id);
  });
  assert.deepEqual(violations, []);
  await page.close();
});


test('the page number and the page count are shown and follow the scrolling', async () => {
  const dir = process.env.UV_SAMPLES;
  const { richDocx, PARTS, para, W, DECL } = require(join(root, 'test', 'helpers', 'docxFixtures.js'));
  const run = (text) => `<w:r><w:t>${text}</w:t></w:r>`;
  const body = Array.from({ length: 160 }, (_, i) => para(run(`Paragraph ${i + 1} of the long document, with enough words to fill a line and a little more.`))).join('');
  const sect = '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>';
  await writeFile(join(dir, 'long.docx'), await richDocx(`${DECL}<w:document ${W}><w:body>${body}${sect}</w:body></w:document>`));
  assert.ok(PARTS);
  const { page, errors } = await open('long.docx');
  await page.waitForFunction(() => /^Page 1 of \d+$/.test(document.getElementById('docx-page-info')?.textContent || ''));
  const total = Number((await page.textContent('#docx-page-info')).split(' of ')[1]);
  assert.ok(total >= 3, `expected several pages, got ${total}`);
  await page.evaluate(() => { const w = document.getElementById('docx-container-wrapper'); w.scrollTop = w.scrollHeight; });
  await page.waitForFunction((n) => document.getElementById('docx-page-info').textContent === `Page ${n} of ${n}`, total);
  await page.evaluate(() => { const w = document.getElementById('docx-container-wrapper'); w.scrollTop = 0; });
  await page.waitForFunction(() => document.getElementById('docx-page-info').textContent.startsWith('Page 1 of'));
  assert.deepEqual(errors, []);
  await page.close();
});

test('a page count saved in the file is the one shown', async () => {
  const dir = process.env.UV_SAMPLES;
  const JSZip = require('jszip');
  const longBytes = await readFile(join(dir, 'long.docx'));
  const estimate = await (async () => {
    const { page } = await open('long.docx');
    await page.waitForFunction(() => /^Page 1 of \d+$/.test(document.getElementById('docx-page-info')?.textContent || ''));
    const n = Number((await page.textContent('#docx-page-info')).split(' of ')[1]);
    await page.close();
    return n;
  })();
  const zip = await JSZip.loadAsync(longBytes);
  zip.file('docProps/app.xml', `<?xml version="1.0" encoding="UTF-8"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Pages>${estimate + 1}</Pages></Properties>`);
  await writeFile(join(dir, 'saved-pages.docx'), await zip.generateAsync({ type: 'nodebuffer' }));
  const { page, errors } = await open('saved-pages.docx');
  await page.waitForFunction((n) => document.getElementById('docx-page-info')?.textContent === `Page 1 of ${n}`, estimate + 1);
  assert.deepEqual(errors, []);
  await page.close();
});
