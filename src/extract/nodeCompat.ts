import { Blob as BufferBlob } from 'node:buffer';
import { deserialize, serialize } from 'node:v8';
import { MessageChannel } from 'node:worker_threads';

/**
 * The extraction worker runs in the Node that ships inside the editor, which is Node 16 for VS Code 1.75. The
 * vendored pdf.js expects newer built-ins, so each one that is missing is filled in here before pdf.js loads.
 * Every block only runs when the runtime lacks the feature, so on a current Node this changes nothing.
 */

interface PromiseWithResolvers {
    withResolvers?: <T>() => { promise: Promise<T>; resolve: (value: T | PromiseLike<T>) => void; reject: (reason?: unknown) => void };
}

/** The part of Response that pdf.js reaches for: reading a byte buffer or a byte stream into one array. */
class BodyReader {
    constructor(private readonly body: Uint8Array | ArrayBuffer | ReadableStream<Uint8Array>) {}

    async arrayBuffer(): Promise<ArrayBuffer> {
        const source = this.body;
        if (source instanceof ArrayBuffer) return source;
        if (ArrayBuffer.isView(source)) return source.buffer.slice(source.byteOffset, source.byteOffset + source.byteLength) as ArrayBuffer;
        const chunks: Uint8Array[] = [];
        const reader = source.getReader();
        for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            chunks.push(value);
        }
        const joined = Buffer.concat(chunks);
        return joined.buffer.slice(joined.byteOffset, joined.byteOffset + joined.byteLength) as ArrayBuffer;
    }
}

/** Node 16 has no DOMException global, but a failed structured clone throws the real class, so it is taken from there. */
function domExceptionClass(): unknown {
    const { port1, port2 } = new MessageChannel();
    try {
        port1.postMessage(() => undefined);
        return undefined;
    } catch (error) {
        return (error as { constructor: unknown }).constructor;
    } finally {
        port1.close();
        port2.close();
    }
}

interface Indexable<T> { readonly length: number; [index: number]: T }

/** Array.prototype.findLast and findLastIndex (V8 9.7), for Arrays and for typed arrays, which have their own copies. */
function addFindLast(target: object): void {
    const record = target as Record<string, unknown>;
    if (typeof record.findLast !== 'function') {
        Object.defineProperty(target, 'findLast', {
            configurable: true,
            writable: true,
            value: function findLast<T>(this: Indexable<T>, test: (item: T, index: number, all: Indexable<T>) => unknown): T | undefined {
                for (let i = this.length - 1; i >= 0; i--) if (test(this[i], i, this)) return this[i];
                return undefined;
            },
        });
    }
    if (typeof record.findLastIndex !== 'function') {
        Object.defineProperty(target, 'findLastIndex', {
            configurable: true,
            writable: true,
            value: function findLastIndex<T>(this: Indexable<T>, test: (item: T, index: number, all: Indexable<T>) => unknown): number {
                for (let i = this.length - 1; i >= 0; i--) if (test(this[i], i, this)) return i;
                return -1;
            },
        });
    }
}

export function installNodeCompat(): void {
    const scope = globalThis as unknown as Record<string, unknown>;

    const promise = Promise as unknown as PromiseWithResolvers;
    if (typeof promise.withResolvers !== 'function') {
        promise.withResolvers = <T>() => {
            let resolve!: (value: T | PromiseLike<T>) => void;
            let reject!: (reason?: unknown) => void;
            const settled = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
            return { promise: settled, resolve, reject };
        };
    }

    const runtime = process as unknown as { getBuiltinModule?: (id: string) => unknown };
    if (typeof runtime.getBuiltinModule !== 'function') {
        runtime.getBuiltinModule = (id: string): unknown => require(id.replace(/^node:/, ''));
    }

    if (typeof scope.Blob !== 'function') scope.Blob = BufferBlob;

    if (typeof scope.DOMException !== 'function') scope.DOMException = domExceptionClass();

    if (typeof scope.Response !== 'function') scope.Response = BodyReader;

    if (typeof scope.Iterator !== 'function') {
        function Iterator(): void { /* the global only anchors the shared iterator prototype */ }
        Iterator.prototype = Object.getPrototypeOf(Object.getPrototypeOf([][Symbol.iterator]()));
        scope.Iterator = Iterator;
    }

    if (typeof scope.structuredClone !== 'function') {
        scope.structuredClone = (value: unknown): unknown => deserialize(serialize(value));
    }

    const typedArray = Object.getPrototypeOf(Uint8Array.prototype) as object;
    for (const target of [Array.prototype, typedArray]) addFindLast(target);
}
