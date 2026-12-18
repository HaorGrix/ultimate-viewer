import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CopyCancelled, type CopyFs, type CopyWriteHandle, copyRangesAtomic, nodeCopyFs, planSize } from '../src/streamCopy';
import { SaveFailure } from '../src/atomicWrite';

let dir: string;
let source: string;
let sourceBytes: Uint8Array;

beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'uv-copy-'));
    source = join(dir, 'video.mp4');
    sourceBytes = new Uint8Array(1_500_000);
    for (let i = 0; i < sourceBytes.length; i += 1) sourceBytes[i] = (i * 31 + (i >> 8)) & 255;
    await writeFile(source, sourceBytes);
});

afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
});

const never = { isCancelled: () => false, onProgress: () => undefined };
const expected = (head: Uint8Array, ranges: number[]): Uint8Array => {
    const parts = [head];
    for (let i = 0; i < ranges.length; i += 3) parts.push(sourceBytes.subarray(ranges[i + 1], ranges[i + 2]));
    const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    let at = 0;
    for (const part of parts) { out.set(part, at); at += part.length; }
    return out;
};
const names = async (): Promise<string[]> => (await readdir(dir)).sort();

describe('copyRangesAtomic', () => {
    it('writes the header and then the byte ranges of the source, in pieces', async () => {
        const head = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
        const ranges = [0, 100, 70_000, 0, 400_000, 900_000, 0, 1_200_000, 1_200_010];
        const target = join(dir, 'cut.mp4');
        const seen: number[] = [];
        await copyRangesAtomic([source], target, { head, ranges }, { isCancelled: () => false, onProgress: (done) => seen.push(done), chunk: 65536 });
        expect(new Uint8Array(await readFile(target))).toEqual(expected(head, ranges));
        expect(seen.length).toBeGreaterThan(5);
        expect(seen).toEqual([...seen].sort((a, b) => a - b));
        expect(seen[seen.length - 1]).toBe(planSize({ head, ranges }));
        expect(await names()).toEqual(['cut.mp4', 'video.mp4']);
    });

    it('never changes the source', async () => {
        await copyRangesAtomic([source], join(dir, 'cut.mp4'), { head: new Uint8Array(4), ranges: [0, 0, 1000] }, never);
        expect(new Uint8Array(await readFile(source))).toEqual(sourceBytes);
    });

    it('refuses a target that is the source, by name and through a link, and writes nothing', async () => {
        const plan = { head: new Uint8Array(4), ranges: [0, 0, 1000] };
        await expect(copyRangesAtomic([source], source, plan, never)).rejects.toMatchObject({ code: 'same-file' });
        await symlink(source, join(dir, 'alias.mp4'));
        await expect(copyRangesAtomic([source], join(dir, 'alias.mp4'), plan, never)).rejects.toBeInstanceOf(SaveFailure);
        expect(new Uint8Array(await readFile(source))).toEqual(sourceBytes);
        expect((await names()).filter((n) => n.endsWith('.tmp'))).toEqual([]);
    });

    // Windows has no POSIX file modes, so there is no permission to keep.
    it.skipIf(process.platform === 'win32')('replaces an existing target whole, keeping its permissions', async () => {
        const target = join(dir, 'cut.mp4');
        await writeFile(target, 'old content');
        await chmod(target, 0o600);
        await copyRangesAtomic([source], target, { head: new Uint8Array([9]), ranges: [0, 10, 20] }, never);
        expect(new Uint8Array(await readFile(target))).toEqual(expected(new Uint8Array([9]), [0, 10, 20]));
        expect((await stat(target)).mode & 0o777).toBe(0o600);
    });

    it('cancelling stops the copy, removes the unfinished file and leaves an existing target as it was', async () => {
        const target = join(dir, 'cut.mp4');
        await writeFile(target, 'keep me');
        let pieces = 0;
        const plan = { head: new Uint8Array(4), ranges: [0, 0, 1_000_000] };
        await expect(copyRangesAtomic([source], target, plan, { isCancelled: () => pieces >= 3, onProgress: () => { pieces += 1; }, chunk: 65536 })).rejects.toBeInstanceOf(CopyCancelled);
        expect(await readFile(target, 'utf8')).toBe('keep me');
        expect(await names()).toEqual(['cut.mp4', 'video.mp4']);
    });

    it('a source that is shorter than planned fails, and the unfinished file is removed', async () => {
        const target = join(dir, 'cut.mp4');
        await expect(copyRangesAtomic([source], target, { head: new Uint8Array(4), ranges: [0, 1_000_000, 2_000_000] }, never)).rejects.toThrow(/shorter than it was/);
        expect(await names()).toEqual(['video.mp4']);
    });

    it('a full disk is reported plainly and nothing is left behind', async () => {
        const full: CopyFs = {
            ...nodeCopyFs,
            openWrite: async (file, mode) => {
                const real = await nodeCopyFs.openWrite(file, mode);
                let writes = 0;
                const handle: CopyWriteHandle = {
                    write: async (buffer, offset, length) => {
                        writes += 1;
                        if (writes >= 3) throw Object.assign(new Error('no space'), { code: 'ENOSPC' });
                        return real.write(buffer, offset, length);
                    },
                    sync: () => real.sync(),
                    close: () => real.close(),
                };
                return handle;
            },
        };
        const target = join(dir, 'cut.mp4');
        const failure = await copyRangesAtomic([source], target, { head: new Uint8Array(4), ranges: [0, 0, 1_000_000] }, { ...never, chunk: 65536 }, full).catch((e: unknown) => e);
        expect(failure).toBeInstanceOf(SaveFailure);
        expect((failure as Error).message).toMatch(/disk is full/);
        expect(await names()).toEqual(['video.mp4']);
    });

    it('a folder that is not there is reported plainly', async () => {
        const failure = await copyRangesAtomic([source], join(dir, 'gone', 'cut.mp4'), { head: new Uint8Array(4), ranges: [0, 0, 100] }, never).catch((e: unknown) => e);
        expect((failure as Error).message).toMatch(/not there any more/);
    });

    it('works with a folder name that has spaces and non-Latin letters', async () => {
        const folder = join(dir, 'ভিডিও ফোল্ডার 1');
        await mkdir(folder);
        const target = join(folder, 'কাট.mp4');
        await copyRangesAtomic([source], target, { head: new Uint8Array([1]), ranges: [0, 5, 50] }, never);
        expect(new Uint8Array(await readFile(target))).toEqual(expected(new Uint8Array([1]), [0, 5, 50]));
    });
});

describe('copyRangesAtomic with several sources', () => {
    it('copies ranges from each of the files it is given, in the order of the plan', async () => {
        const other = join(dir, 'other.mp4');
        const otherBytes = new Uint8Array(5000).map((_, i) => (i * 7) % 251);
        await writeFile(other, otherBytes);
        const head = new Uint8Array([1, 2]);
        const target = join(dir, 'joined.mp4');
        await copyRangesAtomic([source, other], target, { head, ranges: [1, 4000, 4010, 0, 100, 200, 1, 10, 20] }, never);
        const written = new Uint8Array(await readFile(target));
        expect(written.length).toBe(2 + 10 + 100 + 10);
        expect(written.subarray(2, 12)).toEqual(otherBytes.subarray(4000, 4010));
        expect(written.subarray(12, 112)).toEqual(sourceBytes.subarray(100, 200));
        expect(written.subarray(112)).toEqual(otherBytes.subarray(10, 20));
    });

    it('refuses a target that is any one of the sources, and a range that names a missing source', async () => {
        const other = join(dir, 'other.mp4');
        await writeFile(other, new Uint8Array(100));
        const plan = { head: new Uint8Array(4), ranges: [0, 0, 10] };
        await expect(copyRangesAtomic([source, other], other, plan, never)).rejects.toMatchObject({ code: 'same-file' });
        await expect(copyRangesAtomic([source], join(dir, 'x.mp4'), { head: new Uint8Array(4), ranges: [3, 0, 10] }, never)).rejects.toThrow(/not part of it/);
        expect((await names()).filter((n) => n.endsWith('.tmp'))).toEqual([]);
    });
});

describe('copyRangesAtomic with bytes the plan carries', () => {
    it('writes the bytes of a range whose source is -1 from the inline buffer, between ranges of the file', async () => {
        const inline = new Uint8Array(300_000).map((_, i) => (i * 13) % 251);
        const head = new Uint8Array([7, 7]);
        const target = join(dir, 'webm.webm');
        const ranges = [0, 10, 20, -1, 100, 200_100, 0, 500, 510, -1, 0, 50];
        await copyRangesAtomic([source], target, { head, ranges, inline }, { ...never, chunk: 65536 });
        const written = new Uint8Array(await readFile(target));
        expect(written.length).toBe(2 + 10 + 200_000 + 10 + 50);
        expect(written.subarray(2, 12)).toEqual(sourceBytes.subarray(10, 20));
        expect(written.subarray(12, 200_012)).toEqual(inline.subarray(100, 200_100));
        expect(written.subarray(200_012, 200_022)).toEqual(sourceBytes.subarray(500, 510));
        expect(written.subarray(200_022)).toEqual(inline.subarray(0, 50));
    });

    it('refuses a range into bytes that the plan does not carry, and leaves nothing behind', async () => {
        await expect(copyRangesAtomic([source], join(dir, 'x.webm'), { head: new Uint8Array(2), ranges: [-1, 0, 10] }, never)).rejects.toThrow(/does not carry/);
        expect((await names()).filter((n) => n.endsWith('.tmp'))).toEqual([]);
    });
});
