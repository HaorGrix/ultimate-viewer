/* global MessageChannel, performance */
/* Large delimited text (CSV and TSV) held as text, not as cell objects. The file is decoded and scanned in
 * short slices (never more than about 30 ms of work between two yields), and only a row index is built: one
 * 32-bit offset per row. A cell is cut out of its row when the grid draws it, so a 1,000,000-row file costs the
 * decoded text plus 4 MB, not millions of objects. Edits live in a small overlay. Saving writes every
 * untouched row byte for byte and re-quotes only the rows that were edited.
 *
 * Also here: the time-slice helper and a cooperative merge sort that the grid uses for sorting and filtering
 * big sheets without freezing the page.
 *
 * Loaded as a classic script (window.UVSheetText) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVSheetText = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** A sheet holds at most this many rows and columns (the xlsx limits). Beyond them the table is cut and opens read-only. */
    const MAX_ROWS = 1048576;
    const MAX_COLS = 16384;
    /** Files above this size use the text table instead of a workbook of cell objects. */
    const LARGE_TEXT_BYTES = 1024 * 1024;
    /** The longest the main thread works before it yields. */
    const SLICE_MS = 30;
    const DECODE_STEP = 4 * 1024 * 1024;
    const SCAN_STEP = 1 << 20;

    const QUOTE = 34;
    const LF = 10;
    const CR = 13;

    function defaultYield() {
        return new Promise((resolve) => {
            if (typeof MessageChannel === 'undefined') { setTimeout(resolve, 0); return; }
            const channel = new MessageChannel();
            channel.port1.onmessage = () => { channel.port1.close(); resolve(); };
            channel.port2.postMessage(0);
        });
    }

    /**
     * Cooperative time slicing: call `await slicer.tick()` often inside a long loop; it yields to the page only
     * when the current slice has used up its time. `longest()` is the longest slice seen, which tests assert on.
     * @param {{ sliceMs?: number, yieldFn?: () => Promise<void>, now?: () => number }} [options]
     */
    function createSlicer(options) {
        const opts = options || {};
        const sliceMs = opts.sliceMs || SLICE_MS;
        const yieldFn = opts.yieldFn || defaultYield;
        const now = opts.now || (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
        let last = now();
        let longest = 0;
        return {
            async tick() {
                const used = now() - last;
                if (used < sliceMs) return;
                if (used > longest) longest = used;
                await yieldFn();
                last = now();
            },
            longest: () => longest,
        };
    }

    // ---- decoding -------------------------------------------------------------------------------

    /**
     * Decodes file bytes to text in slices, with the byte order mark rules of UVFormats.decodeTextFile: UTF-8 with
     * or without a mark, UTF-16 with a mark, and Windows-1252 for bytes that are not valid UTF-8.
     * @returns {Promise<{ text: string, bom: 'none' | 'utf-8' | 'utf-16le' | 'utf-16be' }>}
     */
    async function decodeChunked(bytes, slicer, onProgress) {
        let bom = 'none';
        let start = 0;
        let label = 'utf-8';
        if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) { bom = 'utf-8'; start = 3; }
        else if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) { bom = 'utf-16le'; start = 2; label = 'utf-16le'; }
        else if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) { bom = 'utf-16be'; start = 2; label = 'utf-16be'; }

        async function run(name, fatal) {
            const decoder = new TextDecoder(name, { fatal });
            const pieces = [];
            for (let p = start; p < bytes.length; p += DECODE_STEP) {
                const end = Math.min(bytes.length, p + DECODE_STEP);
                pieces.push(decoder.decode(bytes.subarray(p, end), { stream: end < bytes.length }));
                if (onProgress) onProgress((end - start) / Math.max(1, bytes.length - start));
                await slicer.tick();
            }
            return pieces.join('');
        }

        let text;
        if (bom === 'none') {
            try { text = await run('utf-8', true); } catch { text = await run('windows-1252', false); }
        } else {
            text = await run(label, false);
        }
        return { text, bom };
    }

    // ---- fields ---------------------------------------------------------------------------------

    /** Splits one row into its raw fields (quotes kept). A quote opens a quoted field only at the start of a field. */
    function splitRaw(line, delimiter) {
        if (line.indexOf('"') < 0) return line.split(delimiter);
        const d = delimiter.charCodeAt(0);
        const out = [];
        let fieldStart = 0;
        let atStart = true;
        let inQuote = false;
        for (let i = 0; i < line.length; i++) {
            const c = line.charCodeAt(i);
            if (inQuote) {
                if (c === QUOTE) {
                    if (i + 1 < line.length && line.charCodeAt(i + 1) === QUOTE) i++;
                    else inQuote = false;
                }
            } else if (c === d) {
                out.push(line.slice(fieldStart, i));
                fieldStart = i + 1;
                atStart = true;
                continue;
            } else if (c === QUOTE && atStart) {
                inQuote = true;
            }
            atStart = false;
        }
        out.push(line.slice(fieldStart));
        return out;
    }

    /** The value of a raw field: outer quotes removed and doubled quotes collapsed. */
    function unquote(raw) {
        if (raw.length === 0 || raw.charCodeAt(0) !== QUOTE) return raw;
        const body = raw.length > 1 && raw.charCodeAt(raw.length - 1) === QUOTE ? raw.slice(1, -1) : raw.slice(1);
        return body.indexOf('"') < 0 ? body : body.replace(/""/g, '"');
    }

    /** Quotes a value when it holds the delimiter, a quote or a line break. */
    function quoteField(text, delimiter) {
        if (text.indexOf(delimiter) < 0 && text.indexOf('"') < 0 && text.indexOf('\n') < 0 && text.indexOf('\r') < 0) return text;
        return '"' + text.replace(/"/g, '""') + '"';
    }

    // ---- scanning -------------------------------------------------------------------------------

    /**
     * Finds where every row starts. Quote aware, so a line break inside quotes does not start a row. Stops at
     * MAX_ROWS (`truncated`). Also counts the widest row and which line ending the file mostly uses.
     */
    async function indexRows(text, delimiter, slicer, onProgress) {
        const len = text.length;
        const d = delimiter.charCodeAt(0);
        let starts = new Uint32Array(1 << 16);
        let n = 0;
        let widest = 1;
        let fields = 1;
        let crlf = 0;
        let lf = 0;
        let inQuote = false;
        let atStart = true;
        let truncated = false;
        let trailingEol = false;
        let sentinel = len + 1;
        if (len > 0) starts[n++] = 0;

        let i = 0;
        scan:
        while (i < len) {
            const end = Math.min(len, i + SCAN_STEP);
            for (; i < end; i++) {
                const c = text.charCodeAt(i);
                if (inQuote) {
                    if (c === QUOTE) {
                        if (i + 1 < len && text.charCodeAt(i + 1) === QUOTE) i++;
                        else inQuote = false;
                    }
                    atStart = false;
                    continue;
                }
                if (c === LF) {
                    if (i > 0 && text.charCodeAt(i - 1) === CR) crlf++; else lf++;
                    if (fields > widest) widest = fields;
                    fields = 1;
                    atStart = true;
                    if (i + 1 >= len) { trailingEol = true; sentinel = len; break scan; }
                    if (n >= MAX_ROWS) { truncated = true; sentinel = i + 1; break scan; }
                    if (n === starts.length) { const grown = new Uint32Array(n * 2); grown.set(starts); starts = grown; }
                    starts[n++] = i + 1;
                    continue;
                }
                if (c === d) { fields++; atStart = true; continue; }
                if (c === QUOTE && atStart) inQuote = true;
                atStart = false;
            }
            if (onProgress) onProgress(i / len);
            await slicer.tick();
        }
        if (fields > widest) widest = fields;
        if (n === starts.length) { const grown = new Uint32Array(n + 1); grown.set(starts); starts = grown; }
        starts[n] = sentinel;
        return { starts, rowCount: n, colCount: Math.min(widest, MAX_COLS), eol: crlf > lf ? '\r\n' : '\n', trailingEol, truncated };
    }

    // ---- the table ------------------------------------------------------------------------------

    const ROW_CACHE = 512;

    function createTextTable(text, index, delimiter) {
        const { starts, rowCount } = index;
        let colCount = index.colCount;
        /** @type {Map<number, Map<number, string>>} row -> column -> text */
        const rowEdits = new Map();
        const cache = new Map();

        function rawRow(r) {
            if (r < 1 || r > rowCount) return '';
            const s = starts[r - 1];
            let e = starts[r] - 1;
            if (e > s && text.charCodeAt(e - 1) === CR) e--;
            return text.slice(s, e);
        }

        function rawFields(r) {
            return splitRaw(rawRow(r), delimiter);
        }

        /** The original text of every field of a row, from a small cache of recently drawn rows. */
        function originalFields(r) {
            let hit = cache.get(r);
            if (hit) return hit;
            hit = rawFields(r).map(unquote);
            cache.set(r, hit);
            if (cache.size > ROW_CACHE) cache.delete(cache.keys().next().value);
            return hit;
        }

        function original(r, c) {
            const f = originalFields(r);
            return c >= 1 && c <= f.length ? f[c - 1] : '';
        }

        function get(r, c) {
            const edits = rowEdits.get(r);
            if (edits) {
                const own = edits.get(c);
                if (own !== undefined) return own;
            }
            return original(r, c);
        }

        /** Sets a cell and returns what it held. Setting the original text again removes the edit. */
        function set(r, c, value) {
            const previous = get(r, c);
            if (value === previous) return previous;
            let edits = rowEdits.get(r);
            if (value === original(r, c)) {
                if (edits) {
                    edits.delete(c);
                    if (edits.size === 0) rowEdits.delete(r);
                }
                return previous;
            }
            if (!edits) { edits = new Map(); rowEdits.set(r, edits); }
            edits.set(c, value);
            if (c > colCount) colCount = Math.min(MAX_COLS, c);
            return previous;
        }

        /** Columns of a row that contain the lower-case needle. Rows without edits are rejected by one string search first. */
        function searchRow(r, needle) {
            if (!rowEdits.has(r) && needle.indexOf('"') < 0 && rawRow(r).toLowerCase().indexOf(needle) < 0) return [];
            const out = [];
            const width = Math.max(originalFields(r).length, ...(rowEdits.has(r) ? rowEdits.get(r).keys() : []));
            for (let c = 1; c <= width; c++) if (get(r, c).toLowerCase().indexOf(needle) >= 0) out.push(c);
            return out;
        }

        function editedRow(r) {
            const edits = rowEdits.get(r);
            const raw = rawFields(r);
            let width = raw.length;
            for (const c of edits.keys()) if (c > width) width = c;
            const cells = [];
            for (let c = 1; c <= width; c++) {
                const own = edits.get(c);
                cells.push(own === undefined ? (c <= raw.length ? raw[c - 1] : '') : quoteField(own, delimiter));
            }
            return cells.join(delimiter);
        }

        /**
         * The file as bytes: untouched rows exactly as they were, edited rows re-quoted, the original byte order
         * mark, line ending and final line break kept.
         * @param {{ bom?: string, eol?: string }} format
         */
        async function toBytes(format, slicer, onProgress) {
            const bom = (format && format.bom) || 'none';
            const eol = (format && format.eol) || '\n';
            let lastRow = rowCount;
            for (const r of rowEdits.keys()) if (r > lastRow) lastRow = r;
            const chunks = [];
            let total = bom === 'utf-8' ? 3 : bom === 'none' ? 0 : 2;
            let buffer = [];
            let buffered = 0;
            const encoder = new TextEncoder();
            const flush = () => {
                if (buffer.length === 0) return;
                const part = buffer.join('');
                buffer = [];
                buffered = 0;
                let bytes;
                if (bom === 'utf-16le' || bom === 'utf-16be') {
                    const little = bom === 'utf-16le';
                    bytes = new Uint8Array(part.length * 2);
                    for (let i = 0; i < part.length; i++) {
                        const unit = part.charCodeAt(i);
                        bytes[i * 2] = little ? unit & 0xff : unit >> 8;
                        bytes[i * 2 + 1] = little ? unit >> 8 : unit & 0xff;
                    }
                } else {
                    bytes = encoder.encode(part);
                }
                chunks.push(bytes);
                total += bytes.length;
            };
            for (let r = 1; r <= lastRow; r++) {
                const line = rowEdits.has(r) ? editedRow(r) : rawRow(r);
                buffer.push(line);
                buffered += line.length;
                if (r < lastRow || index.trailingEol) { buffer.push(eol); buffered += eol.length; }
                if (buffered >= 1 << 20) {
                    flush();
                    if (onProgress) onProgress(r / lastRow);
                    await slicer.tick();
                }
            }
            flush();
            const out = new Uint8Array(total);
            let at = 0;
            if (bom === 'utf-8') { out.set([0xef, 0xbb, 0xbf], 0); at = 3; }
            else if (bom === 'utf-16le') { out.set([0xff, 0xfe], 0); at = 2; }
            else if (bom === 'utf-16be') { out.set([0xfe, 0xff], 0); at = 2; }
            for (const chunk of chunks) { out.set(chunk, at); at += chunk.length; }
            return out;
        }

        return {
            delimiter,
            rowCount: () => rowCount,
            colCount: () => colCount,
            truncated: index.truncated,
            get, set, searchRow, toBytes, rawRow,
            isEdited: () => rowEdits.size > 0,
            /** Rough heap use in bytes: the text (one or two bytes a character) and the row index. */
            approxBytes: () => text.length * 2 + starts.byteLength,
        };
    }

    /**
     * Opens delimited bytes as a text table.
     * @param {Uint8Array} bytes
     * @param {'csv' | 'tsv'} ext
     * @param {{ slicer?: object, onProgress?: (fraction: number, phase: 'decode' | 'index') => void }} [options]
     * @returns {Promise<{ table: object, textFormat: { bom: string, eol: string }, slicer: object }>}
     */
    async function openTextTable(bytes, ext, options) {
        const opts = options || {};
        const slicer = opts.slicer || createSlicer();
        const delimiter = ext === 'tsv' ? '\t' : ',';
        const progress = opts.onProgress || (() => {});
        const decoded = await decodeChunked(bytes, slicer, (f) => progress(f * 0.3, 'decode'));
        const index = await indexRows(decoded.text, delimiter, slicer, (f) => progress(0.3 + f * 0.7, 'index'));
        return { table: createTextTable(decoded.text, index, delimiter), textFormat: { bom: decoded.bom, eol: index.eol }, slicer };
    }

    // ---- sorting --------------------------------------------------------------------------------

    /**
     * Sorts row numbers by a comparison, in slices. Bottom-up merge sort, stable. `compare(a, b)` is negative,
     * zero or positive for two row numbers.
     * @param {Uint32Array} rows
     * @returns {Promise<Uint32Array>} the sorted rows (a new array)
     */
    async function sortRows(rows, compare, slicer, onProgress) {
        const n = rows.length;
        let src = Uint32Array.from(rows);
        let dst = new Uint32Array(n);
        let ops = 0;
        let width = 1;
        for (; width < n; width *= 2) {
            for (let lo = 0; lo < n; lo += 2 * width) {
                const mid = Math.min(lo + width, n);
                const hi = Math.min(lo + 2 * width, n);
                let i = lo;
                let j = mid;
                let k = lo;
                while (i < mid && j < hi) {
                    dst[k++] = compare(src[i], src[j]) <= 0 ? src[i++] : src[j++];
                    if ((++ops & 8191) === 0) await slicer.tick();
                }
                while (i < mid) dst[k++] = src[i++];
                while (j < hi) dst[k++] = src[j++];
                if ((++ops & 8191) === 0) await slicer.tick();
            }
            const swap = src; src = dst; dst = swap;
            if (onProgress) onProgress(Math.min(1, Math.log2(width * 2) / Math.max(1, Math.log2(n))));
        }
        return src;
    }

    return {
        MAX_ROWS, MAX_COLS, LARGE_TEXT_BYTES, SLICE_MS,
        createSlicer, decodeChunked, indexRows, createTextTable, openTextTable, sortRows,
        splitRaw, unquote, quoteField,
    };
});
