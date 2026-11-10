/* Binary structure viewers: shared helpers. A bounds-checked byte reader, number and time formatting, entropy, and the
 * model every parser fills in: { format, summary: [[label, value]], tables: [{ id, title, columns, rows, truncated }], notes }.
 * Every file is hostile input: reads past the end throw BinError, and parsers keep what they found before the error.
 * Loaded as a classic script (window.UVBinUtil) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVBinUtil = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MAX_ROWS = 5000;

    class BinError extends Error {}

    /** A little or big endian reader over a Uint8Array. Every read is range checked. */
    function reader(bytes, little) {
        const le = little !== false;
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const size = bytes.length;
        const need = (o, n) => {
            if (!Number.isFinite(o) || o < 0 || n < 0 || o + n > size) throw new BinError('The file ends early: it needs ' + n + ' bytes at offset ' + o + ' but is ' + size + ' bytes long.');
        };
        const api = {
            bytes, size, little: le,
            has: (o, n) => Number.isFinite(o) && o >= 0 && n >= 0 && o + n <= size,
            u8: (o) => { need(o, 1); return bytes[o]; },
            u16: (o) => { need(o, 2); return view.getUint16(o, le); },
            u32: (o) => { need(o, 4); return view.getUint32(o, le); },
            i32: (o) => { need(o, 4); return view.getInt32(o, le); },
            /** An unsigned 64 bit value as a Number; Infinity when it does not fit exactly (so a bounds check fails). */
            u64: (o) => { need(o, 8); const v = view.getBigUint64(o, le); return v > BigInt(Number.MAX_SAFE_INTEGER) ? Infinity : Number(v); },
            /** An address field as a hex string, exact for 64 bit values. */
            addr: (o, is64) => { need(o, is64 ? 8 : 4); return '0x' + (is64 ? view.getBigUint64(o, le) : BigInt(view.getUint32(o, le))).toString(16); },
            /** An offset or size field of 32 or 64 bits as a Number. */
            word: (o, is64) => (is64 ? api.u64(o) : api.u32(o)),
            slice: (o, n) => { need(o, n); return bytes.subarray(o, o + n); },
            ascii: (o, n) => { need(o, n); let s = ''; for (let i = 0; i < n; i++) s += printable(bytes[o + i]); return s; },
            /** A NUL terminated string, at most max bytes, decoded as UTF-8. */
            cstr: (o, max) => {
                need(o, 0);
                const limit = Math.min(size, o + (max || 256));
                let end = o;
                while (end < limit && bytes[end] !== 0) end++;
                return decode(bytes.subarray(o, end));
            },
            withEndian: (little2) => reader(bytes, little2),
        };
        return api;
    }

    /** True when the bytes at `at` equal the characters of `text` (compared as Latin-1 byte values). */
    function startsWith(bytes, text, at) {
        const base = at || 0;
        if (base + text.length > bytes.length) return false;
        for (let i = 0; i < text.length; i++) if (bytes[base + i] !== text.charCodeAt(i)) return false;
        return true;
    }

    function printable(b) { return b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : '.'; }

    function decode(sub) {
        try {
            let out = '';
            for (const ch of new TextDecoder('utf-8').decode(sub)) {
                const c = ch.charCodeAt(0);
                out += c < 0x20 || c === 0x7f ? '\ufffd' : ch;
            }
            return out;
        } catch { return ''; }
    }

    function hex(n, width) {
        if (typeof n !== 'number' || !Number.isFinite(n)) return String(n);
        return '0x' + Math.max(0, Math.floor(n)).toString(16).padStart(width || 0, '0');
    }

    function formatSize(n) {
        if (!Number.isFinite(n)) return '?';
        if (n < 1024) return n + ' bytes';
        const units = ['KiB', 'MiB', 'GiB', 'TiB'];
        let v = n;
        let i = -1;
        do { v /= 1024; i++; } while (v >= 1024 && i < units.length - 1);
        return v.toFixed(v < 10 ? 2 : 1) + ' ' + units[i] + ' (' + n + ' bytes)';
    }

    /** A Unix time in seconds as an ISO date, or a plain note when it is zero or out of any sensible range. */
    function isoTime(seconds) {
        if (!Number.isFinite(seconds) || seconds <= 0) return 'not set (0)';
        const ms = seconds * 1000;
        if (ms > Date.UTC(2200, 0, 1)) return 'not a date (' + seconds + ')';
        return new Date(ms).toISOString().replace('.000Z', 'Z') + ' (' + seconds + ')';
    }

    /** Names of the set bits, in table order, plus any unknown bits as hex. table is an array of [mask, name]. */
    function flagNames(value, table) {
        const names = [];
        let rest = value >>> 0;
        for (const [mask, name] of table) {
            if ((value & mask) === mask && mask !== 0) { names.push(name); rest &= ~mask; }
        }
        if (rest) names.push(hex(rest >>> 0));
        return names.length ? names.join(' | ') : 'none';
    }

    /** Shannon entropy in bits per byte (0 to 8). */
    function entropy(bytes) {
        if (!bytes.length) return 0;
        const counts = new Uint32Array(256);
        for (let i = 0; i < bytes.length; i++) counts[bytes[i]]++;
        let h = 0;
        for (let i = 0; i < 256; i++) {
            if (counts[i]) { const p = counts[i] / bytes.length; h -= p * Math.log2(p); }
        }
        return h;
    }

    function newModel(format) {
        return { format, summary: [], tables: [], notes: [] };
    }

    function addSummary(model, label, value) {
        model.summary.push([label, value === undefined || value === null ? '' : String(value)]);
    }

    /** Adds a table, keeping at most MAX_ROWS rows and recording that the list was cut. Empty tables are skipped. */
    function addTable(model, id, title, columns, rows, options) {
        if (!rows.length) return null;
        const opts = options || {};
        const cap = opts.cap || MAX_ROWS;
        const table = { id, title, columns, rows: rows.length > cap ? rows.slice(0, cap) : rows, total: rows.length, truncated: rows.length > cap, note: opts.note || '' };
        model.tables.push(table);
        return table;
    }

    /** Runs a parse step; on failure keeps what exists and records one plain note. */
    function guarded(model, label, fn) {
        try { fn(); } catch (err) {
            model.notes.push(label + ' stopped: ' + (err instanceof BinError ? err.message : 'the data is not valid (' + (err && err.message ? err.message : err) + ').'));
        }
    }

    return { MAX_ROWS, BinError, reader, hex, formatSize, isoTime, flagNames, entropy, newModel, addSummary, addTable, guarded, printable, decode, startsWith };
});
