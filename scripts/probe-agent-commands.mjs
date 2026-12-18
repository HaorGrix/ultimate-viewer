// Probes the published packages of AI agent extensions WITHOUT running any of their code.
//
// For each id in src/ai/probe-list.json it downloads the .vsix (Open VSX or the VS Code Marketplace),
// lists its entries with the system `unzip`, extracts only package.json and the main bundle, and scans the
// bundle as plain text for registered commands and URI handlers. It prints a JSON report and compares it
// with src/ai/probe-baseline.json.
//
// Exit codes: 0 same or only additions, 1 a known command disappeared or changed argument usage,
// 2 some package could not be downloaded (network error) and nothing regressed.
// A package over the size limit is reported as too-large and is only a warning.
//
// Usage:
//   node scripts/probe-agent-commands.mjs                 report plus diff against the baseline
//   node scripts/probe-agent-commands.mjs --write-baseline  rewrite the baseline from this run
//   node scripts/probe-agent-commands.mjs --only <id>     probe one extension
//   node scripts/probe-agent-commands.mjs --local <id>=<folder>  analyse an already extracted package
//                                                          (folder contains extension/package.json)
//   node scripts/probe-agent-commands.mjs --keep-temp     keep the downloaded files for inspection
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, createWriteStream } from 'node:fs';
import { get as httpsGet } from 'node:https';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import {
    analyze, diffReport, isGzip, loaderTarget, mainEntryPath, parseListEntry, parseManifest, pickOpenVsxDownload,
} from './lib/probeCore.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const listPath = join(root, 'src', 'ai', 'probe-list.json');
const baselinePath = join(root, 'src', 'ai', 'probe-baseline.json');

const MAX_DOWNLOAD_BYTES = 200 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 30000;
const MAX_MAIN_BYTES = 120 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const REQUEST_TIMEOUT_MS = 60000;

class ProbeError extends Error {
    /** @param {string} message @param {'error'|'too-large'} status */
    constructor(message, status = 'error') {
        super(message);
        this.status = status;
    }
}

/**
 * GET over https with a redirect limit, an idle timeout and a hard size cap. Streams to memory or a file.
 * @param {string} url
 * @param {{ headers?: Record<string, string>, maxBytes: number, toFile?: string, redirects?: number }} options
 * @returns {Promise<Buffer>}
 */
function fetchBytes(url, options) {
    return new Promise((resolve, reject) => {
        let parsed;
        try { parsed = new URL(url); } catch { reject(new ProbeError(`invalid url: ${url}`)); return; }
        if (parsed.protocol !== 'https:') { reject(new ProbeError(`refusing non-https url: ${url}`)); return; }
        const request = httpsGet(parsed, { headers: { 'User-Agent': 'ultimate-viewer-probe', ...options.headers } }, (response) => {
            const status = response.statusCode ?? 0;
            if (status >= 300 && status < 400 && response.headers.location) {
                response.resume();
                const hops = (options.redirects ?? 0) + 1;
                if (hops > MAX_REDIRECTS) { reject(new ProbeError(`too many redirects for ${url}`)); return; }
                fetchBytes(new URL(response.headers.location, parsed).toString(), { ...options, redirects: hops }).then(resolve, reject);
                return;
            }
            if (status !== 200) { response.resume(); reject(new ProbeError(`HTTP ${status} for ${url}`)); return; }
            const declared = Number(response.headers['content-length'] ?? 0);
            if (declared > options.maxBytes) {
                response.resume();
                reject(new ProbeError(`package is ${Math.round(declared / 1048576)} MB, over the ${options.maxBytes / 1048576} MB limit`, 'too-large'));
                return;
            }
            const chunks = [];
            let total = 0;
            const sink = options.toFile ? createWriteStream(options.toFile) : null;
            response.on('data', (chunk) => {
                total += chunk.length;
                if (total > options.maxBytes) {
                    if (sink) sink.destroy();
                    request.destroy(new ProbeError(`download exceeded ${options.maxBytes / 1048576} MB`, 'too-large'));
                    return;
                }
                if (sink) sink.write(chunk); else chunks.push(chunk);
            });
            response.on('end', () => {
                if (sink) sink.end(() => resolve(Buffer.alloc(0))); else resolve(Buffer.concat(chunks));
            });
            response.on('error', (err) => reject(err instanceof ProbeError ? err : new ProbeError(`network error for ${url}: ${err.message}`)));
        });
        request.setTimeout(REQUEST_TIMEOUT_MS, () => request.destroy(new ProbeError(`timed out after ${REQUEST_TIMEOUT_MS / 1000}s: ${url}`)));
        request.on('error', (err) => reject(err instanceof ProbeError ? err : new ProbeError(`network error for ${url}: ${err.message}`)));
    });
}

/** @param {string} id @param {string|undefined} platform @param {string} vsixPath */
async function downloadOpenVsx(id, platform, vsixPath) {
    const [namespace, name] = [id.slice(0, id.indexOf('.')), id.slice(id.indexOf('.') + 1)];
    const metaBytes = await fetchBytes(`https://open-vsx.org/api/${namespace}/${name}`, { maxBytes: 8 * 1024 * 1024 });
    /** @type {Record<string, unknown>} */
    let meta;
    try { meta = JSON.parse(metaBytes.toString('utf8')); } catch { throw new ProbeError(`Open VSX returned invalid JSON for ${id}`); }
    if (meta.error) throw new ProbeError(`Open VSX: ${String(meta.error)}`);
    const pick = pickOpenVsxDownload(meta, platform);
    if (!pick) throw new ProbeError(`no download URL for ${id} on Open VSX`);
    await fetchBytes(pick.url, { maxBytes: MAX_DOWNLOAD_BYTES, toFile: vsixPath });
    return { downloads: typeof meta.downloadCount === 'number' ? meta.downloadCount : null, platform: pick.platform };
}

/** @param {string} id @param {string} vsixPath */
async function downloadMarketplace(id, vsixPath) {
    const [publisher, name] = [id.slice(0, id.indexOf('.')), id.slice(id.indexOf('.') + 1)];
    const url = `https://marketplace.visualstudio.com/_apis/public/gallery/publishers/${publisher}/vsextensions/${name}/latest/vspackage`;
    const raw = await fetchBytes(url, { headers: { 'Accept-Encoding': 'identity' }, maxBytes: MAX_DOWNLOAD_BYTES });
    let bytes = raw;
    if (isGzip(raw)) {
        try { bytes = gunzipSync(raw, { maxOutputLength: MAX_DOWNLOAD_BYTES }); } catch (err) {
            throw new ProbeError(`could not unpack gzip from Marketplace: ${err.message}`, 'error');
        }
    }
    writeFileSync(vsixPath, bytes);
    return { downloads: null, platform: 'marketplace-latest' };
}

/**
 * Runs the system unzip. Arguments are passed as an array, never through a shell.
 * @param {string[]} args
 */
function unzip(args) {
    const run = spawnSync('unzip', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    if (run.error) throw new ProbeError(`could not run unzip: ${run.error.message}`);
    return run;
}

/**
 * Extracts package.json and the main bundle from a .vsix into `outDir`; nothing is executed.
 * @param {string} vsixPath
 * @param {string} outDir
 */
function extractMinimal(vsixPath, outDir) {
    const listing = unzip(['-Z1', vsixPath]);
    if (listing.status !== 0) throw new ProbeError(`unzip could not list the package: ${listing.stderr.trim()}`);
    const entries = listing.stdout.split('\n').filter((l) => l.length > 0);
    if (entries.length > MAX_ZIP_ENTRIES) throw new ProbeError(`package has ${entries.length} entries, over the ${MAX_ZIP_ENTRIES} limit`, 'too-large');
    if (!entries.includes('extension/package.json')) throw new ProbeError('extension/package.json is missing from the package');
    const first = unzip(['-q', '-o', vsixPath, 'extension/package.json', '-d', outDir]);
    if (first.status !== 0) throw new ProbeError(`unzip failed on package.json: ${first.stderr.trim()}`);
    const manifest = parseManifest(JSON.parse(readFileSync(join(outDir, 'extension', 'package.json'), 'utf8')));
    const main = mainEntryPath(manifest.main);
    if (!main) throw new ProbeError(`extension has no usable "main" entry (value: ${String(manifest.main)})`);
    if (!entries.includes(`extension/${main}`)) throw new ProbeError(`main bundle extension/${main} is not in the package`);
    const second = unzip(['-q', '-o', vsixPath, `extension/${main}`, '-d', outDir]);
    if (second.status !== 0) throw new ProbeError(`unzip failed on the main bundle: ${second.stderr.trim()}`);
    const target = loaderTarget(readBundle(join(outDir, 'extension', main)), main);
    if (target && entries.includes(`extension/${target}`)) {
        const third = unzip(['-q', '-o', vsixPath, `extension/${target}`, '-d', outDir]);
        if (third.status !== 0) throw new ProbeError(`unzip failed on the bundle the loader runs: ${third.stderr.trim()}`);
    }
    return { manifest, mainPath: join(outDir, 'extension', main) };
}

/** @param {string} mainPath */
function readBundle(mainPath) {
    const size = statSync(mainPath).size;
    if (size > MAX_MAIN_BYTES) throw new ProbeError(`main bundle is ${Math.round(size / 1048576)} MB, over the limit`, 'too-large');
    return readFileSync(mainPath, 'utf8');
}

/**
 * @param {{ id: string, source: string, platform?: string }} item
 * @param {string} workDir
 * @param {string|undefined} localDir
 */
async function probeOne(item, workDir, localDir) {
    try {
        let folder = localDir;
        let meta = { downloads: null, platform: 'local' };
        if (!folder) {
            const vsixPath = join(workDir, `${item.id}.vsix`);
            meta = item.source === 'marketplace'
                ? await downloadMarketplace(item.id, vsixPath)
                : await downloadOpenVsx(item.id, item.platform, vsixPath);
            folder = join(workDir, item.id);
            extractMinimal(vsixPath, folder);
        }
        const manifest = parseManifest(JSON.parse(readFileSync(join(folder, 'extension', 'package.json'), 'utf8')));
        const main = mainEntryPath(manifest.main);
        if (!main) throw new ProbeError(`extension has no usable "main" entry (value: ${String(manifest.main)})`);
        const mainSource = readBundle(join(folder, 'extension', main));
        const target = loaderTarget(mainSource, main);
        const targetPath = target ? join(folder, 'extension', target) : null;
        // A loader main is scanned together with the bundle it runs, so registrations in either are found.
        const source = targetPath && existsSync(targetPath) ? `${mainSource}\n${readBundle(targetPath)}` : mainSource;
        return { id: item.id, status: 'ok', platform: meta.platform, downloads: meta.downloads, entry: analyze(item.id, manifest, source) };
    } catch (err) {
        const status = err instanceof ProbeError ? err.status : 'error';
        return { id: item.id, status, error: err instanceof Error ? err.message : String(err) };
    }
}

function parseArgs(argv) {
    const args = { writeBaseline: false, keepTemp: false, only: null, local: new Map() };
    for (let i = 0; i < argv.length; i += 1) {
        const a = argv[i];
        if (a === '--write-baseline') args.writeBaseline = true;
        else if (a === '--keep-temp') args.keepTemp = true;
        else if (a === '--only') { args.only = argv[++i]; if (!args.only) throw new Error('--only needs an id'); }
        else if (a === '--local') {
            const pair = argv[++i] ?? '';
            const eq = pair.indexOf('=');
            if (eq < 1) throw new Error('--local needs <id>=<folder>');
            args.local.set(pair.slice(0, eq), pair.slice(eq + 1));
        } else throw new Error(`unknown argument: ${a}`);
    }
    return args;
}

async function main() {
    const args = parseArgs(process.argv.slice(2));
    const list = JSON.parse(readFileSync(listPath, 'utf8'));
    if (!Array.isArray(list.extensions)) throw new Error('probe-list.json needs an "extensions" array');
    let items = list.extensions.map(parseListEntry);
    if (args.only) {
        items = items.filter((i) => i.id === args.only);
        if (items.length === 0) throw new Error(`${args.only} is not in probe-list.json`);
    }
    const workDir = mkdtempSync(join(tmpdir(), 'uv-agent-probe-'));
    const results = [];
    try {
        for (const item of items) {
            process.stderr.write(`probing ${item.id} ...\n`);
            results.push(await probeOne(item, workDir, args.local.get(item.id)));
        }
    } finally {
        if (args.keepTemp) process.stderr.write(`kept ${workDir}\n`);
        else rmSync(workDir, { recursive: true, force: true });
    }
    const baseline = existsSync(baselinePath) ? JSON.parse(readFileSync(baselinePath, 'utf8')).extensions ?? {} : {};
    const diff = diffReport(baseline, results);
    process.stdout.write(`${JSON.stringify({ generatedAt: new Date().toISOString(), results, diff }, null, 2)}\n`);
    if (args.writeBaseline) {
        const merged = { ...baseline };
        for (const r of results) if (r.status === 'ok') merged[r.id] = r.entry;
        const sorted = Object.fromEntries(Object.entries(merged).sort(([a], [b]) => a.localeCompare(b)));
        writeFileSync(baselinePath, `${JSON.stringify({ generatedAt: new Date().toISOString(), extensions: sorted }, null, 2)}\n`);
        process.stderr.write(`baseline written: ${baselinePath}\n`);
        return;
    }
    for (const d of diff.diffs) {
        if (d.regressions.length > 0) process.stderr.write(`REGRESSION ${d.id}: ${d.regressions.join('; ')}\n`);
    }
    process.exitCode = diff.exitCode;
}

main().catch((err) => {
    process.stderr.write(`probe failed: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 2;
});
