import { describe, it, expect } from 'vitest';

const { Edit, MIN_PART } = require('../src/webview/engines/editmedia/videoTimelineUi.js');

const whole = [{ source: 0, start: 0, end: 10 }];

describe('video timeline edits', () => {
    it('splits the part the time is inside of, and refuses a time at an edge', () => {
        const result = Edit.split(whole, 4);
        expect(result.parts).toEqual([{ source: 0, start: 0, end: 4 }, { source: 0, start: 4, end: 10 }]);
        expect(result.index).toBe(1);
        expect(Edit.split(whole, 0)).toBeNull();
        expect(Edit.split(whole, 10)).toBeNull();
        expect(Edit.split(whole, MIN_PART / 2)).toBeNull();
    });

    it('never changes the list it was given', () => {
        const before = JSON.stringify(whole);
        Edit.split(whole, 4);
        Edit.setEdge(whole, 0, 'end', 5, 10);
        Edit.remove([...whole, { source: 0, start: 11, end: 12 }], 0);
        expect(JSON.stringify(whole)).toBe(before);
    });

    it('removes a part but keeps the last one', () => {
        const two = Edit.split(whole, 4).parts;
        expect(Edit.remove(two, 0)).toEqual([{ source: 0, start: 4, end: 10 }]);
        expect(Edit.remove(whole, 0)).toBeNull();
        expect(Edit.remove(two, 5)).toBeNull();
    });

    it('moves an edge inside the neighbours and keeps a minimum length', () => {
        const two = [{ source: 0, start: 0, end: 3 }, { source: 0, start: 6, end: 10 }];
        expect(Edit.setEdge(two, 0, 'end', 5, 10)[0].end).toBe(5);
        expect(Edit.setEdge(two, 0, 'end', 9, 10)[0].end).toBe(6);
        expect(Edit.setEdge(two, 0, 'end', 0, 10)[0].end).toBeCloseTo(MIN_PART);
        expect(Edit.setEdge(two, 1, 'start', -5, 10)[1].start).toBe(3);
        expect(Edit.setEdge(two, 1, 'end', 99, 10)[1].end).toBe(10);
        expect(Edit.setEdge(two, 9, 'end', 1, 10)).toBeNull();
        const touching = Edit.split(whole, 4).parts;
        expect(Edit.setEdge(touching, 0, 'end', 7, 10)[0].end).toBe(4);
    });

    it('finds the part at a time and the next start after a gap', () => {
        const gap = [{ source: 0, start: 0, end: 2 }, { source: 0, start: 5, end: 8 }, { source: 1, start: 0, end: 3 }];
        expect(Edit.partAt(gap, 1)).toBe(0);
        expect(Edit.partAt(gap, 3)).toBe(-1);
        expect(Edit.partAt(gap, 6)).toBe(1);
        expect(Edit.nextStart(gap, 3)).toBe(5);
        expect(Edit.nextStart(gap, 9)).toBeNull();
    });

    it('compares two lists by value', () => {
        expect(Edit.same(whole, [{ start: 0, end: 10 }])).toBe(true);
        expect(Edit.same(whole, [{ source: 0, start: 0, end: 9 }])).toBe(false);
        expect(Edit.same(whole, [])).toBe(false);
    });
});
