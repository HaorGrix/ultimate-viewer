import { parentPort } from 'node:worker_threads';
import { loadInput } from './input';
import { resolveLimits } from './limits';
import { parseRequest, type WorkerRequest, type WorkerResponse } from './protocol';
import { runExtraction } from './runner';

/** Entry point of an extraction worker thread. One request at a time; every failure is answered, never thrown. */

async function handle(req: WorkerRequest): Promise<WorkerResponse> {
    const limits = resolveLimits(req.limits);
    let bytes = req.bytes;
    let name = req.name ?? 'document';
    if (req.path !== undefined) {
        const loaded = await loadInput(req.path, limits.maxFileBytes);
        if (!loaded.ok) return { id: req.id, outcome: loaded };
        bytes = loaded.bytes;
        name = req.name ?? loaded.name;
    }
    const outcome = await runExtraction(bytes as Uint8Array, name, { limits: req.limits, includeComments: req.includeComments, kind: req.kind, libDir: req.libDir }, req.selector, req.op);
    return { id: req.id, outcome };
}

const port = parentPort;
if (!port) throw new Error('worker.ts must run inside a worker thread');

port.on('message', (raw: unknown) => {
    const req = parseRequest(raw);
    if (typeof req === 'string') {
        const id = typeof raw === 'object' && raw !== null && Number.isSafeInteger((raw as { id?: unknown }).id) ? (raw as { id: number }).id : -1;
        port.postMessage({ id, fatal: req } satisfies WorkerResponse);
        return;
    }
    handle(req).then(
        (res) => port.postMessage(res),
        (e: unknown) => port.postMessage({ id: req.id, fatal: e instanceof Error ? e.message.slice(0, 300) : 'unknown worker error' } satisfies WorkerResponse),
    );
});
