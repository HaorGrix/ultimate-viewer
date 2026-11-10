/* Code and config converters, part 3: JSON, JSONC and JSON5 read by one small parser and written as strict JSON, formatted or minified.
 * Numbers keep their digits (no rounding). Comments are removed and listed by line so the loss dialog can name them. Nothing is evaluated.
 * Classic script (window.UVCodeJson) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./codeCore.js'));
    else root.UVCodeJson = factory(root.UVCodeCore);
})(typeof self !== 'undefined' ? self : this, function (Core) {
    'use strict';

    const SPACE = /[\s\ufeff\u00a0\u2028\u2029]/;
    const ID_START = /[\p{ID_Start}$_]/u;
    const ID_PART = /[\p{ID_Continue}$‌‍]/u;
    const SIMPLE_ESC = { b: '\b', f: '\f', n: '\n', r: '\r', t: '\t', '"': '"', '\\': '\\', '/': '/' };
    const JSON5_ESC = { v: '\v', 0: '\0', "'": "'" };

    /** dialect: 'json' (strict), 'jsonc' (comments and trailing commas) or 'json5'. Returns { value, comments, duplicates, hex }. */
    function parse(src, dialect) {
        const loose = dialect !== 'json';
        const five = dialect === 'json5';
        const comments = [];
        let i = 0;
        let nodes = 0;
        let duplicates = 0;
        let hex = 0;
        const n = src.length;

        const lineOf = (pos) => { let l = 1; for (let k = src.indexOf('\n'); k >= 0 && k < pos; k = src.indexOf('\n', k + 1)) l++; return l; };
        const err = (what, pos) => Core.fail(what + ' (line ' + lineOf(pos === undefined ? i : pos) + ').', 'invalid');
        const note = (start, end) => comments.push({ line: lineOf(start), text: src.slice(start, end).replace(/\s+/g, ' ').trim().slice(0, 40) });

        function skip() {
            for (;;) {
                while (i < n && SPACE.test(src[i])) i++;
                if (!loose || src[i] !== '/') return;
                if (src[i + 1] === '/') {
                    const s = i;
                    while (i < n && src[i] !== '\n') i++;
                    note(s, i);
                } else if (src[i + 1] === '*') {
                    const s = i;
                    const e = src.indexOf('*/', i + 2);
                    if (e < 0) err('A comment is never closed', s);
                    i = e + 2;
                    note(s, i);
                } else return;
            }
        }

        function hexDigits(count) {
            const h = src.substr(i, count);
            if (h.length !== count || !/^[0-9a-fA-F]+$/.test(h)) err('A character escape is not valid');
            i += count;
            return String.fromCharCode(parseInt(h, 16));
        }

        function string(quote) {
            const start = i;
            i++;
            let out = '';
            for (;;) {
                if (i >= n) err('A string is never closed', start);
                const c = src[i++];
                if (c === quote) return out;
                if (c === '\n' || c === '\r' || (!five && c < ' ')) err('A string contains a raw line break or control character', i - 1);
                if (c !== '\\') { out += c; continue; }
                const e = src[i++];
                if (e === undefined) err('A string is never closed', start);
                if (e === 'u') out += hexDigits(4);
                else if (SIMPLE_ESC[e] !== undefined && (e !== '"' || quote === '"' || five)) out += SIMPLE_ESC[e];
                else if (five && e === 'x') out += hexDigits(2);
                else if (five && e === '0' && !/\d/.test(src[i] || '')) out += '\0';
                else if (five && JSON5_ESC[e] !== undefined && e !== '0') out += JSON5_ESC[e];
                else if (five && (e === '\n' || e === '\u2028' || e === '\u2029')) continue;
                else if (five && e === '\r') { if (src[i] === '\n') i++; } else if (five && !/[0-9a-zA-Z]/.test(e)) out += e;
                else err('A string has an unknown escape', i - 1);
            }
        }

        function number() {
            const start = i;
            let sign = '';
            if (loose && five && (src[i] === '+' || src[i] === '-')) { if (src[i] === '-') sign = '-'; i++; } else if (src[i] === '-') { sign = '-'; i++; }
            if (five && (src.startsWith('Infinity', i) || src.startsWith('NaN', i))) err('JSON cannot hold Infinity or NaN', start);
            if (five && /^0[xX][0-9a-fA-F]+/.test(src.slice(i, i + 40))) {
                const m = /^0[xX][0-9a-fA-F]+/.exec(src.slice(i, i + 40));
                i += m[0].length;
                hex++;
                return { n: sign + BigInt(m[0]).toString() };
            }
            const m = (five ? /^(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?/ : /^(0|[1-9]\d*)(?:\.(\d+))?(?:[eE]([+-]?\d+))?/).exec(src.slice(i, i + 4096));
            if (!m || (m[0] === '' ) || (five && !m[1] && !m[2])) err('A number is not valid', start);
            if (five && m[1].length > 1 && m[1][0] === '0') err('A number has a leading zero', start);
            i += m[0].length;
            if (!five && /^[0-9.eE]/.test(src[i] || '')) err('A number is not valid', start);
            const int = m[1] || '0';
            return { n: sign + int + (m[2] ? '.' + m[2] : '') + (m[3] ? 'e' + m[3] : '') };
        }

        function key() {
            const c = src[i];
            if (c === '"' || (five && c === "'")) return string(c);
            if (five && ID_START.test(c || '')) {
                const s = i;
                while (i < n && ID_PART.test(src[i])) i++;
                return src.slice(s, i);
            }
            return err('An object key must be a quoted string');
        }

        function value(depth) {
            if (depth > Core.LIMITS.depth) Core.fail('The file is nested too deeply to convert.', 'too-deep');
            if (++nodes > Core.LIMITS.nodes) Core.fail('The file has too many values to convert.', 'too-large');
            skip();
            const c = src[i];
            if (c === undefined) return err('The file ends before a value');
            if (c === '{') {
                i++;
                const entries = [];
                const seen = new Set();
                for (;;) {
                    skip();
                    if (src[i] === '}') { i++; break; }
                    const k = key();
                    if (seen.has(k)) duplicates++;
                    seen.add(k);
                    skip();
                    if (src[i] !== ':') err('A colon is missing after a key');
                    i++;
                    entries.push([k, value(depth + 1)]);
                    skip();
                    if (src[i] === ',') {
                        i++;
                        skip();
                        if (src[i] === '}') { if (!loose) err('A trailing comma is not allowed in strict JSON'); i++; break; }
                    } else if (src[i] === '}') { i++; break; } else err('A comma or closing brace is missing');
                }
                return { o: entries };
            }
            if (c === '[') {
                i++;
                const items = [];
                for (;;) {
                    skip();
                    if (src[i] === ']') { i++; break; }
                    items.push(value(depth + 1));
                    skip();
                    if (src[i] === ',') {
                        i++;
                        skip();
                        if (src[i] === ']') { if (!loose) err('A trailing comma is not allowed in strict JSON'); i++; break; }
                    } else if (src[i] === ']') { i++; break; } else err('A comma or closing bracket is missing');
                }
                return items;
            }
            if (c === '"' || (five && c === "'")) return string(c);
            if (src.startsWith('true', i) && !ID_PART.test(src[i + 4] || '')) { i += 4; return true; }
            if (src.startsWith('false', i) && !ID_PART.test(src[i + 5] || '')) { i += 5; return false; }
            if (src.startsWith('null', i) && !ID_PART.test(src[i + 4] || '')) { i += 4; return null; }
            if (c === '-' || /\d/.test(c) || (five && (c === '+' || c === '.' || c === 'I' || c === 'N'))) return number();
            return err('An unexpected character ' + JSON.stringify(c));
        }

        const result = value(0);
        skip();
        if (i < n) err('Extra content after the end of the value');
        return { value: result, comments, duplicates, hex };
    }

    function write(v, indent, level, out) {
        if (v === null || typeof v === 'boolean') { out.push(String(v)); return; }
        if (typeof v === 'string') { out.push(JSON.stringify(v)); return; }
        if (Array.isArray(v)) {
            if (!v.length) { out.push('[]'); return; }
            out.push('[');
            v.forEach((item, k) => {
                if (k) out.push(',');
                if (indent) out.push('\n' + indent.repeat(level + 1));
                write(item, indent, level + 1, out);
            });
            if (indent) out.push('\n' + indent.repeat(level));
            out.push(']');
            return;
        }
        if (v.n !== undefined) { out.push(v.n); return; }
        if (!v.o.length) { out.push('{}'); return; }
        out.push('{');
        v.o.forEach(([k, item], idx) => {
            if (idx) out.push(',');
            if (indent) out.push('\n' + indent.repeat(level + 1));
            out.push(JSON.stringify(k), indent ? ': ' : ':');
            write(item, indent, level + 1, out);
        });
        if (indent) out.push('\n' + indent.repeat(level));
        out.push('}');
    }

    /** Strict JSON text for a parsed value: pretty (two spaces, final newline) or minified. */
    function stringify(value, pretty) {
        const out = [];
        write(value, pretty ? '  ' : '', 0, out);
        return out.join('') + (pretty ? '\n' : '');
    }

    /** Loss warnings for a parse result. */
    function warningsOf(parsed) {
        const w = [];
        if (parsed.comments.length) {
            const shown = parsed.comments.slice(0, 5).map((c) => 'line ' + c.line + ' "' + c.text + '"').join('; ');
            w.push(parsed.comments.length + ' comment(s) were removed because JSON cannot hold comments: ' + shown + (parsed.comments.length > 5 ? '; and ' + (parsed.comments.length - 5) + ' more.' : '.'));
        }
        if (parsed.duplicates) w.push(parsed.duplicates + ' duplicate key(s) were kept as written. Most programs keep only the last one.');
        if (parsed.hex) w.push(parsed.hex + ' hexadecimal number(s) were written as decimal.');
        return w;
    }

    return { parse, stringify, warningsOf };
});
