import { describe, expect, it } from 'vitest';
import { parseWebviewMessage } from '../src/messages';
import { checkRanges } from '../src/videoCutCheck';

const MAX = 1024 * 1024;
/** The wire form of the ranges: 64-bit little-endian numbers. */
const wire = (numbers: number[]): ArrayBuffer => {
    const buffer = new ArrayBuffer(numbers.length * 8);
    const view = new DataView(buffer);
    numbers.forEach((n, i) => view.setFloat64(i * 8, n, true));
    return buffer;
};
const good = () => ({
    type: 'videoCut',
    format: 'mp4',
    sourceSize: 1000,
    parts: [{ name: 'clip.mp4', head: new Uint8Array([1, 2, 3, 4]).buffer, ranges: wire([10, 100, 200, 300]) }],
});

describe('checkRanges', () => {
    it('adds up valid ranges and refuses everything else', () => {
        expect(checkRanges(new Float64Array([0, 10, 20, 30]), 100)).toBe(20);
        expect(checkRanges([0, 100], 100)).toBe(100);
        for (const bad of [[], [5], [10, 10], [20, 10], [-1, 5], [0, 101], [0.5, 4], [0, Number.NaN], [0, Infinity], [0, 2 ** 60]]) {
            expect(checkRanges(bad, 100), JSON.stringify(bad)).toBeNull();
        }
    });
});

describe('videoCut message', () => {
    it('accepts a well-formed cut', () => {
        const message = parseWebviewMessage(good(), MAX);
        expect(message).toMatchObject({ type: 'videoCut', format: 'mp4', sourceSize: 1000 });
        expect(message && message.type === 'videoCut' && message.parts[0].ranges.length).toBe(4);
    });

    it('accepts several parts and the m4a and mov formats', () => {
        const parts = [1, 2, 3].map((n) => ({ name: `part-${n}.mov`, head: new Uint8Array([n]).buffer, ranges: wire([0, 50]) }));
        expect(parseWebviewMessage({ ...good(), format: 'mov', parts }, MAX)).not.toBeNull();
        expect(parseWebviewMessage({ ...good(), format: 'm4a', parts: [{ ...good().parts[0], name: 'sound.m4a' }] }, MAX)).not.toBeNull();
    });

    it('refuses anything that is not a cut it can carry out', () => {
        const bad: Record<string, unknown>[] = [
            { ...good(), format: 'avi' },
            { ...good(), format: 'png' },
            { ...good(), sourceSize: 0 },
            { ...good(), sourceSize: -5 },
            { ...good(), sourceSize: 1.5 },
            { ...good(), sourceSize: '1000' },
            { ...good(), parts: [] },
            { ...good(), parts: 'nope' },
            { ...good(), parts: Array.from({ length: 51 }, () => good().parts[0]) },
            { ...good(), parts: [{ ...good().parts[0], name: '../escape.mp4' }] },
            { ...good(), parts: [{ ...good().parts[0], name: 'clip.mov' }] },
            { ...good(), parts: [{ ...good().parts[0], name: '' }] },
            { ...good(), parts: [{ ...good().parts[0], head: new ArrayBuffer(0) }] },
            { ...good(), parts: [{ ...good().parts[0], head: new Uint8Array(MAX + 1).buffer }] },
            { ...good(), parts: [{ ...good().parts[0], head: 'text' }] },
            { ...good(), parts: [{ ...good().parts[0], ranges: wire([10, 2000]) }] },
            { ...good(), parts: [{ ...good().parts[0], ranges: wire([10]) }] },
            { ...good(), parts: [{ ...good().parts[0], ranges: [10, 100] }] },
            { ...good(), parts: [{ ...good().parts[0], ranges: wire([100, 10]) }] },
            { ...good(), parts: [{ ...good().parts[0], ranges: new ArrayBuffer(0) }] },
            { ...good(), parts: [{ ...good().parts[0], ranges: wire([Number.NaN, 5]) }] },
            { ...good(), parts: [null] },
            { ...good(), parts: [{ name: 'clip.mp4' }] },
        ];
        for (const message of bad) expect(parseWebviewMessage(message, MAX), JSON.stringify(message).slice(0, 90)).toBeNull();
    });
});
