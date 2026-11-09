/* JSON Lines (.jsonl, .ndjson) as a table for the data viewer: one JSON value per line, one row per line.
 * Returns the same source interface as dataSources.js (see its header). Columns are the top-level keys in the order
 * they first appear; a line that is not an object becomes a row with one "value" column. Nested objects and arrays stay
 * values (the row detail tree shows them). Nothing is executed: lines go through JSON.parse only.
 * Numbers are read as JavaScript numbers, so an integer above 2^53 loses its low digits; the file is never changed.
 * Loaded as a classic script (window.UVJsonl) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVJsonl = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MIB = 1024 * 1024;
    /** Every budget the reader enforces. A file that passes one is cut there and says so. */
    const LIMITS = Object.freeze({
        /** Bytes read. A bigger file is refused (the host cap is lower by default). */
        MAX_BYTES: 256 * MIB,
        /** Rows kept. Later lines are not read. */
        MAX_ROWS: 1000000,
        /** One line. A longer line is counted as bad and skipped. */
        MAX_LINE_CHARS: 4 * MIB,
        /** Columns kept. Keys beyond this are left out of the table. */
        MAX_COLUMNS: 500,
        /** Bad lines remembered with their line number and reason. */
        MAX_BAD_SHOWN: 20,
        /** Bytes decoded between two yields to the page. */
        SLICE_BYTES: 4 * MIB,
    });

    class JsonlError extends Error {
        constructor(code, message) {
            super(message);
            this.name = 'DataError';
            this.code = code;
        }
    }

    const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
    const VALUE_COLUMN = 'value';

    /** The JSON type of a value: null, boolean, number, string, array or object. */
    function jsonType(value) {
        if (value === null) return 'null';
        if (Array.isArray(value)) return 'array';
        return typeof value;
    }

    /** One type name for a column from the set of types seen: a single type, or "mixed". Null alone is "null". */
    function columnType(seen) {
        const types = Array.from(seen).filter((t) => t !== 'null');
        if (types.length === 0) return 'null';
        return types.length === 1 ? types[0] : 'mixed';
    }

    /**
     * Reads JSON Lines bytes into rows. Blank lines are ignored. A line that is not valid JSON, or is too long, is
     * skipped and counted; the first few are kept with the line number.
     * @param {Uint8Array} bytes
     * @param {{ limits?: object, yieldNow?: () => Promise<void> }} [options]
     * @returns {Promise<{ columns: string[], types: string[], nullable: boolean[], rows: Array<Array<*>>, lines: number, bad: number, badShown: Array<{ line: number, reason: string }>, truncated: boolean, droppedKeys: boolean }>}
     */
    async function parseJsonl(bytes, options) {
        const opts = options || {};
        const max = Object.assign({}, LIMITS, opts.limits);
        const yieldNow = opts.yieldNow || (() => new Promise((resolve) => setTimeout(resolve, 0)));
        if (bytes.length > max.MAX_BYTES) throw new JsonlError('limit', 'This file is ' + Math.round(bytes.length / MIB) + ' MB, above the ' + Math.round(max.MAX_BYTES / MIB) + ' MB limit for JSON Lines.');
        const decoder = new TextDecoder('utf-8');
        const columns = [];
        const index = new Map();
        const seenTypes = [];
        const nullable = [];
        const objects = [];
        const badShown = [];
        let bad = 0;
        let lines = 0;
        let droppedKeys = false;
        let truncated = false;
        let carry = '';
        let start = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;

        const noteBad = (reason) => {
            bad += 1;
            if (badShown.length < max.MAX_BAD_SHOWN) badShown.push({ line: lines, reason });
        };

        function addLine(text) {
            lines += 1;
            const trimmed = text.trim();
            if (trimmed === '') return;
            if (text.length > max.MAX_LINE_CHARS) { noteBad('the line is longer than ' + max.MAX_LINE_CHARS.toLocaleString('en-US') + ' characters'); return; }
            let value;
            try {
                value = JSON.parse(trimmed);
            } catch (error) {
                noteBad(String((error && error.message) || error).slice(0, 120));
                return;
            }
            if (objects.length >= max.MAX_ROWS) { truncated = true; return; }
            objects.push(value);
            const row = value !== null && typeof value === 'object' && !Array.isArray(value) ? value : { [VALUE_COLUMN]: value };
            for (const key of Object.keys(row)) {
                let at = index.get(key);
                if (at === undefined) {
                    if (columns.length >= max.MAX_COLUMNS) { droppedKeys = true; continue; }
                    at = columns.length;
                    index.set(key, at);
                    columns.push(key);
                    seenTypes.push(new Set());
                    nullable.push(false);
                }
                seenTypes[at].add(jsonType(row[key]));
            }
        }

        while (start < bytes.length && !truncated) {
            const end = Math.min(bytes.length, start + max.SLICE_BYTES);
            const chunk = carry + decoder.decode(bytes.subarray(start, end), { stream: end < bytes.length });
            start = end;
            const pieces = chunk.split('\n');
            carry = pieces.pop();
            for (const piece of pieces) {
                addLine(piece.endsWith('\r') ? piece.slice(0, -1) : piece);
                if (truncated) break;
            }
            // A line without an end may be longer than the limit; stop holding it once it has passed the limit.
            if (carry.length > max.MAX_LINE_CHARS) {
                lines += 1;
                noteBad('the line is longer than ' + max.MAX_LINE_CHARS.toLocaleString('en-US') + ' characters');
                carry = '';
                // Skip to the next line break in the following slices.
                while (start < bytes.length) {
                    const at = bytes.indexOf(10, start);
                    if (at >= 0) { start = at + 1; break; }
                    start = bytes.length;
                }
            }
            await yieldNow();
        }
        if (!truncated && carry !== '') addLine(carry.endsWith('\r') ? carry.slice(0, -1) : carry);

        const rows = objects.map((value) => {
            const row = value !== null && typeof value === 'object' && !Array.isArray(value) ? value : { [VALUE_COLUMN]: value };
            return columns.map((name, c) => {
                if (!has(row, name)) { nullable[c] = true; return null; }
                if (row[name] === null) nullable[c] = true;
                return row[name];
            });
        });
        return { columns, types: seenTypes.map(columnType), nullable, rows, lines, bad, badShown, truncated, droppedKeys };
    }

    /** True when the bytes look like JSON Lines: the first non-blank line starts a JSON value ('{' or '[' or a scalar) and parses. */
    function looksLikeJsonl(bytes) {
        const head = new TextDecoder('utf-8').decode(bytes.subarray(0, Math.min(bytes.length, 65536)));
        const first = head.split('\n').map((l) => l.trim()).find((l) => l !== '');
        if (first === undefined) return true;
        try { JSON.parse(first); return true; } catch { return false; }
    }

    /** Builds the data viewer's source from JSON Lines bytes. */
    async function openJsonl(bytes, options) {
        const parsed = await parseJsonl(bytes, options);
        if (parsed.rows.length === 0 && parsed.bad > 0) {
            throw new JsonlError('parse', 'No line of this file is valid JSON. The first problem: line ' + parsed.badShown[0].line + ', ' + parsed.badShown[0].reason + '.');
        }
        const columns = parsed.columns.length ? parsed.columns : [VALUE_COLUMN];
        const sourceColumns = columns.map((name, i) => ({ name, type: parsed.types[i] || 'null', nullable: parsed.nullable[i] !== false, hints: {} }));
        const warnings = [];
        if (parsed.truncated) warnings.push('rowlimit');
        if (parsed.bad > 0) warnings.push('badlines');
        if (parsed.droppedKeys) warnings.push('columnlimit');
        return {
            format: 'jsonl',
            numRows: parsed.rows.length,
            columns: sourceColumns,
            schemaRows: sourceColumns.map((c) => ({ depth: 0, name: c.name, type: c.type, nullable: c.nullable, note: '' })),
            info: [
                ['Format', 'JSON Lines (one JSON value per line)'],
                ['Rows', parsed.rows.length.toLocaleString('en-US')],
                ['Columns', String(sourceColumns.length)],
                ['Lines read', parsed.lines.toLocaleString('en-US')],
                ['Skipped lines', parsed.bad.toLocaleString('en-US')],
            ],
            metadata: parsed.badShown.map((b) => ['Line ' + b.line, b.reason]),
            groups: [],
            warnings,
            async read(start, end, columnIndexes) {
                return parsed.rows.slice(start, end).map((row) => columnIndexes.map((c) => (c < row.length ? row[c] : null)));
            },
            destroy() { parsed.rows.length = 0; },
        };
    }

    return { LIMITS, JsonlError, parseJsonl, openJsonl, looksLikeJsonl, jsonType, columnType, VALUE_COLUMN };
});
