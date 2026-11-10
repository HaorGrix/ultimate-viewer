/* Pure logic for the archive formats read through a backend (7z, RAR, CAB, tarballs, zstd): limits, entry
 * normalisation, name sanitising, the zip-like adapter the archive tree viewer consumes, and the backend contract.
 * No DOM and no library is touched here, so Node tests load it directly. Loaded as a classic script
 * (window.UVArchiveCore) and through module.exports.
 *
 * Backend contract (implemented by archiveBackend.js on top of libarchive.js; replace the backend to replace the library):
 *   open(bytes: Uint8Array, hooks?: { onStatus(text) }) -> Promise<{ entries: RawEntry[], encrypted: boolean | null }>
 *   read(path: string) -> Promise<Uint8Array>      the whole entry; callers check the size against the limits first
 *   close() -> void                                 stops the worker and frees its memory; every pending call rejects
 *   RawEntry = { path: string, type: 'FILE' | 'DIR' | 'SYMBOLIC_LINK' | string, size: number }
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVArchiveCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MIB = 1024 * 1024;
    /** Every limit in one place. The tests and the documentation quote these. */
    const LIMITS = Object.freeze({
        /** Entries shown. More than this and the archive is refused. */
        maxEntries: 5000,
        /** Sum of the sizes the archive declares. A bigger sum is refused as a likely decompression bomb. */
        maxTotalBytes: 1024 * MIB,
        /** One entry read for a preview. Bigger entries are listed but not read. */
        maxEntryReadBytes: 32 * MIB,
        /** An entry opened as a nested archive. */
        maxNestedBytes: 64 * MIB,
        /** The archive file itself (it is copied into the worker's memory). */
        maxInputBytes: 200 * MIB,
        /** Decompressed size of a .zst file. */
        maxZstdBytes: 64 * MIB,
        /** Archives inside archives. */
        maxDepth: 3,
        /** Opening and listing. A hostile tarball can force minutes of decompression just to list. */
        openTimeoutMs: 30000,
        /** Reading one entry. */
        readTimeoutMs: 30000,
        maxNameChars: 1024,
    });

    /** Extensions the archive viewer opens (registered in package.json and registry). */
    const ARCHIVE_EXTENSIONS = Object.freeze([
        'zip', 'tar', 'gz', 'tgz', '7z', 'rar', 'cab', 'xz', 'txz', 'bz2', 'tbz2', 'tbz', 'zst', 'tzst',
        'jar', 'war', 'apk', 'vsix', 'whl', 'nupkg', 'xpi',
        'ear', 'aar', 'crx', 'cbz', 'kmz', 'ipa', 'appx', 'msix', 'aab', 'egg',
    ]);

    /** Content kinds (from UVFormats.sniff) the archive viewer opens. */
    const ARCHIVE_KINDS = Object.freeze(['zip', 'tar', 'gzip', '7z', 'rar', 'cab', 'xz', 'bzip2', 'zstd']);

    /** Kinds read through the libarchive backend. */
    const BACKEND_KINDS = Object.freeze(['7z', 'rar', 'cab', 'xz', 'bzip2']);

    class ArchiveError extends Error {
        /** @param {string} code too-many-entries, too-large, entry-too-large, encrypted, corrupt, unsupported, timeout, cancelled, too-deep, closed */
        constructor(code, message, options) {
            super(message, options);
            this.name = 'ArchiveError';
            this.code = code;
        }
    }

    // Matching control characters is the point of this pattern.
    // eslint-disable-next-line no-control-regex
    const CONTROL = /[\u0000-\u001f\u007f-\u009f‎‏‪-‮⁦-⁩]/g;

    /** Shows control and bidirectional-override characters as visible escapes, and caps the length. Output is text only. */
    function displayName(name) {
        const text = String(name).replace(CONTROL, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
        return text.length > LIMITS.maxNameChars ? text.slice(0, LIMITS.maxNameChars) + '...' : text;
    }

    /**
     * Strips leading "./" and trailing slashes from a stored name and reports whether the name could escape a
     * folder if anything ever extracted it. The viewer never extracts: the name is only shown and used as a lookup key.
     * @returns {{ path: string, unsafe: boolean }}
     */
    function cleanPath(raw) {
        let path = String(raw).replace(/\\/g, '/');
        const absolute = path.startsWith('/') || /^[a-z]:/i.test(path);
        while (path.startsWith('./')) path = path.slice(2);
        path = path.replace(/\/+/g, '/').replace(/\/$/, '');
        if (path === '.') path = '';
        const parts = path.split('/');
        const traversal = parts.includes('..');
        // eslint-disable-next-line no-control-regex
        const hidden = /[\u0000-\u001f\u007f]/.test(path);
        return { path, unsafe: absolute || traversal || hidden };
    }

    const extensionOf = (name) => String(name).split('/').pop().toLowerCase().split('.').slice(1).pop() || '';

    /** True when a name looks like an archive the viewer can open as a nested archive. */
    function isArchiveName(name) {
        return ARCHIVE_EXTENSIONS.includes(extensionOf(name));
    }

    /**
     * Turns the backend's raw list into the entries the tree shows: cleaned, de-duplicated, with missing parent
     * folders added, and the limits enforced.
     * @param {Array<{path: string, type: string, size: number}>} raw
     * @returns {{ entries: Array<{path: string, dir: boolean, symlink: boolean, size: number, unsafe: boolean, duplicate: boolean}>, totalBytes: number }}
     * @throws {ArchiveError} too-many-entries or too-large
     */
    function normaliseEntries(raw, limits) {
        const max = Object.assign({}, LIMITS, limits);
        if (!Array.isArray(raw)) throw new ArchiveError('corrupt', 'The archive list is not readable');
        if (raw.length > max.maxEntries) throw new ArchiveError('too-many-entries', `This archive has more than ${max.maxEntries} entries`);
        const seen = new Set();
        const entries = [];
        let totalBytes = 0;
        for (const item of raw) {
            if (!item || typeof item.path !== 'string') continue;
            const type = String(item.type || 'FILE');
            const dir = type === 'DIR';
            const { path, unsafe } = cleanPath(item.path);
            if (path === '') continue;
            const key = dir ? path + '/' : path;
            const size = dir ? 0 : Math.max(0, Number(item.size) || 0);
            totalBytes += size;
            if (totalBytes > max.maxTotalBytes) {
                throw new ArchiveError('too-large', `This archive expands to more than ${Math.round(max.maxTotalBytes / MIB)} MB and is too big to open here`);
            }
            const duplicate = seen.has(key);
            seen.add(key);
            entries.push({ path: duplicate ? `${key} (duplicate ${entries.length})` : key, source: item.path, dir, symlink: type === 'SYMBOLIC_LINK', special: !dir && type !== 'FILE' && type !== 'SYMBOLIC_LINK', size, unsafe, duplicate });
        }
        // Folders that are only implied by file paths get a row too, so the tree is complete.
        const have = new Set(entries.filter((e) => e.dir).map((e) => e.path));
        const added = [];
        for (const entry of entries) {
            if (entry.unsafe) continue;
            const parts = entry.path.replace(/\/$/, '').split('/');
            for (let i = 1; i < parts.length; i++) {
                const folder = parts.slice(0, i).join('/') + '/';
                if (!have.has(folder)) {
                    have.add(folder);
                    added.push({ path: folder, source: folder, dir: true, symlink: false, special: false, size: 0, unsafe: false, duplicate: false });
                }
            }
        }
        const all = entries.concat(added);
        if (all.length > max.maxEntries) throw new ArchiveError('too-many-entries', `This archive has more than ${max.maxEntries} entries`);
        return { entries: all, totalBytes };
    }

    /** Maps a library error text to a plain-language ArchiveError. */
    function describeBackendError(error, encrypted) {
        if (error instanceof ArchiveError) return error;
        const text = String((error && error.message) || error || '');
        if (/encrypt|passphrase|password/i.test(text)) {
            return new ArchiveError('encrypted', 'This archive is encrypted. Passwords are not supported in this version.', { cause: error });
        }
        if (/unrecognized archive format|unrecognised|not.*archive/i.test(text)) {
            return new ArchiveError('unsupported', 'This file is not an archive the viewer can list (a single compressed file is not a tar archive).', { cause: error });
        }
        if (encrypted !== false && /block header|truncated|read error/i.test(text)) {
            return new ArchiveError('corrupt', 'This item could not be read. The archive may be encrypted (passwords are not supported) or damaged.', { cause: error });
        }
        if (/unsupported|not supported/i.test(text)) {
            return new ArchiveError('unsupported', 'This archive uses a feature the viewer does not support.', { cause: error });
        }
        return new ArchiveError('corrupt', 'This archive is damaged or incomplete.', { cause: error });
    }

    /**
     * Wraps one backend call: rejects on timeout or when `cancelled` settles, and calls onStop first so the worker is
     * terminated. A call that never answers (a library that hangs on hostile input) cannot keep the page waiting.
     * @param {Promise<T>} promise
     * @param {{ ms: number, onStop: () => void, cancelled?: Promise<never>, setTimer?: Function, clearTimer?: Function }} options
     * @template T
     */
    function withDeadline(promise, options) {
        const setTimer = options.setTimer || setTimeout;
        const clearTimer = options.clearTimer || clearTimeout;
        let timer;
        const timeout = new Promise((resolve, reject) => {
            timer = setTimer(() => {
                options.onStop();
                reject(new ArchiveError('timeout', 'Reading this archive took too long, so it was stopped. It may be a decompression bomb.'));
            }, options.ms);
        });
        const racers = [promise, timeout];
        if (options.cancelled) racers.push(options.cancelled);
        return Promise.race(racers).finally(() => clearTimer(timer));
    }

    const emptyBytes = () => new Uint8Array(0);

    /**
     * Presents backend entries through the zip-like interface the tree viewer uses:
     * `{ files: { key: { dir, size, date, symlink, unsafe, special, duplicate, uvRead(maxBytes, mode), async(type) } } }`.
     * The object has no prototype, so a stored name such as "__proto__" is only a key.
     * @param {Array} entries result of normaliseEntries().entries
     * @param {{ read: (path: string) => Promise<Uint8Array> }} backend
     */
    function toZipLike(entries, backend, limits) {
        const max = Object.assign({}, LIMITS, limits);
        const files = Object.create(null);
        for (const entry of entries) {
            const readable = !entry.dir && !entry.symlink && !entry.special && !entry.duplicate;
            const load = async (cap) => {
                if (!readable) return emptyBytes();
                if (entry.size > cap) {
                    throw new ArchiveError('entry-too-large', `This item is ${formatSize(entry.size)}, over the ${formatSize(cap)} limit for opening items inside an archive`);
                }
                return backend.read(entry.source);
            };
            files[entry.path] = {
                dir: entry.dir,
                size: entry.size,
                date: null,
                symlink: entry.symlink,
                special: entry.special,
                unsafe: entry.unsafe,
                duplicate: entry.duplicate,
                /** Reads the entry under the cap. mode 'prefix' returns at most maxBytes and says whether it cut. */
                async uvRead(maxBytes, mode) {
                    const bytes = await load(Math.min(max.maxEntryReadBytes, mode === 'prefix' ? max.maxEntryReadBytes : maxBytes));
                    if (mode === 'prefix') return { bytes: bytes.subarray(0, maxBytes), truncated: bytes.length > maxBytes };
                    if (bytes.length > maxBytes) throw new ArchiveError('entry-too-large', 'An item inside this archive is too large to read');
                    return bytes;
                },
                async async(type) {
                    const bytes = await load(max.maxEntryReadBytes);
                    return type === 'uint8array' ? bytes : new TextDecoder().decode(bytes);
                },
            };
        }
        return { files };
    }

    /**
     * Decompresses a zstd file with fzstd, in slices, and stops the moment the output passes maxBytes.
     * @param {{ Decompress: new (ondata: (chunk: Uint8Array, final: boolean) => void) => { push(chunk: Uint8Array, final?: boolean): void } }} fzstd
     * @param {Uint8Array} bytes
     * @param {{ maxBytes?: number, slice?: number, yieldNow?: () => Promise<void>, onProgress?: (fraction: number) => void, isCancelled?: () => boolean }} [options]
     * @returns {Promise<Uint8Array>}
     * @throws {ArchiveError} too-large, corrupt or cancelled
     */
    async function decompressZstd(fzstd, bytes, options) {
        const opts = options || {};
        const maxBytes = opts.maxBytes || LIMITS.maxZstdBytes;
        const slice = opts.slice || 16 * 1024;
        const yieldNow = opts.yieldNow || (() => new Promise((resolve) => setTimeout(resolve, 0)));
        const chunks = [];
        let total = 0;
        const stream = new fzstd.Decompress((chunk) => {
            total += chunk.length;
            if (total > maxBytes) throw new ArchiveError('too-large', `This file expands to more than ${Math.round(maxBytes / MIB)} MB and is too big to open here`);
            chunks.push(chunk);
        });
        try {
            for (let at = 0; at < bytes.length; at += slice) {
                if (opts.isCancelled && opts.isCancelled()) throw new ArchiveError('cancelled', 'Reading the archive was cancelled.');
                const end = Math.min(at + slice, bytes.length);
                stream.push(bytes.subarray(at, end), end === bytes.length);
                if (opts.onProgress) opts.onProgress(end / bytes.length);
                await yieldNow();
            }
        } catch (error) {
            if (error instanceof ArchiveError) throw error;
            throw new ArchiveError('corrupt', 'This zstd file is damaged or incomplete.', { cause: error });
        }
        const out = new Uint8Array(total);
        let offset = 0;
        for (const chunk of chunks) {
            out.set(chunk, offset);
            offset += chunk.length;
        }
        return out;
    }

    /** Builds the worker script: the shim for older editors first, then the vendored worker with its wasm location fixed. */
    const WASM_LOCATION = 'new URL("libarchive.wasm",import.meta.url).href';
    function buildWorkerSource(shimText, workerText, wasmUrl) {
        if (!workerText.includes(WASM_LOCATION)) {
            throw new ArchiveError('unsupported', 'The bundled archive worker is not the version this viewer was built for');
        }
        return shimText + '\n' + workerText.split(WASM_LOCATION).join(JSON.stringify(String(wasmUrl)));
    }

    /** Human size for the tree: 1.4 MB. */
    function formatSize(bytes) {
        if (!Number.isFinite(bytes) || bytes < 0) return '';
        if (bytes < 1024) return bytes + ' B';
        const units = ['KB', 'MB', 'GB', 'TB'];
        let value = bytes / 1024;
        let unit = 0;
        while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit++; }
        return (value >= 10 ? Math.round(value) : Math.round(value * 10) / 10) + ' ' + units[unit];
    }

    return {
        LIMITS, ARCHIVE_EXTENSIONS, ARCHIVE_KINDS, BACKEND_KINDS, ArchiveError,
        displayName, cleanPath, isArchiveName, normaliseEntries, describeBackendError, withDeadline,
        toZipLike, decompressZstd, buildWorkerSource, formatSize, WASM_LOCATION,
    };
});
