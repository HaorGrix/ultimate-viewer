/** Raw bytes per init chunk. Each chunk is base64 encoded on its own, so no single string is huge. */
export const CHUNK_BYTES = 4 * 1024 * 1024;

export interface InitHeader {
    readonly fileName: string;
    readonly fileExtension: string;
    readonly readOnly: boolean;
    readonly language: string;
    readonly pageAppearance: string;
    /** The ultimateViewer.bengaliFont setting. Optional so an older host's init still validates; the page then uses the default. */
    readonly bengaliFont?: string;
    /** The running editor's name for button labels (already cleaned by sanitizeAppName). Optional so an older host's init still validates. */
    readonly appName?: string;
    /** The hidden-content setting: 'off', 'badge' or 'banner'. */
    readonly hiddenAutoScan?: string;
    /** True when the file looks like it holds secrets (see agent/sensitiveFiles.ts); Ask AI and the hidden-content summary warn. */
    readonly sensitiveFile?: boolean;
    /** True when this replaces the content of a document the page already shows (a refresh), not a new document. */
    readonly reload?: boolean;
    /** False for a file that has no place on disk (untitled), so the page hides Refresh. */
    readonly onDisk?: boolean;
    readonly state?: Record<string, unknown>;
}

export type ChunkedInitMessage =
    | ({ type: 'initStart'; id: number; total: number; chunks: number } & InitHeader)
    | { type: 'initChunk'; id: number; index: number; base64: string }
    | { type: 'initEnd'; id: number };

/** Number of chunks needed for `total` bytes. Zero bytes still make one empty chunk so the webview always gets data. */
export function chunkCount(total: number, size: number = CHUNK_BYTES): number {
    if (!Number.isInteger(total) || total < 0) throw new RangeError('total must be a non-negative integer');
    if (!Number.isInteger(size) || size <= 0) throw new RangeError('size must be a positive integer');
    return Math.max(1, Math.ceil(total / size));
}

/** True when the bytes fit in one plain `init` message. */
export function fitsSingleInit(total: number, size: number = CHUNK_BYTES): boolean {
    return total <= size;
}

/** A view (no copy) of chunk `index`. */
export function sliceChunk(bytes: Uint8Array, index: number, size: number = CHUNK_BYTES): Uint8Array {
    if (!Number.isInteger(index) || index < 0 || index >= chunkCount(bytes.byteLength, size)) {
        throw new RangeError(`chunk index ${index} is out of range`);
    }
    return bytes.subarray(index * size, Math.min(bytes.byteLength, (index + 1) * size));
}

/** Lazily yields initStart, every initChunk, then initEnd. Only one chunk is encoded at a time. */
export function* chunkedInitMessages(
    bytes: Uint8Array,
    id: number,
    header: InitHeader,
    encode: (chunk: Uint8Array) => string,
    size: number = CHUNK_BYTES
): Generator<ChunkedInitMessage> {
    const chunks = chunkCount(bytes.byteLength, size);
    yield { type: 'initStart', id, total: bytes.byteLength, chunks, ...header };
    for (let index = 0; index < chunks; index++) {
        yield { type: 'initChunk', id, index, base64: encode(sliceChunk(bytes, index, size)) };
    }
    yield { type: 'initEnd', id };
}
