// Builds one sample of every file type Ultimate Viewer opens, plus damaged, renamed, large and hostile files.
// Usage: node scripts/make-samples.mjs [output folder]   (default: ~/Desktop/UltimateViewer-Review/samples)
// Audio, video and most image formats need ffmpeg and ImageMagick (brew install ffmpeg imagemagick); without them
// those files are skipped and listed at the end.
import { mkdirSync, writeFileSync, readFileSync, copyFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { join, dirname } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import process from 'node:process';
import { Buffer } from 'node:buffer';
import JSZip from 'jszip';
import PptxGenJS from 'pptxgenjs';
import { formPdf, hostilePdf } from './pdf-samples.mjs';
import { loadSql, sampleDatabase, hostileDatabase, damagedDatabases } from './sqlite-samples.mjs';
import * as formats from './format-samples.mjs';
import { parquetBytes, arrowBytes, avroBytes, bigParquetBytes, hostile as hostileData } from './data-samples.mjs';
import { allHiddenFixtures } from './hidden-fixtures.mjs';
import { allOutputsNotebook, legacyNotebook, hostileNotebook, deepNestingNotebookText, toText as notebookText } from './notebook-samples.mjs';

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const XLSX = require(join(root, 'src', 'webview', 'libs', 'xlsx.full.min.js'));
const out = process.argv[2] || join(homedir(), 'Desktop', 'UltimateViewer-Review', 'samples');
mkdirSync(out, { recursive: true });

const made = [];
const skipped = [];
const path = (name) => join(out, name);
const save = (name, data) => { writeFileSync(path(name), data); made.push(name); };
const zipBytes = (zip, options) => zip.generateAsync({ type: 'nodebuffer', ...options });
const has = (cmd) => { try { execFileSync('which', [cmd], { stdio: 'ignore' }); return true; } catch { return false; } };
const run = (name, cmd, args) => {
  try {
    execFileSync(cmd, args, { stdio: 'ignore' });
    made.push(name);
  } catch {
    skipped.push(`${name} (${cmd} failed)`);
  }
};

// ------------------------------------------------------------------ text, code and markup
const lorem = 'The viewer opens the file, shows it in the editor theme and keeps it readable. '.repeat(3);
save('notes.txt', Array.from({ length: 60 }, (_, i) => `Line ${i + 1}: ${lorem}`).join('\n') + '\n');
save('app.log', Array.from({ length: 400 }, (_, i) => `2026-11-08T10:${String(i % 60).padStart(2, '0')}:00Z INFO request ${i} served in ${20 + (i % 37)} ms`).join('\n') + '\n');
save('config.json', JSON.stringify({ name: 'haorgrix', version: '0.3.0', features: { themes: 26, languages: ['en', 'bn'] }, list: [1, 2, 3], nested: { a: { b: { c: null } } } }, null, 2));
save('page.html', '<!DOCTYPE html><html><head><title>Sample page</title></head><body><h1>Sample page</h1><p>Plain <b>HTML</b> file.</p><script>document.title = "script ran";</script></body></html>');
save('data.xml', '<?xml version="1.0"?>\n<library>\n  <book id="1"><title>First</title></book>\n  <book id="2"><title>Second</title></book>\n</library>\n');
save('settings.yaml', 'name: haorgrix\nthemes:\n  - dark\n  - light\nlimits:\n  entries: 5000\n');
save('script.py', 'def greet(name: str) -> str:\n    """Return a greeting."""\n    return f"Hello, {name}"\n\n\nprint(greet("HaorGrix"))\n');
save('app.ts', 'export interface User { id: number; name: string }\nexport const users: User[] = [{ id: 1, name: "Ada" }];\n');
save('unknown.xyz', 'A file with an extension nobody registered.\nIt should still open as text.\n');
save('empty.txt', '');
save('bengali.md', '# বাংলা নমুনা\n\nএটি একটি **বাংলা** লেখার নমুনা। ভিউয়ার বাংলা অক্ষর ঠিকভাবে দেখাচ্ছে কিনা তা যাচাই করুন।\n\n- প্রথম বিষয়\n- দ্বিতীয় বিষয়\n\n| নাম | মান |\n|---|---|\n| থিম | ২৬ |\n');
save('rtl.md', '# نموذج عربي\n\nهذا نص عربي لاختبار الاتجاه من اليمين إلى اليسار.\n\n# דוגמה בעברית\n\nזהו טקסט בעברית.\n');
save('README.markdown', '# Markdown with the long extension\n\nThe `.markdown` extension opens in the same viewer.\n');

// ------------------------------------------------------------------ markdown
copyFileSync(join(root, 'test', 'e2e', 'samples', 'guide.md'), path('guide.md')); made.push('guide.md');
copyFileSync(join(root, 'test', 'e2e', 'samples', 'rich.md'), path('rich.md')); made.push('rich.md');
save('hostile.md', '# Hostile Markdown\n\n<script>alert("script")</script>\n\n<img src=x onerror="alert(1)">\n\n[click](javascript:alert(1))\n\n<iframe src="https://example.com"></iframe>\n\nIf the viewer is safe, none of the above does anything.\n');

copyFileSync(join(root, 'test', 'e2e', 'samples', 'export.md'), path('export.md')); made.push('export.md');
save('hostile-diagrams.md', '# Hostile diagrams\n\n```dot\ndigraph { a [URL="javascript:alert(1)", label=<<b>x</b>>]; b [image="https://evil.example/p.png"]; a -> b }\n```\n\n```graphviz\ndigraph {\n```\n\n```plantuml\n@startuml\nAlice -> Bob: <img src=x onerror=alert(1)>\n@enduml\n```\n\n```mermaid\nflowchart LR\n  A[<img src=x onerror=alert(1)>] --> B\n```\n\nNone of the above may run code or load anything.\n');
const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
save('long-export.md', ['# Long document for export', '', ...Array.from({ length: 60 }, (_, i) => [
  `## Section ${i + 1}`, '', `Paragraph ${i + 1} with **bold**, *italic*, \`code\` and a [link](https://example.com/${i + 1}).`, '',
  '- point one', '  - nested point', '    - deeper point', '- point two', '',
  '| Item | Count | Cost |', '| :--- | :---: | ---: |', `| Apple ${i + 1} | ${i + 3} | ${(i * 1.25).toFixed(2)} |`, `| Pear ${i + 1} | ${i + 5} | ${(i * 2.5).toFixed(2)} |`, '',
  '```js', `function step${i + 1}(a, b) {`, '  return a + b;', '}', '```', '',
  ...(i % 10 === 0 ? [`![Tiny picture ${i + 1}](${tinyPng})`, '', '```dot', `digraph G${i} { A -> B -> C; A -> C [label="${i}"]; }`, '```', '', '```plantuml', '@startuml', 'Alice -> Bob: hello', '@enduml', '```', ''] : []),
].join('\n')),].join('\n'));

// ------------------------------------------------------------------ spreadsheets
const sheetRows = [['Region', 'Q1', 'Q2', 'Total'], ...['North', 'South', 'East', 'West'].map((r, i) => [r, 100 + i * 20, 120 + i * 15, null])];
const book = XLSX.utils.book_new();
const sales = XLSX.utils.aoa_to_sheet(sheetRows);
for (let i = 2; i <= 5; i++) sales[`D${i}`] = { t: 'n', f: `B${i}+C${i}`, v: 0 };
XLSX.utils.book_append_sheet(book, sales, 'Sales');
XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Date', 'Note'], [new Date('2026-11-08'), 'Dates and text'], ['Unicode', 'বাংলা, العربية, 日本語']]), 'Notes');
save('book.xlsx', XLSX.write(book, { bookType: 'xlsx', type: 'buffer' }));
save('legacy.xls', XLSX.write(book, { bookType: 'biff8', type: 'buffer' }));
save('calc.ods', XLSX.write(book, { bookType: 'ods', type: 'buffer' }));
copyFileSync(join(root, 'test', 'e2e', 'samples', 'sales.xlsx'), path('sales.xlsx')); made.push('sales.xlsx');
copyFileSync(join(root, 'test', 'e2e', 'samples', 'colours.xlsx'), path('colours.xlsx')); made.push('colours.xlsx');
copyFileSync(join(root, 'test', 'e2e', 'samples', 'picture.png'), path('picture.png')); made.push('picture.png');
save('table.csv', 'id,name,city,amount\n' + Array.from({ length: 200 }, (_, i) => `${i + 1},Person ${i + 1},"City, ${i % 9}",${(i * 37.5).toFixed(2)}`).join('\n') + '\n');
save('table.tsv', 'id\tname\tcity\n' + Array.from({ length: 200 }, (_, i) => `${i + 1}\tPerson ${i + 1}\tCity ${i % 9}`).join('\n') + '\n');
save('big.csv', 'id,name,value\n' + Array.from({ length: 50000 }, (_, i) => `${i + 1},Row ${i + 1},${(i * 1.7).toFixed(1)}`).join('\n') + '\n');
// Over 4 MiB, so the host sends it in chunks (initStart, initChunk, initEnd) instead of one message.
save('large-6mb.csv', 'id,name,value,note\n' + Array.from({ length: 90000 }, (_, i) => `${i + 1},Row ${i + 1},${(i * 1.7).toFixed(1)},${'x'.repeat(40)}`).join('\n') + '\n');

// ------------------------------------------------------------------ Word and OpenDocument text
const p = (text, { b = false, i = false } = {}) => `<w:p><w:r><w:rPr>${b ? '<w:b/>' : ''}${i ? '<w:i/>' : ''}</w:rPr><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
const cell = (text) => `<w:tc><w:tcPr><w:tcW w:w="2400" w:type="dxa"/></w:tcPr>${p(text)}</w:tc>`;
const docxBody = [
  p('Quarterly report', { b: true }),
  p('This Word document has bold, italic and plain runs, a list and a table.'),
  p('Italic line', { i: true }),
  p('- first point'), p('- second point'),
  `<w:tbl><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4"/><w:left w:val="single" w:sz="4"/><w:bottom w:val="single" w:sz="4"/><w:right w:val="single" w:sz="4"/><w:insideH w:val="single" w:sz="4"/><w:insideV w:val="single" w:sz="4"/></w:tblBorders></w:tblPr><w:tr>${cell('Region')}${cell('Total')}</w:tr><w:tr>${cell('North')}${cell('220')}</w:tr></w:tbl>`,
  p('বাংলা অনুচ্ছেদ: ভিউয়ার ইউনিকোড দেখাতে পারে।'),
].join('');
const docx = new JSZip();
docx.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
docx.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
docx.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${docxBody}</w:body></w:document>`);
save('report.docx', await zipBytes(docx, { compression: 'DEFLATE' }));

const odf = async (mime, bodyXml) => {
  const z = new JSZip();
  z.file('mimetype', mime, { compression: 'STORE' });
  z.file('META-INF/manifest.xml', `<?xml version="1.0"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2"><manifest:file-entry manifest:full-path="/" manifest:media-type="${mime}"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/></manifest:manifest>`);
  z.file('content.xml', `<?xml version="1.0"?><office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0">${bodyXml}</office:document-content>`);
  return zipBytes(z);
};
save('letter.odt', await odf('application/vnd.oasis.opendocument.text', '<office:body><office:text><text:h text:outline-level="1">Letter</text:h><text:p>Dear reader, this is an OpenDocument text file.</text:p><text:list><text:list-item><text:p>First</text:p></text:list-item><text:list-item><text:p>Second</text:p></text:list-item></text:list></office:text></office:body>'));
save('slides.odp', await odf('application/vnd.oasis.opendocument.presentation', '<office:body><office:presentation><draw:page draw:name="Slide 1"><draw:frame svg:width="20cm" svg:height="3cm"><draw:text-box><text:p>First slide</text:p></draw:text-box></draw:frame></draw:page><draw:page draw:name="Slide 2"><draw:frame svg:width="20cm" svg:height="3cm"><draw:text-box><text:p>Second slide</text:p></draw:text-box></draw:frame></draw:page></office:presentation></office:body>'));

// ------------------------------------------------------------------ PowerPoint
const deck = new PptxGenJS();
deck.addSlide().addText('Ultimate Viewer sample deck', { x: 0.5, y: 1.5, w: 9, h: 1.2, fontSize: 36, bold: true, color: '12323A' });
const s2 = deck.addSlide();
s2.addText('Table and shape', { x: 0.5, y: 0.4, fontSize: 24 });
s2.addTable([[{ text: 'Region' }, { text: 'Total' }], ['North', '220'], ['South', '255']], { x: 0.5, y: 1.2, w: 6 });
s2.addShape(deck.ShapeType.ellipse, { x: 7, y: 1.2, w: 2, h: 2, fill: { color: '29ABE2' } });
deck.addSlide().addText(['First point', 'Second point', 'বাংলা বিন্দু'].map((text) => ({ text, options: { bullet: true, breakLine: true } })), { x: 0.5, y: 1, w: 9, h: 3, fontSize: 24 });
save('deck.pptx', Buffer.from(await deck.write({ outputType: 'nodebuffer' })));

// ------------------------------------------------------------------ rich text, email, e-book, archives
save('note.rtf', String.raw`{\rtf1\ansi\deff0{\fonttbl{\f0 Arial;}}\f0\fs24 Hello \b bold\b0  and \i italic\i0 .\par Second paragraph with a {\ul underlined} word.\par}`);
save('mail.eml', [
  'From: Ada Lovelace <ada@example.com>', 'To: Grace Hopper <grace@example.com>', 'Subject: Sample message with an attachment',
  'Date: Sun, 8 Nov 2026 10:00:00 +0000', 'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary="BOUND"', '',
  '--BOUND', 'Content-Type: multipart/alternative; boundary="ALT"', '',
  '--ALT', 'Content-Type: text/plain; charset=utf-8', '', 'Plain text body of the message.', '',
  '--ALT', 'Content-Type: text/html; charset=utf-8', '', '<p>HTML body with <b>bold</b> text.</p>', '', '--ALT--', '',
  '--BOUND', 'Content-Type: text/plain; name="attachment.txt"', 'Content-Disposition: attachment; filename="attachment.txt"', 'Content-Transfer-Encoding: base64', '',
  Buffer.from('Attached text file.\n').toString('base64'), '', '--BOUND--', '',
].join('\r\n'));

const epub = new JSZip();
epub.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
epub.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
epub.file('OEBPS/content.opf', '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">uv-sample</dc:identifier><dc:title>Sample book</dc:title><dc:creator>HaorGrix</dc:creator><dc:language>en</dc:language></metadata><manifest><item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="ch2.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>');
epub.file('OEBPS/ch1.xhtml', '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>One</title></head><body><h1>Chapter one</h1><p>The first chapter of a sample book.</p></body></html>');
epub.file('OEBPS/ch2.xhtml', '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>Two</title></head><body><h1>Chapter two</h1><p>The second chapter, with <em>emphasis</em>.</p></body></html>');
save('book.epub', await zipBytes(epub));

const tarHeader = (name, size) => {
  const h = Buffer.alloc(512);
  h.write(name, 0); h.write('0000644\0', 100); h.write('0000000\0', 108); h.write('0000000\0', 116);
  h.write(size.toString(8).padStart(11, '0') + '\0', 124); h.write('14000000000\0', 136); h.write('        ', 148); h.write('0', 156);
  h.write('ustar\0', 257); h.write('00', 263);
  const sum = h.reduce((a, b) => a + b, 0);
  h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148);
  return h;
};
const tarOf = (files) => Buffer.concat([...files.flatMap(([name, text]) => {
  const data = Buffer.from(text);
  return [tarHeader(name, data.length), data, Buffer.alloc((512 - (data.length % 512)) % 512)];
}), Buffer.alloc(1024)]);
const tar = tarOf([['readme.txt', 'Inside a tar archive.\n'], ['src/main.py', 'print("hello")\n'], ['data/list.csv', 'a,b\n1,2\n']]);
save('bundle.tar', tar);
save('bundle.tgz', gzipSync(tar));
save('log.gz', gzipSync(Buffer.from('2026-11-08 INFO compressed log line\n'.repeat(200))));

// ------------------------------------------------------------------ SQLite databases
const SQL = await loadSql();
const shop = sampleDatabase(SQL);
save('shop.sqlite', shop);
save('renamed-database.dat', shop);
save('many-tables.db', hostileDatabase(SQL));
for (const [name, bytes] of Object.entries(damagedDatabases(shop))) save(name, bytes);

const project = new JSZip();
project.file('README.md', '# Project\n\nA zip with folders.\n');
project.file('src/index.js', 'console.log("hi");\n');
project.file('src/util/helpers.js', 'export const add = (a, b) => a + b;\n');
project.file('data/rows.csv', 'a,b\n1,2\n');
project.file('docs/বাংলা.txt', 'ইউনিকোড ফাইলের নাম\n');
save('project.zip', await zipBytes(project, { compression: 'DEFLATE' }));
const hostileZip = new JSZip();
hostileZip.file('<img src=x onerror=alert(1)>.txt', 'The entry name above must be shown as text.\n');
hostileZip.file('../../escape.txt', 'Path traversal name, must never be written anywhere.\n');
save('hostile.zip', await zipBytes(hostileZip));

// ------------------------------------------------------------------ PDF (hand-written, three pages)
const pdfPages = ['Ultimate Viewer sample PDF, page one', 'Page two has more text to search for revenue', 'Page three, the last page'];
const objects = [];
const add = (body) => { objects.push(body); return objects.length; };
const fontId = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
const contentIds = pdfPages.map((t) => { const s = `BT /F1 20 Tf 72 700 Td (${t}) Tj ET`; return add(`<< /Length ${s.length} >>\nstream\n${s}\nendstream`); });
const pagesId = objects.length + pdfPages.length + 1;
const pageIds = contentIds.map((c) => add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 792] /Contents ${c} 0 R /Resources << /Font << /F1 ${fontId} 0 R >> >> >>`));
add(`<< /Type /Pages /Kids [${pageIds.map((i) => `${i} 0 R`).join(' ')}] /Count ${pageIds.length} >>`);
const catalogId = add(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
let pdf = '%PDF-1.4\n';
const offsets = objects.map((body, i) => { const at = pdf.length; pdf += `${i + 1} 0 obj\n${body}\nendobj\n`; return at; });
const xref = pdf.length;
pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
save('document.pdf', pdf);
copyFileSync(join(root, 'test', 'e2e', 'samples', 'report.pdf'), path('report.pdf')); made.push('report.pdf');
save('form.pdf', formPdf());
save('hostile-js.pdf', hostilePdf());

// ------------------------------------------------------------------ images, audio and video (ffmpeg and ImageMagick)
save('vector.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200" viewBox="0 0 320 200"><rect width="320" height="200" fill="#12323a"/><circle cx="110" cy="100" r="60" fill="#29abe2"/><rect x="170" y="60" width="100" height="80" fill="#ef9a3d"/></svg>');
save('hostile.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="#ccc"/><script>alert("svg script")</script><circle cx="50" cy="50" r="30" fill="red" onclick="alert(1)"/></svg>');
if (has('magick')) {
  const base = ['-size', '640x400', 'gradient:#12323a-#29abe2', '-fill', '#ef9a3d', '-draw', 'circle 320,200 320,290'];
  for (const name of ['photo.png', 'photo.jpg', 'photo.jpeg', 'photo.gif', 'photo.webp', 'photo.bmp']) run(name, 'magick', [...base, path(name)]);
  run('icon.ico', 'magick', ['-size', '256x256', 'gradient:#12323a-#29abe2', '-fill', '#ef9a3d', '-draw', 'circle 128,128 128,200', path('icon.ico')]);
  run('photo.avif', 'magick', [...base, path('photo.avif')]);
  run('tall.png', 'magick', ['-size', '600x4000', 'gradient:#12323a-#ef9a3d', path('tall.png')]);
} else {
  skipped.push('png, jpg, jpeg, gif, webp, bmp, ico, avif, tall.png (ImageMagick not installed)');
}
if (has('ffmpeg')) {
  const quiet = ['-y', '-loglevel', 'error'];
  run('tone.wav', 'ffmpeg', [...quiet, '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3', path('tone.wav')]);
  run('tone.mp3', 'ffmpeg', [...quiet, '-f', 'lavfi', '-i', 'sine=frequency=523:duration=3', '-codec:a', 'libmp3lame', path('tone.mp3')]);
  const video = ['-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=15:duration=3', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=3', '-pix_fmt', 'yuv420p', '-shortest'];
  run('clip.mp4', 'ffmpeg', [...quiet, ...video, '-codec:v', 'libx264', '-codec:a', 'aac', path('clip.mp4')]);
  run('clip.mov', 'ffmpeg', [...quiet, ...video, '-codec:v', 'libx264', '-codec:a', 'aac', path('clip.mov')]);
  run('clip.webm', 'ffmpeg', [...quiet, ...video, '-codec:v', 'libvpx', '-b:v', '300k', '-codec:a', 'libopus', path('clip.webm')]);
} else {
  skipped.push('wav, mp3, mp4, mov, webm (ffmpeg not installed)');
}

// ------------------------------------------------------------------ 7z, RAR, CAB and compressed tarballs (committed fixtures, see test/fixtures/archives/README.md)
const fixtures = join(root, 'test', 'fixtures', 'archives');
const fromFixture = (name, from) => save(name, readFileSync(join(fixtures, from)));
fromFixture('bundle.7z', 'sample.7z');
fromFixture('bundle.tar.xz', 'sample.tar.xz');
fromFixture('bundle.tar.bz2', 'sample.tar.bz2');
fromFixture('bundle.tar.zst', 'sample.tar.zst');
fromFixture('notes.txt.zst', 'single.txt.zst');
fromFixture('nested.7z', 'nested.7z');
fromFixture('legacy.cab', 'sample.cab');
fromFixture('basic.rar', 'rar4-basic.rar');
fromFixture('compressed.rar', 'rar5-compressed.rar');
fromFixture('encrypted.7z', 'encrypted.7z');
fromFixture('hostile-names.tar.xz', 'hostile-names.tar.xz');
fromFixture('hostile-names.7z', 'hostile-names.7z');
fromFixture('bomb.7z', 'bomb.7z');
fromFixture('bomb.zst', 'bomb.zst');
fromFixture('too-many-entries.tar.xz', 'too-many-entries.tar.xz');
fromFixture('truncated.7z', 'truncated.7z');
fromFixture('deeply-nested.zip', 'deeply-nested.zip');

// ------------------------------------------------------------------ binary, renamed, damaged, empty and hostile
save('random.xyz', Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 131 + (i >> 3)) % 256)));
// Jupyter notebooks and a large binary for the hex view (16 MB: more rows than one scroll bar can address, so scaled scrolling is used).
save('all-outputs.ipynb', notebookText(allOutputsNotebook()));
save('legacy-v3.ipynb', notebookText(legacyNotebook()));
save('hostile.ipynb', JSON.stringify(hostileNotebook()));
save('deep-nesting.ipynb', deepNestingNotebookText());
{
  const large = Buffer.alloc(16 * 1024 * 1024);
  let state = 0x1234abcd;
  for (let i = 0; i < large.length; i++) { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; large[i] = state >>> 24; }
  Buffer.from('HEXVIEW-MARKER-START').copy(large, 0);
  Buffer.from('HEXVIEW-MARKER-END').copy(large, large.length - 32);
  save('large.xyz', large);
}
save('spreadsheet-renamed.dat', readFileSync(path('book.xlsx')));
save('pdf-renamed.txt', readFileSync(path('document.pdf')));
save('fake.xlsx', 'plain text pretending to be a spreadsheet\nsecond line\n');
save('broken.pdf', Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(300, 0x41)]));
save('broken.docx', Buffer.concat([Buffer.from('PK\x03\x04'), Buffer.alloc(200)]));
save('broken.png', Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(100, 1)]));
save('truncated.xlsx', readFileSync(path('book.xlsx')).subarray(0, 900));
save('empty.pdf', '');
const bomb = XLSX.write(book, { bookType: 'xlsx', type: 'buffer' });
const bombZip = await JSZip.loadAsync(bomb);
const sheetName = Object.keys(bombZip.files).find((n) => /^xl\/worksheets\/sheet1\.xml$/.test(n));
bombZip.file(sheetName, (await bombZip.file(sheetName).async('string')).replace('</worksheet>', '<mergeCells count="1"><mergeCell ref="A1:XFD1048576"/></mergeCells></worksheet>'));
save('merge-bomb.xlsx', await zipBytes(bombZip, { compression: 'DEFLATE' }));

// ------------------------------------------------------------------ TIFF, PSD, ICNS, fonts and draw.io (and their hostile variants)
save('photo.tif', formats.tiffSingle());
save('pages.tiff', formats.tiffMulti());
save('hostile-huge.tif', formats.tiffHuge());
save('hostile-loop.tif', formats.tiffLoop());
save('layers.psd', formats.makePsd());
save('hostile-huge.psd', formats.psdHuge());
save('hostile-900mp.psd', formats.psdOverCap());
save('app.icns', formats.makeIcns());
save('broken.icns', formats.icnsDamaged());
const sampleFont = formats.makeFont({ count: 3000 });
save('sample.otf', sampleFont);
save('sample.ttf', formats.makeFont({ count: 60, family: 'UV Sample TTF' }));
save('sample.woff', formats.makeWoff(sampleFont));
save('katex-main.woff2', readFileSync(join(root, 'src', 'webview', 'libs', 'katex', 'fonts', 'KaTeX_Main-Regular.woff2')));
save('hostile-truncated.otf', formats.fontTruncated());
save('hostile-glyphs.ttf', formats.fontAbsurdGlyphs());
save('flow.drawio', formats.drawioPlain());
save('flow-packed.dio', formats.drawioCompressed());
save('flow.drawio.xml', formats.drawioPlain());
save('hostile-entities.drawio', formats.drawioEntities());
save('hostile-1gb-deflate.drawio', await formats.drawioInflateBomb(1024));
// ------------------------------------------------------------------ columnar data: Parquet, Arrow, Feather, Avro
save('data.parquet', parquetBytes(60));
save('data.arrow', arrowBytes('file', 60));
save('data.feather', arrowBytes('file', 60));
save('data.arrows', arrowBytes('stream', 60));
save('data.avro', await avroBytes('null', 60));
save('data-deflate.avro', await avroBytes('deflate', 60));
save('data-snappy.avro', await avroBytes('snappy', 60));
save('million-rows.parquet', bigParquetBytes(1000000));
save('hostile-billions.parquet', hostileData.parquetBillions());
save('hostile-billion-columns.parquet', hostileData.parquetBillionColumns());
save('hostile-deep-schema.parquet', hostileData.parquetDeepSchema());
save('hostile-bad-range.parquet', hostileData.parquetBadRange());
save('hostile-page-bomb.parquet', hostileData.parquetBomb());
save('bad-magic.parquet', hostileData.parquetBadMagic());
save('truncated.parquet', hostileData.parquetTruncated());
save('bad-magic.arrow', hostileData.arrowBadMagic());
save('truncated.arrow', hostileData.arrowTruncated());
save('bad-magic.avro', await hostileData.avroBadMagic());
save('truncated.avro', await hostileData.avroTruncated());
save('hostile-deflate-bomb.avro', hostileData.avroDeflateBomb());
save('hostile-huge-array.avro', hostileData.avroHugeArray());
save('hostile-deep-schema.avro', hostileData.avroDeepSchema());
// ------------------------------------------------------------------ hidden-content inspector: crafted files that carry content a reader cannot see, and clean controls
for (const [name, data] of Object.entries(await allHiddenFixtures())) save(name, data);

console.log(`Wrote ${made.length} files to ${out}`);
if (skipped.length) console.log(`Skipped: ${skipped.join('; ')}`);
if (!existsSync(out)) process.exit(1);
