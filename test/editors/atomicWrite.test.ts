import { describe, it, expect, afterAll, vi } from 'vitest';
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, chmodSync, statSync, utimesSync, symlinkSync, unlinkSync, rmdirSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SaveFailure, writeFileAtomic, nodeWriteFs, type WriteFs } from '../../src/atomicWrite';
import { sameStamp } from '../../src/liveRefresh';

const root = mkdtempSync(join(tmpdir(), 'uv-atomic-'));
const made: string[] = [];
const fresh = (name: string, content: string | Buffer): string => {
    const file = join(root, name);
    writeFileSync(file, content);
    made.push(file);
    return file;
};
const leftovers = (): string[] => readdirSync(root).filter((n) => n.endsWith('.tmp'));
const failing = (code: string, on: keyof WriteFs | 'write' | 'sync'): WriteFs => {
    const error = Object.assign(new Error(code), { code });
    return {
        ...nodeWriteFs,
        ...(on === 'rename' ? { rename: async () => { throw error; } } : {}),
        ...(on === 'open' ? { open: async () => { throw error; } } : {}),
        ...(on === 'write' || on === 'sync'
            ? {
                open: async (f: string, flags: string, mode: number) => {
                    const h = await nodeWriteFs.open(f, flags, mode);
                    return {
                        writeFile: async (d: Uint8Array) => { if (on === 'write') { await h.writeFile(d.subarray(0, Math.floor(d.length / 2))); throw error; } await h.writeFile(d); },
                        sync: async () => { if (on === 'sync') throw error; await h.sync(); },
                        close: () => h.close(),
                    };
                },
            }
            : {}),
    };
};

afterAll(() => {
    for (const f of made) { try { unlinkSync(f); } catch { /* already removed */ } }
    for (const f of readdirSync(root)) { try { unlinkSync(join(root, f)); } catch { /* ignore */ } }
    try { rmdirSync(root); } catch { /* ignore */ }
});

describe('atomic save', () => {
    it('replaces the file with the new bytes and leaves no temporary file', async () => {
        const file = fresh('a.txt', 'old');
        const result = await writeFileAtomic(file, Buffer.from('new content'));
        expect(result.written).toBe(true);
        expect(readFileSync(file, 'utf8')).toBe('new content');
        expect(leftovers()).toEqual([]);
    });
    it('creates a file that does not exist yet', async () => {
        const file = join(root, 'created.txt');
        made.push(file);
        expect((await writeFileAtomic(file, Buffer.from('x'))).written).toBe(true);
        expect(readFileSync(file, 'utf8')).toBe('x');
    });
    it('keeps the original intact when the write fails half way', async () => {
        const file = fresh('b.bin', Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]));
        await expect(writeFileAtomic(file, Buffer.alloc(4096, 9), failing('EIO', 'write'))).rejects.toThrow();
        expect([...readFileSync(file)]).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
        expect(leftovers()).toEqual([]);
    });
    it('keeps the original intact when flushing or renaming fails', async () => {
        const file = fresh('c.txt', 'original');
        for (const on of ['sync', 'rename'] as const) {
            await expect(writeFileAtomic(file, Buffer.from('changed'), failing('EIO', on))).rejects.toThrow();
            expect(readFileSync(file, 'utf8')).toBe('original');
            expect(leftovers()).toEqual([]);
        }
    });
    it('gives a plain message for a full disk and says the edit is kept', async () => {
        const file = fresh('d.txt', 'original');
        for (const on of ['write', 'open'] as const) {
            const error = await writeFileAtomic(file, Buffer.from('changed'), failing('ENOSPC', on)).then(() => null, (e: unknown) => e);
            expect(error).toBeInstanceOf(SaveFailure);
            expect((error as SaveFailure).message).toMatch(/disk is full/);
            expect((error as SaveFailure).message).toMatch(/still open here/);
            expect((error as SaveFailure).message).not.toMatch(/ENOSPC|errno|EIO/);
            expect(readFileSync(file, 'utf8')).toBe('original');
        }
    });
    it('gives a plain message for a permission error', async () => {
        const file = fresh('e.txt', 'original');
        const error = await writeFileAtomic(file, Buffer.from('changed'), failing('EACCES', 'open')).then(() => null, (e: unknown) => e);
        expect((error as SaveFailure).message).toMatch(/read-only or you do not have permission/);
    });
    it('refuses a read-only file and writes nothing', async () => {
        const file = fresh('ro.txt', 'locked');
        chmodSync(file, 0o444);
        const before = statSync(file);
        const error = await writeFileAtomic(file, Buffer.from('changed')).then(() => null, (e: unknown) => e);
        expect(error).toBeInstanceOf(SaveFailure);
        expect((error as SaveFailure).message).toMatch(/read-only/);
        expect(readFileSync(file, 'utf8')).toBe('locked');
        expect(statSync(file).mtimeMs).toBe(before.mtimeMs);
        expect(leftovers()).toEqual([]);
        chmodSync(file, 0o644);
    });
    it('does not touch a file that already holds the same bytes', async () => {
        const file = fresh('same.txt', 'unchanged');
        const old = new Date('2020-01-01T00:00:00Z');
        utimesSync(file, old, old);
        const before = statSync(file);
        const result = await writeFileAtomic(file, Buffer.from('unchanged'));
        expect(result.written).toBe(false);
        expect(statSync(file).mtimeMs).toBe(before.mtimeMs);
        expect(statSync(file).ino).toBe(before.ino);
    });
    // Windows has no unix permission bits.
    it.skipIf(process.platform === 'win32')('keeps the permission bits of the original', async () => {
        const file = fresh('mode.sh', '#!/bin/sh\n');
        chmodSync(file, 0o755);
        await writeFileAtomic(file, Buffer.from('#!/bin/sh\necho hi\n'));
        expect(statSync(file).mode & 0o777).toBe(0o755);
    });
    it('writes through a symbolic link instead of replacing the link', async () => {
        const dir = join(root, 'real');
        mkdirSync(dir);
        const real = join(dir, 'target.txt');
        writeFileSync(real, 'one');
        const link = join(root, 'link.txt');
        symlinkSync(real, link);
        made.push(link, real);
        await writeFileAtomic(link, Buffer.from('two'));
        expect(readFileSync(real, 'utf8')).toBe('two');
        expect(statSync(link).isFile()).toBe(true);
        expect(readdirSync(root)).toContain('link.txt');
        unlinkSync(link);
        unlinkSync(real);
        rmdirSync(dir);
    });
    it('is byte exact for binary data with every byte value', async () => {
        const all = Buffer.from(Array.from({ length: 256 }, (_, i) => i));
        const file = fresh('all.bin', 'x');
        await writeFileAtomic(file, all);
        expect(readFileSync(file).equals(all)).toBe(true);
    });
});

describe('conflict detection and the save path in the source', () => {
    it('sees a changed size or modified time as a different file', () => {
        expect(sameStamp({ size: 5, mtime: 10 }, { size: 5, mtime: 10 })).toBe(true);
        expect(sameStamp({ size: 5, mtime: 10 }, { size: 6, mtime: 10 })).toBe(false);
        expect(sameStamp({ size: 5, mtime: 10 }, { size: 5, mtime: 11 })).toBe(false);
    });
    it('checks the disk before an in-place write and writes through the atomic writer', () => {
        const source = readFileSync(join(process.cwd(), 'src', 'viewerProvider.ts'), 'utf8');
        const body = source.slice(source.indexOf('private async writeFromWebview'));
        const stampAt = body.indexOf('confirmOverwriteNewer');
        const writeAt = body.indexOf('writeLocalOrRemote(target, bytes)');
        expect(stampAt).toBeGreaterThan(0);
        expect(writeAt).toBeGreaterThan(stampAt);
        expect(body.slice(0, body.indexOf('private async confirmLossySave'))).not.toMatch(/workspace\.fs\.writeFile/);
    });
});

describe('on editors without a global crypto (Node 16 and 18)', () => {
    it('still writes the file', async () => {
        const file = fresh('no-global-crypto.txt', 'old');
        vi.stubGlobal('crypto', undefined);
        try {
            const result = await writeFileAtomic(file, Buffer.from('new content'));
            expect(result.written).toBe(true);
        } finally {
            vi.unstubAllGlobals();
        }
        expect(readFileSync(file, 'utf8')).toBe('new content');
        expect(leftovers()).toEqual([]);
    });
});
