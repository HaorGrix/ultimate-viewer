// Builds one large file per heavy family for the performance budgets. Sizes are capped so the whole set stays near
// 120 MB on disk. Every file is written to the folder given and removed by the caller after its run.
import { writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import JSZip from 'jszip';


/** A 300-page PDF written by hand: each page carries text and its own 40 KB JPEG, so the file is about 12 MB. */
export async function makePdf(dir) {
  const jpeg = join(dir, 'seed.jpg');
  execFileSync('magick', ['-size', '1400x1400', 'plasma:fractal', '-quality', '55', jpeg]);
  const { readFile, unlink } = await import('node:fs/promises');
  const image = await readFile(jpeg);
  await unlink(jpeg);
  const pages = 300;
  const objects = [];
  const add = (body) => { objects.push(body); return objects.length; };
  add(null);
  add(null);
  const kids = [];
  for (let i = 0; i < pages; i++) {
    const img = add(Buffer.concat([Buffer.from(`<< /Type /XObject /Subtype /Image /Width 1400 /Height 1400 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.length} >>\nstream\n`), image, Buffer.from('\nendstream')]));
    const text = `q 400 0 0 400 100 300 cm /Im0 Do Q BT /F1 18 Tf 72 740 Td (Page ${i + 1} of ${pages}. Quarterly revenue by region and product line.) Tj ET`;
    const content = add(Buffer.from(`<< /Length ${text.length} >>\nstream\n${text}\nendstream`));
    kids.push(add(Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${content} 0 R /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> /XObject << /Im0 ${img} 0 R >> >> >>`)));
  }
  objects[0] = Buffer.from('<< /Type /Catalog /Pages 2 0 R >>');
  objects[1] = Buffer.from(`<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${pages} >>`);
  const parts = [Buffer.from('%PDF-1.4\n')];
  const offsets = [];
  let pos = parts[0].length;
  objects.forEach((body, i) => {
    offsets.push(pos);
    const chunk = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), body, Buffer.from('\nendobj\n')]);
    parts.push(chunk);
    pos += chunk.length;
  });
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) xref += `${String(off).padStart(10, '0')} 00000 n \n`;
  xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${pos}\n%%EOF\n`;
  parts.push(Buffer.from(xref));
  await writeFile(join(dir, 'big.pdf'), Buffer.concat(parts));
  return { file: 'big.pdf', note: `${pages} pages, one image each` };
}

/** A valid workbook written by hand with inline strings, so 100,000 rows build in seconds. */
export async function makeXlsx(dir, rows = 100000) {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  zip.file('xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Big" sheetId="1" r:id="rId1"/></sheets></workbook>');
  zip.file('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>');
  const parts = ['<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'];
  for (let r = 1; r <= rows; r++) {
    parts.push(`<row r="${r}"><c r="A${r}"><v>${r}</v></c><c r="B${r}" t="inlineStr"><is><t>item ${r}</t></is></c><c r="C${r}"><v>${r % 100}</v></c><c r="D${r}" t="inlineStr"><is><t>group ${r % 13}</t></is></c></row>`);
  }
  parts.push('</sheetData></worksheet>');
  zip.file('xl/worksheets/sheet1.xml', parts.join(''));
  await writeFile(join(dir, 'big.xlsx'), await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
  return { file: 'big.xlsx', note: `${rows} rows x 4 columns` };
}

export async function makeCsv(dir, rows = 1000000) {
  const lines = ['id,name,city,qty'];
  for (let i = 1; i <= rows; i++) lines.push(`${i},n${i},C${i % 97},${i % 1000}`);
  await writeFile(join(dir, 'big.csv'), lines.join('\n') + '\n');
  return { file: 'big.csv', note: `${rows} rows x 4 columns` };
}

/** SQLite built with the command line tool: 20 MB, one table of 250,000 rows and an index. */
export async function makeSqlite(dir) {
  const file = join(dir, 'big.sqlite');
  execFileSync('sqlite3', [file, "CREATE TABLE events(id INTEGER PRIMARY KEY, kind TEXT, payload TEXT, amount REAL); WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<250000) INSERT INTO events SELECT i, 'kind'||(i%40), 'payload for event number '||i||' '||hex(randomblob(24)), i*1.37 FROM n; CREATE INDEX ev_kind ON events(kind);"]);
  return { file: 'big.sqlite', note: '250,000 rows plus an index' };
}

/** 4K (3840x2160) H.264, four seconds of moving test pattern. */
export async function makeVideo(dir) {
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=3840x2160:rate=24', '-t', '4', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '30', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', join(dir, 'big.mp4')]);
  return { file: 'big.mp4', note: '3840x2160, 4 s, H.264' };
}

/** A binary glTF holding a 500 x 500 height field: 250,000 vertices and about 498,000 triangles. */
export async function makeGlb(dir, n = 500) {
  const positions = new Float32Array(n * n * 3);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const k = (y * n + x) * 3;
    positions[k] = x * 0.01; positions[k + 1] = Math.sin(x * 0.07) * Math.cos(y * 0.05) * 0.3; positions[k + 2] = y * 0.01;
  }
  const indices = new Uint32Array((n - 1) * (n - 1) * 6);
  let p = 0;
  for (let y = 0; y < n - 1; y++) for (let x = 0; x < n - 1; x++) {
    const a = y * n + x;
    indices[p++] = a; indices[p++] = a + n; indices[p++] = a + 1; indices[p++] = a + 1; indices[p++] = a + n; indices[p++] = a + n + 1;
  }
  const posBytes = Buffer.from(positions.buffer);
  const idxBytes = Buffer.from(indices.buffer);
  const bin = Buffer.concat([idxBytes, posBytes]);
  const json = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 1 }, indices: 0 }] }],
    buffers: [{ byteLength: bin.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: idxBytes.length, target: 34963 }, { buffer: 0, byteOffset: idxBytes.length, byteLength: posBytes.length, target: 34962 }],
    accessors: [
      { bufferView: 0, componentType: 5125, count: indices.length, type: 'SCALAR' },
      { bufferView: 1, componentType: 5126, count: n * n, type: 'VEC3', min: [0, -0.3, 0], max: [(n - 1) * 0.01, 0.3, (n - 1) * 0.01] },
    ],
  };
  let jsonText = JSON.stringify(json);
  while (jsonText.length % 4) jsonText += ' ';
  const jsonChunk = Buffer.from(jsonText);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(12 + 8 + jsonChunk.length + 8 + bin.length, 8);
  const chunkHead = (len, type) => { const b = Buffer.alloc(8); b.writeUInt32LE(len, 0); b.writeUInt32LE(type, 4); return b; };
  await writeFile(join(dir, 'big.glb'), Buffer.concat([header, chunkHead(jsonChunk.length, 0x4e4f534a), jsonChunk, chunkHead(bin.length, 0x004e4942), bin]));
  return { file: 'big.glb', note: `${n * n} vertices, ${(n - 1) * (n - 1) * 2} triangles` };
}

/** A 20 MB JSON document: an array of 120,000 nested records. */
export async function makeJson(dir) {
  const rows = [];
  for (let i = 0; i < 120000; i++) rows.push({ id: i, name: `item ${i}`, tags: ['a', 'b', `t${i % 50}`], owner: { id: i % 900, email: `user${i % 900}@example.com` }, price: i * 0.37, active: i % 2 === 0 });
  await writeFile(join(dir, 'big.json'), JSON.stringify(rows));
  return { file: 'big.json', note: '120,000 nested records' };
}

/** A 30 MB application log of about 260,000 lines. */
export async function makeLog(dir) {
  const levels = ['INFO', 'DEBUG', 'WARN', 'ERROR'];
  const lines = [];
  for (let i = 0; i < 260000; i++) {
    const s = i % 60;
    lines.push(`2026-11-11 10:${String(Math.floor(i / 5000) % 60).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(i % 1000).padStart(3, '0')} ${levels[i % 4]} [worker-${i % 8}] request ${i} handled path=/api/v1/items/${i % 4000} status=${i % 17 === 0 ? 500 : 200} took=${i % 313}ms`);
  }
  await writeFile(join(dir, 'big.log'), lines.join('\n') + '\n');
  return { file: 'big.log', note: '260,000 lines' };
}

export const FAMILIES = [
  { family: 'PDF', make: makePdf, ready: 'canvas, .pdf-page, #pdf-container' },
  { family: 'XLSX', make: makeXlsx, ready: '#spreadsheet-table' },
  { family: 'CSV', make: makeCsv, ready: '#spreadsheet-table' },
  { family: 'SQLite', make: makeSqlite, ready: '.sq-item' },
  { family: 'Video 4K', make: makeVideo, ready: 'video' },
  { family: 'GLB', make: makeGlb, ready: '#model-root' },
  { family: 'JSON', make: makeJson, ready: null },
  { family: 'Log', make: makeLog, ready: null },
];
