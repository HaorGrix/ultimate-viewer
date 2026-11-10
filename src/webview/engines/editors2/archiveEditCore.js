/* Archive editor logic for zip-family files: name checks, rename and delete plans, size budgets, the change list shown
 * before saving, and the rebuild into a new zip. Pure: JSZip and the entry reader are passed in, so it runs in Node tests.
 * Loaded as a classic script (window.UVArchiveEditCore) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVArchiveEditCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MIB = 1024 * 1024;
    const LIMITS = Object.freeze({
        /** Entries in the saved archive. */
        maxEntries: 5000,
        /** One entry read to be written again, or one added file. */
        maxEntryBytes: 64 * MIB,
        /** All entry bytes of the saved archive, counted as they are really read, not as the headers declare them. */
        maxTotalBytes: 512 * MIB,
        /** Longest entry path. */
        maxNameChars: 240,
    });

    /** Extensions of zip-family files the editor opens. Office files and epub are left out on purpose: they have their own editors or are read-only. */
    const EDITABLE_EXTENSIONS = Object.freeze(['zip', 'jar', 'war', 'apk', 'vsix', 'whl', 'nupkg', 'xpi', 'ear', 'aar', 'cbz', 'kmz', 'ipa', 'appx', 'msix', 'egg', 'aab']);
    /** Zip-family types whose package signature an edit invalidates even when no signature file is listed. crx is not editable at all: its header holds a signature that cannot be kept. */
    const SIGNED_EXTENSIONS = Object.freeze(['ipa', 'appx', 'msix', 'aab']);

    class EditError extends Error {
        constructor(code, message) {
            super(message);
            this.name = 'EditError';
            this.code = code;
        }
    }

    /**
     * Checks an entry path typed by a person or taken from the host. Returns the cleaned path (forward slashes, no empty
     * parts, no trailing slash) or throws EditError. Refuses: empty names, "." and ".." parts, absolute paths (leading
     * slash, backslash or a drive letter), control characters and over-long names. Nothing here extracts files; the checks
     * keep the saved archive from carrying a path that could escape a folder in a tool that extracts it later.
     */
    function cleanName(raw, maxChars) {
        if (typeof raw !== 'string') throw new EditError('name', 'The name is not text.');
        // eslint-disable-next-line no-control-regex
        if (/[\u0000-\u001f\u007f]/.test(raw)) throw new EditError('name', 'The name has control characters.');
        const slashed = raw.replace(/\\/g, '/');
        if (slashed.startsWith('/') || /^[a-z]:/i.test(slashed)) throw new EditError('absolute', 'The name must be relative: no leading slash and no drive letter.');
        const parts = slashed.split('/').filter((part) => part !== '');
        if (parts.length === 0) throw new EditError('name', 'The name is empty.');
        if (parts.some((part) => part === '..' || part === '.')) throw new EditError('traversal', 'The name must not contain "." or ".." parts.');
        const path = parts.join('/');
        if (path.length > (maxChars === undefined ? LIMITS.maxNameChars : maxChars)) throw new EditError('name', 'The name is too long.');
        return path;
    }

    /** True when the stored name of an existing entry is unsafe (kept visible, but never written again). */
    function isUnsafeStored(name) {
        try {
            cleanName(name);
            return false;
        } catch {
            return true;
        }
    }

    const isFolder = (name) => name.endsWith('/');
    const stripSlash = (name) => name.replace(/\/+$/, '');

    /**
     * Plans renaming one entry or a whole folder. `names` are the stored names (folders end in "/").
     * Returns [[oldName, newName], ...] or throws EditError. The target must not already exist and a folder must not move into itself.
     */
    function planRename(names, from, to, maxChars) {
        if (!names.includes(from)) throw new EditError('missing', 'That item is not in the archive.');
        const folder = isFolder(from);
        const target = cleanName(to, maxChars);
        const base = stripSlash(from);
        if (target === base) throw new EditError('same', 'The new name is the same as the old one.');
        if (folder && (target + '/').startsWith(base + '/')) throw new EditError('self', 'A folder cannot be moved into itself.');
        const moves = folder
            ? names.filter((name) => name === from || name.startsWith(from)).map((name) => [name, target + '/' + name.slice(from.length)])
            : [[from, target]];
        const moving = new Set(moves.map(([old]) => old));
        const remaining = new Set(names.filter((name) => !moving.has(name)));
        for (const [, next] of moves) {
            if (remaining.has(next) || remaining.has(next + '/')) throw new EditError('exists', 'An item with that name already exists.');
        }
        return moves;
    }

    /** Plans deleting one entry, or a folder with everything inside it. Returns the stored names to remove. */
    function planDelete(names, name) {
        if (!names.includes(name)) throw new EditError('missing', 'That item is not in the archive.');
        return isFolder(name) ? names.filter((candidate) => candidate === name || candidate.startsWith(name)) : [name];
    }

    /** Checks adding a file of `size` bytes under `name`. Returns the cleaned path or throws EditError. */
    function planAdd(names, name, size, current, maxChars) {
        const path = cleanName(name, maxChars);
        if (!Number.isFinite(size) || size < 0) throw new EditError('size', 'The file size is not valid.');
        if (size > LIMITS.maxEntryBytes) throw new EditError('too-big', 'That file is larger than the 64 MB limit for adding to an archive.');
        if (names.includes(path) || names.includes(path + '/')) throw new EditError('exists', 'An item with that name already exists.');
        if (names.length >= LIMITS.maxEntries) throw new EditError('too-many', 'The archive already has the largest number of items the editor will write.');
        if (current && current.totalBytes + size > LIMITS.maxTotalBytes) throw new EditError('total', 'Adding this file would pass the size limit for an edited archive.');
        return path;
    }

    /**
     * Refuses an archive whose headers declare too many entries or too many bytes before anything is inflated.
     * `sizes` are the declared uncompressed sizes. Headers can lie, so buildZip also counts the bytes it really reads.
     */
    function assertDeclaredBudget(sizes, limits) {
        const max = Object.assign({}, LIMITS, limits);
        if (sizes.length > max.maxEntries) throw new EditError('too-many', 'This archive has too many items to edit here.');
        let total = 0;
        for (const size of sizes) {
            if (size > max.maxEntryBytes) throw new EditError('too-big', 'An item in this archive is too large to edit here.');
            total += size;
            if (total > max.maxTotalBytes) throw new EditError('total', 'This archive is too large to edit here. It may be a decompression bomb.');
        }
        return total;
    }

    /** The change list shown before saving, as plain sentences in a stable order. `log` is [{ kind, from?, to?, name? }]. */
    function describeChanges(log, context) {
        const lines = [];
        for (const change of log) {
            if (change.kind === 'rename') lines.push('Rename ' + change.from + ' to ' + change.to);
            else if (change.kind === 'delete') lines.push('Delete ' + change.name);
            else if (change.kind === 'add') lines.push('Add ' + change.name + ' (' + change.size + ' bytes)');
        }
        const notes = [];
        if (context && context.signed) notes.push('This archive carries signatures. A changed archive no longer matches them, so it must be signed again before it is installed or published.');
        if (context && context.ext && SIGNED_EXTENSIONS.includes(String(context.ext).toLowerCase())) notes.push('The package signature of this ' + String(context.ext).toLowerCase() + ' file is invalidated by the edit. The copy is saved as a plain .zip and must be signed again before it is installed or published.');
        return { lines, notes };
    }

    /** True when the stored names include signature or manifest-digest files that an edit would invalidate. */
    function hasSignatures(names) {
        return names.some((name) => /^META-INF\/[^/]+\.(SF|RSA|DSA|EC)$/i.test(name) || /^META-INF\/MANIFEST\.MF$/i.test(name) || /^META-INF\/CERT\./i.test(name) || /\.dist-info\/RECORD$/i.test(name));
    }

    /** The compression method an entry was stored with, as JSZip's option value. Falls back to DEFLATE. */
    function methodOf(entry) {
        const compression = entry && entry._data && entry._data.compression;
        return compression && compression.magic === '\x00\x00' ? 'STORE' : 'DEFLATE';
    }

    /** The modification date, only when it is a real date. */
    function dateOf(entry) {
        return entry && entry.date instanceof Date && !Number.isNaN(entry.date.getTime()) ? entry.date : undefined;
    }

    /**
     * Writes the edited archive to a new zip. `JSZip` is the library, `source` the edited JSZip object (its `files` hold the
     * entries in order), `read(entry, maxBytes)` returns the entry's bytes and must refuse more than maxBytes. Every name is
     * checked again, entry and total sizes are enforced on the bytes really read, and compression method and modification
     * date of each kept entry are carried over. Throws EditError; never returns a partial archive.
     * @returns {Promise<{ bytes: Uint8Array, entries: number, bytesRead: number }>}
     */
    async function buildZip(JSZip, source, read, limits) {
        const max = Object.assign({}, LIMITS, limits);
        const names = Object.keys(source.files);
        if (names.length > max.maxEntries) throw new EditError('too-many', 'This archive has too many items to write.');
        const out = new JSZip();
        let total = 0;
        for (const name of names) {
            const entry = source.files[name];
            const path = cleanName(name);
            if (entry.dir) {
                out.file(path + '/', '', { dir: true, date: dateOf(entry), createFolders: false });
                continue;
            }
            if (entry.symlink || entry.special) throw new EditError('special', 'The archive has a link or special file, which the editor cannot write safely.');
            const bytes = await read(entry, Math.min(max.maxEntryBytes, max.maxTotalBytes - total));
            total += bytes.length;
            if (bytes.length > max.maxEntryBytes) throw new EditError('too-big', 'An item in this archive is too large to edit here.');
            if (total > max.maxTotalBytes) throw new EditError('total', 'This archive is too large to edit here. It may be a decompression bomb.');
            const options = { binary: true, date: dateOf(entry), compression: methodOf(entry), createFolders: false };
            if (typeof entry.unixPermissions === 'number') options.unixPermissions = entry.unixPermissions;
            if (entry.comment) options.comment = entry.comment;
            out.file(path, bytes, options);
        }
        const bytes = await out.generateAsync({ type: 'uint8array', platform: 'UNIX' });
        return { bytes, entries: names.length, bytesRead: total };
    }

    /** The suggested name of the saved copy: "name.zip" becomes "name-edited.zip". Always ends in ".zip" because the copy is a zip. */
    function copyName(fileName) {
        // eslint-disable-next-line no-control-regex
        const base = String(fileName || 'archive').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '').replace(/\.[^.]*$/, '') || 'archive';
        return base.slice(0, 150) + '-edited.zip';
    }

    return { LIMITS, EDITABLE_EXTENSIONS, SIGNED_EXTENSIONS, EditError, cleanName, isUnsafeStored, planRename, planDelete, planAdd, assertDeclaredBudget, describeChanges, hasSignatures, methodOf, dateOf, buildZip, copyName };
});
