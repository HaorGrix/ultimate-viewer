import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { CHUNK_BYTES, chunkedInitMessages } from '../src/chunking';
import { toBase64 } from '../src/encoding';

const require = createRequire(__filename);
const session = require('../src/webview/session.js') as {
    createChunkAssembler(): {
        start(message: unknown): void;
        chunk(message: unknown): boolean;
        end(message: unknown): { meta: Record<string, unknown>; bytes: Uint8Array } | null;
    };
};

const header = { fileName: 'big.csv', fileExtension: 'csv', readOnly: false, language: 'en', pageAppearance: 'original' };
const sample = (length: number): Uint8Array => Uint8Array.from({ length }, (_, i) => (i * 31 + 7) % 256);

/** Feeds the host's real chunked messages to the page's real assembler. The two sides were written separately. */
function transfer(bytes: Uint8Array, id: number): { meta: Record<string, unknown>; bytes: Uint8Array } | null {
    const assembler = session.createChunkAssembler();
    let result: { meta: Record<string, unknown>; bytes: Uint8Array } | null = null;
    for (const message of chunkedInitMessages(bytes, id, header, toBase64)) {
        if (message.type === 'initStart') assembler.start(message);
        else if (message.type === 'initChunk') expect(assembler.chunk(message)).toBe(true);
        else result = assembler.end(message);
    }
    return result;
}

describe('host and page agree on the chunked init messages', () => {
    it.each([0, 1, CHUNK_BYTES - 1, CHUNK_BYTES, CHUNK_BYTES + 1, 2 * CHUNK_BYTES + 5])('delivers %i bytes unchanged, with a numeric transfer id', (length) => {
        const bytes = sample(length);
        const done = transfer(bytes, 7);
        expect(done).not.toBeNull();
        expect(done!.bytes.byteLength).toBe(length);
        expect(Buffer.compare(Buffer.from(done!.bytes), Buffer.from(bytes))).toBe(0);
        expect(done!.meta).toMatchObject({ fileName: 'big.csv', fileExtension: 'csv' });
    });

    it('ignores the chunks of an abandoned transfer', () => {
        const assembler = session.createChunkAssembler();
        const [start] = [...chunkedInitMessages(sample(10), 1, header, toBase64)];
        assembler.start(start);
        expect(assembler.chunk({ type: 'initChunk', id: 2, index: 0, base64: 'AAAA' })).toBe(false);
        expect(assembler.end({ type: 'initEnd', id: 2 })).toBeNull();
    });
});
