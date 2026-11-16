// Documents that hold one table with many columns, in each format that draws a table inside a page of text.
// Used to check that every such table fits the window instead of breaking words or running off the screen.
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import JSZip from 'jszip';

const HEADERS = ['#', 'Alias', 'Provider / plan', 'Specs', 'Location', 'IPv4', 'Login / key', 'Domains', 'Apps & services', 'Ports', 'Est. price'];
const ROWS = Array.from({ length: 10 }, (_, i) => [
  String(i + 1), `srv${i + 1}`, `Hetzner Cloud, CPX-class instance 1165191${i}`, '2 vCPU, 4 GB, 80 GB NVMe, 20 TB traffic', 'Nuremberg (nbg1-dc3)', `46.224.92.${i + 10}`,
  'root, mac_main_id_ed25519', 'violencetracker.org, www', 'Next.js tracker + backlog-pipeline (PM2 as app), Postgres 16, nginx, certbot, daily DB backup', '22, 80, 443, 3000', '~EUR 5-8/mo',
]);

const escapeXml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const htmlTable = () => `<table border="1"><thead><tr>${HEADERS.map((h) => `<th>${escapeXml(h)}</th>`).join('')}</tr></thead><tbody>${
  ROWS.map((row) => `<tr>${row.map((c) => `<td>${escapeXml(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;

async function docx() {
  const cell = (text, width) => `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/></w:tcPr><w:p><w:r><w:t>${escapeXml(text)}</w:t></w:r></w:p></w:tc>`;
  const width = 1100;
  const rows = [HEADERS, ...ROWS].map((row) => `<w:tr>${row.map((c) => cell(c, width)).join('')}</w:tr>`).join('');
  const body = `<w:p><w:r><w:t>Servers</w:t></w:r></w:p><w:tbl><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4"/><w:left w:val="single" w:sz="4"/><w:bottom w:val="single" w:sz="4"/><w:right w:val="single" w:sz="4"/><w:insideH w:val="single" w:sz="4"/><w:insideV w:val="single" w:sz="4"/></w:tblBorders></w:tblPr><w:tblGrid>${HEADERS.map(() => `<w:gridCol w:w="${width}"/>`).join('')}</w:tblGrid>${rows}</w:tbl><w:p><w:r><w:t>After the table.</w:t></w:r></w:p>`;
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="15840" w:h="12240" w:orient="landscape"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>`);
  return zip.generateAsync({ type: 'nodebuffer' });
}

async function odt() {
  const cells = (row) => row.map((c) => `<table:table-cell office:value-type="string"><text:p>${escapeXml(c)}</text:p></table:table-cell>`).join('');
  const rows = [HEADERS, ...ROWS].map((row) => `<table:table-row>${cells(row)}</table:table-row>`).join('');
  const content = `<?xml version="1.0" encoding="UTF-8"?><office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" office:version="1.2"><office:body><office:text><text:p>Servers</text:p><table:table table:name="Servers"><table:table-column table:number-columns-repeated="${HEADERS.length}"/>${rows}</table:table><text:p>After the table.</text:p></office:text></office:body></office:document-content>`;
  const zip = new JSZip();
  zip.file('mimetype', 'application/vnd.oasis.opendocument.text', { compression: 'STORE' });
  zip.file('META-INF/manifest.xml', '<?xml version="1.0" encoding="UTF-8"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2"><manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.text"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/></manifest:manifest>');
  zip.file('content.xml', content);
  return zip.generateAsync({ type: 'nodebuffer' });
}

function rtf() {
  const cellX = (i) => 1000 + (i + 1) * 900;
  const row = (cells) => `\\trowd ${cells.map((_, i) => `\\cellx${cellX(i)}`).join('')} ${cells.map((c) => `\\intbl ${c.replace(/[\\{}]/g, '')}\\cell`).join(' ')}\\row`;
  return Buffer.from(`{\\rtf1\\ansi\\deff0 Servers\\par ${[HEADERS, ...ROWS].map(row).join('\n')}\n\\pard After the table.\\par}`);
}

async function epub() {
  const zip = new JSZip();
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  zip.file('content.opf', '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">uv-wide-table</dc:identifier><dc:title>Servers</dc:title><dc:language>en</dc:language></metadata><manifest><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml" properties="nav"/></manifest><spine><itemref idref="c1"/></spine></package>');
  zip.file('c1.xhtml', `<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>Servers</title></head><body><h1>Servers</h1>${htmlTable()}<p>After the table.</p></body></html>`);
  return zip.generateAsync({ type: 'nodebuffer' });
}

const eml = () => Buffer.from([
  'From: ops@example.com', 'To: team@example.com', 'Subject: Servers', 'Date: Mon, 16 Nov 2026 08:00:00 +0000', 'MIME-Version: 1.0',
  'Content-Type: text/html; charset=utf-8', '', `<html><body><p>Servers</p>${htmlTable()}<p>After the table.</p></body></html>`, '',
].join('\r\n'));

function ipynb() {
  const md = `| ${HEADERS.join(' | ')} |\n| ${HEADERS.map(() => '---').join(' | ')} |\n${ROWS.map((r) => `| ${r.join(' | ')} |`).join('\n')}`;
  return Buffer.from(JSON.stringify({
    nbformat: 4, nbformat_minor: 5, metadata: { kernelspec: { name: 'python3', display_name: 'Python 3', language: 'python' } },
    cells: [
      { cell_type: 'markdown', metadata: {}, source: md.split('\n').map((l, i, all) => (i < all.length - 1 ? l + '\n' : l)) },
      { cell_type: 'code', metadata: {}, execution_count: 1, source: ['df'], outputs: [{ output_type: 'execute_result', execution_count: 1, metadata: {}, data: { 'text/html': [htmlTable()], 'text/plain': ['df'] } }] },
    ],
  }));
}

/** Writes the samples into `dir` and returns their file names. */
export async function writeWideTableSamples(dir) {
  const files = {
    'wide-table.docx': await docx(), 'wide-table.odt': await odt(), 'wide-table.rtf': rtf(), 'wide-table.epub': await epub(),
    'wide-table.eml': eml(), 'wide-table.ipynb': ipynb(),
  };
  for (const [name, bytes] of Object.entries(files)) await writeFile(join(dir, name), bytes);
  return Object.keys(files);
}
