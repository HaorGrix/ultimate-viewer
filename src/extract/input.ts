import { constants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import { basename } from 'node:path';
import type { ExtractFailure } from './types';

export interface LoadedInput {
    ok: true;
    bytes: Uint8Array;
    name: string;
}

const SYMLINK_REFUSED: ExtractFailure = { ok: false, error: { code: 'invalid-argument', message: 'The path is a symbolic link. Symbolic links are not followed; pass the real file.' } };

/**
 * Reads a file for extraction. The path is opened with O_NOFOLLOW where the platform has it, so a symlink as the last
 * component is refused rather than followed, and the size is taken from the open handle (no check-then-use gap).
 * Windows has no O_NOFOLLOW, so there the link is refused by an lstat just before the open. Directories, devices and
 * sockets are refused.
 */
export async function loadInput(path: string, maxBytes: number): Promise<LoadedInput | ExtractFailure> {
    if (typeof path !== 'string' || path.length === 0 || path.includes('\0')) return { ok: false, error: { code: 'invalid-argument', message: 'The path is empty or contains a NUL character.' } };
    const noFollow = constants.O_NOFOLLOW ?? 0;
    if (noFollow === 0) {
        try {
            if ((await lstat(path)).isSymbolicLink()) return SYMLINK_REFUSED;
        } catch (e) {
            if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { ok: false, error: { code: 'not-found', message: `No such file: ${basename(path)}` } };
        }
    }
    const flags = constants.O_RDONLY | noFollow;
    let handle;
    try {
        handle = await open(path, flags);
    } catch (e) {
        const code = (e as NodeJS.ErrnoException).code;
        if (code === 'ENOENT') return { ok: false, error: { code: 'not-found', message: `No such file: ${basename(path)}` } };
        if (code === 'ELOOP') return SYMLINK_REFUSED;
        return { ok: false, error: { code: 'not-found', message: `The file cannot be opened (${code ?? 'error'}).` } };
    }
    try {
        const st = await handle.stat();
        if (!st.isFile()) return { ok: false, error: { code: 'invalid-argument', message: 'The path is not a regular file.' } };
        if (st.size > maxBytes) return { ok: false, error: { code: 'too-large', message: `The file is ${st.size} bytes, above the limit of ${maxBytes} bytes.` } };
        const buffer = Buffer.allocUnsafe(st.size);
        let read = 0;
        while (read < st.size) {
            const { bytesRead } = await handle.read(buffer, read, st.size - read, read);
            if (bytesRead === 0) break;
            read += bytesRead;
        }
        return { ok: true, bytes: new Uint8Array(buffer.buffer, buffer.byteOffset, read), name: basename(path) };
    } finally {
        await handle.close();
    }
}
