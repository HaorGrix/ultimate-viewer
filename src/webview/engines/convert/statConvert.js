/* Statistics file table preview to CSV: Stata (.dta), SPSS (.sav), SAS (.sas7bdat, .xpt), R (.rds, .rdata, .rda) and ORC (.orc).
 * Pure logic, no DOM. It uses the statistics viewer's own readers (UVStatParse), which read only the first rows of a file, so the
 * CSV holds those preview rows and the dialog says so. Nothing in the file is run. A file whose reader decodes no rows (ORC, and
 * SAS files with compressed pages) is refused with a plain sentence instead of writing a header-only file.
 *
 * Classic script (window.UVStatConvert) and CommonJS for the Node tests. Needs UVStatParse. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('../statdb/statParse.js'));
    else root.UVStatConvert = factory(root.UVStatParse);
})(typeof self !== 'undefined' ? self : this, function (Parse) {
    'use strict';

    const SOURCES = Object.freeze(['dta', 'sav', 'sas7bdat', 'xpt', 'rds', 'rdata', 'rda', 'orc']);
    const MAX_CHARS = 64 * 1024 * 1024;

    /** The conversions offered for a statistics file extension, as [{ format, label, ext }]. */
    function targetsFor(ext) {
        return SOURCES.includes(String(ext || '').toLowerCase()) ? [{ format: 'csv', label: 'CSV of the preview rows (.csv)', ext: 'csv' }] : [];
    }

    function cell(v) {
        if (v === null || v === undefined) return '';
        const s = typeof v === 'number' ? String(v) : String(v);
        return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }

    /** Converts a statistics file. Returns a promise of { ok: true, data, ext, warnings } or { ok: false, error: { code, message } }. Never rejects. */
    async function convert(ext, target, bytes) {
        try {
            const from = String(ext || '').toLowerCase();
            if (!SOURCES.includes(from)) return { ok: false, error: { code: 'unsupported', message: 'Files of this type cannot be converted here.' } };
            if (target !== 'csv') return { ok: false, error: { code: 'unsupported', message: 'Choose a different target format.' } };
            if (!(bytes instanceof Uint8Array) || bytes.length === 0) return { ok: false, error: { code: 'invalid', message: 'The file is empty.' } };
            const result = await Parse.parse(bytes, from);
            const table = (result.tables || []).find((t) => t.rows && t.rows.length > 0 && t.variables.length > 0);
            if (!table) return { ok: false, error: { code: 'no-rows', message: 'The viewer reads no data rows from this file (' + result.format + '), so there is nothing to write. Only the column list is available.' } };
            const names = table.variables.map((v) => v.name);
            const lines = [names.map(cell).join(',')];
            let formulaRisk = false;
            for (const row of table.rows) {
                const cells = names.map((_n, i) => (i < row.length ? row[i] : null));
                if (cells.some((c) => typeof c === 'string' && /^[=+\-@]/.test(c))) formulaRisk = true;
                lines.push(cells.map(cell).join(','));
            }
            const text = lines.join('\r\n') + '\r\n';
            if (text.length > MAX_CHARS) return { ok: false, error: { code: 'too-large', message: 'The result is larger than the conversion limit.' } };
            const warnings = [];
            const total = table.totalRows;
            warnings.push(typeof total === 'number' && total > table.rows.length
                ? 'Preview rows, not the whole file: only the first ' + table.rows.length + ' of ' + total + ' rows are written.'
                : typeof total === 'number' && total === table.rows.length
                    ? 'All ' + total + ' rows are written.'
                    : 'Preview rows, not the whole file: only the first ' + table.rows.length + ' rows the viewer reads are written, and the file may hold more.');
            if (result.tables.length > 1) warnings.push('The file holds ' + result.tables.length + ' tables. Only "' + String(table.name).slice(0, 60) + '" is written.');
            if (table.variables.some((v) => v.label || (v.valueLabels && v.valueLabels.length))) warnings.push('Variable labels, value labels and display formats are not written. Coded values stay as numbers.');
            if (table.variables.length >= 5000) warnings.push('Only the first 5000 columns are written.');
            if (formulaRisk) warnings.push('Some text starts with =, +, - or @. A spreadsheet may read it as a formula.');
            return { ok: true, data: new TextEncoder().encode(text), ext: 'csv', warnings };
        } catch (e) {
            return { ok: false, error: { code: 'invalid', message: e instanceof Error && e.message ? e.message : 'The conversion failed unexpectedly.' } };
        }
    }

    return { SOURCES, targetsFor, convert };
});
