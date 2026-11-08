/* global MessageEvent */
// Word editing in the browser: edits go into the original package, so everything the user did not touch stays.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import JSZip from 'jszip';
import { start, root } from './helpers.mjs';

const require = createRequire(import.meta.url);
const Model = require(join(root, 'src', 'webview', 'docxModel.js'));
const ZipTools = require(join(root, 'src', 'webview', 'docxZip.js'));
const { richDocx, realSample } = require(join(root, 'test', 'helpers', 'docxFixtures.js'));

let env;
let dir;
let rich;
let sample;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'uv-word-'));
  process.env.UV_SAMPLES = dir;
  rich = await richDocx();
  sample = realSample();
  await writeFile(join(dir, 'rich.docx'), rich);
  await writeFile(join(dir, 'report.docx'), sample);
  const evil = new JSZip();
  const good = await JSZip.loadAsync(rich);
  for (const name of Object.keys(good.files)) if (!good.files[name].dir) evil.file(name, await good.file(name).async('uint8array'));
  const xml = await good.file('word/document.xml').async('string');
  evil.file('word/document.xml', xml.replace('<w:document', '<!DOCTYPE d [<!ENTITY a "aaaaaaaaaa">]><w:document'));
  await writeFile(join(dir, 'doctype.docx'), await evil.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
  env = await start();
});
after(async () => { await env?.stop(); });

const open = async (file) => {
  const { page, errors } = await env.open(`file=${encodeURIComponent(file)}`);
  await page.waitForFunction(() => window.__sent && (window.__sent.includes('rendered') || window.__sent.includes('renderFailed')), null, { timeout: 30000 });
  return { page, errors };
};
const save = async (page) => {
  await page.evaluate(() => { window.__lastSave = null; window.dispatchEvent(new MessageEvent('message', { data: { type: 'requestSave' } })); });
  await page.waitForFunction(() => window.__lastSave, null, { timeout: 20000 });
  return Buffer.from(await page.evaluate(() => window.__lastSave));
};
const edit = async (page) => { await page.click('#global-tb-edit'); await page.waitForSelector('#docx-container.uv-editing'); };
const para = (page, text) => page.locator('#docx-container article p', { hasText: text }).first();
const typeAtEnd = async (page, text, add) => { await para(page, text).click(); await page.keyboard.press('End'); await page.keyboard.type(add); };

/** Extents (local header and data) of every entry of a package, to compare untouched parts byte for byte. */
function extents(bytes) {
  const dirInfo = ZipTools.readDirectory(new Uint8Array(bytes));
  const sorted = dirInfo.entries.slice().sort((a, b) => a.lho - b.lho);
  const map = new Map();
  sorted.forEach((e, i) => map.set(e.name, bytes.subarray(e.lho, i + 1 < sorted.length ? sorted[i + 1].lho : dirInfo.cdOffset)));
  return { names: dirInfo.entries.map((e) => e.name), map };
}

async function assertOnlyDocumentChanged(original, saved) {
  const a = extents(original);
  const b = extents(saved);
  assert.deepEqual(b.names, a.names, 'same parts in the same order');
  for (const [name, bytes] of a.map) {
    if (name === 'word/document.xml') continue;
    assert.ok(Buffer.from(b.map.get(name)).equals(Buffer.from(bytes)), `${name} is byte-identical`);
  }
  const zip = await JSZip.loadAsync(saved, { checkCRC32: true });
  return zip.file('word/document.xml').async('string');
}

/** Paragraph indexes whose raw XML differs between two documents with the same paragraph count. */
const changedParagraphs = (before, after) => {
  const a = Model.createModel(before);
  const b = Model.createModel(after);
  assert.equal(b.paras.length, a.paras.length);
  return a.paras.map((p, i) => (before.slice(p.start, p.end) === after.slice(b.paras[i].start, b.paras[i].end) ? -1 : i)).filter((i) => i >= 0);
};
const originalXml = async (bytes) => (await JSZip.loadAsync(bytes)).file('word/document.xml').async('string');

test('a save with no edit writes the original file, byte for byte', async () => {
  for (const [file, bytes] of [['rich.docx', rich], ['report.docx', sample]]) {
    const { page } = await open(file);
    assert.ok(Buffer.from(bytes).equals(await save(page)), `${file} unchanged`);
    await edit(page);
    assert.ok(Buffer.from(bytes).equals(await save(page)), `${file} unchanged after opening the editor`);
    await page.close();
  }
});

test('editing one paragraph changes only that paragraph; header, footer, comment, tracked changes and footnote stay', async () => {
  const { page } = await open('rich.docx');
  await edit(page);
  await typeAtEnd(page, 'Last paragraph', ' EDITED');
  const saved = await save(page);
  const xml = await assertOnlyDocumentChanged(rich, saved);
  const before = await originalXml(rich);
  assert.deepEqual(changedParagraphs(before, xml), [16]);
  assert.equal(Model.createModel(xml).paras[16].text, 'Last paragraph EDITED');
  assert.ok(xml.includes('<w:ins ') && xml.includes('<w:del ') && xml.includes('w:commentReference') && xml.includes('w:footnoteReference'));
  const zip = await JSZip.loadAsync(saved);
  assert.match(await zip.file('word/header1.xml').async('string'), /HEADER-MARKER/);
  assert.match(await zip.file('word/footer1.xml').async('string'), /FOOTER-MARKER/);
  assert.match(await zip.file('word/comments.xml').async('string'), /COMMENT-MARKER/);
  assert.match(await zip.file('word/footnotes.xml').async('string'), /FOOTNOTE-MARKER/);
  assert.ok(zip.file('word/media/pixel.png'));
  await page.close();
});

test('an edit in a split run keeps the run formatting; an edit in a table cell stays in the cell', async () => {
  const { page } = await open('rich.docx');
  await edit(page);
  await typeAtEnd(page, 'North', '!!');
  const xml = await assertOnlyDocumentChanged(rich, await save(page));
  assert.deepEqual(changedParagraphs(await originalXml(rich), xml), [14]);
  assert.equal(Model.createModel(xml).paras[14].text, 'North!!');
  await page.close();
  const real = await open('report.docx');
  await edit(real.page);
  await typeAtEnd(real.page, 'Quarterly report', ' (final)');
  const out = await assertOnlyDocumentChanged(sample, await save(real.page));
  assert.match(out, /Quarterly report \(final\)/);
  assert.deepEqual(changedParagraphs(await originalXml(sample), out), [0]);
  await real.page.close();
});

test('Enter splits a paragraph and the second half keeps its formatting; Bengali text is saved as typed', async () => {
  const { page } = await open('rich.docx');
  await edit(page);
  await para(page, 'Hello world').click();
  await page.keyboard.press('Home');
  for (let i = 0; i < 9; i++) await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await para(page, 'বাংলা').click();
  await page.keyboard.press('End');
  await page.keyboard.type('আরও');
  const saved = await save(page);
  const xml = await assertOnlyDocumentChanged(rich, saved);
  const model = Model.createModel(xml);
  assert.equal(model.paras.length, 18);
  assert.equal(model.paras[1].text, 'Hello wor');
  assert.equal(model.paras[2].text, 'ld and more text');
  assert.ok(model.paras.some((p) => p.text.endsWith('আরও')));
  assert.match(xml, /<w:i\/><\/w:rPr><w:t xml:space="preserve">ld<\/w:t>/);
  await page.close();
});

test('read-only regions cannot be edited and are marked', async () => {
  const { page } = await open('rich.docx');
  await edit(page);
  const marked = await page.evaluate(() => ({
    locked: document.querySelectorAll('#docx-container p[data-uv-lock][contenteditable="false"]').length,
    parts: Array.from(document.querySelectorAll('#docx-container section > header, #docx-container section > footer')).map((e) => e.getAttribute('contenteditable')),
    hint: document.getElementById('docx-notice').textContent,
    title: document.querySelector('#docx-container p[data-uv-lock]').getAttribute('title'),
  }));
  assert.equal(marked.locked, 5, 'tracked change, comment, footnote, field and hyperlink paragraphs');
  assert.ok(marked.parts.length > 0 && marked.parts.every((v) => v === 'false'), 'header and footer');
  assert.match(marked.hint, /read-only/);
  assert.ok(marked.title);
  await para(page, 'Inserted by Ann').click({ force: true });
  await page.keyboard.type('XYZ');
  assert.ok(Buffer.from(rich).equals(await save(page)), 'typing in a locked paragraph changes nothing');
  await page.close();
});

test('select all and delete cannot remove read-only paragraphs: the whole change is undone and says so', async () => {
  const { page } = await open('rich.docx');
  await edit(page);
  await para(page, 'Last paragraph').click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Delete');
  await page.waitForFunction(() => /read-only/.test(document.getElementById('docx-notice').textContent) && document.querySelectorAll('#docx-container p[data-uv-lock]').length === 5, null, { timeout: 15000 });
  assert.ok(Buffer.from(rich).equals(await save(page)));
  assert.equal(await page.locator('#docx-container article p', { hasText: 'Last paragraph' }).count(), 1);
  await page.close();
});

test('undo and redo work, including after Enter', async () => {
  const { page } = await open('rich.docx');
  await edit(page);
  await typeAtEnd(page, 'Last paragraph', ' one');
  await page.keyboard.press('Enter');
  await page.keyboard.type('two');
  await page.keyboard.press('ControlOrMeta+z');
  await page.waitForFunction(() => document.querySelectorAll('#docx-container article p').length > 0);
  let xml = await assertOnlyDocumentChanged(rich, await save(page));
  const afterUndo = Model.createModel(xml).paras.map((p) => p.text);
  assert.ok(afterUndo.includes('Last paragraph one') || afterUndo.includes('Last paragraph'), 'one step undone');
  assert.ok(!afterUndo.includes('two'));
  await page.keyboard.press('ControlOrMeta+z');
  await page.keyboard.press('ControlOrMeta+z');
  assert.ok(Buffer.from(rich).equals(await save(page)), 'undone to the original');
  await page.click('#docx-tb-redo');
  xml = await assertOnlyDocumentChanged(rich, await save(page));
  assert.ok(Model.createModel(xml).paras.some((p) => p.text.startsWith('Last paragraph')) && xml !== (await originalXml(rich)));
  await page.close();
});

test('bold from the toolbar is written as run properties and toggles off; unsupported commands are disabled with a reason', async () => {
  const { page } = await open('rich.docx');
  await edit(page);
  const target = para(page, '  leading and trailing  ');
  await target.click();
  await page.evaluate(() => {
    const p = Array.from(document.querySelectorAll('#docx-container article p')).find((x) => x.textContent.includes('leading and trailing'));
    const text = p.querySelector('span').firstChild;
    const range = document.createRange();
    range.setStart(text, 2);
    range.setEnd(text, 9);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  });
  await page.click('#docx-tb-bold');
  await page.waitForFunction(() => window.__sent.includes('contentChanged'));
  let xml = await assertOnlyDocumentChanged(rich, await save(page));
  assert.deepEqual(changedParagraphs(await originalXml(rich), xml), [4]);
  assert.match(xml, /<w:rPr><w:b\/><w:bCs\/><\/w:rPr><w:t xml:space="preserve">leading<\/w:t>/);
  assert.equal(Model.createModel(xml).paras[4].text, '  leading and trailing  ');
  await page.evaluate(() => {
    const p = Array.from(document.querySelectorAll('#docx-container article p')).find((x) => x.textContent.includes('leading and trailing'));
    const bold = Array.from(p.querySelectorAll('span')).find((s) => s.textContent === 'leading');
    const range = document.createRange();
    range.selectNodeContents(bold);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  });
  await page.click('#docx-tb-bold');
  await page.waitForFunction(() => !Array.from(document.querySelectorAll('#docx-container p')).some((p) => p.textContent.includes('leading') && p.querySelector('span[style*="bold"]')), null, { timeout: 10000 }).catch(() => {});
  xml = await assertOnlyDocumentChanged(rich, await save(page));
  assert.match(xml, /<w:b w:val="0"\/><w:bCs w:val="0"\/>/);
  const disabled = await page.evaluate(() => ['list-bullet', 'list-check', 'fill-color-btn'].map((id) => { const b = document.getElementById('docx-tb-' + id); return [b.disabled, b.getAttribute('title')]; }));
  disabled.forEach(([off, title]) => { assert.equal(off, true); assert.match(title, /Not available/); });
  await page.close();
});

test('a document with a DOCTYPE opens but is never editable, and is not changed', async () => {
  const { page } = await open('doctype.docx');
  assert.equal(await page.isVisible('#global-tb-edit'), true, 'the document is still shown');
  await page.click('#global-tb-edit');
  await page.waitForFunction(() => /cannot be edited/.test(document.getElementById('docx-notice')?.textContent || ''), null, { timeout: 10000 });
  assert.equal(await page.evaluate(() => document.getElementById('docx-container').getAttribute('contenteditable') === 'true'), false);
  await page.close();
});
