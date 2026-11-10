/* Tree editing, pure logic: changes one value, adds or deletes a key or an array item in JSON, JSON with comments or JSON5 text.
 * The change is a splice of the original text at the exact place of the value, so comments, indentation, key order and every
 * other byte stay as they were. Paths are arrays of keys and indexes (never evaluated, never used to build objects), so a key
 * such as "__proto__" is only text. Every result is read again before it is returned, and a result that would not be valid
 * is refused. Also builds the line diff shown before a change is applied.
 * No DOM. Loaded as a classic script (window.UVTreeEdit) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./treeCore.js'));
    else root.UVTreeEdit = factory(root.UVTreeCore);
})(typeof self !== 'undefined' ? self : this, function (Core) {
    'use strict';

    const LIMITS = Object.freeze({ maxChars: 3000000, maxDepth: 64, maxNodes: 200000, maxString: 1000000, maxKey: 10000, maxPath: 64 });
    /** The reader modes whose text can be edited in place. */
    const MODES = Object.freeze(['json', 'jsonc', 'json5']);
    const NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
    const NUM_SCAN = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
    const NUM_SCAN5 = /[+-]?(?:0[xX][0-9a-fA-F]+|Infinity|NaN|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/y;
    const WORD = /[A-Za-z_$][A-Za-z0-9_$\u00a0-\uffff]*/y;
    const SPACE = /\s/;

    /** A problem the person can fix (bad input, a path that does not exist). */
    class EditError extends Error {}

    const fail = (message) => { throw new EditError(message); };

    // ---- reading with positions ----------------------------------------------------------------------

    /**
     * Reads the text into nodes that know where they start and end: { type, start, end, members (objects), items (arrays) }.
     * A member is { key, keyStart, value }. Throws EditError on a limit or a syntax problem.
     */
    function parseSpans(text, mode) {
        if (!MODES.includes(mode)) fail('This format cannot be edited in the tree.');
        if (text.length > LIMITS.maxChars) fail('The file is too large to edit in the tree. Use Code mode.');
        const loose = mode !== 'json';
        const json5 = mode === 'json5';
        const n = text.length;
        let i = 0;
        let count = 0;
        const bad = (message) => fail(message + ' (at character ' + (i + 1) + ')');

        function skip() {
            for (;;) {
                const c = text.charCodeAt(i);
                if (c === 32 || c === 9 || c === 10 || c === 13 || c === 0xfeff || c === 0xa0) { i++; continue; }
                if (c === 47) {
                    if (!loose) bad('Comments are not allowed in JSON');
                    const d = text[i + 1];
                    if (d === '/') { const e = text.indexOf('\n', i); i = e < 0 ? n : e + 1; continue; }
                    if (d === '*') { const e = text.indexOf('*/', i + 2); if (e < 0) bad('A comment is not closed'); i = e + 2; continue; }
                    bad('Unexpected "/"');
                }
                return;
            }
        }

        function quoted() {
            const q = text[i];
            const start = ++i;
            let escaped = false;
            for (;;) {
                if (i >= n) bad('A string is not closed');
                const c = text[i];
                if (c === q) break;
                if (c === '\\') { escaped = true; i += 2; continue; }
                if (c === '\n' && !json5) bad('A string contains a line break');
                i++;
            }
            const body = text.slice(start, i);
            i++;
            return escaped ? Core.decodeEscapes(body) : body;
        }

        function value(depth) {
            skip();
            if (i >= n) bad('Unexpected end of text');
            if (++count > LIMITS.maxNodes) fail('The file has too many values to edit in the tree. Use Code mode.');
            if (depth > LIMITS.maxDepth) fail('The file is nested too deeply to edit in the tree. Use Code mode.');
            const c = text[i];
            const start = i;
            if (c === '{') return object(start, depth);
            if (c === '[') return array(start, depth);
            if (c === '"' || (c === "'" && json5)) { quoted(); return { type: 'string', start, end: i }; }
            if (text.startsWith('true', i)) { i += 4; return { type: 'boolean', start, end: i }; }
            if (text.startsWith('false', i)) { i += 5; return { type: 'boolean', start, end: i }; }
            if (text.startsWith('null', i)) { i += 4; return { type: 'null', start, end: i }; }
            const re = json5 ? NUM_SCAN5 : NUM_SCAN;
            re.lastIndex = i;
            const m = re.exec(text);
            if (!m) bad('Unexpected character "' + c + '"');
            i += m[0].length;
            return { type: 'number', start, end: i };
        }

        function object(start, depth) {
            const node = { type: 'object', start, end: 0, members: [] };
            i++;
            for (;;) {
                skip();
                if (i >= n) bad('An object is not closed');
                if (text[i] === '}') { i++; node.end = i; return node; }
                const keyStart = i;
                let key;
                if (text[i] === '"' || (text[i] === "'" && json5)) key = quoted();
                else if (json5) {
                    WORD.lastIndex = i;
                    const m = WORD.exec(text);
                    if (!m) bad('Expected a property name');
                    key = m[0];
                    i += key.length;
                } else bad('Expected a property name in double quotes');
                skip();
                if (text[i] !== ':') bad('Expected ":" after a property name');
                i++;
                node.members.push({ key, keyStart, value: value(depth + 1) });
                skip();
                if (text[i] === ',') {
                    i++;
                    if (!loose) { skip(); if (text[i] === '}') bad('A trailing comma is not allowed in JSON'); }
                } else if (text[i] !== '}') bad('Expected "," or "}"');
            }
        }

        function array(start, depth) {
            const node = { type: 'array', start, end: 0, items: [] };
            i++;
            for (;;) {
                skip();
                if (i >= n) bad('An array is not closed');
                if (text[i] === ']') { i++; node.end = i; return node; }
                node.items.push(value(depth + 1));
                skip();
                if (text[i] === ',') {
                    i++;
                    if (!loose) { skip(); if (text[i] === ']') bad('A trailing comma is not allowed in JSON'); }
                } else if (text[i] !== ']') bad('Expected "," or "]"');
            }
        }

        const rootNode = value(0);
        skip();
        if (i < n) bad('Unexpected content after the value');
        return rootNode;
    }

    // ---- paths ----------------------------------------------------------------------------------------

    /** Checks a path (array of keys and indexes) and finds the node and its parent. */
    function resolve(rootNode, path) {
        if (!Array.isArray(path) || path.length > LIMITS.maxPath) fail('That path is not valid.');
        let node = rootNode;
        let parent = null;
        let slot = null;
        for (const step of path) {
            if (typeof step === 'number') {
                if (node.type !== 'array' || !Number.isInteger(step) || step < 0 || step >= node.items.length) fail('There is no item ' + String(step) + ' at that place.');
                parent = node;
                slot = { index: step, start: node.items[step].start };
                node = node.items[step];
            } else if (typeof step === 'string') {
                if (node.type !== 'object') fail('There is no key "' + shorten(step) + '" at that place.');
                const found = [];
                for (let k = 0; k < node.members.length; k++) if (node.members[k].key === step) found.push(k);
                if (found.length === 0) fail('There is no key "' + shorten(step) + '" at that place.');
                if (found.length > 1) fail('The key "' + shorten(step) + '" appears more than once here, so the tree cannot tell which one to change. Use Code mode.');
                parent = node;
                slot = { index: found[0], start: node.members[found[0]].keyStart };
                node = node.members[found[0]].value;
            } else fail('That path is not valid.');
        }
        return { node, parent, slot };
    }

    function shorten(s) { return s.length > 60 ? s.slice(0, 60) + '...' : s; }

    /** The path of a tree node (treeCore nodes) as an array of keys and indexes; the root gives []. Null when the chain is malformed. */
    function pathKeys(node) {
        const out = [];
        for (let n = node, guard = 0; n && n.p; n = n.p) {
            if (++guard > LIMITS.maxDepth + 2 || (typeof n.k !== 'string' && typeof n.k !== 'number')) return null;
            out.unshift(n.k);
        }
        return out;
    }

    /** A path as readable text, for messages and the diff title. */
    function describePath(path) {
        let out = '$';
        for (const step of path) out += typeof step === 'number' ? '[' + step + ']' : /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(step) ? '.' + step : '[' + JSON.stringify(shorten(step)) + ']';
        return out;
    }

    // ---- values ---------------------------------------------------------------------------------------

    /**
     * The text for a new value. `spec` is { type: 'string'|'number'|'boolean'|'null'|'object'|'array', value }.
     * Strings are written with JSON escapes (valid in all three modes); a number must be plain decimal JSON; objects and arrays start empty.
     */
    function valueText(spec) {
        if (!spec || typeof spec.type !== 'string') fail('Choose a type for the value.');
        switch (spec.type) {
            case 'string': {
                const s = typeof spec.value === 'string' ? spec.value : '';
                if (s.length > LIMITS.maxString) fail('The text is too long.');
                return JSON.stringify(s);
            }
            case 'number': {
                const raw = typeof spec.value === 'string' ? spec.value.trim() : '';
                if (!NUMBER.test(raw) || !Number.isFinite(Number(raw))) fail('"' + shorten(raw) + '" is not a valid number. Use digits, an optional minus sign, a decimal part or an exponent.');
                return raw;
            }
            case 'boolean': {
                const raw = typeof spec.value === 'string' ? spec.value.trim() : '';
                if (raw !== 'true' && raw !== 'false') fail('A boolean must be true or false.');
                return raw;
            }
            case 'null': return 'null';
            case 'object': return '{}';
            case 'array': return '[]';
            default: return fail('That type cannot be written.');
        }
    }

    // ---- operations -----------------------------------------------------------------------------------

    function verify(after, mode) {
        try {
            parseSpans(after, mode);
            if (mode === 'json') JSON.parse(after);
        } catch (error) {
            if (error instanceof EditError) fail('That change would make the file invalid, so it was not made: ' + error.message);
            fail('That change would make the file invalid, so it was not made.');
        }
        return after;
    }

    const splice = (text, from, to, insert) => text.slice(0, from) + insert + text.slice(to);

    function whitespaceBefore(text, at) {
        let s = at;
        while (s > 0 && SPACE.test(text[s - 1])) s--;
        return text.slice(s, at);
    }

    function indentUnit(text) {
        const m = /\n([ \t]+)\S/.exec(text);
        return m ? m[1] : '  ';
    }

    function lineIndent(text, at) {
        const lineStart = text.lastIndexOf('\n', at - 1) + 1;
        const m = /^[ \t]*/.exec(text.slice(lineStart, at));
        return m ? m[0] : '';
    }

    function run(text, mode, fn) {
        try {
            return { ok: true, text: verify(fn(parseSpans(text, mode)), mode) };
        } catch (error) {
            if (error instanceof EditError) return { ok: false, error: error.message };
            throw error;
        }
    }

    /** Replaces a string, number, boolean or null with another scalar. A container cannot be replaced (delete it instead). */
    function setValue(text, mode, path, spec) {
        return run(text, mode, (rootNode) => {
            const { node } = resolve(rootNode, path);
            if (node.type === 'object' || node.type === 'array') fail('An object or an array cannot be replaced by a value. Delete it and add a new one.');
            if (spec && (spec.type === 'object' || spec.type === 'array')) fail('Use Add to create an object or an array.');
            return splice(text, node.start, node.end, valueText(spec));
        });
    }

    /** Adds `key` (objects) or an item (arrays, `key` ignored) at the end of the container at `path`. */
    function addEntry(text, mode, path, key, spec) {
        return run(text, mode, (rootNode) => {
            const { node } = resolve(rootNode, path);
            if (node.type !== 'object' && node.type !== 'array') fail('Values can only be added inside an object or an array.');
            const body = valueText(spec);
            let entry = body;
            if (node.type === 'object') {
                if (typeof key !== 'string' || key === '') fail('Enter a key.');
                if (key.length > LIMITS.maxKey) fail('The key is too long.');
                if (node.members.some((m) => m.key === key)) fail('The key "' + shorten(key) + '" already exists here.');
                entry = JSON.stringify(key) + ': ' + body;
            }
            const list = node.type === 'object' ? node.members : node.items;
            if (list.length > 0) {
                const last = list[list.length - 1];
                const lastValue = node.type === 'object' ? last.value : last;
                const gap = whitespaceBefore(text, node.type === 'object' ? last.keyStart : last.start);
                return splice(text, lastValue.end, lastValue.end, ',' + gap + entry);
            }
            const inner = text.slice(node.start + 1, node.end - 1);
            if (inner.trim() !== '') return splice(text, node.end - 1, node.end - 1, entry);
            if (!inner.includes('\n')) return splice(text, node.start + 1, node.end - 1, entry);
            const base = lineIndent(text, node.start);
            return splice(text, node.start + 1, node.end - 1, '\n' + base + indentUnit(text) + entry + '\n' + base);
        });
    }

    /** Removes the key or item at `path`, with one comma. The document root cannot be removed. */
    function deleteEntry(text, mode, path) {
        return run(text, mode, (rootNode) => {
            if (!Array.isArray(path) || path.length === 0) fail('The whole document cannot be deleted.');
            const { node, parent, slot } = resolve(rootNode, path);
            const isObject = parent.type === 'object';
            const list = isObject ? parent.members : parent.items;
            const at = slot.index;
            const endOf = (entry) => (isObject ? entry.value.end : entry.end);
            const startOf = (entry) => (isObject ? entry.keyStart : entry.start);
            if (at + 1 < list.length) return splice(text, startOf(list[at]), startOf(list[at + 1]), '');
            if (at > 0) return splice(text, endOf(list[at - 1]), node.end, '');
            let to = node.end;
            let k = to;
            while (k < text.length && SPACE.test(text[k])) k++;
            if (text[k] === ',') to = k + 1;
            return splice(text, startOf(list[at]), to, '');
        });
    }

    // ---- diff -----------------------------------------------------------------------------------------

    /**
     * The lines that differ between two texts: the common start and end are cut away, a few lines of context are kept.
     * Returns { lines: [{ kind: ' '|'-'|'+', line, text }], removed, added, truncated }. `line` is 1-based in the old text for
     * ' ' and '-', in the new text for '+'.
     */
    function lineDiff(before, after, options) {
        const context = options && options.context !== undefined ? options.context : 2;
        const max = options && options.max !== undefined ? options.max : 200;
        const a = before.split('\n');
        const b = after.split('\n');
        let p = 0;
        while (p < a.length && p < b.length && a[p] === b[p]) p++;
        let s = 0;
        while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
        const lines = [];
        for (let k = Math.max(0, p - context); k < p; k++) lines.push({ kind: ' ', line: k + 1, text: a[k] });
        const removed = a.length - p - s;
        const added = b.length - p - s;
        let budget = max;
        let truncated = false;
        for (let k = 0; k < removed; k++) { if (budget-- <= 0) { truncated = true; break; } lines.push({ kind: '-', line: p + k + 1, text: a[p + k] }); }
        for (let k = 0; k < added; k++) { if (budget-- <= 0) { truncated = true; break; } lines.push({ kind: '+', line: p + k + 1, text: b[p + k] }); }
        for (let k = 0; k < context && k < s; k++) lines.push({ kind: ' ', line: a.length - s + k + 1, text: a[a.length - s + k] });
        return { lines, removed, added, truncated };
    }

    return { LIMITS, MODES, EditError, parseSpans, pathKeys, describePath, valueText, setValue, addEntry, deleteEntry, lineDiff };
});
