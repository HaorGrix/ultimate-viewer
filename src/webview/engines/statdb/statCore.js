/* Shared pieces of the statistics and database file readers: limits, a bounds-checked byte reader, text decoding,
 * the plain-object result shape and value formatting. No DOM. Every reader treats the file as hostile input and never
 * runs anything from it. Loaded as a classic script (window.UVStatCore) and in Node tests through module.exports.
 *
 * A reader returns a result:
 *   { format, title, meta: [[label, value]], notes: [text], tables: [table] }
 * and a table is:
 *   { name, variables: [variable], rows: [[cell]], totalRows (number or null), rowsNote? }
 * and a variable is { name, label, type, format, valueLabels?: [[value, label]] }. Cells are strings, numbers or null.
 * A table may also set `plain: true` (a generic list of columns and rows, for structure listings). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVStatCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const LIMITS = {
        /** Files above this size are refused before parsing. */
        maxFileBytes: 512 * 1024 * 1024,
        /** Most data rows read from any file. */
        maxRows: 200,
        /** Most variables (columns) read. */
        maxVars: 5000,
        /** Most value labels kept per variable. */
        maxLabels: 200,
        /** Longest string kept for a cell, name or label. */
        maxText: 2000,
        /** Largest size a compressed stream may expand to. */
        maxInflated: 192 * 1024 * 1024,
        /** Most serialized items an R file may hold before it is refused. */
        maxItems: 4000000,
        /** Deepest nesting an R file may have. */
        maxDepth: 64,
    };

    class StatError extends Error {
        constructor(message, code) {
            super(message);
            this.name = 'StatError';
            this.code = code || 'invalid';
        }
    }

    const clip = (text, max) => {
        const s = String(text);
        const limit = max || LIMITS.maxText;
        return s.length > limit ? s.slice(0, limit) + '...' : s;
    };

    /** The text without trailing spaces and NUL characters. */
    function trimTail(text) {
        let end = text.length;
        while (end > 0 && (text.charCodeAt(end - 1) === 0x20 || text.charCodeAt(end - 1) === 0)) end--;
        return text.slice(0, end);
    }

    /** Decodes bytes with a named encoding, falling back to Latin-1 when the name is not known. */
    function decode(bytes, encoding) {
        try {
            return new TextDecoder(encoding || 'utf-8', { fatal: false }).decode(bytes);
        } catch {
            return new TextDecoder('windows-1252').decode(bytes);
        }
    }

    /** Text up to the first NUL, trailing spaces removed. */
    function cstring(bytes, encoding) {
        let end = bytes.length;
        for (let i = 0; i < bytes.length; i++) if (bytes[i] === 0) { end = i; break; }
        return clip(trimTail(decode(bytes.subarray(0, end), encoding)));
    }

    /** A cursor over a Uint8Array. Every read is bounds checked and throws a StatError('truncated') past the end. */
    class ByteReader {
        constructor(bytes, little) {
            this.bytes = bytes;
            this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
            this.little = little !== false;
            this.pos = 0;
        }

        get length() { return this.bytes.length; }

        need(n, at) {
            const p = at === undefined ? this.pos : at;
            if (!Number.isInteger(p) || p < 0 || n < 0 || p + n > this.bytes.length) throw new StatError('The file ends before the expected data.', 'truncated');
            return p;
        }

        u8(at) { const p = this.need(1, at); if (at === undefined) this.pos += 1; return this.view.getUint8(p); }
        i8(at) { const p = this.need(1, at); if (at === undefined) this.pos += 1; return this.view.getInt8(p); }
        u16(at) { const p = this.need(2, at); if (at === undefined) this.pos += 2; return this.view.getUint16(p, this.little); }
        i16(at) { const p = this.need(2, at); if (at === undefined) this.pos += 2; return this.view.getInt16(p, this.little); }
        u32(at) { const p = this.need(4, at); if (at === undefined) this.pos += 4; return this.view.getUint32(p, this.little); }
        i32(at) { const p = this.need(4, at); if (at === undefined) this.pos += 4; return this.view.getInt32(p, this.little); }
        f32(at) { const p = this.need(4, at); if (at === undefined) this.pos += 4; return this.view.getFloat32(p, this.little); }
        f64(at) { const p = this.need(8, at); if (at === undefined) this.pos += 8; return this.view.getFloat64(p, this.little); }

        /** An unsigned 64-bit integer as a Number; throws when it is above 2^53 (no real file needs more). */
        u64(at) {
            const p = this.need(8, at);
            if (at === undefined) this.pos += 8;
            const lo = this.view.getUint32(p + (this.little ? 0 : 4), this.little);
            const hi = this.view.getUint32(p + (this.little ? 4 : 0), this.little);
            if (hi > 0x1fffff) throw new StatError('A size in the file is larger than this viewer can address.', 'invalid');
            return hi * 4294967296 + lo;
        }

        /** An unsigned integer of 1 to 6 bytes. */
        uint(size, at) {
            const p = this.need(size, at);
            if (at === undefined) this.pos += size;
            let value = 0;
            for (let i = 0; i < size; i++) {
                const b = this.bytes[p + (this.little ? size - 1 - i : i)];
                value = value * 256 + b;
            }
            return value;
        }

        slice(n, at) {
            const p = this.need(n, at);
            if (at === undefined) this.pos += n;
            return this.bytes.subarray(p, p + n);
        }

        skip(n) { this.need(n); this.pos += n; }
        ascii(n, at) { return String.fromCharCode.apply(null, this.slice(n, at)); }
    }

    const emptyTable = (name) => ({ name: name || '', variables: [], rows: [], totalRows: null });

    /** The numbers shown in the grid: integers as they are, floating point with up to 12 significant digits. */
    function formatNumber(value) {
        if (value === null || value === undefined || Number.isNaN(value)) return '.';
        if (!Number.isFinite(value)) return value > 0 ? 'Inf' : '-Inf';
        if (Number.isInteger(value) && Math.abs(value) < 1e15) return String(value);
        return String(Number(value.toPrecision(12)));
    }

    const pad = (n, w) => String(n).padStart(w || 2, '0');

    /** Days since an epoch date (UTC) as YYYY-MM-DD; null when out of range. */
    function dateFromDays(days, epochYear, epochMonth, epochDay) {
        const ms = Date.UTC(epochYear, epochMonth || 0, epochDay || 1) + Math.round(days) * 86400000;
        const d = new Date(ms);
        if (Number.isNaN(d.getTime()) || d.getUTCFullYear() < 1 || d.getUTCFullYear() > 9999) return null;
        return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
    }

    /** Seconds since an epoch (UTC) as YYYY-MM-DD HH:MM:SS; null when out of range. */
    function dateTimeFromSeconds(seconds, epochYear, epochMonth, epochDay) {
        const d = new Date(Date.UTC(epochYear, epochMonth || 0, epochDay || 1) + Math.round(seconds) * 1000);
        if (Number.isNaN(d.getTime()) || d.getUTCFullYear() < 1 || d.getUTCFullYear() > 9999) return null;
        return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()) + ' ' + pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) + ':' + pad(d.getUTCSeconds());
    }

    /** Inflates gzip or raw deflate data with the browser stream API, refusing output above the limit. */
    async function inflate(bytes, format, limit) {
        const max = limit || LIMITS.maxInflated;
        if (typeof DecompressionStream !== 'function') throw new StatError('This environment cannot decompress data.', 'unsupported');
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format));
        const reader = stream.getReader();
        const chunks = [];
        let total = 0;
        try {
            for (;;) {
                const { done, value } = await reader.read();
                if (done) break;
                total += value.length;
                if (total > max) {
                    await reader.cancel();
                    throw new StatError('The data expands to more than ' + Math.round(max / 1048576) + ' MB, so it was not read.', 'too-large');
                }
                chunks.push(value);
            }
        } catch (error) {
            if (error instanceof StatError) throw error;
            throw new StatError('The compressed data is damaged.', 'invalid');
        }
        const out = new Uint8Array(total);
        let at = 0;
        for (const c of chunks) { out.set(c, at); at += c.length; }
        return out;
    }

    /** First and last index of the fixed-size items visible in a scroll window, with one item of margin each side. */
    function windowRange(scroll, viewport, size, count) {
        if (count <= 0) return { first: 0, last: -1 };
        const first = Math.max(0, Math.floor(scroll / size) - 1);
        const last = Math.min(count - 1, Math.ceil((scroll + viewport) / size) + 1);
        return { first, last };
    }

    const hex = (n, w) => '0x' + (n >>> 0).toString(16).toUpperCase().padStart(w || 2, '0');
    const sizeText = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : n >= 1024 ? (n / 1024).toFixed(1) + ' KB' : n + ' bytes');

    return { LIMITS, StatError, ByteReader, clip, trimTail, decode, cstring, emptyTable, formatNumber, dateFromDays, dateTimeFromSeconds, inflate, windowRange, hex, sizeText };
});
