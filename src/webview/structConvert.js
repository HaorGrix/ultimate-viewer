/* Conversion between structured text formats: JSON, JSON Lines, YAML, TOML, XML, CSV and TSV. Pure logic, no DOM.
 *
 * Every format is parsed into one small value tree and written from it:
 *   null, true/false, strings        as themselves
 *   numbers                          Num { raw }: the digits exactly as written, so 12345678901234567890 and 1.50 survive
 *   lists                            arrays
 *   objects                          Map, which keeps the key order of the file (a plain object would reorder "10" before "b")
 * Nothing is converted silently when it would change meaning: a conversion either succeeds with a list of warnings
 * (comments dropped, types lost, attributes folded...) or fails with a plain sentence saying why (for example "TOML needs
 * an object at the top"). The parsers are small and strict: no code runs, no entity or reference is ever fetched, and
 * size, depth and node limits apply. YAML anchors, aliases, tags and several documents are refused, not guessed at.
 *
 * Classic script (window.UVStructConvert) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVStructConvert = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const LIMITS = Object.freeze({ MAX_CHARS: 16 * 1024 * 1024, MAX_OUTPUT_CHARS: 64 * 1024 * 1024, MAX_DEPTH: 100, MAX_NODES: 2000000 });

    class ConvertError extends Error {
        constructor(code, message) { super(message); this.name = 'ConvertError'; this.code = code; }
    }
    const fail = (message, code) => { throw new ConvertError(code || 'invalid', message); };

    /** A number kept as written. */
    class Num { constructor(raw) { this.raw = raw; } }
    const isNum = (v) => v instanceof Num;
    const isMap = (v) => v instanceof Map;
    const isScalar = (v) => v === null || typeof v === 'boolean' || typeof v === 'string' || isNum(v);

    /** Counts nodes and depth while a parser builds, so a hostile file cannot exhaust memory. */
    function guard(limits) {
        let nodes = 0;
        return {
            node() { if (++nodes > limits.MAX_NODES) fail('The file has too many values to convert here.', 'too-large'); },
            depth(d) { if (d > limits.MAX_DEPTH) fail('The file is nested more than ' + limits.MAX_DEPTH + ' levels deep.', 'too-deep'); },
        };
    }

    const NUM_JSON = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
    const lineOf = (text, pos) => { let n = 1; for (let i = 0; i < pos && i < text.length; i++) if (text.charCodeAt(i) === 10) n++; return n; };

    // ================================================================ JSON

    function parseJson(text, limits, notes) {
        const g = guard(limits);
        let i = 0;
        const err = (m) => fail(m + ' (line ' + lineOf(text, i) + ')', 'syntax');
        const ws = () => { while (i < text.length && (text[i] === ' ' || text[i] === '\t' || text[i] === '\n' || text[i] === '\r')) i++; };
        function str() {
            i++;
            let out = '';
            for (;;) {
                if (i >= text.length) err('A string is not closed.');
                const c = text[i++];
                if (c === '"') return out;
                if (c < ' ') { i--; err('A string contains a raw control character.'); }
                if (c !== '\\') { out += c; continue; }
                const e = text[i++];
                const simple = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };
                if (e in simple) out += simple[e];
                else if (e === 'u' && /^[0-9a-fA-F]{4}$/.test(text.slice(i, i + 4))) { out += String.fromCharCode(parseInt(text.slice(i, i + 4), 16)); i += 4; } else { i--; err('A string has an invalid escape.'); }
            }
        }
        function value(depth) {
            g.depth(depth); g.node(); ws();
            const c = text[i];
            if (c === '{') {
                i++; const m = new Map(); ws();
                if (text[i] === '}') { i++; return m; }
                for (;;) {
                    ws(); if (text[i] !== '"') err('An object key must be a string in double quotes.');
                    const k = str(); ws(); if (text[i++] !== ':') { i--; err('Expected ":" after a key.'); }
                    if (m.has(k)) notes.add('Duplicate key "' + k + '": the last value is kept.');
                    m.set(k, value(depth + 1)); ws();
                    if (text[i] === ',') { i++; continue; }
                    if (text[i] === '}') { i++; return m; }
                    err('Expected "," or "}".');
                }
            }
            if (c === '[') {
                i++; const a = []; ws();
                if (text[i] === ']') { i++; return a; }
                for (;;) {
                    a.push(value(depth + 1)); ws();
                    if (text[i] === ',') { i++; continue; }
                    if (text[i] === ']') { i++; return a; }
                    err('Expected "," or "]".');
                }
            }
            if (c === '"') return str();
            if (text.startsWith('true', i)) { i += 4; return true; }
            if (text.startsWith('false', i)) { i += 5; return false; }
            if (text.startsWith('null', i)) { i += 4; return null; }
            const m = /^-?\d[\d.eE+-]*/.exec(text.slice(i, i + 400));
            if (m && NUM_JSON.test(m[0])) { i += m[0].length; return new Num(m[0]); }
            return err('Unexpected character "' + (c === undefined ? 'end of file' : c) + '".');
        }
        if (text.charCodeAt(0) === 0xfeff) i = 1;
        const v = value(0); ws();
        if (i < text.length) err('Unexpected text after the JSON value.');
        return v;
    }

    function jsonString(s) { return JSON.stringify(s).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029'); }

    function writeJson(v, indent, level) {
        if (v === null) return 'null';
        if (typeof v === 'boolean') return v ? 'true' : 'false';
        if (typeof v === 'string') return jsonString(v);
        if (isNum(v)) return v.raw;
        const pad = indent === null ? '' : '\n' + '  '.repeat(level + 1);
        const end = indent === null ? '' : '\n' + '  '.repeat(level);
        if (Array.isArray(v)) return v.length === 0 ? '[]' : '[' + pad + v.map((x) => writeJson(x, indent, level + 1)).join(',' + (indent === null ? '' : pad)) + end + ']';
        if (v.size === 0) return '{}';
        const parts = [];
        for (const [k, x] of v) parts.push(jsonString(k) + (indent === null ? ':' : ': ') + writeJson(x, indent, level + 1));
        return '{' + pad + parts.join(',' + (indent === null ? '' : pad)) + end + '}';
    }

    function parseJsonl(text, limits, notes) {
        const rows = [];
        const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
        const g = guard(limits);
        lines.forEach((line, idx) => {
            if (line.trim() === '') return;
            g.node();
            try { rows.push(parseJson(line, limits, notes)); } catch (e) {
                if (e instanceof ConvertError) fail('Line ' + (idx + 1) + ' is not valid JSON: ' + e.message.replace(/ \(line \d+\)$/, ''), e.code);
                throw e;
            }
        });
        return rows;
    }

    function writeJsonl(v) {
        if (!Array.isArray(v)) fail('JSON Lines needs a list of records at the top. This file has a single ' + (isMap(v) ? 'object' : 'value') + '.', 'shape');
        return v.map((x) => writeJson(x, null, 0)).join('\n') + (v.length ? '\n' : '');
    }

    // ================================================================ CSV / TSV

    function parseDelimited(text, delimiter, limits) {
        const g = guard(limits);
        const rows = [];
        let row = [];
        let field = '';
        let quoted = false;
        let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
        let any = false;
        const pushRow = () => { g.node(); row.push(field); field = ''; rows.push(row); row = []; any = false; };
        for (; i < text.length; i++) {
            const c = text[i];
            if (quoted) {
                if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false; } else field += c;
            } else if (c === '"' && field === '') { quoted = true; any = true; } else if (c === delimiter) { row.push(field); field = ''; any = true; } else if (c === '\n' || c === '\r') {
                if (c === '\r' && text[i + 1] === '\n') i++;
                if (any || field !== '' || row.length) pushRow();
            } else { field += c; any = true; }
        }
        if (quoted) fail('A quoted field is not closed.', 'syntax');
        if (any || field !== '' || row.length) pushRow();
        return rows;
    }

    function rowsToRecords(rows, label) {
        if (rows.length === 0) return [];
        const header = rows[0];
        if (header.some((h) => h === '')) fail('The first row has an empty column name. ' + label + ' needs names in the first row to become records.', 'shape');
        if (new Set(header).size !== header.length) fail('The first row repeats a column name, so records cannot be built.', 'shape');
        return rows.slice(1).map((r, idx) => {
            if (r.length !== header.length) fail('Row ' + (idx + 2) + ' has ' + r.length + ' fields but the first row has ' + header.length + '.', 'shape');
            return new Map(header.map((h, c) => [h, r[c]]));
        });
    }

    function cellText(v, notes) {
        if (v === null) { notes.add('null becomes an empty cell, which cannot be told from an empty text.'); return ''; }
        if (typeof v === 'boolean') return v ? 'true' : 'false';
        if (isNum(v)) return v.raw;
        if (typeof v === 'string') { if (/^[=+\-@\t\r]/.test(v) && !/^-?\d/.test(v)) notes.add('Some cells start with = + - or @. Spreadsheet apps may treat them as formulas.'); return v; }
        return fail('A value is nested (a list or an object), which a table cannot hold. Flatten the data first.', 'shape');
    }

    function writeDelimited(v, delimiter, notes) {
        let rows;
        if (Array.isArray(v) && v.every(isMap)) {
            const header = [];
            const seen = new Set();
            for (const m of v) for (const k of m.keys()) if (!seen.has(k)) { seen.add(k); header.push(k); }
            if (header.length === 0) fail('The records have no keys, so there are no columns.', 'shape');
            if (v.some((m) => m.size !== header.length)) notes.add('Records with missing keys get empty cells.');
            rows = [header, ...v.map((m) => header.map((h) => (m.has(h) ? cellText(m.get(h), notes) : '')))];
        } else if (Array.isArray(v) && v.length && v.every((r) => Array.isArray(r))) {
            rows = v.map((r) => r.map((x) => cellText(x, notes)));
        } else {
            return fail((delimiter === ',' ? 'CSV' : 'TSV') + ' needs a list of records (objects with the same keys) or a list of rows at the top.', 'shape');
        }
        const quote = (s) => {
            if (delimiter === '\t') {
                if (/[\t\r\n]/.test(s)) notes.add('Tabs and line breaks inside values are replaced by spaces, because TSV cannot hold them.');
                return s.replace(/[\t\r\n]+/g, ' ');
            }
            return /[",\r\n]/.test(s) || s !== s.trim() && s !== '' ? '"' + s.replace(/"/g, '""') + '"' : s;
        };
        return rows.map((r) => r.map(quote).join(delimiter)).join('\n') + '\n';
    }

    // ================================================================ YAML (the practical subset)

    function parseYaml(text, limits, notes) {
        const g = guard(limits);
        const lines = [];
        const raw = text.replace(/^\uFEFF/, '').split(/\r?\n/);
        let docs = 0;
        raw.forEach((line, idx) => {
            if (/^---(\s|$)/.test(line)) { docs++; if (docs > 1 || lines.some((l) => !l.blank)) fail('This YAML has several documents (---). Only one document can be converted.', 'unsupported'); const rest = line.slice(3).trim(); if (rest && !rest.startsWith('#')) lines.push({ indent: 0, text: rest, no: idx + 1 }); return; }
            if (/^\.\.\.\s*$/.test(line)) return;
            if (/^\s*$/.test(line)) { lines.push({ blank: true, no: idx + 1, indent: 0, text: '' }); return; }
            if (/^\s*#/.test(line)) { notes.add('Comments are not kept.'); return; }
            if (/^\t/.test(line) || /^ *\t/.test(line)) fail('Line ' + (idx + 1) + ' is indented with a tab, which YAML does not allow.', 'syntax');
            if (/^%/.test(line)) fail('YAML directives (%) are not supported.', 'unsupported');
            const indent = line.length - line.trimStart().length;
            lines.push({ indent, text: line.slice(indent), no: idx + 1 });
        });
        let p = 0;
        const peek = () => { while (p < lines.length && lines[p].blank) p++; return lines[p]; };
        const err = (line, m) => fail('Line ' + line.no + ': ' + m, 'syntax');

        function stripComment(s) {
            let q = null;
            for (let i = 0; i < s.length; i++) {
                const c = s[i];
                if (q) { if (c === '\\' && q === '"') i++; else if (c === q) { if (q === "'" && s[i + 1] === "'") i++; else q = null; } } else if (c === '"' || c === "'") { if (i === 0 || /[\s[{,:]/.test(s[i - 1])) q = c; } else if (c === '#' && (i === 0 || /\s/.test(s[i - 1]))) { notes.add('Comments are not kept.'); return s.slice(0, i).trimEnd(); }
            }
            return s;
        }

        function unquoteDouble(s, line) {
            let out = '';
            for (let i = 1; i < s.length - 1; i++) {
                const c = s[i];
                if (c !== '\\') { out += c; continue; }
                const e = s[++i];
                const simple = { n: '\n', t: '\t', r: '\r', '0': '\0', '"': '"', '\\': '\\', '/': '/', ' ': ' ', b: '\b', f: '\f', e: '\u001b', a: '\u0007', v: '\v' };
                if (e in simple) out += simple[e];
                else if (e === 'x' || e === 'u') { const n = e === 'x' ? 2 : 4; const h = s.slice(i + 1, i + 1 + n); if (!/^[0-9a-fA-F]+$/.test(h) || h.length !== n) err(line, 'invalid escape.'); out += String.fromCharCode(parseInt(h, 16)); i += n; } else err(line, 'invalid escape "\\' + e + '".');
            }
            return out;
        }

        function scalar(s, line) {
            g.node();
            if (s === '' || s === '~' || /^(null|Null|NULL)$/.test(s)) return null;
            if (/^(true|True|TRUE)$/.test(s)) return true;
            if (/^(false|False|FALSE)$/.test(s)) return false;
            if (/^[-+]?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(s)) return new Num(s.replace(/^\+/, ''));
            if (/^[&*!]/.test(s)) fail('Line ' + line.no + ': anchors, aliases and tags (& * !) are not supported.', 'unsupported');
            if (s.startsWith('"')) { if (s.length < 2 || !s.endsWith('"')) err(line, 'a quoted string is not closed on this line.'); return unquoteDouble(s, line); }
            if (s.startsWith("'")) { if (s.length < 2 || !s.endsWith("'")) err(line, 'a quoted string is not closed on this line.'); return s.slice(1, -1).replace(/''/g, "'"); }
            if (/^[-+]?\.(inf|Inf|INF|nan|NaN|NAN)$/.test(s)) { notes.add('Infinity and NaN become text.'); return s; }
            return s;
        }

        // Flow collections ([a, b], {a: 1}) on a single line.
        function flow(s, line) {
            let i = 0;
            const skip = () => { while (s[i] === ' ') i++; };
            function item(depth, inMap) {
                g.depth(depth); skip();
                if (s[i] === '[') {
                    i++; const a = []; skip();
                    if (s[i] === ']') { i++; return a; }
                    for (;;) { a.push(item(depth + 1, false)); skip(); if (s[i] === ',') { i++; skip(); if (s[i] === ']') { i++; return a; } continue; } if (s[i] === ']') { i++; return a; } err(line, 'expected "," or "]".'); }
                }
                if (s[i] === '{') {
                    i++; const m = new Map(); skip();
                    if (s[i] === '}') { i++; return m; }
                    for (;;) {
                        const k = item(depth + 1, true); skip();
                        let v = null;
                        if (s[i] === ':') { i++; v = item(depth + 1, false); skip(); }
                        m.set(String(isNum(k) ? k.raw : k), v);
                        if (s[i] === ',') { i++; skip(); if (s[i] === '}') { i++; return m; } continue; }
                        if (s[i] === '}') { i++; return m; }
                        err(line, 'expected "," or "}".');
                    }
                }
                if (s[i] === '"' || s[i] === "'") {
                    const q = s[i]; let j = i + 1;
                    for (; j < s.length; j++) { if (s[j] === '\\' && q === '"') j++; else if (s[j] === q) { if (q === "'" && s[j + 1] === "'") j++; else break; } }
                    if (j >= s.length) err(line, 'a quoted string is not closed.');
                    const tok = s.slice(i, j + 1); i = j + 1; return scalar(tok, line);
                }
                const stop = inMap ? /[,\]}]|:(\s|$|[,\]}])/ : /[,\]}]/;
                const rest = s.slice(i); const m = stop.exec(rest);
                const tok = (m ? rest.slice(0, m.index) : rest).trim(); i += m ? m.index : rest.length;
                return scalar(tok, line);
            }
            const v = item(0, false); skip();
            if (i < s.length) err(line, 'unexpected text after a flow collection.');
            return v;
        }

        function inline(s, line) {
            const t = stripComment(s.trim());
            if (t.startsWith('[') || t.startsWith('{')) return flow(t, line);
            return scalar(t, line);
        }

        function blockScalar(header, parentIndent) {
            const folded = header[0] === '>';
            const chomp = header.includes('-') ? 'strip' : header.includes('+') ? 'keep' : 'clip';
            const body = [];
            let indent = -1;
            while (p < lines.length) {
                const l = lines[p];
                if (l.blank) { body.push(''); p++; continue; }
                if (l.indent <= parentIndent) break;
                if (indent < 0) indent = l.indent;
                if (l.indent < indent) break;
                body.push(' '.repeat(l.indent - indent) + l.text); p++;
            }
            while (body.length && body[body.length - 1] === '' && chomp !== 'keep') body.pop();
            let out;
            if (folded) { out = ''; body.forEach((b, k) => { if (k === 0) out = b; else if (b === '') out += '\n'; else if (body[k - 1] === '' || /^\s/.test(b) || /^\s/.test(body[k - 1])) out += (body[k - 1] === '' ? '' : '\n') + b; else out += ' ' + b; }); } else out = body.join('\n');
            if (body.length === 0) return '';
            if (chomp === 'strip') return out;
            return out + '\n';
        }

        const KEY = /^(?:"((?:[^"\\]|\\.)*)"|'((?:[^']|'')*)'|([^\s#&*!|>'"%@`[\]{},-][^:#]*?|-[^\s:][^:#]*?|[^\s#&*!|>'"%@`[\]{},:-]))\s*:(?:\s+(.*))?$/;
        const keyOf = (m) => (m[1] !== undefined ? unquoteDouble('"' + m[1] + '"', { no: 0 }) : m[2] !== undefined ? m[2].replace(/''/g, "'") : m[3].trim());

        function node(minIndent, depth) {
            g.depth(depth);
            const line = peek();
            if (!line || line.indent < minIndent) return null;
            if (line.text === '-' || line.text.startsWith('- ')) return sequence(line.indent, depth);
            if (KEY.test(line.text)) return mapping(line.indent, depth);
            p++;
            return inline(line.text, line);
        }

        function valueAfter(restRaw, line, indent, depth, seqParent) {
            const rest = restRaw === undefined ? '' : stripComment(restRaw.trim());
            if (rest === '') {
                const next = peek();
                if (next && next.indent > indent) return node(next.indent, depth + 1);
                if (next && seqParent !== true && next.indent === indent && (next.text === '-' || next.text.startsWith('- '))) return sequence(indent, depth + 1);
                return null;
            }
            if (/^[|>][-+0-9]*$/.test(rest)) return blockScalar(rest, indent);
            if (/^[&*!]/.test(rest)) fail('Line ' + line.no + ': anchors, aliases and tags (& * !) are not supported.', 'unsupported');
            return inline(rest, line);
        }

        function mapping(indent, depth) {
            const m = new Map();
            for (;;) {
                const line = peek();
                if (!line || line.indent !== indent) { if (line && line.indent > indent) err(line, 'unexpected indentation.'); return m; }
                const k = KEY.exec(line.text);
                if (!k) err(line, 'expected "key: value".');
                if (line.text.startsWith('<<')) fail('Line ' + line.no + ': merge keys (<<) are not supported.', 'unsupported');
                p++;
                const key = keyOf(k);
                if (m.has(key)) err(line, 'the key "' + key + '" appears twice.');
                g.node();
                m.set(key, valueAfter(k[4], line, indent, depth));
            }
        }

        function sequence(indent, depth) {
            const a = [];
            for (;;) {
                const line = peek();
                if (!line || line.indent !== indent || !(line.text === '-' || line.text.startsWith('- '))) { if (line && line.indent > indent) err(line, 'unexpected indentation.'); return a; }
                g.node();
                const after = line.text.slice(1);
                const content = after.trimStart();
                if (content === '' || content.startsWith('#')) { p++; a.push(valueAfter('', line, indent, depth, true)); continue; }
                const offset = indent + 1 + (after.length - content.length);
                if (KEY.test(content) && !/^[[{"']/.test(content) || (/^["']/.test(content) && KEY.test(content))) {
                    line.indent = offset; line.text = content;
                    a.push(mapping(offset, depth + 1));
                } else if (content === '-' || content.startsWith('- ')) {
                    line.indent = offset; line.text = content;
                    a.push(sequence(offset, depth + 1));
                } else {
                    p++;
                    a.push(/^[|>][-+0-9]*$/.test(content) ? blockScalar(content, indent) : inline(content, line));
                }
            }
        }

        const result = node(0, 0);
        const left = peek();
        if (left) err(left, 'unexpected content (check the indentation).');
        return result;
    }

    const YAML_PLAIN_BAD = /^(?:|~|null|Null|NULL|true|True|TRUE|false|False|FALSE|yes|Yes|YES|no|No|NO|on|On|ON|off|Off|OFF|y|Y|n|N|[-+]?\.(?:inf|Inf|INF|nan|NaN|NAN)|[-+]?(?:\d[\d_]*)(?:\.\d*)?(?:[eE][+-]?\d+)?|0[xob][0-9a-fA-F_]+|\d{4}-\d\d-\d\d.*)$/;
    function yamlScalar(v) {
        if (v === null) return 'null';
        if (typeof v === 'boolean') return v ? 'true' : 'false';
        if (isNum(v)) return v.raw;
        // eslint-disable-next-line no-control-regex
        if (YAML_PLAIN_BAD.test(v) || /^[\s\-?:,[\]{}#&*!|>'"%@`]/.test(v) || /[\s]$/.test(v) || /: |:$| #|[\u0000-\u001f\u007f\u2028\u2029\ufeff]/.test(v)) return jsonString(v);
        return v;
    }
    const yamlKey = (k) => (k !== '' && /^[A-Za-z_][A-Za-z0-9_.\- /]*$/.test(k) && !YAML_PLAIN_BAD.test(k) && !/[\s]$/.test(k) && !/: /.test(k) ? k : jsonString(k));

    function writeYaml(v, level) {
        const pad = '  '.repeat(level);
        if (isScalar(v)) return pad + yamlScalar(v);
        if (Array.isArray(v)) {
            if (v.length === 0) return pad + '[]';
            return v.map((x) => {
                if (isScalar(x) || (Array.isArray(x) && x.length === 0) || (isMap(x) && x.size === 0)) return pad + '- ' + (isScalar(x) ? yamlScalar(x) : Array.isArray(x) ? '[]' : '{}');
                return pad + '- ' + writeYaml(x, level + 1).slice((level + 1) * 2);
            }).join('\n');
        }
        if (v.size === 0) return pad + '{}';
        return Array.from(v, ([k, x]) => {
            if (isScalar(x)) return pad + yamlKey(k) + ': ' + yamlScalar(x);
            if ((Array.isArray(x) && x.length === 0)) return pad + yamlKey(k) + ': []';
            if (isMap(x) && x.size === 0) return pad + yamlKey(k) + ': {}';
            return pad + yamlKey(k) + ':\n' + writeYaml(x, Array.isArray(x) ? level : level + 1);
        }).join('\n');
    }

    // ================================================================ TOML

    function parseToml(text, limits, notes) {
        const g = guard(limits);
        let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
        const err = (m) => fail(m + ' (line ' + lineOf(text, i) + ')', 'syntax');
        const rootMap = new Map();
        let current = rootMap;
        const defined = new Set();
        const inlineTables = new WeakSet();

        const skipSpace = () => { while (text[i] === ' ' || text[i] === '\t') i++; };
        function skipComment() { if (text[i] === '#') { notes.add('Comments are not kept.'); while (i < text.length && text[i] !== '\n') i++; } }
        function skipAll() { for (;;) { skipSpace(); if (text[i] === '#') skipComment(); else if (text[i] === '\n' || text[i] === '\r') i++; else return; } }
        function endOfLine() { skipSpace(); skipComment(); if (i < text.length && text[i] !== '\n' && text[i] !== '\r') err('Unexpected text after a value.'); }

        function basicString(multi) {
            let out = '';
            for (;;) {
                if (i >= text.length) err('A string is not closed.');
                const c = text[i];
                if (multi && text.startsWith('"""', i)) { i += 3; for (let extra = 0; text[i] === '"' && extra < 2; extra++) { out += '"'; i++; } return out; }
                if (!multi && c === '"') { i++; return out; }
                if (!multi && (c === '\n' || c === '\r')) err('A string is not closed on its line.');
                i++;
                if (c !== '\\') { out += c; continue; }
                const e = text[i++];
                const simple = { b: '\b', t: '\t', n: '\n', f: '\f', r: '\r', '"': '"', '\\': '\\', e: '\u001b' };
                if (e in simple) out += simple[e];
                else if (e === 'u' || e === 'U') { const n = e === 'u' ? 4 : 8; const h = text.slice(i, i + n); if (!/^[0-9a-fA-F]+$/.test(h) || h.length !== n) err('A string has an invalid escape.'); try { out += String.fromCodePoint(parseInt(h, 16)); } catch { err('A string has an invalid code point.'); } i += n; } else if (multi && /\s/.test(e)) { while (/\s/.test(text[i] || '')) i++; } else err('A string has an invalid escape.');
            }
        }
        function literalString(multi) {
            const end = multi ? "'''" : "'";
            const at = text.indexOf(end, i);
            if (at < 0) err('A string is not closed.');
            let s = text.slice(i, at); i = at + end.length;
            if (multi) { while (text[i] === "'") { s += "'"; i++; } } else if (/[\n\r]/.test(s)) err('A string is not closed on its line.');
            return s;
        }
        function stringValue() {
            if (text.startsWith('"""', i)) { i += 3; if (text[i] === '\r') i++; if (text[i] === '\n') i++; return basicString(true); }
            if (text.startsWith("'''", i)) { i += 3; if (text[i] === '\r') i++; if (text[i] === '\n') i++; return literalString(true); }
            if (text[i] === '"') { i++; return basicString(false); }
            i++; return literalString(false);
        }
        function bareKey() { const m = /^[A-Za-z0-9_-]+/.exec(text.slice(i, i + 256)); if (!m) err('Expected a key.'); i += m[0].length; return m[0]; }
        function keyPath() {
            const parts = [];
            for (;;) {
                skipSpace();
                parts.push(text[i] === '"' || text[i] === "'" ? (i++, text[i - 1] === '"' ? basicString(false) : literalString(false)) : bareKey());
                skipSpace();
                if (text[i] === '.') { i++; continue; }
                return parts;
            }
        }
        function value(depth) {
            g.depth(depth); g.node(); skipSpace();
            const c = text[i];
            if (c === '"' || c === "'") return stringValue();
            if (c === '[') {
                i++; const a = [];
                for (;;) { skipAll(); if (text[i] === ']') { i++; return a; } a.push(value(depth + 1)); skipAll(); if (text[i] === ',') { i++; continue; } if (text[i] === ']') { i++; return a; } err('Expected "," or "]".'); }
            }
            if (c === '{') {
                i++; const m = new Map(); inlineTables.add(m); skipSpace();
                if (text[i] === '}') { i++; return m; }
                for (;;) {
                    skipSpace(); const path = keyPath(); skipSpace(); if (text[i++] !== '=') { i--; err('Expected "=" after a key.'); }
                    assign(m, path, value(depth + 1), true); skipSpace();
                    if (text[i] === ',') { i++; continue; }
                    if (text[i] === '}') { i++; return m; }
                    err('Expected "," or "}".');
                }
            }
            const m = /^[^\s,\]}#]+/.exec(text.slice(i, i + 512));
            if (!m) return err('Expected a value.');
            let tok = m[0];
            if (tok === 'true') { i += 4; return true; }
            if (tok === 'false') { i += 5; return false; }
            if (/^\d{4}-\d\d-\d\d/.test(tok) || /^\d\d:\d\d/.test(tok)) {
                const dt = /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)?/.exec(text.slice(i, i + 64));
                const t = dt ? dt[0] : tok; i += t.length;
                notes.add('Dates and times become text.');
                return t;
            }
            i += tok.length;
            if (/^[-+]?(inf|nan)$/.test(tok)) { notes.add('Infinity and NaN become text.'); return tok; }
            if (/^[-+]?(?:0|[1-9](?:_?\d)*)$/.test(tok)) { tok = tok.replace(/_/g, '').replace(/^\+/, ''); return new Num(tok === '-0' ? '0' : tok); }
            if (/^0[xob][0-9a-fA-F_]+$/.test(tok)) {
                const radix = { x: 16, o: 8, b: 2 }[tok[1]];
                const digits = tok.slice(2).replace(/_/g, '');
                let n = 0n; for (const ch of digits) { const d = parseInt(ch, 16); if (d >= radix) err('A number is not valid.'); n = n * BigInt(radix) + BigInt(d); }
                notes.add('Hex, octal and binary numbers are written in decimal.');
                return new Num(n.toString());
            }
            if (/^[-+]?(?:0|[1-9](?:_?\d)*)(?:\.\d(?:_?\d)*)?(?:[eE][-+]?\d(?:_?\d)*)?$/.test(tok)) return new Num(tok.replace(/_/g, '').replace(/^\+/, ''));
            return err('A value is not valid: "' + tok.slice(0, 30) + '".');
        }
        function assign(table, path, val, isInline) {
            let t = table;
            for (let k = 0; k < path.length - 1; k++) {
                let n = t.get(path[k]);
                if (n === undefined) { n = new Map(); t.set(path[k], n); } else if (Array.isArray(n)) n = n[n.length - 1];
                if (!isMap(n) || inlineTables.has(n) && !isInline) err('The key "' + path[k] + '" is already used for something else.');
                t = n;
            }
            const last = path[path.length - 1];
            if (t.has(last)) err('The key "' + last + '" is defined twice.');
            t.set(last, val);
        }
        function openTable(path, array) {
            let t = rootMap;
            for (let k = 0; k < path.length; k++) {
                const last = k === path.length - 1;
                let n = t.get(path[k]);
                if (last && array) {
                    if (n === undefined) { n = []; t.set(path[k], n); }
                    if (!Array.isArray(n)) err('"' + path[k] + '" is already used for something else.');
                    const m = new Map(); n.push(m); return m;
                }
                if (n === undefined) { n = new Map(); t.set(path[k], n); } else if (Array.isArray(n)) n = n[n.length - 1];
                if (!isMap(n) || (inlineTables.has(n))) err('"' + path[k] + '" is already used for something else.');
                t = n;
            }
            const id = path.join('\u0000');
            if (defined.has(id)) err('The table [' + path.join('.') + '] is defined twice.');
            defined.add(id);
            return t;
        }

        for (;;) {
            skipAll();
            if (i >= text.length) break;
            if (text[i] === '[') {
                const array = text[i + 1] === '[';
                i += array ? 2 : 1;
                const path = keyPath(); skipSpace();
                if (array ? !text.startsWith(']]', i) : text[i] !== ']') err('Expected "]" to close the table name.');
                i += array ? 2 : 1;
                current = openTable(path, array);
                endOfLine();
            } else {
                const path = keyPath(); skipSpace();
                if (text[i++] !== '=') { i--; err('Expected "=" after a key.'); }
                assign(current, path, value(0), false);
                endOfLine();
            }
        }
        return rootMap;
    }

    const tomlKey = (k) => (/^[A-Za-z0-9_-]+$/.test(k) ? k : jsonString(k));
    function tomlValue(v, notes, where) {
        if (v === null) return fail('TOML has no null, and ' + where + ' holds one. Remove it or fill it in first.', 'shape');
        if (typeof v === 'boolean') return v ? 'true' : 'false';
        if (typeof v === 'string') return jsonString(v);
        if (isNum(v)) {
            if (/^-?\d+$/.test(v.raw) && (BigInt(v.raw) > 9223372036854775807n || BigInt(v.raw) < -9223372036854775808n)) fail('A number (' + v.raw.slice(0, 24) + '...) is too large for a TOML integer.', 'shape');
            return v.raw;
        }
        if (Array.isArray(v)) return '[' + v.map((x, n) => tomlValue(x, notes, where + '[' + n + ']')).join(', ') + ']';
        return '{ ' + Array.from(v, ([k, x]) => tomlKey(k) + ' = ' + tomlValue(x, notes, where + '.' + k)).join(', ') + ' }';
    }
    function writeToml(v, notes) {
        if (!isMap(v)) fail('TOML needs an object at the top. This file has ' + (Array.isArray(v) ? 'a list' : 'a single value') + '. Wrap it under a key first.', 'shape');
        const out = [];
        function table(m, path) {
            const tables = [];
            let wrote = false;
            for (const [k, x] of m) {
                const isTable = isMap(x);
                const isTables = Array.isArray(x) && x.length > 0 && x.every(isMap);
                if (isTable || isTables) { tables.push([k, x, isTables]); continue; }
                if (tables.length) notes.add('TOML writes plain values before tables, so the order of some keys changes.');
                if (x === null) { notes.add('Keys with null are left out, because TOML has no null.'); continue; }
                out.push(tomlKey(k) + ' = ' + tomlValue(x, notes, path.concat(k).join('.')));
                wrote = true;
            }
            for (const [k, x, many] of tables) {
                const p = path.concat(k);
                const name = p.map(tomlKey).join('.');
                if (many) x.forEach((item) => { if (out.length) out.push(''); out.push('[[' + name + ']]'); table(item, p); });
                else { if (out.length) out.push(''); out.push('[' + name + ']'); table(x, p); }
            }
            return wrote;
        }
        table(v, []);
        return out.join('\n') + '\n';
    }

    // ================================================================ XML

    const XML_NAME = /^[A-Za-z_][A-Za-z0-9_.-]*$/;

    function parseXml(text, limits, notes, asTree) {
        const g = guard(limits);
        let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
        const err = (m) => fail(m + ' (line ' + lineOf(text, i) + ')', 'syntax');
        const decode = (s) => s.replace(/&(#x[0-9a-fA-F]+|#\d+|[A-Za-z][A-Za-z0-9]*);/g, (_m, ref) => {
            if (ref[0] === '#') { try { return String.fromCodePoint(ref[1] === 'x' ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10)); } catch { return err('A character reference is not valid.'); } }
            const known = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
            return ref in known ? known[ref] : err('The entity &' + ref + '; is not defined. Custom entities are never expanded.');
        });
        function readName() { const m = /^[A-Za-z_:][A-Za-z0-9_.:-]*/.exec(text.slice(i, i + 256)); if (!m) err('Expected a name.'); i += m[0].length; return m[0]; }
        function skipMisc() {
            for (;;) {
                while (/\s/.test(text[i] || '')) i++;
                if (text.startsWith('<?', i)) { const e = text.indexOf('?>', i); if (e < 0) err('A processing instruction is not closed.'); if (!text.startsWith('<?xml', i)) notes.add('Processing instructions are dropped.'); i = e + 2; } else if (text.startsWith('<!--', i)) { const e = text.indexOf('-->', i); if (e < 0) err('A comment is not closed.'); notes.add('Comments are not kept.'); i = e + 3; } else if (text.startsWith('<!DOCTYPE', i)) {
                    let depth = 0; let j = i;
                    for (; j < text.length; j++) { if (text[j] === '[') depth++; else if (text[j] === ']') depth--; else if (text[j] === '>' && depth <= 0) break; }
                    if (j >= text.length) err('A DOCTYPE is not closed.');
                    if (/<!ENTITY/i.test(text.slice(i, j))) fail('This XML defines entities. They are refused for safety and never expanded.', 'unsupported');
                    notes.add('The DOCTYPE is dropped.'); i = j + 1;
                } else return;
            }
        }
        function element(depth) {
            g.depth(depth); g.node();
            i++;
            const name = readName();
            const attrs = [];
            for (;;) {
                while (/\s/.test(text[i] || '')) i++;
                if (text[i] === '/' && text[i + 1] === '>') { i += 2; return { name, attrs, children: [], texts: [] }; }
                if (text[i] === '>') { i++; break; }
                const an = readName(); while (/\s/.test(text[i] || '')) i++;
                if (text[i++] !== '=') { i--; err('Expected "=" after an attribute name.'); }
                while (/\s/.test(text[i] || '')) i++;
                const q = text[i];
                if (q !== '"' && q !== "'") err('An attribute value needs quotes.');
                const e = text.indexOf(q, i + 1); if (e < 0) err('An attribute value is not closed.');
                if (attrs.some((a) => a[0] === an)) err('The attribute "' + an + '" appears twice.');
                attrs.push([an, decode(text.slice(i + 1, e))]); i = e + 1;
            }
            const el = { name, attrs, children: [], texts: [] };
            for (;;) {
                if (i >= text.length) err('The element <' + name + '> is not closed.');
                if (text.startsWith('</', i)) {
                    i += 2; const close = readName(); while (/\s/.test(text[i] || '')) i++;
                    if (close !== name || text[i] !== '>') err('Expected </' + name + '> but found </' + close + '>.');
                    i++; return el;
                }
                if (text.startsWith('<!--', i)) { const e = text.indexOf('-->', i); if (e < 0) err('A comment is not closed.'); notes.add('Comments are not kept.'); i = e + 3; continue; }
                if (text.startsWith('<![CDATA[', i)) { const e = text.indexOf(']]>', i); if (e < 0) err('A CDATA section is not closed.'); el.texts.push(text.slice(i + 9, e)); i = e + 3; continue; }
                if (text.startsWith('<?', i)) { const e = text.indexOf('?>', i); if (e < 0) err('A processing instruction is not closed.'); notes.add('Processing instructions are dropped.'); i = e + 2; continue; }
                if (text[i] === '<') { el.children.push(element(depth + 1)); continue; }
                const e = text.indexOf('<', i); const end = e < 0 ? text.length : e;
                el.texts.push(decode(text.slice(i, end))); i = end;
            }
        }
        function toValue(el) {
            const textJoined = el.texts.join('').trim();
            if (el.attrs.length === 0 && el.children.length === 0) return textJoined;
            const m = new Map();
            for (const [k, v] of el.attrs) m.set('@' + k, v);
            if (el.children.length) {
                const names = new Set(el.children.map((c) => c.name));
                if (names.size > 1) {
                    const seq = el.children.map((c) => c.name);
                    const grouped = Array.from(names).flatMap((n) => seq.filter((s) => s === n));
                    if (seq.join() !== grouped.join()) notes.add('Child elements with the same name are grouped together, so the original order across different names changes.');
                }
                for (const c of el.children) {
                    const v = toValue(c);
                    if (!m.has(c.name)) m.set(c.name, v);
                    else { const prev = m.get(c.name); if (Array.isArray(prev)) prev.push(v); else m.set(c.name, [prev, v]); }
                }
                if (textJoined) notes.add('Text mixed with child elements is gathered under "#text", losing its position.');
            }
            if (textJoined) m.set('#text', textJoined);
            return m;
        }
        skipMisc();
        if (text[i] !== '<') err('Expected the root element.');
        const rootEl = element(0);
        skipMisc();
        if (i < text.length) err('Unexpected text after the root element.');
        return asTree ? rootEl : new Map([[rootEl.name, toValue(rootEl)]]);
    }

    // ================================================================ property lists (read only)

    const PLIST_NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

    /** An XML property list (Apple plist) as a value tree. Binary property lists are refused by the caller's UTF-8 check. */
    function parsePlist(text, limits, notes) {
        const root = parseXml(text, limits, notes, true);
        if (root.name !== 'plist') fail('This XML is not a property list: the root element is <' + root.name.slice(0, 40) + '>, not <plist>.', 'syntax');
        const g = guard(limits);
        const textOf = (el) => el.texts.join('').trim();
        function value(el, depth) {
            g.depth(depth); g.node();
            switch (el.name) {
                case 'dict': {
                    const m = new Map();
                    if (el.children.length % 2 !== 0) fail('A <dict> has a key without a value.', 'syntax');
                    for (let k = 0; k < el.children.length; k += 2) {
                        const key = el.children[k];
                        if (key.name !== 'key') fail('A <dict> must alternate <key> and a value, but found <' + key.name.slice(0, 40) + '> where a key belongs.', 'syntax');
                        const name = textOf(key);
                        if (m.has(name)) notes.add('Duplicate key "' + name + '": the last value is kept.');
                        m.set(name, value(el.children[k + 1], depth + 1));
                    }
                    return m;
                }
                case 'array': return el.children.map((c) => value(c, depth + 1));
                case 'string': return el.texts.join('');
                case 'integer': case 'real': {
                    const t = textOf(el);
                    if (el.name === 'real' && /^(nan|inf|-inf|\+inf)$/i.test(t)) fail('A <real> holds ' + t + ', which has no JSON or TOML form.', 'shape');
                    if (!PLIST_NUMBER.test(t)) fail('A <' + el.name + '> holds "' + t.slice(0, 40) + '", which is not a number.', 'syntax');
                    return new Num(t.replace(/^\+/, ''));
                }
                case 'true': return true;
                case 'false': return false;
                case 'date': notes.add('Dates become text in ISO form.'); return textOf(el);
                case 'data': notes.add('Binary data stays as base64 text.'); return textOf(el).replace(/\s+/g, '');
                default: return fail('The property list element <' + el.name.slice(0, 40) + '> is not known.', 'syntax');
            }
        }
        if (root.children.length !== 1) fail('A <plist> must hold exactly one value.', 'syntax');
        notes.add('Property list types (date, data, integer versus real) are not kept; dates and data become text.');
        return value(root.children[0], 0);
    }

    const xmlText = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const xmlAttr = (s) => xmlText(s).replace(/"/g, '&quot;');
    // eslint-disable-next-line no-control-regex
    const BAD_XML_CHAR = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/;

    function writeXml(v, notes) {
        const scalarText = (x) => (x === null ? '' : typeof x === 'boolean' ? (x ? 'true' : 'false') : isNum(x) ? x.raw : x);
        function node(name, x, level, out) {
            if (!XML_NAME.test(name)) fail('"' + name.slice(0, 40) + '" cannot be an XML element name. Names need letters, digits, "_", "-" or "." and must not start with a digit.', 'shape');
            const pad = '  '.repeat(level);
            if (Array.isArray(x)) { if (x.length === 0) notes.add('Empty lists leave no element.'); x.forEach((item) => { if (Array.isArray(item)) fail('A list inside a list cannot be written as XML elements.', 'shape'); node(name, item, level, out); }); return; }
            if (isScalar(x)) {
                if (x === null) notes.add('null becomes an empty element.');
                const t = String(scalarText(x));
                if (BAD_XML_CHAR.test(t)) fail('A value contains a character that XML cannot hold.', 'shape');
                out.push(t === '' ? pad + '<' + name + '/>' : pad + '<' + name + '>' + xmlText(t) + '</' + name + '>'); return;
            }
            const attrs = []; const kids = []; let txt = null;
            for (const [k, y] of x) {
                if (k === '#text') { if (!isScalar(y)) fail('"#text" must be a plain value.', 'shape'); txt = String(scalarText(y)); } else if (k[0] === '@') {
                    if (!XML_NAME.test(k.slice(1))) fail('"' + k.slice(0, 40) + '" cannot be an XML attribute name.', 'shape');
                    if (!isScalar(y)) fail('The attribute "' + k + '" must be a plain value.', 'shape');
                    if (y === null) notes.add('null becomes an empty element.');
                    attrs.push(' ' + k.slice(1) + '="' + xmlAttr(String(scalarText(y))) + '"');
                } else kids.push([k, y]);
            }
            const open = '<' + name + attrs.join('');
            if (kids.length === 0) { out.push(txt === null || txt === '' ? pad + open + '/>' : pad + open + '>' + xmlText(txt) + '</' + name + '>'); return; }
            out.push(pad + open + '>');
            if (txt) out.push(pad + '  ' + xmlText(txt));
            for (const [k, y] of kids) node(k, y, level + 1, out);
            out.push(pad + '</' + name + '>');
        }
        const out = ['<?xml version="1.0" encoding="UTF-8"?>'];
        if (isMap(v) && v.size === 1 && !Array.isArray(Array.from(v.values())[0]) && Array.from(v.keys())[0][0] !== '@' && Array.from(v.keys())[0] !== '#text') node(Array.from(v.keys())[0], Array.from(v.values())[0], 0, out);
        else {
            notes.add('XML needs one root element, so the data is wrapped in <root>' + (Array.isArray(v) ? ' and each list item becomes <item>.' : '.'));
            node('root', Array.isArray(v) ? new Map([['item', v]]) : v, 0, out);
        }
        return out.join('\n') + '\n';
    }

    // ================================================================ the public API

    const FORMATS = Object.freeze({
        json: { label: 'JSON', ext: 'json' },
        jsonl: { label: 'JSON Lines', ext: 'jsonl' },
        yaml: { label: 'YAML', ext: 'yaml' },
        toml: { label: 'TOML', ext: 'toml' },
        xml: { label: 'XML', ext: 'xml' },
        csv: { label: 'CSV', ext: 'csv' },
        tsv: { label: 'TSV', ext: 'tsv' },
    });
    const ALIASES = Object.freeze({ yml: 'yaml', ndjson: 'jsonl' });
    /** Formats that can be read but not written. */
    const SOURCE_ONLY = Object.freeze({ plist: { label: 'Property list', ext: 'plist' } });
    const canonical = (ext) => { const e = String(ext || '').toLowerCase(); return ALIASES[e] || e; };

    /** The formats the given file extension can be converted into, as [{ format, label, ext }]. Empty for other extensions. */
    function targetsFor(ext) {
        const from = canonical(ext);
        if (!FORMATS[from] && !SOURCE_ONLY[from]) return [];
        return Object.keys(FORMATS).filter((f) => f !== from).map((f) => ({ format: f, label: FORMATS[f].label, ext: FORMATS[f].ext }));
    }

    function parse(from, text, limits, notes) {
        switch (from) {
            case 'json': return parseJson(text, limits, notes);
            case 'jsonl': return parseJsonl(text, limits, notes);
            case 'yaml': return parseYaml(text, limits, notes);
            case 'toml': return parseToml(text, limits, notes);
            case 'xml': return parseXml(text, limits, notes);
            case 'plist': return parsePlist(text, limits, notes);
            case 'csv': return rowsToRecords(parseDelimited(text, ',', limits), 'CSV');
            case 'tsv': return rowsToRecords(parseDelimited(text, '\t', limits), 'TSV');
            default: return fail('Unknown source format.', 'unsupported');
        }
    }

    function write(to, value, notes) {
        switch (to) {
            case 'json': return writeJson(value, true, 0) + '\n';
            case 'jsonl': return writeJsonl(value);
            case 'yaml': return writeYaml(value, 0) + '\n';
            case 'toml': return writeToml(value, notes);
            case 'xml': return writeXml(value, notes);
            case 'csv': return writeDelimited(value, ',', notes);
            case 'tsv': return writeDelimited(value, '\t', notes);
            default: return fail('Unknown target format.', 'unsupported');
        }
    }

    /**
     * Converts text from one format to another.
     * Returns { ok: true, text, ext, warnings } or { ok: false, error: { code, message } }. Never throws.
     * `ext` is the source file extension, `target` one of the format names from targetsFor().
     */
    function convert(ext, target, text, overrides) {
        const limits = Object.assign({}, LIMITS, overrides || {});
        try {
            const from = canonical(ext);
            const to = canonical(target);
            if (!FORMATS[from] && !SOURCE_ONLY[from]) fail('Files of this type cannot be converted here.', 'unsupported');
            if (!FORMATS[to] || to === from) fail('Choose a different target format.', 'unsupported');
            if (typeof text !== 'string') fail('The file has no text to convert.', 'invalid');
            if (text.trim() === '') fail('The file is empty, so there is nothing to convert.', 'empty');
            if (text.length > limits.MAX_CHARS) fail('The file is larger than the ' + Math.round(limits.MAX_CHARS / 1048576) + ' MB conversion limit.', 'too-large');
            const found = new Set();
            const value = parse(from, text, limits, found);
            if (['csv', 'tsv', 'xml'].includes(from) && ['json', 'jsonl', 'yaml', 'toml'].includes(to)) found.add('Every value stays text. Numbers, booleans and dates are not guessed.');
            if (['csv', 'tsv'].includes(to) && !['csv', 'tsv'].includes(from)) found.add('Types are lost: numbers, booleans and null all become plain cell text.');
            if (from === 'csv' || from === 'tsv') found.add('The first row is used as the column names.');
            const out = write(to, value, found);
            if (out.length > limits.MAX_OUTPUT_CHARS) fail('The result is larger than the conversion limit.', 'too-large');
            return { ok: true, text: out, ext: FORMATS[to].ext, warnings: Array.from(found) };
        } catch (e) {
            if (e instanceof ConvertError) return { ok: false, error: { code: e.code, message: e.message } };
            if (e instanceof RangeError) return { ok: false, error: { code: 'too-deep', message: 'The file is nested too deeply to convert.' } };
            return { ok: false, error: { code: 'internal', message: 'The conversion failed unexpectedly.' } };
        }
    }

    return { LIMITS, FORMATS, targetsFor, convert };
});
