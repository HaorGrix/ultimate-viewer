import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { resolveLimits } from './limits';
import { validateSelector } from './runner';
import { parseResponse, type WorkerRequest } from './protocol';
import type { DescribeOutcome, ExtractFailure, ExtractKind, ExtractLimits, ExtractOutcome, Selector } from './types';

export interface ExtractSettingsSnapshot {
    limits?: Partial<ExtractLimits>;
    includeComments?: boolean;
}

export interface ExtractServiceOptions {
    /** Worker threads in the pool: 1 or 2. Default 1. */
    workers?: 1 | 2;
    /** Path of the compiled worker script. Found automatically in the packaged extension and in the repo. */
    workerPath?: string;
    /** Read before every call, so changed settings apply to the next extraction without a restart. */
    settings?: () => ExtractSettingsSnapshot;
    libDir?: string;
    /** Extra time after the extraction deadline before the worker is terminated. Default 2000 ms. */
    graceMs?: number;
}

export interface CallOptions {
    limits?: Partial<ExtractLimits>;
    includeComments?: boolean;
    signal?: AbortSignal;
    name?: string;
    kind?: ExtractKind;
}

type Outcome = ExtractOutcome | DescribeOutcome;

interface Job {
    request: Omit<WorkerRequest, 'id'>;
    timeoutMs: number;
    signal?: AbortSignal;
    resolve(o: Outcome): void;
}

interface Slot {
    worker?: Worker;
    job?: { id: number; job: Job; timer: NodeJS.Timeout; onAbort?: () => void };
}

function failure(code: ExtractFailure['error']['code'], message: string): ExtractFailure {
    return { ok: false, error: { code, message } };
}

export function findWorkerScript(explicit?: string): string {
    if (explicit !== undefined) {
        if (!existsSync(explicit)) throw new Error(`The extraction worker script was not found at ${explicit}.`);
        return explicit;
    }
    const candidates = [join(__dirname, 'worker.js'), join(__dirname, 'extract', 'worker.js'), join(__dirname, '..', 'dist', 'extract', 'worker.js'), join(__dirname, '..', '..', 'dist', 'extract', 'worker.js')];
    for (const c of candidates) if (existsSync(c)) return c;
    throw new Error('The extraction worker script (dist/extract/worker.js) was not found. Run "pnpm run compile".');
}

/**
 * Runs extractions in worker threads. FIFO queue, a pool of one or two workers, per-call cancellation, and a hard
 * timeout that terminates a stuck worker (a replacement is started on demand). Limits come from the settings snapshot
 * on every call. Node only: the web build has no worker_threads, so the tools that use this register on desktop only.
 */
export class ExtractService {
    private readonly slots: Slot[];
    private readonly queue: Job[] = [];
    private nextId = 1;
    private disposed = false;
    private readonly workerPath: string;

    constructor(private readonly options: ExtractServiceOptions = {}) {
        this.slots = Array.from({ length: options.workers === 2 ? 2 : 1 }, () => ({}));
        this.workerPath = findWorkerScript(options.workerPath);
    }

    get queued(): number { return this.queue.length; }

    get busy(): number { return this.slots.filter((s) => s.job).length; }

    extract(input: string | Uint8Array, selector: Selector = {}, call: CallOptions = {}): Promise<ExtractOutcome> {
        return this.submit('extract', input, selector, call) as Promise<ExtractOutcome>;
    }

    describe(input: string | Uint8Array, call: CallOptions = {}): Promise<DescribeOutcome> {
        return this.submit('describe', input, {}, call) as Promise<DescribeOutcome>;
    }

    readPart(input: string | Uint8Array, selector: Selector, call: CallOptions = {}): Promise<ExtractOutcome> {
        return this.extract(input, selector, call);
    }

    /** Stops the workers; queued and running calls resolve as cancelled. */
    async dispose(): Promise<void> {
        this.disposed = true;
        for (const job of this.queue.splice(0)) job.resolve(failure('cancelled', 'The extraction service was shut down.'));
        await Promise.all(this.slots.map(async (s) => {
            if (s.job) this.finish(s, failure('cancelled', 'The extraction service was shut down.'));
            if (s.worker) { const w = s.worker; s.worker = undefined; await w.terminate(); }
        }));
    }

    private submit(op: 'extract' | 'describe', input: string | Uint8Array, selector: Selector, call: CallOptions): Promise<Outcome> {
        if (this.disposed) return Promise.resolve(failure('cancelled', 'The extraction service was shut down.'));
        if (call.signal?.aborted) return Promise.resolve(failure('cancelled', 'The extraction was cancelled.'));
        const selectorError = validateSelector(selector);
        if (selectorError) return Promise.resolve(failure('invalid-argument', selectorError));
        const snap = this.options.settings?.() ?? {};
        const limits = { ...snap.limits, ...call.limits };
        const timeoutMs = resolveLimits(limits).timeoutMs;
        const request: Omit<WorkerRequest, 'id'> = {
            op, selector, limits, name: call.name, kind: call.kind, libDir: this.options.libDir,
            includeComments: call.includeComments ?? snap.includeComments ?? true,
            ...(typeof input === 'string' ? { path: input } : { bytes: input }),
        };
        return new Promise<Outcome>((resolve) => {
            const job: Job = { request, timeoutMs, signal: call.signal, resolve };
            if (call.signal) {
                call.signal.addEventListener('abort', () => {
                    const i = this.queue.indexOf(job);
                    if (i >= 0) { this.queue.splice(i, 1); resolve(failure('cancelled', 'The extraction was cancelled.')); }
                }, { once: true });
            }
            this.queue.push(job);
            this.pump();
        });
    }

    private pump(): void {
        for (const slot of this.slots) {
            if (slot.job || this.queue.length === 0) continue;
            this.start(slot, this.queue.shift() as Job);
        }
    }

    private start(slot: Slot, job: Job): void {
        const id = this.nextId++;
        let worker: Worker;
        try {
            worker = slot.worker ?? this.spawn(slot);
        } catch (e) {
            job.resolve(failure('unsupported', `The extraction worker could not be started: ${e instanceof Error ? e.message : 'unknown error'}`));
            this.pump();
            return;
        }
        const grace = this.options.graceMs ?? 2000;
        const timer = setTimeout(() => {
            this.finish(slot, failure('timeout', `The extraction passed its ${Math.round(job.timeoutMs / 1000)} second limit and was stopped.`));
            this.kill(slot);
        }, job.timeoutMs + grace);
        const onAbort = (): void => {
            this.finish(slot, failure('cancelled', 'The extraction was cancelled.'));
            this.kill(slot);
        };
        job.signal?.addEventListener('abort', onAbort, { once: true });
        slot.job = { id, job, timer, onAbort };
        worker.postMessage({ ...job.request, id });
    }

    private spawn(slot: Slot): Worker {
        const worker = new Worker(this.workerPath, { resourceLimits: { maxOldGenerationSizeMb: 2048 }, stdout: true, stderr: true });
        worker.on('message', (raw: unknown) => {
            const res = parseResponse(raw);
            const cur = slot.job;
            if (slot.worker !== worker || typeof res === 'string' || !cur || res.id !== cur.id) return;
            this.finish(slot, 'fatal' in res ? failure('corrupt', `The extraction worker rejected the request: ${res.fatal}`) : res.outcome);
        });
        worker.on('error', (e: Error & { code?: string }) => {
            if (slot.worker !== worker) return;
            const oom = e.code === 'ERR_WORKER_OUT_OF_MEMORY';
            this.finish(slot, failure(oom ? 'too-large' : 'corrupt', oom ? 'The document needs more memory than the extractor allows.' : 'The extraction worker crashed on this document.'));
            this.kill(slot);
        });
        worker.on('exit', () => {
            if (slot.worker !== worker) return;
            slot.worker = undefined;
            if (slot.job) this.finish(slot, failure('corrupt', 'The extraction worker stopped unexpectedly.'));
        });
        slot.worker = worker;
        return worker;
    }

    private finish(slot: Slot, outcome: Outcome): void {
        const cur = slot.job;
        if (!cur) return;
        slot.job = undefined;
        clearTimeout(cur.timer);
        if (cur.onAbort) cur.job.signal?.removeEventListener('abort', cur.onAbort);
        cur.job.resolve(outcome);
        if (!this.disposed) queueMicrotask(() => this.pump());
    }

    private kill(slot: Slot): void {
        const w = slot.worker;
        slot.worker = undefined;
        if (w) void w.terminate();
    }
}
