/* Text engine checkers: small, strict-enough readers that point at the first problems in JSON, JSON with comments, YAML,
 * TOML, XML and INI text. They never run anything from the file, never throw on bad input, and stop after a few messages.
 * JSON, TOML, XML and INI are checked against their syntax. YAML is a structure check (tabs, quotes, brackets, indentation,
 * repeated keys), not a full YAML parser, so it can miss a problem but reports only things that are wrong.
 * Pure functions, no DOM. Loaded as a classic script (window.UVTextValidate) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVTextValidate = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** Text longer than this is not checked. */
    const MAX_CHARS = 4000000;
    /** Messages kept per check. */
    const MAX_ISSUES = 20;
    /** Nesting deeper than this is reported instead of followed. */
    const MAX_DEPTH = 1000;

    /** Turns a character offset into a 1-based line and column. */
    function createLocator(text) {
        let starts = null;
        return function locate(offset) {
            if (!starts) {
                starts = [0];
                for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
            }
            let lo = 0;
            let hi = starts.length - 1;
            while (lo < hi) {
                const mid = (lo + hi + 1) >> 1;
                if (starts[mid] <= offset) lo = mid; else hi = mid - 1;
            }
            return { line: lo + 1, column: offset - starts[lo] + 1 };
        };
    }

    function collector() {
        const issues = [];
        return {
            issues,
            full: () => issues.length >= MAX_ISSUES,
            add(line, column, message, severity) {
                if (issues.length < MAX_ISSUES) issues.push({ line, column, message, severity: severity || 'error' });
            },
        };
    }

    // ---------------------------------------------------------------- JSON

    const JSON_NUMBER = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
    const JSON_LITERALS = ['true', 'false', 'null'];

    /**
     * @param {string} text
     * @param {boolean} lenient allow comments and trailing commas (JSON with comments)
     */
    function checkJson(text, lenient) {
        const out = collector();
        const locate = createLocator(text);
        const n = text.length;
        const fail = (offset, message) => {
            const at = locate(Math.min(offset, n));
            out.add(at.line, at.column, message);
            return out.issues;
        };
        const stack = [];
        let i = 0;
        let state = 'value';
        let afterComma = false;

        function skip() {
            for (;;) {
                const c = text.charCodeAt(i);
                if (c === 32 || c === 9 || c === 10 || c === 13) { i++; continue; }
                if (lenient && c === 47) {
                    const next = text[i + 1];
                    if (next === '/') {
                        const end = text.indexOf('\n', i);
                        i = end < 0 ? n : end + 1;
                        continue;
                    }
                    if (next === '*') {
                        const end = text.indexOf('*/', i + 2);
                        if (end < 0) return 'Unterminated comment';
                        i = end + 2;
                        continue;
                    }
                }
                return '';
            }
        }

        function scanString() {
            const start = i;
            i++;
            for (;;) {
                if (i >= n) return fail(start, 'Unterminated string');
                const c = text.charCodeAt(i);
                if (c === 34) { i++; return null; }
                if (c < 32) return fail(i, c === 10 ? 'Unterminated string (a line break inside a string must be written as \\n)' : 'A control character inside a string must be escaped');
                if (c === 92) {
                    const e = text[i + 1];
                    if (e === 'u') {
                        if (!/^[0-9a-fA-F]{4}$/.test(text.slice(i + 2, i + 6))) return fail(i, 'Invalid \\u escape (four hexadecimal digits needed)');
                        i += 6;
                    } else if (e !== undefined && '"\\/bfnrt'.includes(e)) {
                        i += 2;
                    } else {
                        return fail(i, 'Invalid escape sequence in string');
                    }
                    continue;
                }
                i++;
            }
        }

        for (;;) {
            const bad = skip();
            if (bad) return fail(i, bad);
            if (i >= n) {
                if (stack.length === 0 && state === 'afterValue') return out.issues;
                return fail(n, stack.length ? 'Unexpected end of file: a ' + (stack[stack.length - 1] === 'o' ? '"}"' : '"]"') + ' is missing' : 'The file has no value');
            }
            const c = text[i];
            if (state === 'afterValue') {
                if (stack.length === 0) return fail(i, 'Unexpected content after the end of the value');
                const top = stack[stack.length - 1];
                if (c === ',') { i++; afterComma = true; state = top === 'o' ? 'key' : 'value'; continue; }
                if ((c === '}' && top === 'o') || (c === ']' && top === 'a')) { stack.pop(); i++; continue; }
                return fail(i, top === 'o' ? 'Expected "," or "}"' : 'Expected "," or "]"');
            }
            if (state === 'colon') {
                if (c !== ':') return fail(i, 'Expected ":" after the property name');
                i++;
                state = 'value';
                continue;
            }
            if (state === 'keyFirst' || state === 'key') {
                if (c === '}' && (state === 'keyFirst' || (lenient && afterComma))) { stack.pop(); i++; state = 'afterValue'; afterComma = false; continue; }
                if (c === '}' && afterComma) return fail(text.lastIndexOf(',', i), 'A trailing comma before "}" is not allowed in JSON');
                if (c !== '"') return fail(i, 'Property names must be in double quotes');
                const err = scanString();
                if (err) return err;
                state = 'colon';
                afterComma = false;
                continue;
            }
            // state is 'value' or 'valueFirst'
            if (c === ']' && (state === 'valueFirst' || (lenient && afterComma)) && stack[stack.length - 1] === 'a') { stack.pop(); i++; state = 'afterValue'; afterComma = false; continue; }
            if (c === ']' && afterComma) return fail(text.lastIndexOf(',', i), 'A trailing comma before "]" is not allowed in JSON');
            afterComma = false;
            if (c === '{' || c === '[') {
                if (stack.length >= MAX_DEPTH) return fail(i, 'Nested more than ' + MAX_DEPTH + ' levels deep');
                stack.push(c === '{' ? 'o' : 'a');
                i++;
                state = c === '{' ? 'keyFirst' : 'valueFirst';
                continue;
            }
            if (c === '"') {
                const err = scanString();
                if (err) return err;
            } else if (c === '-' || (c >= '0' && c <= '9')) {
                JSON_NUMBER.lastIndex = i;
                const m = JSON_NUMBER.exec(text);
                if (!m) return fail(i, 'Invalid number');
                i += m[0].length;
                if (/[0-9.eE+-]/.test(text[i] || '')) return fail(i, 'Invalid number');
            } else {
                const literal = JSON_LITERALS.find((word) => text.startsWith(word, i));
                if (!literal) return fail(i, 'Unexpected character ' + JSON.stringify(c));
                i += literal.length;
            }
            state = 'afterValue';
        }
    }

    // ---------------------------------------------------------------- INI

    function checkIni(text) {
        const out = collector();
        const lines = text.split('\n');
        const sections = new Map();
        let keys = new Map();
        sections.set('', keys);
        for (let index = 0; index < lines.length && !out.full(); index++) {
            const raw = lines[index].replace(/\r$/, '');
            const line = raw.trim();
            if (line === '' || line[0] === ';' || line[0] === '#') continue;
            const col = raw.length - raw.trimStart().length + 1;
            if (line[0] === '[') {
                const m = /^\[([^[\]]+)\]\s*(?:[;#].*)?$/.exec(line);
                if (!m) { out.add(index + 1, col, 'The section header is not closed with "]"'); continue; }
                const name = m[1].trim();
                if (sections.has(name)) out.add(index + 1, col, 'Section [' + name + '] appears again (first on line ' + sections.get(name).line + ')', 'warning');
                keys = new Map();
                keys.line = index + 1;
                sections.set(name, keys);
                continue;
            }
            const sep = line.search(/[=:]/);
            if (sep < 0) { out.add(index + 1, col, 'Expected "name = value"'); continue; }
            const name = line.slice(0, sep).trim();
            if (name === '') { out.add(index + 1, col, 'There is no name before "' + line[sep] + '"'); continue; }
            const id = name.toLowerCase();
            if (keys.has(id)) out.add(index + 1, col, 'The key "' + name + '" is set again (first on line ' + keys.get(id) + ')', 'warning');
            else keys.set(id, index + 1);
        }
        return out.issues;
    }

    // ---------------------------------------------------------------- TOML

    const TOML_BARE_KEY = /[A-Za-z0-9_-]/;
    const TOML_INT = /^[+-]?(?:0|[1-9](?:_?\d)*)$/;
    const TOML_PREFIXED = /^0(?:x[0-9a-fA-F](?:_?[0-9a-fA-F])*|o[0-7](?:_?[0-7])*|b[01](?:_?[01])*)$/;
    const TOML_FLOAT = /^[+-]?(?:0|[1-9](?:_?\d)*)(?:\.\d(?:_?\d)*)?(?:[eE][+-]?\d(?:_?\d)*)?$/;
    const TOML_DATETIME = /^\d{4}-\d\d-\d\d(?:[Tt ]\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:[Zz]|[+-]\d\d:\d\d)?)?$/;
    const TOML_TIME = /^\d\d:\d\d(?::\d\d(?:\.\d+)?)?$/;

    function checkToml(text) {
        const out = collector();
        const locate = createLocator(text);
        const n = text.length;
        let i = 0;
        let table = '';
        const tables = new Map();
        const keys = new Set();
        const defined = (id, offset, what) => {
            if (keys.has(id)) {
                const at = locate(offset);
                out.add(at.line, at.column, what + ' is defined more than once');
                return false;
            }
            keys.add(id);
            return true;
        };

        class Stop extends Error {}
        const fail = (offset, message) => {
            const at = locate(Math.min(offset, n));
            out.add(at.line, at.column, message);
            throw new Stop(message);
        };

        const inline = () => { while (i < n && (text[i] === ' ' || text[i] === '\t')) i++; };
        const comment = () => { if (text[i] === '#') { const end = text.indexOf('\n', i); i = end < 0 ? n : end; } };
        const spaceAll = () => {
            for (;;) {
                inline();
                comment();
                if (text[i] === '\n' || text[i] === '\r') { i++; continue; }
                return;
            }
        };
        const endOfLine = () => {
            inline();
            comment();
            if (i < n && text[i] !== '\n' && text[i] !== '\r') fail(i, 'Unexpected text after the value');
        };

        function basicString(multiline) {
            const start = i;
            i += multiline ? 3 : 1;
            for (;;) {
                if (i >= n) fail(start, 'Unterminated string');
                const c = text[i];
                if (multiline) {
                    if (c === '"' && text.startsWith('"""', i)) {
                        i += 3;
                        while (text[i] === '"') i++;
                        return;
                    }
                } else {
                    if (c === '"') { i++; return; }
                    if (c === '\n') fail(i, 'Unterminated string (a single-line string cannot contain a line break)');
                }
                if (c === '\\') {
                    const e = text[i + 1];
                    if (e === 'u') { if (!/^[0-9a-fA-F]{4}$/.test(text.slice(i + 2, i + 6))) fail(i, 'Invalid \\u escape'); i += 6; continue; }
                    if (e === 'U') { if (!/^[0-9a-fA-F]{8}$/.test(text.slice(i + 2, i + 10))) fail(i, 'Invalid \\U escape'); i += 10; continue; }
                    if (multiline && /[ \t\r\n]/.test(e || '')) { i += 2; continue; }
                    if (e === undefined || !'btnfr"\\'.includes(e)) fail(i, 'Invalid escape sequence in string');
                    i += 2;
                    continue;
                }
                i++;
            }
        }

        function literalString(multiline) {
            const start = i;
            const close = multiline ? "'''" : "'";
            const end = text.indexOf(close, i + close.length);
            if (end < 0) fail(start, 'Unterminated string');
            if (!multiline && text.slice(i, end).includes('\n')) fail(start, 'Unterminated string (a single-line string cannot contain a line break)');
            i = end + close.length;
            if (multiline) while (text[i] === "'") i++;
        }

        function key() {
            const parts = [];
            for (;;) {
                inline();
                const c = text[i];
                const from = i;
                if (c === '"') { basicString(false); parts.push(text.slice(from + 1, i - 1)); } else if (c === "'") { literalString(false); parts.push(text.slice(from + 1, i - 1)); } else {
                    while (i < n && TOML_BARE_KEY.test(text[i])) i++;
                    if (i === from) fail(i, 'Expected a key name');
                    parts.push(text.slice(from, i));
                }
                inline();
                if (text[i] === '.') { i++; continue; }
                return parts.join('\u0001');
            }
        }

        function bare() {
            const from = i;
            while (i < n && !/[\s,\]}#]/.test(text[i])) i++;
            let token = text.slice(from, i);
            if (/^\d{4}-\d\d-\d\d$/.test(token) && text[i] === ' ' && /\d\d:/.test(text.slice(i + 1, i + 4))) {
                const rest = /^ \d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:[Zz]|[+-]\d\d:\d\d)?/.exec(text.slice(i));
                if (rest) { i += rest[0].length; token += rest[0]; }
            }
            if (token === '') fail(from, 'Expected a value');
            const ok = token === 'true' || token === 'false' || /^[+-]?(?:inf|nan)$/.test(token) || TOML_INT.test(token) || TOML_PREFIXED.test(token) || TOML_FLOAT.test(token) || TOML_DATETIME.test(token) || TOML_TIME.test(token);
            if (!ok) fail(from, 'Not a valid value: ' + (token.length > 30 ? token.slice(0, 30) + '...' : token) + ' (text values need quotes)');
        }

        function value(depth) {
            if (depth > MAX_DEPTH) fail(i, 'Nested more than ' + MAX_DEPTH + ' levels deep');
            const c = text[i];
            if (c === '"') { if (text.startsWith('"""', i)) basicString(true); else basicString(false); return; }
            if (c === "'") { if (text.startsWith("'''", i)) literalString(true); else literalString(false); return; }
            if (c === '[') {
                i++;
                for (;;) {
                    spaceAll();
                    if (i >= n) fail(n, 'The array is not closed with "]"');
                    if (text[i] === ']') { i++; return; }
                    value(depth + 1);
                    spaceAll();
                    if (text[i] === ',') { i++; continue; }
                    if (text[i] === ']') { i++; return; }
                    fail(i, 'Expected "," or "]" in the array');
                }
            }
            if (c === '{') {
                i++;
                const seen = new Set();
                inline();
                if (text[i] === '}') { i++; return; }
                for (;;) {
                    inline();
                    const at = i;
                    const name = key();
                    if (seen.has(name)) fail(at, 'The key is set more than once in this inline table');
                    seen.add(name);
                    inline();
                    if (text[i] !== '=') fail(i, 'Expected "=" after the key');
                    i++;
                    inline();
                    value(depth + 1);
                    inline();
                    if (text[i] === ',') { i++; continue; }
                    if (text[i] === '}') { i++; return; }
                    fail(i, 'Expected "," or "}" in the inline table');
                }
            }
            bare();
        }

        while (i < n && !out.full()) {
            try {
                spaceAll();
                if (i >= n) break;
                if (text[i] === '[') {
                    const at = i;
                    const array = text[i + 1] === '[';
                    i += array ? 2 : 1;
                    const name = key();
                    inline();
                    if (array) { if (!text.startsWith(']]', i)) fail(i, 'Expected "]]" to close the table header'); i += 2; } else { if (text[i] !== ']') fail(i, 'Expected "]" to close the table header'); i++; }
                    endOfLine();
                    table = name;
                    if (array) { tables.set(name, 'array'); keys.forEach((k) => { if (k.startsWith(name + '\u0002')) keys.delete(k); }); } else if (tables.has(name)) { fail(at, 'The table [' + name.split('\u0001').join('.') + '] is defined more than once'); } else tables.set(name, 'table');
                } else {
                    const at = i;
                    const name = key();
                    inline();
                    if (text[i] !== '=') fail(i, 'Expected "=" after the key');
                    i++;
                    inline();
                    if (i >= n || text[i] === '\n' || text[i] === '\r' || text[i] === '#') fail(i, 'Expected a value after "="');
                    if (!defined(table + '\u0002' + name, at, 'The key "' + name.split('\u0001').join('.') + '"')) { /* reported; keep reading */ }
                    value(0);
                    endOfLine();
                }
            } catch (error) {
                if (!(error instanceof Stop)) throw error;
                const end = text.indexOf('\n', i);
                i = end < 0 ? n : end + 1;
            }
        }
        return out.issues;
    }

    // ---------------------------------------------------------------- XML

    const XML_NAME = /[\p{L}_:][\p{L}\p{N}_:.\u00b7-]*/uy;
    const BAD_AMP = /&(?!(?:#[0-9]+|#x[0-9a-fA-F]+|[\p{L}_:][\p{L}\p{N}_:.-]*);)/u;

    function checkXml(text) {
        const out = collector();
        const locate = createLocator(text);
        const n = text.length;
        const fail = (offset, message) => {
            const at = locate(Math.min(offset, n));
            out.add(at.line, at.column, message);
            return out.issues;
        };
        const stack = [];
        let rootClosed = false;
        let sawRoot = false;
        let i = 0;

        function name() {
            XML_NAME.lastIndex = i;
            const m = XML_NAME.exec(text);
            if (!m) return null;
            i += m[0].length;
            return m[0];
        }
        const space = () => { while (i < n && ' \t\r\n'.includes(text[i])) i++; };

        while (i < n) {
            const lt = text.indexOf('<', i);
            const chunk = text.slice(i, lt < 0 ? n : lt);
            if (chunk !== '') {
                if (stack.length === 0 && chunk.trim() !== '') return fail(i + chunk.search(/\S/), rootClosed ? 'Text after the root element' : 'Text before the root element');
                const amp = BAD_AMP.exec(chunk);
                if (amp) return fail(i + amp.index, 'A bare "&" must be written as &amp;');
                const cd = chunk.indexOf(']]>');
                if (cd >= 0) return fail(i + cd, '"]]>" is not allowed in text');
            }
            if (lt < 0) break;
            i = lt;
            if (text.startsWith('<!--', i)) {
                const end = text.indexOf('-->', i + 4);
                if (end < 0) return fail(i, 'Unterminated comment');
                i = end + 3;
            } else if (text.startsWith('<![CDATA[', i)) {
                if (stack.length === 0) return fail(i, 'A CDATA section must be inside an element');
                const end = text.indexOf(']]>', i + 9);
                if (end < 0) return fail(i, 'Unterminated CDATA section');
                i = end + 3;
            } else if (text.startsWith('<?', i)) {
                const end = text.indexOf('?>', i + 2);
                if (end < 0) return fail(i, 'Unterminated processing instruction');
                i = end + 2;
            } else if (text.startsWith('<!', i)) {
                let depth = 0;
                let quote = '';
                let j = i + 2;
                for (; j < n; j++) {
                    const c = text[j];
                    if (quote) { if (c === quote) quote = ''; continue; }
                    if (c === '"' || c === "'") quote = c;
                    else if (c === '[') depth++;
                    else if (c === ']') depth--;
                    else if (c === '>' && depth <= 0) break;
                }
                if (j >= n) return fail(i, 'Unterminated declaration');
                i = j + 1;
            } else if (text.startsWith('</', i)) {
                const at = i;
                i += 2;
                const tag = name();
                space();
                if (!tag || text[i] !== '>') return fail(at, 'Malformed closing tag');
                i++;
                const top = stack.pop();
                if (!top) return fail(at, 'Closing tag </' + tag + '> has no opening tag');
                if (top.name !== tag) return fail(at, 'Expected </' + top.name + '> (opened on line ' + locate(top.offset).line + ') but found </' + tag + '>');
                if (stack.length === 0) rootClosed = true;
            } else {
                const at = i;
                i++;
                const tag = name();
                if (!tag) return fail(at, 'A "<" must start a tag; write &lt; to show the character');
                if (stack.length === 0) {
                    if (rootClosed) return fail(at, 'Only one root element is allowed');
                    sawRoot = true;
                }
                const attributes = new Set();
                for (;;) {
                    const before = i;
                    space();
                    if (text.startsWith('/>', i)) { i += 2; if (stack.length === 0) rootClosed = true; break; }
                    if (text[i] === '>') {
                        i++;
                        if (stack.length >= MAX_DEPTH) return fail(at, 'Nested more than ' + MAX_DEPTH + ' levels deep');
                        stack.push({ name: tag, offset: at });
                        break;
                    }
                    if (i >= n) return fail(at, 'The tag <' + tag + '> is not closed with ">"');
                    if (i === before) return fail(i, 'Expected a space between attributes');
                    const attributeAt = i;
                    const attribute = name();
                    if (!attribute) return fail(i, 'Expected an attribute name or ">"');
                    if (attributes.has(attribute)) return fail(attributeAt, 'The attribute "' + attribute + '" appears twice');
                    attributes.add(attribute);
                    space();
                    if (text[i] !== '=') return fail(i, 'Expected "=" after the attribute "' + attribute + '"');
                    i++;
                    space();
                    const quote = text[i];
                    if (quote !== '"' && quote !== "'") return fail(i, 'The value of "' + attribute + '" must be in quotes');
                    const end = text.indexOf(quote, i + 1);
                    if (end < 0) return fail(i, 'Unterminated attribute value');
                    const body = text.slice(i + 1, end);
                    if (body.includes('<')) return fail(i + 1 + body.indexOf('<'), 'A "<" is not allowed inside an attribute value; write &lt;');
                    const amp = BAD_AMP.exec(body);
                    if (amp) return fail(i + 1 + amp.index, 'A bare "&" must be written as &amp;');
                    i = end + 1;
                }
            }
        }
        if (stack.length) {
            const top = stack[stack.length - 1];
            return fail(top.offset, 'The tag <' + top.name + '> is never closed');
        }
        if (!sawRoot && text.trim() !== '') return fail(0, 'The file has no root element');
        return out.issues;
    }

    // ---------------------------------------------------------------- YAML (structure check)

    function checkYaml(text) {
        const out = collector();
        const lines = text.split('\n');
        /** Open mapping levels: indent and the keys seen at it. */
        let scopes = [];
        /** Open [ and { across lines: character, line, column. */
        let flow = [];
        /** An open quoted scalar: quote character, line, column. */
        let quote = null;
        let blockParent = -1;

        const addAt = (line, col, message, severity) => out.add(line, col, message, severity);

        /** Reads the part of a line after the key. Handles quotes, flow brackets and comments. */
        function scanValue(raw, from, lineNo) {
            let atStart = true;
            for (let j = from; j < raw.length; j++) {
                const c = raw[j];
                if (quote) {
                    if (quote.ch === '"' && c === '\\') { j++; continue; }
                    if (c === quote.ch) {
                        if (quote.ch === "'" && raw[j + 1] === "'") { j++; continue; }
                        quote = null;
                        atStart = false;
                    }
                    continue;
                }
                if (c === '#' && (j === 0 || /\s/.test(raw[j - 1]))) return;
                if (/\s/.test(c)) { continue; }
                if ((c === '"' || c === "'") && (atStart || flow.length)) { quote = { ch: c, line: lineNo, col: j + 1 }; atStart = false; continue; }
                if ((c === '[' || c === '{') && (atStart || flow.length)) { flow.push({ ch: c, line: lineNo, col: j + 1 }); atStart = true; continue; }
                if (flow.length && (c === ']' || c === '}')) {
                    const open = flow.pop();
                    if ((open.ch === '[') !== (c === ']')) addAt(lineNo, j + 1, 'Found "' + c + '" but "' + open.ch + '" opened on line ' + open.line + ' needs "' + (open.ch === '[' ? ']' : '}') + '"');
                    atStart = false;
                    continue;
                }
                if (flow.length && (c === ',' || (c === ':' && /\s|$/.test(raw[j + 1] || ' ')))) { atStart = true; continue; }
                atStart = false;
            }
        }

        for (let index = 0; index < lines.length && !out.full(); index++) {
            const lineNo = index + 1;
            const raw = lines[index].replace(/\r$/, '');
            const trimmed = raw.trim();

            if (quote) { scanValue(raw, 0, lineNo); continue; }
            if (blockParent >= 0) {
                if (trimmed === '') continue;
                if (raw.length - raw.trimStart().length > blockParent) continue;
                blockParent = -1;
            }
            if (flow.length) { scanValue(raw, 0, lineNo); continue; }
            if (trimmed === '' || trimmed[0] === '#') continue;
            if (raw.startsWith('---') || raw.startsWith('...')) { scopes = []; if (raw.length > 3 && /^---\s+\S/.test(raw)) scanValue(raw, 3, lineNo); continue; }

            const lead = /^[ \t]*/.exec(raw)[0];
            if (lead.includes('\t')) { addAt(lineNo, lead.indexOf('\t') + 1, 'Tabs cannot be used for indentation in YAML; use spaces'); continue; }
            const dashColumn = lead.length;
            let effective = dashColumn;
            let content = raw.slice(dashColumn);
            let dashed = false;
            for (let m = /^-(?:[ ]+|$)/.exec(content); m; m = /^-(?:[ ]+|$)/.exec(content)) {
                dashed = true;
                effective += m[0].length;
                content = content.slice(m[0].length);
            }

            let popped = false;
            while (scopes.length && scopes[scopes.length - 1].indent > dashColumn) { scopes.pop(); popped = true; }
            if (!dashed && popped && scopes.length && scopes[scopes.length - 1].indent !== dashColumn) {
                addAt(lineNo, dashColumn + 1, 'The indentation does not match any line above it', 'warning');
            }

            // A key: quoted, or plain text up to a colon followed by a space or the end of the line.
            let keyText = null;
            let afterKey = effective;
            if (content[0] === '"' || content[0] === "'") {
                const q = content[0];
                let k = 1;
                while (k < content.length) {
                    if (q === '"' && content[k] === '\\') { k += 2; continue; }
                    if (content[k] === q) { if (q === "'" && content[k + 1] === "'") { k += 2; continue; } break; }
                    k++;
                }
                if (k < content.length) {
                    const rest = /^\s*:(?:\s|$)/.exec(content.slice(k + 1));
                    if (rest) { keyText = content.slice(1, k); afterKey = effective + k + 1 + rest[0].length; }
                }
            } else if (content !== '' && !/^[[{|>&*!%@`]/.test(content)) {
                const colon = content.search(/:(?:\s|$)/);
                if (colon > 0) { keyText = content.slice(0, colon).trim(); afterKey = effective + colon + 1; }
            }

            if (keyText !== null) {
                let scope = scopes[scopes.length - 1];
                if (!scope || scope.indent !== effective) { scope = { indent: effective, keys: new Map() }; scopes.push(scope); }
                if (scope.keys.has(keyText)) addAt(lineNo, effective + 1, 'The key "' + keyText + '" is repeated (first on line ' + scope.keys.get(keyText) + ')', 'warning');
                else scope.keys.set(keyText, lineNo);
                const value = raw.slice(afterKey);
                if (/^\s*[|>][+-]?\d*\s*(?:#.*)?$/.test(value)) { blockParent = effective; continue; }
                scanValue(raw, afterKey, lineNo);
            } else {
                if (/^[|>][+-]?\d*\s*(?:#.*)?$/.test(content)) { blockParent = dashed ? dashColumn : effective; continue; }
                scanValue(raw, effective, lineNo);
            }
        }
        if (quote && !out.full()) addAt(quote.line, quote.col, 'The quoted text is never closed');
        for (const open of flow) if (!out.full()) addAt(open.line, open.col, 'The "' + open.ch + '" is never closed');
        return out.issues;
    }

    // ---------------------------------------------------------------- entry point

    const CHECKERS = {
        json: (text) => checkJson(text, false),
        jsonc: (text) => checkJson(text, true),
        yaml: checkYaml,
        toml: checkToml,
        xml: checkXml,
        ini: checkIni,
    };

    /**
     * Checks text with one of the checkers.
     * @param {string} kind 'json', 'jsonc', 'yaml', 'toml', 'xml' or 'ini'
     * @param {string} text with "\n" line breaks
     * @returns {{ issues: Array<{line: number, column: number, message: string, severity: 'error' | 'warning'}>, skipped: boolean }}
     */
    function validate(kind, text) {
        const check = CHECKERS[kind];
        if (!check) return { issues: [], skipped: false };
        if (text.length > MAX_CHARS) return { issues: [], skipped: true };
        try {
            return { issues: check(text), skipped: false };
        } catch (error) {
            return { issues: [{ line: 1, column: 1, message: 'The check could not finish: ' + (error && error.message ? error.message : String(error)), severity: 'warning' }], skipped: false };
        }
    }

    return { validate, MAX_CHARS, MAX_ISSUES, kinds: Object.keys(CHECKERS) };
});
