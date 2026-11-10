/* Tree engine core: the node shape, the builder that enforces node, depth and time limits, JSON paths, and a tolerant JSON
 * reader (JSON, JSON with comments, JSON5, JSON Lines). Nothing here runs code from the file: values are read as text.
 * A node is { t: type, k: key (string or array index), v: preview text, c: children or null, p: parent, d: depth,
 * len: full text length for strings, tr: true when v was cut, hint: extra label, ps: true path text for synthetic nodes }.
 * Pure functions, no DOM. Loaded as a classic script (window.UVTreeCore) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVTreeCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const LIMITS = Object.freeze({
        /** Text over this many characters is not turned into a tree. */
        maxChars: 32000000,
        /** Nodes kept; the rest of the file is left out and the tree says so. */
        maxNodes: 100000,
        /** Nesting deeper than this is shown as one "limit" node. */
        maxDepth: 64,
        /** Longest value preview kept per node. */
        maxPreview: 300,
        /** Time budget for reading, in milliseconds. */
        maxMs: 4000,
    });

    /** Raised when a limit is reached; the tree built so far is kept. */
    class LimitError extends Error {
        constructor(what) { super(what); this.limit = what; }
    }
    /** Raised for text that is not valid in its format. */
    class SyntaxFail extends Error {
        constructor(message, offset) { super(message); this.offset = offset; }
    }

    function createBuilder(limits) {
        const lim = limits || LIMITS;
        const started = Date.now();
        const b = {
            count: 0,
            root: null,
            limits: lim,
            /** Adds a node under `parent` (or as the root). Containers get an empty child list. */
            node(type, key, parent, value) {
                if (++b.count > lim.maxNodes) throw new LimitError('nodes');
                if ((b.count & 1023) === 0 && Date.now() - started > lim.maxMs) throw new LimitError('time');
                const n = { t: type, k: key, v: value === undefined ? '' : value, c: null, p: parent || null, d: parent ? parent.d + 1 : 0 };
                if (type === 'object' || type === 'array') n.c = [];
                if (parent) {
                    if (!parent.c) parent.c = [];
                    parent.c.push(n);
                    if (parent.m) parent.m.set(key, n);
                } else if (!b.root) b.root = n;
                return n;
            },
            /** A leaf holding text; long text is cut for display and its full length is kept. */
            leaf(type, key, parent, text) {
                const full = String(text);
                const n = b.node(type, key, parent, full.length > lim.maxPreview ? full.slice(0, lim.maxPreview) : full);
                n.len = full.length;
                if (full.length > lim.maxPreview) n.tr = true;
                return n;
            },
        };
        return b;
    }

    /** Turns a character offset into a 1-based line and column. */
    function locate(text, offset) {
        let line = 1;
        let last = -1;
        const stop = Math.min(offset, text.length);
        for (let i = text.indexOf('\n'); i >= 0 && i < stop; i = text.indexOf('\n', i + 1)) { line++; last = i; }
        return { line, column: stop - last };
    }

    const ESCAPES = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v', 0: '\0', '"': '"', "'": "'", '\\': '\\', '/': '/', e: '\u001b', ' ': ' ' };

    /** Decodes the escapes of a quoted string body. An unknown escape is kept as written. */
    function decodeEscapes(s) {
        if (s.indexOf('\\') < 0) return s;
        let out = '';
        for (let i = 0; i < s.length; i++) {
            const c = s[i];
            if (c !== '\\' || i + 1 >= s.length) { out += c; continue; }
            const e = s[++i];
            if (e === 'u' || e === 'U' || e === 'x') {
                const size = e === 'u' ? 4 : e === 'U' ? 8 : 2;
                const hex = s.slice(i + 1, i + 1 + size);
                const code = /^[0-9a-fA-F]+$/.test(hex) && hex.length === size ? parseInt(hex, 16) : -1;
                if (code >= 0 && code <= 0x10ffff) { out += String.fromCodePoint(code); i += size; } else out += '\\' + e;
            } else if (e === '\n') {
                while (i + 1 < s.length && /\s/.test(s[i + 1])) i++;
            } else out += Object.prototype.hasOwnProperty.call(ESCAPES, e) ? ESCAPES[e] : '\\' + e;
        }
        return out;
    }

    const IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

    /** The path of a node. Nodes with `ps` carry the true path text of the file; others extend their parent's path. */
    function pathOf(node, style) {
        const parts = [];
        let base = style === 'xml' ? '' : '$';
        for (let n = node; n; n = n.p) {
            if (n.ps !== undefined) { base = n.ps; break; }
            if (n.p === null && style !== 'xml') break;
            parts.push(n);
        }
        let out = base;
        for (let i = parts.length - 1; i >= 0; i--) {
            const n = parts[i];
            if (style === 'xml') {
                if (n.t === 'attribute') out += '/' + n.k;
                else if (n.t === 'text') out += '/text()';
                else {
                    const same = (n.p ? n.p.c : []).filter((s) => s.t === 'element' && s.k === n.k);
                    out += '/' + n.k + (same.length > 1 ? '[' + (same.indexOf(n) + 1) + ']' : '');
                }
            } else if (typeof n.k === 'number') out += '[' + n.k + ']';
            else out += IDENT.test(n.k) ? '.' + n.k : '[' + JSON.stringify(n.k) + ']';
        }
        return out || (style === 'xml' ? '/' : '$');
    }

    /** Sets parent links and depths on a tree built by hand. Iterative, so depth cannot overflow the stack. */
    function relink(rootNode) {
        rootNode.p = null;
        rootNode.d = 0;
        const stack = [rootNode];
        let count = 0;
        while (stack.length) {
            const n = stack.pop();
            count++;
            if (n.c) for (const c of n.c) { c.p = n; c.d = n.d + 1; stack.push(c); }
        }
        return count;
    }

    /** A hand-built node. */
    function make(type, key, value, children) {
        const n = { t: type, k: key, v: value === undefined ? '' : value, c: children || null, p: null, d: 0 };
        if (type === 'object' || type === 'array') n.c = children || [];
        return n;
    }

    // ---- JSON, JSONC, JSON5 -------------------------------------------------------------------------

    const NUM_STRICT = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
    const NUM_JSON5 = /[+-]?(?:0[xX][0-9a-fA-F]+|Infinity|NaN|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/y;
    const WORD = /[A-Za-z_$][A-Za-z0-9_$\u00a0-\uffff]*/y;

    /**
     * Reads one JSON value from `text` and attaches it under `parent`. Mode 'json' is strict, 'jsonc' allows comments and trailing
     * commas, 'json5' also allows single quotes, bare keys, hex numbers, Infinity and NaN. Throws SyntaxFail or LimitError;
     * the nodes made so far stay in the tree.
     * @param {object} [hooks] onString(node, fullText, depth) is called for each string
     */
    function readJson(text, mode, b, parent, key, hooks) {
        const loose = mode !== 'json';
        const json5 = mode === 'json5';
        const n = text.length;
        const maxDepth = b.limits.maxDepth;
        let i = 0;

        const fail = (message) => { throw new SyntaxFail(message, i); };

        function skip() {
            for (;;) {
                const c = text.charCodeAt(i);
                if (c === 32 || c === 9 || c === 10 || c === 13 || c === 0xfeff || c === 0xa0) { i++; continue; }
                if (c === 47) {
                    if (!loose) fail('Comments are not allowed in JSON');
                    const d = text[i + 1];
                    if (d === '/') { const e = text.indexOf('\n', i); i = e < 0 ? n : e + 1; continue; }
                    if (d === '*') { const e = text.indexOf('*/', i + 2); if (e < 0) fail('A comment is not closed'); i = e + 2; continue; }
                    fail('Unexpected "/"');
                }
                return;
            }
        }

        function quoted() {
            const q = text[i];
            const start = ++i;
            let hasEscape = false;
            for (;;) {
                if (i >= n) fail('A string is not closed');
                const c = text[i];
                if (c === q) break;
                if (c === '\\') { hasEscape = true; i += 2; continue; }
                if (c === '\n' && !json5) fail('A string contains a line break');
                i++;
            }
            const body = text.slice(start, i);
            i++;
            return hasEscape ? decodeEscapes(body) : body;
        }

        function skipBalanced() {
            let depth = 0;
            while (i < n) {
                const c = text[i];
                if (c === '"' || c === "'") { quoted(); continue; }
                if (c === '{' || c === '[') depth++;
                else if (c === '}' || c === ']') { depth--; if (depth === 0) { i++; return; } }
                i++;
            }
            fail('Unexpected end of text');
        }

        function number(parentNode, k) {
            const re = json5 ? NUM_JSON5 : NUM_STRICT;
            re.lastIndex = i;
            const m = re.exec(text);
            if (!m) fail('Unexpected character "' + text[i] + '"');
            i += m[0].length;
            return b.node('number', k, parentNode, m[0]);
        }

        function value(parentNode, k, depth) {
            skip();
            if (i >= n) fail('Unexpected end of text');
            const c = text[i];
            if (c === '{' || c === '[') {
                if (depth > maxDepth) {
                    const lim = b.node('limit', k, parentNode, 'nested deeper than ' + maxDepth + ' levels, not shown');
                    skipBalanced();
                    return lim;
                }
                return c === '{' ? object(parentNode, k, depth) : array(parentNode, k, depth);
            }
            if (c === '"' || (c === "'" && json5)) {
                const s = quoted();
                const node = b.leaf('string', k, parentNode, s);
                if (hooks && hooks.onString) hooks.onString(node, s, depth);
                return node;
            }
            if (c === 't' && text.startsWith('true', i)) { i += 4; return b.node('boolean', k, parentNode, 'true'); }
            if (c === 'f' && text.startsWith('false', i)) { i += 5; return b.node('boolean', k, parentNode, 'false'); }
            if (c === 'n' && text.startsWith('null', i)) { i += 4; return b.node('null', k, parentNode, 'null'); }
            return number(parentNode, k);
        }

        function object(parentNode, k, depth) {
            const node = b.node('object', k, parentNode);
            i++;
            for (;;) {
                skip();
                if (i >= n) fail('An object is not closed');
                if (text[i] === '}') { i++; return node; }
                let name;
                if (text[i] === '"' || (text[i] === "'" && json5)) name = quoted();
                else if (json5) {
                    WORD.lastIndex = i;
                    const m = WORD.exec(text);
                    if (!m) fail('Expected a property name');
                    name = m[0];
                    i += name.length;
                } else fail('Expected a property name in double quotes');
                skip();
                if (text[i] !== ':') fail('Expected ":" after a property name');
                i++;
                value(node, name, depth + 1);
                skip();
                if (text[i] === ',') {
                    i++;
                    if (!loose) { skip(); if (text[i] === '}') fail('A trailing comma is not allowed in JSON'); }
                } else if (text[i] !== '}') fail(i >= n ? 'An object is not closed' : 'Expected "," or "}"');
            }
        }

        function array(parentNode, k, depth) {
            const node = b.node('array', k, parentNode);
            i++;
            for (;;) {
                skip();
                if (i >= n) fail('An array is not closed');
                if (text[i] === ']') { i++; return node; }
                value(node, node.c.length, depth + 1);
                skip();
                if (text[i] === ',') {
                    i++;
                    if (!loose) { skip(); if (text[i] === ']') fail('A trailing comma is not allowed in JSON'); }
                } else if (text[i] !== ']') fail(i >= n ? 'An array is not closed' : 'Expected "," or "]"');
            }
        }

        const node = value(parent, key, 0);
        skip();
        if (i < n) fail('Unexpected content after the value');
        return node;
    }

    /** JSON Lines: one tree per non-empty line, held in a root array. A bad line becomes an error node and reading continues. */
    function readJsonLines(text, b, hooks) {
        const root = b.node('array', null, null);
        const lines = text.split(/\r\n|\n|\r/);
        let firstError = null;
        for (let ln = 0; ln < lines.length; ln++) {
            if (lines[ln].trim() === '') continue;
            const index = root.c.length;
            try {
                const node = readJson(lines[ln], 'json', b, root, index, hooks);
                node.hint = 'line ' + (ln + 1);
            } catch (error) {
                if (!(error instanceof SyntaxFail)) throw error;
                while (root.c.length > index) root.c.pop();
                const bad = b.node('error', index, root, error.message + ' (column ' + (error.offset + 1) + ')');
                bad.hint = 'line ' + (ln + 1);
                if (!firstError) firstError = { message: error.message, line: ln + 1, column: error.offset + 1 };
            }
        }
        return firstError;
    }

    return { LIMITS, LimitError, SyntaxFail, createBuilder, locate, decodeEscapes, pathOf, relink, make, readJson, readJsonLines };
});
