/* Shared helpers for the machine-learning file readers (npy, safetensors, gguf, onnx, tflite, pickle ...).
 * Every file is hostile input: all reads are bounds-checked and throw MlParseError instead of reading past the end,
 * and the limits below cap how much any parser lists, walks or decodes. Classic script (window.UVMlBytes) and
 * CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVMlBytes = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const LIMITS = Object.freeze({
        rows: 2000,
        keyValues: 1000,
        headerBytes: 32 * 1024 * 1024,
        textChars: 400,
        zipEntries: 5000,
        pickleOps: 20000000,
        pickleStack: 200000,
        pickleBytes: 64 * 1024 * 1024,
        protoFields: 2000000,
        scanItems: 250000,
        depth: 12,
        entryPrefix: 65536,
        entryPickle: 32 * 1024 * 1024,
    });

    class MlParseError extends Error {
        constructor(message) {
            super(message);
            this.name = 'MlParseError';
        }
    }

    const decoder = new TextDecoder('utf-8', { fatal: false });
    const latin1 = new TextDecoder('latin1');

    /** Removes control characters and caps the length so file text is safe to show. */
    function clean(text, max) {
        const limit = max || LIMITS.textChars;
        let s = '';
        for (const ch of String(text)) {
            const code = ch.codePointAt(0);
            const hidden = code < 0x20 || (code >= 0x7f && code <= 0x9f) || (code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069);
            s += hidden ? ' ' : ch;
        }
        return s.length > limit ? s.slice(0, limit) + '...' : s;
    }

    function utf8(bytes, start, end) {
        return decoder.decode(bytes.subarray(start, end));
    }

    function formatBytes(n) {
        if (!Number.isFinite(n) || n < 0) return '?';
        if (n < 1024) return n + ' B';
        const units = ['KB', 'MB', 'GB', 'TB', 'PB'];
        let v = n / 1024;
        let i = 0;
        while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
        return (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)) + ' ' + units[i];
    }

    function formatCount(n) {
        if (!Number.isFinite(n)) return '?';
        if (n < 1000) return String(n);
        const units = [[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K']];
        for (const [size, unit] of units) if (n >= size) return (n / size).toFixed(n / size >= 100 ? 0 : 2).replace(/\.?0+$/, '') + unit;
        return String(n);
    }

    /** Product of dimensions as a safe integer, or null when it overflows or a dimension is not a non-negative integer. */
    function product(dims) {
        let p = 1n;
        for (const d of dims) {
            if (typeof d !== 'number' || !Number.isSafeInteger(d) || d < 0) return null;
            p *= BigInt(d);
            if (p > BigInt(Number.MAX_SAFE_INTEGER)) return null;
        }
        return Number(p);
    }

    /** A bounds-checked reader over a byte array. Multi-byte reads are little endian unless `be` is true. */
    class Cursor {
        constructor(bytes, pos, end) {
            this.bytes = bytes;
            this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
            this.pos = pos || 0;
            this.end = Math.min(end === undefined ? bytes.length : end, bytes.length);
        }

        need(n) {
            if (!Number.isSafeInteger(n) || n < 0 || this.pos + n > this.end) throw new MlParseError('The file ends before the structure it describes is complete.');
        }

        u8() { this.need(1); return this.bytes[this.pos++]; }
        i8() { this.need(1); return this.view.getInt8(this.pos++); }
        u16(be) { this.need(2); const v = this.view.getUint16(this.pos, !be); this.pos += 2; return v; }
        i16(be) { this.need(2); const v = this.view.getInt16(this.pos, !be); this.pos += 2; return v; }
        u32(be) { this.need(4); const v = this.view.getUint32(this.pos, !be); this.pos += 4; return v; }
        i32(be) { this.need(4); const v = this.view.getInt32(this.pos, !be); this.pos += 4; return v; }
        f32(be) { this.need(4); const v = this.view.getFloat32(this.pos, !be); this.pos += 4; return v; }
        f64(be) { this.need(8); const v = this.view.getFloat64(this.pos, !be); this.pos += 8; return v; }

        u64(be) {
            this.need(8);
            const v = this.view.getBigUint64(this.pos, !be);
            this.pos += 8;
            if (v > BigInt(Number.MAX_SAFE_INTEGER)) throw new MlParseError('A size or offset in the file is larger than can be represented.');
            return Number(v);
        }

        i64(be) {
            this.need(8);
            const v = this.view.getBigInt64(this.pos, !be);
            this.pos += 8;
            if (v > BigInt(Number.MAX_SAFE_INTEGER) || v < -BigInt(Number.MAX_SAFE_INTEGER)) throw new MlParseError('A number in the file is larger than can be represented.');
            return Number(v);
        }

        skip(n) { this.need(n); this.pos += n; }

        take(n) {
            this.need(n);
            const out = this.bytes.subarray(this.pos, this.pos + n);
            this.pos += n;
            return out;
        }

        /** Reads n bytes as text; the text is cleaned and capped, but the whole length is consumed. */
        text(n, max) {
            const raw = this.take(n);
            return clean(decoder.decode(raw.subarray(0, Math.min(raw.length, (max || LIMITS.textChars) * 4))), max);
        }

        remaining() { return this.end - this.pos; }
    }

    /** Reads an IEEE half precision float. */
    function halfToNumber(h) {
        const s = h & 0x8000 ? -1 : 1;
        const e = (h >> 10) & 0x1f;
        const f = h & 0x3ff;
        if (e === 0) return s * Math.pow(2, -14) * (f / 1024);
        if (e === 31) return f ? NaN : s * Infinity;
        return s * Math.pow(2, e - 15) * (1 + f / 1024);
    }

    /** Reads a bfloat16 (the top half of a float32). */
    function bfloatToNumber(h) {
        const b = new DataView(new ArrayBuffer(4));
        b.setUint16(2, h, true);
        b.setUint16(0, 0, true);
        return b.getFloat32(0, true);
    }

    return { LIMITS, MlParseError, Cursor, clean, utf8, latin1, formatBytes, formatCount, product, halfToNumber, bfloatToNumber };
});
