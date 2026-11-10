/* Tar editor logic: reads a tar into an editable list, plans rename, delete and add with the same name checks as the zip
 * editor, and writes a new POSIX ustar archive (names up to 255 bytes through the prefix field; no PAX or GNU headers are
 * written, so a longer name is refused). Pure: no DOM, and the gzip library is passed in. Loaded as a classic script
 * (window.UVTarEditCore) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(() => require('./archiveEditCore.js'));
    else root.UVTarEditCore = factory(() => root.UVArchiveEditCore);
})(typeof self !== 'undefined' ? self : this, function (archiveOf) {
    'use strict';

    const A = archiveOf();
    const { EditError, LIMITS } = A;
    const BLOCK = 512;
    const NAME_FIELD = 100;
    const PREFIX_FIELD = 155;
    const MAX_NAME_BYTES = 255;
    const MAX_OCTAL_7 = 0o7777777;
    const MAX_OCTAL_11 = 0o77777777777;

    /** Extensions of tar-family files the editor opens (a tarball is a tar inside a compression). */
    const EDITABLE_EXTENSIONS = Object.freeze(['tar', 'tgz', 'gz', 'txz', 'xz', 'tbz', 'tbz2', 'bz2', 'tzst', 'zst', 'gem']);

    const encoder = new TextEncoder();
    const decoder = new TextDecoder('utf-8');

    // ---- reading ----

    function isZeroBlock(bytes, at) {
        for (let i = at; i < at + BLOCK; i++) if (bytes[i] !== 0) return false;
        return true;
    }

    function checksumOk(bytes, at) {
        let sum = 0;
        for (let i = 0; i < BLOCK; i++) sum += i >= 148 && i < 156 ? 0x20 : bytes[at + i];
        const stored = readOctal(bytes, at + 148, at + 156);
        return Number.isFinite(stored) && stored === sum;
    }

    /** An octal field (digits, spaces and NULs around them). NaN when it is not octal; base-256 numbers are not read. */
    function readOctal(bytes, start, end) {
        let text = '';
        for (let i = start; i < end; i++) {
            if (bytes[i] === 0) break;
            text += String.fromCharCode(bytes[i]);
        }
        text = text.trim();
        if (text === '') return 0;
        return /^[0-7]+$/.test(text) ? parseInt(text, 8) : NaN;
    }

    function readText(bytes, start, end) {
        let stop = start;
        while (stop < end && bytes[stop] !== 0) stop++;
        return decoder.decode(bytes.subarray(start, stop));
    }

    /** PAX records ("len key=value\n"): path, linkpath and size are used; anything else is counted as dropped. */
    function parsePax(bytes) {
        const out = { path: null, linkpath: null, size: null, other: 0 };
        let i = 0;
        while (i < bytes.length) {
            let space = i;
            while (space < bytes.length && bytes[space] !== 0x20) space++;
            const length = parseInt(decoder.decode(bytes.subarray(i, space)), 10);
            if (!(length > 0) || i + length > bytes.length) throw new EditError('pax', 'An extended header in this tar is damaged.');
            const record = decoder.decode(bytes.subarray(space + 1, i + length - 1));
            const eq = record.indexOf('=');
            const key = eq > 0 ? record.slice(0, eq) : '';
            const value = eq > 0 ? record.slice(eq + 1) : '';
            if (key === 'path') out.path = value;
            else if (key === 'linkpath') out.linkpath = value;
            else if (key === 'size' && /^\d+$/.test(value)) out.size = parseInt(value, 10);
            else out.other++;
            i += length;
        }
        return out;
    }

    /** Cleans a stored tar name: leading "./" removed, then the zip editor's rules (relative, no "..", no control characters). */
    function normaliseName(raw, isDir) {
        let name = raw.replace(/\\/g, '/');
        while (name.startsWith('./')) name = name.slice(2);
        if (name === '' || name === '.') return null;
        const clean = A.cleanName(name, MAX_NAME_BYTES);
        return isDir ? clean + '/' : clean;
    }

    /**
     * Reads a tar into entries { name, type, mode, uid, gid, uname, gname, mtime, linkname, data }. Folder names end in "/".
     * Throws EditError for a damaged or unsupported tar; never returns a partial list.
     * @returns {{ entries: object[], droppedRecords: number }}
     */
    function parseTar(bytes, limits) {
        const max = Object.assign({}, LIMITS, limits);
        if (!(bytes instanceof Uint8Array)) throw new EditError('not-tar', 'The file content is not bytes.');
        const entries = [];
        let total = 0;
        let droppedRecords = 0;
        let at = 0;
        let longName = null;
        let longLink = null;
        let pax = null;
        let sawHeader = false;
        while (at + BLOCK <= bytes.length) {
            if (isZeroBlock(bytes, at)) break;
            if (!checksumOk(bytes, at)) {
                throw new EditError(sawHeader ? 'damaged' : 'not-tar', sawHeader ? 'A header in this tar is damaged, so it cannot be edited safely.' : 'This file is not a valid tar archive.');
            }
            sawHeader = true;
            const head = at;
            let size = readOctal(bytes, at + 124, at + 136);
            if (Number.isNaN(size)) throw new EditError('damaged', 'A size in this tar is not readable.');
            const flag = String.fromCharCode(bytes[at + 156] || 0x30);
            let ext = null;
            if (flag === 'x' || flag === 'g') {
                if (size > 1024 * 1024) throw new EditError('pax', 'An extended header in this tar is too large.');
                ext = true;
            } else if (pax && pax.size !== null) {
                size = pax.size;
            }
            const dataStart = at + BLOCK;
            if (size > max.maxEntryBytes) throw new EditError('too-big', 'An item in this tar is too large to edit here.');
            if (dataStart + Math.ceil(size / BLOCK) * BLOCK > bytes.length) throw new EditError('truncated', 'This tar is cut short, so it cannot be edited safely.');
            const data = bytes.subarray(dataStart, dataStart + size);
            at = dataStart + Math.ceil(size / BLOCK) * BLOCK;
            if (flag === 'L') { longName = readText(data, 0, data.length); continue; }
            if (flag === 'K') { longLink = readText(data, 0, data.length); continue; }
            if (ext) {
                const parsed = parsePax(data);
                droppedRecords += parsed.other;
                if (flag === 'x') pax = parsed; else droppedRecords++;
                continue;
            }
            if (!'01257'.includes(flag)) throw new EditError('special', 'This tar has a device, pipe or other special item, which the editor cannot write safely.');
            let name = readText(bytes, head, head + NAME_FIELD);
            const prefix = bytes[head + 257] === 0x75 ? readText(bytes, head + 345, head + 345 + PREFIX_FIELD) : '';
            if (prefix) name = prefix + '/' + name;
            if (longName !== null) name = longName;
            if (pax && pax.path !== null) name = pax.path;
            let linkname = readText(bytes, head + 157, head + 257);
            if (longLink !== null) linkname = longLink;
            if (pax && pax.linkpath !== null) linkname = pax.linkpath;
            const isDir = flag === '5' || name.endsWith('/');
            const type = isDir ? 'dir' : flag === '2' ? 'symlink' : flag === '1' ? 'hardlink' : 'file';
            longName = null;
            longLink = null;
            pax = null;
            const stored = normaliseName(name, isDir);
            if (stored === null) continue;
            if (type === 'symlink' || type === 'hardlink') {
                // eslint-disable-next-line no-control-regex
                if (/[\u0000-\u001f]/.test(linkname)) throw new EditError('name', 'A link target in this tar has control characters.');
            }
            if (entries.length >= max.maxEntries) throw new EditError('too-many', 'This tar has too many items to edit here.');
            const length = type === 'file' ? size : 0;
            total += length;
            if (total > max.maxTotalBytes) throw new EditError('total', 'This tar is too large to edit here.');
            entries.push({
                name: stored,
                type,
                mode: readOctal(bytes, head + 100, head + 108) & 0o7777,
                uid: readOctal(bytes, head + 108, head + 116) || 0,
                gid: readOctal(bytes, head + 116, head + 124) || 0,
                uname: readText(bytes, head + 265, head + 297),
                gname: readText(bytes, head + 297, head + 329),
                mtime: readOctal(bytes, head + 136, head + 148) || 0,
                linkname: type === 'symlink' || type === 'hardlink' ? linkname : '',
                data: type === 'file' ? data.slice() : new Uint8Array(0),
            });
        }
        if (!sawHeader && (bytes.length < BLOCK || !isZeroBlock(bytes, 0))) throw new EditError('not-tar', 'This file is not a valid tar archive.');
        return { entries, droppedRecords };
    }

    /**
     * Builds the editable list from a JSZip-like object (an archive read through another backend, such as xz or bzip2).
     * Permissions are not known there, so files get 0644 and folders 0755. `read(entry, maxBytes)` returns the bytes.
     */
    async function fromZipLike(zipLike, read, limits) {
        const max = Object.assign({}, LIMITS, limits);
        const names = Object.keys(zipLike.files);
        if (names.length > max.maxEntries) throw new EditError('too-many', 'This archive has too many items to edit here.');
        const entries = [];
        let total = 0;
        for (const raw of names) {
            const item = zipLike.files[raw];
            if (item.symlink || item.special) throw new EditError('special', 'This archive has a link or special item, which the editor cannot write safely.');
            const name = normaliseName(raw, item.dir === true);
            if (name === null) continue;
            const date = item.date instanceof Date && !Number.isNaN(item.date.getTime()) ? item.date.getTime() : 0;
            let data = new Uint8Array(0);
            if (!item.dir) {
                data = await read(item, Math.min(max.maxEntryBytes, max.maxTotalBytes - total));
                total += data.length;
                if (total > max.maxTotalBytes) throw new EditError('total', 'This archive is too large to edit here.');
            }
            entries.push({ name, type: item.dir ? 'dir' : 'file', mode: item.dir ? 0o755 : 0o644, uid: 0, gid: 0, uname: '', gname: '', mtime: Math.floor(date / 1000), linkname: '', data });
        }
        return entries;
    }

    // ---- planning edits (same rules as the zip editor) ----

    const namesOf = (entries) => entries.map((entry) => entry.name);

    /** Adds an explicit folder entry for every parent folder of `moved` names that the list does not have yet, before the first entry that needs it. */
    function withParents(entries, moved, mtime) {
        const have = new Set(entries.map((entry) => entry.name));
        const out = entries.slice();
        moved.forEach((name) => {
            const parts = name.replace(/\/$/, '').split('/');
            for (let i = 1; i < parts.length; i++) {
                const folder = parts.slice(0, i).join('/') + '/';
                if (have.has(folder)) continue;
                have.add(folder);
                const at = out.findIndex((entry) => entry.name === name);
                out.splice(Math.max(0, at), 0, { name: folder, type: 'dir', mode: 0o755, uid: 0, gid: 0, uname: '', gname: '', mtime, linkname: '', data: new Uint8Array(0) });
            }
        });
        return out;
    }

    /** Renames one item or a folder with everything inside it. Returns the new list; throws EditError. */
    function renameEntry(entries, from, to) {
        const moves = new Map(A.planRename(namesOf(entries), from, to, MAX_NAME_BYTES));
        const target = A.cleanName(to, MAX_NAME_BYTES);
        const renamed = entries.map((entry) => {
            if (!moves.has(entry.name)) return entry;
            const next = moves.get(entry.name);
            return Object.assign({}, entry, { name: entry.type === 'dir' && !next.endsWith('/') ? next + '/' : next });
        });
        const newNames = renamed.filter((entry, i) => entry !== entries[i]).map((entry) => entry.name);
        return {
            entries: withParents(renamed, newNames, Math.floor(Date.now() / 1000)),
            change: { kind: 'rename', from: from.replace(/\/$/, ''), to: target },
        };
    }

    /** Deletes one item or a folder with its contents. */
    function deleteEntry(entries, name) {
        const removed = new Set(A.planDelete(namesOf(entries), name));
        return {
            entries: entries.filter((entry) => !removed.has(entry.name)),
            change: { kind: 'delete', name: name.replace(/\/$/, '') + (removed.size > 1 ? ' (' + removed.size + ' items)' : '') },
        };
    }

    /** Adds a file. Files get mode 0644 and the given time in seconds. */
    function addEntry(entries, name, data, nowSeconds) {
        const total = entries.reduce((sum, entry) => sum + entry.data.length, 0);
        const path = A.planAdd(namesOf(entries), name, data.length, { totalBytes: total }, MAX_NAME_BYTES);
        return {
            entries: withParents(entries.concat([{ name: path, type: 'file', mode: 0o644, uid: 0, gid: 0, uname: '', gname: '', mtime: nowSeconds, linkname: '', data }]), [path], nowSeconds),
            change: { kind: 'add', name: path, size: data.length },
        };
    }

    /** Presents entries through the small JSZip-like interface the archive tree uses ({ files: { name: { dir, size, date, async } } }). */
    function toZipLike(entries) {
        const files = Object.create(null);
        entries.forEach((entry) => {
            files[entry.name] = {
                dir: entry.type === 'dir',
                size: entry.data.length,
                date: entry.mtime > 0 ? new Date(entry.mtime * 1000) : null,
                symlink: entry.type === 'symlink' || entry.type === 'hardlink',
                special: false,
                async(type) {
                    return Promise.resolve(type === 'uint8array' ? entry.data : decoder.decode(entry.data));
                },
            };
        });
        return { files };
    }

    // ---- writing ----

    function putOctal(block, at, width, value) {
        const text = value.toString(8).padStart(width - 1, '0');
        for (let i = 0; i < text.length; i++) block[at + i] = text.charCodeAt(i);
        block[at + width - 1] = 0;
    }

    function putText(block, at, width, bytes) {
        block.set(bytes.subarray(0, width), at);
    }

    const asciiOnly = (text) => (/^[ -~]*$/.test(text) ? text : '');

    /** Splits a stored path into the ustar name and prefix fields. Throws EditError('long-name') when no split fits. */
    function splitName(nameBytes) {
        if (nameBytes.length <= NAME_FIELD) return { name: nameBytes, prefix: new Uint8Array(0) };
        if (nameBytes.length > MAX_NAME_BYTES) throw new EditError('long-name', 'This name is longer than 255 bytes, which a plain tar cannot store.');
        // The slash that separates prefix and name: the name part (after it) must fit 100 bytes and the prefix 155.
        for (let i = nameBytes.length - 2; i > 0; i--) {
            if (nameBytes[i] !== 0x2f) continue;
            const prefixLength = i;
            const nameLength = nameBytes.length - i - 1;
            if (nameLength <= NAME_FIELD && prefixLength <= PREFIX_FIELD) return { name: nameBytes.subarray(i + 1), prefix: nameBytes.subarray(0, i) };
            if (nameLength > NAME_FIELD) break;
        }
        throw new EditError('long-name', 'This path cannot be split to fit a plain tar header. Use a shorter folder or file name.');
    }

    function header(entry) {
        const block = new Uint8Array(BLOCK);
        const path = A.cleanName(entry.name, MAX_NAME_BYTES);
        const isDir = entry.type === 'dir';
        const stored = encoder.encode(isDir ? path + '/' : path);
        const { name, prefix } = splitName(stored);
        putText(block, 0, NAME_FIELD, name);
        putOctal(block, 100, 8, entry.mode & 0o7777);
        putOctal(block, 108, 8, entry.uid >= 0 && entry.uid <= MAX_OCTAL_7 ? entry.uid : 0);
        putOctal(block, 116, 8, entry.gid >= 0 && entry.gid <= MAX_OCTAL_7 ? entry.gid : 0);
        const size = entry.type === 'file' ? entry.data.length : 0;
        if (size > MAX_OCTAL_11) throw new EditError('too-big', 'An item is too large for a tar header.');
        putOctal(block, 124, 12, size);
        const mtime = Number.isSafeInteger(entry.mtime) && entry.mtime >= 0 && entry.mtime <= MAX_OCTAL_11 ? entry.mtime : 0;
        putOctal(block, 136, 12, mtime);
        block.fill(0x20, 148, 156);
        block[156] = (isDir ? '5' : entry.type === 'symlink' ? '2' : entry.type === 'hardlink' ? '1' : '0').charCodeAt(0);
        if (entry.type === 'symlink' || entry.type === 'hardlink') {
            const link = encoder.encode(entry.linkname);
            if (link.length > NAME_FIELD) throw new EditError('long-link', 'A link target is longer than 100 bytes, which a plain tar cannot store.');
            putText(block, 157, NAME_FIELD, link);
        }
        putText(block, 257, 6, encoder.encode('ustar'));
        block[262] = 0;
        block[263] = 0x30;
        block[264] = 0x30;
        putText(block, 265, 32, encoder.encode(asciiOnly(entry.uname)));
        putText(block, 297, 32, encoder.encode(asciiOnly(entry.gname)));
        putOctal(block, 329, 8, 0);
        putOctal(block, 337, 8, 0);
        putText(block, 345, PREFIX_FIELD, prefix);
        let sum = 0;
        for (let i = 0; i < BLOCK; i++) sum += block[i];
        const text = sum.toString(8).padStart(6, '0');
        for (let i = 0; i < 6; i++) block[148 + i] = text.charCodeAt(i);
        block[154] = 0;
        block[155] = 0x20;
        return block;
    }

    /**
     * Writes entries as a ustar tar. Every name is checked again, sizes are counted on the bytes in hand, and any problem
     * throws EditError (no partial archive). Duplicate names are refused.
     * @returns {Uint8Array}
     */
    function writeTar(entries, limits) {
        const max = Object.assign({}, LIMITS, limits);
        if (entries.length > max.maxEntries) throw new EditError('too-many', 'This archive has too many items to write.');
        const seen = new Set();
        const parts = [];
        let size = 0;
        let total = 0;
        for (const entry of entries) {
            if (seen.has(entry.name)) throw new EditError('exists', 'Two items have the same name.');
            seen.add(entry.name);
            const head = header(entry);
            const dataLength = entry.type === 'file' ? entry.data.length : 0;
            if (dataLength > max.maxEntryBytes) throw new EditError('too-big', 'An item in this archive is too large to edit here.');
            total += dataLength;
            if (total > max.maxTotalBytes) throw new EditError('total', 'This archive is too large to edit here.');
            parts.push(head);
            size += BLOCK;
            if (dataLength > 0) {
                parts.push(entry.data);
                const pad = (BLOCK - (dataLength % BLOCK)) % BLOCK;
                if (pad > 0) parts.push(new Uint8Array(pad));
                size += dataLength + pad;
            }
        }
        parts.push(new Uint8Array(BLOCK * 2));
        size += BLOCK * 2;
        const out = new Uint8Array(size);
        let at = 0;
        for (const part of parts) { out.set(part, at); at += part.length; }
        return out;
    }

    /**
     * The saved copy: a tar, or a gzip tar when `format` is 'tgz' and `fflate` has gzipSync.
     * @returns {{ bytes: Uint8Array, format: 'tar' | 'tgz' }}
     */
    function buildCopy(entries, format, fflate, limits) {
        const tar = writeTar(entries, limits);
        if (format !== 'tgz') return { bytes: tar, format: 'tar' };
        if (!fflate || typeof fflate.gzipSync !== 'function') throw new EditError('gzip', 'The compression library is not loaded.');
        return { bytes: fflate.gzipSync(tar, { level: 6, mtime: 0 }), format: 'tgz' };
    }

    /** The saved name: "app.tar.xz" becomes "app-edited.tar" (or ".tgz"). */
    function copyName(fileName, format) {
        // eslint-disable-next-line no-control-regex
        const clean = String(fileName || 'archive').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '');
        const base = clean.replace(/\.(tar\.(gz|xz|bz2|zst)|tgz|txz|tbz2?|tzst|tar|gz|xz|bz2|zst)$/i, '') || 'archive';
        return base.slice(0, 150) + '-edited.' + (format === 'tgz' ? 'tgz' : 'tar');
    }

    /** Notes for the confirmation: what the saved copy loses or changes. */
    function notesFor(ext, context) {
        const notes = [];
        const lower = String(ext).toLowerCase();
        if (['xz', 'txz', 'bz2', 'tbz', 'tbz2', 'zst', 'tzst'].includes(lower)) {
            notes.push('The original is compressed with xz, bzip2 or zstd, which the editor cannot write. The copy is a plain tar or a gzip tar.');
        }
        if (lower === 'gem') notes.push('A gem is a tar of metadata.gz and data.tar.gz. Only the outer tar is edited, so checksums.yaml.gz and any gem signature no longer match. The copy is saved as a .tar; rename it to .gem.');
        if (context && context.droppedRecords > 0) notes.push('Extended attributes and other extended header records are not kept in the copy.');
        if (context && context.defaultsUsed) notes.push('Permissions, owners and links are not known for this archive type, so files are saved with mode 0644 and folders with 0755.');
        notes.push('Names are saved in a plain tar header, up to 255 bytes. Entries are written in the current order; renamed items keep their place.');
        return notes;
    }

    return { LIMITS, EDITABLE_EXTENSIONS, EditError, parseTar, fromZipLike, toZipLike, renameEntry, deleteEntry, addEntry, writeTar, buildCopy, copyName, notesFor, normaliseName, namesOf, describeChanges: A.describeChanges };
});
