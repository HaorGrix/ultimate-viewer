// Worker for the parser fuzz harness. Loads every pure parsing core under src/webview, then calls each exported parser with
// mutated sample bytes. The main thread watches the shared status array and kills this worker when one call runs too long.
import { workerData, parentPort } from 'node:worker_threads';
import { createRequire } from 'node:module';
import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { setTimeout, clearTimeout } from 'node:timers';
import process from 'node:process';
import { mutate } from './fuzzMutate.mjs';

const { root, seeds, seed: runSeed, status, callTimeoutMs, memoryLimitBytes, skip } = workerData;
const S = new Int32Array(status);
const require = createRequire(import.meta.url);
globalThis.window = globalThis;
globalThis.self = globalThis;

const NAME = /^(parse|read|decode|detect|inspect|probe|sniff|scan|extract|summar|analy|tokeni|from)/i;
/** Exports that need a page, a file system or a network, or that take something other than file bytes. */
const DENY = new Set(['loadScript', 'loadLib', 'readSelection', 'reader', 'loadWorkbook']);
const SKIP = new Set(skip);

function walk(dir, out) {
    for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        if (name === 'libs') continue;
        if (statSync(full).isDirectory()) walk(full, out);
        else if (name.endsWith('.js')) out.push(full);
    }
    return out;
}

const targets = [];
for (const file of walk(join(root, 'src', 'webview'), []).sort()) {
    let mod;
    try { mod = require(file); } catch { continue; }
    if (!mod || typeof mod !== 'object') continue;
    for (const key of Object.keys(mod).sort()) {
        const name = `${relative(join(root, 'src', 'webview'), file)}:${key}`;
        if (typeof mod[key] === 'function' && NAME.test(key) && !DENY.has(key) && !SKIP.has(name)) targets.push({ name, fn: mod[key].bind(mod) });
    }
}
parentPort.postMessage({ type: 'ready', targets: targets.map((t) => t.name) });

const isError = (e) => e instanceof Error || (e !== null && typeof e === 'object' && typeof e.message === 'string' && typeof e.name === 'string');
const decoder = new TextDecoder('utf-8', { fatal: false });
const counts = { calls: 0, errors: 0, stack: 0, nonError: [], memory: [], perTarget: new Map() };

const withTimeout = (value) => {
    if (!value || typeof value.then !== 'function') return value;
    let timer;
    return Promise.race([value, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('async call did not settle')), callTimeoutMs); })]).finally(() => clearTimeout(timer));
};

let seq = 0;
const deadline = Date.now() + workerData.seconds * 1000;
const pick = (n, k) => Math.floor(((Math.imul(k, 2654435761) >>> 0) / 4294967296) * n);

async function main() {
    let step = workerData.startStep;
    while (Date.now() < deadline) {
        const t = pick(targets.length, step * 3 + runSeed);
        const s = pick(seeds.length, step * 7 + runSeed + 1);
        const mutationSeed = (runSeed * 1000003 + step) >>> 0;
        const asText = (step & 3) === 3;
        Atomics.store(S, 6, step);
        step++;
        const bytes = mutate(new Uint8Array(seeds[s].bytes), mutationSeed);
        const input = asText ? decoder.decode(bytes) : bytes;
        Atomics.store(S, 1, t); Atomics.store(S, 2, s); Atomics.store(S, 3, mutationSeed | 0); Atomics.store(S, 4, asText ? 1 : 0);
        Atomics.store(S, 0, ++seq); Atomics.store(S, 5, 1);
        try {
            await withTimeout(targets[t].fn(input));
        } catch (e) {
            if (!isError(e)) counts.nonError.push({ target: targets[t].name, seed: seeds[s].name, mutationSeed, asText, thrown: String(e) });
            else if (e instanceof RangeError && /call stack/i.test(e.message)) counts.stack++;
            else counts.errors++;
        }
        Atomics.store(S, 5, 0);
        counts.calls++;
        counts.perTarget.set(t, (counts.perTarget.get(t) || 0) + 1);
        if ((counts.calls & 15) === 0) {
            const m = process.memoryUsage();
            if (m.heapUsed + m.arrayBuffers > memoryLimitBytes) {
                counts.memory.push({ target: targets[t].name, seed: seeds[s].name, mutationSeed, asText, bytes: m.heapUsed + m.arrayBuffers });
                if (globalThis.gc) globalThis.gc();
            }
        }
    }
    parentPort.postMessage({ type: 'done', calls: counts.calls, errors: counts.errors, stack: counts.stack, nonError: counts.nonError, memory: counts.memory, targetsHit: counts.perTarget.size });
}
main().catch((e) => parentPort.postMessage({ type: 'crash', message: String(e && e.stack || e) }));
