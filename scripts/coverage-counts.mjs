#!/usr/bin/env node
/* Counts what the viewer covers, from the repository's own data, and writes documentation/Coverage-Counts.md.
 * Viewers: package.json contributes.customEditors. Converters: the converter modules named by the registry
 * (convertExtras.js BUILT_IN plus every UVConvertGroups push), loaded and asked targetsFor() for each registered extension.
 * Editors: extension lists exported by the editor modules and the edit sets in src/formats.ts. Any file or list it cannot
 * load or find is an error: nothing is skipped. Run: pnpm run coverage:counts */
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const WEB = join(ROOT, 'src', 'webview');
const ENGINES = join(WEB, 'engines');

const read = (path) => {
    if (!existsSync(path)) throw new Error(`Missing file: ${path}`);
    return readFileSync(path, 'utf8');
};
const load = (path) => {
    if (!existsSync(path)) throw new Error(`Missing module: ${path}`);
    return require(path);
};
const sorted = (set) => [...set].sort();

/** The string literals of `new Set([...])` assigned to a named constant in a TypeScript file. */
function setLiteral(file, name) {
    const text = read(file);
    const m = new RegExp(`export const ${name}[^=]*=\\s*new Set\\(\\[([\\s\\S]*?)\\]\\)`).exec(text);
    if (!m) throw new Error(`Set ${name} not found in ${file}`);
    const items = [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
    if (!items.length) throw new Error(`Set ${name} in ${file} is empty`);
    return new Set(items);
}

/** The string literals of the first `[...]` that follows a regular expression match in a source file. */
function listAfter(file, pattern) {
    const m = pattern.exec(read(file));
    if (!m) throw new Error(`Pattern ${pattern} not found in ${file}`);
    const items = [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
    if (!items.length) throw new Error(`Empty list for ${pattern} in ${file}`);
    return items;
}

/** 1. Viewers. */
function countViewers(pkg) {
    const editors = pkg.contributes && pkg.contributes.customEditors;
    if (!Array.isArray(editors) || editors.length === 0) throw new Error('package.json has no contributes.customEditors');
    const perEditor = {};
    const extensions = new Set();
    for (const editor of editors) {
        const patterns = editor.selector.map((s) => s.filenamePattern);
        perEditor[editor.viewType] = patterns.length;
        for (const p of patterns) {
            const m = /^\*\.(.+)$/.exec(p);
            if (m) extensions.add(m[1].toLowerCase());
        }
    }
    const total = Object.values(perEditor).reduce((a, b) => a + b, 0);
    return { perEditor, total, extensions };
}

/** 2. Converters. */
function registryGlobals() {
    const dir = join(ENGINES, 'convert');
    const extras = read(join(dir, 'convertExtras.js'));
    const built = /const BUILT_IN = \[([\s\S]*?)\];/.exec(extras);
    if (!built) throw new Error('BUILT_IN not found in convertExtras.js');
    const entries = [...built[1].matchAll(/global: '(\w+)'/g)].map((m) => ({ global: m[1], via: 'convertExtras.js BUILT_IN' }));
    const manifest = JSON.parse(read(join(WEB, 'scripts.json')));
    const listed = new Set([...(manifest.scripts || [])]);
    const files = [...listed].filter((f) => /^engines\/convert\/\w+Convert\.js$/.test(f));
    for (const f of files) {
        const m = /UVConvertGroups[\s\S]{0,120}?\.push\(\{ global: '(\w+)' \}\)/.exec(read(join(WEB, f)));
        if (m) entries.push({ global: m[1], via: 'UVConvertGroups.push' });
    }
    // Each global is defined by exactly one converter file; find it.
    return entries.map((e) => {
        const owners = files.filter((f) => new RegExp(`root\\.${e.global}\\s*=`).test(read(join(WEB, f))) || new RegExp(`window\\.${e.global}\\s*=`).test(read(join(WEB, f))));
        if (owners.length !== 1) throw new Error(`${e.global} should be defined by exactly one file in scripts.json, found ${owners.length}`);
        return { ...e, file: owners[0] };
    });
}

function countConverters(extensions) {
    const groups = [];
    const addGroup = (name, file, mod) => {
        const sources = new Set();
        const pairs = new Set();
        const targets = new Set();
        for (const ext of extensions) {
            const t = mod.targetsFor(ext, new Uint8Array(0));
            if (!Array.isArray(t)) throw new Error(`${name}.targetsFor(${ext}) did not return a list`);
            if (t.length) sources.add(ext);
            for (const option of t) {
                const target = option.format || option.target || option.ext;
                if (!target) throw new Error(`${name}: target without format for ${ext}`);
                targets.add(target);
                pairs.add(`${ext}>${target}`);
            }
        }
        groups.push({ name, file, sources: sorted(sources), targets: sorted(targets), pairs });
    };
    for (const entry of registryGlobals()) addGroup(entry.global, entry.file, load(join(WEB, entry.file)));
    const registry = groups.slice();
    // Convert menu groups that are not in the registry: structured text (csv, json, yaml...) and fonts.
    addGroup('UVStructConvert', 'structConvert.js', load(join(WEB, 'structConvert.js')));
    addGroup('UVFontConvertCore', 'fontConvertCore.js', load(join(WEB, 'fontConvertCore.js')));
    const menu = groups.slice(registry.length);
    const distinct = (list) => new Set(list.flatMap((g) => [...g.pairs])).size;
    return {
        registry, menu,
        registryPairs: registry.reduce((n, g) => n + g.pairs.size, 0),
        registryDistinctPairs: distinct(registry),
        menuPairs: menu.reduce((n, g) => n + g.pairs.size, 0),
        allDistinctPairs: distinct(groups),
    };
}

/** 3. Editors. */
function countEditors(extensions) {
    const fmt = join(ROOT, 'src', 'formats.ts');
    const rules = join(ROOT, 'src', 'takeoverRules.ts');
    const inPlace = setLiteral(fmt, 'EDITABLE_EXTENSIONS');
    const copyEdit = setLiteral(fmt, 'COPY_EDIT_EXTENSIONS');
    const textEngine = setLiteral(rules, 'TEXT_ENGINE_EXTENSIONS');
    const binary = setLiteral(rules, 'BINARY_VIEWER_EXTENSIONS');
    const rows = [];
    const row = (family, patterns, edits, source) => rows.push({ family, patterns: sorted(new Set(patterns)), edits, source });

    row('Text and code', textEngine, 'Type in the page, find and replace, undo; saves over the file. Over the size cap it opens read-only.', 'src/takeoverRules.ts TEXT_ENGINE_EXTENSIONS; src/webview/engines/text/codeView.js');
    const treeExts = load(join(ENGINES, 'text', 'treeEditFormats.js')).KINDS.filter((e) => textEngine.has(e));
    row('Structured text tree', treeExts, 'Edit values, keys and nodes in a tree; add, delete and move nodes. Kinds are matched to extensions by name; yml shares the yaml kind and is not counted.', 'src/webview/engines/text/treeEdit.js, treeEditFormats.js');
    row('PDF annotations', ['pdf'].filter((e) => inPlace.has(e)), 'Highlight, text box, drawing, image stamp; saved as an incremental update. Files over 100 MB open read-only.', 'src/webview/pdfAnnotate.js, pdfAnnotateCore.js, src/formats.ts');
    const wordList = listAfter(join(WEB, 'docxEditView.js'), /extensions: \[([^\]]*)\]/);
    row('Word (in place)', wordList, 'Edit paragraphs and headings; only word/document.xml is replaced.', 'src/webview/docxEditView.js');
    row('Spreadsheet cells (in place)', ['xlsx', 'csv', 'tsv'].filter((e) => inPlace.has(e)), 'Edit cells, rows and columns, formulas on xlsx.', 'src/webview/spreadsheetView.js, src/formats.ts');
    row('Markdown', ['md', 'markdown'].filter((e) => inPlace.has(e)), 'Edit the source beside the rendered page.', 'src/webview/markdownView.js, src/formats.ts');
    row('SQLite', sorted(inPlace).filter((e) => /^(db|sqlite3?|db3|s3db|sl3|gpkg|sdb)$/.test(e)), 'Edit rows, add and drop tables and columns, run SQL.', 'src/webview/sqliteEdit.js, sqliteEditUi.js; src/formats.ts');
    const svgExts = ['svg'].filter((e) => inPlace.has(e));
    row('SVG', svgExts, 'Edit shapes and attributes of an SVG; chosen by file content, not name.', 'src/webview/engines/editmedia/svgEditView.js');

    const tg = ['Notebook', 'Cal', 'Mail', 'Feed', 'Geo', 'Code'].map((n) => ({ n, mod: load(join(ENGINES, 'textgeo', `tg${n}.js`)) }));
    for (const { n, mod } of tg) {
        const labels = { Notebook: 'cells of a notebook', Cal: 'events and contacts', Mail: 'message headers and body', Feed: 'feed items and links', Geo: 'map placemarks and tracks', Code: 'diagram, G-code and font-metric text' };
        row(`Text-based data: ${n.toLowerCase()}`, mod.EXTENSIONS, `Edit ${labels[n]} through a form.`, `src/webview/engines/textgeo/tg${n}.js, tgEdit.js`);
    }
    row('3D mesh (copy)', load(join(ENGINES, 'textgeo', 'tgMesh.js')).EXTENSIONS, 'Move, scale and rotate, merge, simplify; saves a new mesh file.', 'src/webview/engines/textgeo/tgMesh.js');

    row('ZIP-family archive (copy)', load(join(ENGINES, 'editors2', 'archiveEditCore.js')).EDITABLE_EXTENSIONS, 'Rename, delete and add entries; saves a new archive.', 'src/webview/engines/editors2/archiveEditCore.js, archiveEditUi.js');
    row('Tar family (copy)', load(join(ENGINES, 'editors2', 'tarEditCore.js')).EDITABLE_EXTENSIONS, 'Rename, delete and add entries; saves a new tarball.', 'src/webview/engines/editors2/tarEditCore.js, tarEditUi.js');
    row('Pixel image (copy)', load(join(ENGINES, 'editors2', 'imageEditCore.js')).EDITABLE_EXTENSIONS, 'Crop, rotate, resize, adjust, annotate; saves a new image.', 'src/webview/engines/editors2/imageEditCore.js, imageEditUi.js');
    row('Spreadsheet (copy)', load(join(ENGINES, 'editorsOffice', 'sheetCopyCore.js')).EXTENSIONS, 'Edit cells; saves a new .xlsx.', 'src/webview/engines/editorsOffice/sheetCopyCore.js');
    row('Word-family (copy)', load(join(ENGINES, 'editorsOffice', 'wordEditCore.js')).EXTENSIONS, 'Edit text blocks; saves a new .docx.', 'src/webview/engines/editorsOffice/wordEditCore.js, wordEditUi.js');
    row('Slides (copy)', load(join(ENGINES, 'editorsOffice', 'pptxEditCore.js')).EXTENSIONS, 'Edit slide text, reorder and delete slides; saves a new .pptx.', 'src/webview/engines/editorsOffice/pptxEditCore.js, pptxEditUi.js');
    const audio = load(join(ENGINES, 'editmedia', 'audioTagCore.js')).EXTENSIONS;
    row('Audio tags (copy)', audio, 'Edit title, artist, album, cover and other tags.', 'src/webview/engines/editmedia/audioTagCore.js, metaEditUi.js');
    row('Picture metadata (copy)', [...read(join(ENGINES, 'editmedia', 'metaEditUi.js')).match(/IMAGE_KIND = \{([^}]*)\}/)[1].matchAll(/(\w+):/g)].map((m) => m[1]), 'Edit EXIF, text chunks and GPS; strip metadata.', 'src/webview/engines/editmedia/metaEditUi.js, exifCore.js, pngTextCore.js, webpMetaCore.js');
    row('Subtitles (copy)', load(join(ENGINES, 'editmedia', 'subtitleEditCore.js')).EXTENSIONS, 'Shift and scale timing, edit cue text, renumber.', 'src/webview/engines/editmedia/subtitleEditCore.js, subtitleEditUi.js');
    const midi = ['mid', 'midi'].filter((e) => copyEdit.has(e));
    row('MIDI (copy)', midi, 'Transpose, quantise, delete notes, change tempo.', 'src/webview/engines/editors2/midiEditCore.js, midiEditUi.js; src/formats.ts');
    const fixed = new Set(rows.flatMap((r) => r.patterns));
    const tableExts = sorted(copyEdit).filter((e) => !fixed.has(e));
    row('Columnar and statistics tables (copy)', tableExts, 'Rename, add and delete columns and rows; saves CSV or JSON Lines. Rest of src/formats.ts COPY_EDIT_EXTENSIONS.', 'src/webview/engines/editorsData/tableEditCore.js, tableEditUi.js; src/formats.ts');
    row('Hex editor (binary types)', sorted(binary), 'Overwrite, insert, delete and fill bytes; saves a new file. Also offered for any extension that no text viewer claims; files over 64 MB are refused.', 'src/formats.ts canHexEdit; src/webview/engines/editors2/hexEditCore.js, hexEditUi.js');

    for (const r of rows) for (const e of r.patterns) if (!e) throw new Error(`Empty extension in ${r.family}`);
    const known = new Set(extensions);
    const outside = rows.map((r) => ({ family: r.family, missing: r.patterns.filter((e) => !known.has(e)).length }));
    const allEditable = new Set(rows.flatMap((r) => r.patterns));
    return { rows, familyCount: rows.length, distinctExtensions: allEditable.size, outside };
}

export function computeCounts() {
    const pkg = JSON.parse(read(join(ROOT, 'package.json')));
    const viewers = countViewers(pkg);
    const converters = countConverters(viewers.extensions);
    const editors = countEditors(viewers.extensions);
    return { viewers, converters, editors };
}

const list = (items, max) => (items.length <= max ? items.join(', ') : `${items.slice(0, max).join(', ')} and ${items.length - max} more`);

export function renderMarkdown(c) {
    const v = c.viewers;
    const k = c.converters;
    const e = c.editors;
    const out = [];
    out.push('# Coverage counts', '');
    out.push('Generated by `pnpm run coverage:counts` (scripts/coverage-counts.mjs). Do not edit by hand; run it again after a change.', '');
    out.push('## Headline', '');
    out.push(`- Viewers: ${v.total} registered file patterns, ${v.extensions.size} distinct extensions.`);
    out.push(`- Converters: ${k.registry.length} registry groups with ${k.registryDistinctPairs} source-to-target pairs; ${k.menu.length} more menu groups bring the total to ${k.allDistinctPairs} pairs.`);
    out.push(`- Editors: ${e.familyCount} editor families covering ${e.distinctExtensions} distinct extensions.`, '');
    out.push('## 1. Viewers', '');
    out.push('Source: package.json, contributes.customEditors.', '');
    out.push('| Custom editor | Patterns |', '| --- | ---: |');
    for (const [name, n] of Object.entries(v.perEditor)) out.push(`| ${name} | ${n} |`);
    out.push(`| Total | ${v.total} |`, '');
    out.push(`Distinct extensions (patterns of the form *.ext): ${v.extensions.size}. The pattern * of ultimateViewer.any is a fallback and is not an extension.`, '');
    out.push('## 2. Converters', '');
    out.push('A pair is one source extension and one target format. Each module was loaded and asked for its targets for every registered extension. Registry groups: convertExtras.js BUILT_IN plus every UVConvertGroups push.', '');
    out.push('| Group | File | Source types | Targets | Pairs |', '| --- | --- | ---: | --- | ---: |');
    for (const g of k.registry) out.push(`| ${g.name} | ${g.file.replace('engines/convert/', '')} | ${g.sources.length} | ${list(g.targets, 8)} (${g.targets.length}) | ${g.pairs.size} |`);
    out.push(`| Registry total | | | | ${k.registryPairs} |`, '');
    out.push(`The same pair can be offered by two groups, so the distinct registry total is ${k.registryDistinctPairs}.`);
    out.push('Targets were read with an empty file body. Groups that list items from the file content (archives, databases) may offer more at run time. Pack and code groups apply to most text and binary types (compress, encode, convert text), which is why their pair counts are large.', '');
    out.push('Convert menu groups outside the registry:', '');
    out.push('| Group | File | Source types | Targets | Pairs |', '| --- | --- | ---: | --- | ---: |');
    for (const g of k.menu) out.push(`| ${g.name} | ${g.file} | ${g.sources.length} | ${list(g.targets, 8)} (${g.targets.length}) | ${g.pairs.size} |`);
    out.push('', 'Source types per group (first ten):', '');
    for (const g of [...k.registry, ...k.menu]) out.push(`- ${g.name}: ${list(g.sources, 10)}`);
    out.push('', '## 3. Editors', '');
    out.push('"In place" saves over the file; "copy" saves a new file through the Save dialog. Patterns come from the editor module\'s own list where it has one (src/formats.ts sets otherwise); the source column names the file for each row.', '');
    out.push('| Family | Patterns | What can be edited | Source |', '| --- | ---: | --- | --- |');
    for (const r of e.rows) out.push(`| ${r.family} | ${r.patterns.length} | ${r.edits} | ${r.source} |`);
    out.push('', `Distinct extensions with at least one editor: ${e.distinctExtensions}. The same extension can have several editors, so the family counts do not add up to it.`);
    return out.join('\n') + '\n';
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
    const counts = computeCounts();
    const md = renderMarkdown(counts);
    writeFileSync(join(ROOT, 'documentation', 'Coverage-Counts.md'), md);
    process.stdout.write(md);
}
