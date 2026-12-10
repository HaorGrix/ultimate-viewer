/* Runs the three converter groups that need the page (media, raster, diagram) inside the real viewer page with Playwright and writes
 * outputs plus a manifest in the same shape as runGroups.mjs, so validate.py can check them with ffprobe, magick and pdfinfo.
 * Usage: node browserRun.mjs <outDir> [bad]        Run it through scripts/with-heavy-lock.sh. */
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, extname, basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { start } from '../../e2e/helpers.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const out = process.argv[2];
const BAD = process.argv[3] === 'bad';
const ONLY = process.argv[4] ? new Set(process.argv[4].split(',')) : null;
if (!out) throw new Error('usage: browserRun.mjs <outDir> [bad]');
mkdirSync(out, { recursive: true });
const CONF = join(homedir(), 'Desktop', 'UltimateViewer-Review', 'conformance');
const conf = existsSync(join(CONF, 'manifest.json')) ? JSON.parse(readFileSync(join(CONF, 'manifest.json'), 'utf8')).extensions : {};
const confFile = (ext, kind) => {
    const info = conf[ext];
    if (!info || !['real-existing', 'real-generated'].includes(info.source)) return null;
    const p = join(CONF, ext, `${kind}.${ext}`);
    return existsSync(p) ? p : null;
};
const SAMPLES = join(homedir(), 'Desktop', 'UltimateViewer-Review', 'samples');
const GOOD_NAME = (n) => !/^(hostile|bomb|broken|corrupt|truncated|bad-|garbage|fake)/i.test(n);
const samples = new Map();
for (const dir of [SAMPLES, join(ROOT, 'test', 'fixtures', 'media'), join(ROOT, 'test', 'fixtures', 'med3d'), join(ROOT, 'test', 'fixtures', 'sci')]) {
    if (!existsSync(dir)) continue;
    for (const n of readdirSync(dir)) {
        const p = join(dir, n);
        if (!statSync(p).isFile() || statSync(p).size > 8e6 || !GOOD_NAME(n)) continue;
        const e = n.endsWith('.drawio.xml') ? 'xml' : extname(n).slice(1).toLowerCase();
        if (!samples.has(e)) samples.set(e, []);
        samples.get(e).push(p);
    }
}
for (const ext of Object.keys(conf)) { const v = confFile(ext, 'valid'); if (v && statSync(v).size <= 8e6) { if (!samples.has(ext)) samples.set(ext, []); samples.get(ext).push(v); } }

const GROUPS = ['UVMediaConvert', 'UVRasterConvert', 'UVDiagramConvert'];
const h = await start();
const { page } = await h.open('');
const exts = await page.evaluate((groups) => Object.fromEntries(groups.map((g) => [g, window[g] ? 'loaded' : 'missing'])), GROUPS);
if (Object.values(exts).includes('missing')) throw new Error('group not loaded in the page: ' + JSON.stringify(exts));
const allExts = [...new Set([...samples.keys(), ...Object.keys(conf)])];
const b64 = (u8) => Buffer.from(u8).toString('base64');
const safe = (s) => String(s).replace(/[^A-Za-z0-9._-]/g, '_');
const manifest = [];

const convertInPage = (args) => page.evaluate(async ({ g, ext, format, data }) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const t0 = performance.now();
    try {
        const r = await Promise.race([window[g].convert(ext, format, bytes), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout after 60000 ms')), 60000))]);
        let bin = '';
        if (r && r.ok) { const d = r.data; for (let i = 0; i < d.length; i += 32768) bin += String.fromCharCode(...d.subarray(i, i + 32768)); }
        // eslint-disable-next-line no-undef -- btoa exists in the page this function runs in
        return { ok: Boolean(r && r.ok), ext: r && r.ext, b64: r && r.ok ? btoa(bin) : null, warnings: (r && r.warnings) || [], error: r && r.error ? (r.error.message || String(r.error)) : null, ms: Math.round(performance.now() - t0) };
    } catch (e) { return { ok: false, thrown: true, error: String((e && e.message) || e), ms: Math.round(performance.now() - t0) }; }
}, args);

for (const g of GROUPS) {
    for (const ext of allExts) {
        const targets = await page.evaluate(({ g, ext }) => (window[g].targetsFor(ext, new Uint8Array(0)) || []).map((t) => ({ format: t.format || t.target, ext: t.ext })), { g, ext });
        if (!targets.length || (ONLY && !ONLY.has(ext))) continue;
        const jobs = BAD
            ? ['empty', 'truncated', 'corrupt'].map((kind) => ({ kind, file: confFile(ext, kind) })).filter((j) => j.file)
            : (samples.get(ext) || []).slice(0, 2).map((file) => ({ kind: 'valid', file }));
        if (!jobs.length) { if (!BAD) manifest.push({ group: g, ext, status: 'no-sample', targets: targets.map((t) => t.format) }); continue; }
        for (const { kind, file } of jobs) {
            const bytes = new Uint8Array(readFileSync(file));
            for (const t of BAD ? targets.slice(0, 3) : targets) {
                const row = { group: g, ext, kind, src: file, srcBytes: bytes.length, format: t.format };
                const r = await convertInPage({ g, ext, format: t.format, data: b64(bytes) });
                row.ms = r.ms;
                if (r.ok) {
                    const data = Buffer.from(r.b64, 'base64');
                    const name = `${safe(g)}__${kind === 'valid' ? '' : kind + '.'}${safe(basename(file))}__${safe(t.format)}.${safe(r.ext || t.ext || 'bin')}`;
                    writeFileSync(join(out, name), data);
                    Object.assign(row, { status: 'ok', outFile: name, outExt: r.ext || t.ext, outBytes: data.length, warnings: r.warnings });
                } else Object.assign(row, { status: r.thrown ? 'throw' : 'refused', error: r.error });
                manifest.push(row);
            }
        }
    }
}
await h.stop();
writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 1));
const c = {};
for (const m of manifest) { const k = m.group + ' ' + m.status; c[k] = (c[k] || 0) + 1; }
console.log(JSON.stringify(c, null, 1));
