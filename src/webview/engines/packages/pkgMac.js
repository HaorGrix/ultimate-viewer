/* macOS format readers (read only): pkg (xar archive: header and table of contents), nib (binary property list from
 * ibtool or an NSKeyedArchiver archive: class and string summary, best effort) and scpt (compiled AppleScript: type and
 * recoverable strings). Nothing is installed, extracted or run. Loaded as a classic script (window.UVPkgMac) and in Node
 * tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./pkgUtil.js'));
    else root.UVPkgMac = factory(root.UVPkgUtil);
})(typeof self !== 'undefined' ? self : this, function (U) {
    'use strict';

    const MAX_TOC = 16 * 1024 * 1024;
    const MAX_STRING_SCAN = 16 * 1024 * 1024;
    const MAX_STRINGS = 500;
    const MAX_PLIST_NODES = 300000;
    const MAX_PLIST_DEPTH = 32;

    const decodeEntities = (s) => s.replace(/&(amp|lt|gt|quot|apos);/g, (m, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'' })[e]);

    const CHECKSUMS = { 0: 'none', 1: 'SHA-1', 2: 'MD5', 3: 'SHA-256', 4: 'SHA-512' };

    async function parsePkg(bytes) {
        if (bytes.length < 28) U.fail('The file is smaller than a xar header (28 bytes).');
        const r = U.reader(bytes, false);
        if (U.latin1(r.slice(0, 4)) !== 'xar!') U.fail('No xar signature (xar!) at the start of the file. Old bundle style packages are folders and are not files.');
        const headerSize = r.u16(4);
        const compressed = r.u64(8);
        const uncompressed = r.u64(16);
        if (compressed > MAX_TOC || uncompressed > 4 * MAX_TOC || headerSize + compressed > bytes.length) U.fail('The table of contents sizes are not valid or the file is cut off.');
        const res = U.result('macOS installer package (xar)', 'Installer package');
        U.addInfo(res, 'Archive version', String(r.u16(6)));
        U.addInfo(res, 'Checksum', CHECKSUMS[r.u32(24)] || String(r.u32(24)));
        U.addInfo(res, 'Table of contents', U.formatSize(compressed) + ' compressed, ' + U.formatSize(uncompressed) + ' expanded');
        const xml = U.utf8(await U.inflate(r.slice(headerSize, compressed), 'deflate', 4 * MAX_TOC));
        const created = /<creation-time>([^<]*)<\/creation-time>/.exec(xml);
        U.addInfo(res, 'Created', created ? created[1] : '');
        const rows = [];
        const open = [];
        const parents = [];
        const tag = /<(\/?)([A-Za-z_-]+)([^>]*?)(\/?)>([^<]*)/g;
        let m;
        let truncated = false;
        while ((m = tag.exec(xml)) !== null) {
            const [, closing, name, , selfClosing, text] = m;
            if (closing) {
                parents.pop();
                if (name === 'file') open.pop();
                continue;
            }
            const parent = parents[parents.length - 1];
            const grand = parents[parents.length - 2];
            if (name === 'file') {
                if (rows.length >= U.MAX_ROWS * 4) { truncated = true; break; }
                const entry = { name: '', size: '', type: '' };
                open.push(entry);
                rows.push({ entry, depth: open.length });
            } else if (open.length) {
                const cur = open[open.length - 1];
                if (name === 'name' && parent === 'file') cur.name = U.clean(decodeEntities(text));
                else if (name === 'type' && parent === 'file') cur.type = U.clean(decodeEntities(text));
                else if (name === 'size' && parent === 'data' && grand === 'file') cur.size = U.formatSize(Number(text));
            }
            if (!selfClosing) parents.push(name);
        }
        const paths = [];
        const table = rows.map(({ entry, depth }) => {
            paths.length = depth - 1;
            paths.push(entry.name);
            return [paths.join('/'), entry.type === 'directory' ? 'Folder' : entry.type || 'File', entry.size];
        });
        U.addTable(res, 'Contents', ['Path', 'Type', 'Size'], table);
        if (truncated) res.notes.push('The table of contents holds more entries than this viewer lists.');
        res.notes.push('Only the table of contents is read. Payload, Bom, scripts and the Distribution file are not extracted, and package signatures are not verified.');
        return res;
    }

    /** Printable runs: ASCII, then UTF-16 in both byte orders. Unique, in order of first appearance. */
    function recoverStrings(bytes, minLength) {
        const limit = Math.min(bytes.length, MAX_STRING_SCAN);
        const found = new Set();
        const add = (s) => {
            if (found.size >= MAX_STRINGS) return;
            const trimmed = s.replace(/^[^\x20-\x7e]+|[^\x20-\x7e]+$/g, '');
            const text = trimmed.length >= minLength ? trimmed : s;
            if (text.length >= minLength) found.add(U.clean(U.clip(text, 300)));
        };
        let run = '';
        for (let i = 0; i <= limit; i++) {
            const c = i < limit ? bytes[i] : 0;
            if (c >= 0x20 && c < 0x7f) run += String.fromCharCode(c);
            else { if (run.length >= minLength) add(run); run = ''; }
        }
        for (const le of [true, false]) {
            for (let phase = 0; phase < 2; phase++) {
                let wide = '';
                for (let i = phase; i + 1 < limit; i += 2) {
                    const c = le ? bytes[i] | (bytes[i + 1] << 8) : (bytes[i] << 8) | bytes[i + 1];
                    if ((c >= 0x20 && c < 0x7f) || (c >= 0xa0 && c < 0x2fff && c !== 0x2028 && c !== 0x2029)) wide += String.fromCharCode(c);
                    else { if (wide.length >= minLength) add(wide); wide = ''; }
                }
                if (wide.length >= minLength) add(wide);
            }
        }
        return [...found];
    }

    /** Reads a binary property list (bplist00) into plain values; UIDs become { uid }, data becomes { data: length }. */
    function readBplist(bytes) {
        if (bytes.length < 40) U.fail('The property list is too small.');
        const r = U.reader(bytes, false);
        const t = bytes.length - 32;
        const offSize = r.u8(t + 6);
        const refSize = r.u8(t + 7);
        const count = r.u64(t + 8);
        const top = r.u64(t + 16);
        const tableAt = r.u64(t + 24);
        if (offSize < 1 || offSize > 8 || refSize < 1 || refSize > 8 || count > MAX_PLIST_NODES || tableAt + count * offSize > t || top >= count) U.fail('The property list trailer is not valid.');
        const uint = (at, n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 256 + r.u8(at + i); return v; };
        const offsets = [];
        for (let i = 0; i < count; i++) offsets.push(uint(tableAt + i * offSize, offSize));
        let visited = 0;
        const sizeOf = (at, low) => {
            if (low !== 0xf) return { n: low, at: at + 1 };
            const marker = r.u8(at + 1);
            if (marker >> 4 !== 1) U.fail('A length marker in the property list is not an integer.');
            const width = 1 << (marker & 0xf);
            return { n: uint(at + 2, Math.min(width, 8)), at: at + 2 + width };
        };
        const read = (index, depth) => {
            if (depth > MAX_PLIST_DEPTH || ++visited > MAX_PLIST_NODES || index >= count) U.fail('The property list is nested too deeply or reuses too many objects.');
            const at = offsets[index];
            const marker = r.u8(at);
            const kind = marker >> 4;
            const low = marker & 0xf;
            if (kind === 0) return low === 8 ? false : low === 9 ? true : null;
            if (kind === 1) return low <= 3 ? uint(at + 1, 1 << low) : 0;
            if (kind === 2) return low === 2 ? new DataView(r.slice(at + 1, 4).slice().buffer).getFloat32(0) : new DataView(r.slice(at + 1, 8).slice().buffer).getFloat64(0);
            if (kind === 3) return 'date';
            if (kind === 4) { const s = sizeOf(at, low); return { data: s.n }; }
            if (kind === 5) { const s = sizeOf(at, low); return U.clean(U.latin1(r.slice(s.at, s.n))); }
            if (kind === 6) { const s = sizeOf(at, low); return U.clean(U.utf16(r.slice(s.at, s.n * 2), false)); }
            if (kind === 8) return { uid: uint(at + 1, low + 1) };
            if (kind === 0xa || kind === 0xc) {
                const s = sizeOf(at, low);
                if (s.n > count) U.fail('A collection claims more members than the file has objects.');
                const out = [];
                for (let i = 0; i < s.n; i++) out.push(read(uint(s.at + i * refSize, refSize), depth + 1));
                return out;
            }
            if (kind === 0xd) {
                const s = sizeOf(at, low);
                if (s.n > count) U.fail('A dictionary claims more members than the file has objects.');
                const out = new Map();
                for (let i = 0; i < s.n; i++) out.set(read(uint(s.at + i * refSize, refSize), depth + 1), read(uint(s.at + (s.n + i) * refSize, refSize), depth + 1));
                return out;
            }
            return U.fail('Unknown property list object type 0x' + marker.toString(16) + '.');
        };
        return { value: read(top, 0), count };
    }

    function parseNib(bytes) {
        const res = U.result('Interface Builder archive', 'Interface Builder archive');
        const head = U.latin1(bytes.subarray(0, 10));
        if (head === 'NIBArchive') {
            const r = U.reader(bytes, true);
            U.addInfo(res, 'Format', 'Compiled NIBArchive, versions ' + r.u32(10) + ' and ' + r.u32(14));
            U.addInfo(res, 'Objects', String(r.u32(18)));
            U.addInfo(res, 'Keys', String(r.u32(26)));
            U.addInfo(res, 'Values', String(r.u32(34)));
            U.addInfo(res, 'Classes', String(r.u32(42)));
            U.addTable(res, 'Recoverable strings', ['Text'], recoverStrings(bytes, 4).map((s) => [s]));
            res.notes.push('The object graph is not decoded: this is a best effort summary of the header and any readable text.');
            return res;
        }
        if (head.startsWith('bplist00')) {
            const { value, count } = readBplist(bytes);
            U.addInfo(res, 'Format', 'Binary property list, ' + count + ' objects');
            const isMap = value instanceof Map;
            const objects = isMap ? value.get('$objects') : null;
            if (isMap && Array.isArray(objects)) {
                U.addInfo(res, 'Archiver', String(value.get('$archiver') || ''));
                const counts = new Map();
                const strings = [];
                for (const o of objects) {
                    if (o instanceof Map && o.get('$class') && o.get('$class').uid !== undefined) {
                        const cls = objects[o.get('$class').uid];
                        const name = cls instanceof Map ? String(cls.get('$classname') || '') : '';
                        if (name) counts.set(name, (counts.get(name) || 0) + 1);
                    } else if (typeof o === 'string' && o !== '$null' && strings.length < MAX_STRINGS && !strings.includes(o)) strings.push(o);
                }
                U.addTable(res, 'Object classes', ['Class', 'Objects'], [...counts.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([k, v]) => [k, String(v)]));
                U.addTable(res, 'Strings', ['Text'], strings.map((s) => [U.clip(s, 300)]));
                res.notes.push('Class counts and strings come from the NSKeyedArchiver object table. Relationships between objects (the view hierarchy) are not reconstructed.');
            } else {
                res.notes.push('The property list is not an NSKeyedArchiver archive, so no object list is shown.');
                U.addTable(res, 'Recoverable strings', ['Text'], recoverStrings(bytes, 4).map((s) => [s]));
            }
            return res;
        }
        if (/^\s*<\?xml/.test(U.latin1(bytes.subarray(0, 64)))) {
            U.addInfo(res, 'Format', 'XML property list or Interface Builder document');
            const text = U.utf8(bytes.subarray(0, MAX_STRING_SCAN));
            const classes = new Map();
            for (const c of text.matchAll(/customClass="([^"]{1,100})"/g)) classes.set(c[1], (classes.get(c[1]) || 0) + 1);
            U.addTable(res, 'Custom classes', ['Class', 'Uses'], [...classes.entries()].map(([k, v]) => [U.clean(k), String(v)]));
            res.notes.push('This is a text file; the text editor shows it in full. Only custom class names are summarised here.');
            return res;
        }
        U.fail('The file is not a binary property list, a NIBArchive or an XML document.');
        return res;
    }

    function parseScpt(bytes) {
        const res = U.result('Compiled AppleScript', 'Compiled script');
        const magic = U.latin1(bytes.subarray(0, 7));
        if (magic === 'FasdUAS') {
            U.addInfo(res, 'Signature', U.cstr(bytes.subarray(0, 16)));
            U.addInfo(res, 'Type', 'Compiled AppleScript (Apple event script, run only data)');
        } else if (bytes.subarray(0, 1024).includes(0)) {
            U.addInfo(res, 'Type', 'Unknown binary data (no FasdUAS signature)');
            res.notes.push('The file does not start with the compiled AppleScript signature.');
        } else {
            U.addInfo(res, 'Type', 'Plain text script');
        }
        U.addInfo(res, 'Size', U.formatSize(bytes.length));
        U.addTable(res, 'Recoverable strings', ['Text'], recoverStrings(bytes, 4).map((s) => [s]));
        res.notes.push('The compiled byte code is not decoded and the script is never run. The strings above are the readable text found in the file, in no particular order of execution.');
        return res;
    }

    return { parsePkg, parseNib, parseScpt, readBplist, recoverStrings };
});
