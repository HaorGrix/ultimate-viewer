/* Spreadsheet cell logic with no DOM: turning values into text and back, column letters, colours and range statistics.
 * Loaded as a classic script (window.UVCells) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVCells = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /**
     * The one place that turns a cell value into text. mode is 'display' (grid), 'edit' (cell editor and
     * formula bar) or 'export' (CSV and TSV).
     */
    function cellToText(value, mode) {
        if (value === null || value === undefined) return '';
        if (value instanceof Date) {
            if (Number.isNaN(value.getTime())) return '';
            const iso = value.toISOString();
            return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso.slice(0, 19) + 'Z';
        }
        if (typeof value !== 'object') return String(value);
        if (value.formula !== undefined || value.sharedFormula !== undefined) {
            if (mode === 'edit' && value.formula !== undefined) return '=' + value.formula;
            if (value.result !== undefined && value.result !== null) return cellToText(value.result, mode);
            return value.formula !== undefined ? '=' + value.formula : '';
        }
        if (value.result !== undefined) return cellToText(value.result, mode);
        if (Array.isArray(value.richText)) return value.richText.map((part) => part.text).join('');
        if (value.text !== undefined) return cellToText(value.text, mode);
        if (value.error !== undefined) return String(value.error);
        return JSON.stringify(value);
    }

    const PLAIN_NUMBER = /^-?((0|[1-9]\d*)(\.\d+)?|\.\d+)$/;
    const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?(\.\d+)?Z?)?$/;

    /**
     * Turns text typed into a cell back into a value. Only plain decimal numbers become numbers, so "007",
     * "0x10" and "1e3" stay text. A date cell stays a date when the text is still a date, and a hyperlink
     * cell keeps its link.
     */
    function parseCellInput(text, previous) {
        if (text.startsWith('=')) return { formula: text.substring(1) };
        if (PLAIN_NUMBER.test(text)) return parseFloat(text);
        if (previous instanceof Date && ISO_DATE.test(text)) {
            const date = new Date(text.includes('T') && !text.endsWith('Z') ? text + 'Z' : text);
            if (!Number.isNaN(date.getTime())) return date;
        }
        if (previous && typeof previous === 'object' && previous.hyperlink !== undefined) {
            return Object.assign({}, previous, { text: text });
        }
        return text;
    }

    function hexToArgb(hex) {
        if (!hex) return null;
        return 'FF' + hex.replace('#', '').toUpperCase();
    }

    function argbToHex(argb) {
        if (!argb) return '#ffffff';
        const clean = argb.length === 8 ? argb.substring(2) : argb;
        return '#' + clean.toLowerCase();
    }

    /** "A" is 1, "Z" is 26, "AA" is 27. */
    function colLetterToNumber(letter) {
        let num = 0;
        for (let i = 0; i < letter.length; i++) num = num * 26 + (letter.charCodeAt(i) - 64);
        return num;
    }

    /** Zero-based column index to letters: 0 is "A", 26 is "AA". */
    function getColLetter(colIdx) {
        let temp = colIdx;
        let letter = '';
        while (temp >= 0) {
            letter = String.fromCharCode((temp % 26) + 65) + letter;
            temp = Math.floor(temp / 26) - 1;
        }
        return letter;
    }

    /** The ordered bounds of a selection whose corners may be given in any order. */
    function selectionBounds(sel) {
        return {
            minRow: Math.min(sel.startRow, sel.endRow),
            maxRow: Math.max(sel.startRow, sel.endRow),
            minCol: Math.min(sel.startCol, sel.endCol),
            maxCol: Math.max(sel.startCol, sel.endCol),
        };
    }

    /** "A1:C3" for a set of bounds. */
    function rangeLabel(b) {
        return getColLetter(b.minCol - 1) + b.minRow + ':' + getColLetter(b.maxCol - 1) + b.maxRow;
    }

    /** Count, sum and numeric count of the non-empty cells in a range of an ExcelJS-like worksheet. */
    function rangeStats(worksheet, b) {
        let count = 0;
        let sum = 0;
        let numCount = 0;
        for (let r = b.minRow; r <= b.maxRow; r++) {
            const row = worksheet.getRow(r);
            for (let c = b.minCol; c <= b.maxCol; c++) {
                let val = row.getCell(c).value;
                if (val && typeof val === 'object') {
                    if (val.result !== undefined) val = val.result;
                    else if (val.richText) val = val.richText.map((p) => p.text).join('');
                    else val = '';
                }
                if (val !== null && val !== undefined && val !== '') {
                    count++;
                    const numVal = Number(val);
                    if (!isNaN(numVal) && typeof val !== 'boolean') {
                        sum += numVal;
                        numCount++;
                    }
                }
            }
        }
        return { count, sum, numCount, avg: numCount ? sum / numCount : 0 };
    }

    /** The widest row of a sheet, at least `floor` columns. */
    function widestRow(worksheet, floor) {
        let maxCol = floor;
        worksheet.eachRow({ includeEmpty: true }, (row) => {
            if (row.values.length - 1 > maxCol) maxCol = row.values.length - 1;
        });
        return maxCol;
    }

    return { cellToText, parseCellInput, hexToArgb, argbToHex, colLetterToNumber, getColLetter, selectionBounds, rangeLabel, rangeStats, widestRow };
});
