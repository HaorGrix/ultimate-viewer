/* Text encoding and line ending conversion, and byte encodings (base64, hex dump, Intel HEX, S-record) for the pack converter.
 * Pure logic over bytes, no DOM, no network. The source encoding is found with the text engine's codec (UVTextCodec).
 *
 * Classic script (window.UVPackText) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(() => require('../text/textCodec.js'));
    else root.UVPackText = factory(() => root.UVTextCodec);
})(typeof self !== 'undefined' ? self : this, function (codecOf) {
    'use strict';

    const MIB = 1024 * 1024;
    /** Largest text file re-encoded, and the largest input of the byte encoders. */
    const MAX_TEXT_BYTES = 64 * MIB;
    const MAX_BINARY_BYTES = 128 * MIB;
    /** Largest binary an Intel HEX or S-record file may expand to (a record at a far address would otherwise ask for gigabytes). */
    const MAX_SPAN_BYTES = 64 * MIB;
    const MAX_RECORD_BYTES = 16 * MIB;

    class TextPackError extends Error { constructor(message, code) { super(message); this.name = 'TextPackError'; this.code = code || 'invalid'; } }
    const fail = (message, code) => { throw new TextPackError(message, code); };

    const ENCODINGS = Object.freeze({
        utf8: 'UTF-8',
        utf8bom: 'UTF-8 with BOM',
        utf16le: 'UTF-16 LE (with BOM)',
        utf16be: 'UTF-16 BE (with BOM)',
        latin1: 'Latin-1 (ISO-8859-1)',
        cp1252: 'Windows-1252',
    });
    const EOLS = Object.freeze({ lf: 'LF', crlf: 'CRLF' });
    /** Extensions the save dialog accepts as they are; any other text type is saved as .txt. */
    const KEEP_EXT = Object.freeze({ txt: 'txt', text: 'txt', md: 'md', markdown: 'md', csv: 'csv', tsv: 'tsv', json: 'json', jsonl: 'jsonl', yaml: 'yaml', yml: 'yaml', toml: 'toml', xml: 'xml', html: 'html', htm: 'html', svg: 'svg', sql: 'sql', ini: 'ini', srt: 'srt', vtt: 'vtt' });
    const TEXT_SOURCES = Object.freeze(Object.keys(KEEP_EXT).concat(['log', 'cfg', 'conf', 'css', 'js', 'ts', 'py', 'sh', 'tex', 'rst', 'properties', 'env']));

    // ---- text encodings --------------------------------------------------------------------------------------------------

    let reverse1252 = null;
    function table1252() {
        if (reverse1252) return reverse1252;
        const all = new Uint8Array(256);
        for (let i = 0; i < 256; i++) all[i] = i;
        const text = new TextDecoder('windows-1252').decode(all);
        reverse1252 = new Map();
        for (let i = 0; i < 256; i++) reverse1252.set(text.charCodeAt(i), i);
        return reverse1252;
    }

    function single(text, map) {
        const out = new Uint8Array(text.length);
        let n = 0;
        let lost = 0;
        for (let i = 0; i < text.length; i++) {
            const code = text.charCodeAt(i);
            const mapped = map(code);
            if (mapped === undefined) {
                lost++;
                if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) i++;
                out[n++] = 0x3f;
            } else out[n++] = mapped;
        }
        return { bytes: out.subarray(0, n), lost };
    }

    function utf16(text, little) {
        const out = new Uint8Array(2 + text.length * 2);
        out[little ? 0 : 1] = 0xff;
        out[little ? 1 : 0] = 0xfe;
        for (let i = 0; i < text.length; i++) {
            const unit = text.charCodeAt(i);
            out[2 + i * 2] = little ? unit & 0xff : unit >> 8;
            out[3 + i * 2] = little ? unit >> 8 : unit & 0xff;
        }
        return out;
    }

    /** Re-encodes a text file. spec = { encoding: key of ENCODINGS, eol: 'lf' | 'crlf' }. Returns { data, warnings }. */
    function convertText(bytes, spec) {
        if (!ENCODINGS[spec.encoding] || !EOLS[spec.eol]) fail('Choose a different target format.', 'unsupported');
        if (!(bytes instanceof Uint8Array) || bytes.length === 0) fail('The file is empty.');
        if (bytes.length > MAX_TEXT_BYTES) fail('The file is larger than the conversion limit.', 'too-large');
        const codec = codecOf();
        const info = codec.detect(bytes);
        if (info.kind === 'binary') fail('This file has binary content, so it is not converted as text.');
        if (info.kind !== 'text') fail(info.note || 'This text encoding is not supported.', 'unsupported');
        const warnings = [];
        if (info.lossy) warnings.push('The file is not valid UTF-8, so it was read as Windows-1252. Check that the characters look right in the result.');
        const split = codec.splitBreaks(codec.decode(bytes, info));
        const text = spec.eol === 'crlf' ? split.text.replace(/\n/g, '\r\n') : split.text;
        let body;
        if (spec.encoding === 'utf8') body = new TextEncoder().encode(text);
        else if (spec.encoding === 'utf8bom') {
            const encoded = new TextEncoder().encode(text);
            body = new Uint8Array(3 + encoded.length);
            body.set([0xef, 0xbb, 0xbf], 0);
            body.set(encoded, 3);
        } else if (spec.encoding === 'utf16le' || spec.encoding === 'utf16be') body = utf16(text, spec.encoding === 'utf16le');
        else {
            const result = spec.encoding === 'latin1' ? single(text, (c) => (c <= 0xff ? c : undefined)) : single(text, (c) => table1252().get(c));
            body = result.bytes;
            if (result.lost) warnings.push(result.lost + ' character(s) cannot be stored in ' + ENCODINGS[spec.encoding] + ' and were replaced with "?".');
        }
        if (spec.encoding.startsWith('utf16')) warnings.push('UTF-16 files are written with a byte order mark so that other programs can tell the byte order.');
        warnings.push('Source: ' + codec.label(info) + ', line endings ' + codec.eolLabel(split.breaks) + '. Result: ' + ENCODINGS[spec.encoding] + ', ' + EOLS[spec.eol] + '.');
        return { data: body, warnings };
    }

    // ---- base64 ----------------------------------------------------------------------------------------------------------

    const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const DECODE = (() => {
        const t = new Int16Array(256).fill(-1);
        for (let i = 0; i < 64; i++) t[ALPHABET.charCodeAt(i)] = i;
        t[0x2d] = 62;
        t[0x5f] = 63;
        return t;
    })();

    /** Base64 text as bytes; `wrap` is the line length (0 for one line). Lines end with LF. */
    function toBase64(bytes, wrap) {
        if (!(bytes instanceof Uint8Array) || bytes.length === 0) fail('The file is empty.');
        if (bytes.length > MAX_BINARY_BYTES) fail('The file is larger than the conversion limit.', 'too-large');
        const chars = Math.ceil(bytes.length / 3) * 4;
        const lines = wrap > 0 ? Math.ceil(chars / wrap) : 1;
        const out = new Uint8Array(chars + (wrap > 0 ? lines : 1));
        const letters = new Uint8Array(64);
        for (let i = 0; i < 64; i++) letters[i] = ALPHABET.charCodeAt(i);
        let o = 0;
        let column = 0;
        const put = (c) => {
            if (wrap > 0 && column === wrap) { out[o++] = 10; column = 0; }
            out[o++] = c;
            column++;
        };
        for (let i = 0; i < bytes.length; i += 3) {
            const a = bytes[i];
            const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
            const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
            put(letters[a >> 2]);
            put(letters[((a & 3) << 4) | (b >> 4)]);
            put(i + 1 < bytes.length ? letters[((b & 15) << 2) | (c >> 6)] : 0x3d);
            put(i + 2 < bytes.length ? letters[c & 63] : 0x3d);
        }
        out[o++] = 10;
        return { data: out.subarray(0, o), warnings: ['Base64 text is about a third larger than the file. The file name and type are not stored in it.'] };
    }

    /** Base64 text back to bytes. Accepts line breaks, spaces, a "data:...;base64," prefix, the URL-safe alphabet and missing padding. */
    function fromBase64(bytes) {
        if (!(bytes instanceof Uint8Array) || bytes.length === 0) fail('The file is empty.');
        if (bytes.length > MAX_BINARY_BYTES) fail('The file is larger than the conversion limit.', 'too-large');
        let start = 0;
        const head = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.length, 256)));
        const prefix = /^\s*data:[^,]{0,200};base64,/i.exec(head);
        if (prefix) start = prefix[0].length;
        const out = new Uint8Array(Math.ceil(((bytes.length - start) * 3) / 4) + 3);
        let o = 0;
        let acc = 0;
        let bits = 0;
        let pad = 0;
        let digits = 0;
        for (let i = start; i < bytes.length; i++) {
            const c = bytes[i];
            if (c === 0x20 || c === 0x0a || c === 0x0d || c === 0x09) continue;
            if (c === 0x3d) { pad++; continue; }
            const v = DECODE[c];
            if (v < 0 || pad > 0) fail('The text is not valid base64 (unexpected character at position ' + (i + 1) + ').');
            acc = (acc << 6) | v;
            bits += 6;
            digits++;
            if (bits >= 8) { bits -= 8; out[o++] = (acc >> bits) & 0xff; acc &= (1 << bits) - 1; }
        }
        if (digits === 0) fail('The file holds no base64 text.');
        if (digits % 4 === 1) fail('The base64 text is cut short.');
        if (pad > 2) fail('The base64 padding is wrong.');
        return { data: out.slice(0, o), warnings: prefix ? ['The "data:" prefix was removed.'] : [] };
    }

    // ---- hex dump --------------------------------------------------------------------------------------------------------

    const HEX = '0123456789abcdef';

    /** xxd style text: offset, eight groups of two bytes, then the printable characters. */
    function toHexDump(bytes) {
        if (!(bytes instanceof Uint8Array) || bytes.length === 0) fail('The file is empty.');
        if (bytes.length > 32 * MIB) fail('The file is larger than the hex dump limit (32 MB).', 'too-large');
        const lines = [];
        for (let at = 0; at < bytes.length; at += 16) {
            let hex = '';
            let ascii = '';
            for (let i = 0; i < 16; i++) {
                if (at + i < bytes.length) {
                    const b = bytes[at + i];
                    hex += HEX[b >> 4] + HEX[b & 15];
                    ascii += b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : '.';
                } else hex += '  ';
                if (i % 2 === 1) hex += ' ';
            }
            lines.push(at.toString(16).padStart(8, '0') + ': ' + hex + ' ' + ascii);
        }
        return { data: new TextEncoder().encode(lines.join('\n') + '\n'), warnings: [] };
    }

    /** Reads an xxd style dump (or a plain run of hex digits) back to bytes. The offsets are honoured, gaps are filled with zero. */
    function fromHexDump(bytes) {
        if (!(bytes instanceof Uint8Array) || bytes.length === 0) fail('The file is empty.');
        if (bytes.length > MAX_BINARY_BYTES) fail('The file is larger than the conversion limit.', 'too-large');
        const text = new TextDecoder('latin1').decode(bytes);
        let out = new Uint8Array(65536);
        let length = 0;
        const warnings = [];
        let lineNo = 0;
        const append = (values) => {
            if (length + values.length > out.length) {
                const bigger = new Uint8Array(Math.max(out.length * 2, length + values.length));
                bigger.set(out.subarray(0, length));
                out = bigger;
            }
            out.set(values, length);
            length += values.length;
        };
        for (const raw of text.split(/\r?\n/)) {
            lineNo++;
            const line = raw.replace(/\s+$/, '');
            if (line.trim() === '') continue;
            const match = /^\s*([0-9a-fA-F]{1,16}):\s?(.*)$/.exec(line);
            let digits;
            if (match) {
                const offset = parseInt(match[1], 16);
                if (!Number.isSafeInteger(offset) || offset > MAX_SPAN_BYTES) fail('Line ' + lineNo + ' has an offset beyond the 64 MB limit.', 'too-large');
                if (offset < length) fail('Line ' + lineNo + ' has an offset that goes backwards.');
                if (offset > length) { warnings.push('Offsets skip ahead on line ' + lineNo + '; the gap was filled with zero bytes.'); append(new Uint8Array(offset - length)); }
                digits = match[2].split(/ {2,}/)[0];
            } else digits = line;
            const clean = digits.replace(/\s+/g, '');
            if (!/^[0-9a-fA-F]*$/.test(clean) || clean.length % 2) fail('Line ' + lineNo + ' is not hex digits in whole bytes.');
            const values = new Uint8Array(clean.length / 2);
            for (let i = 0; i < values.length; i++) values[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
            append(values);
            if (length > MAX_SPAN_BYTES) fail('The dump expands to more than 64 MB.', 'too-large');
        }
        if (length === 0) fail('The file holds no hex digits.');
        return { data: out.slice(0, length), warnings: warnings.slice(0, 3) };
    }

    // ---- Intel HEX and S-record ------------------------------------------------------------------------------------------

    function hexBytes(s) {
        if (s.length % 2 || !/^[0-9a-fA-F]*$/.test(s)) return null;
        const out = new Uint8Array(s.length / 2);
        for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
        return out;
    }

    /** Places data segments into one buffer from the lowest address; gaps become 0xFF (erased flash). */
    function flatten(segments, label) {
        if (segments.length === 0) fail('The file holds no data records.');
        let low = Infinity;
        let high = 0;
        for (const s of segments) { low = Math.min(low, s.address); high = Math.max(high, s.address + s.data.length); }
        const span = high - low;
        if (span > MAX_SPAN_BYTES) fail('The addresses span ' + Math.round(span / MIB) + ' MB, over the 64 MB limit.', 'too-large');
        const out = new Uint8Array(span).fill(0xff);
        let covered = 0;
        for (const s of segments) { out.set(s.data, s.address - low); covered += s.data.length; }
        const warnings = [];
        if (low > 0) warnings.push('The ' + label + ' data starts at address 0x' + low.toString(16).toUpperCase() + '; the raw file starts at that byte, so the address is not kept.');
        if (covered < span) warnings.push('Gaps between records were filled with 0xFF.');
        return { data: out, warnings };
    }

    function textLines(bytes) {
        if (!(bytes instanceof Uint8Array) || bytes.length === 0) fail('The file is empty.');
        if (bytes.length > MAX_RECORD_BYTES * 4) fail('The file is larger than the conversion limit.', 'too-large');
        return new TextDecoder('latin1').decode(bytes).split(/\r?\n/);
    }

    function intelHexToBinary(bytes) {
        const segments = [];
        let upper = 0;
        let ended = false;
        textLines(bytes).forEach((raw, index) => {
            const line = raw.trim();
            if (!line) return;
            const n = index + 1;
            if (ended) fail('Line ' + n + ' comes after the end-of-file record.');
            if (line[0] !== ':') fail('Line ' + n + ' does not start with a colon.');
            const rec = hexBytes(line.slice(1));
            if (!rec || rec.length < 5 || rec.length !== rec[0] + 5) fail('Line ' + n + ' is not a valid Intel HEX record.');
            let sum = 0;
            for (let i = 0; i < rec.length; i++) sum = (sum + rec[i]) & 0xff;
            if (sum !== 0) fail('Line ' + n + ' has a wrong checksum.');
            const type = rec[3];
            const data = rec.subarray(4, 4 + rec[0]);
            const address = (rec[1] << 8) | rec[2];
            if (type === 0) segments.push({ address: upper + address, data });
            else if (type === 1) ended = true;
            else if (type === 2 && data.length === 2) upper = ((data[0] << 8) | data[1]) * 16;
            else if (type === 4 && data.length === 2) upper = ((data[0] << 8) | data[1]) * 65536;
            else if (type === 3 || type === 5) { /* start address records carry no data bytes */ } else fail('Line ' + n + ' has a record type that is not valid.');
        });
        const result = flatten(segments, 'Intel HEX');
        if (!ended) result.warnings.push('The file has no end-of-file record.');
        return result;
    }

    const SREC_WIDTH = { 1: 2, 2: 3, 3: 4 };

    function srecToBinary(bytes) {
        const segments = [];
        textLines(bytes).forEach((raw, index) => {
            const line = raw.trim();
            if (!line) return;
            const n = index + 1;
            if (!/^S[0-9]/.test(line)) fail('Line ' + n + ' does not start with S and a digit.');
            const type = Number(line[1]);
            const rec = hexBytes(line.slice(2));
            if (!rec || rec.length < 3 || rec.length !== rec[0] + 1) fail('Line ' + n + ' is not a valid S-record.');
            let sum = 0;
            for (let i = 0; i < rec.length - 1; i++) sum = (sum + rec[i]) & 0xff;
            if (((~sum) & 0xff) !== rec[rec.length - 1]) fail('Line ' + n + ' has a wrong checksum.');
            const width = SREC_WIDTH[type];
            if (!width) return;
            if (rec.length < 2 + width) fail('Line ' + n + ' is too short for its address.');
            let address = 0;
            for (let i = 0; i < width; i++) address = address * 256 + rec[1 + i];
            segments.push({ address, data: rec.subarray(1 + width, rec.length - 1) });
        });
        return flatten(segments, 'S-record');
    }

    /** Raw binary to Intel HEX, starting at address 0, 16 data bytes per record. */
    function binaryToIntelHex(bytes) {
        if (!(bytes instanceof Uint8Array) || bytes.length === 0) fail('The file is empty.');
        if (bytes.length > MAX_RECORD_BYTES) fail('The file is larger than the Intel HEX limit (16 MB).', 'too-large');
        const record = (address, type, data) => {
            const body = [data.length, (address >> 8) & 0xff, address & 0xff, type].concat(Array.from(data));
            let sum = 0;
            for (const v of body) sum = (sum + v) & 0xff;
            body.push((256 - sum) & 0xff);
            return ':' + body.map((v) => v.toString(16).toUpperCase().padStart(2, '0')).join('');
        };
        const lines = [];
        let upper = -1;
        for (let at = 0; at < bytes.length; at += 16) {
            const high = Math.floor(at / 65536);
            if (high !== upper) { lines.push(record(0, 4, [(high >> 8) & 0xff, high & 0xff])); upper = high; }
            lines.push(record(at & 0xffff, 0, bytes.subarray(at, Math.min(at + 16, bytes.length))));
        }
        lines.push(':00000001FF');
        return { data: new TextEncoder().encode(lines.join('\r\n') + '\r\n'), warnings: ['The data is placed at address 0x00000000. Set the real load address in your programming tool.'] };
    }

    return {
        TextPackError, ENCODINGS, EOLS, TEXT_SOURCES, KEEP_EXT,
        convertText, toBase64, fromBase64, toHexDump, fromHexDump, intelHexToBinary, srecToBinary, binaryToIntelHex,
    };
});
