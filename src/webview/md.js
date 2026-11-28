/* Markdown rendering: GitHub-style heading ids plus HTML sanitisation.
 * Loaded in the webview as a classic script (exposes window.UVMarkdown) and in
 * Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.UVMarkdown = factory();
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** GitHub-compatible slug: lowercase, drop punctuation, spaces to hyphens. */
    function slugify(text) {
        return String(text)
            .trim()
            .toLowerCase()
            .replace(/<[^>]*>/g, '')
            .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '')
            .replace(/\s/g, '-');
    }

    const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };

    function decodeEntities(text) {
        return text.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, function (match, dec, hex, name) {
            if (name) return Object.prototype.hasOwnProperty.call(ENTITIES, name.toLowerCase()) ? ENTITIES[name.toLowerCase()] : match;
            const code = dec ? parseInt(dec, 10) : parseInt(hex, 16);
            return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
        });
    }

    /** The visible text of inline Markdown tokens: what GitHub slugs, not the raw source (links, emphasis and code lose their markup). */
    function inlineText(tokens) {
        let out = '';
        for (const token of tokens || []) {
            switch (token.type) {
                case 'text': out += token.tokens ? inlineText(token.tokens) : decodeEntities(token.text || ''); break;
                case 'escape': case 'codespan': out += decodeEntities(token.text || ''); break;
                case 'image': case 'html': break;
                case 'br': out += ' '; break;
                default: out += token.tokens ? inlineText(token.tokens) : decodeEntities(token.text || '');
            }
        }
        return out;
    }

    /** The text to slug for a heading token. */
    function headingText(token) {
        return token.tokens ? inlineText(token.tokens) : token.text;
    }

    /** Returns a function that yields unique ids, adding -1, -2 ... to repeats. */
    function createSlugger() {
        const seen = new Map();
        return function unique(text) {
            const base = slugify(text);
            const count = seen.get(base);
            if (count === undefined) {
                seen.set(base, 0);
                return base;
            }
            let n = count + 1;
            let candidate = base + '-' + n;
            while (seen.has(candidate)) {
                n += 1;
                candidate = base + '-' + n;
            }
            seen.set(base, n);
            seen.set(candidate, 0);
            return candidate;
        };
    }

    const SANITIZE_OPTIONS = {
        USE_PROFILES: { html: true },
        FORBID_TAGS: ['style', 'form', 'input', 'button', 'textarea', 'select', 'iframe', 'object', 'embed'],
        FORBID_ATTR: ['style'],
        ADD_ATTR: ['id'],
        ALLOW_DATA_ATTR: false,
        // Prefixes ids with "user-content-" so a heading named "title" cannot clobber document.title.
        SANITIZE_NAMED_PROPS: true,
    };

    /**
     * @param {{ Marked: new (...a: any[]) => any }} markedLib   the marked module / global
     * @param {{ sanitize: (html: string, cfg: object) => string }} purifier  DOMPurify instance
     * @returns {(markdown: string) => string} renderer producing safe HTML
     */
    function createRenderer(markedLib, purifier) {
        return function render(markdown) {
            const slug = createSlugger();
            const instance = new markedLib.Marked({
                gfm: true,
                renderer: {
                    heading(token) {
                        const inner = this.parser.parseInline(token.tokens);
                        const id = slug(headingText(token));
                        return '<h' + token.depth + ' id="' + id + '">' + inner + '</h' + token.depth + '>\n';
                    },
                },
            });
            return purifier.sanitize(instance.parse(markdown), SANITIZE_OPTIONS);
        };
    }

    const ID_PREFIX = 'user-content-';

    /** The ids a "#fragment" link may mean, in the order they are tried: as written, then in lower case. */
    function wantedIds(fragment) {
        let name = fragment;
        try { name = decodeURIComponent(fragment); } catch { /* keep raw fragment */ }
        return [ID_PREFIX + name, ID_PREFIX + name.toLowerCase()];
    }

    /** Finds the element a "#fragment" link points at inside `container`. */
    function findAnchorTarget(container, fragment) {
        const wanted = wantedIds(fragment);
        const nodes = container.querySelectorAll('[id]');
        for (const want of wanted) {
            for (const node of nodes) {
                if (node.id === want) return node;
            }
        }
        return null;
    }

    /**
     * Finds many anchor targets in one pass: the elements with an id are listed once, so looking up every heading of a long
     * document no longer searches the whole page again for each one. Same answers as findAnchorTarget (the first element with the id wins).
     */
    function anchorIndex(container) {
        const byId = new Map();
        for (const node of container.querySelectorAll('[id]')) if (!byId.has(node.id)) byId.set(node.id, node);
        return (fragment) => {
            for (const want of wantedIds(fragment)) {
                const node = byId.get(want);
                if (node) return node;
            }
            return null;
        };
    }

    /** Makes in-page "#heading" links scroll to their heading inside `container`. */
    function bindAnchorLinks(container) {
        container.addEventListener('click', function (event) {
            const link = event.target && event.target.closest ? event.target.closest('a[href^="#"]') : null;
            if (!link) return;
            event.preventDefault();
            const fragment = link.getAttribute('href').slice(1);
            const target = fragment ? findAnchorTarget(container, fragment) : null;
            if (target) target.scrollIntoView({ block: 'start' });
        });
    }

    /**
     * Creates the rich renderer (highlighting, maths, diagrams, table of contents data). It lives in mdRich.js,
     * which must be loaded before this is called; see that file for the options and the returned API.
     * @param {object} libs { marked, DOMPurify, hljs, katex, mermaid }
     * @param {object} [deps] { openLink }
     */
    function createRichRenderer(libs, deps) {
        const rich = typeof module === 'object' && module.exports ? require('./mdRich.js') : self.UVMarkdownRich;
        return rich.createRichRenderer(libs, deps);
    }

    return { slugify, headingText, createSlugger, createRenderer, createRichRenderer, findAnchorTarget, anchorIndex, bindAnchorLinks, ID_PREFIX, SANITIZE_OPTIONS };
});
