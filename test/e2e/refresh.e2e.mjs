/* global MessageEvent, fetch, btoa */
// Live refresh in a real browser. The host is faked as in the other e2e files: the test rewrites the sample file,
// then sends the same messages the real host sends (a reload init, diskStatus, reloadFailed).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdtemp, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { start, root } from './helpers.mjs';

const require = createRequire(import.meta.url);
const ExcelJS = require(join(root, 'src', 'webview', 'libs', 'exceljs.min.js'));

let env;
let dir;

const longMarkdown = (title) => `# ${title}\n\n` + 'A line of text.\n\n'.repeat(400) + '# Bottom\n';
const csv = (value) => 'id,name\n' + Array.from({ length: 80 }, (_, i) => `${i + 1},${i === 4 ? value : 'row' + (i + 1)}`).join('\n') + '\n';

async function workbook(marker) {
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet('First').addRows([['a', 'b'], [1, 2]]);
  wb.addWorksheet('Second').addRows([['x', 'y'], [marker, 2], [3, 4]]);
  wb.addWorksheet('Third').addRows([['p']]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'uv-refresh-'));
  process.env.UV_SAMPLES = dir;
  for (const name of ['report.pdf', 'picture.png']) await copyFile(join(root, 'test', 'e2e', 'samples', name), join(dir, name));
  await writeFile(join(dir, 'long.md'), longMarkdown('Top'));
  await writeFile(join(dir, 'rows.csv'), csv('before'));
  await writeFile(join(dir, 'book.xlsx'), await workbook('old'));
  env = await start();
});
after(async () => { await env?.stop(); });

const finished = (page) => page.evaluate(() => window.__sent.filter((t) => t === 'rendered' || t === 'renderFailed').length);
const settle = (page, from = 0) => page.waitForFunction((n) => window.__sent.filter((t) => t === 'rendered' || t === 'renderFailed').length > n, from, { timeout: 20000 });
const open = async (file, query = '') => {
  const { page, errors } = await env.open(`file=${encodeURIComponent(file)}${query}`);
  await settle(page);
  return { page, errors };
};

/** Sends the file as it is on disk now, as the host does for a live reload. */
async function reload(page, file, { chunked = false, extra = {} } = {}) {
  const from = await finished(page);
  await page.evaluate(async ({ file, chunked, extra }) => {
    const bytes = new Uint8Array(await (await fetch('/samples/' + file)).arrayBuffer());
    const info = { fileName: file, fileExtension: file.split('.').pop(), language: 'en', readOnly: false, onDisk: true, reload: true, ...extra };
    const send = (data) => window.dispatchEvent(new MessageEvent('message', { data }));
    if (!chunked) { send({ type: 'init', ...info, fileBytes: bytes }); return; }
    const size = 4096;
    const count = Math.ceil(bytes.length / size);
    send({ type: 'initStart', id: 'reload-1', total: bytes.length, chunks: count, ...info });
    for (let i = 0; i < count; i++) {
      let binary = '';
      bytes.subarray(i * size, (i + 1) * size).forEach((b) => { binary += String.fromCharCode(b); });
      send({ type: 'initChunk', id: 'reload-1', index: i, base64: btoa(binary) });
    }
    send({ type: 'initEnd', id: 'reload-1' });
  }, { file, chunked, extra });
  await settle(page, from);
}

const post = (page, data) => page.evaluate((d) => window.dispatchEvent(new MessageEvent('message', { data: d })), data);
const status = (page) => page.textContent('#uv-live-status');

test('Markdown keeps its scroll position and shows the new text, with a polite status line', async () => {
  const { page, errors } = await open('long.md');
  await page.evaluate(() => { document.getElementById('markdown-body-wrapper').scrollTop = 900; });
  await writeFile(join(dir, 'long.md'), longMarkdown('Changed'));
  await reload(page, 'long.md');
  assert.equal(await page.textContent('#markdown-body-wrapper h1'), 'Changed');
  const top = await page.evaluate(() => document.getElementById('markdown-body-wrapper').scrollTop);
  assert.ok(top > 800, 'scroll kept, got ' + top);
  assert.match(await status(page), /^Updated \d\d:\d\d:\d\d$/);
  assert.equal(await page.getAttribute('#uv-live-status', 'aria-live'), 'polite');
  assert.deepEqual(errors, []);
  await page.close();
});

test('a reload sent in chunks behaves the same', async () => {
  const { page } = await open('long.md');
  await page.evaluate(() => { document.getElementById('markdown-body-wrapper').scrollTop = 700; });
  await writeFile(join(dir, 'long.md'), longMarkdown('Chunked'));
  await reload(page, 'long.md', { chunked: true });
  assert.equal(await page.textContent('#markdown-body-wrapper h1'), 'Chunked');
  assert.ok(await page.evaluate(() => document.getElementById('markdown-body-wrapper').scrollTop) > 600);
  await page.close();
});

test('a CSV keeps its selected cell and shows the changed value', async () => {
  const { page } = await open('rows.csv');
  await page.click('#cell-6-2');
  assert.equal(await page.textContent('#cell-6-2'), 'before');
  await writeFile(join(dir, 'rows.csv'), csv('after'));
  await reload(page, 'rows.csv');
  await page.waitForSelector('#cell-6-2.selected-cell');
  assert.equal(await page.textContent('#cell-6-2'), 'after');
  assert.equal(await page.textContent('#formula-cell-indicator'), 'B6');
  await page.close();
});

test('a workbook stays on the sheet the person was reading', async () => {
  const { page } = await open('book.xlsx');
  await page.click('#sheet-tabs .tab:nth-child(2)');
  await page.waitForSelector('#sheet-tabs .tab.active:nth-child(2)');
  await page.click('#cell-2-1');
  await writeFile(join(dir, 'book.xlsx'), await workbook('new'));
  await reload(page, 'book.xlsx');
  await page.waitForSelector('#sheet-tabs .tab.active:nth-child(2)');
  assert.equal(await page.textContent('#cell-2-1'), 'new');
  assert.equal(await page.textContent('#formula-cell-indicator'), 'A2');
  await page.close();
});

test('a PDF keeps its page and zoom', async () => {
  const state = JSON.stringify({ v: 1, name: 'report.pdf', viewer: { page: 3, zoom: 1.875 }, scroll: {} });
  const { page } = await open('report.pdf', `&state=${encodeURIComponent(state)}`);
  await page.waitForSelector('#pdf-pages .textLayer');
  await page.waitForFunction(() => document.querySelector('#pdf-page-input').value === '3');
  await reload(page, 'report.pdf');
  await page.waitForSelector('#pdf-pages .textLayer');
  await page.waitForFunction(() => document.querySelector('#pdf-page-input').value === '3');
  assert.equal(await page.textContent('#pdf-zoom-level'), '150%');
  assert.equal(await page.textContent('#pdf-page-total'), '/ 3');
  await page.close();
});

test('an image keeps its zoom', async () => {
  const { page } = await open('picture.png');
  await page.click('#img-zoom-in');
  await page.click('#img-zoom-in');
  const zoom = await page.textContent('#img-zoom-level');
  assert.notEqual(zoom, '100%');
  await reload(page, 'picture.png');
  await page.waitForFunction((z) => document.querySelector('#img-zoom-level').textContent === z, zoom);
  await page.close();
});

test('a reload does not move focus', async () => {
  for (const [file, focusId] of [['long.md', 'global-tb-refresh'], ['rows.csv', 'global-tb-refresh']]) {
    const { page } = await open(file);
    await page.focus('#' + focusId);
    await reload(page, file);
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.id), focusId, file);
    await page.close();
  }
});

test('the Refresh button posts a refresh request and is hidden for a file that is not on disk', async () => {
  const { page } = await open('long.md');
  await reload(page, 'long.md');
  assert.equal(await page.evaluate(() => document.getElementById('global-tb-refresh').classList.contains('hidden')), false);
  assert.ok(await page.getAttribute('#global-tb-refresh', 'title'));
  await page.click('#global-tb-refresh');
  const sent = await page.evaluate(() => window.__messages.filter((m) => m.type === 'refresh'));
  assert.equal(sent.length, 1);
  assert.notEqual(sent[0].discard, true, 'a plain refresh never says discard');
  await reload(page, 'long.md', { extra: { onDisk: false } });
  assert.equal(await page.evaluate(() => document.getElementById('global-tb-refresh').classList.contains('hidden')), true);
  await page.close();
});

test('a file that changed under unsaved edits shows a banner, Keep hides it without reloading', async () => {
  const { page } = await open('long.md');
  await post(page, { type: 'diskStatus', status: 'changed' });
  const banner = page.locator('#uv-disk-banner');
  assert.equal(await banner.getAttribute('role'), 'status');
  assert.match(await page.textContent('#uv-disk-banner-text'), /changed on disk/);
  assert.equal(await page.isVisible('#uv-disk-reload'), true);
  assert.equal(await page.isVisible('#uv-disk-keep'), true);
  await page.click('#uv-disk-keep');
  assert.equal(await banner.isVisible(), false);
  assert.equal(await page.evaluate(() => window.__messages.some((m) => m.type === 'refresh')), false);
  await page.close();
});

test('Reload from disk asks the host to discard the edits and reload', async () => {
  const { page } = await open('long.md');
  await post(page, { type: 'diskStatus', status: 'changed' });
  await page.click('#uv-disk-reload');
  assert.deepEqual(await page.evaluate(() => window.__messages.filter((m) => m.type === 'refresh')), [{ type: 'refresh', discard: true }]);
  await reload(page, 'long.md');
  assert.equal(await page.locator('#uv-disk-banner').isVisible(), false, 'the banner goes away with the new content');
  await page.close();
});

test('a deleted file shows a calm banner and the last content stays; a return clears it', async () => {
  const { page } = await open('long.md');
  await post(page, { type: 'diskStatus', status: 'deleted' });
  assert.equal(await page.textContent('#uv-disk-banner-text'), 'File was deleted or moved');
  assert.equal(await page.isVisible('#uv-disk-reload'), false);
  assert.ok((await page.textContent('#markdown-body-wrapper')).includes('A line of text.'));
  await post(page, { type: 'diskStatus', status: 'ok' });
  assert.equal(await page.locator('#uv-disk-banner').isVisible(), false);
  await page.close();
});

test('a failed reload keeps the old content and says why', async () => {
  const { page } = await open('long.md');
  await post(page, { type: 'reloadFailed', message: 'too big' });
  assert.match(await page.textContent('#uv-disk-banner-text'), /Could not reload the file: too big/);
  assert.ok((await page.textContent('#markdown-body-wrapper')).includes('A line of text.'));
  await page.close();
});

test('the banner, status line and button are translated to Bengali', async () => {
  const { page } = await open('long.md', '&lang=bn');
  await post(page, { type: 'diskStatus', status: 'changed' });
  assert.equal(await page.textContent('#uv-disk-reload'), 'ডিস্ক থেকে আবার লোড করুন');
  assert.equal(await page.textContent('#uv-disk-keep'), 'আমার সংস্করণ রাখুন');
  assert.equal(await page.textContent('#global-tb-refresh'), 'রিফ্রেশ');
  await reload(page, 'long.md', { extra: { language: 'bn' } });
  assert.match(await status(page), /^হালনাগাদ \d\d:\d\d:\d\d$/);
  await page.close();
});

test('a reloaded password-protected document asks for the password again and says it is not kept', async () => {
  const fixtures = join(root, 'test', 'fixtures', 'edge');
  await copyFile(join(fixtures, 'password-protected.docx'), join(dir, 'locked.docx'));
  const { page } = await env.open('file=locked.docx');
  await page.waitForSelector('.uv-password', { timeout: 25000 });
  await page.fill('#uv-password-input', 'secret');
  await page.press('#uv-password-input', 'Enter');
  await page.waitForFunction(() => !document.querySelector('.uv-password') && document.getElementById('docx-viewer') && !document.getElementById('docx-viewer').classList.contains('hidden'), null, { timeout: 60000 });
  assert.ok(await page.locator('#uv-protected-note').count());
  await page.evaluate(async () => {
    const bytes = new Uint8Array(await (await fetch('/samples/locked.docx')).arrayBuffer());
    window.dispatchEvent(new MessageEvent('message', { data: { type: 'init', fileName: 'locked.docx', fileExtension: 'docx', language: 'en', readOnly: false, onDisk: true, reload: true, fileBytes: bytes } }));
  });
  await page.waitForSelector('.uv-password', { timeout: 25000 });
  assert.match(await status(page), /^Updated \d\d:\d\d:\d\d\. The password is not kept, enter it again\.$/);
  assert.equal(await page.locator('#uv-protected-note').count(), 0, 'the old "opened with a password" note is gone');
  await page.close();
});
