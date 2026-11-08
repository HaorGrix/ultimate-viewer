/* Archive scanner (zip, tar, tar.gz; 7z only when the caller supplies the entry list).
 *
 * Reads only the list of entries (the zip central directory, the tar headers), never the file contents, so a compressed bomb costs nothing.
 * Reports hidden entries (dot files and folders), paths that climb out of the folder or start at the root, nested archives, very long names,
 * control, zero-width and text-direction characters in names, duplicate names and encrypted entries.
 *
 * Classic script (window.UVHiddenArchive) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
    else root.UVHiddenArchive = factory(root.UVHiddenCore);
})(typeof self !== 'undefined' ? self : this, function (Core) {
    'use strict';

    const MAX_ENTRIES = 100000;
    const MAX_TAR_BYTES = 512 * 1024 * 1024;
    const NESTED = /\.(?:zip|jar|war|apk|ipa|7z|rar|tar|tgz|gz|bz2|xz|zst|cab|iso|dmg|whl|egg)$/i;
    const MAX_NAME_SEGMENT = 255;
    const MAX_NAME_TOTAL = 1024;

    const u16 = (b, i) => b[i] | (b[i + 1] << 8);
    const u32 = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
    const u64 = (b, i) => u32(b, i) + u32(b, i + 4) * 4294967296;

    function decodeName(bytes, utf8Flag) {
        try {
            return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        } catch {
            return utf8Flag ? Core.decodeUtf8(bytes) : Array.from(bytes, (c) => String.fromCharCode(c)).join('');
        }
    }

    /** Entries of a zip file from its central directory: [{ name, size, encrypted, symlink, directory }], or null with a reason. */
    function listZip(bytes) {
        const min = Math.max(0, bytes.length - 65557);
        let eocd = -1;
        for (let i = bytes.length - 22; i >= min; i--) {
            if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 5 && bytes[i + 3] === 6) { eocd = i; break; }
        }
        if (eocd < 0) return { entries: null, reason: 'no zip central directory was found' };
        let count = u16(bytes, eocd + 10);
        let offset = u32(bytes, eocd + 16);
        if (count === 0xffff || offset === 0xffffffff) {
            const loc = eocd - 20;
            if (loc >= 0 && u32(bytes, loc) === 0x07064b50) {
                const z64 = u64(bytes, loc + 8);
                if (z64 + 56 <= bytes.length && u32(bytes, z64) === 0x06064b50) { count = u64(bytes, z64 + 32); offset = u64(bytes, z64 + 48); }
            }
        }
        const entries = [];
        let at = offset;
        while (entries.length < Math.min(count, MAX_ENTRIES) && at + 46 <= bytes.length && u32(bytes, at) === 0x02014b50) {
            const flags = u16(bytes, at + 8);
            const nameLen = u16(bytes, at + 28);
            const extraLen = u16(bytes, at + 30);
            const commentLen = u16(bytes, at + 32);
            if (at + 46 + nameLen > bytes.length) break;
            const name = decodeName(bytes.subarray(at + 46, at + 46 + nameLen), (flags & 0x800) !== 0);
            const attrs = u32(bytes, at + 38);
            const host = bytes[at + 5];
            entries.push({
                name,
                size: u32(bytes, at + 24),
                encrypted: (flags & 1) !== 0,
                symlink: host === 3 && ((attrs >>> 16) & 0xf000) === 0xa000,
                directory: name.endsWith('/'),
            });
            at += 46 + nameLen + extraLen + commentLen;
        }
        return { entries, truncated: count > MAX_ENTRIES, reason: entries.length < count && count <= MAX_ENTRIES ? 'the central directory ends early (' + entries.length + ' of ' + count + ' entries could be read)' : '' };
    }

    const octal = (bytes, from, len) => {
        if (bytes[from] & 0x80) { let n = 0; for (let i = 1; i < len; i++) n = n * 256 + bytes[from + i]; return n; }
        const text = Array.from(bytes.subarray(from, from + len), (c) => String.fromCharCode(c)).join('').replace(/\0.*$/, '').trim();
        return text ? parseInt(text, 8) || 0 : 0;
    };
    const cstring = (bytes, from, len) => {
        let end = from;
        while (end < from + len && bytes[end] !== 0) end++;
        return Core.decodeUtf8(bytes.subarray(from, end));
    };

    function listTar(bytes) {
        const entries = [];
        let at = 0;
        let longName = '';
        let zeroBlocks = 0;
        while (at + 512 <= bytes.length && entries.length < MAX_ENTRIES && at < MAX_TAR_BYTES) {
            const block = bytes.subarray(at, at + 512);
            if (block.every((b) => b === 0)) { if (++zeroBlocks >= 2) break; at += 512; continue; }
            zeroBlocks = 0;
            const size = octal(bytes, at + 124, 12);
            const type = String.fromCharCode(bytes[at + 156] || 48);
            const isUstar = Core.decodeUtf8(bytes.subarray(at + 257, at + 262)) === 'ustar';
            let name = cstring(bytes, at, 100);
            const prefix = isUstar ? cstring(bytes, at + 345, 155) : '';
            if (prefix) name = prefix + '/' + name;
            const data = at + 512;
            if (type === 'L' || type === 'x') {
                const text = Core.decodeUtf8(bytes.subarray(data, Math.min(bytes.length, data + Math.min(size, 65536))));
                if (type === 'L') longName = text.replace(/\0.*$/s, '');
                else { const m = /\d+ path=([^\n]*)\n/.exec(text); if (m) longName = m[1]; }
            } else if (type !== 'g') {
                if (longName) { name = longName; longName = ''; }
                entries.push({ name, size, encrypted: false, symlink: type === '2' || type === '1', linkTarget: type === '2' || type === '1' ? cstring(bytes, at + 157, 100) : '', directory: type === '5' || name.endsWith('/') });
            }
            at = data + Math.ceil(size / 512) * 512;
        }
        return { entries, truncated: entries.length >= MAX_ENTRIES, reason: '' };
    }

    const isTar = (bytes) => bytes.length >= 512 && Core.decodeUtf8(bytes.subarray(257, 262)) === 'ustar';

    // ---- checks on the entry list ------------------------------------------------------------

    const segments = (name) => name.replace(/\\/g, '/').split('/').filter((x) => x !== '');

    function checkEntries(entries, run) {
        const hiddenGroups = new Map();
        const nested = [];
        const seen = new Map();
        let encrypted = 0;
        let unsafe = 0;
        let odd = 0;
        for (let k = 0; k < entries.length; k++) {
            const e = entries[k];
            if (k % 5000 === 0 && k > 0 && run.findings.length >= run.maxFindings) break;
            const name = e.name;
            const where = 'Entry "' + Core.clip(name, 120) + '"';
            const location = { entry: name };
            const parts = segments(name);
            const normalised = name.replace(/\\/g, '/');
            if (parts.includes('..') || /^(?:\/|[A-Za-z]:|\\\\)/.test(name) || (e.linkTarget && (/(?:^|\/)\.\.(?:\/|$)/.test(e.linkTarget.replace(/\\/g, '/')) || e.linkTarget.startsWith('/')))) {
                if (unsafe++ < 100) {
                    run.add({
                        severity: 'suspicious', category: 'path-traversal', where, location,
                        summary: e.linkTarget && !parts.includes('..') ? 'Link entry that points outside its folder' : parts.includes('..') ? 'Entry path climbs out of the extraction folder (..)' : 'Entry path is absolute (starts at the root or a drive)',
                        excerpt: e.linkTarget ? name + ' -> ' + e.linkTarget : name,
                        detail: 'Extracting this entry with a careless tool could write outside the target folder (zip slip). This viewer only lists it.',
                    });
                }
            }
            const hiddenPart = parts.findIndex((p) => p.startsWith('.') && p !== '.' && p !== '..');
            if (hiddenPart >= 0 || /(?:^|\/)__MACOSX\//.test(normalised)) {
                const key = hiddenPart >= 0 ? parts.slice(0, hiddenPart + 1).join('/') : '__MACOSX';
                const g = hiddenGroups.get(key) || { count: 0, first: name };
                g.count++;
                hiddenGroups.set(key, g);
            }
            if (NESTED.test(name) && !e.directory) nested.push(name);
            if (name.length > MAX_NAME_TOTAL || parts.some((p) => p.length > MAX_NAME_SEGMENT)) {
                if (odd++ < 100) run.add({ severity: 'warning', category: 'odd-name', where, location, summary: 'Very long entry name (' + Core.plural(name.length, 'character') + ')', excerpt: name });
            }
            if (/[\u202A-\u202E\u2066-\u2069]/.test(name)) {
                if (odd++ < 100) run.add({ severity: 'suspicious', category: 'odd-name', where, location, summary: 'The entry name contains a text direction control, which can make "photo\u202Egpj.exe" look like "photoexe.jpg"', excerpt: name });
            // eslint-disable-next-line no-control-regex -- control characters in a name are exactly what this reports
            } else if (/[\u0000-\u001f\u007f-\u009f\u200B-\u200F\u2060-\u2064\uFEFF]/.test(name)) {
                if (odd++ < 100) run.add({ severity: 'warning', category: 'odd-name', where, location, summary: 'The entry name contains control or invisible characters', excerpt: name });
            }
            if (e.encrypted) encrypted++;
            if (!e.directory) seen.set(name, (seen.get(name) || 0) + 1);
        }
        for (const [key, g] of Array.from(hiddenGroups).slice(0, 100)) {
            run.add({ severity: 'info', category: 'hidden-entry', where: 'Entry "' + Core.clip(g.first, 120) + '"', location: { entry: g.first }, summary: Core.plural(g.count, 'hidden entry', 'hidden entries') + ' under "' + key + '" (names that start with a dot are hidden in most file browsers)', excerpt: g.first });
        }
        if (nested.length) run.add({ severity: 'info', category: 'nested-archive', where: 'Entry "' + Core.clip(nested[0], 120) + '"', location: { entry: nested[0] }, summary: Core.plural(nested.length, 'nested archive') + ' inside this one. Their contents are not examined.', excerpt: nested.slice(0, 10).join(', ') });
        const duplicates = Array.from(seen).filter(([, n]) => n > 1);
        if (duplicates.length) run.add({ severity: 'warning', category: 'odd-name', where: 'Entry "' + Core.clip(duplicates[0][0], 120) + '"', location: { entry: duplicates[0][0] }, summary: Core.plural(duplicates.length, 'entry name') + ' appear more than once. Tools disagree about which copy wins.', excerpt: duplicates.slice(0, 10).map(([n, c]) => n + ' x' + c).join(', ') });
        if (encrypted) run.add({ severity: 'info', category: 'metadata', where: 'Archive', location: {}, summary: Core.plural(encrypted, 'entry', 'entries') + ' encrypted with a password; only their names are visible', excerpt: '' });
    }

    async function scanArchive(input, run) {
        run.scanner = 'archive';
        const bytes = input.bytes;
        let list = null;
        let note = '';
        if (Array.isArray(input.entries)) list = { entries: input.entries.map((e) => ({ name: String(e.name), size: e.size || 0, encrypted: Boolean(e.encrypted), symlink: false, directory: Boolean(e.directory) })), truncated: false, reason: '' };
        else if (bytes && bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b) list = listZip(bytes);
        else if (bytes && isTar(bytes)) list = listTar(bytes);
        else if (bytes && bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
            const tar = Core.inflateCapped(input.libs && input.libs.fflate, bytes, MAX_TAR_BYTES, 'gzip');
            if (tar && isTar(tar)) list = listTar(tar);
            else note = tar ? 'the gzip file does not hold a tar archive' : 'the gzip file could not be unpacked here (not available or larger than ' + Math.round(MAX_TAR_BYTES / 1048576) + ' MB)';
        } else if (bytes && bytes.length > 6 && bytes[0] === 0x37 && bytes[1] === 0x7a) note = 'a 7z archive has a compressed list of names, which this scan cannot read without the archive reader';
        else note = 'the archive format is not one this scan can list';
        if (!list || !list.entries) {
            run.cover({ notChecked: [note || (list && list.reason) || 'the entry list could not be read'] });
            return;
        }
        checkEntries(list.entries, run);
        await run.tick();
        run.cover({
            checked: ['hidden (dot) entries', 'paths that climb out of the folder or start at the root, and links that do the same', 'nested archives', 'very long names', 'control, invisible and text direction characters in names', 'duplicate names', 'encrypted entries'],
            notChecked: ['the contents of any entry (including nested archives)', 'file names that look like another name but use look-alike letters'].concat(list.truncated ? ['entries after the first ' + MAX_ENTRIES] : [], list.reason ? [list.reason] : []),
        });
    }

    /** The name checks alone, for packages (docx, xlsx, ...) that another scanner covers. */
    function scanPackageNames(names, run) {
        const previous = run.scanner;
        run.scanner = 'archive';
        const entries = names.map((name) => ({ name, size: 0, encrypted: false, symlink: false, directory: false }));
        const traversal = entries.filter((e) => segments(e.name).includes('..') || /^(?:\/|[A-Za-z]:|\\\\)/.test(e.name));
        // eslint-disable-next-line no-control-regex -- control characters in a name are exactly what this reports
        const odd = entries.filter((e) => /[\u202A-\u202E\u2066-\u2069\u0000-\u001f]/.test(e.name));
        if (traversal.length || odd.length) checkEntries(traversal.concat(odd), run);
        run.scanner = previous;
    }

    return { scanArchive, scanPackageNames, listZip, listTar, checkEntries };
});
