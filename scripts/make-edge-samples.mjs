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

// Office and OpenDocument files with a document-open password, through a LibreOffice macro. (soffice --convert-to does
// not encrypt, whatever filter options are passed.) The macro lives in a throwaway profile and writes new documents
// that contain a known sentence. docx is written with Standard encryption (Office 2007), odt and ods as ODF 1.2 with
// AES-256-CBC (the profile pins DefaultVersion to 4; LibreOffice's newer default is ODF 1.4 with Argon2, which the viewer
// reports as unsupported).
if (hasTool('soffice')) {
  const profile = join(work, 'profile');
  const macros = join(profile, 'user', 'Scripts', 'python');
  mkdirSync(macros, { recursive: true });
  writeFileSync(join(macros, 'mk.py'), [
    'import os, uno',
    'from com.sun.star.beans import PropertyValue',
    "OUT = os.environ['UVOUT']",
    'def pv(n, v):',
    '    p = PropertyValue(); p.Name = n; p.Value = v; return p',
    'def main(*args):',
    '    ctx = uno.getComponentContext()',
    "    desktop = ctx.ServiceManager.createInstanceWithContext('com.sun.star.frame.Desktop', ctx)",
    '    def make(kind, filt, name, fill):',
    "        doc = desktop.loadComponentFromURL('private:factory/' + kind, '_blank', 0, (pv('Hidden', True),))",
    '        fill(doc)',
    "        doc.storeToURL('file://' + OUT + '/' + name, (pv('FilterName', filt), pv('Password', 'secret')))",
    '        doc.close(True)',
    "    writer = lambda doc: doc.Text.setString('Hello from the encrypted document. Secret sentence: purple giraffes.')",
    '    def calc(doc):',
    '        s = doc.Sheets.getByIndex(0)',
    "        s.getCellByPosition(0, 0).setString('Name'); s.getCellByPosition(1, 0).setString('Value')",
    "        s.getCellByPosition(0, 1).setString('alpha'); s.getCellByPosition(1, 1).setValue(42)",
    "    make('swriter', 'writer8', 'password-protected.odt', writer)",
    "    make('scalc', 'calc8', 'password-protected.ods', calc)",
    "    make('swriter', 'MS Word 2007 XML', 'standard-encryption.docx', writer)",
    '',
  ].join('\n'));
  const registry = join(profile, 'user', 'registrymodifications.xcu');
  writeFileSync(registry, '<?xml version="1.0" encoding="UTF-8"?><oor:items xmlns:oor="http://openoffice.org/2001/registry" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><item oor:path="/org.openoffice.Office.Common/Save/ODF"><prop oor:name="DefaultVersion" oor:op="fuse"><value>4</value></prop></item></oor:items>');
  try {
    execFileSync('soffice', ['--headless', '--norestore', `-env:UserInstallation=file://${profile}`, 'vnd.sun.star.script:mk.py$main?language=Python&location=user'], { stdio: 'ignore', timeout: 180000, env: { ...process.env, UVOUT: out } });
    for (const name of ['password-protected.odt', 'password-protected.ods', 'standard-encryption.docx']) { if (existsSync(join(out, name))) made.push(name); else skipped.push(`${name} (LibreOffice wrote nothing)`); }
  } catch { skipped.push('password-protected odt, ods and standard-encryption docx (LibreOffice failed)'); }
} else skipped.push('password-protected Office and OpenDocument files (LibreOffice not installed)');

// Agile Office encryption (Office 2010 and later) and WinZip AES zips need Python packages: msoffcrypto-tool (MIT) and
// pyzipper (MIT). Install them in a throwaway venv and pass its python as UV_PYTHON; otherwise these are skipped.
const python = process.env.UV_PYTHON;
if (python) {
  const script = [
    'import io, sys, msoffcrypto, pyzipper',
    'out = sys.argv[1]',
    '# The Agile file is the LibreOffice document above, decrypted and encrypted again (msoffcrypto-tool writes a wrong',
    '# integrity value for packages smaller than a few kilobytes, so a hand-made tiny package is not used).',
    "source = msoffcrypto.OfficeFile(open(out + '/standard-encryption.docx', 'rb')); source.load_key(password='secret')",
    'plain = io.BytesIO(); source.decrypt(plain)',
    "enc = io.BytesIO(); msoffcrypto.OfficeFile(io.BytesIO(plain.getvalue())).encrypt('secret', enc)",
    "open(out + '/agile-encryption.docx', 'wb').write(enc.getvalue())",
    "files = {'notes.txt': b'Secret notes inside the encrypted archive. Purple giraffes.\\n' * 3, 'data/numbers.csv': b'a,b\\n1,2\\n3,4\\n'}",
    'for bits in (128, 192, 256):',
    "    with pyzipper.AESZipFile(out + f'/aes{bits}.zip', 'w', compression=pyzipper.ZIP_DEFLATED, encryption=pyzipper.WZ_AES) as zf:",
    "        zf.setpassword(b'secret'); zf.setencryption(pyzipper.WZ_AES, nbits=bits)",
    '        for name, data in files.items(): zf.writestr(name, data)',
    '',
  ].join('\n');
  try {
    execFileSync(python, ['-I', '-c', script, out], { stdio: 'ignore' });
    made.push('agile-encryption.docx', 'aes128.zip', 'aes192.zip', 'aes256.zip');
  } catch { skipped.push('agile-encryption.docx and the WinZip AES zips (the Python packages are missing)'); }
} else skipped.push('agile-encryption.docx and the WinZip AES zips (set UV_PYTHON to a python with msoffcrypto-tool and pyzipper)');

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
