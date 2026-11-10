/* Code and config converters, part 1: limits, errors, the list of file types, and reading a file as text.
 * Dependencies are looked up when used (the scripts load in any order): the text engine's codec and type table.
 * Classic script (window.UVCodeCore) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(() => ({ codec: require('../text/textCodec.js'), types: require('../text/textTypes.js') }));
    else root.UVCodeCore = factory(() => ({ codec: root.UVTextCodec, types: root.UVTextTypes }));
})(typeof self !== 'undefined' ? self : this, function (deps) {
    'use strict';

    const MIB = 1024 * 1024;
    const LIMITS = Object.freeze({ inputBytes: 16 * MIB, highlightChars: 2 * MIB, outputBytes: 64 * MIB, rows: 200000, columns: 200, depth: 200, nodes: 5000000 });

    class CodeError extends Error { constructor(code, message) { super(message); this.name = 'CodeError'; this.code = code; } }
    const fail = (message, code) => { throw new CodeError(code || 'invalid', message); };

    /** Types the text engine opens that already convert elsewhere (structured data, documents, logs), or that other groups own. */
    const EXCLUDED = Object.freeze(['json', 'yaml', 'yml', 'toml', 'xml', 'plist', 'csv', 'tsv', 'md', 'html', 'txt', 'log', 'b64']);
    /** Feed types the text engine does not list but the summaries read. */
    const EXTRA = Object.freeze(['rss', 'atom']);

    function parts() {
        const d = deps();
        if (!d.codec || !d.types) fail('Part of the converter did not load. Reload the window and try again.', 'internal');
        return d;
    }

    /** True for a type that gets the code listing and text encoding conversions. */
    function isCodeType(ext) {
        const e = String(ext || '').toLowerCase();
        if (EXCLUDED.includes(e)) return false;
        return EXTRA.includes(e) || parts().types.isTextType(e);
    }

    /** The highlight.js language name for a type; the head decides for OpenAPI and lock files. */
    const languageOf = (ext, head) => parts().types.languageFor(ext, head);

    /** Reads bytes as text. Returns { text (line breaks as \n), lossy }. Refuses binary content and unsupported encodings. */
    function readText(bytes) {
        if (!(bytes instanceof Uint8Array) || bytes.length === 0) fail('The file is empty.', 'invalid');
        if (bytes.length > LIMITS.inputBytes) fail('The file is larger than the conversion limit.', 'too-large');
        const { codec } = parts();
        const info = codec.detect(bytes);
        if (info.kind === 'binary') fail('This file has binary content, so it is not converted as text.', 'binary');
        if (info.kind !== 'text') fail(info.note || 'This text encoding is not supported.', 'unsupported');
        return { text: codec.splitBreaks(codec.decode(bytes, info)).text, lossy: info.lossy };
    }

    // eslint-disable-next-line no-control-regex -- control characters are exactly what is being removed
    const cleanCell = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
    const encode = (s) => new TextEncoder().encode(s);

    function checkOutput(data) {
        if (data.length > LIMITS.outputBytes) fail('The result is larger than the conversion limit.', 'too-large');
        return data;
    }

    return { LIMITS, CodeError, fail, EXCLUDED, EXTRA, isCodeType, languageOf, readText, cleanCell, encode, checkOutput };
});
