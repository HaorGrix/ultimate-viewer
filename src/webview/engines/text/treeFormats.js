/* Tree engine readers for YAML, TOML, XML, property lists (XML) and INI. Each reader builds nodes through a builder from
 * treeCore.js, never runs anything from the file, and stops with a LimitError or SyntaxFail that keeps the tree built so far.
 * YAML is a practical reader of block and flow collections, quoted and block scalars, anchors and aliases; it does not
 * resolve aliases or merge keys, does not read complex "? " keys, and does not decode tags.
 * Pure functions, no DOM. Loaded as a classic script (window.UVTreeFormats) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./treeCore.js'));
    else root.UVTreeFormats = factory(root.UVTreeCore);
})(typeof self !== 'undefined' ? self : this, function (Core) {
    'use strict';

    const { SyntaxFail, decodeEscapes } = Core;

    // ---- YAML ---------------------------------------------------------------------------------------

    const YAML_INT = /^[-+]?(?:0|[1-9][\d_]*)$|^0x[0-9a-fA-F_]+$|^0o[0-7_]+$/;
    const YAML_FLOAT = /^[-+]?(?:\d[\d_]*\.\d*|\.\d+|\d[\d_]*)(?:[eE][-+]?\d+)?$|^[-+]?\.(?:inf|Inf|INF)$|^\.(?:nan|NaN|NAN)$/;

    /** Cuts a trailing comment: a "#" that starts the text or follows a space, outside quotes. */
    function stripComment(s) {
        let quote = '';
        for (let i = 0; i < s.length; i++) {
            const c = s[i];
            if (quote) {
                if (c === '\\' && quote === '"') i++;
                else if (c === quote) { if (quote === "'" && s[i + 1] === "'") i++; else quote = ''; }
            } else if ((c === '"' || c === "'") && (i === 0 || /[\s:,[{-]/.test(s[i - 1]))) quote = c;
            else if (c === '#' && (i === 0 || /\s/.test(s[i - 1]))) return s.slice(0, i).trimEnd();
        }
        return s.trimEnd();
    }

    /** Finds the ":" that ends a mapping key (followed by a space or the end), outside quotes and brackets. -1 when none. */
    function keyColon(s) {
        let quote = '';
        let depth = 0;
        for (let i = 0; i < s.length; i++) {
            const c = s[i];
            if (quote) {
                if (c === '\\' && quote === '"') i++;
                else if (c === quote) quote = '';
            } else if ((c === '"' || c === "'") && (i === 0 || /[\s[{,]/.test(s[i - 1]))) quote = c;
            else if (c === '[' || c === '{') { if (i === 0) depth++; } else if ((c === ']' || c === '}') && depth > 0) depth--;
            else if (c === ':' && depth === 0 && (i + 1 === s.length || s[i + 1] === ' ' || s[i + 1] === '\t')) return i;
        }
        return -1;
    }

    function unquote(s) {
        if (s.length >= 2 && s[0] === '"' && s[s.length - 1] === '"') return decodeEscapes(s.slice(1, -1));
        if (s.length >= 2 && s[0] === "'" && s[s.length - 1] === "'") return s.slice(1, -1).replace(/''/g, "'");
        return s;
    }

    /** Type and text of a YAML scalar (core schema: only true/false, null, numbers and strings). */
    function yamlScalar(s) {
        if (s.length >= 1 && (s[0] === '"' || s[0] === "'")) return { t: 'string', v: unquote(s) };
        if (s === '' || s === '~' || /^(?:null|Null|NULL)$/.test(s)) return { t: 'null', v: s === '' ? 'null' : s };
        if (/^(?:true|True|TRUE|false|False|FALSE)$/.test(s)) return { t: 'boolean', v: s.toLowerCase() };
        if (YAML_INT.test(s) || YAML_FLOAT.test(s)) return { t: 'number', v: s };
        if (s[0] === '*') return { t: 'string', v: s, alias: true };
        return { t: 'string', v: s };
    }

    /** Splits leading anchor (&a) and tag (!t) markers from a value. */
    function splitMarkers(v) {
        let anchor = '';
        let rest = v;
        for (;;) {
            const m = /^([&!][^\s]*)\s*/.exec(rest);
            if (!m) break;
            if (m[1][0] === '&') anchor = m[1];
            rest = rest.slice(m[0].length);
        }
        return { anchor, rest };
    }

    function readYaml(text, b) {
        const maxDepth = b.limits.maxDepth;
        const all = text.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/);

        // Split into documents on "---" lines.
        const docs = [];
        let cur = [];
        let sawMarker = false;
        all.forEach((line, idx) => {
            if (/^---(?:\s|$)/.test(line)) {
                if (cur.some((l) => l.line.trim() !== '' && !/^\s*#/.test(l.line))) docs.push(cur);
                cur = [];
                sawMarker = true;
                const rest = line.slice(3).trim();
                if (rest && !rest.startsWith('#')) cur.push({ line: rest, no: idx + 1 });
            } else if (/^\.\.\.\s*$/.test(line)) {
                if (cur.some((l) => l.line.trim() !== '' && !/^\s*#/.test(l.line))) docs.push(cur);
                cur = [];
            } else if (!/^%/.test(line) || sawMarker) cur.push({ line, no: idx + 1 });
        });
        if (cur.some((l) => l.line.trim() !== '' && !/^\s*#/.test(l.line))) docs.push(cur);

        const container = docs.length > 1 ? b.node('array', null, null) : null;
        if (docs.length === 0) { b.node('null', null, null, 'empty document'); return; }
        docs.forEach((lines, di) => readDocument(lines, container, di));

        function readDocument(lines, parent, docIndex) {
            const recs = [];
            lines.forEach((l, idx) => {
                const body = l.line.replace(/^ */, '');
                if (body === '' || body[0] === '#') return;
                if (/^\t/.test(l.line.replace(/^ */, ''))) throw new SyntaxFail('Line ' + l.no + ': tabs cannot indent YAML', 0);
                recs.push({ ind: l.line.length - body.length, s: body, no: l.no, at: idx });
            });
            let pos = 0;
            const failAt = (rec, message) => { throw new SyntaxFail('Line ' + rec.no + ': ' + message, 0); };

            const isSeq = (s) => s === '-' || s.startsWith('- ');

            function blockScalar(rec, headerRest, parentIndent, parentNode, key) {
                let end = rec.at + 1;
                const bodyLines = [];
                let indent = -1;
                while (end < lines.length) {
                    const line = lines[end].line;
                    if (line.trim() === '') { bodyLines.push(''); end++; continue; }
                    const ind = line.length - line.replace(/^ */, '').length;
                    if (ind <= parentIndent) break;
                    if (indent < 0) indent = ind;
                    bodyLines.push(line.slice(Math.min(indent, ind)));
                    end++;
                }
                while (bodyLines.length && bodyLines[bodyLines.length - 1] === '') bodyLines.pop();
                while (pos < recs.length && recs[pos].at < end) pos++;
                const folded = headerRest[0] === '>';
                const textValue = folded ? bodyLines.join('\n').replace(/([^\n])\n(?=[^\n ])/g, '$1 ') : bodyLines.join('\n');
                return b.leaf('string', key, parentNode, textValue);
            }

            function addScalar(s, parentNode, key, anchor) {
                const r = yamlScalar(s);
                const node = r.t === 'string' ? b.leaf('string', key, parentNode, r.v) : b.node(r.t, key, parentNode, r.v);
                if (r.alias) node.hint = 'alias';
                else if (anchor) node.hint = anchor;
                return node;
            }

            /** Flow collection text starting at s[i]; returns the node and the next index. */
            function flow(s, start, parentNode, key, depth) {
                let i = start;
                const skipWs = () => { while (i < s.length && /\s/.test(s[i])) i++; };
                function item(inMap) {
                    skipWs();
                    if (i >= s.length) throw new SyntaxFail('A flow collection is not closed', 0);
                    const c = s[i];
                    if (c === '[' || c === '{') throw new SyntaxFail('A flow collection used as a key is not supported', 0);
                    if (c === '"' || c === "'") {
                        const q = c;
                        let j = i + 1;
                        while (j < s.length && s[j] !== q) { if (q === '"' && s[j] === '\\') j++; else if (q === "'" && s[j] === "'" && s[j + 1] === "'") j++; j++; }
                        const raw = s.slice(i, j + 1);
                        i = j + 1;
                        return raw;
                    }
                    let j = i;
                    while (j < s.length && !(s[j] === ',' || s[j] === ']' || s[j] === '}' || (inMap && s[j] === ':' && (s[j + 1] === ' ' || j + 1 === s.length)))) j++;
                    const raw = s.slice(i, j).trim();
                    i = j;
                    return raw;
                }
                const open = s[i];
                if (depth > maxDepth) {
                    const lim = b.node('limit', key, parentNode, 'nested deeper than ' + maxDepth + ' levels, not shown');
                    let level = 0;
                    for (; i < s.length; i++) { if (s[i] === '[' || s[i] === '{') level++; else if (s[i] === ']' || s[i] === '}') { level--; if (level === 0) { i++; break; } } }
                    return { node: lim, next: i };
                }
                const node = b.node(open === '[' ? 'array' : 'object', key, parentNode);
                i++;
                for (;;) {
                    skipWs();
                    if (i >= s.length) throw new SyntaxFail('A flow collection is not closed', 0);
                    if (s[i] === (open === '[' ? ']' : '}')) { i++; return { node, next: i }; }
                    if (s[i] === ',') { i++; continue; }
                    if (open === '[') {
                        if (s[i] === '[' || s[i] === '{') { i = flow(s, i, node, node.c.length, depth + 1).next; continue; }
                        const raw = item(false);
                        if (s[i] === ':' && (s[i + 1] === ' ' || i + 1 === s.length)) {
                            const pair = b.node('object', node.c.length, node);
                            i++;
                            flowValue(pair, unquote(raw));
                        } else addScalar(raw, node, node.c.length, '');
                    } else {
                        const raw = item(true);
                        const name = unquote(raw);
                        skipWs();
                        if (s[i] === ':') { i++; flowValue(node, name); } else b.node('null', name, node, 'null');
                    }
                }
                function flowValue(target, name) {
                    skipWs();
                    if (s[i] === '[' || s[i] === '{') { i = flow(s, i, target, name, depth + 1).next; return; }
                    if (s[i] === ',' || s[i] === ']' || s[i] === '}') { b.node('null', name, target, 'null'); return; }
                    addScalar(item(true), target, name, '');
                }
            }

            function flowText(rec, firstValue) {
                let joined = firstValue;
                let level = 0;
                const count = (str) => { let q = ''; for (let i = 0; i < str.length; i++) { const c = str[i]; if (q) { if (c === q) q = ''; } else if (c === '"' || c === "'") q = c; else if (c === '[' || c === '{') level++; else if (c === ']' || c === '}') level--; } };
                count(joined);
                while (level > 0 && pos < recs.length) {
                    joined += ' ' + stripComment(recs[pos].s);
                    count(stripComment(recs[pos].s));
                    level = Math.max(level, 0);
                    pos++;
                }
                if (level > 0) failAt(rec, 'A flow collection is not closed');
                return joined;
            }

            function inlineValue(v, rec, ind, parentNode, key) {
                const { anchor, rest } = splitMarkers(v);
                if (rest[0] === '|' || rest[0] === '>') return blockScalar(rec, rest, ind, parentNode, key);
                if (rest[0] === '[' || rest[0] === '{') {
                    const joined = flowText(rec, rest);
                    const res = flow(joined, 0, parentNode, key, parentNode.d + 1);
                    if (anchor) res.node.hint = anchor;
                    return res.node;
                }
                let text = rest;
                if ((text[0] === '"' || text[0] === "'") && !(text.length > 1 && text.endsWith(text[0]))) {
                    while (pos < recs.length && recs[pos].ind > ind) { text += ' ' + recs[pos].s.trim(); pos++; if (text.endsWith(rest[0])) break; }
                } else {
                    while (pos < recs.length && recs[pos].ind > ind && keyColon(recs[pos].s) < 0 && !isSeq(recs[pos].s)) { text += ' ' + stripComment(recs[pos].s); pos++; }
                }
                return addScalar(text, parentNode, key, anchor);
            }

            function block(parentNode, key, depth, ind) {
                const rec = recs[pos];
                if (depth > maxDepth) {
                    const lim = b.node('limit', key, parentNode, 'nested deeper than ' + maxDepth + ' levels, not shown');
                    while (pos < recs.length && recs[pos].ind >= ind) pos++;
                    return lim;
                }
                const s = stripComment(rec.s);
                if (isSeq(s)) return sequence(parentNode, key, depth, ind);
                if (keyColon(s) >= 0 && s[0] !== '[' && s[0] !== '{') return mapping(parentNode, key, depth, ind);
                pos++;
                return inlineValue(s, rec, ind - 1, parentNode, key);
            }

            function childOrNull(parentNode, key, depth, ind, allowSameIndentSeq) {
                if (pos < recs.length) {
                    const next = recs[pos];
                    if (next.ind > ind) return block(parentNode, key, depth + 1, next.ind);
                    if (allowSameIndentSeq && next.ind === ind && isSeq(stripComment(next.s))) return sequence(parentNode, key, depth + 1, ind);
                }
                return b.node('null', key, parentNode, 'null');
            }

            function sequence(parentNode, key, depth, ind) {
                const node = b.node('array', key, parentNode);
                while (pos < recs.length && recs[pos].ind === ind && isSeq(stripComment(recs[pos].s))) {
                    const rec = recs[pos];
                    const s = stripComment(rec.s);
                    const after = s.slice(1);
                    const content = after.replace(/^ */, '');
                    const index = node.c.length;
                    if (content === '') { pos++; childOrNull(node, index, depth, ind, false); continue; }
                    rec.ind = ind + 1 + (after.length - content.length);
                    rec.s = content;
                    block(node, index, depth + 1, rec.ind);
                }
                return node;
            }

            function mapping(parentNode, key, depth, ind) {
                const node = b.node('object', key, parentNode);
                while (pos < recs.length && recs[pos].ind === ind) {
                    const rec = recs[pos];
                    const s = stripComment(rec.s);
                    if (isSeq(s)) break;
                    const c = keyColon(s);
                    if (c < 0) failAt(rec, 'expected "key: value"');
                    const name = unquote(s.slice(0, c).trim());
                    const v = s.slice(c + 1).trim();
                    pos++;
                    const { anchor, rest } = splitMarkers(v);
                    if (rest === '') {
                        const child = childOrNull(node, name, depth + 1, ind, true);
                        if (anchor && child) child.hint = anchor;
                    } else inlineValue(v, rec, ind, node, name);
                }
                if (pos < recs.length && recs[pos].ind > ind) failAt(recs[pos], 'unexpected indentation');
                return node;
            }

            if (recs.length === 0) { b.node('null', docIndex === undefined ? null : docIndex, parent, 'empty document'); return; }
            const first = recs[0];
            block(parent, parent ? docIndex : null, 0, first.ind);
            if (pos < recs.length) failAt(recs[pos], 'unexpected content');
        }
    }

    // ---- TOML ---------------------------------------------------------------------------------------

    const TOML_NUM = /^[-+]?(?:inf|nan|0x[0-9a-fA-F_]+|0o[0-7_]+|0b[01_]+|(?:0|[1-9][\d_]*)(?:\.\d[\d_]*)?(?:[eE][-+]?\d[\d_]*)?)$/;
    const TOML_DATE = /^\d{4}-\d\d-\d\d(?:[Tt ]\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:[Zz]|[-+]\d\d:\d\d)?)?$|^\d\d:\d\d:\d\d(?:\.\d+)?$/;

    function readToml(text, b) {
        const src = text.replace(/^\uFEFF/, '');
        const n = src.length;
        const maxDepth = b.limits.maxDepth;
        let i = 0;
        const fail = (message) => { throw new SyntaxFail(message, i); };

        const rootNode = b.node('object', null, null);
        rootNode.m = new Map();

        function newObject(parent, key) {
            const o = b.node('object', key, parent);
            o.m = new Map();
            return o;
        }
        const childOf = (node, key) => (node.m ? node.m.get(key) : undefined);

        function skipSpace() { while (i < n && (src[i] === ' ' || src[i] === '\t')) i++; }
        function skipTrivia() {
            for (;;) {
                skipSpace();
                if (src[i] === '#') { while (i < n && src[i] !== '\n') i++; }
                if (src[i] === '\n' || src[i] === '\r') { i++; continue; }
                return;
            }
        }
        function endOfLine() {
            skipSpace();
            if (src[i] === '#') { while (i < n && src[i] !== '\n') i++; }
            if (i < n && src[i] !== '\n' && src[i] !== '\r') fail('Expected the end of the line');
        }

        function basicString() {
            const multi = src.startsWith('"""', i);
            if (multi) {
                i += 3;
                if (src[i] === '\r') i++;
                if (src[i] === '\n') i++;
                const start = i;
                for (;;) {
                    if (i >= n) fail('A multi-line string is not closed');
                    if (src[i] === '\\') { i += 2; continue; }
                    if (src.startsWith('"""', i)) { let extra = 0; while (src[i + 3 + extra] === '"' && extra < 2) extra++; const body = src.slice(start, i + extra); i += 3 + extra; return decodeEscapes(body); }
                    i++;
                }
            }
            const start = ++i;
            while (i < n && src[i] !== '"') { if (src[i] === '\n') fail('A string is not closed'); if (src[i] === '\\') i++; i++; }
            if (i >= n) fail('A string is not closed');
            const body = src.slice(start, i);
            i++;
            return decodeEscapes(body);
        }
        function literalString() {
            if (src.startsWith("'''", i)) {
                i += 3;
                if (src[i] === '\r') i++;
                if (src[i] === '\n') i++;
                const end = src.indexOf("'''", i);
                if (end < 0) fail('A multi-line string is not closed');
                let stop = end;
                while (src[stop + 3] === "'" && stop - end < 2) stop++;
                const body = src.slice(i, stop);
                i = stop + 3;
                return body;
            }
            const end = src.indexOf("'", i + 1);
            const eol = src.indexOf('\n', i);
            if (end < 0 || (eol >= 0 && eol < end)) fail('A string is not closed');
            const body = src.slice(i + 1, end);
            i = end + 1;
            return body;
        }

        function keyPath() {
            const parts = [];
            for (;;) {
                skipSpace();
                let part;
                if (src[i] === '"') part = basicString();
                else if (src[i] === "'") part = literalString();
                else {
                    const m = /^[A-Za-z0-9_-]+/.exec(src.slice(i, i + 256));
                    if (!m) fail('Expected a key');
                    part = m[0];
                    i += part.length;
                }
                parts.push(part);
                skipSpace();
                if (src[i] === '.') { i++; continue; }
                return parts;
            }
        }

        function descend(from, parts) {
            let node = from;
            for (const part of parts) {
                let next = childOf(node, part);
                if (!next) next = newObject(node, part);
                else if (next.t === 'array' && next.c.length && next.c[next.c.length - 1].t === 'object') next = next.c[next.c.length - 1];
                if (next.t !== 'object') fail('"' + part + '" is already defined as a value');
                node = next;
                if (node.d > maxDepth) fail('Nested deeper than ' + maxDepth + ' levels');
            }
            return node;
        }

        function value(parent, key, depth) {
            skipSpace();
            const c = src[i];
            if (depth > maxDepth) fail('Nested deeper than ' + maxDepth + ' levels');
            if (c === '"') return b.leaf('string', key, parent, basicString());
            if (c === "'") return b.leaf('string', key, parent, literalString());
            if (c === '[') {
                const node = b.node('array', key, parent);
                i++;
                for (;;) {
                    skipTrivia();
                    if (src[i] === ']') { i++; return node; }
                    if (i >= n) fail('An array is not closed');
                    value(node, node.c.length, depth + 1);
                    skipTrivia();
                    if (src[i] === ',') i++;
                    else if (src[i] !== ']') fail('Expected "," or "]"');
                }
            }
            if (c === '{') {
                const node = newObject(parent, key);
                i++;
                skipSpace();
                if (src[i] === '}') { i++; return node; }
                for (;;) {
                    skipTrivia();
                    const parts = keyPath();
                    skipSpace();
                    if (src[i] !== '=') fail('Expected "=" after a key');
                    i++;
                    const target = descend(node, parts.slice(0, -1));
                    value(target, parts[parts.length - 1], depth + 1);
                    skipTrivia();
                    if (src[i] === ',') { i++; continue; }
                    if (src[i] === '}') { i++; return node; }
                    fail('Expected "," or "}"');
                }
            }
            let j = i;
            while (j < n && !/[\s,\]}#]/.test(src[j])) j++;
            if (src[j] === ' ' && /^\d{4}-\d\d-\d\d$/.test(src.slice(i, j)) && /^ \d\d:\d\d/.test(src.slice(j, j + 6))) { j++; while (j < n && !/[\s,\]}#]/.test(src[j])) j++; }
            const word = src.slice(i, j);
            if (word === '') fail('Expected a value');
            i = j;
            if (word === 'true' || word === 'false') return b.node('boolean', key, parent, word);
            if (TOML_DATE.test(word)) return b.node('datetime', key, parent, word);
            if (TOML_NUM.test(word)) return b.node('number', key, parent, word);
            i -= word.length;
            return fail('Not a valid value: ' + word.slice(0, 30));
        }

        let current = rootNode;
        for (;;) {
            skipTrivia();
            if (i >= n) return;
            if (src[i] === '[') {
                const isArray = src[i + 1] === '[';
                i += isArray ? 2 : 1;
                const parts = keyPath();
                skipSpace();
                if (!src.startsWith(isArray ? ']]' : ']', i)) fail('Expected "' + (isArray ? ']]' : ']') + '" to close the table name');
                i += isArray ? 2 : 1;
                endOfLine();
                const parentTable = descend(rootNode, parts.slice(0, -1));
                const last = parts[parts.length - 1];
                if (isArray) {
                    let list = childOf(parentTable, last);
                    if (!list) { list = b.node('array', last, parentTable); }
                    if (list.t !== 'array') fail('"' + last + '" is already defined as a value');
                    current = newObject(list, list.c.length);
                } else {
                    let table = childOf(parentTable, last);
                    if (!table) table = newObject(parentTable, last);
                    else if (table.t === 'array' && table.c.length) table = table.c[table.c.length - 1];
                    if (table.t !== 'object') fail('"' + last + '" is already defined as a value');
                    current = table;
                }
                continue;
            }
            const parts = keyPath();
            skipSpace();
            if (src[i] !== '=') fail('Expected "=" after a key');
            i++;
            const target = descend(current, parts.slice(0, -1));
            value(target, parts[parts.length - 1], target.d + 1);
            endOfLine();
        }
    }

    // ---- XML and property lists ---------------------------------------------------------------------

    const XML_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

    function decodeEntities(s) {
        if (s.indexOf('&') < 0) return s;
        return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[A-Za-z][A-Za-z0-9]*);/g, (all, name) => {
            if (name[0] === '#') {
                const code = name[1] === 'x' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
                return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
            }
            return Object.prototype.hasOwnProperty.call(XML_ENTITIES, name) ? XML_ENTITIES[name] : all;
        });
    }

    /** Reads XML into plain elements { name, attrs: [[name, value]], kids: (element | string)[] }. Returns the root and any problem. */
    function readXmlElements(text, limits) {
        const src = text.replace(/^\uFEFF/, '');
        const n = src.length;
        const started = Date.now();
        let items = 0;
        let rootEl = null;
        const stack = [];
        let i = 0;
        let problem = null;
        const count = (k) => {
            items += k;
            if (items > limits.maxNodes) throw new Core.LimitError('nodes');
            if ((items & 1023) < k && Date.now() - started > limits.maxMs) throw new Core.LimitError('time');
        };
        const addText = (raw, cdata) => {
            const t = cdata ? raw : decodeEntities(raw);
            if (t.trim() === '') return;
            if (!stack.length) throw new SyntaxFail('Text outside the root element', i);
            count(1);
            stack[stack.length - 1].kids.push(cdata ? t : t.trim());
        };
        try {
            while (i < n) {
                const lt = src.indexOf('<', i);
                if (lt < 0) { addText(src.slice(i), false); break; }
                if (lt > i) addText(src.slice(i, lt), false);
                i = lt;
                if (src.startsWith('<!--', i)) { const e = src.indexOf('-->', i + 4); if (e < 0) throw new SyntaxFail('A comment is not closed', i); i = e + 3; continue; }
                if (src.startsWith('<![CDATA[', i)) { const e = src.indexOf(']]>', i); if (e < 0) throw new SyntaxFail('A CDATA section is not closed', i); addText(src.slice(i + 9, e), true); i = e + 3; continue; }
                if (src.startsWith('<?', i)) { const e = src.indexOf('?>', i); if (e < 0) throw new SyntaxFail('A processing instruction is not closed', i); i = e + 2; continue; }
                if (src.startsWith('<!', i)) {
                    let level = 0;
                    let j = i;
                    for (; j < n; j++) { if (src[j] === '[') level++; else if (src[j] === ']') level--; else if (src[j] === '>' && level <= 0) break; }
                    if (j >= n) throw new SyntaxFail('A declaration is not closed', i);
                    i = j + 1;
                    continue;
                }
                if (src[i + 1] === '/') {
                    const e = src.indexOf('>', i);
                    if (e < 0) throw new SyntaxFail('A closing tag is not closed', i);
                    const name = src.slice(i + 2, e).trim();
                    const top = stack.pop();
                    if (!top || top.name !== name) throw new SyntaxFail('The closing tag </' + name + '> does not match' + (top ? ' <' + top.name + '>' : ' any open tag'), i);
                    i = e + 1;
                    continue;
                }
                const m = /^<([^\s/>=]+)/.exec(src.slice(i, i + 512));
                if (!m) throw new SyntaxFail('Expected a tag name after "<"', i);
                const el = { name: m[1], attrs: [], kids: [] };
                i += m[0].length;
                let selfClose = false;
                for (;;) {
                    while (i < n && /\s/.test(src[i])) i++;
                    if (i >= n) throw new SyntaxFail('A tag is not closed', i);
                    if (src[i] === '>') { i++; break; }
                    if (src[i] === '/' && src[i + 1] === '>') { selfClose = true; i += 2; break; }
                    const am = /^[^\s=/>]+/.exec(src.slice(i, i + 512));
                    if (!am) throw new SyntaxFail('Unexpected character "' + src[i] + '" in a tag', i);
                    i += am[0].length;
                    while (i < n && /\s/.test(src[i])) i++;
                    if (src[i] !== '=') throw new SyntaxFail('Expected "=" after the attribute ' + am[0], i);
                    i++;
                    while (i < n && /\s/.test(src[i])) i++;
                    const q = src[i];
                    if (q !== '"' && q !== "'") throw new SyntaxFail('The value of ' + am[0] + ' must be in quotes', i);
                    const e = src.indexOf(q, i + 1);
                    if (e < 0) throw new SyntaxFail('An attribute value is not closed', i);
                    count(1);
                    el.attrs.push([am[0], decodeEntities(src.slice(i + 1, e))]);
                    i = e + 1;
                }
                count(1);
                if (stack.length) stack[stack.length - 1].kids.push(el);
                else if (!rootEl) rootEl = el;
                else throw new SyntaxFail('More than one root element', i);
                if (!selfClose) {
                    if (stack.length >= limits.maxDepth) throw new SyntaxFail('Elements nested deeper than ' + limits.maxDepth + ' levels', i);
                    stack.push(el);
                }
            }
            if (stack.length) throw new SyntaxFail('The element <' + stack[stack.length - 1].name + '> is not closed', n);
            if (!rootEl) throw new SyntaxFail('No root element', 0);
        } catch (error) {
            if (error instanceof SyntaxFail) problem = error;
            else if (error instanceof Core.LimitError) problem = error;
            else throw error;
        }
        return { root: rootEl, problem };
    }

    /** Builds display nodes for an element: attributes, text and child elements in document order. Depth is capped by the reader. */
    function buildElement(el, parent, key, b) {
        if (el.attrs.length === 0 && el.kids.length === 1 && typeof el.kids[0] === 'string') { b.leaf('element', key, parent, el.kids[0]); return; }
        const node = b.node('element', key, parent, el.kids.length === 0 && el.attrs.length === 0 ? '(empty)' : '');
        for (const [name, value] of el.attrs) b.leaf('attribute', '@' + name, node, value);
        for (const kid of el.kids) {
            if (typeof kid === 'string') b.leaf('text', '#text', node, kid);
            else buildElement(kid, node, kid.name, b);
        }
    }

    function readXml(text, b) {
        const { root: el, problem } = readXmlElements(text, b.limits);
        if (el) {
            try { buildElement(el, null, el.name, b); } catch (error) {
                if (!(error instanceof Core.LimitError)) throw error;
                return error;
            }
        }
        return problem;
    }

    const plistText = (el) => el.kids.filter((k) => typeof k === 'string').join('');

    /** Builds a property list as a tree of dictionaries, arrays and typed values. Not a plist: returns false so the caller shows plain XML. */
    function readPlist(text, b) {
        const { root: top, problem } = readXmlElements(text, b.limits);
        if (!top || top.name !== 'plist') return false;
        const content = top.kids.find((k) => typeof k !== 'string');
        const maxDepth = b.limits.maxDepth;
        function build(el, parent, key, depth) {
            if (depth > maxDepth) { b.node('limit', key, parent, 'nested deeper than ' + maxDepth + ' levels, not shown'); return; }
            const kids = el.kids.filter((k) => typeof k !== 'string');
            switch (el.name) {
                case 'dict': {
                    const node = b.node('object', key, parent);
                    for (let i = 0; i < kids.length; i += 2) {
                        if (kids[i].name !== 'key') throw new SyntaxFail('Expected <key> inside <dict>', 0);
                        const name = plistText(kids[i]);
                        if (i + 1 >= kids.length) throw new SyntaxFail('The key "' + name + '" has no value', 0);
                        build(kids[i + 1], node, name, depth + 1);
                    }
                    return;
                }
                case 'array': {
                    const node = b.node('array', key, parent);
                    kids.forEach((kid, index) => build(kid, node, index, depth + 1));
                    return;
                }
                case 'string': b.leaf('string', key, parent, plistText(el)); return;
                case 'integer': case 'real': b.node('number', key, parent, plistText(el).trim()); return;
                case 'true': case 'false': b.node('boolean', key, parent, el.name); return;
                case 'date': b.node('datetime', key, parent, plistText(el).trim()); return;
                case 'data': {
                    const raw = plistText(el).replace(/\s+/g, '');
                    b.node('binary', key, parent, 'base64, about ' + Math.floor(raw.length * 3 / 4) + ' bytes (not decoded)');
                    return;
                }
                default: throw new SyntaxFail('Unknown property list element <' + el.name + '>', 0);
            }
        }
        try {
            if (content) build(content, null, null, 0);
            else b.node('null', null, null, 'empty property list');
        } catch (error) {
            if (error instanceof SyntaxFail || error instanceof Core.LimitError) return error;
            throw error;
        }
        return problem;
    }

    // ---- INI ----------------------------------------------------------------------------------------

    /** Sections become objects, keys become strings (INI has no types). Lines that are not understood are counted. */
    function readIni(text, b) {
        const rootNode = b.node('object', null, null);
        rootNode.m = new Map();
        let section = rootNode;
        let skipped = 0;
        let firstBad = 0;
        const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/);
        lines.forEach((raw, idx) => {
            const line = raw.trim();
            if (line === '' || line[0] === ';' || line[0] === '#') return;
            if (line[0] === '[') {
                const end = line.indexOf(']');
                if (end < 0) { skipped++; if (!firstBad) firstBad = idx + 1; return; }
                const name = line.slice(1, end).trim();
                let next = rootNode.m.get(name);
                if (!next) { next = b.node('object', name, rootNode); next.m = new Map(); }
                section = next;
                return;
            }
            const m = /^([^=:]+?)\s*[=:]\s*(.*)$/.exec(line);
            const name = m ? m[1].trim() : line;
            let value = m ? m[2] : '';
            if (value.length >= 2 && (value[0] === '"' || value[0] === "'") && value.endsWith(value[0])) value = value.slice(1, -1);
            b.leaf('string', name, section, value);
        });
        return skipped ? new SyntaxFail(skipped + ' line(s) were not understood, the first is line ' + firstBad, 0) : null;
    }

    return { readYaml, readToml, readXml, readPlist, readIni, readXmlElements, decodeEntities, yamlText: { stripComment, keyColon, unquote, splitMarkers }, tomlText: { TOML_NUM, TOML_DATE } };
});
