import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const W = require('../src/webview/sheetWindow.js');

describe('createAxis', () => {
    it('is plain arithmetic with no overrides', () => {
        const axis = W.createAxis({ count: 1048576, size: 24 });
        expect(axis.offset(1)).toBe(0);
        expect(axis.offset(2)).toBe(24);
        expect(axis.total()).toBe(1048576 * 24);
        expect(axis.indexAt(0)).toBe(1);
        expect(axis.indexAt(23.9)).toBe(1);
        expect(axis.indexAt(24)).toBe(2);
        expect(axis.indexAt(1e12)).toBe(1048576);
        expect(axis.indexAt(-5)).toBe(1);
        expect(axis.sizeOf(5)).toBe(24);
        expect(axis.sizeOf(0)).toBe(0);
        expect(axis.sizeOf(1048577)).toBe(0);
    });

    it('uses prefix sums when the file sizes some items itself', () => {
        const axis = W.createAxis({ count: 6, size: 10, overrides: { 2: 50, 4: 5 } });
        expect([1, 2, 3, 4, 5, 6, 7].map(axis.offset)).toEqual([0, 10, 60, 70, 75, 85, 95]);
        expect(axis.total()).toBe(95);
        expect(axis.sizeOf(2)).toBe(50);
        expect(axis.indexAt(9)).toBe(1);
        expect(axis.indexAt(10)).toBe(2);
        expect(axis.indexAt(59)).toBe(2);
        expect(axis.indexAt(60)).toBe(3);
        expect(axis.indexAt(74)).toBe(4);
        expect(axis.indexAt(75)).toBe(5);
        expect(axis.indexAt(94)).toBe(6);
        expect(axis.indexAt(500)).toBe(6);
    });

    it('agrees with a linear scan for every position of a mixed axis', () => {
        const overrides = {};
        for (let i = 3; i <= 200; i += 7) overrides[i] = 3 + (i % 11);
        const axis = W.createAxis({ count: 200, size: 9, overrides });
        for (let pos = 0; pos < axis.total(); pos += 1) {
            let expected = 1;
            while (axis.offset(expected + 1) <= pos) expected++;
            expect(axis.indexAt(pos)).toBe(expected);
        }
    });

    it('resizes one item and keeps the total right', () => {
        const axis = W.createAxis({ count: 5, size: 10 });
        axis.setSize(3, 40);
        expect(axis.total()).toBe(80);
        expect(axis.offset(4)).toBe(60);
        expect(axis.overrides()).toEqual({ 3: 40 });
    });

    it('handles an empty axis', () => {
        const axis = W.createAxis({ count: 0, size: 10 });
        expect(axis.total()).toBe(0);
        expect(axis.indexAt(5)).toBe(0);
        expect(W.visibleRange(axis, 0, 100, 3)).toEqual({ first: 1, last: 0 });
    });
});

describe('createScroller', () => {
    it('maps one to one when the sheet fits', () => {
        const s = W.createScroller(5000, 600);
        expect(s.scaled).toBe(false);
        expect(s.maxVirtual).toBe(4400);
        expect(s.toVirtual(1234)).toBe(1234);
        expect(s.toPhysical(1234)).toBe(1234);
        expect(s.toVirtual(99999)).toBe(4400);
    });

    it('stretches the scrollbar over a sheet taller than the browser allows', () => {
        const rows = 1048576;
        const total = rows * 24;
        const viewport = 700;
        const s = W.createScroller(total, viewport);
        expect(total).toBeGreaterThan(W.MAX_PHYSICAL_PX);
        expect(s.scaled).toBe(true);
        expect(s.maxPhysical).toBeLessThan(W.MAX_PHYSICAL_PX);
        expect(s.toVirtual(0)).toBe(0);
        expect(s.toVirtual(s.maxPhysical)).toBeCloseTo(total - viewport, 3);
        expect(s.toPhysical(total - viewport)).toBeCloseTo(s.maxPhysical, 3);
        // the last row is reachable and fully inside the window at the end of the scrollbar
        const axis = W.createAxis({ count: rows, size: 24 });
        const end = s.toVirtual(s.maxPhysical);
        const range = W.visibleRange(axis, end, viewport, 0);
        expect(range.last).toBe(rows);
        expect(axis.offset(rows + 1) - end).toBeLessThanOrEqual(viewport + 1e-6);
    });

    it('is monotonic and round-trips', () => {
        const s = W.createScroller(40e6, 800);
        let last = -1;
        for (let p = 0; p <= s.maxPhysical; p += s.maxPhysical / 997) {
            const v = s.toVirtual(p);
            expect(v).toBeGreaterThanOrEqual(last);
            last = v;
            expect(s.toPhysical(v)).toBeCloseTo(p, 4);
        }
    });

    it('has nothing to scroll when the content is smaller than the window', () => {
        const s = W.createScroller(100, 600);
        expect(s.maxVirtual).toBe(0);
        expect(s.toVirtual(50)).toBe(0);
        expect(s.toPhysical(50)).toBe(0);
    });
});

describe('visibleRange, hitTest, revealOffset', () => {
    const axis = W.createAxis({ count: 1000, size: 20 });

    it('lists the items that touch the window plus overscan, clamped to the axis', () => {
        expect(W.visibleRange(axis, 0, 100, 0)).toEqual({ first: 1, last: 5 });
        expect(W.visibleRange(axis, 0, 100, 3)).toEqual({ first: 1, last: 8 });
        expect(W.visibleRange(axis, 10, 100, 0)).toEqual({ first: 1, last: 6 });
        expect(W.visibleRange(axis, 200, 100, 2)).toEqual({ first: 9, last: 17 });
        expect(W.visibleRange(axis, 19990, 500, 5)).toEqual({ first: 995, last: 1000 });
    });

    it('finds the cell under a point', () => {
        const cols = W.createAxis({ count: 30, size: 100, overrides: { 1: 40 } });
        expect(W.hitTest(axis, cols, 0, 0)).toEqual({ row: 1, col: 1 });
        expect(W.hitTest(axis, cols, 39, 19)).toEqual({ row: 1, col: 1 });
        expect(W.hitTest(axis, cols, 40, 20)).toEqual({ row: 2, col: 2 });
        expect(W.hitTest(axis, cols, 141, 999 * 20)).toEqual({ row: 1000, col: 3 });
        expect(W.hitTest(axis, cols, 1e9, 1e9)).toEqual({ row: 1000, col: 30 });
    });

    it('scrolls the least that brings an item fully into view', () => {
        expect(W.revealOffset(axis, 3, 0, 100)).toBe(0);
        expect(W.revealOffset(axis, 10, 0, 100)).toBe(100);
        expect(W.revealOffset(axis, 2, 300, 100)).toBe(20);
        expect(W.revealOffset(axis, 1000, 0, 100)).toBe(1000 * 20 - 100);
    });
});

describe('merged cells', () => {
    const merges = [
        { r1: 1, c1: 1, r2: 1, c2: 4 },
        { r1: 50, c1: 2, r2: 120, c2: 3 },
        { r1: 900, c1: 1, r2: 905, c2: 1 },
    ];

    it('returns merges that touch the window, including ones that start above it', () => {
        const hit = W.mergesInWindow(merges, { first: 100, last: 140 }, { first: 1, last: 10 });
        expect(hit).toEqual([merges[1]]);
        expect(W.mergesInWindow(merges, { first: 1, last: 10 }, { first: 3, last: 6 })).toEqual([merges[0]]);
        expect(W.mergesInWindow(merges, { first: 300, last: 400 }, { first: 1, last: 10 })).toEqual([]);
        expect(W.mergesInWindow(merges, { first: 1, last: 10 }, { first: 5, last: 6 })).toEqual([]);
    });

    it('finds the merge that covers a cell', () => {
        expect(W.mergeAt(merges, 60, 3)).toBe(merges[1]);
        expect(W.mergeAt(merges, 60, 4)).toBeNull();
        expect(W.mergeAt(merges, 1, 4)).toBe(merges[0]);
    });
});
