import { describe, it, expect, vi } from 'vitest';
import { SaveCoordinator } from '../src/saveCoordinator';

const bytes = (n: number): Uint8Array => new Uint8Array([n]);

describe('SaveCoordinator', () => {
    it('resolves when data is delivered', async () => {
        const c = new SaveCoordinator();
        const p = c.request('a', () => undefined);
        expect(c.deliver('a', bytes(1))).toBe(true);
        expect(Array.from(await p)).toEqual([1]);
    });

    it('runs overlapping requests one at a time, in order', async () => {
        const c = new SaveCoordinator();
        const asked: number[] = [];
        const first = c.request('a', () => asked.push(1));
        const second = c.request('a', () => asked.push(2));
        await Promise.resolve();
        expect(asked).toEqual([1]);
        c.deliver('a', bytes(10));
        expect(Array.from(await first)).toEqual([10]);
        await vi.waitFor(() => expect(asked).toEqual([1, 2]));
        c.deliver('a', bytes(20));
        expect(Array.from(await second)).toEqual([20]);
    });

    it('keeps documents independent', async () => {
        const c = new SaveCoordinator();
        const a = c.request('a', () => undefined);
        const b = c.request('b', () => undefined);
        c.deliver('b', bytes(2));
        c.deliver('a', bytes(1));
        expect(Array.from(await a)).toEqual([1]);
        expect(Array.from(await b)).toEqual([2]);
    });

    it('times out, then still serves the next request', async () => {
        vi.useFakeTimers();
        try {
            const c = new SaveCoordinator(1000);
            const first = c.request('a', () => undefined);
            const second = c.request('a', () => undefined);
            const firstResult = expect(first).rejects.toThrow(/timed out/);
            await vi.advanceTimersByTimeAsync(1000);
            await firstResult;
            await vi.advanceTimersByTimeAsync(0);
            c.deliver('a', bytes(9));
            expect(Array.from(await second)).toEqual([9]);
        } finally {
            vi.useRealTimers();
        }
    });

    it('rejects when ask throws and when cancelled', async () => {
        const c = new SaveCoordinator();
        await expect(c.request('a', () => { throw new Error('boom'); })).rejects.toThrow('boom');
        const p = c.request('b', () => undefined);
        const expectation = expect(p).rejects.toThrow('closed');
        c.cancel('b', 'closed');
        await expectation;
    });

    it('ignores deliveries nobody asked for', () => {
        expect(new SaveCoordinator().deliver('x', bytes(1))).toBe(false);
    });

    it('cancel with nothing in flight does nothing and later requests still work', async () => {
        const c = new SaveCoordinator();
        c.cancel('a', 'x');
        const p = c.request('a', () => undefined);
        c.deliver('a', bytes(5));
        expect(Array.from(await p)).toEqual([5]);
    });

    it('close rejects the request in flight, the queued ones, and new ones until reopened', async () => {
        const c = new SaveCoordinator();
        const asked: number[] = [];
        const first = c.request('a', () => asked.push(1));
        const second = c.request('a', () => asked.push(2));
        const firstResult = expect(first).rejects.toThrow('gone');
        const secondResult = expect(second).rejects.toThrow(/not open/);
        c.close('a', 'gone');
        await firstResult;
        await secondResult;
        expect(asked).toEqual([1]);
        await expect(c.request('a', () => asked.push(3))).rejects.toThrow(/not open/);
        c.open('a');
        const again = c.request('a', () => asked.push(4));
        c.deliver('a', bytes(7));
        expect(Array.from(await again)).toEqual([7]);
    });

    it('close affects only its own document', async () => {
        const c = new SaveCoordinator();
        c.close('a', 'gone');
        const b = c.request('b', () => undefined);
        c.deliver('b', bytes(3));
        expect(Array.from(await b)).toEqual([3]);
    });
});
