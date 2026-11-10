import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const C = require('../src/webview/engines/editors2/imageEditCore.js');

const code = (fn) => { try { fn(); } catch (e) { return e instanceof C.ImageEditError ? e.code : 'other:' + e.message; } return null; };

/** Draws a plan onto a pixel grid by mapping every source pixel through the matrix (nearest, same as a canvas for these cases). */
function applyPlan(grid, w, h, plan) {
    const out = Array.from({ length: plan.height }, () => new Array(plan.width).fill(null));
    const [a, b, c, d, e, f] = plan.matrix;
    for (let y = 0; y < plan.source.sh; y++) {
        for (let x = 0; x < plan.source.sw; x++) {
            const px = x + 0.5;
            const py = y + 0.5;
            const nx = Math.floor(a * px + c * py + e);
            const ny = Math.floor(b * px + d * py + f);
            out[ny][nx] = grid[plan.source.sy + y][plan.source.sx + x];
        }
    }
    return out;
}
// 3 wide, 2 tall:  a b c / d e f
const GRID = [['a', 'b', 'c'], ['d', 'e', 'f']];

describe('step plans', () => {
    it('rotates 90 clockwise', () => expect(applyPlan(GRID, 3, 2, C.stepPlan({ type: 'rotate', degrees: 90 }, 3, 2))).toEqual([['d', 'a'], ['e', 'b'], ['f', 'c']]));
    it('rotates 270 (90 counter clockwise)', () => expect(applyPlan(GRID, 3, 2, C.stepPlan({ type: 'rotate', degrees: 270 }, 3, 2))).toEqual([['c', 'f'], ['b', 'e'], ['a', 'd']]));
    it('rotates 180', () => expect(applyPlan(GRID, 3, 2, C.stepPlan({ type: 'rotate', degrees: 180 }, 3, 2))).toEqual([['f', 'e', 'd'], ['c', 'b', 'a']]));
    it('flips horizontally and vertically', () => {
        expect(applyPlan(GRID, 3, 2, C.stepPlan({ type: 'flip', axis: 'h' }, 3, 2))).toEqual([['c', 'b', 'a'], ['f', 'e', 'd']]);
        expect(applyPlan(GRID, 3, 2, C.stepPlan({ type: 'flip', axis: 'v' }, 3, 2))).toEqual([['d', 'e', 'f'], ['a', 'b', 'c']]);
    });
    it('crops', () => expect(applyPlan(GRID, 3, 2, C.stepPlan({ type: 'crop', rect: { x: 1, y: 0, w: 2, h: 1 } }, 3, 2))).toEqual([['b', 'c']]));
    it('rejects bad steps', () => {
        expect(code(() => C.stepPlan({ type: 'rotate', degrees: 45 }, 3, 2))).toBe('step');
        expect(code(() => C.stepPlan({ type: 'flip', axis: 'x' }, 3, 2))).toBe('step');
        expect(code(() => C.stepPlan({ type: 'crop', rect: { x: 2, y: 0, w: 5, h: 1 } }, 3, 2))).toBe('step');
        expect(code(() => C.stepPlan({ type: 'crop', rect: { x: NaN, y: 0, w: 1, h: 1 } }, 3, 2))).toBe('step');
        expect(code(() => C.stepPlan({ type: 'crop', rect: { x: -1, y: 0, w: 1, h: 1 } }, 3, 2))).toBe('step');
        expect(code(() => C.stepPlan(null, 3, 2))).toBe('step');
        expect(code(() => C.stepPlan({ type: 'nope' }, 3, 2))).toBe('step');
    });
});

describe('sizes and the 50 megapixel cap', () => {
    it('tracks size through steps', () => {
        expect(C.finalSize(300, 200, [{ type: 'rotate', degrees: 90 }, { type: 'crop', rect: { x: 0, y: 0, w: 50, h: 40 } }, { type: 'resize', width: 10, height: 8 }])).toEqual({ width: 10, height: 8 });
    });
    it('refuses pictures and results over 50 megapixels', () => {
        expect(code(() => C.checkSize(7072, 7072))).toBe('too-many-pixels');
        expect(() => C.checkSize(7071, 7071)).not.toThrow();
        expect(code(() => C.checkSize(40000, 1))).toBe('too-many-pixels');
        expect(code(() => C.checkSize(0, 10))).toBe('empty');
        expect(code(() => C.finalSize(5000, 5000, [{ type: 'resize', width: 9000, height: 9000 }]))).toBe('too-many-pixels');
    });
});

describe('rectangles', () => {
    it('clamps into the picture', () => {
        expect(C.clampRect({ x: -5, y: 3.6, w: 500, h: 0 }, 100, 50)).toEqual({ x: 0, y: 4, w: 100, h: 1 });
        expect(C.clampRect({ x: 95, y: 0, w: 20, h: 10 }, 100, 50)).toEqual({ x: 80, y: 0, w: 20, h: 10 });
    });
    it('builds a rectangle from two points in any order', () => {
        expect(C.rectFromPoints({ x: 50, y: 40 }, { x: 10, y: 5 }, 100, 100)).toEqual({ x: 10, y: 5, w: 40, h: 35 });
        expect(C.rectFromPoints({ x: -20, y: -20 }, { x: 500, y: 500 }, 100, 80)).toEqual({ x: 0, y: 0, w: 100, h: 80 });
    });
    it('moves and grows with the keyboard rules', () => {
        const r = { x: 10, y: 10, w: 20, h: 20 };
        expect(C.rectForKey(r, 'ArrowRight', false, false, 100, 100)).toEqual({ x: 11, y: 10, w: 20, h: 20 });
        expect(C.rectForKey(r, 'ArrowLeft', true, false, 100, 100)).toEqual({ x: 0, y: 10, w: 20, h: 20 });
        expect(C.rectForKey(r, 'ArrowDown', false, true, 100, 100)).toEqual({ x: 10, y: 10, w: 20, h: 21 });
        expect(C.rectForKey(r, 'ArrowUp', true, true, 100, 100)).toEqual({ x: 10, y: 10, w: 20, h: 10 });
        expect(C.rectForKey(r, 'a', false, false, 100, 100)).toBeNull();
        expect(C.rectForKey({ x: 90, y: 0, w: 10, h: 10 }, 'ArrowRight', false, false, 100, 100).x).toBe(90);
    });
});

describe('resize maths', () => {
    it('keeps the aspect ratio when locked', () => {
        expect(C.resizeDims(400, 200, { width: 100, height: 200 }, 'width', true)).toEqual({ width: 100, height: 50 });
        expect(C.resizeDims(400, 200, { width: 400, height: 50 }, 'height', true)).toEqual({ width: 100, height: 50 });
        expect(C.resizeDims(400, 200, { width: 100, height: 33 }, 'width', false)).toEqual({ width: 100, height: 33 });
    });
    it('never returns a side below 1 and refuses over the cap', () => {
        expect(C.resizeDims(1000, 10, { width: 1, height: 10 }, 'width', true)).toEqual({ width: 1, height: 1 });
        expect(code(() => C.resizeDims(1000, 1000, { width: 20000, height: 1 }, 'width', true))).toBe('too-many-pixels');
    });
});

describe('brightness and contrast', () => {
    it('changes nothing at zero and leaves alpha alone', () => {
        const data = new Uint8ClampedArray([10, 20, 30, 40]);
        C.adjustPixels(data, 0, 0);
        expect([...data]).toEqual([10, 20, 30, 40]);
    });
    it('brightens, darkens and changes contrast', () => {
        const up = C.adjustPixels(new Uint8ClampedArray([100, 100, 100, 77]), 50, 0);
        expect(up[0]).toBeGreaterThan(200);
        expect(up[3]).toBe(77);
        expect(C.adjustPixels(new Uint8ClampedArray([100, 100, 100, 255]), -50, 0)[0]).toBe(0);
        const high = C.adjustPixels(new Uint8ClampedArray([200, 60, 128, 255]), 0, 60);
        expect(high[0]).toBeGreaterThan(200);
        expect(high[1]).toBeLessThan(60);
        expect(high[2]).toBe(128);
    });
    it('clamps out-of-range levels', () => {
        expect(C.withAdjust(C.initialState(), 500, -500)).toMatchObject({ brightness: 100, contrast: -100 });
    });
});

describe('history', () => {
    it('keeps 20 steps and drops the oldest', () => {
        const h = C.createHistory();
        let state = C.initialState();
        for (let i = 0; i < 25; i++) state = h.push(C.withStep(state, { type: 'flip', axis: 'h' }));
        let undone = 0;
        while (h.canUndo()) { h.undo(); undone += 1; }
        expect(undone).toBe(20);
        expect(h.current().steps.length).toBe(5);
    });
    it('redo, new push after undo, and reset', () => {
        const h = C.createHistory();
        const s1 = h.push(C.withStep(h.current(), { type: 'rotate', degrees: 90 }));
        h.undo();
        expect(h.canRedo()).toBe(true);
        expect(h.redo()).toBe(s1);
        h.undo();
        h.push(C.withAdjust(h.current(), 10, 0));
        expect(h.canRedo()).toBe(false);
        expect(C.isChanged(h.current())).toBe(true);
        h.reset();
        expect(C.isChanged(h.current())).toBe(false);
        expect(h.canUndo()).toBe(false);
    });
});

describe('saving', () => {
    it('maps the same format and refuses gif', () => {
        expect(C.sameFormat('jpeg')).toBe('jpg');
        expect(C.sameFormat('PNG')).toBe('png');
        expect(C.sameFormat('gif')).toBeNull();
    });
    it('builds safe names', () => {
        expect(C.saveName('photo.jpeg', 'jpg')).toBe('photo-edited.jpg');
        expect(C.saveName('../../a:b.png', 'webp')).toBe('_.._a_b-edited.webp');
        expect(code(() => C.saveName('x.png', 'gif'))).toBe('format');
    });
    it('encodes a BMP with the right header and bottom-up rows', () => {
        const rgba = new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 0, 0, 0, 0]);
        const bmp = C.encodeBmp(rgba, 2, 2);
        expect(String.fromCharCode(bmp[0], bmp[1])).toBe('BM');
        const view = new DataView(bmp.buffer);
        expect(view.getInt32(18, true)).toBe(2);
        expect(view.getInt32(22, true)).toBe(2);
        expect(bmp.length).toBe(54 + 8 * 2);
        // bottom row first: pixel (0,1) blue as B,G,R then the transparent pixel flattened to white
        expect([...bmp.slice(54, 57)]).toEqual([255, 0, 0]);
        expect([...bmp.slice(57, 60)]).toEqual([255, 255, 255]);
        expect([...bmp.slice(62, 65)]).toEqual([0, 0, 255]);
    });
    it('refuses short pixel data and huge sizes', () => {
        expect(code(() => C.encodeBmp(new Uint8Array(3), 2, 2))).toBe('data');
        expect(code(() => C.encodeBmp(new Uint8Array(4), 60000, 1))).toBe('too-many-pixels');
    });
});
