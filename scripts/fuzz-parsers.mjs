// Seeded mutation fuzzer for the pure parsing cores under src/webview (see scripts/lib/fuzzWorker.mjs).
// Usage: node scripts/fuzz-parsers.mjs [--seconds N] [--seed N] [--extra-dir DIR] [--out DIR]
// Environment: FUZZ_SECONDS (default 5), FUZZ_SEED (default 1), FUZZ_EXTRA_DIR (more seed files, each at most 256 KiB).
// Fails (exit 1) on a call that runs over 2 s, a thrown value that is not an Error, or a memory blowup (over 1.5 GiB in use).
import { Worker } from 'node:worker_threads';
import { readdirSync, readFileSync, statSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';
import { setInterval, clearInterval } from 'node:timers';
import { mutate } from './lib/fuzzMutate.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const CALL_TIMEOUT_MS = 2000;
const MEMORY_LIMIT_BYTES = 1.5 * 1024 ** 3;
const MAX_SEED_BYTES = 256 * 1024;

function collectSeeds(dirs) {
    const seeds = [];
    const visit = (dir) => {
        for (const name of readdirSync(dir).sort()) {
            const full = join(dir, name);
            const stat = statSync(full);
            if (stat.isDirectory()) visit(full);
            else if (stat.size > 0 && stat.size <= MAX_SEED_BYTES) seeds.push({ name: full, bytes: readFileSync(full) });
        }
    };
    for (const dir of dirs) { try { visit(dir); } catch { /* a missing optional folder is skipped */ } }
    return seeds.map((s) => ({ name: s.name, bytes: s.bytes.buffer.slice(s.bytes.byteOffset, s.bytes.byteOffset + s.bytes.byteLength) }));
}

/** Runs the fuzzer for `seconds` and returns the findings. A hung worker is killed, the finding is recorded, and a new worker carries on. */
export async function runFuzz({ seconds = 5, seed = 1, extraDirs = [], outDir = null } = {}) {
    const seeds = collectSeeds([join(root, 'test', 'e2e', 'samples'), join(root, 'test', 'fixtures'), ...extraDirs]);
    const result = { seeds: seeds.length, targets: 0, calls: 0, errors: 0, stackOverflows: 0, hangs: [], nonError: [], memory: [], crashes: [] };
    const deadline = Date.now() + seconds * 1000;
    const skip = [];
    let startStep = 0;
    while (Date.now() < deadline - 50) {
        const status = new SharedArrayBuffer(4 * 8);
        const S = new Int32Array(status);
        const worker = new Worker(join(root, 'scripts', 'lib', 'fuzzWorker.mjs'), {
            workerData: { root, seeds, seed, status, seconds: (deadline - Date.now()) / 1000, startStep, callTimeoutMs: CALL_TIMEOUT_MS, memoryLimitBytes: MEMORY_LIMIT_BYTES, skip },
            resourceLimits: { maxOldGenerationSizeMb: 3072 },
        });
        let names = [];
        const outcome = await new Promise((resolve) => {
            let lastSeq = -1;
            let since = Date.now();
            const watch = setInterval(() => {
                const seq = Atomics.load(S, 0);
                if (seq !== lastSeq) { lastSeq = seq; since = Date.now(); return; }
                if (Atomics.load(S, 5) === 1 && Date.now() - since > CALL_TIMEOUT_MS) { clearInterval(watch); resolve({ kind: 'hang' }); }
            }, 100);
            worker.on('message', (m) => {
                if (m.type === 'ready') { names = m.targets; result.targets = Math.max(result.targets, names.length); }
                else if (m.type === 'done') { clearInterval(watch); resolve({ kind: 'done', m }); }
                else if (m.type === 'crash') { clearInterval(watch); resolve({ kind: 'crash', message: m.message }); }
            });
            worker.on('error', (e) => { clearInterval(watch); resolve({ kind: 'died', message: String(e && e.message || e), code: e && e.code }); });
            worker.on('exit', (code) => { clearInterval(watch); resolve({ kind: 'died', message: `worker exited with code ${code}` }); });
        });
        const at = { target: names[Atomics.load(S, 1)], seed: seeds[Atomics.load(S, 2)]?.name, mutationSeed: Atomics.load(S, 3) >>> 0, asText: Atomics.load(S, 4) === 1 };
        startStep = Atomics.load(S, 6) + 1;
        if (outcome.kind === 'done') {
            result.calls += outcome.m.calls; result.errors += outcome.m.errors; result.stackOverflows += outcome.m.stack;
            result.nonError.push(...outcome.m.nonError); result.memory.push(...outcome.m.memory);
            await worker.terminate();
            break;
        }
        await worker.terminate();
        if (outcome.kind === 'hang') result.hangs.push(at);
        else if (outcome.kind === 'died' && /memory|heap|ERR_WORKER_OUT_OF_MEMORY/i.test(`${outcome.message} ${outcome.code}`)) result.memory.push({ ...at, bytes: null });
        else result.crashes.push({ ...at, message: outcome.message });
        if (at.target) skip.push(at.target);
        if (outDir && at.seed) saveRepro(outDir, seeds, at, result.hangs.length + result.memory.length + result.crashes.length);
    }
    return result;
}

function saveRepro(outDir, seeds, at, n) {
    mkdirSync(outDir, { recursive: true });
    const base = seeds.find((s) => s.name === at.seed);
    if (base) writeFileSync(join(outDir, `repro-${n}.bin`), mutate(new Uint8Array(base.bytes), at.mutationSeed));
}

export function failureCount(r) {
    return r.hangs.length + r.nonError.length + r.memory.length + r.crashes.length;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] : fallback; };
    const seconds = Number(arg('seconds', process.env.FUZZ_SECONDS || 5));
    const seed = Number(arg('seed', process.env.FUZZ_SEED || 1));
    const extra = arg('extra-dir', process.env.FUZZ_EXTRA_DIR);
    const out = arg('out', process.env.FUZZ_OUT || join(root, 'dist-test', 'fuzz'));
    const result = await runFuzz({ seconds, seed, extraDirs: extra ? [extra] : [], outDir: out });
    console.log(JSON.stringify({ ...result, hangs: result.hangs, nonError: result.nonError.slice(0, 20) }, null, 2));
    process.exit(failureCount(result) ? 1 : 0);
}
