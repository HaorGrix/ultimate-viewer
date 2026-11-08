/* Graphviz DOT diagrams for Markdown fenced blocks (```dot and ```graphviz).
 * The layout engine is the vendored @hpcc-js/wasm-graphviz build (libs/graphviz.esm.js, WebAssembly embedded, no network).
 * It is loaded on the first DOT block only. The page needs 'wasm-unsafe-eval' in script-src, nothing else.
 * Loaded in the webview as a classic script (window.UVGraphviz) and in Node tests through module.exports. */
(function (root, factory) {
    const currentScript = typeof document !== 'undefined' && document.currentScript ? document.currentScript.src : '';
    if (typeof module === 'object' && module.exports) module.exports = factory('');
    else root.UVGraphviz = factory(currentScript);
})(typeof self !== 'undefined' ? self : this, function (scriptUrl) {
    'use strict';

    /** A DOT source above this size is refused: the layout runs on the page thread and cannot be interrupted. */
    const MAX_DOT_BYTES = 64 * 1024;
    const LANGUAGES = new Set(['dot', 'graphviz', 'gv']);
    const SAFE_FIGURE_HREF = /^#/;

    function isGraphvizLanguage(name) {
        return LANGUAGES.has(String(name || '').trim().split(/\s+/)[0].toLowerCase());
    }

    /** Hooks that keep Graphviz output inert: links may only point inside the figure, no style can fetch anything. */
    function svgHooks() {
        return {
            uponSanitizeAttribute(node, data) {
                if (data.attrName === 'href' || data.attrName === 'xlink:href') {
                    if (!SAFE_FIGURE_HREF.test(String(data.attrValue).trim())) data.keepAttr = false;
                } else if (data.attrName === 'style') {
                    data.keepAttr = !/url\(|expression\(|@import|\\|javascript:/i.test(data.attrValue);
                    if (data.keepAttr) data.forceKeepAttr = true;
                }
            },
        };
    }

    /** Sanitises the SVG that Graphviz produced. DOT can carry URL, href and image attributes, so this is not optional. */
    function sanitizeSvg(purifier, svg) {
        const hooks = svgHooks();
        Object.entries(hooks).forEach(([entry, fn]) => purifier.addHook(entry, fn));
        try {
            return purifier.sanitize(svg, {
                USE_PROFILES: { svg: true, svgFilters: true },
                FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'foreignObject', 'image'],
                ALLOW_DATA_ATTR: false,
                SANITIZE_NAMED_PROPS: true,
            });
        } finally {
            Object.entries(hooks).forEach(([entry, fn]) => purifier.removeHook(entry, fn));
        }
    }

    /**
     * Creates the DOT renderer.
     * @param {{ moduleUrl?: string, loadModule?: (url: string) => Promise<{ Graphviz: { load: () => Promise<{ dot: (source: string) => string }> } }> }} [options]
     *   `moduleUrl` defaults to libs/graphviz.esm.js next to this script
     * @returns {{ render: (dot: string) => Promise<string> }} render resolves with the (unsanitised) SVG text
     */
    function createGraphviz(options) {
        const opts = options || {};
        const moduleUrl = opts.moduleUrl || (scriptUrl ? scriptUrl.replace(/[^/]*$/, '') + 'libs/graphviz.esm.js' : '');
        const loadModule = opts.loadModule || ((url) => import(url));
        let engine = null;

        function load() {
            if (!engine) {
                engine = loadModule(moduleUrl).then((mod) => mod.Graphviz.load());
                engine.catch(() => { engine = null; });
            }
            return engine;
        }

        return {
            async render(dot) {
                const size = new TextEncoder().encode(dot).length;
                if (size > MAX_DOT_BYTES) throw new Error('The DOT source is ' + Math.round(size / 1024) + ' KB; the limit is ' + MAX_DOT_BYTES / 1024 + ' KB.');
                const graphviz = await load();
                return graphviz.dot(dot);
            },
        };
    }

    const api = { MAX_DOT_BYTES, isGraphvizLanguage, sanitizeSvg, createGraphviz };
    if (scriptUrl) api.shared = createGraphviz();
    return api;
});
