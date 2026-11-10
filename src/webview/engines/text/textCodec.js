/* Text engine codec: finds out how a file's bytes are encoded, turns them into text with one kind of line break
 * ("\n") plus a record of the original breaks, and turns edited text back into bytes without changing anything the
 * person did not touch (byte order mark, the line ending of every line, the encoding).
 *
 * Encodings: UTF-8 (with or without a mark), UTF-16 (little or big endian, with a mark or recognised by its zero
 * bytes) and Windows-1252 for a file that is not valid UTF-8 (every byte maps to one character and back, so nothing is lost).
 * UTF-32 and files with binary content are reported as such and are not decoded.
 * Pure functions, no DOM. Loaded as a classic script (window.UVTextCodec) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVTextCodec = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** Bytes looked at when deciding between text and binary. */
    const SAMPLE = 8192;
    /** A sample with more than this share of control bytes (other than tab, line breaks, form feed, backspace, escape) is binary. */
    const CONTROL_SHARE = 0.1;

    /** Line break kinds stored per break: 0 is LF, 1 is CRLF, 2 is a lone CR. */
    const BREAK_STRINGS = ['\n', '\r\n', '\r'];

    function utf8Valid(bytes) {
        try {
            new TextDecoder('utf-8', { fatal: true }).decode(bytes);
            return true;
        } catch {
            return false;
        }
    }

    /** Zero bytes at every second position mean UTF-16 text in a mostly Latin language. Returns 'utf-16le', 'utf-16be' or null. */
    function guessUtf16(bytes) {
        const n = Math.min(bytes.length, SAMPLE) & ~1;
        if (n < 4) return null;
        let evenZero = 0;
        let oddZero = 0;
        for (let i = 0; i < n; i += 2) {
            if (bytes[i] === 0) evenZero++;
            if (bytes[i + 1] === 0) oddZero++;
        }
        const pairs = n / 2;
        if (oddZero > pairs * 0.3 && evenZero === 0) return 'utf-16le';
        if (evenZero > pairs * 0.3 && oddZero === 0) return 'utf-16be';
        return null;
    }

    function looksBinary(bytes) {
        const n = Math.min(bytes.length, SAMPLE);
        let control = 0;
        for (let i = 0; i < n; i++) {
            const b = bytes[i];
            if (b === 0) return true;
            if (b < 32 && b !== 9 && b !== 10 && b !== 13 && b !== 12 && b !== 8 && b !== 27) control++;
        }
        return n > 0 && control / n > CONTROL_SHARE;
    }

    /**
     * Works out the encoding of a file.
     * @param {Uint8Array} bytes
     * @returns {{ kind: 'text' | 'binary' | 'unsupported', encoding: string, bom: 'utf-8' | 'utf-16le' | 'utf-16be' | 'none', lossy: boolean, note: string }}
     *   `lossy` is true when a Windows-1252 reading was chosen because the bytes are not valid UTF-8.
     */
    function detect(bytes) {
        const b = bytes;
        if (b.length >= 4 && ((b[0] === 0xff && b[1] === 0xfe && b[2] === 0 && b[3] === 0) || (b[0] === 0 && b[1] === 0 && b[2] === 0xfe && b[3] === 0xff))) {
            return { kind: 'unsupported', encoding: 'utf-32', bom: 'none', lossy: false, note: 'UTF-32 text is not supported.' };
        }
        if (b.length >= 3 && b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) {
            if (utf8Valid(b.subarray(3))) return { kind: 'text', encoding: 'utf-8', bom: 'utf-8', lossy: false, note: '' };
            return { kind: 'text', encoding: 'windows-1252', bom: 'none', lossy: true, note: 'Not valid UTF-8; read as Windows-1252.' };
        }
        if (b.length >= 2 && b[0] === 0xff && b[1] === 0xfe) return { kind: 'text', encoding: 'utf-16le', bom: 'utf-16le', lossy: false, note: '' };
        if (b.length >= 2 && b[0] === 0xfe && b[1] === 0xff) return { kind: 'text', encoding: 'utf-16be', bom: 'utf-16be', lossy: false, note: '' };
        const guess = guessUtf16(b);
        if (guess) return { kind: 'text', encoding: guess, bom: 'none', lossy: false, note: '' };
        if (looksBinary(b)) return { kind: 'binary', encoding: 'binary', bom: 'none', lossy: false, note: 'The file has binary content.' };
        if (utf8Valid(b)) return { kind: 'text', encoding: 'utf-8', bom: 'none', lossy: false, note: '' };
        return { kind: 'text', encoding: 'windows-1252', bom: 'none', lossy: true, note: 'Not valid UTF-8; read as Windows-1252.' };
    }

    /** Decodes the bytes after the mark with the detected encoding. */
    function decode(bytes, info) {
        const skip = info.bom === 'utf-8' ? 3 : info.bom === 'none' ? 0 : 2;
        const body = bytes.subarray(skip);
        return new TextDecoder(info.encoding).decode(body);
    }

    /**
     * Replaces every line break with "\n" and records the original kinds, so encode can put each one back.
     * @param {string} text
     * @returns {{ text: string, breaks: Uint8Array, dominant: number }}
     */
    function splitBreaks(text) {
        if (text.indexOf('\r') < 0) {
            let count = 0;
            for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) count++;
            return { text, breaks: new Uint8Array(count), dominant: 0 };
        }
        const kinds = [];
        let out = '';
        let start = 0;
        const counts = [0, 0, 0];
        for (let i = 0; i < text.length; i++) {
            const c = text.charCodeAt(i);
            if (c === 13) {
                out += text.slice(start, i) + '\n';
                if (text.charCodeAt(i + 1) === 10) { kinds.push(1); counts[1]++; i++; } else { kinds.push(2); counts[2]++; }
                start = i + 1;
            } else if (c === 10) {
                out += text.slice(start, i) + '\n';
                kinds.push(0);
                counts[0]++;
                start = i + 1;
            }
        }
        out += text.slice(start);
        const dominant = counts[1] > counts[0] && counts[1] >= counts[2] ? 1 : counts[2] > counts[0] ? 2 : 0;
        return { text: out, breaks: Uint8Array.from(kinds), dominant };
    }

    /** Puts the original line breaks back: break number i gets its recorded kind, extra breaks get the dominant one. */
    function joinBreaks(text, breaks, dominant) {
        if (text.indexOf('\n') < 0) return text;
        const parts = text.split('\n');
        let out = parts[0];
        for (let i = 1; i < parts.length; i++) out += BREAK_STRINGS[i - 1 < breaks.length ? breaks[i - 1] : dominant] + parts[i];
        return out;
    }

    let reverse1252 = null;
    function windows1252Table() {
        if (reverse1252) return reverse1252;
        const all = new Uint8Array(256);
        for (let i = 0; i < 256; i++) all[i] = i;
        const text = new TextDecoder('windows-1252').decode(all);
        reverse1252 = new Map();
        for (let i = 0; i < 256; i++) reverse1252.set(text.charCodeAt(i), i);
        return reverse1252;
    }

    function encodeUtf16(text, little) {
        const out = new Uint8Array(text.length * 2);
        for (let i = 0; i < text.length; i++) {
            const unit = text.charCodeAt(i);
            out[i * 2] = little ? unit & 0xff : unit >> 8;
            out[i * 2 + 1] = little ? unit >> 8 : unit & 0xff;
        }
        return out;
    }

    /**
     * Turns text back into bytes in the file's own encoding, mark and line breaks.
     * Throws a plain-language Error when a character cannot be stored in the encoding.
     * @param {string} text text with "\n" breaks
     * @param {{ encoding: string, bom: string, breaks: Uint8Array, dominant: number }} format
     */
    function encode(text, format) {
        const joined = joinBreaks(text, format.breaks, format.dominant);
        let body;
        if (format.encoding === 'utf-16le' || format.encoding === 'utf-16be') {
            body = encodeUtf16(joined, format.encoding === 'utf-16le');
        } else if (format.encoding === 'windows-1252') {
            const table = windows1252Table();
            body = new Uint8Array(joined.length);
            for (let i = 0; i < joined.length; i++) {
                const code = table.get(joined.charCodeAt(i));
                if (code === undefined) {
                    const line = joined.slice(0, i).split(/\r\n|\r|\n/).length;
                    throw new Error('Line ' + line + ' has a character that this file\'s encoding (Windows-1252) cannot store. Remove it, or save the file under another name.');
                }
                body[i] = code;
            }
        } else {
            body = new TextEncoder().encode(joined);
        }
        const mark = format.bom === 'utf-8' ? [0xef, 0xbb, 0xbf] : format.bom === 'utf-16le' ? [0xff, 0xfe] : format.bom === 'utf-16be' ? [0xfe, 0xff] : [];
        if (mark.length === 0) return body;
        const out = new Uint8Array(mark.length + body.length);
        out.set(mark, 0);
        out.set(body, mark.length);
        return out;
    }

    /** Short label for the status line: "UTF-8", "UTF-8 with BOM", "UTF-16 LE", "Windows-1252". */
    function label(info) {
        const names = { 'utf-8': 'UTF-8', 'utf-16le': 'UTF-16 LE', 'utf-16be': 'UTF-16 BE', 'windows-1252': 'Windows-1252' };
        const name = names[info.encoding] || info.encoding;
        return info.bom === 'utf-8' ? name + ' with BOM' : name;
    }

    /** Names the line ending in force: 'LF', 'CRLF', 'CR' or 'Mixed' (when more than one kind is in the file). */
    function eolLabel(breaks) {
        if (breaks.length === 0) return 'LF';
        const seen = [false, false, false];
        for (let i = 0; i < breaks.length; i++) seen[breaks[i]] = true;
        if (seen.filter(Boolean).length > 1) return 'Mixed';
        return seen[1] ? 'CRLF' : seen[2] ? 'CR' : 'LF';
    }

    return { detect, decode, splitBreaks, joinBreaks, encode, label, eolLabel, BREAK_STRINGS };
});
