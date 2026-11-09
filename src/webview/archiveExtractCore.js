/* Pure logic for extracting entries from an open archive: which entries a selection means, reading them under the
 * limits, and filtering the tree by a search text. No DOM. The host checks every name again before it writes anything
 * (src/extractPaths.ts); this side keeps unsafe, linked and special entries from being sent at all.
 * Loaded as a classic script (window.UVArchiveExtract) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./archiveCore.js'));
    else root.UVArchiveExtract = factory(root.UVArchiveCore);
})(typeof self !== 'undefined' ? self : this, function (Core) {
    'use strict';

    const MIB = 1024 * 1024;
    /** Limits for one extraction. The host enforces the same numbers (EXTRACT_LIMITS in src/extractPaths.ts). */
    const LIMITS = Object.freeze({ maxEntries: 5000, maxEntryBytes: 64 * MIB, maxTotalBytes: 256 * MIB });

    /** Why an entry is not extracted, or null when it can be. */
    function refusal(path, entry) {
        if (entry.dir) return 'a folder';
        if (entry.symlink) return 'a symbolic link, which is never extracted';
        if (entry.special) return 'a special file';
        if (entry.duplicate) return 'a repeated name';
        if (entry.unsafe || Core.cleanPath(path).unsafe) return 'an unsafe name (absolute, or it climbs out of the folder)';
        return null;
    }

    /**
     * The files a selection stands for. A selected folder stands for everything under it. With no selection and
     * `all` false the result is empty. Entries that cannot be extracted are returned in `skipped` with the reason
     * (folders are not reported: they are only containers).
     * @param {Record<string, object>} files the zip-like `files` of the open archive level
     * @param {Iterable<string>} selected stored entry names
     * @param {boolean} all true for "extract all"
     * @returns {{ paths: string[], skipped: Array<{ path: string, reason: string }> }}
     */
    function selectEntries(files, selected, all) {
        const names = Object.keys(files).sort();
        const chosen = new Set(selected);
        const folders = Array.from(chosen).filter((name) => files[name] && files[name].dir).map((name) => (name.endsWith('/') ? name : name + '/'));
        const paths = [];
        const skipped = [];
        for (const name of names) {
            const entry = files[name];
            const included = all || chosen.has(name) || folders.some((folder) => name.startsWith(folder));
            if (!included || entry.dir) continue;
            const why = refusal(name, entry);
            if (why) skipped.push({ path: name, reason: why }); else paths.push(name);
        }
        return { paths, skipped };
    }

    /**
     * Reads the chosen entries one at a time, within the limits, and stops early when asked. An entry that is too
     * big, or that fails to read, is skipped and listed; the rest continue.
     * @param {string[]} paths
     * @param {{ read: (path: string, maxBytes: number) => Promise<Uint8Array>, sizeOf?: (path: string) => number|null, isCancelled?: () => boolean, onProgress?: (done: number, total: number) => void, yieldNow?: () => Promise<void> }} io
     * @returns {Promise<{ items: Array<{ path: string, data: Uint8Array }>, skipped: Array<{ path: string, reason: string }>, cancelled: boolean }>}
     */
    async function readEntries(paths, io, limits) {
        const max = Object.assign({}, LIMITS, limits);
        const items = [];
        const skipped = [];
        let total = 0;
        for (let i = 0; i < paths.length; i++) {
            if (io.isCancelled && io.isCancelled()) return { items, skipped, cancelled: true };
            const path = paths[i];
            if (items.length >= max.maxEntries) { skipped.push({ path, reason: 'over the limit of ' + max.maxEntries + ' entries' }); continue; }
            const declared = io.sizeOf ? io.sizeOf(path) : null;
            if (declared !== null && declared > max.maxEntryBytes) { skipped.push({ path, reason: 'larger than ' + Math.round(max.maxEntryBytes / MIB) + ' MB' }); continue; }
            if (declared !== null && total + declared > max.maxTotalBytes) { skipped.push({ path, reason: 'over the total limit of ' + Math.round(max.maxTotalBytes / MIB) + ' MB' }); continue; }
            try {
                const data = await io.read(path, max.maxEntryBytes);
                if (total + data.length > max.maxTotalBytes) { skipped.push({ path, reason: 'over the total limit of ' + Math.round(max.maxTotalBytes / MIB) + ' MB' }); continue; }
                total += data.length;
                items.push({ path: Core.cleanPath(path).path || path, data });
            } catch (error) {
                skipped.push({ path, reason: String((error && error.message) || error) });
            }
            if (io.onProgress) io.onProgress(i + 1, paths.length);
            if (io.yieldNow) await io.yieldNow();
        }
        return { items, skipped, cancelled: false };
    }

    /**
     * The entry names a search text leaves visible: every name that contains the text (compared without regard to
     * case) and the folders above them, so a match is never shown without its place. An empty text shows everything.
     * @param {string[]} names
     * @param {string} query
     * @returns {Set<string>}
     */
    function visibleNames(names, query) {
        const needle = String(query).trim().toLowerCase();
        if (needle === '') return new Set(names);
        const keep = new Set();
        for (const name of names) {
            if (!name.toLowerCase().includes(needle)) continue;
            keep.add(name);
            const parts = name.replace(/\/$/, '').split('/');
            for (let i = 1; i < parts.length; i++) keep.add(parts.slice(0, i).join('/') + '/');
        }
        return keep;
    }

    return { LIMITS, selectEntries, readEntries, visibleNames, refusal };
});
