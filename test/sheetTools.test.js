import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ExcelJS = require('../src/webview/libs/exceljs.min.js');
const Tools = require('../src/webview/sheetTools.js');

/** A find model over rows of text, one sheet per entry. */
const model = (sheets, formulas = []) => ({
    sheetCount: sheets.length,
    rows: (s) => sheets[s].length,
    cols: (s) => sheets[s].reduce((m, row) => Math.max(m, row.length), 0),
    text: (s, r, c) => (sheets[s][r - 1] && sheets[s][r - 1][c - 1]) || '',
    isFormula: (s, r, c) => formulas.some((f) => f[0] === s && f[1] === r && f[2] === c),
});
const ticks = () => { let n = 0; return { tick: async () => { n++; }, count: () => n }; };

describe('conversion targets and warnings', () => {
    it('offers every format except the file\'s own', () => {
        expect(Tools.targetsFor('csv')).toEqual(['tsv', 'xlsx', 'json']);
        expect(Tools.targetsFor('xlsx')).toEqual(['csv', 'tsv', 'json']);
        expect(Tools.targetsFor('xls')).toEqual(['csv', 'tsv', 'xlsx', 'json']);
    });

    it('warns that XLSX to text loses formatting, formulas and the other sheets', () => {
        const warnings = Tools.conversionWarnings({ source: 'xlsx', target: 'csv', sheetCount: 3, sheetName: 'Sales', formulaCount: 4 });
        expect(warnings.map((w) => w.key)).toEqual([
            'Number and date formats, fonts, colours, borders, column widths and merged cells are not kept in {format}.',
            '{count} formulas are written as their last calculated values.',
            'Only the sheet {name} is written. The other {count} sheets are left out.',
        ]);
        expect(warnings[2].vars).toEqual({ name: 'Sales', count: 2 });
    });

    it('says nothing for a lossless conversion', () => {
        expect(Tools.conversionWarnings({ source: 'csv', target: 'xlsx', sheetCount: 1, sheetName: 'Sheet1', formulaCount: 0 })).toEqual([]);
        expect(Tools.conversionWarnings({ source: 'csv', target: 'tsv', sheetCount: 1, sheetName: 'Sheet1', formulaCount: 0 })).toEqual([]);
        expect(Tools.conversionWarnings({ source: 'xlsx', target: 'json', sheetCount: 1, sheetName: 'S', formulaCount: 0 })).toHaveLength(1);
    });

    it('explains that XLS and ODS only give values', () => {
        const warnings = Tools.conversionWarnings({ source: 'ods', target: 'xlsx', sheetCount: 2, sheetName: 'A', formulaCount: 0 });
        expect(warnings).toHaveLength(1);
        expect(warnings[0].vars).toEqual({ format: 'ODS', target: 'XLSX' });
    });

    it('names the copy after the source, adds the sheet name and cleans unsafe characters', () => {
        expect(Tools.exportFileName('report.xlsx', 'csv', '')).toBe('report.csv');
        expect(Tools.exportFileName('report.xlsx', 'csv', 'Q1/Q2')).toBe('report-Q1_Q2.csv');
        expect(Tools.exportFileName('..\\x:y.csv', 'json', '')).toBe('_x_y.json');
        expect(Tools.exportFileName('.csv', 'tsv', '')).toBe('sheet.tsv');
    });
});

describe('JSON rows', () => {
    it('writes objects keyed by the header row, with typed values', () => {
        const json = Tools.rowsToJson([['name', 'qty', 'ok'], ['pen', 3, true], ['ink', null, false]]);
        expect(JSON.parse(json)).toEqual([{ name: 'pen', qty: 3, ok: true }, { name: 'ink', qty: null, ok: false }]);
        expect(json.endsWith('\n')).toBe(true);
    });

    it('names blank and repeated headers and pads short rows', () => {
        expect(Tools.uniqueHeaders(['a', '', 'a', 'a'], 5)).toEqual(['a', 'Column B', 'a (2)', 'a (3)', 'Column E']);
        expect(JSON.parse(Tools.rowsToJson([['a', 'b'], [1]]))).toEqual([{ a: 1, b: null }]);
    });

    it('gives an empty list for an empty sheet and drops trailing empty rows', () => {
        expect(Tools.rowsToJson([])).toBe('[]\n');
        expect(JSON.parse(Tools.rowsToJson([['a'], [1], [null], [null]]))).toEqual([{ a: 1 }]);
    });

    it('types text from a delimited file: plain numbers are numbers, "007" stays text, empty is null', () => {
        expect(['12.5', '007', '1e3', '', 'x', '-3'].map(Tools.typedText)).toEqual([12.5, '007', '1e3', null, 'x', -3]);
    });

    it('reads typed rows from a real worksheet: dates as ISO text, formulas as their result', () => {
        const wb = new ExcelJS.Workbook();
        const ws = wb.addWorksheet('T');
        ws.addRow(['d', 'f', 'rich', 'link']);
        ws.addRow([new Date(Date.UTC(2024, 0, 5)), { formula: 'SUM(1,2)', result: 3 }, { richText: [{ text: 'a' }, { text: 'b' }] }, { text: 'Site', hyperlink: 'https://example.com/' }]);
        expect(Tools.worksheetRows(ws)).toEqual([['d', 'f', 'rich', 'link'], ['2024-01-05', 3, 'ab', 'Site']]);
        expect(Tools.countFormulas(ws)).toBe(1);
    });
});

describe('createMatcher', () => {
    it('is case-insensitive by default and exact with matchCase', () => {
        expect(Tools.createMatcher({ needle: 'ab' }).test('xABy')).toBe(true);
        expect(Tools.createMatcher({ needle: 'ab', matchCase: true }).test('xABy')).toBe(false);
    });

    it('matches the whole cell only when asked', () => {
        const whole = Tools.createMatcher({ needle: 'ab', wholeCell: true });
        expect(whole.test('AB')).toBe(true);
        expect(whole.test('xab')).toBe(false);
    });

    it('treats the text literally, never as a pattern', () => {
        const m = Tools.createMatcher({ needle: 'a.c(' });
        expect(m.test('xa.c(y')).toBe(true);
        expect(m.test('abc(')).toBe(false);
        expect(Tools.createMatcher({ needle: '(a+)+$' }).test('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa!')).toBe(false);
    });

    it('replaces every match and never reads $ in the replacement as a pattern', () => {
        const m = Tools.createMatcher({ needle: 'a' });
        expect(m.replace('banana', '$&$1')).toBe('b$&$1n$&$1n$&$1');
        expect(Tools.createMatcher({ needle: 'x', wholeCell: true }).replace('x', 'y')).toBe('y');
    });

    it('returns null for empty text', () => {
        expect(Tools.createMatcher({ needle: '' })).toBeNull();
    });
});

describe('findNext', () => {
    const grid = [['a', 'b', 'c'], ['d', 'hit', 'f'], ['g', 'h', 'hit']];
    const m = Tools.createMatcher({ needle: 'hit' });

    it('finds the next match after a cell, row by row, and wraps', async () => {
        const mod = model([grid]);
        expect(await Tools.findNext(mod, m, { sheet: 0, row: 1, col: 1 }, 1)).toEqual({ sheet: 0, row: 2, col: 2 });
        expect(await Tools.findNext(mod, m, { sheet: 0, row: 2, col: 2 }, 1)).toEqual({ sheet: 0, row: 3, col: 3 });
        expect(await Tools.findNext(mod, m, { sheet: 0, row: 3, col: 3 }, 1)).toEqual({ sheet: 0, row: 2, col: 2 });
    });

    it('searches backwards and wraps', async () => {
        const mod = model([grid]);
        expect(await Tools.findNext(mod, m, { sheet: 0, row: 3, col: 3 }, -1)).toEqual({ sheet: 0, row: 2, col: 2 });
        expect(await Tools.findNext(mod, m, { sheet: 0, row: 2, col: 2 }, -1)).toEqual({ sheet: 0, row: 3, col: 3 });
        expect(await Tools.findNext(mod, m, { sheet: 0, row: 1, col: 1 }, -1)).toEqual({ sheet: 0, row: 3, col: 3 });
    });

    it('returns the only match again and null when there is none', async () => {
        const mod = model([[['x', 'hit']]]);
        expect(await Tools.findNext(mod, m, { sheet: 0, row: 1, col: 2 }, 1)).toEqual({ sheet: 0, row: 1, col: 2 });
        expect(await Tools.findNext(model([grid]), Tools.createMatcher({ needle: 'zzz' }), { sheet: 0, row: 1, col: 1 }, 1)).toBeNull();
    });

    it('moves across sheets only when asked, skipping empty ones', async () => {
        const mod = model([[['a']], [], [['hit']]]);
        const from = { sheet: 0, row: 1, col: 1 };
        expect(await Tools.findNext(mod, m, from, 1)).toBeNull();
        expect(await Tools.findNext(mod, m, from, 1, { allSheets: true })).toEqual({ sheet: 2, row: 1, col: 1 });
        expect(await Tools.findNext(mod, m, { sheet: 2, row: 1, col: 1 }, -1, { allSheets: true })).toEqual({ sheet: 2, row: 1, col: 1 });
        expect(await Tools.findNext(mod, m, { sheet: 1, row: 1, col: 1 }, 1, { allSheets: true })).toEqual({ sheet: 2, row: 1, col: 1 });
    });

    it('pauses now and then on a big sheet', async () => {
        const big = Array.from({ length: Tools.FIND_TICK / 10 + 5 }, () => Array(10).fill('x'));
        const t = ticks();
        expect(await Tools.findNext(model([big]), m, { sheet: 0, row: 1, col: 1 }, 1, { tick: t.tick })).toBeNull();
        expect(t.count()).toBeGreaterThanOrEqual(1);
    });
});

describe('collectReplacements', () => {
    it('lists the cells that change, leaves formulas alone and counts them', async () => {
        const mod = model([[['cat', 'dog'], ['Cat', 'fish']], [['cat']]], [[0, 2, 1]]);
        const m = Tools.createMatcher({ needle: 'cat' });
        const one = await Tools.collectReplacements(mod, m, 'cow', { sheet: 0 });
        expect(one.changes).toEqual([{ sheet: 0, row: 1, col: 1, before: 'cat', after: 'cow' }]);
        expect(one.skippedFormulas).toBe(1);
        expect(one.matched).toBe(2);
        const all = await Tools.collectReplacements(mod, m, 'cow', { allSheets: true });
        expect(all.changes.map((c) => [c.sheet, c.row, c.col])).toEqual([[0, 1, 1], [1, 1, 1]]);
    });

    it('changes nothing when the replacement equals the text', async () => {
        const result = await Tools.collectReplacements(model([[['a']]]), Tools.createMatcher({ needle: 'a' }), 'a', { sheet: 0 });
        expect(result.changes).toEqual([]);
        expect(result.matched).toBe(1);
    });
});

describe('fitWidth', () => {
    it('grows with the longest text and stays between the limits', () => {
        expect(Tools.fitWidth(['ab', 'abcdefghij'])).toBeGreaterThan(Tools.fitWidth(['ab', 'abcde']));
        expect(Tools.fitWidth([])).toBe(Tools.MIN_FIT);
        expect(Tools.fitWidth(['x'.repeat(5000)])).toBe(Tools.MAX_FIT);
    });

    it('counts wide letters twice, combining marks as nothing, and the longest line of a cell', () => {
        expect(Tools.textUnits('漢字')).toBe(4);
        expect(Tools.textUnits('é')).toBe(1);
        expect(Tools.textUnits('ab\nabcd')).toBe(4);
    });
});
