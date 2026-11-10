/* Shared helpers for the scientific array readers (HDF5, NetCDF, MATLAB, FITS): hard limits, bounds-checked integer
 * reads, number formatting, the result model and a size-bounded zlib reader. Every file is hostile input, so no read
 * goes past the end of the bytes and every walk spends from a budget. Loaded as a classic script (window.UVSciBytes)
 * and through require in the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVSciBytes = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** Hard limits for every reader. */
    const LIMITS = {
        maxNodes: 2000,
        maxDepth: 24,
        maxAttrs: 64,
        maxPreview: 16,
        maxString: 200,
        maxSteps: 400000,
        maxCards: 400,
        maxHdus: 256,
        maxInflate: 262144,
    };

    /** The error every reader throws for a file it cannot read safely; the message is shown to the person. */
    class SciError extends Error {
        constructor(message) {
            super(message);
            this.name = 'SciError';
        }
    }

    /** Counts the work a reader does so a hostile file cannot keep it busy. */
    class Budget {
        constructor() {
            this.nodes = 0;
            this.steps = 0;
            this.nodesExceeded = false;
        }

        /** Spends one step; throws when the file needs more work than the limit allows. */
        tick(n) {
            this.steps += n || 1;
            if (this.steps > LIMITS.maxSteps) throw new SciError('The file needs more work than the safety limit allows, so reading stopped.');
        }

        /** Reserves a node; false once the node limit is reached. */
        takeNode() {
            if (this.nodes >= LIMITS.maxNodes) {
                this.nodesExceeded = true;
                return false;
            }
            this.nodes++;
            return true;
        }
    }

    function need(bytes, pos, n) {
        if (!Number.isInteger(pos) || pos < 0 || n < 0 || pos + n > bytes.length) throw new SciError('The file ends before this part is complete.');
    }

    /** Unsigned integer of 1 to 8 bytes as a Number. Throws when the value cannot be held exactly. */
    function uint(bytes, pos, size, le) {
        need(bytes, pos, size);
        let value = 0;
        for (let i = 0; i < size; i++) value = (value * 256) + bytes[le === false ? pos + i : pos + size - 1 - i];
        if (value > Number.MAX_SAFE_INTEGER) throw new SciError('A number in the file is too large to read safely.');
        return value;
    }

    /** Unsigned integer in the byte order given (default little endian). */
    const u8 = (bytes, pos) => { need(bytes, pos, 1); return bytes[pos]; };
    const u16 = (bytes, pos, le) => uint(bytes, pos, 2, le !== false);
    const u32 = (bytes, pos, le) => uint(bytes, pos, 4, le !== false);

    /** True when every byte of the field is 0xFF (an HDF5 undefined address). */
    function isUndefined(bytes, pos, size) {
        need(bytes, pos, size);
        for (let i = 0; i < size; i++) if (bytes[pos + i] !== 0xff) return false;
        return true;
    }

    /** A file address or length of the given size; null for the undefined value. */
    function addr(bytes, pos, size) {
        return isUndefined(bytes, pos, size) ? null : uint(bytes, pos, size, true);
    }

    /** Text with control characters replaced and the length capped. */
    function cleanText(text, max) {
        const limit = max || LIMITS.maxString;
        let out = '';
        for (const ch of String(text)) {
            const c = ch.codePointAt(0);
            out += (c < 32 || c === 127 || (c >= 0x80 && c < 0xa0) || c === 0x2028 || c === 0x2029 || (c >= 0x202a && c <= 0x202e) || (c >= 0x2066 && c <= 0x2069) || c === 0x200e || c === 0x200f) ? '·' : ch;
            if (out.length >= limit) return out + '…';
        }
        return out;
    }

    /** ASCII or UTF-8 text from bytes, stopping at the first zero byte when `nullEnd` is set. */
    function text(bytes, pos, len, nullEnd) {
        const end = Math.min(bytes.length, pos + len);
        let stop = end;
        if (nullEnd) for (let i = pos; i < end; i++) if (bytes[i] === 0) { stop = i; break; }
        return new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(pos, stop));
    }

    /** A zero-terminated string starting at pos, at most `max` bytes long. Returns { value, end } with end after the zero. */
    function cstring(bytes, pos, max) {
        const limit = Math.min(bytes.length, pos + (max || 4096));
        for (let i = pos; i < limit; i++) {
            if (bytes[i] === 0) return { value: text(bytes, pos, i - pos, false), end: i + 1 };
        }
        throw new SciError('A name in the file is not terminated.');
    }

    function floatHalf(h) {
        const s = h & 0x8000 ? -1 : 1;
        const e = (h >> 10) & 0x1f;
        const f = h & 0x3ff;
        if (e === 0) return s * Math.pow(2, -14) * (f / 1024);
        if (e === 31) return f ? NaN : s * Infinity;
        return s * Math.pow(2, e - 15) * (1 + f / 1024);
    }

    /** Short decimal text for a number: integers stay whole, floats keep nine significant digits. */
    function formatNumber(v) {
        if (typeof v === 'bigint') return v.toString();
        if (Number.isNaN(v)) return 'NaN';
        if (!Number.isFinite(v)) return v > 0 ? 'Infinity' : '-Infinity';
        if (Number.isInteger(v) && Math.abs(v) < 1e15) return String(v);
        return String(Number(v.toPrecision(9)));
    }

    /**
     * Decodes up to `count` numbers from raw bytes. `kind` is 'int', 'uint' or 'float'; size is 1, 2, 4 or 8.
     * Returns an array of strings (integers of 8 bytes are exact through BigInt).
     */
    function decodeNumbers(bytes, pos, count, kind, size, le) {
        const n = Math.max(0, Math.min(count, LIMITS.maxPreview));
        need(bytes, pos, n * size);
        const view = new DataView(bytes.buffer, bytes.byteOffset + pos, n * size);
        const little = le !== false;
        const out = [];
        for (let i = 0; i < n; i++) {
            const o = i * size;
            let v;
            if (kind === 'float') {
                if (size === 2) v = floatHalf(view.getUint16(o, little));
                else if (size === 4) v = view.getFloat32(o, little);
                else if (size === 8) v = view.getFloat64(o, little);
                else throw new SciError('This floating point size is not supported.');
            } else if (size === 1) v = kind === 'int' ? view.getInt8(o) : view.getUint8(o);
            else if (size === 2) v = kind === 'int' ? view.getInt16(o, little) : view.getUint16(o, little);
            else if (size === 4) v = kind === 'int' ? view.getInt32(o, little) : view.getUint32(o, little);
            else if (size === 8) v = kind === 'int' ? view.getBigInt64(o, little) : view.getBigUint64(o, little);
            else throw new SciError('This integer size is not supported.');
            out.push(formatNumber(v));
        }
        return out;
    }

    /** A new tree node. `kind` is a short word such as group, dataset, variable, hdu or matrix. */
    function makeNode(kind, name) {
        return { kind, name: cleanText(name, 120), path: '', dims: null, dtype: '', rows: [], attrs: [], preview: null, notes: [], children: [] };
    }

    /** Sets the path of every node from its parents, so the view and the tests can show where each one lives. */
    function assignPaths(node, parentPath) {
        node.path = parentPath === null ? '/' : (parentPath === '/' ? '' : parentPath) + '/' + node.name;
        for (const c of node.children) assignPaths(c, node.path);
    }

    /** "3 x 4 x 5" for dimensions, "scalar" for none. */
    function dimsText(dims) {
        if (!dims) return '';
        if (!dims.length) return 'scalar';
        return dims.map((d) => (d === null || d === undefined ? '?' : String(d))).join(' × ');
    }

    /** Product of dimensions; Infinity when it passes what a Number holds exactly. */
    function countOf(dims) {
        let n = 1;
        for (const d of dims) {
            n *= d;
            if (n > Number.MAX_SAFE_INTEGER) return Infinity;
        }
        return n;
    }

    /**
     * Inflates a zlib stream through the platform's DecompressionStream and stops after `max` bytes, so a
     * compressed bomb cannot grow without bound. Resolves to { bytes, complete }.
     */
    async function inflatePrefix(data, max) {
        if (typeof DecompressionStream !== 'function') throw new SciError('This environment cannot unpack compressed data.');
        const limit = max || LIMITS.maxInflate;
        const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate'));
        const reader = stream.getReader();
        const parts = [];
        let total = 0;
        let complete = true;
        try {
            for (;;) {
                const { done, value } = await reader.read();
                if (done) break;
                parts.push(value);
                total += value.length;
                if (total >= limit) {
                    complete = false;
                    await reader.cancel();
                    break;
                }
            }
        } catch {
            if (total === 0) throw new SciError('Compressed data in the file could not be unpacked.');
            complete = false;
        }
        const out = new Uint8Array(Math.min(total, limit));
        let off = 0;
        for (const p of parts) {
            const take = Math.min(p.length, out.length - off);
            out.set(p.subarray(0, take), off);
            off += take;
            if (off >= out.length) break;
        }
        return { bytes: out, complete };
    }

    return { LIMITS, SciError, Budget, need, uint, u8, u16, u32, isUndefined, addr, cleanText, text, cstring, floatHalf, formatNumber, decodeNumbers, makeNode, assignPaths, dimsText, countOf, inflatePrefix };
});
