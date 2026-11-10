/* SVG source editor logic: size limits and a scan that tells the person what the file contains that the preview will not run
 * (scripts, event handlers, links to other files, embedded HTML). The scan only reads the text; nothing is executed or fetched.
 * Loaded as a classic script (window.UVSvgEdit) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVSvgEdit = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** Largest SVG opened for editing; larger files stay in the plain image viewer. */
    const MAX_CHARS = 3000000;

    const count = (text, re) => {
        const m = text.match(re);
        return m ? m.length : 0;
    };

    /** Counts the parts of an SVG that the preview deliberately does not run or load. */
    function inspect(text) {
        const s = String(text);
        return {
            scripts: count(s, /<script[\s>]/gi),
            handlers: count(s, /\son[a-z]{3,20}\s*=/gi),
            external: count(s, /(?:xlink:)?href\s*=\s*["']\s*(?!#|data:)[^"'\s][^"']*/gi),
            foreign: count(s, /<foreignObject[\s>]/gi),
        };
    }

    /** English sentences for the scan result (empty when nothing needs saying). */
    function notes(found) {
        const out = [];
        if (found.scripts) out.push('The file has ' + found.scripts + ' script element(s). The preview never runs them.');
        if (found.handlers) out.push('The file has ' + found.handlers + ' event handler attribute(s). The preview never runs them.');
        if (found.external) out.push('The file links to ' + found.external + ' other file(s) or address(es). The preview does not load them.');
        if (found.foreign) out.push('The file has ' + found.foreign + ' embedded HTML block(s) (foreignObject). The preview does not draw them.');
        return out;
    }

    /** True when the text can plausibly be an SVG document. */
    const looksLikeSvg = (text) => /<svg[\s>]/i.test(String(text).slice(0, 200000));

    return { MAX_CHARS, inspect, notes, looksLikeSvg };
});
