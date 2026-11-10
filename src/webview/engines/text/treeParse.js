/* Tree engine entry point: decides which tree view a file gets (kindFor) and turns its text into one (parseTree), within the limits
 * of treeCore.js. parseTree never throws: a file that cannot be read in full returns the tree built so far plus a problem message.
 * Pure functions, no DOM. Loaded as a classic script (window.UVTreeParse) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./treeCore.js'), require('./treeFormats.js'), require('./treeSpecial.js'), require('./treeKeyValue.js'));
    else root.UVTreeParse = factory(root.UVTreeCore, root.UVTreeFormats, root.UVTreeSpecial, root.UVTreeKeyValue);
})(typeof self !== 'undefined' ? self : this, function (Core, Formats, Special, KeyValue) {
    'use strict';

    const EXT_KIND = {
        json: 'json', jsonc: 'jsonc', json5: 'json5', jsonl: 'jsonl', yaml: 'yaml', yml: 'yaml', toml: 'toml', xml: 'xml', ini: 'ini', plist: 'plist',
        geojson: 'json', topojson: 'json', map: 'json', lock: null,
        xsd: 'xml', xsl: 'xml', xslt: 'xml', rdf: 'xml', owl: 'xml', xliff: 'xml', resx: 'xml', opml: 'xml', wsdl: 'xml', bpmn: 'xml',
        env: 'env', properties: 'properties', har: 'json',
        csproj: 'xml', vcxproj: 'xml', fsproj: 'xml', vbproj: 'xml', props: 'xml', targets: 'xml', xaml: 'xml', axaml: 'xml', tmx: 'xml', dtsx: 'xml', sdf: 'xml',
        lottie: 'json', babylon: 'json',
        tsbuildinfo: 'json',
    };
    const NPM_LOCKS = new Set(['package-lock.json', 'npm-shrinkwrap.json']);

    /**
     * Which tree view a file gets.
     * @param {string} name file name
     * @param {string} ext lower case extension without the dot
     * @returns {{kind: string, special: string}|null} kind is the reader ('json', 'jsonc', 'json5', 'jsonl', 'yaml', 'toml', 'xml', 'ini', 'plist', 'env', 'properties'),
     *   special is '' or 'sourcemap', 'npm', 'pnpm', 'yarn', 'geojson', 'topojson'
     */
    function kindFor(name, ext) {
        const file = String(name || '').toLowerCase().split(/[\\/]/).pop();
        const e = String(ext || '').toLowerCase();
        if (NPM_LOCKS.has(file)) return { kind: 'json', special: 'npm' };
        if (file === 'pnpm-lock.yaml') return { kind: 'yaml', special: 'pnpm' };
        if (file === 'yarn.lock') return { kind: 'yarn', special: 'yarn' };
        if (e === 'map') return { kind: 'json', special: 'sourcemap' };
        if (e === 'geojson' || e === 'topojson') return { kind: 'json', special: e };
        const kind = Object.prototype.hasOwnProperty.call(EXT_KIND, e) ? EXT_KIND[e] : null;
        return kind ? { kind, special: '' } : null;
    }

    function problemOf(error, text) {
        if (error instanceof Core.LimitError) return { limit: error.limit, message: error.limit === 'time' ? 'Reading took too long' : 'Too many nodes' };
        const at = Core.locate(text, error.offset || 0);
        const lineInMessage = /^Line \d+:/.test(error.message);
        return { message: error.message, line: lineInMessage ? Number(/^Line (\d+)/.exec(error.message)[1]) : at.line, column: lineInMessage ? 1 : at.column };
    }

    /**
     * Reads text into a tree.
     * @param {string} text file text
     * @param {{kind: string, special: string}} info from kindFor
     * @returns {{root: object|null, style: string, count: number, problem: object|null, limit: string, tooLarge: boolean, label: string}}
     */
    function parseTree(text, info, limits) {
        const lim = limits || Core.LIMITS;
        const result = { root: null, style: 'json', count: 0, problem: null, limit: '', tooLarge: false, label: '' };
        if (text.length > lim.maxChars) { result.tooLarge = true; return result; }
        const b = Core.createBuilder(lim);
        let problem = null;
        const hooks = {
            onString: (node, full, depth) => { if (depth === 1 && node.k === 'mappings') node.stats = Special.countMappings(full); },
        };
        try {
            switch (info.kind) {
                case 'json': case 'jsonc': case 'json5': Core.readJson(text, info.kind, b, null, null, hooks); break;
                case 'jsonl': problem = Core.readJsonLines(text, b, hooks); break;
                case 'yaml': Formats.readYaml(text, b); break;
                case 'toml': Formats.readToml(text, b); break;
                case 'ini': problem = Formats.readIni(text, b); break;
                case 'env': case 'properties': problem = KeyValue.readKeyValue(text, info.kind, b); break;
                case 'xml': problem = Formats.readXml(text, b); result.style = 'xml'; break;
                case 'plist': {
                    const r = Formats.readPlist(text, b);
                    if (r === false) { problem = Formats.readXml(text, b); result.style = 'xml'; } else problem = r;
                    break;
                }
                case 'yarn': {
                    const root = Special.yarnLock(text, b);
                    if (root) { result.root = root; result.count = root.c.reduce((n, c) => n + (c.c ? c.c.length : 0), 0); result.label = root.v; result.style = 'json'; return result; }
                    break;
                }
                default: break;
            }
        } catch (error) {
            if (!(error instanceof Core.SyntaxFail) && !(error instanceof Core.LimitError)) throw error;
            problem = error;
        }
        if (problem instanceof Error) result.problem = problemOf(problem, text);
        else if (problem) result.problem = problem;
        if (result.problem && result.problem.limit) result.limit = result.problem.limit;
        result.root = b.root;
        result.count = b.count;
        if (!result.root) return result;
        if (info.special === 'sourcemap') {
            const mapped = Special.sourceMap(result.root);
            if (mapped) { result.root = mapped; result.label = 'Source map'; }
        } else if (info.special === 'npm' && !result.problem) {
            const locked = Special.npmLock(result.root, lim.maxDepth);
            if (locked) { result.root = locked; result.label = locked.v; }
        } else if (info.special === 'pnpm' && !result.problem) {
            const locked = Special.pnpmLock(result.root);
            if (locked) { result.root = locked; result.label = locked.v; }
        } else if (info.special === 'geojson' || info.special === 'topojson') Special.geoHints(result.root);
        return result;
    }

    return { kindFor, parseTree };
});
