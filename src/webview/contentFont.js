/* Content font for document text (the bundled font covers Bengali; every other script falls through to the system stack).
 *
 * FileGrix ships a subset of Noto Serif Bengali (libs/fonts/) so Bengali conjuncts and vowel signs render the same on
 * every machine, including machines with no Bengali font. contentFont.css declares it as "UV Content Font" with a
 * unicode-range, so the browser uses it for Bengali characters only. This module covers what CSS alone cannot:
 *
 *   - the setting ultimateViewer.contentFont ("notoSerif" or "editor"), applied live;
 *   - documents that name their own fonts inline (Word, ODT, RTF, EPUB, mail, slides, spreadsheet cells): the family is put
 *     in front of the element's own stack, only for elements that hold Bengali text, and taken out again in "editor" mode;
 *   - page images (print and PDF export), which are separate documents: embeddedFontFace() gives the @font-face with the font
 *     inside it as a data: URI, and pageRaster adds it only when the page holds Bengali text.
 *
 * Classic script (window.UVContentFont) and CommonJS for the Node tests of the pure parts. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(root);
    else root.UVContentFont = factory(root);
})(typeof self !== 'undefined' ? self : this, function (root) {
    'use strict';

    const FAMILY = 'UV Content Font';
    const FONT_FILE = 'fonts/NotoSerifBengali-subset.woff2';
    const UNICODE_RANGE = 'U+0980-09FF,U+0964-0965,U+200C-200D,U+25CC';
    const MODES = ['notoSerif', 'editor'];
    const DEFAULT_MODE = 'notoSerif';
    /** Marks an element whose inline font stack this module changed; holds the original stack. */
    const ORIGINAL = 'data-uv-cf-orig';
    /** Text nodes examined per pass, so a huge document cannot freeze the page. */
    const PASS_LIMIT = 20000;
    const BUNDLED_SCRIPT = /[ঀ-৿]/;
    const SKIP = /^(?:SCRIPT|STYLE|TEXTAREA|INPUT|SELECT|CANVAS|SVG|NOSCRIPT)$/i;

    let mode = DEFAULT_MODE;
    let dataUri = null;
    let loading = null;

    /** True when the text holds a Bengali-block character. */
    function needsBundledFont(text) {
        return typeof text === 'string' && BUNDLED_SCRIPT.test(text);
    }

    /** Any value the setting can hold, as a valid mode. */
    function normalizeMode(value) {
        return MODES.includes(value) ? value : DEFAULT_MODE;
    }

    /** A font-family list with the Bengali family in front of it (unchanged when it is already there). */
    function withFamily(stack) {
        const list = String(stack || '').trim();
        if (list.replace(/["']/g, '').startsWith(FAMILY)) return list;
        return list ? '"' + FAMILY + '", ' + list : '"' + FAMILY + '"';
    }

    /** The @font-face rule for a given source (a URL or a data: URI). */
    function fontFaceCss(source) {
        return '@font-face{font-family:"' + FAMILY + '";src:url("' + source + '") format("woff2");font-weight:400 700;font-style:normal;font-display:swap;unicode-range:' + UNICODE_RANGE + ';}';
    }

    function toBase64(bytes) {
        let binary = '';
        const step = 0x8000;
        for (let i = 0; i < bytes.length; i += step) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
        return root.btoa(binary);
    }

    /**
     * The @font-face rule with the font embedded as a data: URI, for a document that must carry its own fonts (exported HTML,
     * page images). Empty in "editor" mode. Read from the extension once and kept.
     * @param {Window} win
     * @returns {Promise<string>}
     */
    async function embeddedFontFace(win) {
        if (mode !== 'notoSerif') return '';
        if (!dataUri) {
            if (!loading) {
                loading = (async () => {
                    const base = win.__uvLibBase;
                    if (!base) throw new Error('The Bengali font location is not known to this page.');
                    const response = await win.fetch(base + FONT_FILE);
                    if (!response.ok) throw new Error('The Bengali font could not be read (' + response.status + ').');
                    dataUri = 'data:font/woff2;base64,' + toBase64(new Uint8Array(await response.arrayBuffer()));
                })().finally(() => { loading = null; });
            }
            await loading;
        }
        return fontFaceCss(dataUri);
    }

    /** Puts the family in front of one element's font stack, or restores the stack. */
    function styleElement(element, view) {
        const marked = element.hasAttribute(ORIGINAL);
        if (mode === 'editor') {
            if (!marked) return;
            const original = element.getAttribute(ORIGINAL);
            if (original) element.style.fontFamily = original; else element.style.removeProperty('font-family');
            element.removeAttribute(ORIGINAL);
            return;
        }
        if (marked) return;
        const computed = view.getComputedStyle(element).fontFamily;
        if (!computed || computed.replace(/["']/g, '').startsWith(FAMILY)) return;
        element.setAttribute(ORIGINAL, element.style.fontFamily || '');
        element.style.fontFamily = withFamily(computed);
    }

    /** Elements under `scope` that hold Bengali text directly. */
    function bundledFontParents(scope) {
        const doc = scope.ownerDocument || scope;
        const parents = new Set();
        const walker = doc.createTreeWalker(scope, 4 /* SHOW_TEXT */);
        let seen = 0;
        for (let node = walker.nextNode(); node && seen < PASS_LIMIT; node = walker.nextNode(), seen += 1) {
            const parent = node.parentElement;
            if (parent && !parents.has(parent) && BUNDLED_SCRIPT.test(node.nodeValue || '') && !SKIP.test(parent.tagName) && !parent.closest('#loader, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]')) parents.add(parent);
        }
        return parents;
    }

    /** Applies the current mode to every element under `scope` that holds Bengali text. */
    function apply(scope) {
        const target = scope || root.document.body;
        const view = (target.ownerDocument || target).defaultView;
        if (mode === 'editor') {
            target.querySelectorAll('[' + ORIGINAL + ']').forEach((element) => styleElement(element, view));
            return;
        }
        bundledFontParents(target).forEach((element) => styleElement(element, view));
    }

    /**
     * Sets the mode and re-applies it to the page. Takes effect at once, no reload.
     * @param {Document} doc
     * @param {string} value
     */
    function setMode(doc, value) {
        mode = normalizeMode(value);
        doc.documentElement.setAttribute('data-uv-content-font', mode);
        apply(doc.body);
    }

    /** Keeps new content up to date: after the page changes, once it is idle, only the added nodes are looked at. */
    function observe(doc) {
        const added = new Set();
        let scheduled = false;
        const run = () => {
            scheduled = false;
            const nodes = Array.from(added);
            added.clear();
            for (const node of nodes) if (node.isConnected) apply(node.nodeType === 1 ? node : node.parentElement || doc.body);
        };
        const observer = new root.MutationObserver((records) => {
            if (mode === 'editor') return;
            for (const record of records) {
                record.addedNodes.forEach((node) => { if (node.nodeType === 1 || (node.nodeType === 3 && BUNDLED_SCRIPT.test(node.nodeValue || ''))) added.add(node); });
                if (record.type === 'characterData' && record.target.parentElement && BUNDLED_SCRIPT.test(record.target.nodeValue || '')) added.add(record.target.parentElement);
            }
            if (added.size && !scheduled) {
                scheduled = true;
                root.setTimeout(run, 50);
            }
        });
        observer.observe(doc.body, { childList: true, subtree: true, characterData: true });
        return observer;
    }

    return { FAMILY, FONT_FILE, UNICODE_RANGE, MODES, needsBundledFont, normalizeMode, withFamily, fontFaceCss, embeddedFontFace, apply, setMode, observe, bundledFontParents };
});
