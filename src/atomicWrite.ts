// No top-level Node imports: the web build bundles this file too, and only local (file scheme) saves ever call it.
type NodeFs = typeof import('fs/promises');
const nodeFs = (): Promise<NodeFs> => import('fs/promises');

function splitPath(file: string): { dir: string; base: string } {
    const cut = Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\'));
    return { dir: cut < 0 ? '.' : file.slice(0, cut + 1), base: file.slice(cut + 1) };
}

async function randomHex(count: number): Promise<string> {
    const bytes = new Uint8Array(count);
    if (typeof globalThis.crypto?.getRandomValues === 'function') {
        globalThis.crypto.getRandomValues(bytes);
    } else {
        // Editors on Node 16 and 18 have no global crypto. The browser build never reaches this branch.
        const { webcrypto } = await import('crypto');
        webcrypto.getRandomValues(bytes);
    }
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** The file operations the writer needs. Tests replace them to inject failures. */
export interface WriteFs {
    stat(file: string): Promise<{ size: number; mode: number }>;
    realpath(file: string): Promise<string>;
    access(file: string, mode: number): Promise<void>;
    readFile(file: string): Promise<Uint8Array>;
    open(file: string, flags: string, mode: number): Promise<WriteHandle>;
    rename(from: string, to: string): Promise<void>;
    unlink(file: string): Promise<void>;
}

export interface WriteHandle {
    writeFile(data: Uint8Array): Promise<void>;
    sync(): Promise<void>;
    close(): Promise<void>;
}

export const nodeWriteFs: WriteFs = {
    stat: async (file) => (await nodeFs()).stat(file),
    realpath: async (file) => (await nodeFs()).realpath(file),
    access: async (file, mode) => (await nodeFs()).access(file, mode),
    readFile: async (file) => (await nodeFs()).readFile(file),
    open: async (file, flags, mode) => (await nodeFs()).open(file, flags, mode),
    rename: async (from, to) => (await nodeFs()).rename(from, to),
    unlink: async (file) => (await nodeFs()).unlink(file),
};

/** A save that failed for a reason the person can act on. The message is plain and says what happened to the edit. */
export class SaveFailure extends Error {
    constructor(message: string, readonly code: string, readonly cause?: unknown) {
        super(message);
        this.name = 'SaveFailure';
    }
}

export interface AtomicWriteResult {
    /** False when the file already held exactly these bytes, so nothing was touched. */
    written: boolean;
}

const KEEP_EDIT = 'Nothing was written and your edit is still open here.';

function codeOf(error: unknown): string {
    const code = (error as { code?: unknown } | null)?.code;
    return typeof code === 'string' ? code : '';
}

/** Turns a file system error into a SaveFailure with a plain message. Other errors pass through unchanged. */
export function describeWriteError(error: unknown, fileName: string): Error {
    if (error instanceof SaveFailure) return error;
    const code = codeOf(error);
    switch (code) {
        case 'EACCES':
        case 'EPERM':
        case 'EROFS':
            return new SaveFailure(`${fileName} is read-only or you do not have permission to change it. ${KEEP_EDIT} Use Save As Copy to keep your changes elsewhere.`, code, error);
        case 'ENOSPC':
        case 'EDQUOT':
            return new SaveFailure(`The disk is full, so ${fileName} could not be saved. The original file is unchanged and your edit is still open here. Free some space and save again.`, code, error);
        case 'EBUSY':
        case 'ETXTBSY':
            return new SaveFailure(`${fileName} is in use by another program. The original file is unchanged and your edit is still open here. Close it there and save again.`, code, error);
        case 'ENOENT':
            return new SaveFailure(`The folder of ${fileName} is not there any more. ${KEEP_EDIT} Use Save As Copy to keep your changes elsewhere.`, code, error);
        default:
            return error instanceof Error ? error : new Error(String(error));
    }
}

async function sameContent(fsApi: WriteFs, file: string, size: number, bytes: Uint8Array): Promise<boolean> {
    if (size !== bytes.byteLength) return false;
    const current = await fsApi.readFile(file);
    if (current.byteLength !== bytes.byteLength) return false;
    for (let i = 0; i < bytes.byteLength; i += 1) if (current[i] !== bytes[i]) return false;
    return true;
}

/**
 * Replaces a local file so that a crash, a full disk or a permission error never leaves it half written:
 * the bytes go to a temporary file in the same folder, are flushed, and only then renamed over the target.
 * A read-only target is refused up front (a rename would silently replace it). A file that already holds the
 * same bytes is left alone, so its modified time does not move. On any failure the temporary file is removed.
 */
export async function writeFileAtomic(target: string, bytes: Uint8Array, fsApi: WriteFs = nodeWriteFs): Promise<AtomicWriteResult> {
    const fileName = splitPath(target).base;
    let real = target;
    let mode = 0o644;
    let exists = false;
    let size = 0;
    try {
        real = await fsApi.realpath(target);
        const stat = await fsApi.stat(real);
        mode = stat.mode & 0o7777;
        size = stat.size;
        exists = true;
    } catch (error) {
        if (codeOf(error) !== 'ENOENT') throw describeWriteError(error, fileName);
    }
    if (exists) {
        try {
            await fsApi.access(real, 2);
        } catch (error) {
            throw describeWriteError(error, fileName);
        }
        try {
            if (await sameContent(fsApi, real, size, bytes)) return { written: false };
        } catch (error) {
            throw describeWriteError(error, fileName);
        }
    }
    const parts = splitPath(real);
    const temp = `${parts.dir}.${parts.base}.${await randomHex(6)}.tmp`;
    let handle: WriteHandle | undefined;
    try {
        handle = await fsApi.open(temp, 'wx', mode);
        await handle.writeFile(bytes);
        await handle.sync();
        await handle.close();
        handle = undefined;
        await fsApi.rename(temp, real);
        return { written: true };
    } catch (error) {
        if (handle) await handle.close().catch(() => undefined);
        await fsApi.unlink(temp).catch(() => undefined);
        throw describeWriteError(error, fileName);
    }
}
