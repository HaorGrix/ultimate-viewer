/* Standalone diagram files (.mmd, .mermaid): the whole file is one Mermaid diagram, so it is shown by the Markdown
 * viewer as if it were a Markdown file holding one ```mermaid block. Pure functions, no page access.
 * Loaded as a classic script (window.UVDiagramFile) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVDiagramFile = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const EXTENSIONS = ['mmd', 'mermaid'];

    const isDiagramExtension = (ext) => EXTENSIONS.includes(String(ext || '').toLowerCase());

    /**
     * The file text as Markdown with one Mermaid code block. The fence is longer than any run of backticks inside the
     * text, so a diagram that contains backticks cannot end the block early.
     */
    function asMarkdown(text) {
        let longest = 0;
        for (const run of String(text).match(/`+/g) || []) longest = Math.max(longest, run.length);
        const fence = '`'.repeat(Math.max(3, longest + 1));
        return `${fence}mermaid\n${String(text).replace(/\s+$/, '')}\n${fence}\n`;
    }

    return { EXTENSIONS, isDiagramExtension, asMarkdown };
});
