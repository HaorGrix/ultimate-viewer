/* Interface translations. English strings are the keys; a missing translation falls back to English.
 * Loaded in the webview as a classic script (window.UVI18n) and in Node tests via module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVI18n = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const DICTIONARY = {};

    let language = 'en';

    function pick(tag) {
        const base = String(tag || 'en').toLowerCase().split(/[-_]/)[0];
        return DICTIONARY[base] ? base : 'en';
    }

    function setLanguage(tag) {
        language = pick(tag);
        return language;
    }

    function t(key, vars) {
        const table = DICTIONARY[language];
        let text = (table && table[key]) || key;
        if (vars) text = text.replace(/\{(\w+)\}/g, (m, name) => (name in vars ? String(vars[name]) : m));
        return text;
    }

    /** Translates leaf text, title, placeholder and aria-label attributes under `rootEl`. */
    function translateDom(rootEl) {
        if (language === 'en') return;
        const walker = rootEl.ownerDocument.createTreeWalker(rootEl, 1 /* SHOW_ELEMENT */);
        let node = walker.currentNode;
        while (node) {
            const el = node;
            for (const attr of ['title', 'placeholder', 'aria-label']) {
                const value = el.getAttribute(attr);
                if (value && DICTIONARY[language][value]) el.setAttribute(attr, DICTIONARY[language][value]);
            }
            if (el.children.length === 0) {
                const text = (el.textContent || '').trim();
                if (text && DICTIONARY[language][text]) el.textContent = DICTIONARY[language][text];
            }
            node = walker.nextNode();
        }
    }

    return { setLanguage, t, translateDom, pick, languages: ['en', ...Object.keys(DICTIONARY)], DICTIONARY };
});
