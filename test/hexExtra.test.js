import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const X = require('../src/webview/hexExtra.js');

const bytes = (...list) => Uint8Array.from(list.flat());
const rowOf = (rows, key) => rows.find((r) => r.key === key);

describe('copy formats', () => {
    it('lists every format that copyAs knows', () => {
        for (const { id } of X.COPY_FORMATS) expect(X.copyAs(id, bytes(1, 2, 3), 0)).not.toBeNull();
        expect(X.copyAs('nope', bytes(1), 0)).toBeNull();
    });

    it('encodes Base64 with padding (RFC 4648 vectors)', () => {
        const enc = (s) => Uint8Array.from(Buffer.from(s, 'latin1'));
        expect(['', 'f', 'fo', 'foo', 'foob', 'fooba', 'foobar'].map((s) => X.toBase64(enc(s)))).toEqual(['', 'Zg==', 'Zm8=', 'Zm9v', 'Zm9vYg==', 'Zm9vYmE=', 'Zm9vYmFy']);
        const all = Uint8Array.from({ length: 256 }, (_, i) => i);
        expect(X.toBase64(all)).toBe(Buffer.from(all).toString('base64'));
    });

    it('writes Go and Java arrays, with the Java casts for values above 0x7F', () => {
        expect(X.toGoSlice(bytes(0, 255))).toBe('[]byte{\n\t0x00, 0xff,\n}\n');
        expect(X.toGoSlice(bytes())).toBe('[]byte{}\n');
        expect(X.toJavaArray(bytes(1, 0x80))).toBe('byte[] data = {\n    0x01, (byte) 0x80\n};\n');
        expect(X.toJavaArray(bytes())).toBe('byte[] data = {};\n');
    });

    it('writes a JSON array that parses back to the bytes', () => {
        const data = Uint8Array.from({ length: 256 }, (_, i) => i);
        expect(Uint8Array.from(JSON.parse(X.toJsonArray(data)))).toEqual(data);
    });

    it('writes a string literal that reads back to the same bytes', () => {
        const data = bytes(0x48, 0x69, 0x0a, 0x00, 0x31, 0xff, 0x41, 0x22, 0x5c, 0x7f, 0x09);
        const literal = X.toStringLiteral(data).trim();
        expect(literal).toBe('"Hi\\n\\x00\\x31\\xff\\x41\\"\\\\\\x7f\\t"');
        // JavaScript reads \xNN and the short escapes the same way C does, so it can check the round trip.
        const back = Uint8Array.from(Array.from(JSON.parse(JSON.stringify(eval(literal))), (c) => c.charCodeAt(0)));
        expect(back).toEqual(data);
    });

    it('escapes a hex digit that follows a hex escape so C does not absorb it', () => {
        expect(X.toStringLiteral(bytes(0x01, 0x41, 0x7a)).trim()).toBe('"\\x01\\x41z"');
    });

    it('writes Intel HEX records with valid checksums and an end record', () => {
        const text = X.toIntelHex(Uint8Array.from({ length: 40 }, (_, i) => i), 0);
        const lines = text.trim().split('\n');
        expect(lines[0]).toBe(':020000040000FA');
        expect(lines.at(-1)).toBe(':00000001FF');
        expect(lines.filter((l) => l.startsWith(':10'))).toHaveLength(2);
        for (const line of lines) {
            const raw = Buffer.from(line.slice(1), 'hex');
            expect(raw.reduce((a, b) => a + b, 0) & 0xff, line).toBe(0);
        }
    });

    it('moves to the next 64 KiB window with an extended address record and never crosses it in one record', () => {
        const lines = X.toIntelHex(new Uint8Array(40), 0xfff8).trim().split('\n');
        expect(lines).toEqual([
            ':020000040000FA',
            ':08FFF800000000000000000001',
            ':020000040001F9',
            ':1000000000000000000000000000000000000000F0',
            ':1000100000000000000000000000000000000000E0',
            ':00000001FF',
        ]);
        for (const line of lines) expect(Buffer.from(line.slice(1), 'hex').reduce((a, b) => a + b, 0) & 0xff, line).toBe(0);
    });

    it('refuses addresses past 4 GiB', () => {
        expect(() => X.toIntelHex(new Uint8Array(2), 0xffffffff)).toThrow(RangeError);
    });
});

describe('wider data inspector', () => {
    it('reads 24 bit integers in both byte orders', () => {
        const rows = X.inspectExtra(bytes(0x01, 0x02, 0x83), 0);
        expect(rowOf(rows, 'uint24')).toMatchObject({ le: String(0x830201), be: String(0x010283) });
        expect(rowOf(rows, 'int24')).toMatchObject({ le: String(0x830201 - 0x1000000), be: String(0x010283) });
    });

    it('reads half floats and bfloat16', () => {
        expect(X.halfToNumber(0x3c00)).toBe(1);
        expect(X.halfToNumber(0xc000)).toBe(-2);
        expect(X.halfToNumber(0x7bff)).toBe(65504);
        expect(X.halfToNumber(0x0001)).toBe(2 ** -24);
        expect(X.halfToNumber(0x7c00)).toBe(Infinity);
        expect(Number.isNaN(X.halfToNumber(0x7e00))).toBe(true);
        expect(X.bfloatToNumber(0x3f80)).toBe(1);
        expect(X.bfloatToNumber(0xc000)).toBe(-2);
        const rows = X.inspectExtra(bytes(0x00, 0x3c), 0);
        expect(rowOf(rows, 'float16').le).toBe('1');
    });

    it('reads LEB128 numbers and their length', () => {
        expect(X.readLeb128(bytes(0xe5, 0x8e, 0x26), false)).toEqual({ value: '624485', length: 3 });
        expect(X.readLeb128(bytes(0xc0, 0xbb, 0x78), true)).toEqual({ value: '-123456', length: 3 });
        expect(X.readLeb128(bytes(0x7f), true)).toEqual({ value: '-1', length: 1 });
        expect(X.readLeb128(bytes(0x80, 0x80), false)).toBeNull();
        expect(X.readLeb128(bytes(new Array(11).fill(0x80)), false)).toBeNull();
        expect(rowOf(X.inspectExtra(bytes(0xe5, 0x8e, 0x26), 0), 'uleb128').value).toBe('624485 (3 bytes)');
    });

    it('formats a GUID with Windows byte order and needs all 16 bytes', () => {
        const guid = bytes(0x33, 0x22, 0x11, 0x00, 0x55, 0x44, 0x77, 0x66, 0x88, 0x99, 0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff);
        expect(X.readGuid(guid)).toBe('00112233-4455-6677-8899-aabbccddeeff');
        expect(X.readGuid(guid.subarray(0, 15))).toBeNull();
        expect(rowOf(X.inspectExtra(guid.subarray(0, 8), 0), 'guid').value).toBe('');
    });

    it('shows ASCII, octal and 16 bit binary', () => {
        const rows = X.inspectExtra(bytes(0x41, 0x00, 0x7a, 0xff), 0);
        expect(rowOf(rows, 'ascii').value).toBe('A.z.');
        expect(rowOf(rows, 'octal').value).toBe('0o101');
        expect(rowOf(rows, 'binary16')).toMatchObject({ le: '0000000001000001', be: '0100000100000000' });
    });

    it('decodes UTF-16 characters, including a surrogate pair, and rejects a lone surrogate', () => {
        expect(X.readUtf16(bytes(0x42, 0x30), true)).toEqual({ text: 'あ', length: 2 });
        expect(X.readUtf16(bytes(0x30, 0x42), false)).toEqual({ text: 'あ', length: 2 });
        expect(X.readUtf16(bytes(0x3d, 0xd8, 0x00, 0xde), true)).toEqual({ text: '\u{1F600}', length: 4 });
        expect(X.readUtf16(bytes(0x00, 0xdc), true)).toBeNull();
        expect(X.readUtf16(bytes(0x3d, 0xd8), true)).toBeNull();
    });

    it('decodes one character in GB18030, Big5 and Shift-JIS', () => {
        expect(X.decodeOne('gb18030', bytes(0xd6, 0xd0, 0x00, 0x00), 4)).toEqual({ text: '中', length: 2 });
        expect(X.decodeOne('gb18030', bytes(0x81, 0x30, 0x81, 0x30), 4)).toEqual({ text: '\u0080', length: 4 });
        expect(X.decodeOne('big5', bytes(0xa4, 0xa4), 2)).toEqual({ text: '中', length: 2 });
        expect(X.decodeOne('shift_jis', bytes(0x82, 0xa0), 2)).toEqual({ text: 'あ', length: 2 });
        expect(X.decodeOne('shift_jis', bytes(0xb1, 0x00), 2)).toEqual({ text: 'ｱ', length: 1 });
        expect(X.decodeOne('big5', bytes(0xa4), 2)).toBeNull();
    });

    it('decodes a double-byte ISO-2022-KR pair and ignores bytes outside 0x21 to 0x7E', () => {
        expect(X.readIso2022Kr(bytes(0x30, 0x21))).toEqual({ text: '가', length: 2 });
        expect(X.readIso2022Kr(bytes(0x1b, 0x24))).toBeNull();
        expect(X.readIso2022Kr(bytes(0xb0, 0xa1))).toBeNull();
        expect(X.readIso2022Kr(bytes(0x30))).toBeNull();
    });

    it('leaves rows empty instead of throwing when too few bytes remain', () => {
        const rows = X.inspectExtra(bytes(0x01, 0x02, 0x03, 0x04), 3);
        expect(rowOf(rows, 'uint24')).toMatchObject({ le: '', be: '' });
        expect(rowOf(rows, 'utf16')).toMatchObject({ le: '', be: '' });
        expect(rowOf(rows, 'octal').value).toBe('0o004');
        expect(X.inspectExtra(bytes(), 0)).toEqual([]);
        expect(X.inspectExtra(bytes(1), 5)).toEqual([]);
    });

    it('works on a view that does not start at the start of its buffer', () => {
        const backing = bytes(9, 9, 9, 0x01, 0x02, 0x83);
        const rows = X.inspectExtra(backing.subarray(3), 0);
        expect(rowOf(rows, 'uint24').le).toBe(String(0x830201));
    });
});
