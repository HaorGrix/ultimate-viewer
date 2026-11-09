import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const modes = require('../src/webview/pdfViewModes.js');
const present = require('../src/webview/pdfPresent.js');

describe('parseViewSettings', () => {
    it('keeps valid values and replaces anything else with the default', () => {
        expect(modes.parseViewSettings({ zoom: 'fitWidth', sidebar: 'outline', scroll: 'wrapped', spread: 'even' })).toEqual({ zoom: 'fitWidth', sidebar: 'outline', scroll: 'wrapped', spread: 'even' });
        expect(modes.parseViewSettings({ zoom: '999', sidebar: 3, scroll: 'diagonal', spread: null })).toEqual(modes.DEFAULTS);
        expect(modes.parseViewSettings(null)).toEqual(modes.DEFAULTS);
    });
});

describe('spreadGroups', () => {
    it('pairs odd spreads from page 1 and even spreads from page 2', () => {
        expect(modes.spreadGroups(5, 'odd')).toEqual([[1, 2], [3, 4], [5]]);
        expect(modes.spreadGroups(5, 'even')).toEqual([[1], [2, 3], [4, 5]]);
        expect(modes.spreadGroups(3, 'none')).toEqual([[1], [2], [3]]);
        expect(modes.spreadGroups(0, 'even')).toEqual([]);
        expect(modes.spreadGroups(1, 'odd')).toEqual([[1]]);
    });
    it('steps by spread and stops at the ends', () => {
        expect(modes.stepTarget(5, 1, 1, 'odd')).toBe(3);
        expect(modes.stepTarget(5, 4, -1, 'odd')).toBe(1);
        expect(modes.stepTarget(5, 5, 1, 'odd')).toBe(5);
        expect(modes.stepTarget(5, 1, -1, 'none')).toBe(1);
        expect(modes.stepTarget(5, 2, 1, 'none')).toBe(3);
    });
    it('knows how many pages are wide', () => {
        expect(modes.columns('none')).toBe(1);
        expect(modes.columns('odd')).toBe(2);
    });
});

describe('presentation keys', () => {
    const step = (d) => 5 + d;
    it('moves with the arrow, page and space keys, and jumps with Home and End', () => {
        expect(present.keyTarget('ArrowRight', false, 5, 9, step)).toBe(6);
        expect(present.keyTarget('PageUp', false, 5, 9, step)).toBe(4);
        expect(present.keyTarget(' ', true, 5, 9, step)).toBe(4);
        expect(present.keyTarget('Home', false, 5, 9, step)).toBe(1);
        expect(present.keyTarget('End', false, 5, 9, step)).toBe(9);
        expect(present.keyTarget('x', false, 5, 9, step)).toBeNull();
    });
});
