/* The conversion menu's rules: which conversions a file type offers. Pure, no DOM. Loaded as a classic script
 * (window.UVConvert) and in Node tests through module.exports.
 *   documentItems(ext)  Markdown and plain text conversion of documents (done by the extension host)
 *   options(ext)        target formats for structured text (see structConvert.js)
 *   run(ext, target, text)  converts structured text; the text viewer can call it later */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./structConvert.js'));
    else root.UVConvert = factory(root.UVStructConvert);
})(typeof self !== 'undefined' ? self : this, function (Struct) {
    'use strict';

    /** Keep in step with GROUP in src/convert/documents.ts (a test compares the two). */
    const DOCUMENT_EXTENSIONS = Object.freeze(['pdf', 'docx', 'xlsx', 'xls', 'ods', 'csv', 'tsv', 'pptx', 'epub', 'html', 'htm', 'eml']);

    const documentItems = (ext) => (DOCUMENT_EXTENSIONS.includes(String(ext).toLowerCase())
        ? [
            { action: 'doc', target: 'md', destination: 'save', label: 'Markdown file (.md)...' },
            { action: 'doc', target: 'txt', destination: 'save', label: 'Plain text file (.txt)...' },
            { action: 'doc', target: 'md', destination: 'open', label: 'Open as new Markdown document' },
        ]
        : []);

    /** Files whose viewer offers "Convert to..." for structured data. The text viewer calls options() and run() for the others. */
    const DATA_MENU_EXTENSIONS = Object.freeze(['csv', 'tsv', 'jsonl', 'ndjson', 'json', 'yaml', 'yml', 'toml', 'xml', 'plist']);

    const options = (ext) => Struct.targetsFor(String(ext).toLowerCase());
    const run = (ext, target, text) => Struct.convert(String(ext).toLowerCase(), target, text);

    return { DOCUMENT_EXTENSIONS, DATA_MENU_EXTENSIONS, documentItems, options, run };
});
