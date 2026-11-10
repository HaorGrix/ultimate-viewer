/* HTML preview rules: how a page is made safe before it is drawn in a sandboxed frame. The page is sanitised with the
 * bundled DOMPurify (no scripts, frames, forms, plug-ins, links to other files or addresses outside the file), then wrapped
 * in a document whose own policy forbids every network request. Loaded as a classic script (window.UVHtmlCore) and in Node. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVHtmlCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** Pages over this many characters are shown as source only. */
    const MAX_PREVIEW_CHARS = 2000000;
    /** Source view draws at most this many characters. */
    const MAX_SOURCE_CHARS = 1000000;

    /** Only same-page anchors and small inline images may carry an address. Everything else loses the attribute. */
    const ALLOWED_URI = /^(?:#|data:image\/(?:png|gif|jpe?g|webp|bmp);base64,)/i;

    const POLICY = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src 'none'; connect-src 'none'; form-action 'none'; base-uri 'none'";

    const PURIFY_OPTIONS = {
        ALLOWED_URI_REGEXP: ALLOWED_URI,
        FORBID_TAGS: ['script', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'form', 'input', 'button', 'textarea', 'select', 'option', 'link', 'meta', 'base', 'audio', 'video', 'source', 'track', 'portal', 'dialog'],
        FORBID_ATTR: ['srcset', 'ping', 'formaction', 'action', 'background', 'poster'],
        FORCE_BODY: true,
        WHOLE_DOCUMENT: false,
        ALLOW_DATA_ATTR: false,
        ALLOW_UNKNOWN_PROTOCOLS: false,
    };

    /**
     * @param {{ sanitize: Function }} purify the bundled DOMPurify
     * @param {string} text the page source
     * @returns {{ doc: string, removed: number }} the document for the frame's srcdoc, and how many elements or attributes were removed
     */
    function buildPreview(purify, text) {
        const clean = purify.sanitize(text, PURIFY_OPTIONS);
        const removed = Array.isArray(purify.removed) ? purify.removed.length : 0;
        return {
            doc: '<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' + POLICY + '"><meta name="color-scheme" content="light dark"></head><body>' + clean + '</body></html>',
            removed,
        };
    }

    return { MAX_PREVIEW_CHARS, MAX_SOURCE_CHARS, ALLOWED_URI, POLICY, PURIFY_OPTIONS, buildPreview };
});
