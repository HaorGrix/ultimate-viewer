import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Hex = require('../src/webview/hexCore.js');

const bytesOf = (...list) => Uint8Array.from(list);
const ascii = (text) => Uint8Array.from(Buffer.from(text, 'latin1'));

describe('row formatting', () => {
    it('formats offsets with a width that fits the file', () => {
        expect(Hex.formatOffset(31, 8)).toBe('0000001F');
        expect(Hex.offsetWidth(100)).toBe(8);
        expect(Hex.offsetWidth(0x1_0000_0000)).toBe(8);
        expect(Hex.offsetWidth(0x1_0000_0001)).toBe(10);
        expect(Hex.offsetWidth(0)).toBe(8);
    });

    it('shows printable ASCII and a dot for everything else', () => {
        expect(Hex.asciiChar(0x41)).toBe('A');
        expect(Hex.asciiChar(0x20)).toBe(' ');
        expect(Hex.asciiChar(0x7f)).toBe('.');
        expect(Hex.asciiChar(0x00)).toBe('.');
        expect(Hex.asciiChar(0xff)).toBe('.');
    });

    it('builds a full row and a short last row', () => {
        const data = ascii('Hello, hex view!!\n');
        const first = Hex.formatRow(data, 0, 16);
        expect(first.start).toBe(0);
        expect(first.hex.slice(0, 5)).toEqual(['48', '65', '6C', '6C', '6F']);
        expect(first.text).toBe('Hello, hex view!');
        const last = Hex.formatRow(data, 1, 16);
        expect(last.start).toBe(16);
        expect(last.hex.slice(0, 2)).toEqual(['21', '0A']);
        expect(last.hex.slice(2).every((x) => x === null)).toBe(true);
        expect(last.text).toBe('!.');
    });

    it('supports 8, 16 and 32 bytes per row', () => {
        expect(Hex.ROW_SIZES).toEqual([8, 16, 32]);
        for (const size of Hex.ROW_SIZES) expect(Hex.formatRow(new Uint8Array(100), 1, size).hex).toHaveLength(size);
    });
});

describe('windowing maths', () => {
    const base = { total: 1600, perRow: 16, rowHeight: 20, viewport: 400 };

    it('lays out a small file with no scaling', () => {
        const lay = Hex.layout(base);
        expect(lay.totalRows).toBe(100);
        expect(lay.virtualHeight).toBe(2000);
        expect(lay.scaled).toBe(false);
        expect(lay.visibleRows).toBe(20);
        expect(lay.maxFirstRow).toBe(80);
        expect(lay.maxScrollTop).toBe(1600);
    });

    it('maps scroll to row and back without scaling', () => {
        const lay = Hex.layout(base);
        expect(Hex.firstRowForScroll(lay, 0)).toBe(0);
        expect(Hex.firstRowForScroll(lay, 199)).toBe(9);
        expect(Hex.firstRowForScroll(lay, 5000)).toBe(80);
        for (const row of [0, 1, 40, 80]) expect(Hex.firstRowForScroll(lay, Hex.scrollForRow(lay, row))).toBe(row);
    });

    it('scales a 200 MB file so the last row is reachable and the spacer stays below the browser limit', () => {
        const lay = Hex.layout({ total: Hex.MAX_BYTES, perRow: 16, rowHeight: 20, viewport: 600 });
        expect(lay.scaled).toBe(true);
        expect(lay.virtualHeight).toBe(Hex.MAX_VIRTUAL_HEIGHT);
        expect(lay.totalRows).toBe(Hex.MAX_BYTES / 16);
        expect(Hex.firstRowForScroll(lay, 0)).toBe(0);
        expect(Hex.firstRowForScroll(lay, lay.maxScrollTop)).toBe(lay.maxFirstRow);
        // Midway lands near the middle of the file.
        const mid = Hex.firstRowForScroll(lay, lay.maxScrollTop / 2);
        expect(Math.abs(mid - lay.maxFirstRow / 2)).toBeLessThanOrEqual(1);
        // Every row the thumb can reach is monotonic.
        let previous = -1;
        for (let top = 0; top <= lay.maxScrollTop; top += Math.floor(lay.maxScrollTop / 997)) {
            const row = Hex.firstRowForScroll(lay, top);
            expect(row).toBeGreaterThanOrEqual(previous);
            previous = row;
        }
    });

    it('round trips a row through scaled scrolling to within one row per pixel step', () => {
        const lay = Hex.layout({ total: 64 * 1024 * 1024, perRow: 16, rowHeight: 20, viewport: 600 });
        for (const row of [0, 1234567, Math.floor(lay.maxFirstRow / 2), lay.maxFirstRow]) {
            const back = Hex.firstRowForScroll(lay, Hex.scrollForRow(lay, row));
            expect(Math.abs(back - row)).toBeLessThanOrEqual(Math.ceil(lay.maxFirstRow / lay.maxScrollTop));
        }
    });

    it('reveals a byte by scrolling the least amount', () => {
        const lay = Hex.layout(base);
        expect(Hex.rowToReveal(lay, 16 * 10, 5)).toBe(5);
        expect(Hex.rowToReveal(lay, 16 * 3, 5)).toBe(3);
        expect(Hex.rowToReveal(lay, 16 * 60, 5)).toBe(41);
        expect(Hex.rowToReveal(lay, 16 * 99, 5)).toBe(80);
    });

    it('handles an empty or tiny file', () => {
        const lay = Hex.layout({ total: 0, perRow: 16, rowHeight: 20, viewport: 400 });
        expect(lay.totalRows).toBe(1);
        expect(lay.maxFirstRow).toBe(0);
        expect(Hex.firstRowForScroll(lay, 123)).toBe(0);
    });
});

describe('go to offset', () => {
    it.each([
        ['255', 255], ['0xFF', 255], ['0XfF', 255], ['FFh', 255], ['$ff', 255], ['  1_000 ', 1000], ['0', 0],
    ])('reads %s', (text, expected) => expect(Hex.parseOffset(text, 0)).toBe(expected));

    it('reads relative steps', () => {
        expect(Hex.parseOffset('+16', 100)).toBe(116);
        expect(Hex.parseOffset('-0x10', 100)).toBe(84);
    });

    it.each(['', 'abc', '0x', '12.5', '1e3', 'FFFFFFFFFFFFFFFFFFFF9h'])('rejects %j', (text) => expect(Hex.parseOffset(text, 0)).toBeNull());
});

describe('search patterns', () => {
    it('builds hex patterns and explains mistakes', () => {
        expect(Hex.buildPattern('DE AD be:ef', 'hex', true)).toMatchObject({ ok: true, length: 4 });
        expect(Hex.buildPattern('0xDE 0xAD', 'hex', true)).toMatchObject({ ok: true, length: 2 });
        expect(Hex.buildPattern('DEA', 'hex', true)).toEqual({ ok: false, error: 'odd-hex' });
        expect(Hex.buildPattern('xyz', 'hex', true)).toEqual({ ok: false, error: 'not-hex' });
        expect(Hex.buildPattern('', 'hex', true)).toEqual({ ok: false, error: 'empty' });
    });

    it('encodes text in each encoding', () => {
        const flat = (r) => r.units.map((u) => u[0]);
        expect(flat(Hex.buildPattern('Ab', 'ascii', true))).toEqual([[0x41], [0x62]]);
        expect(flat(Hex.buildPattern('é', 'utf8', true))).toEqual([[0xc3, 0xa9]]);
        expect(flat(Hex.buildPattern('A', 'utf16le', true))).toEqual([[0x41, 0x00]]);
        expect(flat(Hex.buildPattern('A', 'utf16be', true))).toEqual([[0x00, 0x41]]);
        expect(flat(Hex.buildPattern('😀', 'utf16le', true))).toEqual([[0x3d, 0xd8, 0x00, 0xde]]);
        expect(Hex.buildPattern('é', 'ascii', true)).toEqual({ ok: false, error: 'not-ascii' });
    });

    it('folds case only when asked', () => {
        expect(Hex.buildPattern('a', 'ascii', true).units[0]).toHaveLength(1);
        expect(Hex.buildPattern('a', 'ascii', false).units[0]).toEqual([[0x61], [0x41]]);
        expect(Hex.buildPattern('1', 'ascii', false).units[0]).toHaveLength(1);
    });
});

function runAll(search) {
    let progress;
    do { progress = search.step(1000); } while (!progress.done);
    return progress;
}

describe('chunked search', () => {
    it('finds every match, overlapping ones too', () => {
        const data = ascii('aaaa-ab-aa');
        const search = Hex.createSearch(data, Hex.buildPattern('aa', 'ascii', true));
        const progress = runAll(search);
        expect(search.matches).toEqual([0, 1, 2, 8]);
        expect(progress).toMatchObject({ done: true, count: 4, capped: false });
    });

    it('finds hex bytes, UTF-16 text and case-folded text', () => {
        const data = Uint8Array.from([0, 0xde, 0xad, 0xbe, 0xef, 0, 0x48, 0, 0x69, 0, 0x68, 0, 0x49, 0]);
        expect((() => { const s = Hex.createSearch(data, Hex.buildPattern('de ad be ef', 'hex', true)); runAll(s); return s.matches; })()).toEqual([1]);
        const lower = Hex.createSearch(data, Hex.buildPattern('hi', 'utf16le', false));
        runAll(lower);
        expect(lower.matches).toEqual([6, 10]);
        const exact = Hex.createSearch(data, Hex.buildPattern('Hi', 'utf16le', true));
        runAll(exact);
        expect(exact.matches).toEqual([6]);
        const none = Hex.createSearch(data, Hex.buildPattern('hi', 'utf16le', true));
        runAll(none);
        expect(none.matches).toEqual([]);
    });

    it('finds a match that straddles a block boundary', () => {
        const data = new Uint8Array(100);
        data.set([1, 2, 3, 4], 30);
        const search = Hex.createSearch(data, Hex.buildPattern('01020304', 'hex', true), { blockBytes: 32 });
        runAll(search);
        expect(search.matches).toEqual([30]);
    });

    it('works in slices that respect the time budget', () => {
        let clock = 0;
        const data = new Uint8Array(1000);
        const search = Hex.createSearch(data, Hex.buildPattern('FF', 'hex', true), { blockBytes: 100, now: () => (clock += 30) });
        const first = search.step(50);
        expect(first.done).toBe(false);
        expect(first.scanned).toBeGreaterThan(0);
        expect(first.scanned).toBeLessThan(1000);
        let slices = 1;
        let progress = first;
        while (!progress.done) { progress = search.step(50); slices += 1; }
        expect(slices).toBeGreaterThan(2);
        expect(progress.scanned).toBe(1000);
    });

    it('scans 64 MB, finds a match at the very end and never holds one slice for long', () => {
        const data = new Uint8Array(64 * 1024 * 1024);
        data[data.length - 3] = 0xab;
        data[data.length - 2] = 0xcd;
        const search = Hex.createSearch(data, Hex.buildPattern('ab cd', 'hex', true));
        let longest = 0;
        let progress;
        do {
            const started = performance.now();
            progress = search.step(Hex.SLICE_MS);
            longest = Math.max(longest, performance.now() - started);
        } while (!progress.done);
        expect(search.matches).toEqual([data.length - 3]);
        // One block is 256 KB, so a slice overruns its budget by at most one block of work. The bound is loose for busy machines.
        expect(longest).toBeLessThan(2000);
    });

    it('stops at the match cap and says so', () => {
        const search = Hex.createSearch(new Uint8Array(10000), Hex.buildPattern('00', 'hex', true), { maxMatches: 100 });
        const progress = runAll(search);
        expect(progress).toMatchObject({ done: true, count: 100, capped: true });
    });

    it('navigates among the matches found so far', () => {
        const data = ascii('x-ab-ab-ab-x');
        const search = Hex.createSearch(data, Hex.buildPattern('ab', 'ascii', true));
        runAll(search);
        expect(search.nextFrom(0)).toBe(2);
        expect(search.nextFrom(3)).toBe(5);
        expect(search.nextFrom(9)).toBeNull();
        expect(search.previousBefore(5)).toBe(2);
        expect(search.previousBefore(2)).toBeNull();
        expect(search.indexOf(5)).toBe(1);
    });
});

describe('data inspector', () => {
    it('decodes integers in both byte orders', () => {
        const info = Hex.inspect(bytesOf(0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x88), 0);
        expect(info.uint8).toBe(1);
        expect(info.le.uint16).toBe(0x0201);
        expect(info.be.uint16).toBe(0x0102);
        expect(info.le.uint32).toBe(0x04030201);
        expect(info.be.uint32).toBe(0x01020304);
        expect(info.le.uint64).toBe(String(0x8807060504030201n));
        expect(info.be.uint64).toBe(String(0x0102030405060788n));
    });

    it('treats the same bytes as signed and unsigned', () => {
        const info = Hex.inspect(bytesOf(0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff), 0);
        expect(info.int8).toBe(-1);
        expect(info.uint8).toBe(255);
        expect(info.le.int16).toBe(-1);
        expect(info.le.uint16).toBe(65535);
        expect(info.le.int32).toBe(-1);
        expect(info.le.uint32).toBe(4294967295);
        expect(info.le.int64).toBe('-1');
        expect(info.le.uint64).toBe('18446744073709551615');
    });

    it('decodes floats', () => {
        const view = new DataView(new ArrayBuffer(8));
        view.setFloat32(0, 1.5, true);
        expect(Hex.inspect(new Uint8Array(view.buffer), 0).le.float32).toBe(1.5);
        view.setFloat64(0, -2.25, false);
        expect(Hex.inspect(new Uint8Array(view.buffer), 0).be.float64).toBe(-2.25);
        expect(Hex.formatNumber(0.1 + 0.2)).toBe('0.3');
        expect(Hex.formatNumber(NaN)).toBe('NaN');
        expect(Hex.formatNumber(-Infinity)).toBe('-Infinity');
        expect(Hex.formatNumber(7)).toBe('7');
    });

    it('leaves fields empty when there are too few bytes', () => {
        const info = Hex.inspect(bytesOf(1, 2, 3), 1);
        expect(info.available).toBe(2);
        expect(info.le.uint16).toBe(0x0302);
        expect(info.le.int32).toBeNull();
        expect(info.le.int64).toBeNull();
        expect(info.le.float64).toBeNull();
        expect(Hex.inspect(new Uint8Array(0), 0).uint8).toBeNull();
    });

    it('reads one UTF-8 character', () => {
        expect(Hex.inspect(Uint8Array.from(Buffer.from('é!')), 0).utf8).toBe('é');
        expect(Hex.inspect(Uint8Array.from(Buffer.from('😀')), 0).utf8).toBe('😀');
        expect(Hex.inspect(bytesOf(0xff, 0x41), 0).utf8).toBeNull();
        expect(Hex.inspect(bytesOf(0xc3), 0).utf8).toBeNull();
    });

    it('shows the bits of the first byte', () => {
        expect(Hex.inspect(bytesOf(0x5a), 0).bits).toBe('0101 1010');
        expect(Hex.bitString(0)).toBe('0000 0000');
    });

    it('shows Unix time as a date only when it is plausible', () => {
        expect(Hex.unixDate(0)).toBe('1970-01-01T00:00:00Z');
        expect(Hex.unixDate(1700000000)).toBe('2023-11-14T22:13:20Z');
        expect(Hex.unixDate(-1)).toBeNull();
        expect(Hex.unixDate(99999999999)).toBeNull();
        expect(Hex.unixDate(1700000000n)).toBe('2023-11-14T22:13:20Z');
        const info = Hex.inspect(Uint8Array.from([0x00, 0xf1, 0x53, 0x65, 0, 0, 0, 0]), 0);
        expect(info.le.unix).toBe('2023-11-14T22:13:20Z');
    });
});

describe('copy formats', () => {
    it('copies as hex pairs', () => expect(Hex.toHex(bytesOf(0, 15, 255))).toBe('00 0F FF'));
    it('copies as text with dots', () => expect(Hex.toText(bytesOf(0x48, 0x69, 0x00, 0x21))).toBe('Hi.!'));
    it('copies as a C array, 12 per line', () => {
        const out = Hex.toCArray(Uint8Array.from({ length: 14 }, (_, i) => i * 18), 'my-file.bin');
        expect(out).toBe('const unsigned char my_file_bin[] = {\n    0x00, 0x12, 0x24, 0x36, 0x48, 0x5a, 0x6c, 0x7e, 0x90, 0xa2, 0xb4, 0xc6,\n    0xd8, 0xea\n};\nconst unsigned int my_file_bin_len = 14;\n');
        expect(Hex.toCArray(bytesOf(1), '9lives')).toContain('_9lives[]');
        expect(Hex.toCArray(new Uint8Array(0), '')).toContain('data_len = 0');
    });
});
