/* Tree editing, shared helpers for the format editors (YAML, TOML, XML, property lists, INI, .properties, .env): limits, the
 * error type for problems the person can fix, text splicing and line handling. Pure functions, no DOM.
 * Loaded as a classic script (window.UVTreeEditKit) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVTreeEditKit = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const LIMITS = Object.freeze({ maxChars: 3000000, maxDepth: 64, maxNodes: 200000, maxString: 1000000, maxKey: 10000, maxPath: 64, maxMs: 3000 });
    const NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

    /** A problem the person can fix (bad input, a path that does not exist). */
    class EditError extends Error {}
    const fail = (message) => { throw new EditError(message); };

    const shorten = (s) => (s.length > 60 ? s.slice(0, 60) + '...' : s);
    const splice = (text, from, to, insert) => text.slice(0, from) + insert + text.slice(to);
    const eolOf = (text) => (text.includes('\r\n') ? '\r\n' : '\n');

    /** The lines of a text as [{ start, end, next }]: `end` is before the line break, `next` is where the next line starts. */
    function lineTable(text) {
        const lines = [];
        let start = 0;
        while (start < text.length) {
            const nl = text.indexOf('\n', start);
            if (nl < 0) { lines.push({ start, end: text.length, next: text.length }); break; }
            lines.push({ start, end: nl > start && text[nl - 1] === '\r' ? nl - 1 : nl, next: nl + 1 });
            start = nl + 1;
        }
        return lines;
    }

    /** Adds `line` as a new line after the line that ends at `lineEnd` (an offset before its line break). */
    function insertAfterLine(text, lineEnd, line) {
        const eol = eolOf(text);
        if (text.startsWith('\r\n', lineEnd)) return splice(text, lineEnd + 2, lineEnd + 2, line + eol);
        if (text[lineEnd] === '\n') return splice(text, lineEnd + 1, lineEnd + 1, line + eol);
        return splice(text, lineEnd, lineEnd, eol + line);
    }

    /** Removes whole lines: from the start of the first to the end of the last (and its break). The last line of a file takes the break before it. */
    function removeLines(text, from, to) {
        if (text.startsWith('\r\n', to)) return splice(text, from, to + 2, '');
        if (text[to] === '\n') return splice(text, from, to + 1, '');
        if (from >= 2 && text.startsWith('\r\n', from - 2)) return splice(text, from - 2, to, '');
        if (from >= 1 && text[from - 1] === '\n') return splice(text, from - 1, to, '');
        return splice(text, from, to, '');
    }

    /** Whether a text has a control character (below space, or DEL). Tab and line breaks count only when `strict` is true. */
    function hasControl(value, strict) {
        for (let k = 0; k < value.length; k++) {
            const c = value.charCodeAt(k);
            if (c === 0x7f || (c < 0x20 && (strict || (c !== 9 && c !== 10 && c !== 13)))) return true;
        }
        return false;
    }

    /** A string as a double quoted JSON/YAML/TOML string (the escapes are valid in all three). */
    function quoted(value) {
        if (typeof value !== 'string') fail('Enter some text.');
        if (value.length > LIMITS.maxString) fail('The text is too long.');
        return JSON.stringify(value).replace(/\u007f/g, '\\u007f');
    }

    function numberText(value) {
        const raw = typeof value === 'string' ? value.trim() : '';
        if (!NUMBER.test(raw) || !Number.isFinite(Number(raw))) fail('"' + shorten(raw) + '" is not a valid number. Use digits, an optional minus sign, a decimal part or an exponent.');
        return raw;
    }

    function booleanText(value) {
        const raw = typeof value === 'string' ? value.trim() : '';
        if (raw !== 'true' && raw !== 'false') fail('A boolean must be true or false.');
        return raw;
    }

    function checkPath(path) {
        if (!Array.isArray(path) || path.length > LIMITS.maxPath) fail('That path is not valid.');
        for (const step of path) if (typeof step !== 'string' && !(typeof step === 'number' && Number.isInteger(step) && step >= 0)) fail('That path is not valid.');
    }

    /** Whitespace before offset `at` on its own line (the indentation), or '' when other text comes first. */
    function lineIndent(text, at) {
        const lineStart = text.lastIndexOf('\n', at - 1) + 1;
        const m = /^[ \t]*/.exec(text.slice(lineStart, at));
        return m ? m[0] : '';
    }

    return { LIMITS, EditError, fail, shorten, splice, eolOf, lineTable, insertAfterLine, removeLines, hasControl, quoted, numberText, booleanText, checkPath, lineIndent };
});
