/* The conversion menu's rules: which conversions a file type offers. Pure, no DOM. Loaded as a classic script
 * (window.UVConvert) and in Node tests through module.exports.
 *   documentItems(ext)  Markdown and plain text conversion of documents (done by the extension host)
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVConvert = factory();
})(typeof self !== 'undefined' ? self : this, function () {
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

    return { DOCUMENT_EXTENSIONS, documentItems };
});
