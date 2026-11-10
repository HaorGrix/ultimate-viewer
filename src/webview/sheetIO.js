/* Spreadsheet reading and writing with no DOM: build a workbook from file bytes, and turn a sheet back into
 * CSV, TSV or xlsx bytes. The libraries are passed in, so tests can use the vendored ones from Node.
 * Loaded as a classic script (window.UVSheetIO) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./cellModel.js'));
    else root.UVSheetIO = factory(root.UVCells);
})(typeof self !== 'undefined' ? self : this, function (Cells) {
    'use strict';

    const MAX_INFLATED_BYTES = 512 * 1024 * 1024;
    const SPREADSHEET_CONTENT = ['xlsx', 'xls', 'ods'];
    const SAVEABLE = ['xlsx', 'xls', 'csv', 'tsv'];

    /** Rows of text for a sheet: the visible text of every cell, padded to the widest row. */
    function getAoa(worksheet) {
        const data = [];
        const maxRow = worksheet.actualRowCount || worksheet.rowCount;
        const maxCol = Cells.widestRow(worksheet, 1);
        for (let r = 1; r <= maxRow; r++) {
            const row = worksheet.getRow(r);
            const rowData = [];
            for (let c = 1; c <= maxCol; c++) rowData.push(Cells.cellToText(row.getCell(c).value, 'export'));
            data.push(rowData);
        }
        return data;
    }

    /** CSV (delimiter ',') or TSV (delimiter '\t') text for rows of text, quoted by SheetJS. */
    function encodeDelimited(aoa, XLSX, delimiter) {
        const sheet = XLSX.utils.aoa_to_sheet(aoa);
        return XLSX.utils.sheet_to_csv(sheet, delimiter === '\t' ? { FS: '\t' } : undefined);
    }

    /**
     * Builds a workbook from file bytes.
     * @param {{ ExcelJS: object, XLSX: object, JSZip: object, UVFormats: object }} libs
     * @param {string} ext detected spreadsheet kind: csv, tsv, ods, xls or xlsx
     * @param {Uint8Array} bytes
     * @returns {Promise<{ workbook: object, textFormat: { bom: boolean, eol: string } | null }>}
     */
    async function loadWorkbook(libs, ext, bytes) {
        const { ExcelJS, XLSX, JSZip, UVFormats } = libs;
        let workbook = new ExcelJS.Workbook();
        let textFormat = null;

        // SheetJS reads the older and OpenDocument spreadsheet formats; its values become a normal sheet.
        const loadWithSheetJs = () => {
            const book = XLSX.read(bytes, { type: 'array', cellDates: false });
            book.SheetNames.forEach((name) => {
                const rows = XLSX.utils.sheet_to_json(book.Sheets[name], { header: 1, defval: '', raw: true });
                workbook.addWorksheet(name).addRows(rows);
            });
            if (workbook.worksheets.length === 0) throw new Error('The workbook has no sheets');
        };

        if (ext === 'csv' || ext === 'tsv') {
            const decoded = UVFormats.decodeTextFile(bytes);
            textFormat = { bom: decoded.bom, eol: decoded.eol };
            const readOptions = { type: 'string', raw: true };
            if (ext === 'tsv') readOptions.FS = '\t';
            const book = XLSX.read(decoded.text, readOptions);
            const rows = XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { header: 1, defval: '' });
            workbook.addWorksheet('Sheet1').addRows(rows);
        } else if (ext === 'ods') {
            const parsed = await UVFormats.parseOpenDocument(JSZip, bytes);
            parsed.sheets.forEach((sheet) => workbook.addWorksheet(sheet.name).addRows(sheet.rows));
            if (workbook.worksheets.length === 0) loadWithSheetJs();
        } else if (ext === 'xls' || ext === 'xlsb') {
            loadWithSheetJs();
        } else {
            // ExcelJS inflates the whole archive in memory, so a zip bomb is rejected first.
            await UVFormats.assertZipBudget(JSZip, bytes, MAX_INFLATED_BYTES);
            const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
            try {
                await workbook.xlsx.load(buffer);
            } catch (error) {
                console.warn('ExcelJS could not read the workbook, trying SheetJS:', error);
                workbook = new ExcelJS.Workbook();
                loadWithSheetJs();
            }
        }
        return { workbook, textFormat };
    }

    /**
     * Decides what a save writes. The content kind (`ext`) normally decides, but a file whose name says CSV or
     * TSV while its content is really a spreadsheet must stay what its name says: it is written as text when
     * the workbook has one sheet, and refused when text would silently drop sheets.
     * @returns {{ format: 'csv' | 'tsv' | 'xlsx' | 'none' | 'refuse', warning?: string }}
     */
    function planSave(originalExt, ext, sheetCount) {
        const named = originalExt === 'csv' || originalExt === 'tsv' ? originalExt : null;
        if (named && SPREADSHEET_CONTENT.includes(ext)) {
            if (sheetCount > 1) {
                return { format: 'refuse', warning: 'This file is named .' + named + ' but is really a spreadsheet with ' + sheetCount + ' sheets. Saving it as text would lose the other sheets. Rename it to .xlsx to save it.' };
            }
            return { format: named, warning: 'This file is named .' + named + ' but was really a spreadsheet; it is saved as ' + named.toUpperCase() + ' text.' };
        }
        if (!SAVEABLE.includes(ext)) return { format: 'none' };
        return { format: ext === 'xls' ? 'xlsx' : ext };
    }

    return { getAoa, encodeDelimited, loadWorkbook, planSave, SAVEABLE };
});
