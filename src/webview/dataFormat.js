/* Columnar data viewer, pure logic: limits, hostile-file checks, value formatting (64-bit integers, decimals, dates,
 * timestamps, binary), window maths for scaled scrolling, row-group planning, a block cache, CSV and JSON export text.
 * No DOM. Loaded as a classic script (window.UVDataFormat) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVDataFormat = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** Every budget the viewer enforces. A file that exceeds one stops with a message that names it. */
    const LIMITS = Object.freeze({
        /** Largest Parquet footer (thrift metadata) read. A footer is one byte per schema element at the least, so this bounds the work. */
        FOOTER_BYTES: 16 * 1024 * 1024,
        /** Largest decompressed Parquet page or Avro block. Checked against the size the file claims before anything is inflated. */
        PAGE_BYTES: 64 * 1024 * 1024,
        SCHEMA_ELEMENTS: 50000,
        SCHEMA_DEPTH: 32,
        COLUMNS: 20000,
        ROW_GROUPS: 2000000,
        /** Total rows a file may claim. Larger claims are refused as corrupt or hostile. */
        ROWS: 10000000000,
        /** Cells (rows x columns shown) decoded for one Parquet row group. Hide columns to read a wider group. */
        DECODE_CELLS: 12000000,
        AVRO_BLOCKS: 4000000,
        ARROW_BATCHES: 1000000,
        /** Sorting and filtering need every row in memory, so they exist only up to this many rows and cells. */
        SORT_ROWS: 100000,
        SORT_CELLS: 4000000,
        /** Columns drawn at once when a file has many. */
        DEFAULT_COLUMNS: 64,
        EXPORT_ROWS: 100000,
        CELL_CHARS: 160,
        /** Elements and depth shown in the row detail tree. */
        TREE_ITEMS: 500,
        TREE_DEPTH: 24,
    });

    const ROW_HEIGHT = 26;
    /** Browsers stop honouring element heights near 33 million pixels; this stays far below it. */
    const MAX_SCROLL_PX = 10000000;
    const BLOCK_ROWS = 128;

    class DataError extends Error {
        constructor(code, message) {
            super(message);
            this.name = 'DataError';
            this.code = code;
        }
    }

    const hex2 = (n) => (n < 16 ? '0' : '') + n.toString(16).toUpperCase();
    const asNumber = (v) => (typeof v === 'bigint' ? Number(v) : v);

    // ------------------------------------------------------------------ magic numbers

    const ascii = (bytes, at, text) => {
        if (bytes.length < at + text.length) return false;
        for (let i = 0; i < text.length; i++) if (bytes[at + i] !== text.charCodeAt(i)) return false;
        return true;
    };

    /** 'parquet', 'arrow' (IPC file or Feather v2), 'arrows' (IPC stream) or 'avro' by content, else null. */
    function sniffData(bytes, ext) {
        if (!bytes || bytes.length < 4) return null;
        if (ascii(bytes, 0, 'PAR1') || ascii(bytes, 0, 'PARE')) return 'parquet';
        if (ascii(bytes, 0, 'ARROW1')) return 'arrow';
        if (ascii(bytes, 0, 'Obj') && bytes[3] === 1) return 'avro';
        if (bytes[0] === 0xff && bytes[1] === 0xff && bytes[2] === 0xff && bytes[3] === 0xff && ext === 'arrows') return 'arrow';
        return null;
    }

    /** The format an extension asks for. Used so a file with the wrong content still gets a clear message in the data viewer. */
    const FORMAT_BY_EXTENSION = { parquet: 'parquet', parq: 'parquet', pq: 'parquet', arrow: 'arrow', feather: 'arrow', arrows: 'arrow', avro: 'avro' };

    // ------------------------------------------------------------------ Parquet footer and metadata checks

    const readU32 = (b, at) => (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) >>> 0;

    /** Checks the magic numbers and the footer length of a Parquet file. Returns where the footer starts. */
    function checkParquetEnvelope(bytes) {
        const n = bytes.length;
        if (n < 12) throw new DataError('truncated', 'This file is too short to be a Parquet file.');
        if (ascii(bytes, 0, 'PARE')) throw new DataError('encrypted', 'This Parquet file uses encryption, which the viewer does not support.');
        if (!ascii(bytes, 0, 'PAR1')) throw new DataError('magic', 'This is not a Parquet file: the header does not start with PAR1.');
        if (!ascii(bytes, n - 4, 'PAR1')) {
            if (ascii(bytes, n - 4, 'PARE')) throw new DataError('encrypted', 'This Parquet file uses an encrypted footer, which the viewer does not support.');
            throw new DataError('truncated', 'This Parquet file is truncated or damaged: the footer marker PAR1 is missing at the end.');
        }
        const footerLength = readU32(bytes, n - 8);
        if (footerLength === 0 || footerLength > n - 12) throw new DataError('footer', 'The Parquet footer claims ' + footerLength + ' bytes in a file of ' + n + ' bytes, so the file is damaged.');
        if (footerLength > LIMITS.FOOTER_BYTES) throw new DataError('limit', 'The Parquet footer is ' + formatBytes(footerLength) + ', above the ' + formatBytes(LIMITS.FOOTER_BYTES) + ' limit.');
        return { footerLength, footerStart: n - 8 - footerLength };
    }

    /** Walks the flat schema list without recursion. Returns the deepest nesting, refusing absurd lists. */
    function checkSchemaShape(schema) {
        if (!Array.isArray(schema) || schema.length === 0) throw new DataError('schema', 'The Parquet schema is empty.');
        if (schema.length > LIMITS.SCHEMA_ELEMENTS) throw new DataError('limit', 'The Parquet schema has ' + schema.length + ' elements, above the limit of ' + LIMITS.SCHEMA_ELEMENTS + '.');
        const remaining = [];
        let maxDepth = 0;
        let i = 1;
        remaining.push(Number(schema[0].num_children || 0));
        while (i < schema.length) {
            while (remaining.length && remaining[remaining.length - 1] === 0) remaining.pop();
            if (!remaining.length) break;
            remaining[remaining.length - 1]--;
            const children = Number(schema[i].num_children || 0);
            i++;
            if (children > 0) {
                remaining.push(children);
                if (remaining.length > maxDepth) maxDepth = remaining.length;
                if (maxDepth > LIMITS.SCHEMA_DEPTH) throw new DataError('limit', 'The schema is nested more than ' + LIMITS.SCHEMA_DEPTH + ' levels deep, which the viewer refuses.');
            }
        }
        if (i !== schema.length) throw new DataError('schema', 'The Parquet schema does not match its own child counts, so the file is damaged.');
        const top = Number(schema[0].num_children || 0);
        if (top > LIMITS.COLUMNS) throw new DataError('limit', 'The file has ' + top + ' columns, above the limit of ' + LIMITS.COLUMNS + '.');
        return { depth: maxDepth, columns: top };
    }

    /**
     * Cross-checks row groups against the file: row counts, absurd sizes and byte ranges outside the file.
     * Returns { rowGroupRows: number[], numRows }.
     */
    function checkParquetMetadata(meta, fileSize) {
        const groups = meta.row_groups || [];
        if (groups.length > LIMITS.ROW_GROUPS) throw new DataError('limit', 'The file has ' + groups.length + ' row groups, above the limit of ' + LIMITS.ROW_GROUPS + '.');
        const rowGroupRows = [];
        let total = 0;
        for (let g = 0; g < groups.length; g++) {
            const rows = Number(groups[g].num_rows);
            if (!Number.isSafeInteger(rows) || rows < 0) throw new DataError('rows', 'Row group ' + g + ' claims an impossible number of rows.');
            total += rows;
            if (total > LIMITS.ROWS) throw new DataError('limit', 'The file claims more than ' + LIMITS.ROWS.toLocaleString('en-US') + ' rows, which is not plausible; it is damaged or hostile.');
            rowGroupRows.push(rows);
            for (const chunk of groups[g].columns || []) {
                const m = chunk.meta_data;
                if (!m) continue;
                const start = Number(m.dictionary_page_offset != null && m.dictionary_page_offset > 0n ? m.dictionary_page_offset : m.data_page_offset);
                const size = Number(m.total_compressed_size);
                if (!Number.isFinite(start) || !Number.isFinite(size) || start < 4 || size < 0 || start + size > fileSize) {
                    throw new DataError('range', 'A column chunk in row group ' + g + ' points outside the file, so the file is truncated or damaged.');
                }
            }
        }
        const declared = Number(meta.num_rows);
        if (Number.isFinite(declared) && declared !== total) throw new DataError('rows', 'The footer says ' + declared + ' rows but the row groups hold ' + total + '. The file is damaged.');
        return { rowGroupRows, numRows: total };
    }

    /** Wraps a decompressor so a page that claims or yields more than the cap is refused before any memory is committed. */
    function capDecompressor(fn, cap = LIMITS.PAGE_BYTES) {
        return (input, outputLength) => {
            if (!Number.isSafeInteger(outputLength) || outputLength < 0) throw new DataError('page', 'A data page has an invalid size.');
            if (outputLength > cap) throw new DataError('bomb', 'A data page claims ' + formatBytes(outputLength) + ' once decompressed, above the ' + formatBytes(cap) + ' page limit. The file is refused.');
            const out = fn(input, outputLength);
            if (out && out.length > cap) throw new DataError('bomb', 'A data page inflated beyond the page limit and was refused.');
            return out;
        };
    }

    // ------------------------------------------------------------------ windows and planning

    /** Height of the scroll area. Above MAX_SCROLL_PX the scroll position is scaled to the row count. */
    function spacerHeight(rows, rowHeight = ROW_HEIGHT, maxPx = MAX_SCROLL_PX) {
        return Math.min(rows * rowHeight, maxPx);
    }

    const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

    /** First row for a scroll position. Exact when the rows fit, proportional when the scroll area is scaled. */
    function firstRowForScroll(scrollTop, rows, viewHeight, rowHeight = ROW_HEIGHT, maxPx = MAX_SCROLL_PX) {
        if (rows <= 0) return 0;
        const spacer = spacerHeight(rows, rowHeight, maxPx);
        const visible = Math.ceil(viewHeight / rowHeight);
        const lastFirst = Math.max(0, rows - visible);
        if (spacer === rows * rowHeight) return clamp(Math.floor(scrollTop / rowHeight), 0, lastFirst);
        const maxScroll = Math.max(1, spacer - viewHeight);
        return clamp(Math.round((scrollTop / maxScroll) * lastFirst), 0, lastFirst);
    }

    /** The scroll position that puts a row first. Inverse of firstRowForScroll. */
    function scrollForFirstRow(row, rows, viewHeight, rowHeight = ROW_HEIGHT, maxPx = MAX_SCROLL_PX) {
        if (rows <= 0) return 0;
        const spacer = spacerHeight(rows, rowHeight, maxPx);
        const visible = Math.ceil(viewHeight / rowHeight);
        const lastFirst = Math.max(0, rows - visible);
        if (spacer === rows * rowHeight) return clamp(row, 0, lastFirst) * rowHeight;
        const maxScroll = Math.max(1, spacer - viewHeight);
        return lastFirst === 0 ? 0 : Math.round((clamp(row, 0, lastFirst) / lastFirst) * maxScroll);
    }

    /** Rows to draw: the visible ones plus a margin, never outside the table. */
    function visibleWindow(first, viewHeight, rows, rowHeight = ROW_HEIGHT, overscan = 4) {
        const visible = Math.ceil(viewHeight / rowHeight);
        const start = clamp(first - overscan, 0, Math.max(0, rows));
        const end = clamp(first + visible + overscan, 0, Math.max(0, rows));
        return { start, end };
    }

    /** Index of the row group that holds a row, by binary search over the cumulative starts. */
    function locateGroup(starts, row) {
        let lo = 0;
        let hi = starts.length - 1;
        while (lo < hi) {
            const mid = (lo + hi + 1) >> 1;
            if (starts[mid] <= row) lo = mid; else hi = mid - 1;
        }
        return lo;
    }

    /** Cumulative first-row numbers for row groups. */
    function groupStarts(rowGroupRows) {
        const starts = new Array(rowGroupRows.length);
        let sum = 0;
        for (let i = 0; i < rowGroupRows.length; i++) { starts[i] = sum; sum += rowGroupRows[i]; }
        return starts;
    }

    /**
     * Which row groups a row range [start, end) needs, with the part of each that is wanted.
     * Empty groups are skipped. Used to fetch only what is on screen.
     */
    function planRowGroups(rowGroupRows, start, end) {
        const out = [];
        if (!(end > start) || rowGroupRows.length === 0) return out;
        const starts = groupStarts(rowGroupRows);
        let g = locateGroup(starts, start);
        for (; g < rowGroupRows.length && starts[g] < end; g++) {
            if (rowGroupRows[g] === 0) continue;
            const from = Math.max(start, starts[g]);
            const to = Math.min(end, starts[g] + rowGroupRows[g]);
            if (to > from) out.push({ group: g, groupStart: starts[g], groupRows: rowGroupRows[g], from, to });
        }
        return out;
    }

    /** True when decoding the planned groups for this many columns stays inside the cell budget. */
    function withinDecodeBudget(plan, columnCount, budget = LIMITS.DECODE_CELLS) {
        for (const part of plan) if (part.groupRows * Math.max(1, columnCount) > budget) return part;
        return null;
    }

    /** Sorting and filtering exist only when every row fits in memory. Returns true when allowed. */
    function canSortAndFilter(rows, columns) {
        return rows > 0 && rows <= LIMITS.SORT_ROWS && rows * Math.max(1, columns) <= LIMITS.SORT_CELLS;
    }

    /**
     * A cache of fixed-size row blocks in front of a fetcher. `fetch(start, end)` returns rows (arrays) for the
     * range. Neighbouring missing blocks are fetched in one call. Least recently used blocks are dropped.
     */
    function createBlockCache(fetch, options = {}) {
        const block = options.block || BLOCK_ROWS;
        const max = options.max || 64;
        const blocks = new Map();
        let generation = 0;
        const get = async (start, end, total) => {
            const first = Math.floor(start / block);
            const last = Math.floor((end - 1) / block);
            let i = first;
            while (i <= last) {
                if (blocks.has(i)) { i++; continue; }
                let j = i;
                while (j + 1 <= last && !blocks.has(j + 1)) j++;
                const from = i * block;
                const to = Math.min(total, (j + 1) * block);
                const rows = await fetch(from, to);
                for (let b = i; b <= j; b++) blocks.set(b, rows.slice((b - i) * block, (b - i + 1) * block));
                i = j + 1;
            }
            const out = [];
            for (let b = first; b <= last; b++) {
                const rows = blocks.get(b);
                blocks.delete(b);
                blocks.set(b, rows);
                const base = b * block;
                for (let r = Math.max(start, base); r < Math.min(end, base + block); r++) out.push(rows[r - base]);
            }
            while (blocks.size > max) blocks.delete(blocks.keys().next().value);
            generation++;
            return out;
        };
        return { get, clear: () => blocks.clear(), size: () => blocks.size, generation: () => generation };
    }

    // ------------------------------------------------------------------ value formatting

    function formatBytes(n) {
        if (!Number.isFinite(n)) return String(n);
        if (n < 1024) return n + ' B';
        if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
        if (n < 1024 * 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB';
        return (n / 1024 / 1024 / 1024).toFixed(2) + ' GB';
    }

    /** Hex of the first `max` bytes, with a note of the total size. */
    function binaryPreview(bytes, max = 16) {
        const parts = [];
        const n = Math.min(bytes.length, max);
        for (let i = 0; i < n; i++) parts.push(hex2(bytes[i]));
        return { size: bytes.length, hex: parts.join(' ') + (bytes.length > max ? ' ...' : '') };
    }

    function fullHex(bytes, max = 4096) {
        let out = '';
        const n = Math.min(bytes.length, max);
        for (let i = 0; i < n; i++) out += hex2(bytes[i]) + (i % 16 === 15 ? '\n' : ' ');
        return out.trimEnd() + (bytes.length > max ? '\n... (' + (bytes.length - max) + ' more bytes)' : '');
    }

    /** A decimal integer (BigInt, possibly negative) with the point placed by `scale`. Exact for any size. */
    function formatDecimal(unscaled, scale) {
        const negative = unscaled < 0n;
        let digits = (negative ? -unscaled : unscaled).toString();
        if (!scale || scale <= 0) return (negative ? '-' : '') + digits + (scale < 0 ? '0'.repeat(-scale) : '');
        if (digits.length <= scale) digits = '0'.repeat(scale - digits.length + 1) + digits;
        return (negative ? '-' : '') + digits.slice(0, digits.length - scale) + '.' + digits.slice(digits.length - scale);
    }

    /** Little-endian two's complement words (Arrow decimals) to a BigInt. */
    function bigIntFromWords(words) {
        let v = 0n;
        for (let i = words.length - 1; i >= 0; i--) v = (v << 32n) | BigInt(words[i] >>> 0);
        const bits = BigInt(words.length * 32);
        return v >= 1n << (bits - 1n) ? v - (1n << bits) : v;
    }

    const pad = (n, w = 2) => String(n).padStart(w, '0');

    /** ISO text for nanoseconds since the epoch (BigInt). `zone` adds Z. Years outside 0000 to 9999 get a sign. */
    function formatNanos(nanos, options = {}) {
        const NS_PER_MS = 1000000n;
        let ms = nanos / NS_PER_MS;
        let rest = nanos % NS_PER_MS;
        if (rest < 0n) { rest += NS_PER_MS; ms -= 1n; }
        const date = new Date(Number(ms));
        if (Number.isNaN(date.getTime())) return String(nanos) + ' ns';
        const y = date.getUTCFullYear();
        const year = y >= 0 && y <= 9999 ? pad(y, 4) : (y < 0 ? '-' : '+') + pad(Math.abs(y), 6);
        const fractionNs = pad(date.getUTCMilliseconds(), 3) + pad(Number(rest), 6);
        const unit = options.unit || 'ns';
        const fraction = unit === 'ms' ? fractionNs.slice(0, 3) : unit === 'us' ? fractionNs.slice(0, 6) : unit === 's' ? '' : fractionNs;
        return year + '-' + pad(date.getUTCMonth() + 1) + '-' + pad(date.getUTCDate()) + 'T' + pad(date.getUTCHours()) + ':' + pad(date.getUTCMinutes()) + ':' + pad(date.getUTCSeconds()) + (fraction ? '.' + fraction : '') + (options.zone ? 'Z' : '');
    }

    const UNIT_NANOS = { s: 1000000000n, ms: 1000000n, us: 1000n, ns: 1n };

    /** A timestamp the readers hand over: a count of `unit` since the epoch, kept as a BigInt so nothing rounds. */
    const makeTimestamp = (count, unit) => ({ __uvTimestamp: true, count: BigInt(count), unit });
    const isTimestamp = (v) => v !== null && typeof v === 'object' && v.__uvTimestamp === true;

    /** The same moment written in a named time zone, or null when the zone is unknown to this browser. */
    function formatInZone(ts, zone) {
        try {
            const ms = Number((ts.count * UNIT_NANOS[ts.unit]) / 1000000n);
            return new Intl.DateTimeFormat('en-CA', { timeZone: zone, dateStyle: 'short', timeStyle: 'medium', hourCycle: 'h23' }).format(new Date(ms)) + ' ' + zone;
        } catch {
            return null;
        }
    }

    /**
     * Turns any value from a reader into a plain tree of strings, numbers, BigInts, booleans, null, arrays, Maps
     * and objects, within the caps. Arrow vectors, struct rows and typed arrays are unwrapped. Never throws.
     */
    function toPlain(value, depth = 0, budget = { items: LIMITS.TREE_ITEMS * 20 }) {
        if (value === null || value === undefined) return null;
        const t = typeof value;
        if (t === 'string' || t === 'number' || t === 'bigint' || t === 'boolean') return value;
        if (t === 'function' || t === 'symbol') return String(value);
        if (value instanceof Date || isTimestamp(value) || value instanceof Uint8Array) return value;
        if (depth >= LIMITS.TREE_DEPTH) return '[nesting too deep]';
        if (ArrayBuffer.isView(value)) {
            const out = [];
            const n = Math.min(value.length, LIMITS.TREE_ITEMS);
            for (let i = 0; i < n; i++) out.push(value[i]);
            if (value.length > n) out.push('... ' + (value.length - n) + ' more');
            return out;
        }
        if (value instanceof Map) {
            const out = new Map();
            let i = 0;
            for (const [k, v] of value) {
                if (i++ >= LIMITS.TREE_ITEMS) { out.set('...', (value.size - LIMITS.TREE_ITEMS) + ' more'); break; }
                out.set(plainKey(k), toPlain(v, depth + 1, budget));
            }
            return out;
        }
        const arrayLike = Array.isArray(value) ? value : (typeof value.toArray === 'function' && typeof value.length === 'number' ? value : null);
        if (arrayLike) {
            const len = arrayLike.length;
            const n = Math.min(len, LIMITS.TREE_ITEMS);
            const out = [];
            const source = Array.isArray(arrayLike) ? arrayLike : null;
            for (let i = 0; i < n && budget.items-- > 0; i++) out.push(toPlain(source ? source[i] : arrayLike.get(i), depth + 1, budget));
            if (len > n) out.push('... ' + (len - n) + ' more');
            return out;
        }
        if (typeof value.toJSON === 'function') {
            try {
                const json = value.toJSON();
                if (json !== value) return toPlain(json, depth + 1, budget);
            } catch { /* fall through to the own properties */ }
        }
        const out = {};
        let i = 0;
        for (const key of Object.keys(value)) {
            if (i++ >= LIMITS.TREE_ITEMS) { out['...'] = (Object.keys(value).length - LIMITS.TREE_ITEMS) + ' more'; break; }
            out[key] = toPlain(value[key], depth + 1, budget);
        }
        return out;
    }

    const plainKey = (k) => (typeof k === 'string' ? k : typeof k === 'bigint' || typeof k === 'number' ? String(k) : String(toText(k)));

    function toText(v) {
        const plain = toPlain(v);
        return plain !== null && typeof plain === 'object' && !(plain instanceof Date) && !(plain instanceof Uint8Array) && !isTimestamp(plain) ? stringifyJson(plain) : formatScalar(plain, {}).text;
    }

    /** 14:03:21.250 for a count of `unit` since midnight. */
    function formatTimeOfDay(count, unit) {
        const nanos = BigInt(count) * UNIT_NANOS[unit];
        const day = 86400000000000n;
        const n = ((nanos % day) + day) % day;
        const secs = n / 1000000000n;
        const frac = unit === 's' ? '' : '.' + pad(Number(n % 1000000000n), 9).slice(0, unit === 'ms' ? 3 : unit === 'us' ? 6 : 9);
        return pad(Number(secs / 3600n)) + ':' + pad(Number((secs / 60n) % 60n)) + ':' + pad(Number(secs % 60n)) + frac;
    }

    /**
     * Text and kind for one scalar. `col` carries what the schema knows: { decimalScale, decimalApprox, tz, utc }.
     * kind is one of null, nan, number, string, boolean, date, binary, nested, so the page can style them apart.
     */
    function formatScalar(value, col = {}) {
        if (value === null || value === undefined) return { text: 'null', kind: 'null' };
        if (col.timeUnit && (typeof value === 'number' || typeof value === 'bigint')) return { text: formatTimeOfDay(value, col.timeUnit), kind: 'date' };
        if (col.durationUnit && (typeof value === 'number' || typeof value === 'bigint')) return { text: value.toString() + ' ' + col.durationUnit, kind: 'number' };
        if (typeof value === 'bigint') {
            return { text: col.decimalScale != null ? formatDecimal(value, col.decimalScale) : value.toString(), kind: 'number' };
        }
        if (typeof value === 'number') {
            if (Number.isNaN(value)) return { text: 'NaN', kind: 'nan' };
            if (!Number.isFinite(value)) return { text: value > 0 ? 'Infinity' : '-Infinity', kind: 'number' };
            if (Object.is(value, -0)) return { text: '-0', kind: 'number' };
            if (col.decimalScale != null && col.decimalScale >= 0 && col.decimalScale <= 100) {
                const text = value.toFixed(col.decimalScale);
                return { text: col.decimalApprox ? '≈' + text : text, kind: 'number', title: col.decimalApprox ? 'Stored with more than 15 digits; the reader converts it to a double, so the digits shown are approximate' : undefined };
            }
            return { text: String(value), kind: 'number' };
        }
        if (typeof value === 'boolean') return { text: value ? 'true' : 'false', kind: 'boolean' };
        if (value instanceof Date) {
            if (Number.isNaN(value.getTime())) return { text: 'Invalid date', kind: 'date' };
            if (col.dateOnly) return { text: value.toISOString().slice(0, 10), kind: 'date' };
            return { text: formatNanos(BigInt(value.getTime()) * 1000000n, { unit: 'ms', zone: col.utc !== false }), kind: 'date' };
        }
        if (isTimestamp(value)) {
            const nanos = value.count * UNIT_NANOS[value.unit];
            const zoned = col.tz ? formatInZone(value, col.tz) : null;
            return { text: formatNanos(nanos, { unit: value.unit, zone: col.utc !== false }), kind: 'date', title: zoned || undefined };
        }
        if (value instanceof Uint8Array) {
            const p = binaryPreview(value);
            return { text: '<' + p.size + ' bytes> ' + p.hex, kind: 'binary' };
        }
        if (typeof value === 'string') return { text: value, kind: 'string' };
        return { text: stringifyJson(toPlain(value)), kind: 'nested' };
    }

    /** One line for a grid cell: control characters made visible, long text cut with the full length noted. */
    function cellText(value, col, maxChars = LIMITS.CELL_CHARS) {
        const f = formatScalar(value, col);
        // eslint-disable-next-line no-control-regex
        let text = f.text.replace(/[\r\n\t]+/g, '↵').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '�');
        const truncated = text.length > maxChars;
        if (truncated) text = text.slice(0, maxChars) + '…';
        return { text, kind: f.kind, truncated, full: f.text, title: f.title };
    }

    // ------------------------------------------------------------------ JSON and CSV text

    function jsonScalar(v) {
        if (v === null || v === undefined) return 'null';
        if (typeof v === 'bigint') return v.toString();
        if (typeof v === 'number') return Number.isFinite(v) ? String(v) : JSON.stringify(Number.isNaN(v) ? 'NaN' : v > 0 ? 'Infinity' : '-Infinity');
        if (typeof v === 'boolean') return v ? 'true' : 'false';
        if (typeof v === 'string') return JSON.stringify(v);
        if (v instanceof Date) return JSON.stringify(Number.isNaN(v.getTime()) ? null : v.toISOString());
        if (isTimestamp(v)) return JSON.stringify(formatNanos(v.count * UNIT_NANOS[v.unit], { unit: v.unit, zone: true }));
        if (v instanceof Uint8Array) return JSON.stringify(fullHex(v, 1 << 20).replace(/\s+/g, ''));
        return null;
    }

    /** JSON text that keeps 64-bit integers exact (BigInt written as plain digits) and writes NaN as the string "NaN". */
    function stringifyJson(value, indent) {
        const walk = (v, level) => {
            const s = jsonScalar(v);
            if (s !== null) return s;
            const nl = indent ? '\n' + ' '.repeat(indent * (level + 1)) : '';
            const end = indent ? '\n' + ' '.repeat(indent * level) : '';
            if (Array.isArray(v)) return v.length ? '[' + nl + v.map((x) => walk(x, level + 1)).join(',' + (nl || '')) + end + ']' : '[]';
            const entries = v instanceof Map ? Array.from(v, ([k, x]) => [plainKey(k), x]) : Object.entries(v);
            return entries.length ? '{' + nl + entries.map(([k, x]) => JSON.stringify(k) + ':' + (indent ? ' ' : '') + walk(x, level + 1)).join(',' + (nl || '')) + end + '}' : '{}';
        };
        return walk(value, 0);
    }

    /** RFC 4180 quoting. Strings that a spreadsheet would run as a formula get a leading apostrophe. */
    function csvField(value, col) {
        const f = formatScalar(toPlainCell(value), col);
        let text = f.kind === 'null' ? '' : f.text;
        if (f.kind === 'string' && /^[=+\-@\t\r]/.test(text)) text = "'" + text;
        return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
    }

    const toPlainCell = (v) => (v !== null && typeof v === 'object' && !(v instanceof Date) && !(v instanceof Uint8Array) && !isTimestamp(v) ? toPlain(v) : v);

    function toCsv(columns, rows) {
        const lines = [columns.map((c) => csvField(c.name, {})).join(',')];
        for (const row of rows) lines.push(columns.map((c, i) => csvField(row[i], c)).join(','));
        return lines.join('\r\n') + '\r\n';
    }

    function toJsonRows(columns, rows) {
        const items = rows.map((row) => {
            const o = {};
            columns.forEach((c, i) => { o[c.name] = toPlain(row[i]); });
            return o;
        });
        return stringifyJson(items, 2) + '\n';
    }

    /** A row range typed by the user, 1-based inclusive ("5-20" or "7"), as zero-based [start, end). Null when invalid. */
    function parseRowRange(text, total, cap = LIMITS.EXPORT_ROWS) {
        const m = /^\s*(\d+)\s*(?:[-–:]\s*(\d+))?\s*$/.exec(String(text));
        if (!m) return null;
        const a = Number(m[1]);
        const b = m[2] === undefined ? a : Number(m[2]);
        if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || a < 1 || b < a || a > total) return null;
        const end = Math.min(b, total);
        if (end - a + 1 > cap) return { error: 'cap', cap };
        return { start: a - 1, end };
    }

    // ------------------------------------------------------------------ sorting

    function kindRank(v) {
        if (v === null || v === undefined) return 5;
        if (typeof v === 'number' && Number.isNaN(v)) return 4;
        return 0;
    }

    /** Total order for one column: nulls last, NaN just before them, numbers and BigInts by value, others by text. */
    function compareValues(a, b) {
        const ra = kindRank(a);
        const rb = kindRank(b);
        if (ra || rb) return ra - rb;
        if ((typeof a === 'number' || typeof a === 'bigint') && (typeof b === 'number' || typeof b === 'bigint')) {
            if (typeof a === typeof b) return a < b ? -1 : a > b ? 1 : 0;
            // A BigInt and a number compare by value without converting the BigInt.
            return a < b ? -1 : a > b ? 1 : 0;
        }
        if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime();
        if (isTimestamp(a) && isTimestamp(b)) {
            const x = a.count * UNIT_NANOS[a.unit];
            const y = b.count * UNIT_NANOS[b.unit];
            return x < y ? -1 : x > y ? 1 : 0;
        }
        const sa = formatScalar(toPlainCell(a), {}).text;
        const sb = formatScalar(toPlainCell(b), {}).text;
        return sa < sb ? -1 : sa > sb ? 1 : 0;
    }

    /** Row order (indexes) sorted by one column, stable. */
    function sortedOrder(values, descending) {
        const order = Array.from({ length: values.length }, (_, i) => i);
        const sign = descending ? -1 : 1;
        order.sort((x, y) => {
            const nx = kindRank(values[x]);
            const ny = kindRank(values[y]);
            if (nx >= 4 || ny >= 4) return nx - ny || x - y;
            return sign * compareValues(values[x], values[y]) || x - y;
        });
        return order;
    }

    return {
        LIMITS, ROW_HEIGHT, MAX_SCROLL_PX, BLOCK_ROWS, DataError, FORMAT_BY_EXTENSION,
        sniffData, checkParquetEnvelope, checkSchemaShape, checkParquetMetadata, capDecompressor,
        spacerHeight, firstRowForScroll, scrollForFirstRow, visibleWindow, locateGroup, groupStarts, planRowGroups, withinDecodeBudget, canSortAndFilter, createBlockCache,
        formatBytes, binaryPreview, fullHex, formatDecimal, bigIntFromWords, formatNanos, formatTimeOfDay, makeTimestamp, isTimestamp, formatInZone,
        toPlain, formatScalar, cellText, stringifyJson, csvField, toCsv, toJsonRows, parseRowRange, compareValues, sortedOrder, asNumber,
    };
});
