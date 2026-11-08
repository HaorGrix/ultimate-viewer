import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const L = require('../src/webview/mdLocate.js');

describe('line helpers', () => {
    it('counts lines without counting a final line break', () => {
        expect(L.lineCount('')).toBe(1);
        expect(L.lineCount('a')).toBe(1);
        expect(L.lineCount('a\nb')).toBe(2);
        expect(L.lineCount('a\nb\n')).toBe(2);
        expect(L.lineCount('\n\n')).toBe(2);
    });

    it('finds where a line starts and which line an offset is on', () => {
        const text = 'one\ntwo\r\nthree\n';
        expect(L.lineStart(text, 1)).toBe(0);
        expect(L.lineStart(text, 2)).toBe(4);
        expect(L.lineStart(text, 3)).toBe(9);
        expect(L.lineStart(text, 4)).toBe(-1);
        expect(L.lineStart(text, 0)).toBe(-1);
        expect(L.lineOfOffset(text, 0)).toBe(1);
        expect(L.lineOfOffset(text, 5)).toBe(2);
        expect(L.lineOfOffset(text, 999)).toBe(4);
    });

    it('selects whole lines without their line breaks', () => {
        const text = 'one\ntwo\r\nthree\n';
        expect(L.lineRange(text, 2)).toEqual({ start: 4, end: 7 });
        expect(L.lineRange(text, 1, 2)).toEqual({ start: 0, end: 7 });
        expect(L.lineRange(text, 3, 99)).toEqual({ start: 9, end: 14 });
        expect(L.lineRange(text, 9)).toBeNull();
    });

    it('finds Markdown headings, ignoring fenced code and Markdown marks', () => {
        const text = ['# Title', '', '```', '# not a heading', '```', '## Road *map* ##', 'Setext', '======', '- item', '---'].join('\n');
        expect(L.findHeadingLine(text, 'Title')).toBe(1);
        expect(L.findHeadingLine(text, 'not a heading')).toBe(0);
        expect(L.findHeadingLine(text, 'road map')).toBe(6);
        expect(L.findHeadingLine(text, 'setext')).toBe(7);
        expect(L.findHeadingLine(text, 'item')).toBe(0);
    });

    it('maps lexer tokens to source lines', () => {
        const tokens = [
            { type: 'heading', raw: '# T\n\n' }, { type: 'space', raw: '' }, { type: 'paragraph', raw: 'a\nb\n\n' }, { type: 'code', raw: '```\nx\n```' },
        ];
        const blocks = L.blockLines(tokens);
        expect(blocks).toEqual([
            { type: 'heading', startLine: 1, endLine: 1 },
            { type: 'paragraph', startLine: 3, endLine: 4 },
            { type: 'code', startLine: 6, endLine: 8 },
        ]);
        expect(L.blockForLine(blocks, 1)).toBe(0);
        expect(L.blockForLine(blocks, 4)).toBe(1);
        expect(L.blockForLine(blocks, 99)).toBe(2);
        expect(L.blockForLine([], 1)).toBe(-1);
    });
});
