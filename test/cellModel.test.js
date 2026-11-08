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

describe('selection summary', () => {
    const values = { '1,1': 4, '2,1': '6', '3,1': 'x', '4,1': '', '5,1': true, '1,2': null, '2,2': -2.5, '3,2': ' ' };
    const valueAt = (r, c) => values[r + ',' + c];

    it('counts, sums, averages and finds the minimum and maximum', async () => {
        const s = await C.summarizeRange(valueAt, { minRow: 1, maxRow: 5, minCol: 1, maxCol: 2 });
        expect(s.count).toBe(5);
        expect(s.numCount).toBe(3);
        expect(s.sum).toBeCloseTo(7.5);
        expect(s.avg).toBeCloseTo(2.5);
        expect(s.min).toBe(-2.5);
        expect(s.max).toBe(6);
        expect(s.cancelled).toBe(false);
    });

    it('reports no minimum or maximum for text only, and stops when cancelled', async () => {
        const text = await C.summarizeRange(() => 'word', { minRow: 1, maxRow: 2, minCol: 1, maxCol: 2 });
        expect(text.numCount).toBe(0);
        expect(text.min).toBe(0);
        let calls = 0;
        const slicer = { tick: async () => {} };
        const cancelled = await C.summarizeRange(() => { calls++; return 1; }, { minRow: 1, maxRow: 100000, minCol: 1, maxCol: 10 }, { slicer, isCancelled: () => true });
        expect(cancelled.cancelled).toBe(true);
        expect(calls).toBeLessThan(10000);
    });

    it('normalises formula results and rich text', () => {
        expect(C.statValue({ formula: 'A1', result: 3 })).toBe(3);
        expect(C.statValue({ richText: [{ text: 'a' }, { text: 'b' }] })).toBe('ab');
        expect(C.statValue(7)).toBe(7);
    });
});

describe('sort keys and the clipboard', () => {
    it('orders numbers, text and blanks, blanks always last', () => {
        const keys = ['b', 10, '', 2, 'A'].map((k) => (typeof k === 'number' ? k : C.sortKey(k)));
        const asc = [...keys].sort((a, b) => C.compareSortKeys(a, b, 'asc'));
        const desc = [...keys].sort((a, b) => C.compareSortKeys(a, b, 'desc'));
        expect(asc[asc.length - 1]).toBe('');
        expect(desc[desc.length - 1]).toBe('');
        expect(asc.slice(0, 2)).toEqual([2, 10]);
        expect(C.sortKey(' 1,234 ')).toBe(1234);
    });

    it('round-trips tab separated text with quotes', () => {
        const rows = [['a', 'b\tc'], ['say "hi"', 'x\ny'], ['', '3']];
        expect(C.parseClipboard(C.formatClipboard(rows))).toEqual(rows);
        expect(C.parseClipboard('1\t2\n3\t4\n')).toEqual([['1', '2'], ['3', '4']]);
        expect(C.parseClipboard('x')).toEqual([['x']]);
        expect(C.parseClipboard('')).toEqual([]);
    });
});
