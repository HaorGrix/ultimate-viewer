/* Runs every converter group on real files and writes each output to a folder with a manifest, so an independent
 * tool (validate.py) can check the outputs. Usage: node runGroups.mjs <outDir> [group,group...]
 * Corpus: Review/samples, test/fixtures, test/e2e/samples. One real file per source type per group is used. */
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, extname, basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { synth } from './synth.mjs';

const require = createRequire(import.meta.url);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const WEB = join(ROOT, 'src', 'webview');
const CONV = join(WEB, 'engines', 'convert');
const out = process.argv[2];
const only = process.argv[3] ? new Set(process.argv[3].split(',')) : null;
if (!out) throw new Error('usage: runGroups.mjs <outDir> [groups]');
mkdirSync(out, { recursive: true });

const JSZip = require(join(WEB, 'libs', 'jszip.min.js'));
globalThis.JSZip = JSZip;
const XLSX = require(join(WEB, 'libs', 'xlsx.full.min.js'));
const initSqlJs = require(join(WEB, 'libs', 'sql-wasm-browser.js'));
const fflate = require(join(WEB, 'libs', 'fflate.min.js'));
const fzstd = require(join(WEB, 'libs', 'fzstd.js'));
const SQL = await initSqlJs({ wasmBinary: readFileSync(join(WEB, 'libs', 'sqljs', 'sql-wasm-browser.wasm')) });
const lib = (file, name) => { new vm.Script(readFileSync(join(WEB, 'libs', file), 'utf8')).runInThisContext(); return globalThis[name]; };
const T = require(join(CONV, 'tableConvert.js'));
T.configure({ SQL, XLSX, Sources: require(join(WEB, 'dataSources.js')), win: { UVParquetLib: lib('hyparquet.iife.js', 'UVParquetLib'), UVArrowLib: lib('arrow.iife.js', 'UVArrowLib') } });
require(join(CONV, 'reportArrays.js')).configure({ SQL, JSZip });
require(join(CONV, 'packArchive.js')).configure({ JSZip, fflate, fzstd });

const GROUPS = {
    UVMeshConvert: 'meshConvert.js', UVGeoConvert: 'geoConvert.js', UVKeyConvert: 'keyConvert.js', UVStatConvert: 'statConvert.js',
    UVMediaConvert: 'mediaConvert.js', UVCodeConvert: 'codeConvert.js', UVPackConvert: 'packConvert.js', UVTableConvert: 'tableConvert.js',
    UVDocConvert: 'docConvert.js', UVOfficeConvert: 'officeConvert.js', UVDiagramConvert: 'diagramConvert.js', UVRasterConvert: 'rasterConvert.js',
    UVReportConvert: 'reportConvert.js',
};
const mods = {};
for (const [name, file] of Object.entries(GROUPS)) mods[name] = require(join(CONV, file));
mods.UVStructConvert = require(join(WEB, 'structConvert.js'));
mods.UVFontConvertCore = require(join(WEB, 'fontConvertCore.js'));

// ---- corpus
const BAD = /^(hostile|bomb|broken|corrupt|truncated|bad-|garbage|fake|merge-bomb|too-many|deeply|damaged|header-only|encrypted)/i;
const corpus = new Map();
const walk = (dir, depth = 0) => {
    if (!existsSync(dir) || depth > 3) return;
    for (const n of readdirSync(dir)) {
        const p = join(dir, n);
        const s = statSync(p);
        if (s.isDirectory()) { walk(p, depth + 1); continue; }
        if (s.size > 8e6 || s.size === 0 || BAD.test(n)) continue;
        let ext = extname(n).slice(1).toLowerCase();
        if (n.endsWith('.drawio.xml')) ext = 'xml';
        if (!ext) continue;
        if (!corpus.has(ext)) corpus.set(ext, []);
        corpus.get(ext).push(p);
    }
};
const CONF = join(homedir(), 'Desktop', 'UltimateViewer-Review', 'conformance');
const confManifest = existsSync(join(CONF, 'manifest.json')) ? JSON.parse(readFileSync(join(CONF, 'manifest.json'), 'utf8')) : { extensions: {} };
/** Conformance fixtures of one kind for extensions whose source is real (existing or generated), never hand built. */
const confFile = (ext, kind) => {
    const info = confManifest.extensions[ext];
    if (!info || !['real-existing', 'real-generated'].includes(info.source)) return null;
    const p = join(CONF, ext, `${kind}.${ext}`);
    return existsSync(p) ? p : null;
};
walk(join(homedir(), 'Desktop', 'UltimateViewer-Review', 'samples'));
walk(join(ROOT, 'test', 'fixtures'));
walk(join(ROOT, 'test', 'e2e', 'samples'));
const allExts = [...new Set([...corpus.keys(), ...JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).contributes.customEditors.flatMap((e) => e.selector.map((s) => (/^\*\.(.+)$/.exec(s.filenamePattern) || [])[1]).filter(Boolean))])];

for (const ext of Object.keys(confManifest.extensions)) {
    const v = confFile(ext, 'valid');
    if (v && statSync(v).size <= 8e6) { if (!corpus.has(ext)) corpus.set(ext, []); corpus.get(ext).push(v); }
}
const BAD_MODE = process.argv[4] === 'bad';

const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout after ' + ms + ' ms')), ms))]);
const PER_EXT = { UVCodeConvert: 1, UVPackConvert: 1 };
const manifest = [];
const zlibNode = require('node:zlib');
const run = async (gname, mod, ext, t, bytes) => {
    if (gname === 'UVStructConvert') {
        const r = mod.convert(ext, t.format || t.target, new TextDecoder().decode(bytes));
        return r.ok === false || r.error ? { ok: false, error: { message: String(r.error && r.error.message || r.error) } } : { ok: true, ext: r.ext, data: new TextEncoder().encode(r.text), warnings: r.warnings || [] };
    }
    if (gname === 'UVFontConvertCore') {
        const fn = ext === 'woff' ? mod.woffToSfnt : mod.sfntToWoff;
        const zl = { deflate: (b) => new Uint8Array(zlibNode.deflateSync(b)), inflate: (b) => new Uint8Array(zlibNode.inflateSync(b)) };
        let r;
        try { r = fn(bytes, zl); } catch (e) { if (e instanceof Error && e.message) return { ok: false, error: { message: e.message } }; throw e; }
        return { ok: true, ext: r.ext || t.ext || 'woff', data: r.bytes || r, warnings: mod.lossNotes(ext) };
    }
    return mod.convert(ext, t.format, bytes);
};
const safe = (s) => String(s).replace(/[^A-Za-z0-9._-]/g, '_');

for (const [gname, mod] of Object.entries(mods)) {
    if (only && !only.has(gname)) continue;
    for (const ext of allExts) {
        let targets;
        try { targets = mod.targetsFor(ext, new Uint8Array(0)) || []; } catch (e) { manifest.push({ group: gname, ext, status: 'targets-error', error: String(e.message || e) }); continue; }
        if (!targets.length) continue;
        if (BAD_MODE) {
            for (const kind of ['empty', 'truncated', 'corrupt']) {
                const f = confFile(ext, kind);
                if (!f) continue;
                const bytes = new Uint8Array(readFileSync(f));
                for (const t0_ of targets.slice(0, 4)) {
                    const t = { ...t0_, format: t0_.format || t0_.target };
                    const row = { group: gname, ext, kind, src: f, srcBytes: bytes.length, format: t.format };
                    const t0 = Date.now();
                    try {
                        const r = await withTimeout(run(gname, mod, ext, t, bytes), 20000);
                        row.ms = Date.now() - t0;
                        if (r && r.ok) {
                            const data = r.data instanceof Uint8Array ? r.data : new TextEncoder().encode(String(r.text ?? ''));
                            const name = `${safe(gname)}__${kind}.${safe(ext)}__${safe(t.format)}.${safe(r.ext || t.ext || 'bin')}`;
                            writeFileSync(join(out, name), data);
                            Object.assign(row, { status: 'ok', outFile: name, outExt: r.ext || t.ext, outBytes: data.length, warnings: r.warnings || [] });
                        } else Object.assign(row, { status: 'refused', error: r && r.error ? r.error.message || String(r.error) : 'no result' });
                    } catch (e) { Object.assign(row, { status: 'throw', error: String(e && e.message || e), ms: Date.now() - t0 }); }
                    manifest.push(row);
                }
            }
            continue;
        }
        const real = (corpus.get(ext) || []).slice(0, PER_EXT[gname] || 2).map((f) => ({ name: f, bytes: new Uint8Array(readFileSync(f)) }));
        const files = real.length ? real : await synth(ext, gname);
        if (!real.length && files.length) {
            mkdirSync(join(out, '_src'), { recursive: true });
            for (const f of files) { const p = join(out, '_src', f.name); writeFileSync(p, f.bytes); f.name = p; }
        }
        if (!files.length) { manifest.push({ group: gname, ext, status: 'no-sample', targets: targets.map((t) => t.format) }); continue; }
        for (const { name: file, bytes } of files) {
            let tlist = targets;
            try { const t2 = mod.targetsFor(ext, bytes); if (Array.isArray(t2) && t2.length) tlist = t2; } catch { /* keep the empty-body list */ }
            for (const t0_ of tlist) {
                const t = { ...t0_, format: t0_.format || t0_.target };
                const row = { group: gname, ext, src: file, srcBytes: bytes.length, format: t.format };
                const t0 = Date.now();
                try {
                    const r = await withTimeout(run(gname, mod, ext, t, bytes), 60000);
                    row.ms = Date.now() - t0;
                    if (r && r.ok) {
                        const data = r.data instanceof Uint8Array ? r.data : new TextEncoder().encode(String(r.text ?? ''));
                        const name = `${safe(gname)}__${safe(basename(file))}__${safe(t.format)}.${safe(r.ext || t.ext || 'bin')}`;
                        writeFileSync(join(out, name), data);
                        Object.assign(row, { status: 'ok', outFile: name, outExt: r.ext || t.ext, outBytes: data.length, warnings: r.warnings || [] });
                    } else Object.assign(row, { status: 'refused', error: r && r.error ? r.error.message || String(r.error) : 'no result', code: r && r.error && r.error.code });
                } catch (e) { row.status = 'throw'; row.error = String(e && e.message || e); row.ms = Date.now() - t0; }
                manifest.push(row);
            }
        }
    }
}
writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 1));
const c = {};
for (const m of manifest) { const k = m.group + ' ' + m.status; c[k] = (c[k] || 0) + 1; }
console.log(JSON.stringify(c, null, 1));
