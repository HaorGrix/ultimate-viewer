import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Core = require('../src/webview/reviewCore.js');

const solid = (w, h, rgba) => ({ width: w, height: h, data: new Uint8ClampedArray(Array.from({ length: w * h }, () => rgba).flat()) });
const t = (key, vars) => key.replace(/\{(\w+)\}/g, (m, n) => vars[n]);

describe('headlineText', () => {
    it('writes counts and page lists', () => {
        expect(Core.headlineText({ area: 'lines', count: 12 }, t)).toBe('Changed lines: 12');
        expect(Core.headlineText({ area: 'cells', count: 3 }, t)).toBe('Changed cells: 3');
        expect(Core.headlineText({ area: 'pages', count: 2, list: [2, 5] }, t)).toBe('Changed pages: 2, 5');
        expect(Core.headlineText({ area: 'pages', count: 40, list: [1, 2] }, t)).toBe('Changed pages: 1, 2, ...');
        expect(Core.headlineText({ area: 'mixed', count: 4 }, t)).toBe('Changes: 4');
        expect(Core.headlineText(null, t)).toBe('');
    });
});

describe('pixelDiff', () => {
    it('finds no difference in identical pictures', () => {
        const r = Core.pixelDiff(solid(4, 4, [10, 20, 30, 255]), solid(4, 4, [10, 20, 30, 255]));
        expect(r).toMatchObject({ ok: true, changed: 0, bounds: null });
    });

    it('counts exactly the changed pixels and their bounds', () => {
        const a = solid(10, 10, [0, 0, 0, 255]);
        const b = solid(10, 10, [0, 0, 0, 255]);
        for (const [x, y] of [[2, 3], [3, 3], [4, 5]]) b.data[(y * 10 + x) * 4] = 200;
        const r = Core.pixelDiff(a, b);
        expect(r.changed).toBe(3);
        expect(r.bounds).toEqual({ x: 2, y: 3, width: 3, height: 3 });
        expect(r.heat[(3 * 10 + 2) * 4]).toBe(255);
        expect(r.heat[(0 * 10 + 0) * 4 + 3]).toBe(0);
    });

    it('ignores differences at or below the threshold', () => {
        const a = solid(2, 2, [100, 100, 100, 255]);
        const b = solid(2, 2, [108, 100, 100, 255]);
        expect(Core.pixelDiff(a, b).changed).toBe(0);
        expect(Core.pixelDiff(a, b, 7).changed).toBe(4);
    });

    it('treats the area outside the smaller picture as changed', () => {
        const r = Core.pixelDiff(solid(2, 2, [1, 1, 1, 255]), solid(3, 2, [1, 1, 1, 255]));
        expect(r).toMatchObject({ width: 3, height: 2, changed: 2 });
    });

    it('refuses pictures above the pixel cap', () => {
        expect(Core.pixelDiff({ width: 10000, height: 6000, data: new Uint8ClampedArray(0) }, solid(1, 1, [0, 0, 0, 0]))).toMatchObject({ ok: false, reason: 'too-large' });
    });
});

describe('markStyle', () => {
    it('builds an id selector list and drops anything that is not a positive integer', () => {
        expect(Core.markStyle([[2, 3], [5, 1]])).toBe('#cell-2-3,\n#cell-5-1 { outline: 2px solid var(--uv-accent); outline-offset: -2px; }');
        expect(Core.markStyle([['x', 1], [0, 1], [1.5, 2]])).toBe('');
        expect(Core.markStyle([])).toBe('');
    });
});
