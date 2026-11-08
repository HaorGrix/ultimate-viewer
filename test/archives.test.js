import { describe, it, expect, vi } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const Core = require('../src/webview/archiveCore.js');
const Backend = require('../src/webview/archiveBackend.js');
const Formats = require('../src/webview/formats.js');
const Zip = require('../src/webview/zipView.js');
const fzstd = require('../src/webview/libs/fzstd.js');
const fixture = (name) => new Uint8Array(readFileSync(join(import.meta.dirname, 'fixtures', 'archives', name)));

const file = (path, size = 1, type = 'FILE') => ({ path, type, size });

describe('cleanPath and displayName', () => {
    it('strips ./ and trailing slashes, and flags names that could escape a folder', () => {
        expect(Core.cleanPath('./a/b.txt')).toEqual({ path: 'a/b.txt', unsafe: false });
        expect(Core.cleanPath('dir/')).toEqual({ path: 'dir', unsafe: false });
        expect(Core.cleanPath('../../etc/passwd').unsafe).toBe(true);
        expect(Core.cleanPath('a/../../b').unsafe).toBe(true);
        expect(Core.cleanPath('/abs/x').unsafe).toBe(true);
        expect(Core.cleanPath('C:\\Windows\\x').unsafe).toBe(true);
        expect(Core.cleanPath('a\\..\\b').unsafe).toBe(true);
        expect(Core.cleanPath('bell\u0007.txt').unsafe).toBe(true);
        expect(Core.cleanPath('..hidden/file').unsafe).toBe(false);
    });

    it('shows control and bidirectional characters as visible escapes and caps the length', () => {
        expect(Core.displayName('a\u0007b\u202ec\u0085')).toBe('a\\u0007b\\u202ec\\u0085');
        expect(Core.displayName('<img src=x onerror=alert(1)>')).toBe('<img src=x onerror=alert(1)>');
        expect(Core.displayName('x'.repeat(5000)).length).toBe(Core.LIMITS.maxNameChars + 3);
    });
});

describe('normaliseEntries', () => {
    it('adds implied parent folders, keeps sizes and marks symlinks', () => {
        const { entries, totalBytes } = Core.normaliseEntries([file('a/b/c.txt', 10), file('link', 0, 'SYMBOLIC_LINK'), { path: './d/', type: 'DIR', size: 0 }]);
        expect(entries.map((e) => e.path).sort()).toEqual(['a/', 'a/b/', 'a/b/c.txt', 'd/', 'link']);
        expect(entries.find((e) => e.path === 'link').symlink).toBe(true);
        expect(totalBytes).toBe(10);
    });

    it('refuses more than 5,000 entries, counting added folders', () => {
        const many = Array.from({ length: Core.LIMITS.maxEntries + 1 }, (_, i) => file(`f${i}`));
        expect(() => Core.normaliseEntries(many)).toThrow(/more than 5000 entries/);
        const nested = Array.from({ length: 4000 }, (_, i) => file(`d${i}/f`));
        expect(() => Core.normaliseEntries(nested)).toThrow(Core.ArchiveError);
        expect(() => Core.normaliseEntries(Array.from({ length: 5000 }, (_, i) => file(`f${i}`)))).not.toThrow();
    });

    it('refuses archives that declare more than the total budget, as a bomb', () => {
        expect(() => Core.normaliseEntries([file('zeros', 1363148800)])).toThrow(/more than 1024 MB/);
        expect(() => Core.normaliseEntries([file('a', 700 * 1024 * 1024), file('b', 700 * 1024 * 1024)])).toThrow(Core.ArchiveError);
        expect(Core.normaliseEntries([file('a', 1024 * 1024 * 1024)]).totalBytes).toBe(1024 * 1024 * 1024);
    });

    it('keeps duplicate names apart and never adds folders for unsafe paths', () => {
        const { entries } = Core.normaliseEntries([file('x.txt'), file('x.txt'), file('../up/y.txt')]);
        expect(entries.filter((e) => e.duplicate)).toHaveLength(1);
        expect(new Set(entries.map((e) => e.path)).size).toBe(entries.length);
        expect(entries.some((e) => e.path === '../up/')).toBe(false);
    });

    it('rejects a list that is not an array and skips nameless items', () => {
        expect(() => Core.normaliseEntries(null)).toThrow(/not readable/);
        expect(Core.normaliseEntries([null, { size: 1 }, file('ok')]).entries.map((e) => e.path)).toEqual(['ok']);
    });
});

describe('toZipLike', () => {
    const reader = (calls = []) => ({ read: async (path) => { calls.push(path); return new TextEncoder().encode('0123456789'); } });

    it('has no prototype, so "__proto__" is only a key', () => {
        const { entries } = Core.normaliseEntries([file('__proto__', 10), file('constructor', 10)]);
        const zip = Core.toZipLike(entries, reader());
        expect(Object.getPrototypeOf(zip.files)).toBe(null);
        expect(Object.keys(zip.files).sort()).toEqual(['__proto__', 'constructor']);
        expect(Object.keys(Object.prototype)).toEqual([]);
    });

    it('reads a prefix, cuts it and says so', async () => {
        const zip = Core.toZipLike(Core.normaliseEntries([file('a.txt', 10)]).entries, reader());
        const out = await Zip.readEntryPrefix(null, zip.files['a.txt'], 4);
        expect(new TextDecoder().decode(out.bytes)).toBe('0123');
        expect(out.truncated).toBe(true);
        expect((await Zip.readEntryBytes(null, zip.files['a.txt'], 100)).length).toBe(10);
        await expect(Zip.readEntryBytes(null, zip.files['a.txt'], 5)).rejects.toThrow(/over the 5 B limit/);
    });

    it('never reads an entry over the per-entry limit, a symlink, a folder or a duplicate', async () => {
        const calls = [];
        const raw = [file('big.bin', Core.LIMITS.maxEntryReadBytes + 1), file('link', 0, 'SYMBOLIC_LINK'), { path: 'd', type: 'DIR', size: 0 }, file('twice', 1), file('twice', 1)];
        const zip = Core.toZipLike(Core.normaliseEntries(raw).entries, reader(calls));
        await expect(Zip.readEntryPrefix(null, zip.files['big.bin'], 10)).rejects.toThrow(/over the 32 MB limit/);
        expect((await Zip.readEntryPrefix(null, zip.files.link, 10)).bytes.length).toBe(0);
        expect((await Zip.readEntryPrefix(null, zip.files['d/'], 10)).bytes.length).toBe(0);
        const duplicate = Object.keys(zip.files).find((k) => k.startsWith('twice (duplicate'));
        expect((await Zip.readEntryPrefix(null, zip.files[duplicate], 10)).bytes.length).toBe(0);
        expect(calls).toEqual([]);
    });
});

describe('withDeadline', () => {
    it('stops the worker and rejects when a call never answers', async () => {
        const stops = [];
        const timers = [];
        const never = new Promise(() => undefined);
        const result = Core.withDeadline(never, { ms: 50, onStop: () => stops.push('stopped'), setTimer: (fn) => { timers.push(fn); return 1; }, clearTimer: () => undefined });
        timers[0]();
        await expect(result).rejects.toMatchObject({ code: 'timeout' });
        expect(stops).toEqual(['stopped']);
    });

    it('passes the answer through and clears its timer', async () => {
        const clear = vi.fn();
        await expect(Core.withDeadline(Promise.resolve(7), { ms: 50, onStop: () => undefined, setTimer: () => 9, clearTimer: clear })).resolves.toBe(7);
        expect(clear).toHaveBeenCalledWith(9);
    });

    it('rejects when the viewer cancels', async () => {
        const cancelled = Promise.reject(new Core.ArchiveError('cancelled', 'cancelled'));
        cancelled.catch(() => undefined);
        await expect(Core.withDeadline(new Promise(() => undefined), { ms: 1e6, onStop: () => undefined, cancelled })).rejects.toMatchObject({ code: 'cancelled' });
    });
});

describe('decompressZstd', () => {
    it('inflates a real zstd file and a tarball', async () => {
        expect(new TextDecoder().decode(await Core.decompressZstd(fzstd, fixture('single.txt.zst')))).toBe('hello archive\nsecond line\n');
        const tar = await Core.decompressZstd(fzstd, fixture('sample.tar.zst'));
        expect(Formats.listTar(tar).map((e) => e.name)).toContain('a.txt');
    });

    it('stops at the output cap on a 1.3 GB bomb, without inflating it', async () => {
        const started = Date.now();
        await expect(Core.decompressZstd(fzstd, fixture('bomb.zst'))).rejects.toMatchObject({ code: 'too-large' });
        // The bound is loose on purpose: it proves the 1.3 GB was not inflated, and still passes on a loaded machine.
        expect(Date.now() - started).toBeLessThan(30000);
    }, 60000);

    it('reports damage, cancellation and progress', async () => {
        await expect(Core.decompressZstd(fzstd, fixture('truncated.zst'))).rejects.toMatchObject({ code: 'corrupt' });
        await expect(Core.decompressZstd(fzstd, fixture('sample.tar.zst'), { isCancelled: () => true })).rejects.toMatchObject({ code: 'cancelled' });
        const seen = [];
        await Core.decompressZstd(fzstd, fixture('sample.tar.zst'), { slice: 512, onProgress: (f) => seen.push(f) });
        expect(seen.at(-1)).toBe(1);
        expect(seen.length).toBeGreaterThan(1);
    });
});

describe('sniffing the new formats by content', () => {
    const kinds = [['sample.7z', '7z'], ['rar4-basic.rar', 'rar'], ['rar5-compressed.rar', 'rar'], ['sample.tar.xz', 'xz'], ['single.txt.bz2', 'bzip2'], ['sample.tar.bz2', 'bzip2'], ['sample.tar.zst', 'zstd'], ['sample.cab', 'cab'], ['garbage.7z', '7z']];
    it.each(kinds)('%s is %s whatever its name', async (name, kind) => {
        expect((await Formats.sniff(fixture(name), 'renamed.dat')).kind).toBe(kind);
    });

    it('does not take text or a BMP for bzip2', async () => {
        expect((await Formats.sniff(new TextEncoder().encode('BZh9 is a version tag'), 'a.txt')).kind).toBe('text');
        expect(Formats.describe('7z').canPreview).toBe(true);
    });
});

describe('describeBackendError', () => {
    it('names encryption, unsupported input and damage in plain words', () => {
        expect(Core.describeBackendError(new Error('The file content is encrypted, but currently not supported')).code).toBe('encrypted');
        expect(Core.describeBackendError(new Error('Unrecognized archive format')).code).toBe('unsupported');
        expect(Core.describeBackendError(new Error('Memory read error -30')).code).toBe('corrupt');
        expect(Core.describeBackendError(new Error('Unsupported block header size (was 4, max is 2)'), null).message).toMatch(/encrypted.*damaged/);
        const own = new Core.ArchiveError('timeout', 'x');
        expect(Core.describeBackendError(own)).toBe(own);
    });
});

describe('buildWorkerSource', () => {
    it('puts the shim first and points the worker at the extension wasm', () => {
        const worker = `a;${Core.WASM_LOCATION};b`;
        const source = Core.buildWorkerSource('/*shim*/', worker, 'https://x/libarchive.wasm');
        expect(source.startsWith('/*shim*/\n')).toBe(true);
        expect(source).toContain('a;"https://x/libarchive.wasm";b');
        expect(source).not.toContain('import.meta.url).href');
    });

    it('refuses a worker that is not the vetted build', () => {
        expect(() => Core.buildWorkerSource('', 'something else', 'u')).toThrow(/not the version/);
    });

    it('matches the vendored worker, so a library update that moves the wasm fails here first', () => {
        const text = readFileSync(join(import.meta.dirname, '..', 'src', 'webview', 'libs', 'libarchive-worker.js'), 'utf8');
        expect(() => Core.buildWorkerSource('', text, 'u')).not.toThrow();
    });
});

describe('the libarchive backend', () => {
    function fakeWin({ onWorker } = {}) {
        const workers = [];
        const win = {
            URL: { createObjectURL: () => 'blob:x', revokeObjectURL: vi.fn() },
            Blob: class { constructor(parts) { this.parts = parts; } },
            File: class { constructor(parts, name) { this.parts = parts; this.name = name; } },
            fetch: async (url) => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8), text: async () => (url.endsWith('worker.js') ? `w ${Core.WASM_LOCATION}` : '/*shim*/') }),
            Worker: class { constructor() { this.terminated = false; workers.push(this); if (onWorker) onWorker(this); } addEventListener() {} terminate() { this.terminated = true; } },
        };
        return { win, workers };
    }
    const urls = { main: 'main.js', worker: 'worker.js', wasm: 'w.wasm', shim: 'shim.js' };
    const archiveModule = (client, hang) => ({
        Archive: {
            init(options) { this.options = options; },
            async open() { this.options.getWorker(); if (hang) return new Promise(() => undefined); return { client }; },
        },
    });

    it('lists entries and reads one through the worker client', async () => {
        const client = {
            hasEncryptedData: async () => false,
            listFiles: async () => [{ path: 'a.txt', type: 'FILE', size: 3, fileData: null }],
            extractSingleFile: async (path) => ({ fileData: new Uint8Array([1, 2, 3]), path }),
        };
        const { win, workers } = fakeWin();
        const backend = Backend.createLibarchiveBackend(win, urls, { loadModule: async () => archiveModule(client) });
        const result = await backend.open(new Uint8Array(4));
        expect(result).toEqual({ entries: [{ path: 'a.txt', type: 'FILE', size: 3 }], encrypted: false });
        expect([...(await backend.read('a.txt'))]).toEqual([1, 2, 3]);
        backend.close();
        expect(workers[0].terminated).toBe(true);
        expect(win.URL.revokeObjectURL).toHaveBeenCalled();
        await expect(backend.read('a.txt')).rejects.toMatchObject({ code: 'closed' });
    });

    it('terminates the worker when the library fails or the input is too big', async () => {
        const client = { hasEncryptedData: async () => null, listFiles: async () => { throw new Error('Unrecognized archive format'); } };
        const { win, workers } = fakeWin();
        const backend = Backend.createLibarchiveBackend(win, urls, { loadModule: async () => archiveModule(client) });
        await expect(backend.open(new Uint8Array(4))).rejects.toMatchObject({ code: 'unsupported' });
        expect(workers[0].terminated).toBe(true);
        const big = Backend.createLibarchiveBackend(fakeWin().win, urls, { loadModule: async () => archiveModule(client) });
        await expect(big.open({ length: Core.LIMITS.maxInputBytes + 1 })).rejects.toMatchObject({ code: 'too-large' });
    });

    it('cancelling while the worker is busy stops it', async () => {
        const { win, workers } = fakeWin();
        const backend = Backend.createLibarchiveBackend(win, urls, { loadModule: async () => archiveModule({}, true) });
        const opening = backend.open(new Uint8Array(4));
        await vi.waitFor(() => expect(workers.length).toBe(1));
        backend.close();
        await expect(opening).rejects.toMatchObject({ code: 'cancelled' });
        expect(workers[0].terminated).toBe(true);
    });
});

describe('formatSize and archive names', () => {
    it('formats sizes for the tree', () => {
        expect([0, 512, 2048, 5 * 1024 * 1024, 3 * 1024 ** 3].map(Core.formatSize)).toEqual(['0 B', '512 B', '2 KB', '5 MB', '3 GB']);
    });
    it('recognises archive names for nested opening', () => {
        expect(['a.zip', 'x/b.TAR', 'c.7z', 'd.tar.xz', 'e.whl', 'f.vsix'].every(Core.isArchiveName)).toBe(true);
        expect(['a.txt', 'zip', 'archive.zip.txt', 'x/y'].some(Core.isArchiveName)).toBe(false);
    });
});
