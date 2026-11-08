// Builds edge-case files from the sample set: for each file type a truncated, garbage, zero-filled and bit-corrupted
// copy, plus real password-protected files where a tool on this machine can make them (zip, PDF, Office, OpenDocument).
// Usage: node scripts/make-edge-samples.mjs [sample folder] [output folder]
// Defaults: ~/Desktop/UltimateViewer-Review/samples and ~/Desktop/UltimateViewer-Review/edge
import { mkdirSync, readdirSync, readFileSync, writeFileSync, copyFileSync, existsSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, extname, basename } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import process from 'node:process';
import { Buffer } from 'node:buffer';

const from = process.argv[2] || join(homedir(), 'Desktop', 'UltimateViewer-Review', 'samples');
const out = process.argv[3] || join(homedir(), 'Desktop', 'UltimateViewer-Review', 'edge');
mkdirSync(out, { recursive: true });
const made = [];
const skipped = [];

// One good sample per extension. Hostile, broken and renamed files are not good samples.
const BAD = /^(hostile|broken|truncated|garbage|corrupt|bomb|fake|empty|too-many|header-only|deep-|pdf-renamed|spreadsheet-renamed|many-tables|large|big|tall|unknown|random|damaged)/i;
const wanted = new Set(['pdf', 'docx', 'xlsx', 'xls', 'ods', 'csv', 'tsv', 'pptx', 'odt', 'odp', 'rtf', 'epub', 'eml', 'md', 'zip', 'tar', 'gz', 'tgz', 'png', 'jpg', 'gif', 'webp', 'bmp', 'ico', 'avif', 'svg', 'mp3', 'wav', 'mp4', 'webm', 'sqlite', 'parquet', 'arrow', 'avro', '7z', 'rar', 'tif', 'tiff', 'psd', 'icns', 'ttf', 'woff2', 'drawio', 'ipynb', 'json', 'txt', 'html']);
const pick = new Map();
for (const file of readdirSync(from).sort()) {
  const ext = extname(file).slice(1).toLowerCase();
  if (!wanted.has(ext) || BAD.test(file) || pick.has(ext)) continue;
  if (statSync(join(from, file)).size > 3 * 1024 * 1024) continue;
  pick.set(ext, file);
}

// A small deterministic generator, so the garbage and the flipped bits are the same on every run.
let seed = 123456789;
const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

function variants(bytes) {
  const garbage = Buffer.alloc(bytes.length);
  for (let i = 0; i < garbage.length; i++) garbage[i] = Math.floor(rand() * 256);
  const flipped = Buffer.from(bytes);
  for (let i = 0; i < Math.max(8, flipped.length / 50); i++) flipped[Math.floor(rand() * flipped.length)] ^= 1 << Math.floor(rand() * 8);
  return {
    truncated: bytes.subarray(0, Math.max(1, Math.floor(bytes.length / 2))),
    stub: bytes.subarray(0, Math.min(bytes.length, 12)),
    garbage,
    zeros: Buffer.alloc(bytes.length),
    bitrot: flipped,
  };
}

for (const [ext, file] of pick) {
  const bytes = readFileSync(join(from, file));
  const base = basename(file, '.' + ext);
  for (const [kind, data] of Object.entries(variants(bytes))) {
    writeFileSync(join(out, `${base}__${kind}.${ext}`), data);
    made.push(`${base}__${kind}.${ext}`);
  }
}

// ---------------------------------------------------------------- password-protected files
const work = join(tmpdir(), `uv-edge-${process.pid}`);
mkdirSync(work, { recursive: true });
const run = (cmd, args, options = {}) => execFileSync(cmd, args, { stdio: 'ignore', ...options });
const hasTool = (cmd) => { try { execFileSync('which', [cmd], { stdio: 'ignore' }); return true; } catch { return false; } };

// Encrypted zip (traditional ZipCrypto, what `zip -P` writes)
if (hasTool('zip')) {
  writeFileSync(join(work, 'secret.txt'), 'The contents of this entry are protected by a password.\n');
  try { run('zip', ['-q', '-j', '-P', 'secret', join(out, 'password-protected.zip'), join(work, 'secret.txt')]); made.push('password-protected.zip'); } catch { skipped.push('password-protected.zip'); }
} else skipped.push('password-protected.zip (zip not installed)');

// Encrypted PDF (user password) and a PDF that only has an owner password (opens without a prompt)
const pdfSource = pick.get('pdf') ? join(from, pick.get('pdf')) : null;
if (pdfSource && hasTool('gs')) {
  try { run('gs', ['-q', '-dNOPAUSE', '-dBATCH', '-sDEVICE=pdfwrite', '-sOwnerPassword=owner', '-sUserPassword=secret', `-sOutputFile=${join(out, 'password-protected.pdf')}`, pdfSource]); made.push('password-protected.pdf'); } catch { skipped.push('password-protected.pdf'); }
  try { run('gs', ['-q', '-dNOPAUSE', '-dBATCH', '-sDEVICE=pdfwrite', '-sOwnerPassword=owner', `-sOutputFile=${join(out, 'owner-password-only.pdf')}`, pdfSource]); made.push('owner-password-only.pdf'); } catch { skipped.push('owner-password-only.pdf'); }
} else skipped.push('password-protected.pdf (no PDF or no ghostscript)');

// Office and OpenDocument files with a document-open password, through LibreOffice
if (hasTool('soffice')) {
  const office = [['docx', 'docx:MS Word 2007 XML', 'docx'], ['xlsx', 'xlsx:Calc MS Excel 2007 XML', 'xlsx'], ['pptx', 'pptx:Impress MS PowerPoint 2007 XML', 'pptx'], ['odt', 'odt:writer8', 'odt'], ['ods', 'ods:calc8', 'ods'], ['odp', 'odp:impress8', 'odp']];
  for (const [ext, filter] of office) {
    const source = pick.get(ext);
    if (!source) { skipped.push(`password-protected.${ext} (no sample)`); continue; }
    const dir = join(work, ext);
    mkdirSync(dir, { recursive: true });
    copyFileSync(join(from, source), join(dir, `in.${ext}`));
    const options = JSON.stringify({ EncryptFile: { type: 'boolean', value: 'true' }, DocumentOpenPassword: { type: 'string', value: 'secret' } });
    try {
      execFileSync('soffice', ['--headless', '--norestore', `-env:UserInstallation=file://${join(work, 'profile')}`, '--convert-to', `${filter}:${options}`, '--outdir', join(dir, 'out'), join(dir, `in.${ext}`)], { stdio: 'ignore', timeout: 120000 });
      const produced = join(dir, 'out', `in.${ext}`);
      if (existsSync(produced)) { copyFileSync(produced, join(out, `password-protected.${ext}`)); made.push(`password-protected.${ext}`); } else skipped.push(`password-protected.${ext} (LibreOffice wrote nothing)`);
    } catch { skipped.push(`password-protected.${ext} (LibreOffice failed)`); }
  }
} else skipped.push('password-protected Office files (LibreOffice not installed)');

// Encrypted SQLite (SQLCipher) looks like random bytes from the first byte: the page size is not even readable.
const sqlite = pick.get('sqlite');
if (sqlite) {
  const size = statSync(join(from, sqlite)).size;
  const noise = Buffer.alloc(size);
  for (let i = 0; i < size; i++) noise[i] = Math.floor(rand() * 256);
  writeFileSync(join(out, 'encrypted-like-sqlcipher.sqlite'), noise);
  made.push('encrypted-like-sqlcipher.sqlite');
}

// Encrypted archives from the committed fixtures (written by libarchive's own test suite)
const fixtures = join(process.cwd(), 'test', 'fixtures', 'archives');
if (existsSync(fixtures)) {
  for (const file of readdirSync(fixtures)) {
    if (/encrypt|passw/i.test(file) && !file.endsWith('.md')) { copyFileSync(join(fixtures, file), join(out, `password-protected-${file}`)); made.push(`password-protected-${file}`); }
  }
}

console.log(`Wrote ${made.length} edge-case files to ${out}`);
if (skipped.length) console.log(`Could not make: ${skipped.join('; ')}`);
