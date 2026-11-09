/* Hex view extras with no DOM: more "copy as" formats and the wider set of data inspector rows (24-bit integers, half
 * floats, LEB128 numbers, GUID, ASCII, octal, binary and characters in UTF-16 and the legacy East Asian encodings).
 * hexView.js draws them. Loaded as a classic script (window.UVHexExtra) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVHexExtra = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));

    // ---- copy formats ---------------------------------------------------------------------------

    /** The copy formats offered next to "Copy as hex", "Copy as text" and "Copy as C array": id and the label shown. */
    const COPY_FORMATS = [
        { id: 'base64', label: 'Base64' },
        { id: 'go', label: 'Go byte slice' },
        { id: 'java', label: 'Java byte array' },
        { id: 'json', label: 'JSON array' },
        { id: 'literal', label: 'String literal' },
        { id: 'intelhex', label: 'Intel HEX' },
    ];

    /** The bytes as standard Base64 (RFC 4648, with padding). */
    function toBase64(bytes) {
        const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
        let out = '';
        for (let i = 0; i < bytes.length; i += 3) {
            const a = bytes[i];
            const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
            const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
            out += alphabet[a >> 2] + alphabet[((a & 3) << 4) | (b >> 4)];
            out += i + 1 < bytes.length ? alphabet[((b & 15) << 2) | (c >> 6)] : '=';
            out += i + 2 < bytes.length ? alphabet[c & 63] : '=';
        }
        return out;
    }

    /** Lines of at most `perLine` items joined by commas, indented. */
    function wrapItems(items, perLine) {
        const lines = [];
        for (let i = 0; i < items.length; i += perLine) lines.push('\t' + items.slice(i, i + perLine).join(', '));
        return lines.join(',\n');
    }

    /** A Go byte slice literal: `[]byte{0x48, ...}`. */
    function toGoSlice(bytes) {
        if (bytes.length === 0) return '[]byte{}\n';
        return `[]byte{\n${wrapItems(Array.from(bytes, (b) => '0x' + HEX[b]), 12)},\n}\n`;
    }

    /** A Java byte array. Values above 0x7F need a cast because Java bytes are signed. */
    function toJavaArray(bytes) {
        if (bytes.length === 0) return 'byte[] data = {};\n';
        const items = Array.from(bytes, (b) => (b > 0x7f ? `(byte) 0x${HEX[b]}` : `0x${HEX[b]}`));
        return `byte[] data = {\n${wrapItems(items, 8).replace(/\t/g, '    ')}\n};\n`;
    }

    /** A JSON array of the byte values as numbers from 0 to 255. */
    function toJsonArray(bytes) {
        return JSON.stringify(Array.from(bytes));
    }

    /**
     * A double-quoted string literal that C, C++, Go, Java, JavaScript and Python all read back to the same bytes:
     * printable ASCII stays, the usual escapes are used, and everything else is `\xNN`. A printable hex digit that
     * follows a `\xNN` is escaped too, because C would read it as part of the escape.
     */
    function toStringLiteral(bytes) {
        let out = '"';
        let afterHexEscape = false;
        for (let i = 0; i < bytes.length; i++) {
            const b = bytes[i];
            const char = String.fromCharCode(b);
            let piece;
            if (b === 0x5c) piece = '\\\\';
            else if (b === 0x22) piece = '\\"';
            else if (b === 0x0a) piece = '\\n';
            else if (b === 0x0d) piece = '\\r';
            else if (b === 0x09) piece = '\\t';
            else if (b >= 0x20 && b < 0x7f && !(afterHexEscape && /[0-9a-fA-F]/.test(char))) piece = char;
            else piece = '\\x' + HEX[b];
            afterHexEscape = piece.startsWith('\\x');
            out += piece;
        }
        return out + '"\n';
    }

    /** One Intel HEX record: `:LLAAAATTDD...CC` with its two's complement checksum. */
    function intelRecord(type, address, data) {
        const body = [data.length, (address >> 8) & 0xff, address & 0xff, type, ...data];
        const sum = body.reduce((a, b) => a + b, 0);
        const checksum = (0x100 - (sum & 0xff)) & 0xff;
        return ':' + [...body, checksum].map((b) => HEX[b]).join('').toUpperCase();
    }

    /**
     * Intel HEX text for the bytes, 16 data bytes per record, placed at `startOffset` of the file. Addresses above 64 KiB use
     * extended linear address records. Ends with the end-of-file record. Offsets must stay below 4 GiB.
     */
    function toIntelHex(bytes, startOffset) {
        const base = Number.isSafeInteger(startOffset) && startOffset >= 0 ? startOffset : 0;
        if (base + bytes.length > 0x100000000) throw new RangeError('Intel HEX addresses stop at 4 GiB.');
        const lines = [];
        let upper = -1;
        let pos = 0;
        while (pos < bytes.length) {
            const address = base + pos;
            const high = Math.floor(address / 0x10000);
            if (high !== upper) {
                lines.push(intelRecord(4, 0, [(high >> 8) & 0xff, high & 0xff]));
                upper = high;
            }
            const lowAddress = address % 0x10000;
            const count = Math.min(16, bytes.length - pos, 0x10000 - lowAddress);
            lines.push(intelRecord(0, lowAddress, Array.from(bytes.subarray(pos, pos + count))));
            pos += count;
        }
        lines.push(':00000001FF');
        return lines.join('\n') + '\n';
    }

    /** The text for one copy format id, or null when the id is not one of COPY_FORMATS. */
    function copyAs(id, bytes, startOffset) {
        switch (id) {
            case 'base64': return toBase64(bytes) + '\n';
            case 'go': return toGoSlice(bytes);
            case 'java': return toJavaArray(bytes);
            case 'json': return toJsonArray(bytes) + '\n';
            case 'literal': return toStringLiteral(bytes);
            case 'intelhex': return toIntelHex(bytes, startOffset);
            default: return null;
        }
    }

    // ---- wider data inspector ---------------------------------------------------------------------

    /** A 16 bit half-precision float (1 sign, 5 exponent, 10 fraction bits) as a number. */
    function halfToNumber(bits) {
        const sign = bits & 0x8000 ? -1 : 1;
        const exponent = (bits >> 10) & 0x1f;
        const fraction = bits & 0x3ff;
        if (exponent === 0) return sign * fraction * 2 ** -24;
        if (exponent === 31) return fraction ? NaN : sign * Infinity;
        return sign * (1 + fraction / 1024) * 2 ** (exponent - 15);
    }

    /** A bfloat16 (the top 16 bits of a 32 bit float) as a number. */
    function bfloatToNumber(bits) {
        const view = new DataView(new ArrayBuffer(4));
        view.setUint32(0, (bits & 0xffff) << 16);
        return view.getFloat32(0);
    }

    /** An unsigned or signed LEB128 number at the start of `slice`: { value: decimal string, length } or null when it does not end within 10 bytes. */
    function readLeb128(slice, signed) {
        let result = 0n;
        let shift = 0n;
        const limit = Math.min(slice.length, 10);
        for (let i = 0; i < limit; i++) {
            const byte = slice[i];
            result |= BigInt(byte & 0x7f) << shift;
            shift += 7n;
            if ((byte & 0x80) === 0) {
                if (signed && (byte & 0x40) !== 0) result -= 1n << shift;
                return { value: result.toString(), length: i + 1 };
            }
        }
        return null;
    }

    /** A GUID in the usual text form. The first three groups are little endian, as Windows stores them. */
    function readGuid(slice) {
        if (slice.length < 16) return null;
        const h = (from, to, reverse) => {
            const part = Array.from(slice.subarray(from, to), (b) => HEX[b]);
            return (reverse ? part.reverse() : part).join('');
        };
        return `${h(0, 4, true)}-${h(4, 6, true)}-${h(6, 8, true)}-${h(8, 10, false)}-${h(10, 16, false)}`;
    }

    /** Up to 8 bytes as ASCII text; non-printable bytes become a dot. */
    function readAscii(slice) {
        let out = '';
        for (let i = 0; i < Math.min(8, slice.length); i++) out += slice[i] >= 0x20 && slice[i] < 0x7f ? String.fromCharCode(slice[i]) : '.';
        return out;
    }

    /** The first character of `slice` in a legacy encoding: tries 1 to `maxLength` bytes and takes the shortest that decodes to one character. */
    function decodeOne(label, slice, maxLength) {
        for (let length = 1; length <= Math.min(maxLength, slice.length); length++) {
            let text;
            try {
                text = new TextDecoder(label, { fatal: true }).decode(slice.subarray(0, length));
            } catch {
                continue;
            }
            const points = Array.from(text);
            if (points.length === 1 && points[0] !== '�') return { text, length };
        }
        return null;
    }

    /** A UTF-16 character at the start of `slice` (a surrogate pair uses 4 bytes), or null. */
    function readUtf16(slice, little) {
        if (slice.length < 2) return null;
        const view = new DataView(slice.buffer, slice.byteOffset, slice.length);
        const first = view.getUint16(0, little);
        if (first >= 0xd800 && first <= 0xdbff) {
            if (slice.length < 4) return null;
            const second = view.getUint16(2, little);
            if (second < 0xdc00 || second > 0xdfff) return null;
            return { text: String.fromCharCode(first, second), length: 4 };
        }
        if (first >= 0xdc00 && first <= 0xdfff) return null;
        return { text: String.fromCharCode(first), length: 2 };
    }

    /**
     * ISO-2022-KR in the double-byte state: two 7-bit bytes (0x21 to 0x7E) are a KS C 5601 character. The web's text decoder
     * does not offer this encoding, so the bytes are given 0x80 each, which makes them EUC-KR. The shift codes that switch the
     * state are not looked for: the person points at a double-byte pair on purpose.
     */
    function readIso2022Kr(slice) {
        if (slice.length < 2 || slice[0] < 0x21 || slice[0] > 0x7e || slice[1] < 0x21 || slice[1] > 0x7e) return null;
        return decodeOne('euc-kr', Uint8Array.of(slice[0] | 0x80, slice[1] | 0x80), 2);
    }

    /** A character shown for the inspector: control characters and the replacement character are written as escapes. */
    function showChar(found) {
        if (!found) return '';
        return Array.from(found.text, (c) => {
            const code = c.codePointAt(0);
            return code < 0x20 || (code >= 0x7f && code < 0xa0) ? '\\u' + code.toString(16).padStart(4, '0') : c;
        }).join('');
    }

    /**
     * Extra inspector rows for the bytes at `offset`. Each row is { key, label, kind: 'single', value } or
     * { key, label, kind: 'pair', le, be }; a value is a string, or '' when too few bytes remain. `label` is a plain English
     * name for rows that are words (for example "GUID"), or the technical name itself (for example "uint24").
     */
    function inspectExtra(bytes, offset) {
        const rows = [];
        const left = Math.max(0, bytes.length - offset);
        if (left < 1) return rows;
        const at = (n) => bytes.subarray(offset, offset + n);
        const view = (n) => new DataView(bytes.buffer, bytes.byteOffset + offset, n);
        const pair = (key, label, make, need) => {
            if (left < need) { rows.push({ key, label, kind: 'pair', le: '', be: '' }); return; }
            rows.push({ key, label, kind: 'pair', le: String(make(true)), be: String(make(false)) });
        };
        const single = (key, label, value) => rows.push({ key, label, kind: 'single', value: value === null || value === undefined ? '' : String(value) });
        const num = (value) => (Number.isNaN(value) ? 'NaN' : !Number.isFinite(value) ? (value > 0 ? 'Infinity' : '-Infinity') : Number.isInteger(value) && Math.abs(value) < 1e15 ? String(value) : String(Number(value.toPrecision(6))));

        const u24 = (little) => { const v = view(3); return little ? v.getUint8(0) | (v.getUint8(1) << 8) | (v.getUint8(2) << 16) : (v.getUint8(0) << 16) | (v.getUint8(1) << 8) | v.getUint8(2); };
        pair('uint24', 'uint24', (little) => u24(little), 3);
        pair('int24', 'int24', (little) => { const v = u24(little); return v & 0x800000 ? v - 0x1000000 : v; }, 3);
        pair('float16', 'float16', (little) => num(halfToNumber(view(2).getUint16(0, little))), 2);
        pair('bfloat16', 'bfloat16', (little) => num(bfloatToNumber(view(2).getUint16(0, little))), 2);
        pair('binary16', 'Binary (16 bits)', (little) => view(2).getUint16(0, little).toString(2).padStart(16, '0'), 2);

        const uleb = readLeb128(at(10), false);
        const sleb = readLeb128(at(10), true);
        single('uleb128', 'ULEB128', uleb ? `${uleb.value} (${uleb.length} ${uleb.length === 1 ? 'byte' : 'bytes'})` : '');
        single('sleb128', 'SLEB128', sleb ? `${sleb.value} (${sleb.length} ${sleb.length === 1 ? 'byte' : 'bytes'})` : '');
        single('guid', 'GUID', readGuid(at(16)));
        single('ascii', 'ASCII', readAscii(at(8)));
        single('octal', 'Octal', '0o' + bytes[offset].toString(8).padStart(3, '0'));

        const utf16 = (little) => showChar(readUtf16(at(4), little));
        pair('utf16', 'UTF-16 character', (little) => utf16(little), 2);
        single('gb18030', 'GB18030 character', showChar(decodeOne('gb18030', at(4), 4)));
        single('big5', 'Big5 character', showChar(decodeOne('big5', at(2), 2)));
        single('shiftjis', 'Shift-JIS character', showChar(decodeOne('shift_jis', at(2), 2)));
        single('iso2022kr', 'ISO-2022-KR character', showChar(readIso2022Kr(at(2))));
        return rows;
    }

    return {
        COPY_FORMATS, copyAs,
        toBase64, toGoSlice, toJavaArray, toJsonArray, toStringLiteral, toIntelHex,
        halfToNumber, bfloatToNumber, readLeb128, readGuid, readAscii, decodeOne, readUtf16, readIso2022Kr, inspectExtra,
    };
});
