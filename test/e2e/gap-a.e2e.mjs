/* global MessageEvent */
// Gap package A in a real browser: archive search and extraction (the host is stood in for by a test reply), zip aliases,
// CSV dialect and encoding controls, JSON Lines as a table, .parq and .pq, and the data profile panels.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from './helpers.mjs';
import { parquetBytes } from '../../scripts/data-samples.mjs';

const require = createRequire(import.meta.url);
const JSZip = require('../../src/webview/libs/jszip.min.js');

let env;
let dir;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'uv-gapa-'));
  process.env.UV_SAMPLES = dir;
  const put = (name, bytes) => writeFile(join(dir, name), bytes);
  const zip = new JSZip();
  zip.file('docs/readme.md', '# hello');
  zip.file('docs/deep/notes.txt', 'notes');
  zip.file('top.txt', 'top');
  zip.file('../evil.txt', 'evil');
  const bytes = await zip.generateAsync({ type: 'uint8array' });
  await put('sample.zip', bytes);
  await put('sample.cbz', bytes);
  await put('sample.msix', bytes);
  const header = Buffer.concat([Buffer.from('Cr24'), Buffer.from([3, 0, 0, 0, 4, 0, 0, 0]), Buffer.from('abcd')]);
  await put('sample.crx', Buffer.concat([header, Buffer.from(bytes)]));
  await put('semi.csv', 'name;age\nAnn;30\nBob;41\n');
  await put('plain.csv', 'name,age\nAnn,30\nBob,41\nCy,\n');
  await put('gbk.csv', Buffer.from([0xc4, 0xe3, 0xba, 0xc3, 0x2c, 0x31, 0x0a]));
  await put('rows.jsonl', '{"id":1,"name":"a","tags":["x"]}\n{"id":2,"name":null}\nbroken\n{"id":3,"extra":true}\n');
  await put('rows.ndjson', '{"a":1}\n{"a":2}\n');
  await put('sample.parq', parquetBytes(20));
  await put('sample.pq', parquetBytes(20));
  env = await start();
});
after(async () => { await env?.stop(); });

async function open(file) {
  const { page, errors } = await env.open(`file=${file}`);
  await page.waitForFunction(() => window.__sent && (window.__sent.includes('rendered') || window.__sent.includes('renderFailed')), null, { timeout: 30000 });
  await page.waitForTimeout(300);
  return { page, errors };
}

const reply = (page, data) => page.evaluate((d) => window.dispatchEvent(new MessageEvent('message', { data: d })), data);

test('zip aliases open in the archive tree, including a .crx with its header', async () => {
  for (const file of ['sample.cbz', 'sample.msix', 'sample.crx']) {
    const { page, errors } = await open(file);
    assert.equal(await page.isVisible('#zip-viewer'), true, file);
    assert.match(await page.textContent('#zip-tree'), /readme\.md/, file);
    assert.deepEqual(errors, []);
    await page.close();
  }
});

test('the search box keeps matches and their folders', async () => {
  const { page } = await open('sample.zip');
  await page.fill('#zip-search', 'notes');
  const shown = await page.$$eval('#zip-tree li:not(.hidden)', (li) => li.map((n) => n.textContent.replace(/\s+/g, ' ').trim()));
  assert.equal(shown.length, 3, shown.join('|'));
  assert.match(await page.textContent('#zip-extract-status'), /1 matching/);
  await page.fill('#zip-search', '');
  assert.equal((await page.$$('#zip-tree li.hidden')).length, 0);
  await page.close();
});

test('extract selected sends the checked files with folder expansion', async () => {
  const { page } = await open('sample.zip');
  assert.equal(await page.isDisabled('#zip-extract-selected'), true);
  await page.check('input[aria-label="Select docs/"]');
  await page.click('#zip-extract-selected');
  await page.waitForFunction(() => window.__sent.includes('extractArchive'));
  const sent = await page.evaluate(() => window.__posted.find((m) => m.type === 'extractArchive'));
  assert.deepEqual(sent.entries.map((e) => e.path).sort(), ['docs/deep/notes.txt', 'docs/readme.md']);
  assert.equal(sent.archiveName, 'sample.zip');
  await reply(page, { type: 'extractResult', status: 'done', written: 2, skipped: 0, skippedDetail: [], destination: 'sample' });
  await page.waitForFunction(() => /Extracted 2 file/.test(document.getElementById('zip-extract-status').textContent));
  await page.close();
});

test('extract all never sends the entry whose name climbs out of the folder', async () => {
  const { page } = await open('sample.zip');
  await page.click('#zip-extract-all');
  await page.waitForFunction(() => window.__sent.includes('extractArchive'));
  const paths = await page.evaluate(() => window.__posted.find((m) => m.type === 'extractArchive').entries.map((e) => e.path));
  assert.ok(!paths.some((p) => p.includes('..')), paths.join(','));
  assert.ok(paths.includes('top.txt'));
  await reply(page, { type: 'extractResult', status: 'cancelled', written: 0, skipped: 0, skippedDetail: [] });
  await page.waitForFunction(() => /cancelled/.test(document.getElementById('zip-extract-status').textContent));
  await page.close();
});

test('a refused request from the host ends the wait instead of hanging', async () => {
  const { page } = await open('sample.zip');
  await page.click('#zip-extract-all');
  await page.waitForFunction(() => window.__sent.includes('extractArchive'));
  await reply(page, { type: 'extractResult', status: 'failed', written: 0, skipped: 0, skippedDetail: [], message: 'The request was refused.' });
  await page.waitForFunction(() => /refused/.test(document.getElementById('zip-extract-status').textContent));
  assert.equal(await page.isDisabled('#zip-extract-all'), false);
  await page.close();
});

test('CSV dialect: a semicolon file is split after choosing the separator, read-only, and nothing is saved', async () => {
  const { page } = await open('semi.csv');
  await page.click('#sheet-tools button:has-text("Format")');
  await page.selectOption('#st-delimiter', 'semicolon');
  await page.waitForFunction(() => /Read-only/.test(document.getElementById('status-view-info').textContent));
  const text = await page.evaluate(() => document.getElementById('spreadsheet-table').textContent);
  assert.match(text, /Ann/);
  assert.match(text, /30/);
  assert.ok(!(await page.evaluate(() => window.__sent.includes('save'))));
  assert.ok(!(await page.evaluate(() => window.__sent.includes('contentChanged'))));
  await page.close();
});

test('CSV encoding: GBK bytes read correctly after choosing the encoding', async () => {
  const { page } = await open('gbk.csv');
  await page.click('#sheet-tools button:has-text("Format")');
  await page.selectOption('#st-encoding', 'gbk');
  await page.waitForFunction(() => document.getElementById('spreadsheet-table').textContent.includes('你好'));
  await page.close();
});

test('the data profile of a CSV counts missing values and finds the range', async () => {
  const { page } = await open('plain.csv');
  await page.click('#sheet-tools button:has-text("Profile")');
  await page.waitForSelector('#sheet-profile table.dp-table');
  const rows = await page.$$eval('#sheet-profile tbody tr', (trs) => trs.map((tr) => Array.from(tr.children).map((c) => c.textContent)));
  const age = rows.find((r) => r[0] === 'age');
  assert.equal(age[1], 'integer');
  assert.match(age[3], /^1 \(33%\)/);
  assert.equal(age[5], '30');
  assert.equal(age[6], '41');
  await page.close();
});

test('JSON Lines opens as a table with the union of keys and a note about skipped lines', async () => {
  for (const file of ['rows.jsonl', 'rows.ndjson']) {
    const { page, errors } = await open(file);
    assert.equal(await page.isVisible('#data-viewer'), true, file);
    assert.deepEqual(errors, []);
    if (file === 'rows.jsonl') {
      const heads = await page.$$eval('#data-viewer [role=columnheader]', (h) => h.map((x) => x.textContent));
      assert.match(heads.join('|'), /id.*name.*tags.*extra/);
      assert.match(await page.textContent('.dv-notice'), /not valid JSON/);
    }
    await page.close();
  }
});

test('.parq and .pq open in the Parquet viewer', async () => {
  for (const file of ['sample.parq', 'sample.pq']) {
    const { page } = await open(file);
    assert.equal(await page.isVisible('#data-viewer'), true, file);
    assert.match(await page.textContent('.dv-summary'), /20 rows/);
    await page.close();
  }
});

test('the data viewer profile panel lists types and null counts for JSON Lines', async () => {
  const { page } = await open('rows.jsonl');
  await page.click('button[aria-controls="dv-profile"]');
  await page.waitForSelector('#dv-profile table.dp-table');
  const rows = await page.$$eval('#dv-profile tbody tr', (trs) => trs.map((tr) => Array.from(tr.children).map((c) => c.textContent)));
  const name = rows.find((r) => r[0] === 'name');
  assert.equal(name[1], 'string');
  assert.match(name[3], /^2 \(/);
  await page.close();
});
