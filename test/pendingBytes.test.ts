import { describe, it, expect, vi } from 'vitest';
import { PendingBytes } from '../src/pendingBytes';
import type { Timers } from '../src/saveCoordinator';

const bytes = (n: number): Uint8Array => new Uint8Array([n]);

/** Manual clock: timers fire only when `tick` is called. */
function fakeTimers(): Timers & { tick(): void; pending(): number } {
    let next = 1;
    const scheduled = new Map<number, () => void>();
    return {
        set: (fn) => { const id = next++; scheduled.set(id, fn); return id; },
        clear: (handle) => { scheduled.delete(handle as number); },
        tick: () => { const all = [...scheduled.values()]; scheduled.clear(); all.forEach((fn) => fn()); },
        pending: () => scheduled.size,
    };
}

function setup(fetch: () => Promise<Uint8Array>) {
    const timers = fakeTimers();
    const errors: Error[] = [];
    const cache = new PendingBytes(fetch, (e) => errors.push(e), 500, timers);
    return { timers, errors, cache };
}

describe('PendingBytes', () => {
    it('starts empty and clean', () => {
        const { cache } = setup(async () => bytes(1));
        expect(cache.bytes).toBeUndefined();
        expect(cache.dirty).toBe(false);
        expect(cache.revision).toBe(0);
    });

    it('debounces: many edits make one fetch', async () => {
        const fetch = vi.fn(async () => bytes(1));
        const { cache, timers } = setup(fetch);
        cache.markChanged();
        cache.markChanged();
        cache.markChanged();
        expect(timers.pending()).toBe(1);
        expect(fetch).not.toHaveBeenCalled();
        timers.tick();
        await vi.waitFor(() => expect(cache.bytes).toBeDefined());
        expect(fetch).toHaveBeenCalledTimes(1);
        expect(cache.dirty).toBe(true);
        expect(cache.revision).toBe(3);
    });

    it('runs one fetch at a time and fetches again for edits made meanwhile', async () => {
        const resolvers: ((b: Uint8Array) => void)[] = [];
        let running = 0;
        let maxRunning = 0;
        const fetch = vi.fn(() => new Promise<Uint8Array>((resolve) => {
            running++;
            maxRunning = Math.max(maxRunning, running);
            resolvers.push((b) => { running--; resolve(b); });
        }));
        const { cache, timers } = setup(fetch);
        cache.markChanged();
        timers.tick();
        expect(fetch).toHaveBeenCalledTimes(1);
        cache.markChanged();
        timers.tick();
        expect(fetch).toHaveBeenCalledTimes(1);
        resolvers[0](bytes(1));
        await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
        resolvers[1](bytes(2));
        await vi.waitFor(() => expect(Array.from(cache.bytes ?? [])).toEqual([2]));
        expect(maxRunning).toBe(1);
    });

    it('flush fetches immediately and cancels the debounce timer', async () => {
        const fetch = vi.fn(async () => bytes(4));
        const { cache, timers } = setup(fetch);
        cache.markChanged();
        await cache.flush();
        expect(Array.from(cache.bytes ?? [])).toEqual([4]);
        expect(timers.pending()).toBe(0);
    });

    it('flush does nothing when there are no edits', async () => {
        const fetch = vi.fn(async () => bytes(4));
        const { cache } = setup(fetch);
        await cache.flush();
        expect(fetch).not.toHaveBeenCalled();
    });

    it('reports a failed fetch without throwing and keeps older bytes', async () => {
        let fail = false;
        const { cache, errors } = setup(async () => { if (fail) throw new Error('webview gone'); return bytes(1); });
        cache.markChanged();
        await cache.flush();
        fail = true;
        cache.markChanged();
        await cache.flush();
        expect(errors.map((e) => e.message)).toEqual(['webview gone']);
        expect(Array.from(cache.bytes ?? [])).toEqual([1]);
        expect(cache.dirty).toBe(true);
    });

    it('wraps non-Error rejections', async () => {
        const { cache, errors } = setup(() => Promise.reject('plain'));
        cache.markChanged();
        await cache.flush();
        expect(errors[0]).toBeInstanceOf(Error);
        expect(errors[0].message).toBe('plain');
    });

    it('clear drops bytes, cancels the timer and marks the document clean', async () => {
        const { cache, timers } = setup(async () => bytes(1));
        cache.markChanged();
        await cache.flush();
        cache.markChanged();
        expect(cache.clear()).toBe(true);
        expect(cache.bytes).toBeUndefined();
        expect(cache.dirty).toBe(false);
        expect(timers.pending()).toBe(0);
    });

    it('clear at an old revision keeps newer edits', async () => {
        const { cache } = setup(async () => bytes(1));
        cache.markChanged();
        const revision = cache.revision;
        cache.markChanged();
        expect(cache.clear(revision)).toBe(false);
        expect(cache.dirty).toBe(true);
        expect(cache.clear(cache.revision)).toBe(true);
    });

    it('discards the result of a fetch that was in flight when the cache was cleared', async () => {
        let resolve: (b: Uint8Array) => void = () => undefined;
        const { cache } = setup(() => new Promise<Uint8Array>((r) => { resolve = r; }));
        cache.markChanged();
        const flushed = cache.flush();
        cache.clear();
        resolve(bytes(9));
        await flushed;
        expect(cache.bytes).toBeUndefined();
    });

    it('is inert after dispose and cancels pending work', async () => {
        const fetch = vi.fn(async () => bytes(1));
        const { cache, timers } = setup(fetch);
        cache.markChanged();
        cache.dispose();
        expect(timers.pending()).toBe(0);
        cache.markChanged();
        await cache.flush();
        timers.tick();
        expect(fetch).not.toHaveBeenCalled();
        expect(cache.bytes).toBeUndefined();
    });
});
