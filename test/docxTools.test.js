import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Tools = require('../src/webview/docxTools.js');

describe('Word outline', () => {
    it('lists headings and titles with their level, skipping empty ones', () => {
        const outline = Tools.buildOutline([
            { className: 'docx_title', text: 'Report' },
            { className: 'docx_normal', text: 'Body text' },
            { className: 'docx_heading1', text: '  Intro  ' },
            { className: 'docx_heading2', text: 'Part   one' },
            { className: 'docx_heading3', text: '   ' },
            { className: 'docx_subtitle', text: 'Sub' },
            { className: 'docx_Heading_2', text: 'Other' },
        ]);
        expect(outline).toEqual([
            { index: 0, level: 1, text: 'Report' },
            { index: 2, level: 1, text: 'Intro' },
            { index: 3, level: 2, text: 'Part one' },
            { index: 6, level: 2, text: 'Other' },
        ]);
    });
});

describe('Word search', () => {
    const texts = ['Hello world', 'no match here', 'World of WORLDS'];
    it('finds every match in reading order, ignoring case by default', () => {
        expect(Tools.findMatches(texts, 'world', false)).toEqual([
            { paragraph: 0, start: 6, end: 11 }, { paragraph: 2, start: 0, end: 5 }, { paragraph: 2, start: 9, end: 14 },
        ]);
    });
    it('respects match case', () => {
        expect(Tools.findMatches(texts, 'World', true)).toEqual([{ paragraph: 2, start: 0, end: 5 }]);
    });
    it('does not overlap matches and ignores an empty query', () => {
        expect(Tools.findMatches(['aaaa'], 'aa', true)).toHaveLength(2);
        expect(Tools.findMatches(texts, '', false)).toEqual([]);
    });
    it('stops at the match cap', () => {
        expect(Tools.findMatches(['a'.repeat(Tools.MAX_MATCHES + 50)], 'a', true)).toHaveLength(Tools.MAX_MATCHES);
    });
    it('wraps around when stepping', () => {
        expect(Tools.stepMatch(2, 3, 1)).toBe(0);
        expect(Tools.stepMatch(0, 3, -1)).toBe(2);
        expect(Tools.stepMatch(0, 0, 1)).toBe(-1);
    });
});

describe('Word zoom', () => {
    it('steps through the levels and stops at the ends', () => {
        expect(Tools.stepZoom(1, 1)).toBe(1.25);
        expect(Tools.stepZoom(1, -1)).toBe(0.75);
        expect(Tools.stepZoom(3, 1)).toBe(3);
        expect(Tools.stepZoom(0.5, -1)).toBe(0.5);
    });
});
