// Checks the vendored browser libraries against src/webview/libs/MANIFEST.json.
// `--write` records the current hashes (run after deliberately updating a library).
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { join, dirname, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const libDir = join(root, 'src', 'webview', 'libs');
const manifestPath = join(libDir, 'MANIFEST.json');
const write = process.argv.includes('--write');

const sha256 = (file) => createHash('sha256').update(readFileSync(join(libDir, file))).digest('hex');
const posix = (p) => p.split(sep).join('/');

function walk(dir) {
    return readdirSync(dir).flatMap((name) => {
        const full = join(dir, name);
        return statSync(full).isDirectory() ? walk(full) : [posix(relative(libDir, full))];
    });
}

const topLevel = readdirSync(libDir).filter((f) => f.endsWith('.js') || f.endsWith('.mjs')).sort();
const assetFiles = ['katex', 'pdfjs', 'sqljs', 'libarchive', 'fonts'].flatMap((d) => walk(join(libDir, d))).sort();
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : { libraries: {} };
manifest.assets = manifest.assets || {};

const problems = [];
for (const file of topLevel) {
    const entry = manifest.libraries[file];
    if (!entry) {
        problems.push(`${file}: not listed in MANIFEST.json`);
        continue;
    }
    const actual = sha256(file);
    if (write) entry.sha256 = actual;
    else if (entry.sha256 !== actual) problems.push(`${file}: hash differs from MANIFEST.json`);
}
for (const file of Object.keys(manifest.libraries)) {
    if (!topLevel.includes(file)) problems.push(`${file}: listed in MANIFEST.json but missing`);
}

for (const file of assetFiles) {
    const entry = manifest.assets[file];
    const actual = sha256(file);
    if (write) manifest.assets[file] = { ...entry, sha256: actual };
    else if (!entry) problems.push(`${file}: not listed in MANIFEST.json assets`);
    else if (entry.sha256 !== actual) problems.push(`${file}: hash differs from MANIFEST.json`);
}
for (const file of Object.keys(manifest.assets)) {
    if (file === 'note') continue;
    if (!assetFiles.includes(file)) {
        if (write) delete manifest.assets[file];
        else problems.push(`${file}: listed in MANIFEST.json assets but missing`);
    }
}

if (write) {
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
    console.log(`Recorded ${topLevel.length} libraries and ${assetFiles.length} asset files.`);
} else if (problems.length) {
    console.error(problems.join('\n'));
    process.exit(1);
} else {
    console.log(`Vendored libraries match MANIFEST.json (${topLevel.length} files, ${assetFiles.length} assets).`);
}
