/* Data profile: for each column, the type, how many values are missing, how many are different, and the smallest and
 * largest value. Pure logic with no DOM. Everything is bounded: only the first rows are read, at most MAX_CELLS cells in
 * all, and at most MAX_DISTINCT different values are remembered per column (past that the count is a lower bound and
 * says so). Nothing is sent anywhere; the numbers are computed in the page from rows the viewer already holds.
 * Loaded as a classic script (window.UVDataProfile) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVDataProfile = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** Every budget in one place. The tests and the documentation quote these. */
    const LIMITS = Object.freeze({
        /** Rows read, at most. */
        MAX_ROWS: 100000,
        /** Cells (rows x columns) read, at most. A wide file profiles fewer rows. */
        MAX_CELLS: 2000000,
        /** Different values remembered per column. */
        MAX_DISTINCT: 5000,
        /** Characters of a value used to tell values apart and shown as minimum or maximum. */
        MAX_VALUE_CHARS: 80,
        /** Columns profiled. */
        MAX_COLUMNS: 500,
    });

    const INTEGER = /^[+-]?\d{1,30}$/;
    const DECIMAL = /^[+-]?(?:\d+\.\d*|\.\d+|\d+)(?:[eE][+-]?\d+)?$/;
    const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
    const ISO_DATETIME = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/;

    /**
     * What one value is. With `fromText` (CSV and spreadsheet cells, which are all text) a string that reads as a
     * number, a boolean or an ISO date counts as that; otherwise a string is a string.
     * @returns {{ type: string, key: string, compare: * } | null} null for a missing value
     */
    function classify(value, fromText) {
        if (value === null || value === undefined) return null;
        if (typeof value === 'string') {
            if (fromText) {
                const text = value.trim();
                if (text === '') return null;
                if (INTEGER.test(text)) return { type: 'integer', key: String(BigInt(text)), compare: text.length > 15 ? BigInt(text) : Number(text), text };
                if (DECIMAL.test(text)) { const n = Number(text); if (Number.isFinite(n)) return { type: 'number', key: String(n), compare: n, text }; }
                if (/^(true|false)$/i.test(text)) return { type: 'boolean', key: text.toLowerCase(), compare: text.toLowerCase() === 'true' ? 1 : 0, text: text.toLowerCase() };
                if (ISO_DATE.test(text)) return { type: 'date', key: text, compare: text, text };
                if (ISO_DATETIME.test(text)) return { type: 'datetime', key: text, compare: text.replace(' ', 'T'), text };
                return { type: 'string', key: value, compare: value, text: value };
            }
            return { type: 'string', key: value, compare: value, text: value };
        }
        if (typeof value === 'number') {
            if (Number.isNaN(value)) return { type: 'number', key: 'NaN', compare: null };
            return { type: Number.isInteger(value) ? 'integer' : 'number', key: String(value), compare: value, text: String(value) };
        }
        if (typeof value === 'bigint') return { type: 'integer', key: String(value), compare: value, text: String(value) };
        if (typeof value === 'boolean') return { type: 'boolean', key: String(value), compare: value ? 1 : 0, text: String(value) };
        if (value instanceof Date) {
            const time = value.getTime();
            if (Number.isNaN(time)) return null;
            return { type: 'datetime', key: value.toISOString(), compare: value.toISOString(), text: value.toISOString() };
        }
        if (value instanceof Uint8Array) return { type: 'binary', key: '', compare: null };
        if (Array.isArray(value)) return { type: 'array', key: '', compare: null };
        if (typeof value === 'object') {
            // A timestamp object from the data viewer carries its own text; any other object is a nested value.
            if (typeof value.iso === 'string') return { type: 'datetime', key: value.iso, compare: value.iso, text: value.iso };
            return { type: 'object', key: '', compare: null };
        }
        return { type: 'string', key: String(value), compare: String(value), text: String(value) };
    }

    /** The single type name for a column from the counts of each type seen. */
    function resolveType(counts) {
        const names = Object.keys(counts);
        if (names.length === 0) return 'null';
        if (names.length === 1) return names[0];
        const set = new Set(names);
        if (set.size === 2 && set.has('integer') && set.has('number')) return 'number';
        if (set.size === 2 && set.has('date') && set.has('datetime')) return 'datetime';
        return 'mixed';
    }

    const COMPARABLE = new Set(['integer', 'number', 'boolean', 'date', 'datetime', 'string']);

    /** Short text of a minimum or maximum: cut at the character limit. */
    function shown(text, max) {
        return text.length > max ? text.slice(0, max) + '...' : text;
    }

    /**
     * Creates a profiler for columns with the given names. Feed it rows with `add(rowArray)` and read `result()`.
     * @param {string[]} names
     * @param {{ fromText?: boolean, limits?: object }} [options]
     */
    function createProfiler(names, options) {
        const opts = options || {};
        const max = Object.assign({}, LIMITS, opts.limits);
        const fromText = opts.fromText === true;
        const columns = names.slice(0, max.MAX_COLUMNS).map((name) => ({
            name, nulls: 0, count: 0, types: {}, distinct: new Set(), distinctFull: false, keyCut: false, min: null, max: null, rank: null,
        }));
        let rows = 0;
        const rowLimit = Math.max(1, Math.min(max.MAX_ROWS, Math.floor(max.MAX_CELLS / Math.max(1, columns.length))));

        return {
            rowLimit,
            /** Adds one row. Returns false once the row budget is used up, and then ignores the row. */
            add(row) {
                if (rows >= rowLimit) return false;
                rows += 1;
                for (let c = 0; c < columns.length; c++) {
                    const col = columns[c];
                    col.count += 1;
                    const cell = classify(row[c], fromText);
                    if (cell === null) { col.nulls += 1; continue; }
                    col.types[cell.type] = (col.types[cell.type] || 0) + 1;
                    if (cell.key !== '' || cell.type === 'string') {
                        if (!col.distinctFull) {
                            let key = cell.type + ':' + cell.key;
                            if (key.length > max.MAX_VALUE_CHARS + 12) { key = key.slice(0, max.MAX_VALUE_CHARS + 12); col.keyCut = true; }
                            col.distinct.add(key);
                            if (col.distinct.size >= max.MAX_DISTINCT) col.distinctFull = true;
                        }
                    } else {
                        col.distinctFull = true;
                        col.distinct = null;
                    }
                    if (cell.compare !== null && COMPARABLE.has(cell.type)) {
                        const rank = cell.type === 'integer' || cell.type === 'number' ? 0 : cell.type === 'boolean' ? 1 : 2;
                        if (col.rank === null) col.rank = rank;
                        if (col.rank === rank) {
                            if (col.min === null || cell.compare < col.min.value) col.min = { value: cell.compare, text: cell.text };
                            if (col.max === null || cell.compare > col.max.value) col.max = { value: cell.compare, text: cell.text };
                        } else {
                            col.rank = -1;
                        }
                    }
                }
                return true;
            },
            /** The profile so far. */
            result() {
                return {
                    rows,
                    rowLimit,
                    truncated: rows >= rowLimit,
                    columns: columns.map((col) => {
                        const nonNull = col.count - col.nulls;
                        const type = resolveType(col.types);
                        const comparable = col.rank !== null && col.rank !== -1 && type !== 'mixed';
                        const distinctKnown = col.distinct !== null;
                        return {
                            name: col.name,
                            type,
                            count: col.count,
                            nonNull,
                            nulls: col.nulls,
                            distinct: distinctKnown ? col.distinct.size : null,
                            distinctExact: distinctKnown && !col.distinctFull && !col.keyCut,
                            min: comparable && col.min ? shown(col.min.text, max.MAX_VALUE_CHARS) : null,
                            max: comparable && col.max ? shown(col.max.text, max.MAX_VALUE_CHARS) : null,
                        };
                    }),
                };
            },
        };
    }

    /**
     * Profiles rows in blocks, yielding between them so the page stays responsive, and stopping when cancelled.
     * @param {string[]} names
     * @param {{ total: number, read: (start: number, end: number) => Promise<Array<Array<*>>>, fromText?: boolean, block?: number, isCancelled?: () => boolean, onProgress?: (done: number, total: number) => void, yieldNow?: () => Promise<void>, limits?: object }} source
     * @returns {Promise<object & { cancelled: boolean }>}
     */
    async function profileSource(names, source) {
        const profiler = createProfiler(names, { fromText: source.fromText, limits: source.limits });
        const block = source.block || 2000;
        const want = Math.min(source.total, profiler.rowLimit);
        const yieldNow = source.yieldNow || (() => new Promise((resolve) => setTimeout(resolve, 0)));
        for (let start = 0; start < want; start += block) {
            if (source.isCancelled && source.isCancelled()) return Object.assign(profiler.result(), { cancelled: true });
            const rows = await source.read(start, Math.min(want, start + block));
            for (const row of rows) profiler.add(row);
            if (source.onProgress) source.onProgress(Math.min(want, start + block), want);
            await yieldNow();
        }
        const result = profiler.result();
        // The file has more rows than were read: say so even when the row budget itself was not reached.
        result.truncated = source.total > result.rows;
        return Object.assign(result, { cancelled: false, totalRows: source.total });
    }

    return { LIMITS, classify, resolveType, createProfiler, profileSource };
});
