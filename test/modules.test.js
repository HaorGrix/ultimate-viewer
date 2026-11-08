import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';

const require = createRequire(import.meta.url);
const { findAll, itemsForRange } = require('../src/webview/pdfView.js');
const i18n = require('../src/webview/i18n.js');
const a11y = require('../src/webview/a11y.js');

describe('pdf search helpers', () => {
    it('finds all case-insensitive matches without looping on empty input', () => {
        expect(findAll('Foo foo FOO', 'foo')).toEqual([[0, 3], [4, 7], [8, 11]]);
        expect(findAll('abc', '')).toEqual([]);
        expect(findAll('aaaa', 'aa')).toEqual([[0, 2], [2, 4]]);
    });
    it('keeps offsets in the original text when lower-casing changes a length', () => {
        expect(findAll('\u0130\u0130 abc', 'abc')).toEqual([[3, 6]]);
        expect(findAll('\u0130x\u0130x', 'x')).toEqual([[1, 2], [3, 4]]);
        expect(findAll('stra\u1e9ee Stra\u1e9ee', 'stra')).toEqual([[0, 4], [7, 11]]);
    });
    it('maps a match to the text items it spans', () => {
        // items: "Hel" (0-3), "lo wor" (3-9), "ld" (9-11)
        const offsets = [0, 3, 9];
        expect(itemsForRange(offsets, 1, 2)).toEqual([0]);
        expect(itemsForRange(offsets, 2, 5)).toEqual([0, 1]);
        expect(itemsForRange(offsets, 8, 11)).toEqual([1, 2]);
    });
});

describe('i18n', () => {
    it('falls back to English and interpolates', () => {
        i18n.setLanguage('fr');
        expect(i18n.t('Page {n} of {total}', { n: 2, total: 9 })).toBe('Page 2 of 9');
        i18n.setLanguage('bn-BD');
        expect(i18n.t('Page {n} of {total}', { n: 2, total: 9 })).toBe('পৃষ্ঠা 2 / 9');
        expect(i18n.t('Not in the dictionary')).toBe('Not in the dictionary');
        i18n.setLanguage('en');
    });
    it('covers every placeholder in every language the same way', () => {
        const tokens = (text) => (text.match(/\{\w+\}/g) || []).sort().join();
        for (const [key, value] of Object.entries(i18n.DICTIONARY.bn)) {
            expect(tokens(value), key).toBe(tokens(key));
        }
    });
});

describe('a11y grid roles', () => {
    it('applies grid semantics and tracks selection', () => {
        const dom = new JSDOM('<table id="t"><tr><th></th><th>A</th></tr><tr><td class="row-num-col">1</td><td class="selected-cell">x</td></tr></table>');
        const table = dom.window.document.getElementById('t');
        a11y.applyGridRoles(table);
        expect(table.getAttribute('role')).toBe('grid');
        const cell = table.rows[1].cells[1];
        expect(cell.getAttribute('role')).toBe('gridcell');
        expect(cell.getAttribute('aria-selected')).toBe('true');
        expect(table.rows[1].cells[0].getAttribute('role')).toBe('rowheader');
        expect(table.rows[0].cells[1].getAttribute('role')).toBe('columnheader');
    });
});
