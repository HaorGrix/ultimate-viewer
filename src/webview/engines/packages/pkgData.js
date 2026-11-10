/* Application data container readers (read only): asar (Electron archive: JSON header, file list and short text previews),
 * pak (Chromium resource pack: id, offset and size list) and rdb (Redis dump: version, per-database key counts and key
 * types; values are skipped, not read). Loaded as a classic script (window.UVPkgData) and in Node tests through
 * module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./pkgUtil.js'));
    else root.UVPkgData = factory(root.UVPkgUtil);
})(typeof self !== 'undefined' ? self : this, function (U) {
    'use strict';

    const MAX_ASAR_HEADER = 32 * 1024 * 1024;
    const MAX_ASAR_NODES = 50000;
    const MAX_ASAR_DEPTH = 64;
    const PREVIEW_FILES = 20;
    const PREVIEW_BYTES = 16 * 1024;
    const PREVIEW_CHARS = 4000;
    const TEXT_EXT = /\.(js|json|md|txt|html|css|ts|yml|yaml|xml|svg|cjs|mjs|map|toml|ini|cfg|license|sh)$/i;

    function parseAsar(bytes) {
        if (bytes.length < 20) U.fail('The file is smaller than an asar header (20 bytes).');
        const r = U.reader(bytes, true);
        if (r.u32(0) !== 4) U.fail('The asar size marker (4) is missing at the start of the file.');
        const pickle = r.u32(4);
        const jsonLen = r.u32(12);
        if (pickle > MAX_ASAR_HEADER || jsonLen > pickle || 16 + jsonLen > 8 + pickle || 8 + pickle > bytes.length) U.fail('The asar header sizes are not valid or the file is cut off.');
        let tree;
        try {
            tree = JSON.parse(U.utf8(r.slice(16, jsonLen)));
        } catch (error) {
            U.fail('The asar header is not valid JSON.');
        }
        const base = 8 + pickle;
        const res = U.result('Electron asar archive', 'Electron asar archive');
        const rows = [];
        const previews = [];
        let files = 0;
        let dirs = 0;
        let unpacked = 0;
        let total = 0;
        let truncated = false;
        let pkgJson = null;
        const stack = [{ node: tree, path: '', depth: 0 }];
        while (stack.length) {
            const { node, path, depth } = stack.pop();
            if (!node || typeof node !== 'object' || !node.files || typeof node.files !== 'object' || depth > MAX_ASAR_DEPTH) continue;
            for (const name of Object.keys(node.files).sort().reverse()) {
                const child = node.files[name];
                if (!child || typeof child !== 'object') continue;
                if (files + dirs >= MAX_ASAR_NODES) { truncated = true; stack.length = 0; break; }
                const full = path + U.clean(name);
                if (child.files) {
                    dirs++;
                    stack.push({ node: child, path: full + '/', depth: depth + 1 });
                    continue;
                }
                files++;
                const size = Number.isSafeInteger(child.size) && child.size >= 0 ? child.size : 0;
                total += size;
                const flags = [child.unpacked ? 'unpacked' : '', child.executable ? 'executable' : '', child.link ? 'link to ' + U.clean(String(child.link)) : ''].filter(Boolean).join(', ');
                if (child.unpacked) unpacked++;
                rows.push([full, U.formatSize(size), flags]);
                const offset = Number(child.offset);
                if (!child.unpacked && !child.link && Number.isSafeInteger(offset) && offset >= 0 && size <= PREVIEW_BYTES && base + offset + size <= bytes.length && TEXT_EXT.test(name) && (previews.length < PREVIEW_FILES || full === 'package.json')) {
                    try {
                        const text = new TextDecoder('utf-8', { fatal: true }).decode(r.slice(base + offset, size));
                        if (!text.includes('\u0000')) {
                            if (full === 'package.json') pkgJson = text;
                            if (previews.length < PREVIEW_FILES) previews.push({ title: full, text: U.clip(text, PREVIEW_CHARS) });
                        }
                    } catch (error) {
                        // Not valid UTF-8: the entry is binary, so no preview is shown for it.
                    }
                }
            }
        }
        rows.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
        U.addInfo(res, 'Files', String(files));
        U.addInfo(res, 'Folders', String(dirs));
        U.addInfo(res, 'Unpacked files', unpacked ? String(unpacked) : '');
        U.addInfo(res, 'Total size', U.formatSize(total));
        if (pkgJson) {
            try {
                const pkg = JSON.parse(pkgJson);
                ['name', 'version', 'main', 'description'].forEach((k) => { if (typeof pkg[k] === 'string') U.addInfo(res, 'package.json ' + k, pkg[k]); });
            } catch (error) {
                res.notes.push('package.json is present but is not valid JSON.');
            }
        }
        U.addTable(res, 'Files', ['Path', 'Size', 'Notes'], rows);
        res.previews = previews;
        if (truncated) res.notes.push('The listing stopped at ' + MAX_ASAR_NODES + ' entries.');
        res.notes.push('Text previews cover up to ' + PREVIEW_FILES + ' small text entries. File integrity hashes are not checked.');
        return res;
    }

    function sniffResource(b) {
        if (b.length >= 4 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'PNG image';
        if (b.length >= 2 && b[0] === 0x1f && b[1] === 0x8b) return 'gzip data';
        if (b.length >= 1 && (b[0] === 0x3c || b[0] === 0x20 || b[0] === 0x0a)) return 'Markup or text';
        return 'Data';
    }

    function parsePak(bytes) {
        if (bytes.length < 12) U.fail('The file is smaller than a resource pack header.');
        const r = U.reader(bytes, true);
        const version = r.u32(0);
        const res = U.result('Chromium resource pack', 'Resource pack');
        let count;
        let aliases = 0;
        let table;
        let encoding;
        if (version === 5) { encoding = r.u8(4); count = r.u16(8); aliases = r.u16(10); table = 12; } else if (version === 4) { count = r.u32(4); encoding = r.u8(8); table = 9; } else if (version === 3) { encoding = r.u32(4); count = r.u32(8); table = 12; } else U.fail('Resource pack version ' + version + ' is not supported (versions 3, 4 and 5 are).');
        if (table + (count + 1) * 6 + aliases * 4 > bytes.length) U.fail('The resource table (' + count + ' entries) extends past the end of the file.');
        const rows = [];
        for (let i = 0; i < count; i++) {
            const at = table + i * 6;
            const id = r.u16(at);
            const offset = r.u32(at + 2);
            const end = r.u32(at + 8);
            if (end < offset || end > bytes.length) { res.notes.push('Resource ' + id + ' has an offset range outside the file and is skipped.'); continue; }
            rows.push([String(id), String(offset), U.formatSize(end - offset), sniffResource(bytes.subarray(offset, Math.min(end, offset + 8)))]);
        }
        U.addInfo(res, 'Version', String(version));
        U.addInfo(res, 'Text encoding', ({ 0: 'unknown', 1: 'UTF-8', 2: 'UTF-16' })[encoding] || String(encoding));
        U.addInfo(res, 'Resources', String(count));
        U.addInfo(res, 'Aliases', aliases ? String(aliases) : '');
        U.addTable(res, 'Resources', ['ID', 'Offset', 'Size', 'Looks like'], rows);
        res.notes.push('Only the table is read. Resource contents are not decoded and gzip compressed resources are not expanded.');
        return res;
    }

    const RDB_TYPES = { 0: 'string', 1: 'list', 2: 'set', 3: 'sorted set', 4: 'hash', 5: 'sorted set', 9: 'hash', 10: 'list', 11: 'set', 12: 'sorted set', 13: 'hash', 14: 'list', 16: 'hash', 17: 'sorted set', 18: 'list' };
    const MAX_KEYS = 2000000;
    const KEY_SAMPLE = 100;

    function parseRdb(bytes) {
        if (bytes.length < 9) U.fail('The file is smaller than the 9 byte REDIS header.');
        if (U.latin1(bytes.subarray(0, 5)) !== 'REDIS') U.fail('No REDIS signature at the start of the file.');
        const version = parseInt(U.latin1(bytes.subarray(5, 9)), 10);
        if (!Number.isInteger(version)) U.fail('The RDB version digits are not valid.');
        const res = U.result('Redis dump', 'Redis dump');
        const r = U.reader(bytes, false);
        const le = U.reader(bytes, true);
        let pos = 9;
        const need = (n) => { if (pos + n > bytes.length) U.fail('The file ends inside a value.'); };
        const byte = () => { need(1); return bytes[pos++]; };
        const skip = (n) => { need(n); pos += n; };
        const len = () => {
            const b = byte();
            const kind = b >> 6;
            if (kind === 0) return { n: b & 0x3f };
            if (kind === 1) return { n: ((b & 0x3f) << 8) | byte() };
            if (kind === 2) {
                if (b === 0x80) { need(4); const v = r.u32(pos); pos += 4; return { n: v }; }
                if (b === 0x81) { need(8); const v = r.u64(pos); pos += 8; return { n: v }; }
                U.fail('Unknown length encoding 0x' + b.toString(16) + '.');
            }
            return { special: b & 0x3f };
        };
        const str = (keep) => {
            const l = len();
            if (l.special === undefined) {
                need(l.n);
                const text = keep ? U.clean(U.utf8(bytes.subarray(pos, pos + Math.min(l.n, 200)))) : '';
                pos += l.n;
                return text;
            }
            if (l.special === 0 || l.special === 1 || l.special === 2) {
                const w = 1 << l.special;
                need(w);
                const v = w === 1 ? (le.u8(pos) << 24) >> 24 : w === 2 ? (le.u16(pos) << 16) >> 16 : le.i32(pos);
                pos += w;
                return String(v);
            }
            if (l.special === 3) { const c = len().n; len(); skip(c); return '(compressed)'; }
            return U.fail('Unknown string encoding ' + l.special + '.');
        };
        const dbs = new Map();
        const aux = [];
        const sample = [];
        let db = 0;
        let keys = 0;
        let stopped = '';
        const counters = () => { if (!dbs.has(db)) dbs.set(db, { keys: 0, expires: 0, types: new Map() }); return dbs.get(db); };
        let hasExpiry = false;
        try {
            for (;;) {
                const op = byte();
                if (op === 0xff) break;
                if (op === 0xfe) { db = len().n; continue; }
                if (op === 0xfb) { len(); len(); continue; }
                if (op === 0xfa) { const k = str(true); const v = str(true); if (aux.length < 16) aux.push([k, v]); continue; }
                if (op === 0xfd) { skip(4); hasExpiry = true; continue; }
                if (op === 0xfc) { skip(8); hasExpiry = true; continue; }
                if (op === 0xf9) { skip(1); continue; }
                if (op === 0xf8) { len(); continue; }
                if (op === 0xf6) { len(); len(); len(); continue; }
                if (op === 0xf7 || op > 0xf0) { stopped = 'an unsupported opcode 0x' + op.toString(16); break; }
                if (keys >= MAX_KEYS) { stopped = 'the ' + MAX_KEYS + ' key limit'; break; }
                const key = str(sample.length < KEY_SAMPLE);
                const times = (n, fn) => { for (let i = 0; i < n; i++) fn(); };
                if (op === 0) str(false);
                else if (op === 1 || op === 2 || op === 14) times(len().n, () => str(false));
                else if (op === 3) times(len().n, () => { str(false); const l = byte(); if (l < 253) skip(l); });
                else if (op === 4) times(len().n, () => { str(false); str(false); });
                else if (op === 5) times(len().n, () => { str(false); skip(8); });
                else if (op === 18) times(len().n, () => { len(); str(false); });
                else if ([9, 10, 11, 12, 13, 16, 17].includes(op)) str(false);
                else { stopped = 'a value of type ' + op + ' (streams and modules are not decoded), after key "' + key + '"'; break; }
                const c = counters();
                c.keys++;
                if (hasExpiry) c.expires++;
                hasExpiry = false;
                const name = RDB_TYPES[op];
                c.types.set(name, (c.types.get(name) || 0) + 1);
                if (sample.length < KEY_SAMPLE) sample.push([key, name, String(db)]);
                keys++;
            }
        } catch (error) {
            if (!(error instanceof U.PkgError)) throw error;
            stopped = 'a problem: ' + error.message;
        }
        U.addInfo(res, 'RDB version', String(version));
        aux.forEach(([k, v]) => U.addInfo(res, k, k === 'ctime' ? (U.formatDate(Number(v)) || v) : k === 'used-mem' ? (U.formatSize(Number(v)) || v) : v));
        U.addInfo(res, 'Keys read', String(keys));
        const dbRows = [];
        const typeRows = [];
        for (const [n, c] of [...dbs.entries()].sort((a, b) => a[0] - b[0])) {
            dbRows.push([String(n), String(c.keys), String(c.expires)]);
            for (const [t, count] of c.types) typeRows.push([String(n), t, String(count)]);
        }
        U.addTable(res, 'Databases', ['Database', 'Keys', 'With expiry'], dbRows);
        U.addTable(res, 'Key types', ['Database', 'Type', 'Keys'], typeRows);
        U.addTable(res, 'Key sample (first ' + KEY_SAMPLE + ')', ['Key', 'Type', 'Database'], sample);
        if (stopped) res.notes.push('Reading stopped at ' + stopped + '. The counts cover what was read before that point.');
        res.notes.push('Values are skipped, not decoded. Key counts are exact only when reading reached the end of the file.');
        return res;
    }

    return { parseAsar, parsePak, parseRdb };
});
