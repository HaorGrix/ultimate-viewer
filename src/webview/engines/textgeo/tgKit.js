/* Text and geo editors, shared helpers: limits, the error type for problems the person can fix, result shapes, text escaping,
 * line folding at 75 octets, and URL scheme checks. Pure functions, no DOM.
 * Loaded as a classic script (window.UVTgKit) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVTgKit = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const LIMITS = Object.freeze({ maxChars: 8000000, maxItems: 2000, maxField: 1000000, maxDepth: 32, maxPoints: 500000 });
    const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
    const ALLOWED_SCHEMES = Object.freeze(['http', 'https', 'mailto', 'file']);

    /** A problem the person can fix (bad input, a structure that cannot be kept). */
    class EditError extends Error {}
    const fail = (message) => { throw new EditError(message); };
    const ok = (text, warnings) => ({ ok: true, text, warnings: warnings || [] });

    /** Runs `fn` and turns an EditError (or a stack overflow from hostile nesting) into { ok: false, error }. Anything else is a bug and is rethrown. */
    function guard(fn) {
        try {
            return fn();
        } catch (error) {
            if (error instanceof EditError) return { ok: false, error: error.message };
            if (error instanceof RangeError) return { ok: false, error: 'The file is too large or too deeply nested to edit here.' };
            throw error;
        }
    }

    const eolOf = (text) => (text.includes('\r\n') ? '\r\n' : '\n');
    const splice = (text, from, to, insert) => text.slice(0, from) + insert + text.slice(to);

    function checkSize(text) {
        if (typeof text !== 'string') fail('The file has no text to edit.');
        if (text.length > LIMITS.maxChars) fail('The file is larger than the ' + Math.round(LIMITS.maxChars / 1000000) + ' million character editing limit.');
    }

    function hasControl(value, allowBreaks) {
        for (let i = 0; i < value.length; i++) {
            const c = value.charCodeAt(i);
            if (c === 0x7f || (c < 0x20 && !(allowBreaks && (c === 10 || c === 13 || c === 9)))) return true;
        }
        return false;
    }

    /** A single line value: a string with no control characters, within the field limit. */
    function lineValue(value, label) {
        if (typeof value !== 'string') fail('Enter some text.');
        if (value.length > LIMITS.maxField) fail('The text in ' + label + ' is too long.');
        if (hasControl(value, false)) fail(label + ' cannot contain line breaks or control characters.');
        return value;
    }

    function textValue(value, label) {
        if (typeof value !== 'string') fail('Enter some text.');
        if (value.length > LIMITS.maxField) fail('The text in ' + label + ' is too long.');
        if (hasControl(value, true)) fail(label + ' cannot contain control characters.');
        return value;
    }

    const xmlEscape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const attrEscape = (s) => xmlEscape(s).replace(/"/g, '&quot;').replace(/'/g, '&apos;');
    /** Decodes the five predefined entities and numeric references. Any other entity is left as written (nothing is ever expanded). */
    function xmlUnescape(s) {
        return s.replace(/&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|amp|lt|gt|quot|apos);/g, (m, e) => {
            if (e === 'amp') return '&';
            if (e === 'lt') return '<';
            if (e === 'gt') return '>';
            if (e === 'quot') return '"';
            if (e === 'apos') return "'";
            const code = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
            return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : m;
        });
    }

    /** The number of UTF-8 octets of a string. */
    function octets(s) {
        let n = 0;
        for (const ch of s) { const c = ch.codePointAt(0); n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4; }
        return n;
    }

    /** Folds a content line so no physical line is longer than 75 octets (RFC 5545 and 6350). Never splits a character. */
    function foldLine(line, eol) {
        if (octets(line) <= 75) return line;
        const parts = [];
        let current = '';
        let size = 0;
        let limit = 75;
        for (const ch of line) {
            const n = octets(ch);
            if (size + n > limit) { parts.push(current); current = ''; size = 0; limit = 74; }
            current += ch;
            size += n;
        }
        parts.push(current);
        return parts.join(eol + ' ');
    }

    /** The scheme of a URL in lower case, or '' when it has none. */
    function schemeOf(url) {
        const m = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(url);
        return m ? m[1].toLowerCase() : '';
    }

    /** Checks a link a person types: only http, https, mailto and file are allowed (javascript:, data: and the rest are refused). */
    function safeUrl(value, label) {
        const url = lineValue(value, label).trim();
        if (!url) fail(label + ' cannot be empty.');
        if (url.length > 2048) fail(label + ' is longer than 2048 characters.');
        if (/\s/.test(url)) fail(label + ' cannot contain spaces.');
        const scheme = schemeOf(url);
        if (!ALLOWED_SCHEMES.includes(scheme)) fail(label + ' must start with http:, https:, mailto: or file:. Other schemes such as javascript: and data: are refused.');
        return url;
    }

    function randomId(length) {
        let out = '';
        const chars = '0123456789abcdef';
        for (let i = 0; i < length; i++) out += chars[Math.floor(Math.random() * 16)];
        return out;
    }

    const field = (key, label, value, extra) => Object.assign({ key, label, kind: 'text', value }, extra || {});

    return { LIMITS, BAD_KEYS, ALLOWED_SCHEMES, EditError, fail, ok, guard, eolOf, splice, checkSize, hasControl, lineValue, textValue, xmlEscape, attrEscape, xmlUnescape, octets, foldLine, schemeOf, safeUrl, randomId, field };
});
