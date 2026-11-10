/* Byte preview helpers: a hex dump and a text preview of a byte window, used by the stream viewers to show the first
 * 1 MB of a stream page by page. No DOM. Loaded as a classic script (window.UVStreamDump) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVStreamDump = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const PAGE = 16384;
    const LIMIT = 1048576;

    /** Hex dump lines of bytes[start, end): offset, 16 hex bytes, printable text. */
    function hexLines(bytes, start, end) {
        const lines = [];
        const stop = Math.min(end, bytes.length);
        for (let at = Math.max(0, start); at < stop; at += 16) {
            let hex = ''; let text = '';
            for (let i = 0; i < 16; i++) {
                if (at + i < stop) {
                    const b = bytes[at + i];
                    hex += (b < 16 ? '0' : '') + b.toString(16) + ' ';
                    text += b >= 32 && b < 127 ? String.fromCharCode(b) : '.';
                } else hex += '   ';
            }
            lines.push(at.toString(16).padStart(8, '0') + '  ' + hex + ' ' + text);
        }
        return lines.join('\n');
    }

    /** The bytes decoded as UTF-8 with control characters other than tab and line breaks replaced, so binary data stays readable. */
    function textOf(bytes, start, end) {
        const raw = new TextDecoder('utf-8').decode(bytes.subarray(Math.max(0, start), Math.min(end, bytes.length)));
        let out = '';
        for (let i = 0; i < raw.length; i++) {
            const c = raw.charCodeAt(i);
            out += (c < 32 && c !== 9 && c !== 10 && c !== 13) || c === 127 ? '·' : raw[i];
        }
        return out;
    }

    /** Page count for `length` bytes when only the first LIMIT bytes can be paged. */
    const pageCount = (length) => Math.max(1, Math.ceil(Math.min(length, LIMIT) / PAGE));

    return { hexLines, textOf, pageCount, PAGE, LIMIT };
});
