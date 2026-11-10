/* Tree editing for TOML. The file is read into a map of table headers and key lines with their offsets, and a change is a splice
 * of the original text on the lines it touches: comments, blank lines, key order and quoting stay as they were. Keys under
 * [table] and [[array of tables]] headers and dotted keys are found by path. Arrays and inline tables are values: they can be
 * replaced as a whole or deleted, and a single line array or inline table can receive a new item. Paths are arrays of keys and
 * indexes, only compared with text. Each function returns { text, warnings } or throws EditError.
 * No DOM. Loaded as a classic script (window.UVTreeEditToml) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./treeEditKit.js'), require('./treeCore.js'), require('./treeFormats.js'));
    else root.UVTreeEditToml = factory(root.UVTreeEditKit, root.UVTreeCore, root.UVTreeFormats);
})(typeof self !== 'undefined' ? self : this, function (Kit, Core, Formats) {
    'use strict';

    const { fail, shorten, splice, insertAfterLine, removeLines, eolOf, LIMITS } = Kit;
    const { TOML_NUM, TOML_DATE } = Formats.tomlText;
    const INLINE_MESSAGE = 'That place is inside an inline array or table ({...} or [...]). Edit it in Code mode, or replace the whole value.';

    const samePath = (a, b) => a.length === b.length && a.every((s, k) => s === b[k]);
    const startsWith = (path, prefix) => path.length >= prefix.length && prefix.every((s, k) => s === path[k]);

    /** Reads the text into { leaves, tables }. Throws EditError for text it cannot place. */
    function parse(text) {
        const n = text.length;
        const leaves = [];
        const tables = [];
        const arrays = new Map();
        let tableIndex = -1;
        let tablePath = [];
        let i = 0;
        let count = 0;
        const t0 = Date.now();
        const lineEndOf = (at) => { const nl = text.indexOf('\n', at); const e = nl < 0 ? n : nl; return e > at && text[e - 1] === '\r' ? e - 1 : e; };
        const spaces = () => { while (i < n && (text[i] === ' ' || text[i] === '\t')) i++; };
        const tick = () => {
            if (++count > LIMITS.maxNodes) fail('This file has too many entries to edit in the tree.');
            if ((count & 1023) === 0 && Date.now() - t0 > LIMITS.maxMs) fail('Reading the file took too long.');
        };

        /** End of a quoted string that starts at `at` (offset after the closing quote). */
        function stringEnd(at) {
            const q = text[at];
            if (text.startsWith(q + q + q, at)) {
                let j = at + 3;
                for (; j < n; j++) {
                    if (q === '"' && text[j] === '\\') { j++; continue; }
                    if (text.startsWith(q + q + q, j)) { let extra = 0; while (text[j + 3 + extra] === q && extra < 2) extra++; return j + 3 + extra; }
                }
                return fail('A multi-line string is not closed.');
            }
            for (let j = at + 1; j < n; j++) {
                if (text[j] === '\n') break;
                if (q === '"' && text[j] === '\\') { j++; continue; }
                if (text[j] === q) return j + 1;
            }
            return fail('A string is not closed.');
        }

        /** End and kind of the value that starts at `at`. */
        function valueEnd(at) {
            const c = text[at];
            if (c === '"' || c === "'") return { end: stringEnd(at), kind: 'string' };
            if (c === '[' || c === '{') {
                let depth = 0;
                for (let j = at; j < n; j++) {
                    const d = text[j];
                    if (d === '"' || d === "'") { j = stringEnd(j) - 1; continue; }
                    if (d === '#') { while (j < n && text[j] !== '\n') j++; continue; }
                    if (d === '[' || d === '{') depth++;
                    else if ((d === ']' || d === '}') && --depth === 0) return { end: j + 1, kind: c === '[' ? 'array' : 'inline' };
                }
                return fail('An array or inline table is not closed.');
            }
            let j = at;
            while (j < n && !/[\s,\]}#]/.test(text[j])) j++;
            if (text[j] === ' ' && /^\d{4}-\d\d-\d\d$/.test(text.slice(at, j)) && /^ \d\d:\d\d/.test(text.slice(j, j + 6))) { j++; while (j < n && !/[\s,\]}#]/.test(text[j])) j++; }
            const word = text.slice(at, j);
            if (word === 'true' || word === 'false') return { end: j, kind: 'boolean' };
            if (TOML_DATE.test(word)) return { end: j, kind: 'datetime' };
            if (TOML_NUM.test(word)) return { end: j, kind: 'number' };
            return fail('Not a valid value: ' + shorten(word));
        }

        function keyParts() {
            const parts = [];
            for (;;) {
                spaces();
                if (text[i] === '"' || text[i] === "'") {
                    const end = stringEnd(i);
                    const body = text.slice(i + 1, end - 1);
                    parts.push(text[i] === '"' ? Core.decodeEscapes(body) : body);
                    i = end;
                } else {
                    const m = /^[A-Za-z0-9_-]+/.exec(text.slice(i, i + 256));
                    if (!m) fail('Expected a key.');
                    parts.push(m[0]);
                    i += m[0].length;
                }
                spaces();
                if (text[i] === '.') { i++; continue; }
                return parts;
            }
        }

        /** The full path of `parts` below `base`, with the index of the latest table for every array of tables on the way. */
        function resolveParts(base, parts, asArrayItem) {
            const out = base.slice();
            parts.forEach((part, j) => {
                out.push(part);
                const key = JSON.stringify(out);
                const lastPart = j === parts.length - 1;
                if (lastPart && asArrayItem) { const k = arrays.get(key) || 0; arrays.set(key, k + 1); out.push(k); } else if (arrays.has(key)) out.push(arrays.get(key) - 1);
            });
            return out;
        }

        function restOfLine() {
            spaces();
            if (text[i] === '#') i = lineEndOf(i);
            if (i < n && text[i] !== '\n' && text[i] !== '\r') fail('Expected the end of the line.');
        }

        while (i < n) {
            tick();
            const lineStart = i;
            spaces();
            if (i >= n) break;
            if (text[i] === '\n' || text[i] === '\r') { i++; continue; }
            if (text[i] === '#') { i = lineEndOf(i); continue; }
            if (text[i] === '[') {
                const isArray = text[i + 1] === '[';
                i += isArray ? 2 : 1;
                const parts = keyParts();
                spaces();
                if (!text.startsWith(isArray ? ']]' : ']', i)) fail('Expected "' + (isArray ? ']]' : ']') + '" to close the table name.');
                i += isArray ? 2 : 1;
                const headerEnd = lineEndOf(i);
                restOfLine();
                tablePath = resolveParts([], parts, isArray);
                tables.push({ path: tablePath, isArray, headerStart: lineStart, headerEnd, bodyEnd: headerEnd });
                tableIndex = tables.length - 1;
                continue;
            }
            const parts = keyParts();
            spaces();
            if (text[i] !== '=') fail('Expected "=" after a key.');
            i++;
            spaces();
            const valStart = i;
            const v = valueEnd(i);
            i = v.end;
            const lineEnd = lineEndOf(i - 1);
            restOfLine();
            leaves.push({ path: resolveParts(tablePath, parts, false), keyPath: parts, kind: v.kind, lineStart, lineEnd, valStart, valEnd: v.end, table: tableIndex, keyStart: lineStart });
            if (tableIndex >= 0) tables[tableIndex].bodyEnd = lineEnd;
        }
        return { leaves, tables };
    }

    /** What a path points at: { kind: 'leaf'|'table'|'group'|'tarray', leaf?, table? }. */
    function locate(parsed, path) {
        Kit.checkPath(path);
        const { leaves, tables } = parsed;
        const hitLeaves = leaves.filter((l) => samePath(l.path, path));
        if (hitLeaves.length > 1) fail('The key "' + shorten(String(path[path.length - 1])) + '" appears more than once here, so the tree cannot tell which one to change. Use Code mode.');
        if (hitLeaves.length === 1) return { kind: 'leaf', leaf: hitLeaves[0] };
        if (leaves.some((l) => (l.kind === 'array' || l.kind === 'inline') && l.path.length < path.length && startsWith(path, l.path))) fail(INLINE_MESSAGE);
        const hitTables = tables.filter((t) => samePath(t.path, path));
        if (hitTables.length > 1) fail('That table appears more than once, so the tree cannot tell which one to change. Use Code mode.');
        if (hitTables.length === 1) return { kind: 'table', table: hitTables[0] };
        if (tables.some((t) => t.isArray && t.path.length === path.length + 1 && startsWith(t.path, path))) return { kind: 'tarray' };
        if (leaves.some((l) => startsWith(l.path, path)) || tables.some((t) => startsWith(t.path, path))) return { kind: 'group' };
        return fail('There is no key "' + shorten(String(path[path.length - 1])) + '" at that place.');
    }

    const keyText = (key) => {
        if (typeof key !== 'string' || key === '') fail('Enter a key.');
        if (key.length > LIMITS.maxKey) fail('The key is too long.');
        return /^[A-Za-z0-9_-]+$/.test(key) ? key : Kit.quoted(key);
    };

    function valueText(spec, style) {
        if (!spec || typeof spec.type !== 'string') fail('Choose a type for the value.');
        switch (spec.type) {
            case 'string': {
                const s = typeof spec.value === 'string' ? spec.value : '';
                if (style === 'literal' && !s.includes("'") && !Kit.hasControl(s, true) && s.length <= LIMITS.maxString) return "'" + s + "'";
                return Kit.quoted(s);
            }
            case 'number': return Kit.numberText(spec.value);
            case 'boolean': return Kit.booleanText(spec.value);
            case 'datetime': {
                const raw = typeof spec.value === 'string' ? spec.value.trim() : '';
                if (!TOML_DATE.test(raw)) fail('"' + shorten(raw) + '" is not a TOML date or time, for example 2024-05-01 or 2024-05-01T10:30:00Z.');
                return raw;
            }
            case 'array': return '[]';
            default: return fail('That type cannot be written here.');
        }
    }

    function setValue(text, path, spec) {
        const parsed = parse(text);
        const hit = locate(parsed, path);
        if (hit.kind !== 'leaf' || ['array', 'inline'].includes(hit.leaf.kind)) fail('Choose a text, number, boolean or date row. To change a table or an array, add or delete rows inside it.');
        if (spec && (spec.type === 'object' || spec.type === 'array')) fail('Use Add to create a table or an array.');
        const leaf = hit.leaf;
        const warnings = [];
        if (text.slice(leaf.valStart, leaf.valEnd).includes('\n')) warnings.push('The value was written over several lines. It is now on one line.');
        const style = text[leaf.valStart] === "'" && !text.startsWith("'''", leaf.valStart) ? 'literal' : '';
        return { text: splice(text, leaf.valStart, leaf.valEnd, valueText(spec, style)), warnings };
    }

    function headerFor(path, key) {
        const names = path.concat([key]);
        names.forEach((s, k) => { if (typeof s === 'number') fail('A new table can only be added under the last [[table]] of its list.'); void k; });
        return '[' + names.map(keyText).join('.') + ']';
    }

    function addEntry(text, path, key, spec) {
        const parsed = parse(text);
        const { leaves, tables } = parsed;
        const eol = eolOf(text);
        const isTable = spec && spec.type === 'object';
        const hit = path.length === 0 ? { kind: 'root' } : locate(parsed, path);
        if (hit.kind === 'leaf') return addToInline(text, hit.leaf, key, spec);
        if (hit.kind === 'tarray') {
            if (!isTable) fail('Only a new table can be added to a list of [[tables]].');
            const last = tables.filter((t) => startsWith(t.path, path)).reduce((m, t) => Math.max(m, t.bodyEnd), 0);
            const name = '[[' + path.map(keyText).join('.') + ']]';
            return { text: insertAfterLine(insertAfterLine(text, last, ''), last + eol.length, name), warnings: [] };
        }
        if (hit.kind === 'group') fail('That table has no header of its own, so a key cannot be placed in it here. Use Code mode.');
        const target = path.concat([key]);
        if (typeof key !== 'string' || key === '') fail('Enter a key.');
        if (leaves.some((l) => startsWith(l.path, target)) || tables.some((t) => startsWith(t.path, target))) fail('The key "' + shorten(key) + '" already exists here.');
        if (isTable) {
            const header = headerFor(path, key);
            const within = tables.filter((t) => startsWith(t.path, path)).map((t) => t.bodyEnd);
            const end = within.length ? Math.max(...within) : tables.reduce((m, t) => Math.max(m, t.bodyEnd), leaves.reduce((m, l) => Math.max(m, l.lineEnd), 0));
            if (text.trim() === '') return { text: header + eol, warnings: [] };
            return { text: insertAfterLine(insertAfterLine(text, end, ''), end + eol.length, header), warnings: [] };
        }
        const line = keyText(key) + ' = ' + valueText(spec, '');
        if (hit.kind === 'table') {
            const own = leaves.filter((l) => l.table === tables.indexOf(hit.table));
            return { text: insertAfterLine(text, own.length ? own[own.length - 1].lineEnd : hit.table.headerEnd, line), warnings: [] };
        }
        const root = leaves.filter((l) => l.table === -1);
        if (root.length) return { text: insertAfterLine(text, root[root.length - 1].lineEnd, line), warnings: [] };
        if (tables.length) return { text: splice(text, tables[0].headerStart, tables[0].headerStart, line + eol + eol), warnings: [] };
        return { text: text.trim() === '' ? line + eol : insertAfterLine(text, text.replace(/\s+$/, '').length, line), warnings: [] };
    }

    /** Adds an item to a single line array or inline table. */
    function addToInline(text, leaf, key, spec) {
        if (leaf.kind !== 'array' && leaf.kind !== 'inline') fail('Values can only be added inside a table, an array or an inline table.');
        const body = text.slice(leaf.valStart, leaf.valEnd);
        if (body.includes('\n') || body.includes('#')) fail('This array or inline table spans several lines. Add to it in Code mode.');
        if (spec && spec.type === 'object') fail('A table cannot be added inside an inline array or table.');
        const inner = body.slice(1, -1).trim();
        const isArray = leaf.kind === 'array';
        const entry = isArray ? valueText(spec, '') : keyText(key) + ' = ' + valueText(spec, '');
        const next = isArray ? '[' + (inner ? inner.replace(/,\s*$/, '') + ', ' : '') + entry + ']' : '{ ' + (inner ? inner.replace(/,\s*$/, '') + ', ' : '') + entry + ' }';
        return { text: splice(text, leaf.valStart, leaf.valEnd, next), warnings: [] };
    }

    function deleteEntry(text, path) {
        if (!Array.isArray(path) || path.length === 0) fail('The whole document cannot be deleted.');
        const parsed = parse(text);
        const hit = locate(parsed, path);
        const { leaves, tables } = parsed;
        const ranges = [];
        const warnings = [];
        if (hit.kind === 'leaf') ranges.push([hit.leaf.lineStart, hit.leaf.lineEnd]);
        else {
            tables.filter((t) => startsWith(t.path, path)).forEach((t) => ranges.push([t.headerStart, t.bodyEnd]));
            leaves.filter((l) => startsWith(l.path, path) && (l.table < 0 || !startsWith(tables[l.table].path, path))).forEach((l) => ranges.push([l.lineStart, l.lineEnd]));
            warnings.push('The table, its keys and the comments inside it are removed.');
        }
        ranges.sort((a, b) => a[0] - b[0]);
        const merged = [];
        for (const r of ranges) {
            const top = merged[merged.length - 1];
            if (top && r[0] <= top[1]) top[1] = Math.max(top[1], r[1]); else merged.push(r.slice());
        }
        let out = text;
        for (let k = merged.length - 1; k >= 0; k--) out = removeLines(out, merged[k][0], merged[k][1]);
        return { text: out, warnings };
    }

    return { parse, setValue, addEntry, deleteEntry };
});
