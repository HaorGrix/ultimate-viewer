import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const C = require('../src/webview/cellModel.js');

describe('cellToText', () => {
    it('shows plain values, dates, formulas, rich text, links and errors', () => {
        expect(C.cellToText(null, 'display')).toBe('');
        expect(C.cellToText(0, 'display')).toBe('0');
        expect(C.cellToText(false, 'display')).toBe('false');
        expect(C.cellToText(new Date('2024-03-05T00:00:00.000Z'), 'display')).toBe('2024-03-05');
        expect(C.cellToText(new Date('2024-03-05T10:20:30.000Z'), 'display')).toBe('2024-03-05T10:20:30Z');
        expect(C.cellToText(new Date('nope'), 'display')).toBe('');
        expect(C.cellToText({ formula: 'A1+1', result: 5 }, 'display')).toBe('5');
        expect(C.cellToText({ formula: 'A1+1', result: 5 }, 'edit')).toBe('=A1+1');
        expect(C.cellToText({ formula: 'A1+1' }, 'display')).toBe('=A1+1');
        expect(C.cellToText({ sharedFormula: 'B1' }, 'display')).toBe('');
        expect(C.cellToText({ richText: [{ text: 'a' }, { text: 'b' }] }, 'display')).toBe('ab');
        expect(C.cellToText({ text: 'site', hyperlink: 'https://x.test' }, 'display')).toBe('site');
        expect(C.cellToText({ error: '#DIV/0!' }, 'display')).toBe('#DIV/0!');
        expect(C.cellToText({ other: 1 }, 'display')).toBe('{"other":1}');
    });
});

describe('parseCellInput', () => {
    it('only turns plain decimal numbers into numbers', () => {
        expect(C.parseCellInput('12', null)).toBe(12);
        expect(C.parseCellInput('-3.5', null)).toBe(-3.5);
        expect(C.parseCellInput('.5', null)).toBe(0.5);
        for (const text of ['007', '0x10', '1e3', '1,5', ' 4', '']) expect(C.parseCellInput(text, null)).toBe(text);
    });
    it('makes formulas from text starting with =', () => {
        expect(C.parseCellInput('=SUM(A1:A3)', null)).toEqual({ formula: 'SUM(A1:A3)' });
    });
    it('keeps a date cell a date while the text is still a date', () => {
        const date = C.parseCellInput('2024-03-05', new Date('2020-01-01T00:00:00Z'));
        expect(date).toBeInstanceOf(Date);
        expect(date.toISOString()).toBe('2024-03-05T00:00:00.000Z');
        expect(C.parseCellInput('later', new Date('2020-01-01T00:00:00Z'))).toBe('later');
        expect(C.parseCellInput('2024-03-05', null)).toBe('2024-03-05');
    });
    it('keeps the link of a hyperlink cell', () => {
        expect(C.parseCellInput('new', { text: 'old', hyperlink: 'https://x.test' })).toEqual({ text: 'new', hyperlink: 'https://x.test' });
    });
});

describe('column letters and colours', () => {
    it('converts both ways', () => {
        expect([0, 25, 26, 27, 701, 702].map(C.getColLetter)).toEqual(['A', 'Z', 'AA', 'AB', 'ZZ', 'AAA']);
        expect(['A', 'Z', 'AA', 'ZZ', 'AAA'].map(C.colLetterToNumber)).toEqual([1, 26, 27, 702, 703]);
        for (let i = 0; i < 2000; i += 37) expect(C.colLetterToNumber(C.getColLetter(i))).toBe(i + 1);
    });
    it('converts ARGB and hex', () => {
        expect(C.hexToArgb('#ff8800')).toBe('FFFF8800');
        expect(C.hexToArgb('')).toBeNull();
        expect(C.argbToHex('FFFF8800')).toBe('#ff8800');
        expect(C.argbToHex('ff8800')).toBe('#ff8800');
        expect(C.argbToHex(undefined)).toBe('#ffffff');
    });
});

describe('selection and statistics', () => {
    const sheet = (rows) => ({
        getRow: (r) => ({ getCell: (c) => ({ value: (rows[r - 1] || [])[c - 1] }) }),
        eachRow: (_o, fn) => rows.forEach((values) => fn({ values: [undefined, ...values] })),
    });

    it('orders the corners of a selection and labels the range', () => {
        const b = C.selectionBounds({ startRow: 5, endRow: 2, startCol: 3, endCol: 1 });
        expect(b).toEqual({ minRow: 2, maxRow: 5, minCol: 1, maxCol: 3 });
        expect(C.rangeLabel(b)).toBe('A2:C5');
    });

    it('counts non-empty cells and sums numbers, ignoring booleans and text', () => {
        const ws = sheet([[1, 2, 'x'], [{ result: 4 }, true, null], [{ richText: [{ text: '7' }] }, '', { other: 1 }]]);
        const s = C.rangeStats(ws, { minRow: 1, maxRow: 3, minCol: 1, maxCol: 3 });
        expect(s.count).toBe(6);
        expect(s.numCount).toBe(4);
        expect(s.sum).toBe(14);
        expect(s.avg).toBe(3.5);
    });

    it('finds the widest row with a floor', () => {
        expect(C.widestRow(sheet([[1], [1, 2, 3]]), 1)).toBe(3);
        expect(C.widestRow(sheet([[1]]), 26)).toBe(26);
    });
});
