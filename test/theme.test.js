import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const T = require('../src/webview/theme.js');
const c = (hex) => T.parseColor(hex);

describe('colour parsing', () => {
    it('reads hex, rgb, rgba and color(srgb)', () => {
        expect(c('#fff')).toEqual({ r: 255, g: 255, b: 255, a: 1 });
        expect(c('#12323a')).toEqual({ r: 18, g: 50, b: 58, a: 1 });
        expect(c('#00000080').a).toBeCloseTo(0.502, 2);
        expect(c('rgb(10, 20, 30)')).toEqual({ r: 10, g: 20, b: 30, a: 1 });
        expect(c('rgba(10 20 30 / 0.5)').a).toBe(0.5);
        expect(c('color(srgb 1 0 0 / 0.25)')).toEqual({ r: 255, g: 0, b: 0, a: 0.25 });
        expect(c('not a colour')).toBeNull();
    });
});

describe('contrast maths (WCAG 2.x)', () => {
    it('matches the published reference values', () => {
        expect(T.contrast(c('#000'), c('#fff'))).toBeCloseTo(21, 5);
        expect(T.contrast(c('#fff'), c('#fff'))).toBeCloseTo(1, 5);
        expect(T.contrast(c('#767676'), c('#fff'))).toBeCloseTo(4.54, 2);
        expect(T.contrast(c('#777'), c('#fff'))).toBeLessThan(4.5);
    });
    it('composites translucent text over its background first', () => {
        const half = { r: 0, g: 0, b: 0, a: 0.5 };
        expect(T.contrast(half, c('#fff'))).toBeCloseTo(T.contrast(c('#808080'), c('#fff')), 1);
    });
});

describe('ensureContrast', () => {
    it('leaves a passing colour untouched', () => {
        const fg = c('#222');
        expect(T.ensureContrast(fg, c('#fff'), 4.5)).toBe(fg);
    });
    it('fixes a failing colour with the smallest shift and keeps it readable once painted', () => {
        for (const [fg, bg, min] of [['#808080', '#777777', 4.5], ['#657b83', '#fdf6e3', 4.5], ['#999', '#fff', 4.5], ['#7b7b7b', '#787878', 3], ['#ff0000', '#ff0000', 4.5]]) {
            const out = T.ensureContrast(c(fg), c(bg), min);
            expect(T.contrast(out, c(bg))).toBeGreaterThanOrEqual(min);
        }
    });
    it('moves toward the better extreme: dark on light, light on dark', () => {
        const darker = T.ensureContrast(c('#aaa'), c('#fff'), 4.5);
        expect(T.luminance(darker)).toBeLessThan(T.luminance(c('#aaa')));
        const lighter = T.ensureContrast(c('#555'), c('#222'), 4.5);
        expect(T.luminance(lighter)).toBeGreaterThan(T.luminance(c('#555')));
    });
    it('can always reach 4.5 on any background', () => {
        for (let v = 0; v <= 255; v += 5) {
            const bg = { r: v, g: v, b: v, a: 1 };
            expect(T.contrast(T.ensureContrast(bg, bg, 4.5), bg)).toBeGreaterThanOrEqual(4.5);
        }
    });
});

describe('cellTextColor', () => {
    const dark = c('#1e1e1e');
    const light = c('#ffffff');
    it('picks black or white for a filled cell with no text colour', () => {
        expect(T.cellTextColor(null, c('#1f2933'), light)).toEqual(T.WHITE);
        expect(T.cellTextColor(null, c('#fff3b0'), dark)).toEqual(T.BLACK);
    });
    it('leaves an unfilled cell without a colour alone, so it inherits the theme', () => {
        expect(T.cellTextColor(null, null, dark)).toBeNull();
    });
    it('rescues author black on a dark theme but keeps it on a light one', () => {
        const onDark = T.cellTextColor(c('#000'), null, dark);
        expect(T.contrast(onDark, dark)).toBeGreaterThanOrEqual(4.5);
        const onLight = T.cellTextColor(c('#000'), null, light);
        expect(onLight).toEqual(c('#000'));
    });
});

describe('guard pairs', () => {
    it('checks header text against the hover colour, because toolbar buttons change background on hover', () => {
        expect(T.PAIRS.some(([fg, bg, min]) => fg === '--uv-header-fg' && bg === '--uv-hover' && min === 4.5)).toBe(true);
    });
});
