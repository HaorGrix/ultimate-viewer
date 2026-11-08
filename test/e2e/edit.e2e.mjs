/* global MessageEvent */
// Editing and saving: what the viewer writes back must match what it was given, and opening a cell must not change it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdtemp, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import JSZip from 'jszip';
import { start, root } from './helpers.mjs';

const require = createRequire(import.meta.url);
const ExcelJS = require(join(root, 'src', 'webview', 'libs', 'exceljs.min.js'));

let env;
let dir;
const utf16le = (text) => {
  const out = Buffer.alloc(2 + text.length * 2);
  out[0] = 0xff;
  out[1] = 0xfe;
  for (let i = 0; i < text.length; i++) out.writeUInt16LE(text.charCodeAt(i), 2 + i * 2);
  return out;
};

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'uv-edit-'));
  process.env.UV_SAMPLES = dir;
  await writeFile(join(dir, 'plain.csv'), 'a,b\n1,2\n');
  await writeFile(join(dir, 'plain.tsv'), 'a\tb\n1\t2\n');
  await writeFile(join(dir, 'bom-crlf.csv'), Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('name,city\r\nÉmile,Paris\r\nZoë,Köln\r\n')]));
  await writeFile(join(dir, 'excel-unicode.csv'), utf16le('a,b\r\nঅ,2\r\n'));
  await writeFile(join(dir, 'crlf.md'), '# Title\r\n\r\nSome text.\r\n');
  await writeFile(join(dir, 'notes.md'), '# Notes\n\nThe PDF header looks like %PDF-1.7 at the start.\n');
  await writeFile(join(dir, 'mention.csv'), 'id,header\n1,%PDF-1.4\n2,x\n');
  await copyFile(join(root, 'test', 'e2e', 'samples', 'sales.xlsx'), join(dir, 'sales.xlsx'));
  await copyFile(join(root, 'test', 'e2e', 'samples', 'guide.md'), join(dir, 'guide.md'));

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Types');
  ws.getCell('A1').value = new Date(Date.UTC(2024, 0, 5));
  ws.getCell('A2').value = { richText: [{ text: 'Bold ', font: { bold: true } }, { text: 'and plain' }] };
  ws.getCell('A3').value = { text: 'Site', hyperlink: 'https://example.com/' };
  ws.getCell('A4').value = 'keep';
  ws.getCell('A5').value = { formula: 'SUM(1,2)', result: 3 };
  await writeFile(join(dir, 'types.xlsx'), Buffer.from(await wb.xlsx.writeBuffer()));

  const zip = new JSZip();
  zip.file('small.txt', 'hello\n');
  zip.file('huge.txt', Buffer.alloc(80 * 1024 * 1024, 0x61));
  await writeFile(join(dir, 'huge-entry.zip'), await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
  env = await start();
});
after(async () => { await env?.stop(); });

const settle = (page) => page.waitForFunction(() => window.__sent && (window.__sent.includes('rendered') || window.__sent.includes('renderFailed')), null, { timeout: 20000 });
const savedBytes = async (page) => {
  await page.evaluate(() => { window.__lastSave = null; window.dispatchEvent(new MessageEvent('message', { data: { type: 'requestSave' } })); });
  await page.waitForFunction(() => window.__lastSave, null, { timeout: 10000 });
  return Buffer.from(await page.evaluate(() => window.__lastSave));
};
const open = async (file, query = '') => {
  const { page, errors } = await env.open(`file=${encodeURIComponent(file)}${query}`);
  await settle(page);
  return { page, errors };
};
const cellText = (page, r, c) => page.textContent(`#cell-${r}-${c}`);

test('CSV saved unchanged has the same columns, with no empty column added', async () => {
  const { page } = await open('plain.csv');
  assert.equal((await savedBytes(page)).toString('utf8'), 'a,b\n1,2');
  await page.close();
});

test('TSV is saved as plain tab-separated text, not UTF-16', async () => {
  const { page } = await open('plain.tsv');
  const bytes = await savedBytes(page);
  assert.equal(bytes.includes(0), false, 'no NUL bytes');
  assert.equal(bytes.toString('utf8'), 'a\tb\n1\t2');
  await page.close();
});

test('CSV keeps its UTF-8 byte order mark, accents and Windows line endings', async () => {
  const { page } = await open('bom-crlf.csv');
  const bytes = await savedBytes(page);
  assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  assert.equal(bytes.subarray(3).toString('utf8'), 'name,city\r\nÉmile,Paris\r\nZoë,Köln');
  await page.close();
});

test('a UTF-16 CSV from Excel is read correctly and saved back as UTF-16', async () => {
  const { page } = await open('excel-unicode.csv');
  assert.equal(await cellText(page, 2, 1), 'অ');
  const bytes = await savedBytes(page);
  assert.deepEqual([...bytes.subarray(0, 2)], [0xff, 0xfe]);
  assert.equal(new TextDecoder('utf-16le').decode(bytes.subarray(2)), 'a,b\r\nঅ,2');
  await page.close();
});

test('Markdown keeps its Windows line endings when saved', async () => {
  const { page } = await open('crlf.md');
  assert.equal((await savedBytes(page)).toString('utf8'), '# Title\r\n\r\nSome text.\r\n');
  await page.close();
});

test('opening a cell and leaving it changes nothing: dates, rich text, links and formulas survive', async () => {
  const { page } = await open('types.xlsx');
  assert.equal(await cellText(page, 1, 1), '2024-01-05', 'a date is shown as a date, not as quoted JSON');
  assert.equal(await cellText(page, 2, 1), 'Bold and plain');
  for (const row of [1, 2, 3, 5]) {
    await page.dblclick(`#cell-${row}-1`);
    await page.waitForSelector(`#cell-${row}-1 textarea`);
    await page.click('#formula-input');
  }
  const sent = await page.evaluate(() => window.__sent);
  assert.equal(sent.includes('contentChanged'), false, 'the document stays clean');

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await savedBytes(page));
  const ws = wb.getWorksheet('Types');
  assert.ok(ws.getCell('A1').value instanceof Date, 'still a date');
  assert.equal(ws.getCell('A1').value.toISOString(), '2024-01-05T00:00:00.000Z');
  assert.ok(Array.isArray(ws.getCell('A2').value.richText), 'still rich text');
  assert.equal(ws.getCell('A3').value.hyperlink, 'https://example.com/', 'the link is kept');
  assert.equal(ws.getCell('A5').value.formula, 'SUM(1,2)', 'the formula is kept');
  await page.close();
});

test('typed text keeps its type: "007" stays text, 12.5 is a number, a hyperlink keeps its link', async () => {
  const { page } = await open('types.xlsx');
  const type = async (r, text) => {
    await page.dblclick(`#cell-${r}-1`);
    await page.fill(`#cell-${r}-1 textarea`, text);
    await page.click('#formula-input');
  };
  await type(4, '007');
  await type(3, 'New label');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await savedBytes(page));
  const ws = wb.getWorksheet('Types');
  assert.strictEqual(ws.getCell('A4').value, '007');
  assert.equal(ws.getCell('A3').value.text, 'New label');
  assert.equal(ws.getCell('A3').value.hyperlink, 'https://example.com/');
  await type(4, '12.5');
  const wb2 = new ExcelJS.Workbook();
  await wb2.xlsx.load(await savedBytes(page));
  assert.strictEqual(wb2.getWorksheet('Types').getCell('A4').value, 12.5);
  await page.close();
});

test('a read-only spreadsheet cannot be emptied with Delete or Backspace', async () => {
  const { page } = await open('sales.xlsx', '&readonly=1');
  const before = await cellText(page, 2, 1);
  assert.ok(before && before.length > 0);
  await page.click('#cell-2-1');
  await page.keyboard.press('Delete');
  await page.keyboard.press('Backspace');
  assert.equal(await cellText(page, 2, 1), before);
  assert.equal((await page.evaluate(() => window.__sent)).includes('contentChanged'), false);
  await page.close();
});

test('Ctrl+B, Ctrl+I and Ctrl+U press the spreadsheet formatting buttons, and do nothing when the file is read-only', async () => {
  const { page } = await open('sales.xlsx');
  await page.click('#cell-2-1');
  for (const [key, id] of [['b', 'tb-bold'], ['i', 'tb-italic'], ['u', 'tb-underline']]) {
    await page.evaluate((button) => { window.__pressed = 0; document.getElementById(button).addEventListener('click', () => { window.__pressed += 1; }); }, id);
    await page.keyboard.press(`Control+${key}`);
    assert.equal(await page.evaluate(() => window.__pressed), 1, `Ctrl+${key.toUpperCase()} presses ${id}`);
  }
  await page.close();
  const locked = await open('sales.xlsx', '&readonly=1');
  await locked.page.click('#cell-2-1');
  await locked.page.evaluate(() => { window.__pressed = 0; document.getElementById('tb-bold').addEventListener('click', () => { window.__pressed += 1; }); });
  await locked.page.keyboard.press('Control+b');
  assert.equal(await locked.page.evaluate(() => window.__pressed), 0);
  assert.equal((await locked.page.evaluate(() => window.__sent)).includes('contentChanged'), false);
  await locked.page.close();
});

test('Markdown formatting buttons mark the document as changed', async () => {
  const { page } = await open('guide.md');
  await page.click('#global-tb-edit');
  await page.focus('#markdown-editor');
  await page.evaluate(() => { window.__sent.length = 0; });
  await page.click('#md-tb-bold');
  assert.ok((await page.evaluate(() => window.__sent)).includes('contentChanged'));
  await page.close();
});

test('a Markdown file or CSV that mentions %PDF- is still shown as Markdown and as a spreadsheet', async () => {
  let { page } = await open('notes.md');
  assert.equal(await page.isVisible('#markdown-viewer'), true);
  assert.equal(await page.isVisible('#fallback-viewer'), false);
  await page.close();
  ({ page } = await open('mention.csv'));
  assert.equal(await page.isVisible('#spreadsheet-viewer'), true);
  assert.equal(await page.isVisible('#fallback-viewer'), false);
  await page.close();
});

test('previewing a huge file inside a zip stays fast and shows a truncated preview', async () => {
  const { page } = await open('huge-entry.zip');
  const started = Date.now();
  await page.click('#zip-tree button:has-text("huge.txt")');
  await page.waitForSelector('#zip-code-block:not(:empty)', { timeout: 15000 });
  assert.ok(Date.now() - started < 8000, 'preview appeared quickly');
  assert.match(await page.textContent('#zip-code-block'), /PREVIEW TRUNCATED/);
  assert.equal(await page.isVisible('#error-pane'), false);
  await page.close();
});
