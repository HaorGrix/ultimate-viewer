import { describe, expect, it } from 'vitest';
import { parseWebviewMessage } from '../src/messages';
import { checkRanges } from '../src/videoCutCheck';

const MAX = 1024 * 1024;
/** The wire form of the ranges: 64-bit little-endian numbers, source then start then end. */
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
    parts: [{ name: 'clip.mp4', head: new Uint8Array([1, 2, 3, 4]).buffer, ranges: wire([0, 10, 100, 0, 200, 300]) }],
});

describe('checkRanges', () => {
    it('adds up valid ranges and refuses everything else', () => {
        expect(checkRanges(new Float64Array([0, 0, 10, 0, 20, 30]), [100])).toBe(20);
        expect(checkRanges([0, 0, 100], [100])).toBe(100);
        for (const bad of [[], [0, 5], [0, 10, 10], [0, 20, 10], [0, -1, 5], [0, 0, 101], [0, 0.5, 4], [0, 0, Number.NaN], [0, 0, Infinity], [0, 0, 2 ** 60], [1, 0, 10], [-1, 0, 10], [0.5, 0, 10]]) {
            expect(checkRanges(bad, [100]), JSON.stringify(bad)).toBeNull();
        }
    });

    it('checks each range against the size of the file it names', () => {
        expect(checkRanges([0, 0, 100, 1, 0, 40], [100, 50])).toBe(140);
        expect(checkRanges([1, 0, 60], [100, 50])).toBeNull();
        expect(checkRanges([2, 0, 10], [100, 50])).toBeNull();
    });
});

describe('videoCut message', () => {
    it('accepts a well-formed cut', () => {
        const message = parseWebviewMessage(good(), MAX);
        expect(message).toMatchObject({ type: 'videoCut', format: 'mp4', sourceSize: 1000 });
        expect(message && message.type === 'videoCut' && message.parts[0].ranges.length).toBe(6);
    });

    it('accepts several parts and the m4a and mov formats', () => {
        const parts = [1, 2, 3].map((n) => ({ name: `part-${n}.mov`, head: new Uint8Array([n]).buffer, ranges: wire([0, 0, 50]) }));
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
            { ...good(), parts: [{ ...good().parts[0], ranges: wire([0, 10, 2000]) }] },
            { ...good(), parts: [{ ...good().parts[0], ranges: wire([0, 10]) }] },
            { ...good(), parts: [{ ...good().parts[0], ranges: [0, 10, 100] }] },
            { ...good(), parts: [{ ...good().parts[0], ranges: wire([0, 100, 10]) }] },
            { ...good(), parts: [{ ...good().parts[0], ranges: new ArrayBuffer(0) }] },
            { ...good(), parts: [{ ...good().parts[0], ranges: wire([0, Number.NaN, 5]) }] },
            { ...good(), parts: [null] },
            { ...good(), parts: [{ name: 'clip.mp4' }] },
        ];
        for (const message of bad) expect(parseWebviewMessage(message, MAX), JSON.stringify(message).slice(0, 90)).toBeNull();
    });
});

describe('videoCut message with added files', () => {
    const token = 'a'.repeat(32);
    const withExtra = (extra: unknown, ranges: number[] = [0, 10, 100, 1, 0, 40]) => ({ ...good(), extra, parts: [{ ...good().parts[0], ranges: wire(ranges) }] });

    it('accepts ranges that name an added file, and a cut with no added files', () => {
        const message = parseWebviewMessage(withExtra([{ token, size: 50 }]), MAX);
        expect(message).toMatchObject({ type: 'videoCut', extra: [{ token, size: 50 }] });
        expect(parseWebviewMessage(good(), MAX)).toMatchObject({ extra: [] });
    });

    it('refuses a range into a file that was not added, or past the size of an added one', () => {
        expect(parseWebviewMessage(withExtra([]), MAX)).toBeNull();
        expect(parseWebviewMessage(withExtra([{ token, size: 30 }]), MAX)).toBeNull();
    });

    it('refuses a token that is not one the host hands out, and too many added files', () => {
        for (const bad of ['../etc/passwd', 'a'.repeat(31), 'A'.repeat(32), '', 5]) {
            expect(parseWebviewMessage(withExtra([{ token: bad, size: 50 }]), MAX), String(bad)).toBeNull();
        }
        expect(parseWebviewMessage(withExtra(Array.from({ length: 9 }, () => ({ token, size: 50 }))), MAX)).toBeNull();
        expect(parseWebviewMessage(withExtra('nope'), MAX)).toBeNull();
    });

    it('accepts a request to pick a file and to read a piece of one, and refuses malformed ones', () => {
        expect(parseWebviewMessage({ type: 'mediaSourcePick', id: 1, kind: 'audio' }, MAX)).toEqual({ type: 'mediaSourcePick', id: 1, kind: 'audio' });
        expect(parseWebviewMessage({ type: 'mediaSourcePick', id: 1, kind: 'exe' }, MAX)).toBeNull();
        expect(parseWebviewMessage({ type: 'mediaSourcePick', id: -1, kind: 'video' }, MAX)).toBeNull();
        expect(parseWebviewMessage({ type: 'mediaSourceRead', id: 2, token, start: 0, end: 4096 }, MAX)).toMatchObject({ type: 'mediaSourceRead' });
        for (const bad of [{ token: 'x' }, { start: -1 }, { end: 0 }, { end: 64 * 1024 * 1024 }, { start: 0.5 }]) {
            expect(parseWebviewMessage({ type: 'mediaSourceRead', id: 2, token, start: 0, end: 4096, ...bad }, MAX), JSON.stringify(bad)).toBeNull();
        }
    });
});

describe('videoCut message with bytes of its own', () => {
    const withInline = (inline: unknown, ranges: number[]) => ({ ...good(), format: 'webm', parts: [{ name: 'clip.webm', head: new Uint8Array([1]).buffer, ranges: wire(ranges), inline }] });

    it('accepts a WebM cut whose ranges point into its own bytes', () => {
        const inline = new Uint8Array(100).buffer;
        expect(parseWebviewMessage(withInline(inline, [-1, 0, 100, 0, 10, 50]), MAX)).toMatchObject({ type: 'videoCut', format: 'webm' });
    });

    it('refuses a range that points past its own bytes, or into bytes it does not have', () => {
        const inline = new Uint8Array(100).buffer;
        expect(parseWebviewMessage(withInline(inline, [-1, 0, 101]), MAX)).toBeNull();
        expect(parseWebviewMessage(withInline(undefined, [-1, 0, 10]), MAX)).toBeNull();
        expect(parseWebviewMessage(withInline('text', [-1, 0, 10]), MAX)).toBeNull();
        expect(parseWebviewMessage(withInline(new ArrayBuffer(0), [-1, 0, 10]), MAX)).toBeNull();
        expect(parseWebviewMessage(withInline(new Uint8Array(MAX + 1).buffer, [-1, 0, 10]), MAX)).toBeNull();
        expect(parseWebviewMessage(withInline(inline, [-2, 0, 10]), MAX)).toBeNull();
    });
});

describe('checkRanges with bytes of its own', () => {
    it('checks source -1 against the length of the carried bytes', () => {
        expect(checkRanges([-1, 0, 50, 0, 10, 20], [100], 50)).toBe(60);
        expect(checkRanges([-1, 0, 51], [100], 50)).toBeNull();
        expect(checkRanges([-1, 0, 1], [100])).toBeNull();
    });
});
