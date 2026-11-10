// Office copy editors in a real browser with the page policy that has no unsafe-eval: slide text editor (pptx), Word-family
// text editor (docm, rtf) and the spreadsheet copy (xlsm). Each saves a new file through the export message.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const libs = join(import.meta.dirname, '..', '..', 'src', 'webview', 'libs');
const JSZip = require(join(libs, 'jszip.min.js'));
const ExcelJS = require(join(libs, 'exceljs.min.js'));

const dir = mkdtempSync(join(tmpdir(), 'uv-office-'));
const NS_P = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = (id, type, target) => '<Relationship Id="' + id + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/' + type + '" Target="' + target + '"/>';
const slide = (title) => '<p:sld ' + NS_P + '><p:cSld><p:spTree><p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:p><a:r><a:rPr lang="en-US"/><a:t>' + title + '</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>';
const deck = new JSZip();
deck.file('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>'
  + [1, 2].map((n) => '<Override PartName="/ppt/slides/slide' + n + '.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>').join('') + '</Types>');
deck.file('_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + REL('rId1', 'officeDocument', 'ppt/presentation.xml') + '</Relationships>');
deck.file('ppt/presentation.xml', '<p:presentation ' + NS_P + '><p:sldIdLst><p:sldId id="256" r:id="rId2"/><p:sldId id="257" r:id="rId3"/></p:sldIdLst></p:presentation>');
deck.file('ppt/_rels/presentation.xml.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + REL('rId2', 'slide', 'slides/slide1.xml') + REL('rId3', 'slide', 'slides/slide2.xml') + '</Relationships>');
deck.file('ppt/slides/slide1.xml', slide('First title'));
deck.file('ppt/slides/slide2.xml', slide('Second title'));
writeFileSync(join(dir, 'deck.pptx'), await deck.generateAsync({ type: 'uint8array' }));

const memo = new JSZip();
memo.file('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.ms-word.document.macroEnabled.main+xml"/></Types>');
memo.file('word/document.xml', '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Memo head</w:t></w:r></w:p><w:p><w:r><w:t>Body text here</w:t></w:r></w:p></w:body></w:document>');
writeFileSync(join(dir, 'memo.docm'), await memo.generateAsync({ type: 'uint8array' }));
writeFileSync(join(dir, 'note.rtf'), '{\\rtf1\\ansi First line\\par Second line\\par }');

const book = new ExcelJS.Workbook();
const sheet = book.addWorksheet('Data');
sheet.addRow(['Item', 'Qty']);
sheet.addRow(['Pens', 3]);
writeFileSync(join(dir, 'stock.xlsm'), Buffer.from(await book.xlsx.writeBuffer()));
process.env.UV_SAMPLES = dir;

const { start } = await import('./helpers.mjs');
let env;
before(async () => { env = await start(); });
after(async () => { await env?.stop(); });

async function open(query, viewport) {
  const { page, errors } = await env.open(query + '&csp=strict', viewport);
  await page.waitForFunction(() => window.__sent && (window.__sent.includes('rendered') || window.__sent.includes('renderFailed')), null, { timeout: 30000 });
  await page.waitForTimeout(300);
  return { page, errors };
}
const exported = (page) => page.waitForFunction(() => window.__lastExport, null, { timeout: 15000 }).then(() => page.evaluate(() => window.__lastExport));

test('no editor button unless the host allows copy editing', async () => {
  const { page } = await open('file=deck.pptx');
  assert.equal(await page.isVisible('#global-tb-officeedit'), false);
  await page.close();
});

test('slide editor: edit text, reorder, delete and save a new pptx after a confirmation', async () => {
  const { page, errors } = await open('file=deck.pptx&readonly=1&copyEditing=1');
  assert.equal(await page.textContent('#global-tb-officeedit'), 'Edit slides');
  await page.click('#global-tb-officeedit');
  await page.waitForSelector('.office-edit-slide');
  const first = page.locator('.office-edit-slide textarea').first();
  await first.fill('Changed & renamed');
  await first.dispatchEvent('change');
  await page.click('button[aria-label="Move slide 2 up"]');
  await page.click('.office-edit-tools button:has-text("Save as new .pptx")');
  await page.waitForSelector('.office-edit-confirm:not(.hidden)');
  const listed = await page.textContent('.office-edit-confirm');
  assert.match(listed, /New slide order: 2, 1/);
  assert.match(listed, /paragraph 1 changed/);
  await page.click('.office-edit-confirm .tb-primary');
  const out = await exported(page);
  assert.equal(out.format, 'pptx');
  assert.equal(out.name, 'deck-edited.pptx');
  const zip = await JSZip.loadAsync(Buffer.from(out.bytes));
  const xml = await zip.file('ppt/slides/slide1.xml').async('string');
  assert.match(xml, /Changed &amp; renamed/);
  assert.match(await zip.file('ppt/presentation.xml').async('string'), /r:id="rId3"[^>]*\/><p:sldId id="256"/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('slide editor works at 320 px width', async () => {
  const { page } = await open('file=deck.pptx&readonly=1&copyEditing=1', { width: 320, height: 640 });
  await page.click('#global-tb-officeedit');
  await page.waitForSelector('.office-edit-slide');
  const overflow = await page.evaluate(() => document.querySelector('.office-edit-body').scrollWidth > document.querySelector('.office-edit-body').clientWidth + 1);
  assert.equal(overflow, false);
  await page.close();
});

test('Word text editor: docm and rtf are edited and saved as a new docx with the losses listed', async () => {
  for (const [file, expectName, headText] of [['memo.docm', 'memo-edited.docx', 'Memo head'], ['note.rtf', 'note-edited.docx', 'First line']]) {
    const { page, errors } = await open('file=' + file + '&readonly=1&copyEditing=1');
    assert.equal(await page.textContent('#global-tb-officeedit'), 'Edit text');
    await page.click('#global-tb-officeedit');
    await page.waitForSelector('.office-edit-row textarea');
    const area = page.locator('.office-edit-row textarea').first();
    assert.equal(await area.inputValue(), headText);
    await area.fill('Edited <first>');
    await area.dispatchEvent('change');
    await page.click('.office-edit-tools button:has-text("Save as new .docx")');
    await page.waitForSelector('.office-edit-confirm:not(.hidden)');
    assert.match(await page.textContent('.office-edit-confirm'), /Only the text is kept/);
    await page.click('.office-edit-confirm .tb-primary');
    const out = await exported(page);
    assert.equal(out.format, 'docx');
    assert.equal(out.name, expectName);
    const zip = await JSZip.loadAsync(Buffer.from(out.bytes));
    assert.match(await zip.file('word/document.xml').async('string'), /Edited &lt;first&gt;/);
    assert.deepEqual(errors, []);
    await page.close();
  }
});

test('spreadsheet copy: edit a cell of an xlsm and save a new xlsx without macros', async () => {
  const { page, errors } = await open('file=stock.xlsm&readonly=1&copyEditing=1');
  assert.equal(await page.textContent('#global-tb-officeedit'), 'Save as new .xlsx');
  await page.dblclick('#cell-2-1');
  await page.fill('#cell-2-1 textarea', 'Pencils');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  assert.ok(!(await page.evaluate(() => window.__posted.map((m) => m.type))).includes('contentChanged'));
  await page.click('#global-tb-officeedit');
  await page.waitForSelector('.office-edit-confirm:not(.hidden)');
  assert.match(await page.textContent('.office-edit-confirm'), /Macros are dropped/);
  await page.click('.office-edit-confirm .tb-primary');
  const out = await exported(page);
  assert.equal(out.format, 'xlsx');
  assert.equal(out.name, 'stock-edited.xlsx');
  const back = new ExcelJS.Workbook();
  await back.xlsx.load(Buffer.from(out.bytes));
  assert.equal(back.getWorksheet('Data').getCell('A2').value, 'Pencils');
  assert.ok(!(await page.evaluate(() => window.__posted.map((m) => m.type))).includes('save'));
  assert.deepEqual(errors, []);
  await page.close();
});
