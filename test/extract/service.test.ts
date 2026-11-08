import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { buildSync } from 'esbuild';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { extract } from '../../src/extract';
import { parseRequest, parseResponse } from '../../src/extract/protocol';
import { ExtractService } from '../../src/extract/service';
import { fixtureBytes, fixturePath, ok } from './helpers';

const ROOT = join(__dirname, '..', '..');
const WORKER = join(ROOT, 'dist', 'extract', 'worker.js');

beforeAll(() => {
    buildSync({ entryPoints: [join(ROOT, 'src', 'extract', 'worker.ts')], bundle: true, format: 'cjs', platform: 'node', outfile: WORKER, logLevel: 'error' });
});

const services: ExtractService[] = [];
function service(options: ConstructorParameters<typeof ExtractService>[0] = {}): ExtractService {
    const s = new ExtractService({ workerPath: WORKER, ...options });
    services.push(s);
    return s;
}
afterAll(async () => { await Promise.all(services.map((s) => s.dispose())); });

describe('ExtractService', () => {
    it('gives the same result as the in-process call, from a path and from bytes', async () => {
        const s = service();
        const direct = ok(await extract(fixturePath('report.docx')));
        const viaPath = ok(await s.extract(fixturePath('report.docx')));
        const viaBytes = ok(await s.extract(fixtureBytes('report.docx'), {}, { name: 'report.docx' }));
        expect(viaPath).toEqual(direct);
        expect(viaBytes).toEqual(direct);
    });

    it('supports describe and readPart', async () => {
        const s = service();
        const d = await s.describe(fixturePath('sales.xlsx'));
        expect(d).toMatchObject({ ok: true, kind: 'xlsx', structure: { sheets: [{ name: 'Sales' }, { name: 'Forecast' }] } });
        const part = ok(await s.readPart(fixturePath('sales.xlsx'), { sheet: 'Forecast' }));
        expect(part.text).toContain('## Sheet: Forecast');
    });

    it('returns typed failures from the worker', async () => {
        const s = service();
        expect(await s.extract('/no/such/file.pdf')).toMatchObject({ ok: false, error: { code: 'not-found' } });
        expect(await s.extract(fixtureBytes('report.pdf'), { pages: [5, 2] })).toMatchObject({ ok: false, error: { code: 'invalid-argument' } });
    });

    it('runs two workers in parallel and queues the rest in order', async () => {
        const s = service({ workers: 2 });
        const names = ['report.pdf', 'sales.xlsx', 'deck.pptx', 'letter.odt', 'book.epub', 'mail.eml'];
        const jobs = names.map((n) => s.extract(fixturePath(n)));
        expect(s.busy + s.queued).toBe(names.length);
        expect(s.busy).toBeLessThanOrEqual(2);
        const done = await Promise.all(jobs);
        expect(done.map((r) => r.ok && r.name)).toEqual(names);
        expect(s.busy).toBe(0);
    });

    it('applies per-call limits from the settings snapshot, with call options on top', async () => {
        let snapshot = { limits: { maxCharacters: 40 }, includeComments: false };
        const s = service({ settings: () => snapshot });
        const short = ok(await s.extract(fixturePath('report.pdf')));
        expect(short.text.length).toBeLessThanOrEqual(40);
        expect(short.truncated).toBe(true);
        expect(short.limits.maxCharacters).toBe(40);
        snapshot = { limits: { maxCharacters: 4000 }, includeComments: false };
        expect(ok(await s.extract(fixturePath('report.pdf'))).truncated).toBe(false);
        expect(ok(await s.extract(fixturePath('report.pdf'), {}, { limits: { maxCharacters: 60 } })).text.length).toBeLessThanOrEqual(60);
    });

    it('cancels a queued job without running it', async () => {
        const s = service();
        const first = s.extract(fixturePath('report.pdf'));
        const ac = new AbortController();
        const second = s.extract(fixturePath('sales.xlsx'), {}, { signal: ac.signal });
        ac.abort();
        expect(await second).toMatchObject({ ok: false, error: { code: 'cancelled' } });
        expect((await first).ok).toBe(true);
    });

    it('cancels a running job by terminating its worker, then keeps serving', async () => {
        const s = service({ workerPath: join(__dirname, 'workers', 'hang.cjs') });
        const ac = new AbortController();
        const running = s.extract(fixturePath('report.pdf'), {}, { signal: ac.signal });
        setTimeout(() => ac.abort(), 100);
        expect(await running).toMatchObject({ ok: false, error: { code: 'cancelled' } });
        expect(s.busy).toBe(0);
    });

    it('terminates a stuck worker at the deadline and recovers', async () => {
        const hang = service({ workerPath: join(__dirname, 'workers', 'hang.cjs'), graceMs: 50 });
        const t0 = Date.now();
        const r = await hang.extract(fixturePath('report.pdf'), {}, { limits: { timeoutMs: 300 } });
        expect(r).toMatchObject({ ok: false, error: { code: 'timeout' } });
        expect(Date.now() - t0).toBeLessThan(3000);
        const again = await hang.extract(fixturePath('report.pdf'), {}, { limits: { timeoutMs: 200 } });
        expect(again).toMatchObject({ ok: false, error: { code: 'timeout' } });
    });

    it('reports a worker crash as a typed error and a pre-aborted signal as cancelled', async () => {
        const crash = service({ workerPath: join(__dirname, 'workers', 'crash.cjs') });
        expect(await crash.extract(fixturePath('report.pdf'))).toMatchObject({ ok: false, error: { code: 'corrupt', message: expect.stringMatching(/worker/) } });
        const ac = new AbortController();
        ac.abort();
        expect(await service().extract(fixturePath('report.pdf'), {}, { signal: ac.signal })).toMatchObject({ ok: false, error: { code: 'cancelled' } });
    });

    it('ignores a worker response that fails validation and times out instead of trusting it', async () => {
        const s = service({ workerPath: join(__dirname, 'workers', 'garbage.cjs'), graceMs: 50 });
        expect(await s.extract(fixturePath('report.pdf'), {}, { limits: { timeoutMs: 200 } })).toMatchObject({ ok: false, error: { code: 'timeout' } });
    });

    it('resolves everything as cancelled after dispose', async () => {
        const s = service();
        const pending = s.extract(fixturePath('report.pdf'));
        await s.dispose();
        expect(await pending).toMatchObject({ ok: false });
        expect(await s.extract(fixturePath('report.pdf'))).toMatchObject({ ok: false, error: { code: 'cancelled' } });
    });

    it('throws a clear error when the given worker script does not exist', () => {
        expect(() => new ExtractService({ workerPath: '/nowhere/worker.js' })).toThrow(/worker script was not found/);
    });
});

describe('message protocol', () => {
    const base = { id: 1, op: 'extract', path: '/x', selector: {}, limits: {}, includeComments: true };

    it.each([
        [null, /not an object/],
        [{ ...base, id: 1.5 }, /integer/],
        [{ ...base, op: 'delete' }, /operation/],
        [{ ...base, path: 3 }, /path/],
        [{ ...base, path: undefined }, /Exactly one/],
        [{ ...base, bytes: new Uint8Array(1) }, /Exactly one/],
        [{ ...base, bytes: 'x', path: undefined }, /bytes/],
        [{ ...base, includeComments: 'yes' }, /includeComments/],
        [{ ...base, limits: { maxCharacters: 'many' } }, /Invalid limit/],
        [{ ...base, limits: { evil: 1 } }, /Invalid limit/],
        [{ ...base, selector: { pages: [3, 1] } }, /pages/],
        [{ ...base, kind: 5 }, /kind/],
        [{ ...base, libDir: 5 }, /libDir/],
    ])('parseRequest rejects %j', (raw, pattern) => {
        const r = parseRequest(raw);
        expect(typeof r).toBe('string');
        expect(r as string).toMatch(pattern);
    });

    it('parseRequest accepts a valid request and parseResponse validates outcomes', () => {
        expect(typeof parseRequest(base)).toBe('object');
        expect(parseResponse({ id: 1, fatal: 'x' })).toEqual({ id: 1, fatal: 'x' });
        expect(typeof parseResponse({ id: 1, outcome: { ok: false, error: { code: 'corrupt' } } })).toBe('string');
        expect(typeof parseResponse({ id: 1, outcome: { ok: true, kind: 'pdf' } })).toBe('string');
        expect(typeof parseResponse({ id: 'a' })).toBe('string');
        expect(typeof parseResponse({ id: 1, outcome: { ok: false, error: { code: 'corrupt', message: 'm' } } })).toBe('object');
    });

    it('the worker answers a malformed request with a fatal reply instead of crashing', async () => {
        const w = new Worker(WORKER);
        const reply = await new Promise<unknown>((resolve) => { w.once('message', resolve); w.postMessage({ id: 7, op: 'steal' }); });
        expect(reply).toEqual({ id: 7, fatal: 'The request operation is unknown.' });
        await w.terminate();
    });
});
