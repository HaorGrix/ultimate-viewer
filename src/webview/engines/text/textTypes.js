/* Text engine: which file types the code viewer opens, which highlight.js language draws each one, and which checker
 * (if any) validates it. The extension list must equal the selector of the `ultimateViewer.text` editor in package.json and
 * TEXT_ENGINE_EXTENSIONS in src/takeoverRules.ts (test/textEngine.test.ts enforces it).
 * Loaded as a classic script (window.UVTextTypes) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVTextTypes = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const EXTENSIONS = [
        'adoc', 'applescript', 'arff', 'asciidoc', 'ass', 'avsc', 'b64', 'bak', 'bat', 'bazel', 'bib', 'bnf', 'bpmn', 'bsd', 'bzl', 'c',
        'cc', 'cfg', 'cjs', 'cmake', 'coffee', 'conf', 'cpp', 'crontab', 'csh', 'css', 'cts', 'cu', 'cuh', 'def', 'diff', 'dockerfile', 'doctest',
        'dot', 'edgelist', 'ejs', 'entitlements', 'env', 'erb', 'err', 'excalidraw', 'f90', 'fish', 'g4', 'gcode', 'gdb', 'gemspec', 'geojson',
        'gitignore', 'go', 'gql', 'graphql', 'gv', 'gyp', 'h', 'har', 'hbs', 'hpp', 'html', 'http', 'iml', 'ini', 'interp', 'java', 'jinja',
        'dot', 'edgelist', 'ejs', 'entitlements', 'env', 'erb', 'err', 'excalidraw', 'f90', 'fish', 'g4', 'gdb', 'gemspec', 'geojson',
        'gitignore', 'go', 'gql', 'graphql', 'gv', 'gyp', 'h', 'har', 'hbs', 'hpp', 'html', 'http', 'ics', 'iml', 'ini', 'interp', 'java', 'jinja',
        'js', 'jsdoc', 'json', 'json5', 'jsonc', 'jst', 'jsx', 'kt', 'kts', 'lark', 'ld', 'lgpl', 'license', 'lock', 'log', 'lrc', 'lua', 'mako',
        'map', 'mdc', 'mdown', 'mdx', 'mf', 'mjs', 'mobileconfig', 'mod', 'modulemap', 'mplstyle', 'mts', 'n3', 'njs', 'notice', 'nu',
        'openapi', 'opml', 'org', 'orig', 'owl', 'patch', 'pbxproj', 'pdl', 'php', 'pid', 'pl', 'plantuml', 'plist', 'po', 'pot', 'prisma',
        'properties', 'proto', 'ps1', 'ps1xml', 'psd1', 'psm1', 'ptx', 'puml', 'pxd', 'pxi', 'py', 'pyf', 'pyi', 'pyx', 'rb', 'rdf', 'rels', 'renv',
        'rest', 'resx', 'rockspec', 'rs', 'rss', 'rst', 'scss', 'sh', 'sha256', 'smali', 'sql', 'srt', 'strings', 'sub', 'svelte', 'swagger',
        'swift', 'tex', 'textile', 'thrift', 'tmlanguage', 'tmpl', 'toml', 'topojson', 'tpl', 'trace', 'ts', 'tsx', 'ttl', 'ttx', 'txt', 'url',
        'vtt', 'webmanifest', 'wsdl', 'xcconfig', 'xcscheme', 'xib', 'xliff', 'xml', 'xrc', 'xsd', 'xsh', 'xsl', 'xslt', 'yaml', 'yml', 'zsh',
        'adoc', 'applescript', 'arff', 'asciidoc', 'atom', 'avsc', 'b64', 'bak', 'bat', 'bazel', 'bib', 'bnf', 'bpmn', 'bsd', 'bzl', 'c',
        'cc', 'cfg', 'cjs', 'cmake', 'coffee', 'conf', 'cpp', 'crontab', 'csh', 'css', 'cts', 'cu', 'cuh', 'def', 'dockerfile', 'doctest',
        'dot', 'edgelist', 'ejs', 'entitlements', 'env', 'erb', 'excalidraw', 'f90', 'fish', 'g4', 'gcode', 'gdb', 'gemspec', 'geojson',
        'gitignore', 'go', 'gql', 'graphql', 'gv', 'gyp', 'h', 'har', 'hbs', 'hpp', 'ics', 'iml', 'ini', 'interp', 'java', 'jinja',
        'js', 'jsdoc', 'json', 'json5', 'jsonc', 'jst', 'jsx', 'kt', 'kts', 'lark', 'ld', 'lgpl', 'license', 'lock', 'lua', 'mako',
        'map', 'mbox', 'mdc', 'mdown', 'mdx', 'mf', 'mjs', 'mobileconfig', 'mod', 'modulemap', 'mplstyle', 'mts', 'n3', 'njs', 'notice', 'nu',
        'openapi', 'opml', 'org', 'orig', 'owl', 'pbxproj', 'pdl', 'php', 'pid', 'pl', 'plantuml', 'plist', 'po', 'pot', 'prisma',
        'properties', 'proto', 'ps1', 'ps1xml', 'psd1', 'psm1', 'ptx', 'puml', 'pxd', 'pxi', 'py', 'pyf', 'pyi', 'pyx', 'rb', 'rdf', 'rels', 'renv',
        'resx', 'rockspec', 'rs', 'rss', 'rst', 'scss', 'sh', 'sha256', 'smali', 'sql', 'strings', 'svelte', 'swagger',
        'swift', 'tex', 'textile', 'thrift', 'tmlanguage', 'tmpl', 'toml', 'topojson', 'tpl', 'ts', 'tsx', 'ttl', 'ttx', 'txt', 'url',
        'vcf', 'webmanifest', 'wsdl', 'xcconfig', 'xcscheme', 'xib', 'xliff', 'xml', 'xrc', 'xsd', 'xsh', 'xsl', 'xslt', 'yaml', 'yml', 'zsh',
        'rest', 'resx', 'rockspec', 'rs', 'rst', 'scss', 'sh', 'sha256', 'smali', 'sql', 'srt', 'strings', 'sub', 'svelte', 'swagger',
        'swift', 'tex', 'textile', 'thrift', 'tmlanguage', 'tmpl', 'toml', 'topojson', 'tpl', 'trace', 'ts', 'tsx', 'ttl', 'ttx', 'txt',
        'vcf', 'vtt', 'webmanifest', 'wsdl', 'xcconfig', 'xcscheme', 'xib', 'xliff', 'xml', 'xrc', 'xsd', 'xsh', 'xsl', 'xslt', 'yaml', 'yml', 'zsh',
    ];

    /** highlight.js language per group of extensions. Anything not listed is drawn as plain text. */
    const LANGUAGE_GROUPS = {
        json: 'json json5 jsonc geojson topojson har avsc webmanifest excalidraw',
        yaml: 'yaml yml',
        ini: 'toml ini cfg conf gitignore',
        properties: 'properties env mf xcconfig',
        xml: 'xml xsd xsl xslt rdf owl xliff resx opml plist wsdl rss atom bpmn svelte xib xrc xcscheme rels ps1xml mobileconfig entitlements ttx iml tmlanguage',
        xml: 'xml xsd xsl xslt rdf owl xliff resx opml plist wsdl bpmn svelte html xib xrc xcscheme rels ps1xml mobileconfig entitlements ttx iml tmlanguage',
        graphql: 'graphql gql',
        protobuf: 'proto',
        thrift: 'thrift',
        markdown: 'mdx mdc mdown',
        asciidoc: 'adoc asciidoc',
        latex: 'tex bib',
        smali: 'smali',
        typescript: 'ts tsx cts mts',
        javascript: 'js jsx mjs cjs njs jsdoc',
        css: 'css',
        scss: 'scss',
        java: 'java',
        go: 'go mod',
        php: 'php',
        cpp: 'cpp cc h hpp cu cuh ptx',
        c: 'c',
        kotlin: 'kt kts',
        lua: 'lua rockspec',
        perl: 'pl',
        powershell: 'ps1 psd1 psm1',
        bash: 'sh zsh fish csh xsh crontab',
        dos: 'bat',
        sql: 'sql',
        erb: 'erb ejs jst',
        handlebars: 'hbs tpl tmpl',
        django: 'jinja mako',
        cmake: 'cmake',
        dockerfile: 'dockerfile',
        python: 'py pyi pyx pxd pxi pyf bzl bazel gyp',
        ruby: 'rb gemspec',
        rust: 'rs',
        swift: 'swift',
        coffeescript: 'coffee',
        fortran: 'f90',
        applescript: 'applescript',
        bnf: 'bnf',
    };

    /** The checker per group of extensions: 'json', 'jsonc' (comments and trailing commas allowed), 'yaml', 'toml', 'xml' or 'ini'. */
    const VALIDATOR_GROUPS = {
        json: 'json geojson topojson har avsc webmanifest excalidraw',
        jsonc: 'jsonc',
        yaml: 'yaml yml',
        toml: 'toml',
        xml: 'xml xsd xsl xslt rdf owl xliff resx opml plist wsdl bpmn xib xrc xcscheme rels ps1xml mobileconfig entitlements ttx iml',
        ini: 'ini cfg',
    };

    function invert(groups) {
        const map = Object.create(null);
        for (const [value, list] of Object.entries(groups)) for (const ext of list.split(' ')) map[ext] = value;
        return map;
    }

    const LANGUAGE_OF = invert(LANGUAGE_GROUPS);
    const VALIDATOR_OF = invert(VALIDATOR_GROUPS);
    const KNOWN = new Set(EXTENSIONS);

    const isTextType = (ext) => KNOWN.has(String(ext || '').toLowerCase());

    /**
     * The highlight.js language for a file. OpenAPI and Swagger files are JSON or YAML, so the first character decides.
     * @param {string} ext lower case extension
     * @param {string} [head] the start of the text
     * @returns {string} a language name, or 'plaintext'
     */
    function languageFor(ext, head) {
        const e = String(ext || '').toLowerCase();
        if (e === 'openapi' || e === 'swagger' || e === 'lock') {
            const first = String(head || '').trimStart().charAt(0);
            if (first === '{' || first === '[') return 'json';
            return e === 'lock' ? 'plaintext' : 'yaml';
        }
        return LANGUAGE_OF[e] || 'plaintext';
    }

    /** The checker for a file ('json', 'jsonc', 'yaml', 'toml', 'xml', 'ini'), or null. */
    function validatorFor(ext, head) {
        const e = String(ext || '').toLowerCase();
        if (e === 'openapi' || e === 'swagger') {
            const first = String(head || '').trimStart().charAt(0);
            return first === '{' || first === '[' ? 'json' : 'yaml';
        }
        return VALIDATOR_OF[e] || null;
    }

    return { EXTENSIONS, isTextType, languageFor, validatorFor, LANGUAGE_OF, VALIDATOR_OF };
});
