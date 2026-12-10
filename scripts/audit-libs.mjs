// Looks every vendored library up in OSV (https://osv.dev), because `pnpm audit` cannot see them.
/* global fetch */
// Exits 1 when any recorded version has a known advisory.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const manifestPath = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'webview', 'libs', 'MANIFEST.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));

/** Vendored file to the npm package name OSV knows it by. */
const NPM_NAMES = {
    'docx-preview.min.js': 'docx-preview',
    'exceljs.min.js': 'exceljs-hardened',
    'html2pdf.bundle.min.js': 'html2pdf.js',
    'jszip.min.js': 'jszip',
    'marked.min.js': 'marked',
    'pdf.esm.min.js': 'pdfjs-dist',
    'pdf.worker.esm.min.js': 'pdfjs-dist',
    'purify.min.js': 'dompurify',
    'xlsx.full.min.js': 'xlsx',
    'highlight.min.js': 'highlight.js',
    'highlight-extra.min.js': 'highlight.js',
    'katex.min.js': 'katex',
    'mermaid.min.js': 'mermaid',
    'docx.iife.js': 'docx',
    'graphviz.esm.js': '@hpcc-js/wasm-graphviz',
    'sql-wasm-browser.js': 'sql.js',
    'libarchive.js': 'libarchive.js',
    'libarchive-worker.js': 'libarchive.js',
    'fzstd.js': 'fzstd',
    'utif2.min.js': 'utif2',
    'ag-psd.min.js': 'ag-psd',
    'opentype.min.js': 'opentype.js',
    'fflate.min.js': 'fflate',
    'pdf-lib.min.js': 'pdf-lib',
    'hyparquet.iife.js': 'hyparquet',
    'arrow.iife.js': 'apache-arrow',
    'three-viewer.min.js': 'three',
};

/**
 * Advisories reviewed by hand and accepted for one exact version. SheetJS stopped publishing to npm at
 * 0.18.5, so OSV lists every npm version as affected. The vendored file is the official 0.20.3 build from
 * cdn.sheetjs.com, past both fixes (https://cdn.sheetjs.com/advisories/CVE-2023-30533 fixed in 0.19.3,
 * https://cdn.sheetjs.com/advisories/CVE-2024-22363 fixed in 0.20.2). Reviewed 2026-11-08.
 */
const ACCEPTED = {
    'xlsx@0.20.3': ['GHSA-4r6h-8v6p-xvw6', 'GHSA-5pgg-2g8v-p4x9'],
};

const queries = [];
const unmapped = [];
for (const [file, entry] of Object.entries(manifest.libraries)) {
    const name = NPM_NAMES[file];
    const version = /^\d+\.\d+\.\d+/.exec(entry.version)?.[0];
    if (!name || !version) {
        unmapped.push(file);
        continue;
    }
    queries.push({ file, name, version });
}
if (unmapped.length) {
    console.error(`Not mapped to an npm package, add them to NPM_NAMES: ${unmapped.join(', ')}`);
    process.exit(1);
}

const response = await fetch('https://api.osv.dev/v1/querybatch', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ queries: queries.map((q) => ({ package: { ecosystem: 'npm', name: q.name }, version: q.version })) }),
});
if (!response.ok) {
    console.error(`OSV answered ${response.status}. Try again later.`);
    process.exit(2);
}
const { results } = await response.json();

let vulnerable = 0;
queries.forEach((q, i) => {
    const accepted = ACCEPTED[`${q.name}@${q.version}`] ?? [];
    const all = (results[i].vulns ?? []).map((v) => v.id);
    const ids = all.filter((id) => !accepted.includes(id));
    if (ids.length) vulnerable += 1;
    const note = all.length > ids.length ? ` (accepted after review: ${all.filter((id) => accepted.includes(id)).join(', ')})` : '';
    console.log(`${ids.length ? 'VULNERABLE' : 'ok        '} ${q.name}@${q.version} (${q.file})${ids.length ? ': ' + ids.join(', ') : ''}${note}`);
});
process.exit(vulnerable ? 1 : 0);
