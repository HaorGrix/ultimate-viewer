/* Hex view logic with no DOM: row formatting, the windowing maths for scaled scrolling, offset parsing, the
 * chunked byte search, the data inspector and the three copy formats. hexView.js draws it.
 * Loaded as a classic script (window.UVHexCore) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVHexCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** The hex view reads at most this many bytes (same cap as the other readers in formats.js). */
    const MAX_BYTES = 200 * 1024 * 1024;
    /** Largest height given to the scroll spacer. Browsers stop honouring element heights near 17 to 33 million pixels. */
    const MAX_VIRTUAL_HEIGHT = 10000000;
    const ROW_SIZES = [8, 16, 32];
    /** Most match positions kept. The scan stops there and the count shows "N+". */
    const MAX_MATCHES = 1000000;
    /** Largest selection that is copied, in bytes. */
    const MAX_COPY_BYTES = 4 * 1024 * 1024;
    /** One search slice runs for about this long before yielding to the page. */
    const SLICE_MS = 50;
    /** The scan checks the clock after this many bytes. */
    const BLOCK_BYTES = 256 * 1024;

    const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0').toUpperCase());

    const hexByte = (value) => HEX[value & 0xff];

    /** Offset text, at least `width` hex digits wide, for example 0000001F. */
    function formatOffset(offset, width) {
        return Math.max(0, offset).toString(16).toUpperCase().padStart(width || 8, '0');
    }

    /** Hex digits needed to show every offset of a file of `total` bytes (at least 8, 4 per group of digits). */
    function offsetWidth(total) {
        const digits = Math.max(1, Math.max(0, total - 1).toString(16).length);
        return Math.max(8, digits + (digits % 2));
    }

    /** The character shown in the text column: printable ASCII as is, everything else as a dot. */
    const asciiChar = (value) => (value >= 0x20 && value < 0x7f ? String.fromCharCode(value) : '.');

    /** One row of the dump: its start offset, the hex pairs and the text. Missing bytes past the end are null and ''. */
    function formatRow(bytes, row, perRow) {
        const start = row * perRow;
        const hex = [];
        let text = '';
        for (let i = 0; i < perRow; i++) {
            const at = start + i;
            if (at < bytes.length) {
                hex.push(HEX[bytes[at]]);
                text += asciiChar(bytes[at]);
            } else {
                hex.push(null);
            }
        }
        return { start, hex, text };
    }

    // ---- windowing --------------------------------------------------------------------------------

    /**
     * Lays out the scroll area. `viewport` is the height of the visible rows in pixels. When the rows would be taller
     * than `maxHeight` the spacer is capped and the scroll position is scaled: the thumb still reaches every row.
     */
    function layout(options) {
        const perRow = options.perRow;
        const rowHeight = options.rowHeight;
        const totalRows = Math.max(1, Math.ceil(options.total / perRow));
        const natural = totalRows * rowHeight;
        const maxHeight = options.maxHeight || MAX_VIRTUAL_HEIGHT;
        const scaled = natural > maxHeight;
        const virtualHeight = scaled ? maxHeight : natural;
        const viewport = Math.max(rowHeight, options.viewport);
        const visibleRows = Math.max(1, Math.ceil(viewport / rowHeight));
        const fullRows = Math.max(1, Math.floor(viewport / rowHeight));
        return {
            perRow, rowHeight, totalRows, virtualHeight, scaled, viewport, visibleRows,
            maxFirstRow: Math.max(0, totalRows - fullRows),
            maxScrollTop: Math.max(0, virtualHeight - viewport),
        };
    }

    const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

    /** The first row to draw for a scroll position. */
    function firstRowForScroll(lay, scrollTop) {
        const top = clamp(scrollTop, 0, lay.maxScrollTop);
        if (!lay.scaled) return clamp(Math.floor(top / lay.rowHeight), 0, lay.maxFirstRow);
        if (lay.maxScrollTop === 0) return 0;
        return clamp(Math.round((top / lay.maxScrollTop) * lay.maxFirstRow), 0, lay.maxFirstRow);
    }

    /** The scroll position that puts `row` at the top. The inverse of firstRowForScroll. */
    function scrollForRow(lay, row) {
        const target = clamp(row, 0, lay.maxFirstRow);
        if (!lay.scaled) return clamp(target * lay.rowHeight, 0, lay.maxScrollTop);
        if (lay.maxFirstRow === 0) return 0;
        return Math.round((target / lay.maxFirstRow) * lay.maxScrollTop);
    }

    /** The row to scroll to so that byte `offset` is visible, or `current` when it already is. */
    function rowToReveal(lay, offset, current) {
        const row = Math.floor(offset / lay.perRow);
        const fullRows = Math.max(1, Math.floor(lay.viewport / lay.rowHeight));
        if (row < current) return clamp(row, 0, lay.maxFirstRow);
        if (row >= current + fullRows) return clamp(row - fullRows + 1, 0, lay.maxFirstRow);
        return current;
    }

    // ---- offsets ----------------------------------------------------------------------------------

    /**
     * Reads an offset typed by the user: "255", "0xFF", "FFh" or "$FF". A leading plus or minus is a step from
     * `from`. Returns a whole number, or null when the text is not an offset.
     */
    function parseOffset(text, from) {
        let s = String(text || '').trim().replace(/[\s_]/g, '');
        if (!s) return null;
        let sign = 0;
        if (s[0] === '+' || s[0] === '-') { sign = s[0] === '-' ? -1 : 1; s = s.slice(1); }
        let value;
        if (/^0x[0-9a-f]+$/i.test(s)) value = parseInt(s.slice(2), 16);
        else if (/^\$[0-9a-f]+$/i.test(s)) value = parseInt(s.slice(1), 16);
        else if (/^[0-9a-f]+h$/i.test(s)) value = parseInt(s.slice(0, -1), 16);
        else if (/^\d+$/.test(s)) value = parseInt(s, 10);
        else return null;
        if (!Number.isSafeInteger(value)) return null;
        return sign ? (from || 0) + sign * value : value;
    }

    // ---- search patterns --------------------------------------------------------------------------

    /**
     * Turns what the user typed into a pattern: an array of units, each a list of byte-sequence alternatives of one
     * length. Only text patterns have more than one alternative (case folding).
     * @param {string} text
     * @param {'hex'|'ascii'|'utf8'|'utf16le'|'utf16be'} mode
     * @param {boolean} matchCase
     * @returns {{ ok: true, units: number[][][], length: number } | { ok: false, error: string }}
     */
    function buildPattern(text, mode, matchCase) {
        if (mode === 'hex') {
            const clean = String(text).replace(/0x/gi, '').replace(/[\s,:-]/g, '');
            if (!clean) return { ok: false, error: 'empty' };
            if (!/^[0-9a-f]+$/i.test(clean)) return { ok: false, error: 'not-hex' };
            if (clean.length % 2) return { ok: false, error: 'odd-hex' };
            const units = [];
            for (let i = 0; i < clean.length; i += 2) units.push([[parseInt(clean.slice(i, i + 2), 16)]]);
            return { ok: true, units, length: units.length };
        }
        const source = String(text);
        if (!source) return { ok: false, error: 'empty' };
        const units = [];
        let length = 0;
        for (const char of source) {
            const encode = (c) => encodeChar(c, mode);
            const primary = encode(char);
            if (!primary) return { ok: false, error: 'not-ascii' };
            const alternatives = [primary];
            if (!matchCase) {
                for (const variant of [char.toLowerCase(), char.toUpperCase()]) {
                    if ([...variant].length !== 1 || variant === char) continue;
                    const encoded = encode(variant);
                    if (encoded && encoded.length === primary.length && !alternatives.some((a) => a.every((b, i) => b === encoded[i]))) alternatives.push(encoded);
                }
            }
            units.push(alternatives);
            length += primary.length;
        }
        return { ok: true, units, length };
    }

    /** The bytes of one character in a text encoding, or null when the encoding cannot hold it. */
    function encodeChar(char, mode) {
        const code = char.codePointAt(0);
        if (mode === 'ascii') return code < 0x80 ? [code] : null;
        if (mode === 'utf8') return Array.from(new TextEncoder().encode(char));
        const units = code > 0xffff ? [0xd800 + ((code - 0x10000) >> 10), 0xdc00 + ((code - 0x10000) & 0x3ff)] : [code];
        const out = [];
        for (const unit of units) {
            if (mode === 'utf16le') out.push(unit & 0xff, unit >> 8);
            else out.push(unit >> 8, unit & 0xff);
        }
        return out;
    }

    /** Flattens a pattern so the scan can test it quickly: the first byte options and a per-unit matcher. */
    function compile(pattern) {
        const units = pattern.units;
        const single = units.every((u) => u.length === 1);
        const flat = single ? Uint8Array.from(units.flatMap((u) => u[0])) : null;
        return { units, length: pattern.length, flat, firstBytes: units[0].map((a) => a[0]) };
    }

    /** True when the compiled pattern matches `bytes` starting at `at`. */
    function matchesAt(compiled, bytes, at) {
        if (at + compiled.length > bytes.length) return false;
        if (compiled.flat) {
            const flat = compiled.flat;
            for (let i = 0; i < flat.length; i++) if (bytes[at + i] !== flat[i]) return false;
            return true;
        }
        let pos = at;
        for (const alternatives of compiled.units) {
            let hit = null;
            for (const alt of alternatives) {
                let same = true;
                for (let i = 0; i < alt.length; i++) if (bytes[pos + i] !== alt[i]) { same = false; break; }
                if (same) { hit = alt; break; }
            }
            if (!hit) return false;
            pos += hit.length;
        }
        return true;
    }

    /**
     * A search over `bytes` that is advanced in slices. `step(budgetMs)` scans for about that long and returns the
     * progress, so the page stays responsive. Match offsets are kept in order (up to MAX_MATCHES).
     * @param {Uint8Array} bytes
     * @param {{units: number[][][], length: number}} pattern from buildPattern
     * @param {{ now?: () => number, blockBytes?: number, maxMatches?: number }} [options]
     */
    function createSearch(bytes, pattern, options) {
        const opts = options || {};
        const now = opts.now || (typeof self !== 'undefined' && self.performance ? () => self.performance.now() : () => Date.now());
        const block = opts.blockBytes || BLOCK_BYTES;
        const cap = opts.maxMatches || MAX_MATCHES;
        const compiled = compile(pattern);
        const total = bytes.length;
        const matches = [];
        let cursor = 0;
        let capped = false;

        function scanBlock(from, to) {
            const first = compiled.firstBytes;
            const useNative = first.length === 1;
            let at = from;
            while (at < to) {
                if (useNative) {
                    const found = bytes.subarray(at, to).indexOf(first[0]);
                    if (found < 0) return;
                    at += found;
                } else if (first.indexOf(bytes[at]) < 0) {
                    at++;
                    continue;
                }
                if (matchesAt(compiled, bytes, at)) {
                    matches.push(at);
                    if (matches.length >= cap) { capped = true; return; }
                }
                at++;
            }
        }

        function progress() {
            return { done: capped || cursor >= total, scanned: cursor, total, count: matches.length, capped };
        }

        return {
            matches,
            length: compiled.length,
            progress,
            step(budgetMs) {
                const limit = now() + (budgetMs === undefined ? SLICE_MS : budgetMs);
                do {
                    if (capped || cursor >= total) break;
                    // The last block also covers matches that start in it and run past it, so only starts are scanned.
                    const end = Math.min(total, cursor + block);
                    scanBlock(cursor, end);
                    cursor = capped ? cursor : end;
                } while (now() < limit);
                return progress();
            },
            /** The first match at or after `from`, among those found so far. */
            nextFrom(from) {
                const i = lowerBound(matches, from);
                return i < matches.length ? matches[i] : null;
            },
            /** The last match strictly before `before`, among those found so far. */
            previousBefore(before) {
                const i = lowerBound(matches, before) - 1;
                return i >= 0 ? matches[i] : null;
            },
            /** How many matches start before `offset`: the zero-based index of the match at that offset. */
            indexOf(offset) { return lowerBound(matches, offset); },
        };
    }

    /** Index of the first element of a sorted array that is >= value. */
    function lowerBound(sorted, value) {
        let lo = 0;
        let hi = sorted.length;
        while (lo < hi) {
            const mid = (lo + hi) >>> 1;
            if (sorted[mid] < value) lo = mid + 1; else hi = mid;
        }
        return lo;
    }

    // ---- data inspector ---------------------------------------------------------------------------

    const MIN_UNIX_MS = Date.UTC(1970, 0, 1);
    const MAX_UNIX_MS = Date.UTC(2200, 0, 1);

    /** A Unix time in seconds as an ISO date, or null when it is not a plausible date (1970 to 2199). */
    function unixDate(seconds) {
        const ms = typeof seconds === 'bigint' ? Number(seconds) * 1000 : seconds * 1000;
        if (!Number.isFinite(ms) || ms < MIN_UNIX_MS || ms >= MAX_UNIX_MS) return null;
        return new Date(ms).toISOString().replace('.000Z', 'Z');
    }

    /** One UTF-8 character at the start of `slice`, as { text, length }, or null when it is not valid UTF-8. */
    function utf8Char(slice) {
        if (slice.length === 0) return null;
        const first = slice[0];
        const length = first < 0x80 ? 1 : first >= 0xc2 && first < 0xe0 ? 2 : first >= 0xe0 && first < 0xf0 ? 3 : first >= 0xf0 && first < 0xf5 ? 4 : 0;
        if (!length || slice.length < length) return null;
        let text;
        try { text = new TextDecoder('utf-8', { fatal: true }).decode(slice.subarray(0, length)); } catch { return null; }
        return { text, length };
    }

    /** 0 to 8 bits of one byte, grouped in fours: "0100 0001". */
    const bitString = (value) => value.toString(2).padStart(8, '0').replace(/^(\d{4})(\d{4})$/, '$1 $2');

    /**
     * Decodes the bytes at `offset` for the data inspector. Every field that needs more bytes than are available is null.
     * @returns {{ int8, uint8, bits, utf8, le: object, be: object, available: number }} where `le` and `be` hold
     *   int16, uint16, int32, uint32, int64, uint64 (as strings), float32, float64 (numbers) and unix (ISO date or null).
     */
    function inspect(bytes, offset) {
        const available = Math.max(0, Math.min(8, bytes.length - offset));
        const out = { available, int8: null, uint8: null, bits: null, utf8: null, le: {}, be: {} };
        if (available < 1) return out;
        const view = new DataView(bytes.buffer, bytes.byteOffset + offset, available);
        out.int8 = view.getInt8(0);
        out.uint8 = view.getUint8(0);
        out.bits = bitString(out.uint8);
        const char = utf8Char(bytes.subarray(offset, offset + 4));
        out.utf8 = char ? char.text : null;
        for (const [key, little] of [['le', true], ['be', false]]) {
            const side = out[key];
            side.int16 = available >= 2 ? view.getInt16(0, little) : null;
            side.uint16 = available >= 2 ? view.getUint16(0, little) : null;
            side.int32 = available >= 4 ? view.getInt32(0, little) : null;
            side.uint32 = available >= 4 ? view.getUint32(0, little) : null;
            side.int64 = available >= 8 ? view.getBigInt64(0, little).toString() : null;
            side.uint64 = available >= 8 ? view.getBigUint64(0, little).toString() : null;
            side.float32 = available >= 4 ? view.getFloat32(0, little) : null;
            side.float64 = available >= 8 ? view.getFloat64(0, little) : null;
            side.unix = available >= 8 ? unixDate(view.getBigInt64(0, little)) : available >= 4 ? unixDate(view.getUint32(0, little)) : null;
        }
        return out;
    }

    /** A number for the inspector: integers as they are, floats with up to 9 significant digits, special values named. */
    function formatNumber(value) {
        if (value === null || value === undefined) return '';
        if (Number.isNaN(value)) return 'NaN';
        if (!Number.isFinite(value)) return value > 0 ? 'Infinity' : '-Infinity';
        if (Number.isInteger(value)) return String(value);
        return String(Number(value.toPrecision(9)));
    }

    // ---- copy formats -----------------------------------------------------------------------------

    /** The selected bytes as hex pairs separated by spaces. */
    function toHex(bytes) {
        const parts = new Array(bytes.length);
        for (let i = 0; i < bytes.length; i++) parts[i] = HEX[bytes[i]];
        return parts.join(' ');
    }

    /** The selected bytes as text: printable ASCII, a dot for everything else. */
    function toText(bytes) {
        let out = '';
        for (let i = 0; i < bytes.length; i++) out += asciiChar(bytes[i]);
        return out;
    }

    /** The selected bytes as a C array, 12 per line. */
    function toCArray(bytes, name) {
        const id = String(name || 'data').replace(/[^A-Za-z0-9_]/g, '_').replace(/^(\d)/, '_$1') || 'data';
        const lines = [];
        for (let i = 0; i < bytes.length; i += 12) {
            const row = [];
            for (let j = i; j < Math.min(bytes.length, i + 12); j++) row.push('0x' + HEX[bytes[j]].toLowerCase());
            lines.push('    ' + row.join(', '));
        }
        return `const unsigned char ${id}[] = {\n${lines.join(',\n')}\n};\nconst unsigned int ${id}_len = ${bytes.length};\n`;
    }

    return {
        MAX_BYTES, MAX_VIRTUAL_HEIGHT, ROW_SIZES, MAX_MATCHES, MAX_COPY_BYTES, SLICE_MS, BLOCK_BYTES,
        hexByte, formatOffset, offsetWidth, asciiChar, formatRow,
        layout, firstRowForScroll, scrollForRow, rowToReveal,
        parseOffset, buildPattern, createSearch, lowerBound,
        inspect, unixDate, utf8Char, bitString, formatNumber,
        toHex, toText, toCArray,
    };
});
