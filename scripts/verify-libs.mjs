// Checks the vendored browser libraries against src/webview/libs/MANIFEST.json.
// `--write` records the current hashes (run after deliberately updating a library).
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const libDir = join(root, 'src', 'webview', 'libs');
const manifestPath = join(libDir, 'MANIFEST.json');
const write = process.argv.includes('--write');

const sha256 = (file) => createHash('sha256').update(readFileSync(join(libDir, file))).digest('hex');
const files = readdirSync(libDir).filter((f) => f.endsWith('.js')).sort();
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : { libraries: {} };

const problems = [];
for (const file of files) {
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
    if (!files.includes(file)) problems.push(`${file}: listed in MANIFEST.json but missing`);
}

if (write) {
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
    console.log(`Recorded ${files.length} hashes.`);
} else if (problems.length) {
    console.error(problems.join('\n'));
    process.exit(1);
} else {
    console.log(`Vendored libraries match MANIFEST.json (${files.length} files).`);
}
