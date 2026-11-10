/* Shared helpers for the package and disk image readers: limits, bounds-checked byte reads, text decoding, a capped
 * inflate and the result model. Every file is hostile input: reads past the end throw a PkgError, never return garbage.
 * Loaded as a classic script (window.UVPkgUtil) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVPkgUtil = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** Largest file the package reader opens. */
    const MAX_FILE_BYTES = 512 * 1024 * 1024;
    /** Most rows any one table shows; the rest is counted and reported as truncated. */
    const MAX_ROWS = 5000;
    /** Deepest directory level followed. */
    const MAX_DEPTH = 16;
    /** Largest amount of data a decompression may produce. */
    const MAX_INFLATE = 32 * 1024 * 1024;
    /** Longest text value kept from a file. */
    const MAX_TEXT = 2000;

    class PkgError extends Error {}

    const fail = (message) => { throw new PkgError(message); };

    const view = (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

    /** Reader over a byte array; all integer reads are bounds checked. */
    function reader(bytes, littleEndian) {
        const dv = view(bytes);
        const need = (offset, n) => {
            if (!Number.isSafeInteger(offset) || offset < 0 || offset + n > bytes.length) fail('The file ends before a field at offset ' + offset + ' is complete.');
        };
        const le = littleEndian !== false;
        return {
            bytes,
            length: bytes.length,
            u8: (o) => { need(o, 1); return bytes[o]; },
            u16: (o) => { need(o, 2); return dv.getUint16(o, le); },
            u32: (o) => { need(o, 4); return dv.getUint32(o, le); },
            u64: (o) => { need(o, 8); const v = dv.getBigUint64(o, le); return v > BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : Number(v); },
            i32: (o) => { need(o, 4); return dv.getInt32(o, le); },
            f64: (o) => { need(o, 8); return dv.getFloat64(o, le); },
            slice: (o, n) => { need(o, n); return bytes.subarray(o, o + n); },
        };
    }

    const clip = (text, max) => (text.length > (max || MAX_TEXT) ? text.slice(0, max || MAX_TEXT) + '...' : text);

    /** Control characters become spaces so a hostile name cannot hide text; the UI inserts the result with textContent. */
    // eslint-disable-next-line no-control-regex -- stripping control characters is the purpose of this expression
    const clean = (text) => String(text).replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, ' ');

    const latin1 = (bytes) => {
        let out = '';
        for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
        return out;
    };

    const utf8 = (bytes) => new TextDecoder('utf-8').decode(bytes);

    const utf16 = (bytes, littleEndian) => {
        let out = '';
        const n = bytes.length - (bytes.length % 2);
        for (let i = 0; i < n; i += 2) out += String.fromCharCode(littleEndian ? bytes[i] | (bytes[i + 1] << 8) : (bytes[i] << 8) | bytes[i + 1]);
        return out;
    };

    /** Text up to the first NUL, trimmed (fixed width ASCII fields). */
    const cstr = (bytes) => {
        let end = bytes.indexOf(0);
        if (end < 0) end = bytes.length;
        return clean(utf8(bytes.subarray(0, end))).trim();
    };

    function formatSize(n) {
        if (!Number.isFinite(n) || n < 0) return '';
        if (n < 1024) return n + ' B';
        const units = ['KB', 'MB', 'GB', 'TB'];
        let v = n / 1024;
        let i = 0;
        while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
        return v.toFixed(v >= 10 ? 0 : 1) + ' ' + units[i];
    }

    function formatDate(seconds) {
        if (!Number.isFinite(seconds) || seconds <= 0) return '';
        const d = new Date(seconds * 1000);
        return Number.isNaN(d.getTime()) ? '' : d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
    }

    /** Inflate with a hard output cap. format: 'gzip', 'deflate' (zlib) or 'deflate-raw'. */
    async function inflate(bytes, format, limit) {
        if (typeof DecompressionStream !== 'function') fail('This environment cannot decompress data.');
        const max = limit || MAX_INFLATE;
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format));
        const streamReader = stream.getReader();
        const chunks = [];
        let total = 0;
        try {
            for (;;) {
                const { done, value } = await streamReader.read();
                if (done) break;
                total += value.length;
                if (total > max) { await streamReader.cancel(); fail('The compressed data expands past the ' + formatSize(max) + ' limit.'); }
                chunks.push(value);
            }
        } catch (error) {
            if (error instanceof PkgError) throw error;
            fail('The compressed data could not be decompressed.');
        }
        const out = new Uint8Array(total);
        let at = 0;
        chunks.forEach((c) => { out.set(c, at); at += c.length; });
        return out;
    }

    /** The result every parser returns. */
    function result(format, title) {
        return { format, title: title || format, info: [], sections: [], notes: [], previews: [] };
    }

    /** Adds a table section, capped at MAX_ROWS rows. */
    function addTable(res, title, columns, rows) {
        res.sections.push({ title, columns, rows: rows.slice(0, MAX_ROWS), total: rows.length, truncated: rows.length > MAX_ROWS });
    }

    const addInfo = (res, label, value) => {
        if (value === undefined || value === null || value === '') return;
        res.info.push([label, clip(clean(String(value)))]);
    };

    return { MAX_FILE_BYTES, MAX_ROWS, MAX_DEPTH, MAX_INFLATE, MAX_TEXT, PkgError, fail, reader, clip, clean, latin1, utf8, utf16, cstr, formatSize, formatDate, inflate, result, addTable, addInfo };
});
