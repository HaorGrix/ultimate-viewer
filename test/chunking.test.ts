import { describe, it, expect } from 'vitest';
import { CHUNK_BYTES, chunkCount, chunkedInitMessages, fitsSingleInit, sliceChunk } from '../src/chunking';
import { toBase64 } from '../src/encoding';

const header = { fileName: 'a.pdf', fileExtension: 'pdf', readOnly: true, language: 'en', pageAppearance: 'original' };
const pattern = (n: number): Uint8Array => new Uint8Array(n).map((_, i) => (i * 7) % 251);

describe('chunk sizing', () => {
    it('uses 4 MiB chunks', () => {
        expect(CHUNK_BYTES).toBe(4 * 1024 * 1024);
    });
    it('counts chunks, with one empty chunk for empty input', () => {
        expect(chunkCount(0, 10)).toBe(1);
        expect(chunkCount(1, 10)).toBe(1);
        expect(chunkCount(10, 10)).toBe(1);
        expect(chunkCount(11, 10)).toBe(2);
        expect(chunkCount(30, 10)).toBe(3);
        expect(chunkCount(CHUNK_BYTES + 1)).toBe(2);
    });
    it('rejects invalid sizes', () => {
        expect(() => chunkCount(-1)).toThrow(RangeError);
        expect(() => chunkCount(1.5)).toThrow(RangeError);
        expect(() => chunkCount(1, 0)).toThrow(RangeError);
    });
    it('keeps files up to 4 MiB in one init', () => {
        expect(fitsSingleInit(0)).toBe(true);
        expect(fitsSingleInit(CHUNK_BYTES)).toBe(true);
        expect(fitsSingleInit(CHUNK_BYTES + 1)).toBe(false);
    });
});

describe('sliceChunk', () => {
    it('returns views that tile the input exactly', () => {
        const bytes = pattern(25);
        const parts = [0, 1, 2].map((i) => sliceChunk(bytes, i, 10));
        expect(parts.map((p) => p.byteLength)).toEqual([10, 10, 5]);
        expect(Array.from(Buffer.concat(parts))).toEqual(Array.from(bytes));
        expect(parts[0].buffer).toBe(bytes.buffer);
    });
    it('rejects out-of-range indexes', () => {
        expect(() => sliceChunk(pattern(25), 3, 10)).toThrow(RangeError);
        expect(() => sliceChunk(pattern(25), -1, 10)).toThrow(RangeError);
    });
});

describe('chunkedInitMessages', () => {
    it('yields start, chunks in order, then end, and round-trips the bytes', () => {
        const bytes = pattern(25);
        const messages = [...chunkedInitMessages(bytes, 9, header, toBase64, 10)];
        expect(messages.map((m) => m.type)).toEqual(['initStart', 'initChunk', 'initChunk', 'initChunk', 'initEnd']);
        expect(messages[0]).toEqual({ type: 'initStart', id: 9, total: 25, chunks: 3, ...header });
        const chunks = messages.filter((m) => m.type === 'initChunk');
        expect(chunks.map((m) => m.type === 'initChunk' && m.index)).toEqual([0, 1, 2]);
        const joined = Buffer.concat(chunks.map((m) => Buffer.from(m.type === 'initChunk' ? m.base64 : '', 'base64')));
        expect(Array.from(joined)).toEqual(Array.from(bytes));
        expect(messages.every((m) => m.id === 9)).toBe(true);
    });
    it('encodes each chunk on its own, so every string is bounded', () => {
        const sizes: number[] = [];
        const encode = (chunk: Uint8Array): string => { sizes.push(chunk.byteLength); return toBase64(chunk); };
        const iterator = chunkedInitMessages(pattern(25), 1, header, encode, 10);
        iterator.next();
        expect(sizes).toEqual([]);
        iterator.next();
        expect(sizes).toEqual([10]);
    });
    it('carries view state in initStart', () => {
        const [start] = [...chunkedInitMessages(pattern(3), 1, { ...header, state: { page: 2 } }, toBase64, 10)];
        expect(start).toMatchObject({ type: 'initStart', state: { page: 2 } });
    });
    it('sends one empty chunk for an empty file', () => {
        const messages = [...chunkedInitMessages(new Uint8Array(0), 1, header, toBase64, 10)];
        expect(messages.map((m) => m.type)).toEqual(['initStart', 'initChunk', 'initEnd']);
    });
});
