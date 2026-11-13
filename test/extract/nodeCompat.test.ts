import { afterEach, describe, expect, it, vi } from 'vitest';
import { installNodeCompat } from '../../src/extract/nodeCompat';

type Scope = Record<string, unknown>;
const scope = globalThis as unknown as Scope;

describe('installNodeCompat on a runtime that lacks the built-ins pdf.js loads with', () => {
    afterEach(() => { vi.unstubAllGlobals(); });

    it('fills in Response, Iterator, Blob, structuredClone and DOMException when they are missing', () => {
        for (const name of ['Response', 'Iterator', 'Blob', 'structuredClone', 'DOMException']) vi.stubGlobal(name, undefined);
        installNodeCompat();
        for (const name of ['Response', 'Iterator', 'Blob', 'structuredClone', 'DOMException']) {
            expect(typeof scope[name], name).toBe('function');
        }
        const clone = (scope.structuredClone as (v: unknown) => unknown)({ a: [1, 2, { b: 3 }] });
        expect(clone).toEqual({ a: [1, 2, { b: 3 }] });
    });

    it('reads a byte stream through the Response stand-in', async () => {
        vi.stubGlobal('Response', undefined);
        installNodeCompat();
        const Reader = scope.Response as new (body: unknown) => { arrayBuffer(): Promise<ArrayBuffer> };
        const stream = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new Uint8Array([1, 2])); controller.enqueue(new Uint8Array([3])); controller.close(); } });
        expect([...new Uint8Array(await new Reader(stream).arrayBuffer())]).toEqual([1, 2, 3]);
        expect([...new Uint8Array(await new Reader(new Uint8Array([9, 8])).arrayBuffer())]).toEqual([9, 8]);
    });

    it('adds findLast to Arrays and typed arrays when absent, and leaves them non-enumerable', () => {
        const arrayProto = Array.prototype as unknown as Scope;
        const original = arrayProto.findLast;
        delete arrayProto.findLast;
        try {
            installNodeCompat();
            const list = [1, 2, 3, 4] as unknown as { findLast(test: (n: number) => boolean): number | undefined };
            expect(list.findLast((n) => n % 2 === 1)).toBe(3);
            expect(Object.keys([1, 2])).toEqual(['0', '1']);
            const typed = new Uint8Array([5, 6, 7]) as unknown as { findLastIndex(test: (n: number) => boolean): number };
            expect(typed.findLastIndex((n) => n < 7)).toBe(1);
        } finally {
            arrayProto.findLast = original;
        }
    });
});
