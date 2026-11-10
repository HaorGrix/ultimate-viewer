/* Shared helpers for the small-format viewers (LevelDB tables, SQLite WAL, fonts, colour profiles and the rest):
 * checked byte readers, text cleaning, number and date formatting, the viewer model and a SHA-1.
 * A parser takes the file bytes and returns a plain model { title, rows: [[label, value]], tables: [{ title, columns,
 * rows, total, note }], notes: [text], source?: { text, note } } that miscView.js draws. Every value is inserted as text.
 * Every file is hostile input: reads past the end throw a RangeError that the viewer reports as a truncated file.
 * No DOM. Loaded as a classic script (window.UVMiscBytes) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVMiscBytes = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** Most rows a table keeps; the view shows fewer at a time and filters inside these. */
    const MAX_ROWS = 20000;
    /** Longest text value shown for one cell or field. */
    const MAX_TEXT = 2000;

    const model = (title) => ({ title, rows: [], tables: [], notes: [] });

    /** Adds a table; rows beyond MAX_ROWS are dropped and the note says so. `total` is the real count in the file. */
    function addTable(m, title, columns, rows, total, note) {
        const kept = rows.length > MAX_ROWS ? rows.slice(0, MAX_ROWS) : rows;
        const count = Number.isFinite(total) ? total : rows.length;
        const parts = [];
        if (note) parts.push(note);
        if (count > kept.length) parts.push('Showing the first ' + kept.length + ' of ' + count + ' rows.');
        m.tables.push({ title, columns, rows: kept, total: count, note: parts.join(' ') });
    }

    function view(bytes) {
        return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    }

    /** Text with control characters replaced, cut to `max` characters. */
    function clean(value, max) {
        const limit = max || MAX_TEXT;
        const text = String(value);
        let out = '';
        for (let i = 0; i < text.length && out.length < limit; i++) {
            const c = text.charCodeAt(i);
            out += c < 32 || c === 127 || (c >= 0x80 && c < 0xa0) ? '�' : text[i];
        }
        return text.length > limit ? out + '...' : out;
    }

    function ascii(bytes, start, end) {
        let out = '';
        const stop = Math.min(end, bytes.length);
        for (let i = start; i < stop; i++) out += bytes[i] >= 32 && bytes[i] < 127 ? String.fromCharCode(bytes[i]) : '.';
        return out;
    }

    /** A four-character code as text, for example 'acsp'. */
    const fourcc = (bytes, at) => ascii(bytes, at, at + 4);

    function utf16(bytes, start, end, littleEndian) {
        let out = '';
        const stop = Math.min(end, bytes.length);
        for (let i = start; i + 2 <= stop; i += 2) {
            out += String.fromCharCode(littleEndian ? bytes[i] | (bytes[i + 1] << 8) : (bytes[i] << 8) | bytes[i + 1]);
        }
        return out;
    }

    function utf8(bytes, start, end) {
        return new TextDecoder('utf-8').decode(bytes.subarray(start, Math.min(end, bytes.length)));
    }

    function hex(bytes, start, end, separator) {
        const out = [];
        const stop = Math.min(end, bytes.length);
        for (let i = start; i < stop; i++) out.push((bytes[i] < 16 ? '0' : '') + bytes[i].toString(16));
        return out.join(separator === undefined ? '' : separator);
    }

    const hex32 = (n) => '0x' + (n >>> 0).toString(16).padStart(8, '0');

    function formatBytes(n) {
        if (n < 1024) return n + ' B';
        if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
        if (n < 1073741824) return (n / 1048576).toFixed(1) + ' MB';
        return (n / 1073741824).toFixed(2) + ' GB';
    }

    /** ISO text for a millisecond Unix time, or '' when it is outside the years 1601 to 9999. */
    function isoDate(ms) {
        if (!Number.isFinite(ms) || ms < -11644473600000 || ms > 253402300799000) return '';
        return new Date(ms).toISOString();
    }

    /** A Windows FILETIME (100 ns ticks since 1601) from two 32-bit halves. Zero means "not set". */
    function fileTime(low, high) {
        if (low === 0 && high === 0) return '';
        return isoDate((high * 4294967296 + low) / 10000 - 11644473600000);
    }

    /** Reads a variable-length unsigned integer (7 bits per byte, low bits first) as used by LevelDB and Snappy. Returns { value, next }. */
    function varint(bytes, at) {
        let value = 0;
        let scale = 1;
        for (let i = 0; i < 10; i++) {
            if (at + i >= bytes.length) throw new RangeError('truncated');
            const b = bytes[at + i];
            value += (b & 0x7f) * scale;
            if (!(b & 0x80)) return { value, next: at + i + 1 };
            scale *= 128;
        }
        throw new RangeError('The number in the file is not valid.');
    }

    /** SHA-1 of bytes[start, end) as lower-case hex (the BitTorrent info hash). */
    function sha1(bytes, start, end) {
        const length = end - start;
        const total = ((length + 9 + 63) >> 6) << 6;
        const padded = new Uint8Array(total);
        padded.set(bytes.subarray(start, end));
        padded[length] = 0x80;
        const dv = new DataView(padded.buffer);
        dv.setUint32(total - 8, Math.floor((length * 8) / 4294967296));
        dv.setUint32(total - 4, (length * 8) >>> 0);
        let h0 = 0x67452301; let h1 = 0xefcdab89; let h2 = 0x98badcfe; let h3 = 0x10325476; let h4 = 0xc3d2e1f0;
        const w = new Uint32Array(80);
        const rol = (x, n) => (x << n) | (x >>> (32 - n));
        for (let off = 0; off < total; off += 64) {
            for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4);
            for (let i = 16; i < 80; i++) w[i] = rol(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
            let a = h0; let b = h1; let c = h2; let d = h3; let e = h4;
            for (let i = 0; i < 80; i++) {
                let f; let k;
                if (i < 20) { f = (b & c) | (~b & d); k = 0x5a827999; } else if (i < 40) { f = b ^ c ^ d; k = 0x6ed9eba1; } else if (i < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8f1bbcdc; } else { f = b ^ c ^ d; k = 0xca62c1d6; }
                const temp = (rol(a, 5) + f + e + k + w[i]) >>> 0;
                e = d; d = c; c = rol(b, 30); b = a; a = temp;
            }
            h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0; h4 = (h4 + e) >>> 0;
        }
        return [h0, h1, h2, h3, h4].map((n) => n.toString(16).padStart(8, '0')).join('');
    }

    /** Standard base64 to bytes; null when the text is not base64. */
    function base64(text) {
        const table = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
        const clean64 = text.replace(/=+$/, '');
        if (/[^A-Za-z0-9+/]/.test(clean64)) return null;
        const out = new Uint8Array(Math.floor((clean64.length * 3) / 4));
        let acc = 0; let bits = 0; let n = 0;
        for (let i = 0; i < clean64.length; i++) {
            acc = (acc << 6) | table.indexOf(clean64[i]);
            bits += 6;
            if (bits >= 8) { bits -= 8; out[n++] = (acc >> bits) & 255; acc &= (1 << bits) - 1; }
        }
        return out.subarray(0, n);
    }

    return { MAX_ROWS, MAX_TEXT, model, addTable, view, clean, ascii, fourcc, utf16, utf8, hex, hex32, formatBytes, isoDate, fileTime, varint, sha1, base64 };
});
