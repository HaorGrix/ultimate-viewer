import { describe, expect, it } from 'vitest';
import { type Edit, decodeText, diffSequences, looksBinary, splitLines, unifiedDiff } from '../../src/review/lineDiff';

function apply(a: readonly string[], b: readonly string[], edits: readonly Edit[]): string[] {
    const out: string[] = [];
    let i = 0;
    for (const e of edits) {
        while (i < e.aStart) out.push(a[i++]);
        i = e.aEnd;
        out.push(...b.slice(e.bStart, e.bEnd));
    }
    while (i < a.length) out.push(a[i++]);
    return out;
}

/** Length of a longest common subsequence, by dynamic programming: the reference for "the diff is minimal". */
function lcs(a: readonly string[], b: readonly string[]): number {
    const row = new Array<number>(b.length + 1).fill(0);
    for (let i = 1; i <= a.length; i++) {
        let prev = 0;
        for (let j = 1; j <= b.length; j++) {
            const keep = row[j];
            row[j] = a[i - 1] === b[j - 1] ? prev + 1 : Math.max(row[j], row[j - 1]);
            prev = keep;
        }
    }
    return row[b.length];
}

function rng(seed: number): () => number {
    let s = seed;
    return () => {
        s = (s * 1664525 + 1013904223) >>> 0;
        return s / 2 ** 32;
    };
}

describe('diffSequences', () => {
    it('finds nothing in identical and in empty input', () => {
        expect(diffSequences(['a', 'b'], ['a', 'b'])).toEqual({ ok: true, edits: [], added: 0, removed: 0 });
        expect(diffSequences([], [])).toEqual({ ok: true, edits: [], added: 0, removed: 0 });
    });

    it('handles one side empty', () => {
        expect(diffSequences([], ['x', 'y'])).toMatchObject({ ok: true, added: 2, removed: 0, edits: [{ aStart: 0, aEnd: 0, bStart: 0, bEnd: 2 }] });
        expect(diffSequences(['x'], [])).toMatchObject({ ok: true, added: 0, removed: 1 });
    });

    it('reports a changed line as one edit', () => {
        const r = diffSequences(['a', 'b', 'c'], ['a', 'B', 'c']);
        expect(r).toMatchObject({ ok: true, added: 1, removed: 1, edits: [{ aStart: 1, aEnd: 2, bStart: 1, bEnd: 2 }] });
    });

    it('is correct and minimal on random inputs (checked against a reference)', () => {
        const rand = rng(7);
        for (let round = 0; round < 300; round++) {
            const alphabet = 1 + Math.floor(rand() * 5);
            const make = (): string[] => Array.from({ length: Math.floor(rand() * 25) }, () => String(Math.floor(rand() * alphabet)));
            const a = make();
            const b = make();
            const r = diffSequences(a, b);
            expect(r.ok).toBe(true);
            if (!r.ok) return;
            expect(apply(a, b, r.edits)).toEqual(b);
            expect(r.added + r.removed).toBe(a.length + b.length - 2 * lcs(a, b));
        }
    });

    it('handles a long file with a few edits quickly', () => {
        const a = Array.from({ length: 150_000 }, (_, i) => `line ${i}`);
        const b = [...a];
        b[10] = 'changed';
        b.splice(70_000, 0, 'inserted');
        b.splice(140_000, 3);
        const started = Date.now();
        const r = diffSequences(a, b);
        expect(r).toMatchObject({ ok: true, added: 2, removed: 4 });
        expect(Date.now() - started).toBeLessThan(5000);
    });

    it('says "too large" instead of taking unbounded time or memory', () => {
        const a = Array.from({ length: 5000 }, (_, i) => `a${i}`);
        const b = Array.from({ length: 5000 }, (_, i) => `b${i}`);
        expect(diffSequences(a, b, { maxLines: 200_000, maxEdits: 2000, maxSteps: 20_000_000 })).toEqual({ ok: false, reason: 'too-large', cap: 2000, capUnit: 'edits' });
        expect(diffSequences(a, b, { maxLines: 100, maxEdits: 2000, maxSteps: 1e7 })).toEqual({ ok: false, reason: 'too-large', cap: 100, capUnit: 'lines' });
        expect(diffSequences(a, b, { maxLines: 200_000, maxEdits: 20_000, maxSteps: 5000 })).toMatchObject({ ok: false, capUnit: 'steps' });
    });

    it('finishes on a worst case (nothing in common, default limits) in bounded time', () => {
        const a = Array.from({ length: 20_000 }, (_, i) => `a${i}`);
        const b = Array.from({ length: 20_000 }, (_, i) => `b${i}`);
        const started = Date.now();
        const r = diffSequences(a, b);
        expect(r.ok).toBe(false);
        expect(Date.now() - started).toBeLessThan(8000);
    });
});

describe('text helpers', () => {
    it('splits lines on LF, CRLF and CR and ignores one final line break', () => {
        expect(splitLines('a\nb\r\nc\rd\n')).toEqual(['a', 'b', 'c', 'd']);
        expect(splitLines('')).toEqual([]);
        expect(splitLines('\n')).toEqual(['']);
    });

    it('detects binary garbage and decodes UTF-8, BOM and UTF-16', () => {
        expect(looksBinary(new Uint8Array([0x61, 0, 0x62]))).toBe(true);
        expect(looksBinary(new Uint8Array([0x61, 0x62]))).toBe(false);
        expect(looksBinary(new Uint8Array([0xff, 0xfe, 0x61, 0]))).toBe(false);
        expect(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, 0x68, 0x69]))).toBe('hi');
        expect(decodeText(new Uint8Array([0xff, 0xfe, 0x68, 0, 0x69, 0]))).toBe('hi');
        expect(decodeText(new Uint8Array([0xff, 0xfe, 0xfd]))).toBeTypeOf('string');
    });
});

describe('unifiedDiff', () => {
    const a = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

    it('prints a hunk with context in the form git uses', () => {
        const b = [...a];
        b[4] = 'FIVE';
        const r = diffSequences(a, b);
        if (!r.ok) throw new Error('unexpected');
        const text = unifiedDiff(a, b, r.edits, { nameBefore: 'a/f', nameAfter: 'b/f', maxChars: 10_000 });
        expect(text).toBe('--- a/f\n+++ b/f\n@@ -2,7 +2,7 @@\n two\n three\n four\n-five\n+FIVE\n six\n seven\n eight\n');
    });

    it('is empty for no edits and stops with a note at the size limit', () => {
        expect(unifiedDiff(a, a, [], { nameBefore: 'a', nameAfter: 'b', maxChars: 100 })).toBe('');
        const b = a.map((x) => `${x}!`);
        const r = diffSequences(a, b);
        if (!r.ok) throw new Error('unexpected');
        const text = unifiedDiff(a, b, r.edits, { nameBefore: 'a', nameAfter: 'b', maxChars: 40 });
        expect(text).toContain('The rest of the diff is not shown');
    });
});
