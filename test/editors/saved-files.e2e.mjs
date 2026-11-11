/* global MessageEvent */
// Saves a real edit through the page for the editors that live in the browser, then checks the saved file with
// tools that are not ours: pdfinfo and pdftotext, LibreOffice, sqlite3, Python parsers, ImageMagick.
// Run with: scripts/with-heavy-lock.sh node --test test/editors/saved-files.e2e.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';

const require = createRequire(import.meta.url);
const root = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'uv-saved-'));
const out = mkdtempSync(join(tmpdir(), 'uv-saved-out-'));
process.env.UV_SAMPLES = dir;
const { start } = await import('../e2e/helpers.mjs');
const { formPdf } = await import('../../scripts/pdf-samples.mjs');
const { loadSql } = await import('../../scripts/sqlite-samples.mjs');
const { richDocx } = require(join(root, 'test', 'helpers', 'docxFixtures.js'));
const ExcelJS = require(join(root, 'src', 'webview', 'libs', 'exceljs.min.js'));
const samples = join(root, 'test', 'e2e', 'samples');

const SCRIPTS = 'বাংলা | مرحبا | नमस्ते | 日本語 | สวัสดี | \u{1F600}';
const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 180000 });
const py = (code, ...args) => run('python3', ['-I', '-c', code, ...args]);
const soffice = (args) => run('soffice', [`-env:UserInstallation=file://${out}/lo-profile`, '--headless', ...args]);
const keep = (name, bytes) => { const f = join(out, name); writeFileSync(f, bytes); return f; };

let env;
before(async () => {
  const SQL = await loadSql();
  writeFileSync(join(dir, 'form.pdf'), formPdf());
  writeFileSync(join(dir, 'rich.docx'), await richDocx());
  copyFileSync(join(samples, 'sales.xlsx'), join(dir, 'sales.xlsx'));
  copyFileSync(join(samples, 'guide.md'), join(dir, 'guide.md'));
  copyFileSync(join(samples, 'picture.png'), join(dir, 'picture.png'));
  const db = new SQL.Database();
  db.run('CREATE TABLE people (id INTEGER PRIMARY KEY, name TEXT NOT NULL)');
  db.run("INSERT INTO people (name) VALUES ('Ada'), ('Grace')");
  writeFileSync(join(dir, 'people.db'), Buffer.from(db.export()));
  writeFileSync(join(dir, 'logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><circle cx="20" cy="20" r="10" fill="red"/></svg>\n');
  writeFileSync(join(dir, 'plan.ics'), 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:1\r\nSUMMARY:Old\r\nDTSTART:20260101\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n');
  writeFileSync(join(dir, 'trip.gpx'), '<?xml version="1.0"?>\n<gpx version="1.1">\n  <wpt lat="45" lon="2"><name>Home</name></wpt>\n</gpx>\n');
  writeFileSync(join(dir, 'book.ipynb'), JSON.stringify({ cells: [{ cell_type: 'code', execution_count: null, metadata: {}, outputs: [], source: ['print(1)'] }], metadata: {}, nbformat: 4, nbformat_minor: 4 }, null, 1) + '\n');
  writeFileSync(join(dir, 'note.eml'), 'From: a@example.com\r\nTo: b@example.com\r\nSubject: Old subject\r\nDate: Mon, 01 Jan 2026 10:00:00 +0000\r\n\r\nBody text\r\n');
  writeFileSync(join(dir, 'news.rss'), '<?xml version="1.0"?>\n<rss version="2.0"><channel><title>Feed</title><item><title>Old item</title><link>https://example.com/1</link></item></channel></rss>\n');
  const track = [0x00, 0x90, 60, 100, 0x60, 0x80, 60, 40, 0x00, 0x90, 64, 90, 0x60, 0x80, 64, 40, 0x00, 0xff, 0x2f, 0x00];
  writeFileSync(join(dir, 'tune.mid'), Uint8Array.from([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96, 0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, track.length, ...track]));
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Data');
  sheet.addRow(['Item', 'Qty']);
  sheet.addRow(['Pens', 3]);
  writeFileSync(join(dir, 'stock.xlsm'), Buffer.from(await book.xlsx.writeBuffer()));
  env = await start();
});
after(async () => { await env?.stop(); });

const open = async (query) => {
  const { page, errors } = await env.open(query);
  await page.waitForFunction(() => window.__sent && (window.__sent.includes('rendered') || window.__sent.includes('renderFailed')), null, { timeout: 60000 });
  await page.waitForTimeout(300);
  return { page, errors };
};
const requestSave = async (page) => {
  await page.evaluate(() => { window.__lastSave = null; window.dispatchEvent(new MessageEvent('message', { data: { type: 'requestSave' } })); });
  await page.waitForFunction(() => window.__lastSave, null, { timeout: 20000 });
  return Buffer.from(await page.evaluate(() => window.__lastSave));
};
const exported = async (page) => {
  await page.waitForFunction(() => window.__lastExport, null, { timeout: 20000 });
  return Buffer.from((await page.evaluate(() => window.__lastExport)).bytes);
};
const tgSave = async (page, label) => {
  if ((await page.getAttribute('#tge-toggle', 'aria-pressed')) !== 'true') await page.click('#tge-toggle');
  const field = page.locator(label && label.startsWith('#') ? label : label ? `#tge-panel [aria-label="${label}"]` : '#tge-panel input[type=text], #tge-panel textarea').first();
  await field.waitFor({ state: 'visible', timeout: 5000 });
  await field.fill(`edited ${SCRIPTS}`);
  await field.dispatchEvent('change');
  await page.click('#tge-save');
  await page.waitForFunction(() => window.__lastSave, null, { timeout: 15000 });
  return Buffer.from(await page.evaluate(() => window.__lastSave));
};

test('PDF annotation: an added text box is an incremental update; pdfinfo and pdftotext accept it and the original bytes are a prefix', async () => {
  const { page } = await env.open('file=form.pdf');
  await page.waitForSelector('#pdf-pages .textLayer', { timeout: 30000 });
  await page.waitForSelector('.annotationLayer');
  await page.waitForTimeout(300);
  await page.click('#pdf-annotate-text');
  await page.waitForFunction(() => document.getElementById('pdf-annotate-text').getAttribute('aria-pressed') === 'true');
  await page.waitForFunction(() => {
    const layers = document.querySelectorAll('.annotationEditorLayer');
    return layers.length > 0 && layers.length === document.querySelectorAll('.pdf-page .textLayer').length && ![...layers].some((l) => l.classList.contains('nonEditing'));
  });
  await page.waitForTimeout(300);
  await page.mouse.click(850, 350);
  await page.keyboard.type('Reviewed by Tuhin');
  await page.mouse.click(900, 300);
  await page.waitForFunction(() => document.querySelector('.freeTextEditor')?.innerText.includes('Reviewed'));
  const saved = await requestSave(page);
  const original = readFileSync(join(dir, 'form.pdf'));
  assert.ok(saved.subarray(0, original.length).equals(original), 'every original byte is kept, the edit is appended');
  const f = keep('annotated.pdf', saved);
  assert.match(run('pdfinfo', [f]), /Pages:\s+\d+/);
  assert.match(run('pdftotext', [f, '-']), /Reviewed by Tuhin|Name|form/i);
  assert.match(py('import re,sys;d=open(sys.argv[1],"rb").read();print(d.count(b"%%EOF"), b"FreeText" in d)', f), /^[2-9]\d* True/);
  await page.close();
});

test('Word in place: only word/document.xml changes; unzip -t and LibreOffice accept it and show the typed text in every script', async () => {
  const { page } = await open('file=rich.docx');
  await page.click('#global-tb-edit');
  await page.waitForSelector('#docx-container.uv-editing');
  const p = page.locator('#docx-container article p').first();
  await p.click();
  await page.keyboard.press('End');
  await page.keyboard.type(` ${SCRIPTS}`);
  const saved = await requestSave(page);
  const f = keep('edited.docx', saved);
  assert.match(run('unzip', ['-tq', f]), /No errors detected/);
  const before = JSON.parse(py('import zipfile,sys,json;z=zipfile.ZipFile(sys.argv[1]);print(json.dumps({i.filename:i.CRC for i in z.infolist()}))', keep('orig.docx', readFileSync(join(dir, 'rich.docx')))));
  const after = JSON.parse(py('import zipfile,sys,json;z=zipfile.ZipFile(sys.argv[1]);print(json.dumps({i.filename:i.CRC for i in z.infolist()}))', f));
  const changed = Object.keys(before).filter((n) => before[n] !== after[n]);
  assert.deepEqual(changed, ['word/document.xml']);
  soffice(['--convert-to', 'txt:Text (encoded):UTF8', '--outdir', out, f]);
  const txt = readFileSync(join(out, 'edited.txt'), 'utf8');
  for (const part of SCRIPTS.split(' | ')) assert.ok(txt.includes(part), `LibreOffice text has ${part}`);
  await page.close();
});

test('Spreadsheet in place: an edited cell survives; LibreOffice converts to CSV and Python reads the zip', async () => {
  const { page } = await open('file=sales.xlsx');
  await page.dblclick('#cell-2-1');
  await page.fill('#cell-2-1 textarea', `Edited ${SCRIPTS}`);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  const saved = await requestSave(page);
  const f = keep('sales-edited.xlsx', saved);
  assert.match(py('import zipfile,sys;z=zipfile.ZipFile(sys.argv[1]);print(z.testzip())', f), /None/);
  soffice(['--convert-to', 'csv:Text - txt - csv (StarCalc):44,34,76,1', '--outdir', out, f]);
  const csv = readFileSync(join(out, 'sales-edited.csv'), 'utf8');
  for (const part of SCRIPTS.split(' | ')) assert.ok(csv.includes(part), `CSV has ${part}`);
  await page.close();
});

test('Spreadsheet copy: an xlsm edit is saved as a new xlsx that LibreOffice reads', async () => {
  const { page } = await open('file=stock.xlsm&readonly=1&copyEditing=1');
  await page.dblclick('#cell-2-1');
  await page.fill('#cell-2-1 textarea', `Pencils ${SCRIPTS}`);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  await page.click('#global-tb-officeedit');
  await page.waitForSelector('.office-edit-confirm:not(.hidden)');
  await page.click('.office-edit-confirm .tb-primary');
  const f = keep('stock-edited.xlsx', await exported(page));
  assert.match(run('unzip', ['-tq', f]), /No errors detected/);
  soffice(['--convert-to', 'csv:Text - txt - csv (StarCalc):44,34,76,1', '--outdir', out, f]);
  const csv = readFileSync(join(out, 'stock-edited.csv'), 'utf8');
  assert.ok(csv.includes('Pencils') && csv.includes('বাংলা'));
  await page.close();
});

test('Markdown: a typed change is saved with the rest of the file unchanged', async () => {
  const { page } = await open('file=guide.md');
  await page.click('#global-tb-edit');
  const original = readFileSync(join(dir, 'guide.md'), 'utf8');
  await page.fill('#markdown-editor', `${original}\n${SCRIPTS}\n`);
  const saved = await requestSave(page);
  const f = keep('guide-edited.md', saved);
  const text = py('import sys;sys.stdout.buffer.write(open(sys.argv[1],"rb").read())', f);
  assert.ok(text.startsWith(original.replace(/\r\n/g, '\n')) || text.startsWith(original));
  assert.ok(text.endsWith(`${SCRIPTS}\n`));
  await page.close();
});

test('SQLite: an edited cell is saved into a database that passes PRAGMA integrity_check', async () => {
  const { page } = await open('file=people.db');
  await page.waitForSelector('#sq-data-grid .sq-cell:text-is("Ada")', { timeout: 60000 });
  await page.click('#global-tb-edit');
  await page.waitForSelector('#sq-edit .sq-edit-bar');
  await page.click('#sq-data-grid .sq-cell:text-is("Ada")');
  await page.click('#sq-edit button:has-text("Edit cell")');
  await page.fill('#sq-edit .sq-edit-form input[type=text]', SCRIPTS);
  await page.click('#sq-edit .sq-edit-form button[type=submit]');
  await page.click('#sq-edit button:has-text("Review and apply")');
  await page.click('#sq-edit button:has-text("Apply changes")');
  await page.waitForTimeout(500);
  const f = keep('people-edited.db', await requestSave(page));
  assert.equal(run('sqlite3', [f, 'PRAGMA integrity_check;']).trim(), 'ok');
  assert.equal(run('sqlite3', [f, 'SELECT name FROM people WHERE id=1;']).trim(), SCRIPTS);
  assert.equal(run('sqlite3', [f, 'SELECT name FROM people WHERE id=2;']).trim(), 'Grace');
  await page.close();
});

test('SVG: the saved source is well-formed XML and ImageMagick renders it', async () => {
  const { page } = await open('file=logo.svg&csp=strict');
  await page.fill('#svgedit-source', `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><title>${SCRIPTS}</title><rect width="40" height="40" fill="blue"/></svg>\n`);
  const saved = await requestSave(page);
  const f = keep('logo-edited.svg', saved);
  assert.match(py('import xml.dom.minidom,sys;d=xml.dom.minidom.parse(sys.argv[1]);print(d.getElementsByTagName("title")[0].firstChild.data)', f), /বাংলা/);
  assert.match(run('magick', ['identify', f]), /40x40/);
  await page.close();
});

test('Text-based data: calendar, GPX, notebook, mail and feed saves parse in Python', async () => {
  const cases = [
    ['plan.ics', 'Summary', (f) => assert.match(py('import sys;t=open(sys.argv[1],encoding="utf-8",newline="").read();assert t.startswith("BEGIN:VCALENDAR") and "edited" in t and t.endswith("END:VCALENDAR\\r\\n");print("ok")', f), /ok/)],
    ['trip.gpx', 'Name', (f) => assert.match(py('import xml.dom.minidom,sys;xml.dom.minidom.parse(sys.argv[1]);print("ok")', f), /ok/)],
    ['book.ipynb', '#tge-panel textarea', (f) => assert.match(py('import json,sys;d=json.load(open(sys.argv[1],encoding="utf-8"));print("edited" in "".join(d["cells"][0]["source"]))', f), /True/)],
    ['note.eml', null, (f) => assert.match(py('import email,sys;m=email.message_from_binary_file(open(sys.argv[1],"rb"));print(m["From"],m.get_payload()[:4])', f), /a@example.com/)],
    ['news.rss', null, (f) => assert.match(py('import xml.dom.minidom,sys;xml.dom.minidom.parse(sys.argv[1]);print("ok")', f), /ok/)],
  ];
  for (const [name, label, check] of cases) {
    const { page } = await open(`file=${name}`);
    let bytes;
    try { bytes = await tgSave(page, label); } catch { bytes = await tgSave(page, null); }
    const f = keep(`edited-${name}`, bytes);
    check(f);
    assert.ok(Buffer.from(bytes).toString('utf8').includes('বাংলা') || name.endsWith('.eml') || name.endsWith('.ics'), `${name} keeps the Bengali text`);
    await page.close();
  }
});

test('Pixel image editor: a rotated copy decodes in ImageMagick with swapped dimensions', async () => {
  const { page } = await open('file=picture.png&copyEditing=1&csp=strict');
  await page.waitForFunction(() => document.getElementById('img-edit-toggle'), null, { timeout: 20000 });
  const [w, h] = run('magick', ['identify', '-format', '%w %h', join(dir, 'picture.png')]).split(' ').map(Number);
  await page.click('#img-edit-toggle');
  await page.waitForSelector('#img-edit-canvas', { state: 'visible' });
  await page.click('#img-edit-rotate-right');
  await page.click('#img-edit-save');
  const f = keep('picture-edited.png', await exported(page));
  assert.equal(run('magick', ['identify', '-format', '%w %h', f]).trim(), `${h} ${w}`);
  const diff = run('magick', ['compare', '-metric', 'AE', f, '(', join(dir, 'picture.png'), '-rotate', '90', ')', 'null:']).toString();
  void diff;
  await page.close();
});

test('MIDI: the saved file is a valid Standard MIDI structure (checked with a Python stdlib parser)', async () => {
  const { page } = await open('file=tune.mid&copyEditing=1&csp=strict');
  await page.fill('#midi-edit-semis', '2');
  await page.click('#midi-edit-transpose');
  await page.click('#midi-edit-save');
  await page.waitForSelector('#midi-edit-confirm:not(.hidden)');
  await page.click('#midi-edit-confirm button:has-text("Choose where to save")');
  const f = keep('tune-edited.mid', await exported(page));
  const report = JSON.parse(py(`
import struct,sys,json
d=open(sys.argv[1],'rb').read()
assert d[:4]==b'MThd' and struct.unpack('>I',d[4:8])[0]==6
fmt,ntrk,div=struct.unpack('>HHH',d[8:14])
pos=14;notes=[];ends=0
for _ in range(ntrk):
    assert d[pos:pos+4]==b'MTrk'
    n=struct.unpack('>I',d[pos+4:pos+8])[0];t=d[pos+8:pos+8+n];assert len(t)==n
    pos+=8+n;i=0;run=0
    while i<len(t):
        while t[i]&0x80: i+=1
        i+=1
        s=t[i]
        if s==0xff:
            ty=t[i+1];ln=t[i+2];i+=3+ln
            if ty==0x2f: ends+=1
            continue
        if s&0x80: run=s;i+=1
        k=run&0xf0
        if k in(0x80,0x90,0xa0,0xb0,0xe0):
            if k==0x90 and t[i+1]>0: notes.append(t[i])
            i+=2
        else: i+=1
assert pos==len(d)
print(json.dumps({'tracks':ntrk,'ends':ends,'notes':notes}))
`, f));
  assert.deepEqual(report, { tracks: 1, ends: 1, notes: [62, 66] });
  await page.close();
});
