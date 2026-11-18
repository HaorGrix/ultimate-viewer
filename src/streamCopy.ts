import { SaveFailure, describeWriteError } from './atomicWrite';

// No top-level Node imports: the web build bundles this file too, and only local (file scheme) writes ever call it.
type NodeFs = typeof import('fs/promises');
const nodeFs = (): Promise<NodeFs> => import('fs/promises');

/** What to write: the header bytes, then these byte ranges of the source files in order. `ranges` holds source, start, end, source, start, end ... */
export interface CopyPlan {
    head: Uint8Array;
    ranges: ArrayLike<number>;
    /** The bytes a range with source -1 points into. */
    inline?: Uint8Array;
}

export interface CopyOptions {
    /** Asked before every piece; true stops the copy and removes the unfinished file. */
    isCancelled(): boolean;
    /** Called after every piece with the bytes written so far and the bytes the whole file will have. */
    onProgress(done: number, total: number): void;
    /** Piece size in bytes. */
    chunk?: number;
}

/** Thrown when the copy was cancelled. Nothing is left behind. */
export class CopyCancelled extends Error {
    constructor() {
        super('The copy was cancelled.');
        this.name = 'CopyCancelled';
    }
}

export interface CopyReadHandle {
    read(buffer: Uint8Array, offset: number, length: number, position: number): Promise<{ bytesRead: number }>;
    close(): Promise<void>;
}

export interface CopyWriteHandle {
    write(buffer: Uint8Array, offset: number, length: number): Promise<{ bytesWritten: number }>;
    sync(): Promise<void>;
    close(): Promise<void>;
}

/** The file operations the copy needs. Tests replace them to inject failures. */
export interface CopyFs {
    stat(file: string): Promise<{ size: number; mode: number }>;
    realpath(file: string): Promise<string>;
    access(file: string, mode: number): Promise<void>;
    openRead(file: string): Promise<CopyReadHandle>;
    openWrite(file: string, mode: number): Promise<CopyWriteHandle>;
    rename(from: string, to: string): Promise<void>;
    unlink(file: string): Promise<void>;
}

export const nodeCopyFs: CopyFs = {
    stat: async (file) => (await nodeFs()).stat(file),
    realpath: async (file) => (await nodeFs()).realpath(file),
    access: async (file, mode) => (await nodeFs()).access(file, mode),
    openRead: async (file) => (await nodeFs()).open(file, 'r'),
    openWrite: async (file, mode) => (await nodeFs()).open(file, 'wx', mode),
    rename: async (from, to) => (await nodeFs()).rename(from, to),
    unlink: async (file) => (await nodeFs()).unlink(file),
};

const DEFAULT_CHUNK = 4 * 1024 * 1024;

function splitPath(file: string): { dir: string; base: string } {
    const cut = Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\'));
    return { dir: cut < 0 ? '.' : file.slice(0, cut + 1), base: file.slice(cut + 1) };
}

async function randomHex(count: number): Promise<string> {
    const bytes = new Uint8Array(count);
    if (typeof globalThis.crypto?.getRandomValues === 'function') {
        globalThis.crypto.getRandomValues(bytes);
    } else {
        const { webcrypto } = await import('crypto');
        webcrypto.getRandomValues(bytes);
    }
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** The number of bytes a plan writes. */
export function planSize(plan: CopyPlan): number {
    let total = plan.head.byteLength;
    for (let i = 0; i + 2 < plan.ranges.length; i += 3) total += plan.ranges[i + 2] - plan.ranges[i + 1];
    return total;
}

/** True when both names lead to the same file on disk. The target need not exist yet: then its folder and name are compared. */
async function sameFile(fsApi: CopyFs, source: string, target: string): Promise<boolean> {
    const realSource = await fsApi.realpath(source);
    try {
        return (await fsApi.realpath(target)) === realSource;
    } catch {
        const parts = splitPath(target);
        try {
            const folder = await fsApi.realpath(parts.dir.length > 1 ? parts.dir.slice(0, -1) : parts.dir);
            const separator = target.includes('\\') && !target.includes('/') ? '\\' : '/';
            return folder.replace(/[\\/]+$/, '') + separator + parts.base === realSource;
        } catch {
            return false;
        }
    }
}

async function closeAll(sources: Map<number, CopyReadHandle>): Promise<void> {
    const open = [...sources.values()];
    sources.clear();
    for (const handle of open) await handle.close().catch(() => undefined);
}

async function writeAll(handle: CopyWriteHandle, bytes: Uint8Array, length: number): Promise<void> {
    let done = 0;
    while (done < length) {
        const { bytesWritten } = await handle.write(bytes, done, length - done);
        if (bytesWritten <= 0) throw new Error('The disk did not accept the data.');
        done += bytesWritten;
    }
}

/**
 * Writes a new file made of `plan.head` and byte ranges copied from `sourcePath`, without ever holding the video in memory:
 * the bytes go to a temporary file in the target's folder in pieces, are flushed, and only then renamed to the target. A cancel, a
 * full disk or any other failure removes the temporary file and leaves the target as it was. The source file is never written,
 * and a target that is the source file is refused before anything is done.
 */
export async function copyRangesAtomic(sourcePaths: readonly string[], targetPath: string, plan: CopyPlan, options: CopyOptions, fsApi: CopyFs = nodeCopyFs): Promise<void> {
    const fileName = splitPath(targetPath).base;
    for (const sourcePath of sourcePaths) {
        if (await sameFile(fsApi, sourcePath, targetPath)) {
            throw new SaveFailure(`${fileName} is a video this cut is made from. Choose another name: the cut cannot replace a file while it is being read.`, 'same-file');
        }
    }
    let mode = 0o644;
    let real = targetPath;
    try {
        const resolved = await fsApi.realpath(targetPath);
        mode = (await fsApi.stat(resolved)).mode & 0o7777;
        await fsApi.access(resolved, 2);
        real = resolved;
    } catch (error) {
        const code = (error as { code?: unknown } | null)?.code;
        if (code !== 'ENOENT') throw describeWriteError(error, fileName);
    }
    const parts = splitPath(real);
    const temp = `${parts.dir}.${parts.base}.${await randomHex(6)}.tmp`;
    const total = planSize(plan);
    const chunk = Math.max(64 * 1024, options.chunk ?? DEFAULT_CHUNK);
    const buffer = new Uint8Array(chunk);
    const sources = new Map<number, CopyReadHandle>();
    let target: CopyWriteHandle | undefined;
    let created = false;
    try {
        target = await fsApi.openWrite(temp, mode);
        created = true;
        await writeAll(target, plan.head, plan.head.byteLength);
        let done = plan.head.byteLength;
        options.onProgress(done, total);
        for (let r = 0; r + 2 < plan.ranges.length; r += 3) {
            const index = plan.ranges[r];
            if (index === -1) {
                const inline = plan.inline;
                if (!inline) throw new Error('The cut names bytes that it does not carry.');
                let at = plan.ranges[r + 1];
                const stop = plan.ranges[r + 2];
                while (at < stop) {
                    if (options.isCancelled()) throw new CopyCancelled();
                    const length = Math.min(chunk, stop - at);
                    await writeAll(target, inline.subarray(at, at + length), length);
                    at += length;
                    done += length;
                    options.onProgress(done, total);
                }
                continue;
            }
            let source = sources.get(index);
            if (!source) {
                const path = sourcePaths[index];
                if (path === undefined) throw new Error('The cut names a file that is not part of it.');
                source = await fsApi.openRead(path);
                sources.set(index, source);
            }
            let position = plan.ranges[r + 1];
            const end = plan.ranges[r + 2];
            while (position < end) {
                if (options.isCancelled()) throw new CopyCancelled();
                const want = Math.min(chunk, end - position);
                const { bytesRead } = await source.read(buffer, 0, want, position);
                if (bytesRead <= 0) throw new Error('A video is shorter than it was when it was opened. It was changed while it was being cut.');
                await writeAll(target, buffer, bytesRead);
                position += bytesRead;
                done += bytesRead;
                options.onProgress(done, total);
            }
        }
        if (done !== total) throw new Error('The cut came out a different size than planned.');
        await target.sync();
        await target.close();
        target = undefined;
        await closeAll(sources);
        await fsApi.rename(temp, real);
    } catch (error) {
        if (target) await target.close().catch(() => undefined);
        await closeAll(sources);
        if (created) await fsApi.unlink(temp).catch(() => undefined);
        if (error instanceof CopyCancelled) throw error;
        throw describeWriteError(error, fileName);
    }
}
