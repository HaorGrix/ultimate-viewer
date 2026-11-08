import { describe, expect, it } from 'vitest';
import { BaselineStore } from '../../src/review/baselineStore';

const bytes = (n: number, fill = 1): Uint8Array => new Uint8Array(n).fill(fill);

describe('BaselineStore', () => {
    it('keeps and returns slots per document', () => {
        const s = new BaselineStore(1000);
        expect(s.set('a', 'current', bytes(10, 1))).toBe(true);
        expect(s.set('a', 'previous', bytes(10, 2))).toBe(true);
        expect(s.get('a', 'previous')?.[0]).toBe(2);
        expect(s.get('b', 'previous')).toBeUndefined();
        s.clear('a', 'previous');
        expect(s.has('a', 'previous')).toBe(false);
        s.drop('a');
        expect(s.has('a', 'current')).toBe(false);
        expect(s.totalBytes).toBe(0);
    });

    it('counts a buffer shared by two slots once', () => {
        const s = new BaselineStore(1000);
        const shared = bytes(100);
        s.set('a', 'current', shared);
        s.set('a', 'saved', shared);
        expect(s.totalBytes).toBe(100);
    });

    it('does not keep content larger than half the cap and leaves the slot empty', () => {
        const s = new BaselineStore(100);
        s.set('a', 'previous', bytes(10));
        expect(s.set('a', 'previous', bytes(51))).toBe(false);
        expect(s.has('a', 'previous')).toBe(false);
        expect(s.set('a', 'previous', bytes(50))).toBe(true);
    });

    it('drops the oldest droppable versions of other documents first when the total passes the cap', () => {
        const s = new BaselineStore(200);
        s.set('a', 'current', bytes(40, 1));
        s.set('a', 'previous', bytes(40, 2));
        s.set('b', 'current', bytes(40, 3));
        s.set('b', 'previous', bytes(40, 4));
        expect(s.totalBytes).toBe(160);
        s.set('c', 'current', bytes(40, 5));
        s.set('c', 'previous', bytes(40, 6));
        expect(s.totalBytes).toBeLessThanOrEqual(200);
        expect(s.has('a', 'previous')).toBe(false);
        expect(s.has('a', 'current')).toBe(true);
        expect(s.has('b', 'previous')).toBe(true);
        expect(s.has('c', 'previous')).toBe(true);
    });

    it('drops current content of other documents only after every droppable slot is gone', () => {
        const s = new BaselineStore(100);
        s.set('a', 'current', bytes(45, 1));
        s.set('b', 'current', bytes(45, 2));
        s.set('c', 'current', bytes(45, 3));
        expect(s.totalBytes).toBeLessThanOrEqual(100);
        expect(s.has('a', 'current')).toBe(false);
        expect(s.has('c', 'current')).toBe(true);
    });

    it('keeps one document inside its half of the cap by dropping its own oldest extras', () => {
        const s = new BaselineStore(100);
        s.set('a', 'saved', bytes(30, 1));
        s.set('a', 'previous', bytes(30, 2));
        expect(s.set('a', 'current', bytes(30, 3))).toBe(true);
        expect(s.has('a', 'saved')).toBe(false);
        expect(s.has('a', 'previous')).toBe(false);
        expect(s.has('a', 'current')).toBe(true);
        expect(s.totalBytes).toBeLessThanOrEqual(50);
    });

    it('applies a lowered cap at once', () => {
        const s = new BaselineStore(1000);
        for (const k of ['a', 'b', 'c']) s.set(k, 'previous', bytes(100));
        s.setCap(150);
        expect(s.totalBytes).toBeLessThanOrEqual(150);
        expect(s.cap).toBe(150);
        s.setCap(0);
        expect(s.totalBytes).toBe(0);
    });
});
