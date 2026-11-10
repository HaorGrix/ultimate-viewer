/* Byte helpers shared by the tag and metadata editors: concatenation, integers, text codecs, and the one error type they
 * throw. Everything here is bounds aware; a read past the end throws TagError and never returns garbage.
 * Loaded as a classic script (window.UVTagsBytes) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVTagsBytes = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** Largest file the metadata editors rewrite; the whole file is held in memory three times while saving. */
    const MAX_FILE_BYTES = 256 * 1024 * 1024;
    /** Largest cover picture or text block accepted for writing. */
    const MAX_PICTURE_BYTES = 16 * 1024 * 1024;

    class TagError extends Error {
        constructor(message) {
            super(message);
            this.name = 'TagError';
        }
    }

    function concat(parts) {
        let total = 0;
        for (const part of parts) total += part.length;
        const out = new Uint8Array(total);
        let at = 0;
        for (const part of parts) { out.set(part, at); at += part.length; }
        return out;
    }

    const ascii = (text) => Uint8Array.from(text, (c) => c.charCodeAt(0) & 0xff);
    const tag4 = (bytes, at) => (at + 4 <= bytes.length ? String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]) : '');

    function need(bytes, at, length, what) {
        if (!Number.isInteger(at) || at < 0 || length < 0 || at + length > bytes.length) throw new TagError(what + ' is cut off or its size is wrong.');
    }
    const be16 = (b, at) => (b[at] << 8) | b[at + 1];
    const be32 = (b, at) => ((b[at] * 0x1000000) + ((b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]));
    const le16 = (b, at) => b[at] | (b[at + 1] << 8);
    const le32 = (b, at) => (b[at] + (b[at + 1] << 8) + (b[at + 2] << 16) + b[at + 3] * 0x1000000);
    function put32be(n) { return Uint8Array.of((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255); }
    function put32le(n) { return Uint8Array.of(n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255); }
    function put16be(n) { return Uint8Array.of((n >>> 8) & 255, n & 255); }
    function put16le(n) { return Uint8Array.of(n & 255, (n >>> 8) & 255); }

    function latin1(bytes) {
        let s = '';
        for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
        return s;
    }
    // eslint-disable-next-line no-control-regex
    const fitsLatin1 = (s) => /^[\u0000-ÿ]*$/.test(s);
    const latin1Bytes = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
    const utf8Bytes = (s) => new TextEncoder().encode(s);
    function utf8(bytes) {
        return new TextDecoder('utf-8').decode(bytes);
    }
    /** UTF-8 when the bytes are valid UTF-8, otherwise Latin-1 (what RIFF and Vorbis files in the wild contain). */
    function utf8OrLatin1(bytes) {
        try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return latin1(bytes); }
    }
    function utf16(bytes, little) {
        let s = '';
        for (let i = 0; i + 1 < bytes.length; i += 2) s += String.fromCharCode(little ? bytes[i] | (bytes[i + 1] << 8) : (bytes[i] << 8) | bytes[i + 1]);
        return s;
    }
    function utf16Bytes(s, little) {
        const out = new Uint8Array(s.length * 2);
        for (let i = 0; i < s.length; i++) {
            const c = s.charCodeAt(i);
            out[i * 2] = little ? c & 255 : c >>> 8;
            out[i * 2 + 1] = little ? c >>> 8 : c & 255;
        }
        return out;
    }
    // eslint-disable-next-line no-control-regex
    const stripNul = (s) => s.replace(/\u0000+$/, '');
    function equalBytes(a, b) {
        if (a.length !== b.length) return false;
        for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
        return true;
    }

    /** Text fields the editors accept: no NUL, at most `max` characters. Returns the cleaned value or throws. */
    function cleanText(value, label, max) {
        const text = String(value === undefined || value === null ? '' : value);
        if (text.indexOf('\u0000') >= 0) throw new TagError(label + ' cannot contain a NUL character.');
        if (text.length > (max || 4096)) throw new TagError(label + ' is too long (the limit is ' + (max || 4096) + ' characters).');
        return text;
    }

    return {
        MAX_FILE_BYTES, MAX_PICTURE_BYTES, TagError, concat, ascii, tag4, need, be16, be32, le16, le32, put16be, put16le, put32be, put32le,
        latin1, fitsLatin1, latin1Bytes, utf8Bytes, utf8, utf8OrLatin1, utf16, utf16Bytes, stripNul, equalBytes, cleanText,
    };
});
