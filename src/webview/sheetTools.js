/* Spreadsheet tools with no DOM: converting a sheet between CSV, TSV, XLSX and JSON (and saying what each
 * conversion loses), find and replace over cells, and auto-fit column widths. Everything here is plain data in,
 * plain data out, so it runs the same in the page and in Node tests.
 * Loaded as a classic script (window.UVSheetTools) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./cellModel.js'));
    else root.UVSheetTools = factory(root.UVCells);
})(typeof self !== 'undefined' ? self : this, function (Cells) {
    'use strict';

    // ---- conversion -------------------------------------------------------------------------------

    const TARGETS = ['csv', 'tsv', 'xlsx', 'json'];
    /** Most cells a large text table is turned into an XLSX or JSON copy for; a bigger file is converted to CSV or TSV only. */
    const MAX_CONVERT_CELLS = 500000;
    const FORMAT_NAMES = { csv: 'CSV', tsv: 'TSV', xlsx: 'XLSX', json: 'JSON', xls: 'XLS', ods: 'ODS' };
    // The same rule as the cell editor: only plain decimal numbers become numbers ("007" and "1e3" stay text).
    const PLAIN_NUMBER = /^-?((0|[1-9]\d*)(\.\d+)?|\.\d+)$/;

    /** The formats a sheet of the given kind can be saved as a copy in. Never its own kind. */
    function targetsFor(sourceKind) {
        return TARGETS.filter((target) => target !== sourceKind);
    }

    /**
     * What a conversion loses, as English sentences with variables for the page to translate.
     * @param {{ source: string, target: string, sheetCount: number, sheetName: string, formulaCount: number }} info
     * @returns {{ key: string, vars?: object }[]} empty when nothing is lost
     */
    function conversionWarnings(info) {
        const warnings = [];
        const { source, target } = info;
        const toFlat = target === 'csv' || target === 'tsv' || target === 'json';
        if (source === 'xlsx' && toFlat) {
            warnings.push({ key: 'Number and date formats, fonts, colours, borders, column widths and merged cells are not kept in {format}.', vars: { format: FORMAT_NAMES[target] } });
        }
        if (source === 'xlsx' && info.formulaCount > 0 && toFlat) {
            warnings.push({ key: '{count} formulas are written as their last calculated values.', vars: { count: info.formulaCount } });
        }
        if ((source === 'xls' || source === 'ods') && (target === 'xlsx' || toFlat)) {
            warnings.push({ key: 'This viewer reads only the values of {format} files, so the {target} copy holds values without formatting or formulas.', vars: { format: FORMAT_NAMES[source], target: FORMAT_NAMES[target] } });
        }
        if (toFlat && info.sheetCount > 1) {
            warnings.push({ key: 'Only the sheet {name} is written. The other {count} sheets are left out.', vars: { name: info.sheetName, count: info.sheetCount - 1 } });
        }
        return warnings;
    }

    /** A file name for the copy: the source name without its extension, the sheet name when several sheets exist, and the new extension. */
    function exportFileName(sourceName, target, sheetName) {
        const unsafe = /[\\/:*?"<>|\u0000-\u001f]/g; // eslint-disable-line no-control-regex
        const clean = (text) => String(text).replace(/\.[^.]+$/, '').replace(unsafe, '_').replace(/^\.+/, '');
        const base = clean(sourceName).slice(0, 120) || 'sheet';
        const sheet = sheetName ? '-' + String(sheetName).replace(unsafe, '_').replace(/^\.+/, '').slice(0, 60) : '';
        return base + sheet + '.' + target;
    }

    /** A cell value for JSON: numbers and booleans stay typed, dates are ISO text, a formula gives its result, empty is null. */
    function typedValue(value) {
        if (value === null || value === undefined) return null;
        if (typeof value === 'number') return Number.isFinite(value) ? value : String(value);
        if (typeof value === 'boolean') return value;
        if (typeof value === 'string') return value === '' ? null : value;
        if (!(value instanceof Date) && typeof value === 'object' && value.result !== undefined && value.result !== null) return typedValue(value.result);
        const text = Cells.cellToText(value, 'export');
        return text === '' ? null : text;
    }

    /** Text from a delimited file as a JSON value: a plain decimal number is a number, anything else stays text. */
    function typedText(text) {
        if (text === '') return null;
        return PLAIN_NUMBER.test(text) ? parseFloat(text) : text;
    }

    /** Header names for JSON keys: blank headers become "Column C" and repeats get " (2)", " (3)". */
    function uniqueHeaders(headerRow, width) {
        const seen = new Map();
        const names = [];
        for (let c = 0; c < width; c++) {
            const raw = c < headerRow.length && headerRow[c] !== null && headerRow[c] !== undefined ? String(headerRow[c]).trim() : '';
            const base = raw === '' ? 'Column ' + Cells.getColLetter(c) : raw;
            const count = (seen.get(base) || 0) + 1;
            seen.set(base, count);
            names.push(count === 1 ? base : base + ' (' + count + ')');
        }
        return names;
    }

    /** JSON text for rows of typed values: the first row names the keys, later rows are objects, trailing empty rows are dropped. */
    function rowsToJson(rows) {
        let last = rows.length;
        while (last > 0 && rows[last - 1].every((v) => v === null)) last--;
        const body = rows.slice(0, last);
        if (body.length === 0) return '[]\n';
        const width = body.reduce((m, row) => Math.max(m, row.length), 0);
        const names = uniqueHeaders(body[0], width);
        const objects = [];
        for (let r = 1; r < body.length; r++) {
            const object = {};
            for (let c = 0; c < width; c++) object[names[c]] = c < body[r].length ? body[r][c] : null;
            objects.push(object);
        }
        return JSON.stringify(objects, null, 2) + '\n';
    }

    /** The rows of a worksheet as typed values, padded to the widest row. */
    function worksheetRows(worksheet) {
        const rows = [];
        const maxRow = worksheet.actualRowCount || worksheet.rowCount;
        const maxCol = Cells.widestRow(worksheet, 1);
        for (let r = 1; r <= maxRow; r++) {
            const row = worksheet.getRow(r);
            const out = [];
            for (let c = 1; c <= maxCol; c++) out.push(typedValue(row.getCell(c).value));
            rows.push(out);
        }
        return rows;
    }

    /** How many cells of a worksheet hold a formula. */
    function countFormulas(worksheet) {
        let count = 0;
        worksheet.eachRow({ includeEmpty: false }, (row) => {
            row.eachCell({ includeEmpty: false }, (cell) => {
                const value = cell.value;
                if (value && typeof value === 'object' && (value.formula !== undefined || value.sharedFormula !== undefined)) count++;
            });
        });
        return count;
    }

    // ---- find and replace -------------------------------------------------------------------------

    const SPECIALS = /[.*+?^${}()|[\]\\]/g;
    /** Cells examined between two pauses, so a find over a huge sheet lets the page breathe. */
    const FIND_TICK = 20000;

    /**
     * A literal matcher. The text is never read as a pattern, so a hostile search text cannot cost more than one
     * pass over a cell. Returns null for empty text.
     * @param {{ needle: string, matchCase?: boolean, wholeCell?: boolean }} options
     */
    function createMatcher(options) {
        const needle = String(options.needle || '');
        if (needle === '') return null;
        const escaped = needle.replace(SPECIALS, '\\$&');
        const flags = options.matchCase ? 'u' : 'iu';
        const pattern = options.wholeCell ? '^(?:' + escaped + ')$' : escaped;
        const test = new RegExp(pattern, flags);
        const all = new RegExp(pattern, 'g' + flags);
        return {
            test: (text) => test.test(text),
            /** The text with every match swapped for `replacement` as typed (no `$` patterns). */
            replace: (text, replacement) => text.replace(all, () => replacement),
        };
    }

    /**
     * Walks the cells of the searched sheets once, starting after `from` and wrapping, forwards or backwards.
     * @param {{ sheetCount: number, rows: (sheet: number) => number, cols: (sheet: number) => number }} model
     */
    function* walk(model, from, direction, allSheets) {
        const sheets = allSheets ? Array.from({ length: model.sheetCount }, (_, i) => i) : [from.sheet];
        const extents = sheets.map((sheet) => ({ sheet, rows: model.rows(sheet), cols: model.cols(sheet) }));
        let total = 0;
        for (const e of extents) total += e.rows * e.cols;
        if (total === 0) return;
        let si = sheets.indexOf(from.sheet);
        let r;
        let c;
        if (si >= 0 && extents[si].rows > 0 && extents[si].cols > 0) {
            r = Math.min(Math.max(1, from.row), extents[si].rows);
            c = Math.min(Math.max(1, from.col), extents[si].cols);
        } else {
            si = extents.findIndex((e) => e.rows > 0 && e.cols > 0);
            r = direction > 0 ? 1 : extents[si].rows;
            c = direction > 0 ? 0 : extents[si].cols + 1;
        }
        const step = () => {
            do {
                if (direction > 0) {
                    c++;
                    if (c > extents[si].cols) { c = 1; r++; }
                    if (r > extents[si].rows) { si = (si + 1) % extents.length; r = 1; c = 1; }
                } else {
                    c--;
                    if (c < 1) { c = extents[si].cols; r--; }
                    if (r < 1) { si = (si - 1 + extents.length) % extents.length; r = extents[si].rows; c = extents[si].cols; }
                }
            } while (extents[si].rows === 0 || extents[si].cols === 0);
        };
        for (let n = 0; n < total; n++) {
            step();
            yield { sheet: extents[si].sheet, row: r, col: c };
        }
    }

    /**
     * Finds the next cell whose text matches, after `from`, wrapping round. The cell `from` itself is looked at last.
     * @param {{ sheetCount: number, rows: Function, cols: Function, text: (sheet: number, row: number, col: number) => string }} model
     * @param {{ test: (text: string) => boolean }} matcher
     * @param {{ sheet: number, row: number, col: number }} from
     * @param {1 | -1} direction
     * @param {{ allSheets?: boolean, tick?: () => Promise<void> }} [options]
     * @returns {Promise<{ sheet: number, row: number, col: number } | null>}
     */
    async function findNext(model, matcher, from, direction, options) {
        const opts = options || {};
        let seen = 0;
        for (const pos of walk(model, from, direction, Boolean(opts.allSheets))) {
            if (matcher.test(model.text(pos.sheet, pos.row, pos.col))) return pos;
            seen++;
            if (opts.tick && seen % FIND_TICK === 0) await opts.tick();
        }
        return null;
    }

    /**
     * Every cell a replace would change. A formula cell is never changed (the text of a formula is not what the
     * person sees) and is counted so the page can say so.
     * @param {{ sheetCount: number, rows: Function, cols: Function, text: Function, isFormula: Function }} model
     * @returns {Promise<{ changes: { sheet: number, row: number, col: number, before: string, after: string }[], skippedFormulas: number, matched: number }>}
     */
    async function collectReplacements(model, matcher, replacement, options) {
        const opts = options || {};
        const sheets = opts.allSheets ? Array.from({ length: model.sheetCount }, (_, i) => i) : [opts.sheet || 0];
        const changes = [];
        let skippedFormulas = 0;
        let matched = 0;
        let seen = 0;
        for (const sheet of sheets) {
            const rows = model.rows(sheet);
            const cols = model.cols(sheet);
            for (let r = 1; r <= rows; r++) {
                for (let c = 1; c <= cols; c++) {
                    const before = model.text(sheet, r, c);
                    if (before !== '' && matcher.test(before)) {
                        matched++;
                        if (model.isFormula(sheet, r, c)) skippedFormulas++;
                        else {
                            const after = matcher.replace(before, replacement);
                            if (after !== before) changes.push({ sheet, row: r, col: c, before, after });
                        }
                    }
                    seen++;
                }
                if (opts.tick && seen >= FIND_TICK) { seen = 0; await opts.tick(); }
            }
        }
        return { changes, skippedFormulas, matched };
    }

    // ---- auto-fit ---------------------------------------------------------------------------------

    const MIN_FIT = 40;
    const MAX_FIT = 600;
    const FIT_PADDING = 16;
    /** Characters of one cell that are measured; the rest of a long cell would only be cut by the grid anyway. */
    const MEASURE_CHARS = 200;

    /** Width of a text in units of one average Latin letter: wide East Asian letters count twice, combining marks nothing, other scripts a little more than one. */
    function textUnits(text) {
        let units = 0;
        let longest = 0;
        const limit = Math.min(text.length, MEASURE_CHARS);
        for (let i = 0; i < limit; i++) {
            const code = text.charCodeAt(i);
            if (code === 10) { longest = Math.max(longest, units); units = 0; continue; }
            if (code < 0x300) units += 1;
            else if (code <= 0x36f || code === 0x200c || code === 0x200d || code === 0x981 || code === 0x9bc || code === 0x9cd || (code >= 0x9c1 && code <= 0x9c4)) units += 0;
            else if ((code >= 0x1100 && code <= 0x11ff) || (code >= 0x2e80 && code <= 0xa4cf) || (code >= 0xac00 && code <= 0xd7a3) || (code >= 0xf900 && code <= 0xfaff) || (code >= 0xff00 && code <= 0xff60) || (code >= 0xd800 && code <= 0xdbff)) units += 2;
            else units += 1.15;
        }
        return Math.max(longest, units);
    }

    /**
     * The pixel width that shows the longest of the given texts, within a minimum and maximum.
     * @param {Iterable<string>} texts
     * @param {number} [charPx] pixels of one average letter
     */
    function fitWidth(texts, charPx) {
        const px = charPx || 7.5;
        let widest = 0;
        for (const text of texts) {
            if (text) widest = Math.max(widest, textUnits(text));
        }
        return Math.min(MAX_FIT, Math.max(MIN_FIT, Math.ceil(widest * px) + FIT_PADDING));
    }

    return {
        TARGETS, MAX_CONVERT_CELLS, FORMAT_NAMES, FIND_TICK, MIN_FIT, MAX_FIT,
        targetsFor, conversionWarnings, exportFileName, typedValue, typedText, uniqueHeaders, rowsToJson, worksheetRows, countFormulas,
        createMatcher, findNext, collectReplacements, textUnits, fitWidth,
    };
});
