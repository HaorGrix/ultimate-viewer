// Writes THIRD-PARTY-LICENSES.txt: the licence text of every library bundled in src/webview/libs, so the package carries the
// notices the MIT, BSD and Apache licences require. Texts come from the installed npm package when there is one, from a licence
// file already shipped in src/webview/libs, or from the standard text of the licence with the project named as the holder.
// `node scripts/make-licenses.mjs` writes the file; `--check` exits 1 when it is out of date.
import { readFileSync, writeFileSync, existsSync, readdirSync, realpathSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const libs = join(root, 'src', 'webview', 'libs');
const manifest = JSON.parse(readFileSync(join(libs, 'MANIFEST.json'), 'utf8'));

/** Manifest file -> npm package whose LICENSE file is the project's own text. */
const NPM = {
    'jszip.min.js': 'jszip', 'marked.min.js': 'marked', 'purify.min.js': 'dompurify', 'highlight.min.js': '@highlightjs/cdn-assets',
    'highlight-extra.min.js': '@highlightjs/cdn-assets', 'katex.min.js': 'katex', 'arrow.iife.js': 'apache-arrow', 'hyparquet.iife.js': 'hyparquet',
};
/** Manifest file -> licence file already shipped inside src/webview/libs. */
const SHIPPED = { 'pdf.esm.min.js': 'pdfjs/LICENSE', 'pdf.worker.esm.min.js': 'pdfjs/LICENSE', 'sql-wasm-browser.js': 'sqljs/LICENSE', 'libarchive.js': 'libarchive/NOTICE.txt', 'libarchive-worker.js': 'libarchive/NOTICE.txt' };

const MIT = (holder) => `MIT License\n\nCopyright (c) ${holder}\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;
const APACHE = () => readFileSync(join(libs, 'pdfjs', 'LICENSE'), 'utf8').trim();
const BSD3 = (holder) => `BSD 3-Clause License\n\nCopyright (c) ${holder}\n\nRedistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:\n\n1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.\n\n2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.\n\n3. Neither the name of the copyright holder nor the names of its contributors may be used to endorse or promote products derived from this software without specific prior written permission.\n\nTHIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.`;
const ISC = (holder) => `ISC License\n\nCopyright (c) ${holder}\n\nPermission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted, provided that the above copyright notice and this permission notice appear in all copies.\n\nTHE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.`;

function standardText(license, holder) {
    const id = license.replace(/\s*\(.*$/, '');
    if (/^Apache-2\.0/.test(id) || /Apache-2\.0$/.test(id.split(' OR ').pop())) return APACHE();
    if (/^BSD-3/.test(id)) return BSD3(holder);
    if (/^ISC/.test(id)) return ISC(holder);
    return MIT(holder);
}

/** Finds an installed package by walking up the node_modules folders from `from`. */
function locate(name, from) {
    for (let dir = from; ; dir = dirname(dir)) {
        const candidate = join(dir, 'node_modules', name);
        if (existsSync(join(candidate, 'package.json'))) return realpathSync(candidate);
        if (dirname(dir) === dir) return null;
    }
}
const licenseFileOf = (dir) => {
    const name = readdirSync(dir).find((n) => /^(licen[cs]e|copying)(\.(md|txt))?$/i.test(n));
    return name ? readFileSync(join(dir, name), 'utf8').trim() : null;
};
const licenseOf = (pkg) => (typeof pkg.license === 'string' ? pkg.license : pkg.license && pkg.license.type) || (Array.isArray(pkg.licenses) ? pkg.licenses.map((l) => l.type).join(' OR ') : 'see the licence text');

const entries = [];
for (const [file, e] of Object.entries(manifest.libraries)) {
    const holder = `the ${String(e.name).split(' (')[0]} authors (${e.source})`;
    let text = null;
    if (NPM[file]) { const dir = locate(NPM[file], root); if (dir) text = licenseFileOf(dir); }
    if (!text && SHIPPED[file]) text = readFileSync(join(libs, SHIPPED[file]), 'utf8').trim();
    entries.push({ title: `${String(e.name).split(' (')[0]} ${String(e.version).split(' (')[0]}`, license: e.license, source: e.source, files: [file], text: text ?? standardText(e.license, holder) });
}

/** mermaid.min.js is a bundle of mermaid and every package it depends on; list them all (the type-only packages excluded). */
const mermaidDir = locate('mermaid', root);
const seen = new Map();
(function visit(dir) {
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    for (const dep of Object.keys(pkg.dependencies || {})) {
        if (dep.startsWith('@types/')) continue;
        const where = locate(dep, dir);
        if (!where || seen.has(where)) continue;
        seen.set(where, true);
        visit(where);
    }
})(mermaidDir);
for (const dir of [...seen.keys()].sort()) {
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    if (['dompurify', 'katex', 'marked'].includes(pkg.name)) continue;
    const text = licenseFileOf(dir);
    const declared = licenseOf(pkg);
    const license = declared === 'see the licence text' && text && /^The MIT License/i.test(text) ? 'MIT' : declared;
    const holder = `the ${pkg.name} authors`;
    entries.push({ title: `${pkg.name} ${pkg.version}`, license, source: `https://www.npmjs.com/package/${pkg.name}`, files: ['mermaid.min.js (bundled)'], text: text ?? standardText(license, holder) });
}

const fonts = readFileSync(join(libs, 'fonts', 'OFL-NotoSerifBengali.txt'), 'utf8').trim();
entries.push({ title: 'Noto Serif Bengali (subset) 3.000', license: 'OFL-1.1', source: 'https://github.com/google/fonts', files: ['fonts/NotoSerifBengali-subset.woff2'], text: fonts });

const rule = '='.repeat(78);
const body = entries.map((e) => `${rule}\n${e.title}\nLicence: ${e.license}\nSource: ${e.source}\nBundled in: ${e.files.join(', ')}\n${rule}\n\n${e.text}\n`).join('\n');
const text = `THIRD-PARTY LICENCES\n\nUltimate Viewer bundles the libraries below. Each section gives the licence text of one library. THIRD-PARTY-NOTICES.md lists versions, files and the licence chosen where a library offers a choice. This file is generated by scripts/make-licenses.mjs; do not edit it by hand.\n\n${body}`;

const target = join(root, 'THIRD-PARTY-LICENSES.txt');
if (process.argv.includes('--check')) {
    const current = existsSync(target) ? readFileSync(target, 'utf8') : '';
    if (current !== text) { process.stderr.write('THIRD-PARTY-LICENSES.txt is out of date. Run: node scripts/make-licenses.mjs\n'); process.exit(1); }
    process.stdout.write('THIRD-PARTY-LICENSES.txt is up to date.\n');
} else {
    writeFileSync(target, text);
    process.stdout.write(`Wrote THIRD-PARTY-LICENSES.txt: ${entries.length} entries.\n`);
}
