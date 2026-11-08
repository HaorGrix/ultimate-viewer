import { describe, it, expect } from 'vitest';
import { formatLocation, parseLocation, validateLocation, locationKind, type Location } from '../src/location';
import * as model from '../src/webview/location';

const parsed = (text: string): Location => {
    const result = parseLocation(text);
    if (!result.ok) throw new Error(result.error);
    return result.location;
};

describe('location fragment syntax', () => {
    it.each([
        ['#page=12', { page: 12 }],
        ['page=12&search=revenue', { page: 12, search: 'revenue' }],
        ['#page=3&rect=0.1,0.2,0.5,0.3', { page: 3, rect: [0.1, 0.2, 0.5, 0.3] }],
        ['#page=2&search=net%20income', { page: 2, search: 'net income' }],
        ['#sheet=Sales&cell=B7', { sheet: 'Sales', cell: 'B7' }],
        ['#sheet=Sales&cell=b7:d9', { sheet: 'Sales', cell: 'B7:D9' }],
        ['#Sheet1!B7', { sheet: 'Sheet1', cell: 'B7' }],
        ["#'My%20Sheet'!B7:D9", { sheet: 'My Sheet', cell: 'B7:D9' }],
        ["#'It''s'!A1", { sheet: "It's", cell: 'A1' }],
        ['#L40', { line: 40 }],
        ['#L40-52', { line: 40, endLine: 52 }],
        ['#L40C5', { line: 40, column: 5 }],
        ['#line=40&column=5&endLine=52', { line: 40, column: 5, endLine: 52 }],
        ['#slide=3', { slide: 3 }],
        ['#heading=Road%20map', { heading: 'Road map' }],
        ['#offset=0x1F40', { offset: 0x1f40 }],
        ['#offset=8000&length=16', { offset: 8000, length: 16 }],
        ['#paragraph=5', { paragraph: 5 }],
        ['#entry=src/a.txt', { entry: 'src/a.txt' }],
        ['#table=orders&row=10', { table: 'orders', row: 10 }],
        ['#table=orders', { table: 'orders' }],
        ['#row=3&column=2', { row: 3, column: 2 }],
    ])('parses %s', (text, expected) => {
        expect(parsed(text)).toEqual(expected);
    });

    it('reports the kind of each location', () => {
        expect(locationKind({ page: 1 })).toBe('page');
        expect(locationKind({ row: 1, column: 2 })).toBe('csv');
        expect(locationKind({ table: 't', row: 2 })).toBe('table');
        expect(locationKind({ nothing: 1 })).toBeNull();
    });

    it('round trips every kind through the canonical and the friendly form', () => {
        const samples: Location[] = [
            { page: 12 }, { page: 12, search: 'a&b=c #d' }, { page: 4, rect: [0, 0.25, 10, 2] },
            { sheet: 'Sales', cell: 'B7' }, { sheet: 'My Sheet', cell: 'A1:C3' }, { sheet: 'ü & ! sheet', cell: 'AA10' },
            { line: 1 }, { line: 40, column: 3 }, { line: 40, endLine: 52 }, { line: 40, column: 3, endLine: 52 },
            { heading: 'Road map & plans = 2026' }, { slide: 9 }, { offset: 0 }, { offset: 8000, length: 4 },
            { row: 3, column: 2 }, { entry: 'dir/file name.txt' }, { table: 'orders', row: 10 }, { table: 'ঢাকা' }, { paragraph: 5 },
        ];
        for (const sample of samples) {
            for (const friendly of [false, true]) {
                const text = formatLocation(sample, { friendly });
                expect(parsed(text)).toEqual(sample);
                expect(parsed('#' + text)).toEqual(sample);
            }
        }
    });

    it('formats offsets in hex and uses friendly forms only when lossless', () => {
        expect(formatLocation({ offset: 0x1f40 })).toBe('offset=0x1F40');
        expect(formatLocation({ line: 40, endLine: 52 }, { friendly: true })).toBe('L40-52');
        expect(formatLocation({ sheet: 'Sheet1', cell: 'B7' }, { friendly: true })).toBe('Sheet1!B7');
        expect(formatLocation({ sheet: 'My Sheet', cell: 'B7' }, { friendly: true })).toBe('sheet=My%20Sheet&cell=B7');
    });

    it('rejects unknown keys, repeated keys and mixed kinds', () => {
        for (const bad of ['#page=1&zoom=2', '#page=1&page=2', '#page=1&line=2', '#cell=B7', '#sheet=S', '#row=3', '#slide=3&paragraph=1', '#heading=a&heading=b', '#foo=1', '#=1', '#page', '#page=', '#&', '#line=5&column=0', '#table=t&column=1']) {
            expect(parseLocation(bad).ok, bad).toBe(false);
        }
    });

    it('bounds numbers, strings and paths', () => {
        for (const bad of ['#page=0', '#page=-1', '#page=1000001', '#page=1.5', '#page=1e3', '#page=0x10', '#page=99999999999999999999', '#L0', '#L5-3', '#offset=0x10000000000000', '#offset=-1', '#length=3',
            '#slide=0', '#sheet=S&cell=A0', '#sheet=S&cell=AAAA1', '#sheet=S&cell=B7:', '#sheet=S&cell=B7:D', '#page=1&rect=1,2,3', '#page=1&rect=a,b,c,d', '#page=1&rect=-1,0,1,1',
            '#entry=../etc/passwd', '#entry=/etc/passwd', '#entry=a\\b', '#entry=a/../b']) {
            expect(parseLocation(bad).ok, bad).toBe(false);
        }
        expect(parseLocation('#heading=' + 'x'.repeat(257)).ok).toBe(false);
        expect(parseLocation('#heading=' + 'x'.repeat(256)).ok).toBe(true);
        expect(parseLocation('#heading=' + 'x'.repeat(700)).ok).toBe(false);
        expect(parseLocation('#sheet=' + 'x'.repeat(129) + '&cell=A1').ok).toBe(false);
    });

    it('rejects control characters and bad escapes', () => {
        for (const bad of ['#heading=a%00b', '#heading=a%0Ab', '#heading=%E0%A4%A', '#page=1&search=%1F', '#heading=a\u0007b', '#sheet=a%7Fb&cell=A1']) {
            expect(parseLocation(bad).ok, bad).toBe(false);
        }
    });

    it('treats script-like text as plain text and never evaluates it', () => {
        const result = parseLocation('#heading=' + encodeURIComponent('javascript:alert(1)//<img onerror=x>'));
        expect(result.ok && result.location).toEqual({ heading: 'javascript:alert(1)//<img onerror=x>' });
        (globalThis as Record<string, unknown>).__pwned = false;
        parseLocation('#page=1&search=' + encodeURIComponent('"+(globalThis.__pwned=true)+"'));
        parseLocation("#'x'+(globalThis.__pwned=true)'!A1");
        expect((globalThis as Record<string, unknown>).__pwned).toBe(false);
    });

    it('validates objects that did not come from the parser', () => {
        expect(validateLocation({ page: 3 })).toEqual({ page: 3 });
        expect(validateLocation({ page: 3, extra: 1 })).toBeNull();
        expect(validateLocation({ page: '3' })).toEqual({ page: 3 });
        expect(validateLocation({ page: NaN })).toBeNull();
        expect(validateLocation({ page: 1.5 })).toBeNull();
        expect(validateLocation({ page: {} })).toBeNull();
        expect(validateLocation({ rect: [1, 2, 3, 4], page: 1 })).toEqual({ page: 1, rect: [1, 2, 3, 4] });
        expect(validateLocation(null)).toBeNull();
        expect(validateLocation([])).toBeNull();
        expect(validateLocation('page=1')).toBeNull();
        expect(() => formatLocation({ page: 0 })).toThrow();
    });

    it('survives hostile fragments without throwing or hanging', () => {
        const hostile = ['', '#', '%', '%%%', '&&&&&&', '='.repeat(500), '#' + 'a=1&'.repeat(150), "'".repeat(590) + '!', "#'" + "''".repeat(250) + "'!A1", '!'.repeat(590), '#' + 'L'.repeat(590),
            '\u0000', '#page=1\u0000', '#' + '%25'.repeat(190), 'toString', '__proto__=1', '#__proto__=1&constructor=2', '#constructor=1', '#page=1&__proto__=x'];
        let seed = 1234567;
        const next = (): number => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed; };
        const alphabet = "abcXYZ019 =&!'%#:-,.éক/\\\n_L";
        for (let i = 0; i < 4000; i++) {
            let text = '';
            const length = next() % 80;
            for (let j = 0; j < length; j++) text += alphabet[next() % alphabet.length];
            hostile.push(text);
        }
        const started = Date.now();
        for (const text of hostile) {
            const result = parseLocation(text);
            if (result.ok) expect(parseLocation(formatLocation(result.location)).ok).toBe(true);
        }
        expect(Date.now() - started).toBeLessThan(2000);
        expect(Object.keys(model.validate({ page: 1 }) ?? {})).toEqual(['page']);
    });

    it('reads spreadsheet cell bounds and column letters', () => {
        expect(model.cellBounds('B7')).toEqual({ row: 6, col: 1, endRow: 6, endCol: 1 });
        expect(model.cellBounds('D9:B7')).toEqual({ row: 6, col: 1, endRow: 8, endCol: 3 });
        expect(model.cellBounds('AA1')?.col).toBe(26);
        expect(model.columnLetters(0)).toBe('A');
        expect(model.columnLetters(26)).toBe('AA');
        expect(model.columnLetters(701)).toBe('ZZ');
        expect(model.cellBounds('nope')).toBeNull();
    });
});
