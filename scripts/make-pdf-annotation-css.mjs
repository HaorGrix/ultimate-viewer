// Derives src/webview/libs/pdfjs/pdf-annotations.css from the official pdfjs-dist stylesheet.
//
// Usage: node scripts/make-pdf-annotation-css.mjs <folder holding the unpacked pdfjs-dist package>
//
// pdf_viewer.css is written for current browsers (CSS nesting, light-dark()) and styles a whole viewer
// application. The annotation and editing layers are the only part this extension uses, and VS Code 1.75
// runs Chromium 102, so the script
//   1. flattens nesting with esbuild for Chrome 102,
//   2. keeps only the rules for the annotation layer, the annotation editor layer and their parts,
//   3. replaces light-dark(a, b) with its first argument (annotation widgets sit on the white page),
//   4. copies the icon files those rules refer to into libs/pdfjs/images/.
// Run `pnpm run libs:update` afterwards to record the new hashes.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { transform } from 'esbuild';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = process.argv[2];
if (!source) {
    console.error('Pass the folder that holds the unpacked pdfjs-dist package.');
    process.exit(1);
}
const packageDir = join(source, 'package');
const cssPath = join(packageDir, 'legacy', 'web', 'pdf_viewer.css');
const outDir = join(root, 'src', 'webview', 'libs', 'pdfjs');

const KEEP = /annotationLayer|annotationEditorLayer|annotationEditor|editToolbar|stampEditor|freeTextEditor|inkEditor|highlightEditor|colorPicker|resizer|\.draw|canvasWrapper|\.editor/;
const DROP = /annotationCommentButton|commentPopup|#addSignature|signatureDialog|#editorSignature|#editSignature|altText|AltText|noAltTextBadge|#addSignature|editDescription|mediaAnnotation|presentationMode|\.pdfViewer/;

/** Splits CSS text into top-level rules and at-rules. */
function topLevel(text) {
    const out = [];
    let depth = 0;
    let start = 0;
    let head = 0;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (c === '{') { if (depth === 0) head = i; depth++; }
        else if (c === '}') {
            depth--;
            if (depth === 0) { out.push({ selector: text.slice(start, head).trim(), body: text.slice(head + 1, i), raw: text.slice(start, i + 1).trim() }); start = i + 1; }
        } else if (c === ';' && depth === 0) start = i + 1;
    }
    return out;
}

const wanted = (rule) => (rule.selector.startsWith(':root') || KEEP.test(rule.selector)) && !DROP.test(rule.selector);

/** Replaces light-dark(a, b) by a, handling nested parentheses. */
function lightOnly(css) {
    let result = css;
    for (;;) {
        const at = result.indexOf('light-dark(');
        if (at === -1) return result;
        let depth = 0;
        let comma = -1;
        let end = -1;
        for (let i = at + 'light-dark'.length; i < result.length; i++) {
            const c = result[i];
            if (c === '(') depth++;
            else if (c === ')') { depth--; if (depth === 0) { end = i; break; } }
            else if (c === ',' && depth === 1 && comma === -1) comma = i;
        }
        if (end === -1 || comma === -1) throw new Error('Unbalanced light-dark() in the pdf.js stylesheet.');
        result = result.slice(0, at) + result.slice(at + 'light-dark('.length, comma).trim() + result.slice(end + 1);
    }
}

const flat = (await transform(readFileSync(cssPath, 'utf8'), { loader: 'css', target: 'chrome102' })).code;
const kept = [];
for (const rule of topLevel(flat)) {
    if (/^@(media|supports)/.test(rule.selector)) {
        const inner = topLevel(rule.body).filter(wanted);
        if (inner.length > 0 && !/print/.test(rule.selector)) kept.push(`${rule.selector} {\n${inner.map((r) => r.raw).join('\n')}\n}`);
    } else if (wanted(rule)) kept.push(rule.raw);
}

const css = lightOnly(kept.join('\n'));
const images = [...new Set([...css.matchAll(/url\(\s*["']?images\/([\w.-]+)["']?\s*\)/g)].map((m) => m[1]))].sort();
mkdirSync(join(outDir, 'images'), { recursive: true });
for (const name of images) {
    const from = join(packageDir, 'web', 'images', name);
    if (!existsSync(from)) throw new Error(`pdf.js stylesheet refers to a missing image: ${name}`);
    copyFileSync(from, join(outDir, 'images', name));
}
const header = '/* Derived from pdfjs-dist 6.5.438 web/pdf_viewer.css (Apache-2.0) by scripts/make-pdf-annotation-css.mjs. Do not edit by hand. */\n';
writeFileSync(join(outDir, 'pdf-annotations.css'), header + css + '\n');
console.log(`Wrote pdf-annotations.css (${css.length} bytes) and ${images.length} images.`);
