/* Archive repack and single-file decompression for the pack converter. Pure logic over bytes, no DOM, no network.
 *
 * Reads zip-like files (JSZip), tar, tgz, gzip, zstd and, through the archive viewer's libarchive backend, 7z, RAR, CAB, xz
 * and bzip2, then writes zip, tar or tgz. Every entry name is cleaned: names with "..", an absolute path, a drive letter or
 * control characters are dropped with a warning, and so are links and devices. The limits are the archive viewer's
 * (UVArchiveCore.LIMITS) except the total unpacked size, which is lower because the result is built in memory.
 *
 * Libraries are looked up when a conversion runs (JSZip, fflate, fzstd, the archive backend), so the file can load before
 * them; tests pass them in with configure(). Classic script (window.UVPackArchive) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./packTar.js'), require('../../archiveCore.js'));
    else root.UVPackArchive = factory(root.UVPackTar, root.UVArchiveCore);
})(typeof self !== 'undefined' ? self : this, function (Tar, Core) {
    'use strict';

    const win = typeof self !== 'undefined' ? self : undefined;
    const MIB = 1024 * 1024;
    /** Total unpacked size of one repack. The viewer allows 1 GiB for browsing; a repack holds everything in memory. */
    const MAX_TOTAL_BYTES = 256 * MIB;
    const ZIP_EXTENSIONS = ['zip', 'jar', 'war', 'apk', 'vsix', 'whl', 'nupkg', 'xpi', 'ear', 'aar', 'cbz', 'kmz', 'ipa', 'appx', 'msix', 'aab', 'egg'];
    const REPACK_SOURCES = ZIP_EXTENSIONS.concat(['tar', 'tgz', '7z', 'rar', 'cab', 'txz', 'tbz2', 'tbz', 'tzst', 'gz', 'xz', 'bz2', 'zst']);
    const SINGLE_SOURCES = ['gz', 'bz2', 'xz', 'zst', 'lzma', 'deflate'];

    class PackError extends Error { constructor(message, code) { super(message); this.name = 'PackError'; this.code = code || 'invalid'; } }
    const fail = (message, code) => { throw new PackError(message, code); };

    const env = {};
    /** Supplies libraries and the backend factory (tests; the page uses its globals). */
    function configure(libs) { Object.assign(env, libs); }
    const need = (name, message) => {
        const lib = env[name] || (win && win[name]);
        if (!lib) fail(message, 'unsupported');
        return lib;
    };

    function limitsFrom(options) {
        const base = Core.LIMITS;
        return Object.assign({ maxEntries: base.maxEntries, maxTotalBytes: MAX_TOTAL_BYTES, maxInputBytes: base.maxInputBytes, maxNameChars: base.maxNameChars, openTimeoutMs: base.openTimeoutMs }, options && options.limits);
    }

    // ---- names -----------------------------------------------------------------------------------------------------------

    // Matching control and bidirectional-override characters is the point of this pattern.
    // eslint-disable-next-line no-control-regex
    const BAD_CHARS = /[\u0000-\u001f\u007f-\u009f‎‏‪-‮⁦-⁩]/;

    /** A name safe to write into the output, or null with the reason it was refused. */
    function cleanName(raw, maxChars) {
        let name = String(raw).replace(/\\/g, '/');
        if (BAD_CHARS.test(name)) return { name: null, reason: 'control characters' };
        if (name.startsWith('/') || /^[a-zA-Z]:/.test(name)) return { name: null, reason: 'an absolute path' };
        while (name.startsWith('./')) name = name.slice(2);
        name = name.replace(/\/+/g, '/');
        const dir = name.endsWith('/');
        const parts = name.split('/').filter((p) => p !== '' && p !== '.');
        if (parts.includes('..')) return { name: null, reason: 'a ".." folder' };
        name = parts.join('/');
        if (name === '') return { name: null, reason: 'an empty name' };
        if (name.length > maxChars) return { name: null, reason: 'a name over ' + maxChars + ' characters' };
        return { name: dir ? name + '/' : name, reason: '' };
    }

    // ---- kinds -----------------------------------------------------------------------------------------------------------

    const startsWith = (b, sig, at) => sig.every((v, i) => b[(at || 0) + i] === v);

    /** The container kind from the first bytes: zip, gzip, zstd, xz, bzip2, 7z, rar, cab, tar, zlib or unknown. */
    function detectKind(bytes, ext) {
        if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) || startsWith(bytes, [0x50, 0x4b, 0x05, 0x06])) return 'zip';
        if (startsWith(bytes, [0x1f, 0x8b])) return 'gzip';
        if (startsWith(bytes, [0x28, 0xb5, 0x2f, 0xfd])) return 'zstd';
        if (startsWith(bytes, [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00])) return 'xz';
        if (startsWith(bytes, [0x42, 0x5a, 0x68])) return 'bzip2';
        if (startsWith(bytes, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])) return '7z';
        if (startsWith(bytes, [0x52, 0x61, 0x72, 0x21])) return 'rar';
        if (startsWith(bytes, [0x4d, 0x53, 0x43, 0x46])) return 'cab';
        if (Tar.looksLikeTar(bytes)) return 'tar';
        if (ext === 'lzma') return 'lzma';
        if (ext === 'deflate' || ext === 'zz') return 'deflate';
        return 'unknown';
    }

    // ---- compression -----------------------------------------------------------------------------------------------------

    function loadFflate() {
        if (env.fflate || (win && win.fflate)) return Promise.resolve(env.fflate || win.fflate);
        if (!win || !win.document) return Promise.reject(new PackError('The compression library is not available.', 'unsupported'));
        return new Promise((resolve, reject) => {
            const s = win.document.createElement('script');
            s.src = new win.URL((win.__uvLibBase || 'libs/') + 'fflate.min.js', win.location.href).href;
            s.onload = () => resolve(win.fflate);
            s.onerror = () => reject(new PackError('The compression library could not be loaded.', 'unsupported'));
            win.document.head.appendChild(s);
        });
    }

    /** Runs an fflate streaming decoder with an output cap; a hostile stream stops the moment it passes the cap. */
    function capped(Stream, bytes, maxBytes, whole) {
        const chunks = [];
        let total = 0;
        const stream = new Stream((chunk) => {
            total += chunk.length;
            if (total > maxBytes) throw new PackError('This file expands to more than ' + Math.round(maxBytes / MIB) + ' MB and is too big to convert here.', 'too-large');
            chunks.push(chunk);
        });
        try {
            stream.push(bytes, true);
        } catch (error) {
            if (error instanceof PackError) throw error;
            throw new PackError('The compressed data is damaged or incomplete.', 'corrupt');
        }
        const out = new Uint8Array(total);
        let at = 0;
        for (const chunk of chunks) { out.set(chunk, at); at += chunk.length; }
        // The stream reader accepts data that stops early. The whole-buffer reader refuses it, so a cut-off file is reported instead of saved short.
        if (whole && total <= 64 * MIB) {
            try { whole(bytes); } catch { throw new PackError('The compressed data is incomplete or damaged: the file is cut off before its end.', 'corrupt'); }
        }
        return out;
    }

    async function gunzip(bytes, maxBytes) {
        const fflate = await loadFflate();
        return capped(fflate.Gunzip, bytes, maxBytes, fflate.gunzipSync);
    }

    async function gzip(bytes) {
        const fflate = await loadFflate();
        return fflate.gzipSync(bytes, { level: 6, mtime: 0 });
    }

    async function inflateRaw(bytes, maxBytes) {
        const fflate = await loadFflate();
        const zlib = bytes.length >= 2 && (bytes[0] & 0x0f) === 8 && ((bytes[0] << 8) | bytes[1]) % 31 === 0;
        return capped(zlib ? fflate.Unzlib : fflate.Inflate, bytes, maxBytes, zlib ? fflate.unzlibSync : fflate.inflateSync);
    }

    async function unzstd(bytes, maxBytes) {
        const fzstd = need('fzstd', 'The zstd reader is not available in this editor.');
        try {
            return await Core.decompressZstd(fzstd, bytes, { maxBytes, yieldNow: () => Promise.resolve() });
        } catch (error) {
            throw new PackError(error && error.message ? error.message : 'The zstd data is damaged.', error && error.code === 'too-large' ? 'too-large' : 'corrupt');
        }
    }

    // ---- backend (7z, RAR, CAB, xz, bzip2) ---------------------------------------------------------------------------------

    function openBackend() {
        if (env.openBackend) return env.openBackend();
        const urls = win && win.__archiveLib;
        if (!win || !win.UVArchiveBackend || !urls || !urls.main || !urls.worker || !urls.wasm || !urls.shim) fail('7-Zip, RAR, CAB, xz and bzip2 files cannot be read in this editor.', 'unsupported');
        const absolute = (url) => new win.URL(url, win.location.href).href;
        return win.UVArchiveBackend.createLibarchiveBackend(win, { main: absolute(urls.main), worker: absolute(urls.worker), wasm: absolute(urls.wasm), shim: absolute(urls.shim) });
    }

    /** Opens bytes through the backend. Returns { entries (raw), read(path), close() }. */
    async function viaBackend(bytes) {
        const backend = openBackend();
        try {
            const opened = await backend.open(bytes, {});
            if (opened.encrypted) fail('This archive is encrypted. Passwords are not supported.', 'encrypted');
            return { raw: opened.entries, read: (path) => backend.read(path), close: () => backend.close() };
        } catch (error) {
            backend.close();
            if (error instanceof PackError) throw error;
            throw new PackError(error && error.message ? error.message : 'The archive could not be read.', error && error.code === 'too-large' ? 'too-large' : 'corrupt');
        }
    }

    // ---- reading ---------------------------------------------------------------------------------------------------------

    /**
     * Reads any supported container into a flat list. Returns { entries, single, close } where entries are
     * { name, type: 'file' | 'dir' | 'link' | 'special', size, mtime, read(): Promise<Uint8Array> }. For a single compressed
     * file that is not a tar, entries is empty and single holds the decompressed bytes.
     */
    async function open(ext, bytes, options, depth) {
        const limits = limitsFrom(options);
        if (!(bytes instanceof Uint8Array) || bytes.length === 0) fail('The file is empty.');
        if (bytes.length > limits.maxInputBytes) fail('The file is larger than the conversion limit.', 'too-large');
        if ((depth || 0) > 1) fail('The file is compressed more than once. Convert the inner file first.');
        const kind = detectKind(bytes, ext);
        const maxOut = limits.maxTotalBytes;
        if (kind === 'zip') return openZip(bytes, limits);
        if (kind === 'tar') return openTar(bytes, limits);
        if (kind === 'gzip' || kind === 'zstd' || kind === 'deflate') {
            const inner = kind === 'gzip' ? await gunzip(bytes, maxOut) : kind === 'zstd' ? await unzstd(bytes, maxOut) : await inflateRaw(bytes, maxOut);
            return Tar.looksLikeTar(inner) ? openTar(inner, limits) : { entries: [], single: inner, close() {} };
        }
        if (kind === '7z' || kind === 'rar' || kind === 'cab' || kind === 'xz' || kind === 'bzip2' || kind === 'lzma') return openBacked(bytes, limits);
        return fail('This file is not a zip, tar or compressed archive that FileGrix can read.', 'unsupported');
    }

    async function openZip(bytes, limits) {
        const JSZip = need('JSZip', 'The zip reader is not available in this editor.');
        let zip;
        try { zip = await JSZip.loadAsync(bytes); } catch { fail('This zip file is damaged or not readable.', 'corrupt'); }
        const names = Object.keys(zip.files);
        if (names.length > limits.maxEntries) fail('This archive has more than ' + limits.maxEntries + ' entries.', 'too-many-entries');
        let declared = 0;
        const entries = names.map((name) => {
            const file = zip.files[name];
            const size = file.dir ? 0 : Math.max(0, Number(file._data && file._data.uncompressedSize) || 0);
            declared += size;
            if (declared > limits.maxTotalBytes) fail('This archive expands to more than ' + Math.round(limits.maxTotalBytes / MIB) + ' MB and is too big to convert here.', 'too-large');
            const unix = file.unixPermissions;
            const symlink = typeof unix === 'number' && (unix & 0xf000) === 0xa000;
            return { name, type: file.dir ? 'dir' : symlink ? 'link' : 'file', size, mtime: file.date instanceof Date ? Math.floor(file.date.getTime() / 1000) : 0, read: () => file.async('uint8array') };
        });
        return { entries, single: null, close() {} };
    }

    function openTar(bytes, limits) {
        let parsed;
        try { parsed = Tar.read(bytes, limits); } catch (error) { fail(error.message, 'corrupt'); }
        const entries = parsed.entries.map((e) => ({ name: e.name, type: e.type, size: e.size, mtime: e.mtime, read: async () => e.data }));
        return { entries, single: null, close() {} };
    }

    async function openBacked(bytes, limits) {
        const backend = await viaBackend(bytes);
        const raw = backend.raw;
        if (!Array.isArray(raw)) { backend.close(); fail('The archive list is not readable.', 'corrupt'); }
        if (raw.length > limits.maxEntries) { backend.close(); fail('This archive has more than ' + limits.maxEntries + ' entries.', 'too-many-entries'); }
        let declared = 0;
        const entries = [];
        for (const item of raw) {
            if (!item || typeof item.path !== 'string') continue;
            const kind = String(item.type || 'FILE');
            const type = kind === 'FILE' ? 'file' : kind === 'DIR' ? 'dir' : kind === 'SYMBOLIC_LINK' ? 'link' : 'special';
            const size = type === 'file' ? Math.max(0, Number(item.size) || 0) : 0;
            declared += size;
            if (declared > limits.maxTotalBytes) { backend.close(); fail('This archive expands to more than ' + Math.round(limits.maxTotalBytes / MIB) + ' MB and is too big to convert here.', 'too-large'); }
            entries.push({ name: item.path, type, size, mtime: 0, read: () => backend.read(item.path) });
        }
        // A single compressed file (xz, bzip2, lzma) is reported by libarchive as one item called "data".
        if (entries.length === 1 && entries[0].type === 'file' && entries[0].name === 'data') {
            const only = entries[0];
            try {
                const single = await only.read();
                backend.close();
                if (Tar.looksLikeTar(single)) return openTar(single, limits);
                return { entries: [], single, close() {} };
            } catch (error) { backend.close(); throw error; }
        }
        return { entries, single: null, close: () => backend.close() };
    }

    // ---- repack ----------------------------------------------------------------------------------------------------------

    const describe = (names) => names.slice(0, 3).map((n) => '"' + Core.displayName(n) + '"').join(', ') + (names.length > 3 ? ' and ' + (names.length - 3) + ' more' : '');

    /** Cleans the list: drops unsafe names, links, devices and duplicates. Returns { items, warnings }. */
    function plan(entries, limits) {
        const warnings = [];
        const unsafe = {};
        const links = [];
        const special = [];
        const dup = [];
        const seen = new Set();
        const items = [];
        for (const e of entries) {
            if (e.type === 'link') { links.push(e.name); continue; }
            if (e.type === 'special') { special.push(e.name); continue; }
            const clean = cleanName(e.name, limits.maxNameChars);
            if (clean.name === null) { (unsafe[clean.reason] = unsafe[clean.reason] || []).push(e.name); continue; }
            const key = e.type === 'dir' ? clean.name.replace(/\/$/, '') + '/' : clean.name;
            if (seen.has(key)) { dup.push(e.name); continue; }
            seen.add(key);
            items.push({ entry: e, name: key, dir: e.type === 'dir' });
        }
        for (const reason of Object.keys(unsafe)) warnings.push(unsafe[reason].length + ' item(s) with ' + reason + ' in the name were dropped (' + describe(unsafe[reason]) + ').');
        if (links.length) warnings.push(links.length + ' link(s) were dropped because links are not repacked (' + describe(links) + ').');
        if (special.length) warnings.push(special.length + ' device or special file(s) were dropped (' + describe(special) + ').');
        if (dup.length) warnings.push(dup.length + ' item(s) repeated an earlier name and were dropped (' + describe(dup) + ').');
        return { items, warnings };
    }

    async function loadAll(items, limits) {
        const out = [];
        let total = 0;
        for (const item of items) {
            if (item.dir) { out.push({ name: item.name, dir: true, data: null, mtime: item.entry.mtime }); continue; }
            const data = await item.entry.read();
            total += data.length;
            if (total > limits.maxTotalBytes) fail('This archive expands to more than ' + Math.round(limits.maxTotalBytes / MIB) + ' MB and is too big to convert here.', 'too-large');
            out.push({ name: item.name, dir: false, data, mtime: item.entry.mtime });
        }
        return out;
    }

    const LOSS = 'Owners, permissions, comments and encryption are not carried over; modification times are kept where the source stored them.';

    /** Repacks an archive to 'zip', 'tar' or 'tgz'. Returns { data, ext, warnings }. */
    async function repack(ext, target, bytes, options) {
        const limits = limitsFrom(options);
        const source = await open(ext, bytes, options, 0);
        try {
            if (source.single) fail('This is a single compressed file, not an archive of several files. Use the decompress option instead.', 'shape');
            const { items, warnings } = plan(source.entries, limits);
            if (items.length === 0) fail('Nothing is left to write: the archive is empty or every item was refused.');
            const files = await loadAll(items, limits);
            warnings.push(LOSS);
            if (target === 'zip') {
                const JSZip = need('JSZip', 'The zip writer is not available in this editor.');
                const zip = new JSZip();
                const unknown = new Date(Date.UTC(1980, 0, 1));
                for (const f of files) {
                    const date = f.mtime > 0 ? new Date(f.mtime * 1000) : unknown;
                    if (f.dir) zip.file(f.name, '', { dir: true, date, createFolders: false });
                    else zip.file(f.name, f.data, { date, createFolders: false, binary: true });
                }
                return { data: await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } }), ext: 'zip', warnings };
            }
            const tarBytes = Tar.write(files);
            if (target === 'tar') return { data: tarBytes, ext: 'tar', warnings };
            if (target === 'tgz') return { data: await gzip(tarBytes), ext: 'tgz', warnings };
            return fail('Choose a different target format.', 'unsupported');
        } finally {
            source.close();
        }
    }

    /** Decompresses a single-file compressor (gz, bz2, xz, zst, lzma, deflate) to the plain file. */
    async function decompress(ext, bytes, options) {
        const source = await open(ext, bytes, options, 0);
        try {
            if (!source.single) fail('This file holds an archive of several files, not one compressed file. Use a zip or tar option instead.', 'shape');
            return { data: source.single, ext: 'bin', warnings: ['The original file name and type are not stored in the compressed file, so the result is saved as a plain binary file. Rename it to its real extension.'] };
        } finally {
            source.close();
        }
    }

    /** Compresses any file to gzip. */
    async function compress(bytes, options) {
        const limits = limitsFrom(options);
        if (!(bytes instanceof Uint8Array) || bytes.length === 0) fail('The file is empty.');
        if (bytes.length > limits.maxInputBytes) fail('The file is larger than the conversion limit.', 'too-large');
        return { data: await gzip(bytes), ext: 'gz', warnings: ['The file name is not stored inside the gzip file.'] };
    }

    return { PackError, MAX_TOTAL_BYTES, ZIP_EXTENSIONS, REPACK_SOURCES, SINGLE_SOURCES, configure, cleanName, detectKind, open, repack, decompress, compress, gunzip, gzip };
});
