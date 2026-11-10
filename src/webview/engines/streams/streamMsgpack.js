/* MessagePack reader. Decodes the file into a capped, flattened tree: one row per value with its path, type and value.
 * Extension types are named (timestamp is decoded; others show their type number and size). Limits: depth 32, 20,000 rows
 * in total, 100 top-level values, and text cut at 200 characters. A container that claims more items than the remaining
 * bytes could hold is refused before any row is made. Nothing is executed. No DOM. Loaded as a classic script
 * (window.UVStreamMsgpack) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('../misc/miscBytes.js'));
    else root.UVStreamMsgpack = factory(root.UVMiscBytes);
})(typeof self !== 'undefined' ? self : this, function (B) {
    'use strict';

    const MAX_DEPTH = 32;
    const MAX_ROWS = 20000;
    const MAX_TOP = 100;

    class Malformed extends Error {}

    function decode(bytes) {
        const dv = B.view(bytes);
        const rows = [];
        let capped = false;
        let at = 0;

        const need = (n) => { if (at + n > bytes.length) throw new RangeError('truncated'); };
        const u8 = () => { need(1); return bytes[at++]; };
        const u16 = () => { need(2); const v = dv.getUint16(at); at += 2; return v; };
        const u32 = () => { need(4); const v = dv.getUint32(at); at += 4; return v; };
        const big = (signed) => { need(8); const v = signed ? dv.getBigInt64(at) : dv.getBigUint64(at); at += 8; return v; };
        const num = (v) => (typeof v === 'bigint' && v >= -9007199254740991n && v <= 9007199254740991n ? Number(v) : v);

        function addRow(path, type, value) {
            if (rows.length >= MAX_ROWS) { capped = true; return false; }
            rows.push([path, type, value]);
            return true;
        }

        function str(len) {
            need(len);
            const slice = bytes.subarray(at, at + len);
            at += len;
            try { return B.clean(new TextDecoder('utf-8', { fatal: true }).decode(slice.subarray(0, 400)), 200) + (len > 400 ? '...' : ''); } catch { return '(not valid UTF-8, ' + len + ' bytes)'; }
        }

        function ext(len, path) {
            need(1);
            const type = dv.getInt8(at);
            at += 1;
            need(len);
            const data = bytes.subarray(at, at + len);
            at += len;
            if (type === -1 && (len === 4 || len === 8 || len === 12)) {
                const d = B.view(data);
                let seconds; let nanos = 0;
                if (len === 4) seconds = d.getUint32(0);
                else if (len === 8) { const v = d.getBigUint64(0); nanos = Number(v >> 34n); seconds = Number(v & 0x3ffffffffn); } else { nanos = d.getUint32(0); seconds = Number(d.getBigInt64(4)); }
                const iso = B.isoDate(seconds * 1000);
                return addRow(path, 'ext -1 (timestamp)', iso ? iso.replace('.000Z', '') + (nanos ? ' +' + nanos + ' ns' : '') + ' UTC' : 'seconds ' + seconds + ' (outside the date range)');
            }
            const name = type === -1 ? 'ext -1 (timestamp, unexpected size)' : type < 0 ? 'ext ' + type + ' (reserved by the specification)' : 'ext ' + type + ' (application-defined)';
            return addRow(path, name, len + ' bytes: ' + B.hex(data, 0, Math.min(len, 16), ' ') + (len > 16 ? ' ...' : ''));
        }

        function container(count, perItem, path, kind, depth, map) {
            if (count * perItem > bytes.length - at) throw new Malformed('A ' + kind + ' says it holds ' + count + ' items but the file has too few bytes left.');
            if (!addRow(path, kind, count + (count === 1 ? ' item' : ' items'))) return false;
            if (depth >= MAX_DEPTH) { capped = true; throw new Malformed('Nesting is deeper than ' + MAX_DEPTH + ' levels.'); }
            for (let i = 0; i < count; i++) {
                if (map) {
                    const before = rows.length;
                    if (!value(path + '.key' + i, depth + 1)) return false;
                    const key = rows[before];
                    // A scalar key becomes the name of its value's path so that rows read like an object.
                    if (rows.length === before + 1 && key[1] !== 'array' && key[1] !== 'map') {
                        rows.length = before;
                        if (!value(path + '.' + key[2], depth + 1)) return false;
                    } else if (!value(path + '.value' + i, depth + 1)) return false;
                } else if (!value(path + '[' + i + ']', depth + 1)) return false;
            }
            return true;
        }

        function value(path, depth) {
            const t = u8();
            if (t <= 0x7f) return addRow(path, 'int', String(t));
            if (t >= 0xe0) return addRow(path, 'int', String(t - 256));
            if (t >= 0xa0 && t <= 0xbf) return addRow(path, 'str', str(t & 0x1f));
            if (t >= 0x90 && t <= 0x9f) return container(t & 0x0f, 1, path, 'array', depth, false);
            if (t >= 0x80 && t <= 0x8f) return container(t & 0x0f, 2, path, 'map', depth, true);
            switch (t) {
                case 0xc0: return addRow(path, 'nil', 'nil');
                case 0xc1: throw new Malformed('Byte 0xC1 is never used in MessagePack.');
                case 0xc2: return addRow(path, 'bool', 'false');
                case 0xc3: return addRow(path, 'bool', 'true');
                case 0xc4: { const n = u8(); need(n); const d = bytes.subarray(at, at + n); at += n; return addRow(path, 'bin', n + ' bytes: ' + B.hex(d, 0, Math.min(n, 16), ' ') + (n > 16 ? ' ...' : '')); }
                case 0xc5: { const n = u16(); need(n); const d = bytes.subarray(at, at + n); at += n; return addRow(path, 'bin', n + ' bytes: ' + B.hex(d, 0, Math.min(n, 16), ' ') + (n > 16 ? ' ...' : '')); }
                case 0xc6: { const n = u32(); need(n); const d = bytes.subarray(at, at + n); at += n; return addRow(path, 'bin', n + ' bytes: ' + B.hex(d, 0, Math.min(n, 16), ' ') + (n > 16 ? ' ...' : '')); }
                case 0xc7: { const n = u8(); return ext(n, path); }
                case 0xc8: { const n = u16(); return ext(n, path); }
                case 0xc9: { const n = u32(); return ext(n, path); }
                case 0xca: { need(4); const v = dv.getFloat32(at); at += 4; return addRow(path, 'float32', String(v)); }
                case 0xcb: { need(8); const v = dv.getFloat64(at); at += 8; return addRow(path, 'float64', String(v)); }
                case 0xcc: return addRow(path, 'uint8', String(u8()));
                case 0xcd: return addRow(path, 'uint16', String(u16()));
                case 0xce: return addRow(path, 'uint32', String(u32()));
                case 0xcf: return addRow(path, 'uint64', String(num(big(false))));
                case 0xd0: { need(1); const v = dv.getInt8(at); at += 1; return addRow(path, 'int8', String(v)); }
                case 0xd1: { need(2); const v = dv.getInt16(at); at += 2; return addRow(path, 'int16', String(v)); }
                case 0xd2: { need(4); const v = dv.getInt32(at); at += 4; return addRow(path, 'int32', String(v)); }
                case 0xd3: return addRow(path, 'int64', String(num(big(true))));
                case 0xd4: return ext(1, path);
                case 0xd5: return ext(2, path);
                case 0xd6: return ext(4, path);
                case 0xd7: return ext(8, path);
                case 0xd8: return ext(16, path);
                case 0xd9: return addRow(path, 'str', str(u8()));
                case 0xda: return addRow(path, 'str', str(u16()));
                case 0xdb: return addRow(path, 'str', str(u32()));
                case 0xdc: return container(u16(), 1, path, 'array', depth, false);
                case 0xdd: return container(u32(), 1, path, 'array', depth, false);
                case 0xde: return container(u16(), 2, path, 'map', depth, true);
                default: return container(u32(), 2, path, 'map', depth, true);
            }
        }

        let top = 0;
        let problem = null;
        try {
            while (at < bytes.length && top < MAX_TOP && !capped) {
                if (!value('$' + (top ? top : ''), 0)) break;
                top++;
            }
        } catch (error) {
            if (!(error instanceof RangeError) && !(error instanceof Malformed)) throw error;
            problem = error instanceof RangeError ? 'The file ends in the middle of a value.' : error.message;
        }
        return { rows, capped, top, problem, consumed: at, total: bytes.length };
    }

    function parseMsgpack(bytes) {
        const m = B.model('MessagePack file');
        if (!bytes.length) throw new Error('The file is empty.');
        const r = decode(bytes);
        if (!r.rows.length) throw new Error(r.problem || 'No MessagePack value could be read.');
        m.rows.push(['Size', B.formatBytes(bytes.length)], ['Top-level values', String(r.top)], ['Rows shown', String(r.rows.length)], ['Bytes read', String(r.consumed)]);
        B.addTable(m, 'Values', ['Path', 'Type', 'Value'], r.rows, r.rows.length);
        if (r.problem) m.notes.push(r.problem + ' The rows before that point are shown.');
        if (r.capped) m.notes.push('The tree was cut at ' + MAX_ROWS + ' rows or ' + MAX_DEPTH + ' levels of nesting.');
        if (r.top >= MAX_TOP) m.notes.push('Only the first ' + MAX_TOP + ' top-level values are read.');
        if (!r.problem && !r.capped && r.consumed < bytes.length && r.top < MAX_TOP) m.notes.push((bytes.length - r.consumed) + ' bytes after the last value were not read.');
        m.notes.push('Integers above 2^53 are shown exactly. A file that is not MessagePack can still decode as nonsense, because the format has no signature.');
        return m;
    }

    return { parseMsgpack, decode, MAX_ROWS, MAX_DEPTH };
});
