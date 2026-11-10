/* Spreadsheet copy-save rules for xlsm, xltx, xltm, xls, xlsb and ods: which files the cell editor opens for editing a
 * copy, what the new .xlsx is called and what a save loses. Pure.
 * Loaded as a classic script (window.UVSheetCopyCore) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVSheetCopyCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const EXTENSIONS = Object.freeze(['xlsm', 'xltx', 'xltm', 'xls', 'xlsb', 'ods']);
    /** Formats read through SheetJS or the OpenDocument reader: values only, no formulas, no cell styles. */
    const VALUES_ONLY = Object.freeze(['xls', 'xlsb', 'ods']);

    const isCopySheet = (originalExt) => EXTENSIONS.includes(String(originalExt || '').toLowerCase());

    function copyName(name) {
        const base = String(name || 'workbook').replace(/\.[^.]*$/, '') || 'workbook';
        return base + '-edited.xlsx';
    }

    /** Plain sentences naming what the new .xlsx loses compared with the opened file. */
    function lossNotes(originalExt) {
        const ext = String(originalExt || '').toLowerCase();
        const notes = ['The result is a new Excel workbook (.xlsx). The original file is not changed.'];
        if (ext === 'xlsm' || ext === 'xltm') notes.push('Macros are dropped: the copy has no VBA code.');
        if (ext === 'xltx' || ext === 'xltm') notes.push('The template setting is dropped: the copy is a normal workbook.');
        if (VALUES_ONLY.includes(ext)) notes.push('Formulas in a .' + ext + ' file are saved as their last calculated values, and cell formatting (fonts, colours, borders, number formats) is not carried over.');
        else notes.push('Formulas keep their text. Charts, pictures, pivot tables, form controls, slicers, sparklines and some conditional formatting may not be kept.');
        return notes;
    }

    return { EXTENSIONS, VALUES_ONLY, isCopySheet, copyName, lossNotes };
});
