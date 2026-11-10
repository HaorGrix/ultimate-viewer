/* Tree editing for YAML. The file is read into a map of where every key, item and value sits, and a change is a splice of the
 * original text at that place: comments, blank lines, indentation, quoting and key order stay as they were. Block style
 * mappings and sequences are edited; a value written inline as {...} or [...] can only be replaced as a whole, and an empty one
 * can be opened up to receive new entries. Files with several documents are refused. Aliases are never resolved.
 * Paths are arrays of keys and indexes, only compared with text. Each function returns { text, warnings } or throws EditError.
 * No DOM. Loaded as a classic script (window.UVTreeEditYaml) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./treeEditKit.js'), require('./treeFormats.js'));
    else root.UVTreeEditYaml = factory(root.UVTreeEditKit, root.UVTreeFormats);
})(typeof self !== 'undefined' ? self : this, function (Kit, Formats) {
    'use strict';

    const { fail, shorten, splice, lineTable, insertAfterLine, removeLines, LIMITS } = Kit;
    const { stripComment, keyColon, unquote, splitMarkers } = Formats.yamlText;
    const RESERVED = /^(?:true|false|null|yes|no|on|off|y|n|~)$/i;
    const FLOW_MESSAGE = 'This value is written inline as {...} or [...]. Edit it in Code mode, or replace the whole value.';

    const isSeq = (s) => s === '-' || s.startsWith('- ');

    /** Reads the text into { root, lines } where root is { t: 'object'|'array'|'scalar', ... } with offsets. Throws EditError. */
    function parse(text) {
        const lines = lineTable(text);
        const recs = [];
        let started = false;
        lines.forEach((L, i) => {
            const raw = text.slice(L.start, L.end);
            if (/^(?:---|\.\.\.)(?:\s|$)/.test(raw)) {
                if (!started && raw.startsWith('---') && raw.slice(3).trim() === '') return;
                fail('This file uses YAML document markers (several documents). Edit it in Code mode.');
            }
            if (!started && raw[0] === '%') return;
            const body = raw.replace(/^ +/, '');
            if (body === '' || body[0] === '#') return;
            if (body[0] === '\t') fail('Line ' + (i + 1) + ': tabs cannot indent YAML');
            started = true;
            recs.push({ ind: raw.length - body.length, body, start: L.start, end: L.end, bodyStart: L.start + raw.length - body.length, i });
        });
        let pos = 0;
        let last = 0;
        let count = 0;
        const t0 = Date.now();

        const tick = () => {
            if (++count > LIMITS.maxNodes) fail('This file has too many entries to edit in the tree.');
            if ((count & 1023) === 0 && Date.now() - t0 > LIMITS.maxMs) fail('Reading the file took too long.');
        };
        const lineAt = (offset) => {
            let lo = 0;
            let hi = lines.length - 1;
            while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (lines[mid].start <= offset) lo = mid; else hi = mid - 1; }
            return lines[lo];
        };
        const skipTo = (offset) => { while (pos < recs.length && recs[pos].start < offset) pos++; };
        const scalar = (style, start, end, extra) => { tick(); return Object.assign({ t: 'scalar', style, start, end, marker: '', multi: false }, extra); };

        function matchFlow(start) {
            let depth = 0;
            for (let j = start; j < text.length; j++) {
                const c = text[j];
                if (c === '"' || c === "'") { j = closingQuote(j); continue; }
                if (c === '#' && j > 0 && /\s/.test(text[j - 1])) { const nl = text.indexOf('\n', j); if (nl < 0) break; j = nl; continue; }
                if (c === '[' || c === '{') depth++;
                else if ((c === ']' || c === '}') && --depth === 0) return j + 1;
            }
            return fail('A flow collection is not closed.');
        }

        function closingQuote(start) {
            const q = text[start];
            for (let j = start + 1; j < text.length; j++) {
                if (q === '"' && text[j] === '\\') j++;
                else if (q === "'" && text[j] === "'" && text[j + 1] === "'") j++;
                else if (text[j] === q) return j;
            }
            return fail('A quote is not closed.');
        }

        /** The value that starts at absolute offset `offset` with text `v` (comment removed, trimmed). */
        function inlineValue(v, offset, rec, parentInd, owner) {
            const { rest } = splitMarkers(v);
            const tokenStart = offset + (v.length - rest.length);
            const marker = v.slice(0, v.length - rest.length).trim();
            if (rest[0] === '|' || rest[0] === '>') {
                let k = rec.i + 1;
                let lastBody = -1;
                for (; k < lines.length; k++) {
                    const raw = text.slice(lines[k].start, lines[k].end);
                    if (raw.trim() === '') continue;
                    if (raw.length - raw.replace(/^ +/, '').length <= parentInd) break;
                    lastBody = k;
                }
                const end = lastBody < 0 ? tokenStart + rest.length : lines[lastBody].end;
                last = Math.max(last, end);
                while (pos < recs.length && recs[pos].i <= (lastBody < 0 ? rec.i : lastBody)) pos++;
                return scalar('block', tokenStart, end, { marker });
            }
            if (rest[0] === '[' || rest[0] === '{') {
                const end = matchFlow(tokenStart);
                last = Math.max(last, lineAt(end - 1).end);
                skipTo(end);
                return scalar('flow', tokenStart, end, { marker, empty: text.slice(tokenStart + 1, end - 1).trim() === '', open: rest[0], owner });
            }
            if (rest[0] === '"' || rest[0] === "'") {
                const close = closingQuote(tokenStart);
                last = Math.max(last, lineAt(close).end);
                skipTo(close);
                return scalar(rest[0] === '"' ? 'dq' : 'sq', tokenStart, close + 1, { marker });
            }
            if (rest[0] === '*') return scalar('alias', tokenStart, tokenStart + rest.length, { marker });
            let end = tokenStart + rest.length;
            let multi = false;
            while (pos < recs.length && recs[pos].ind > parentInd && keyColon(recs[pos].body) < 0 && !isSeq(recs[pos].body)) {
                end = recs[pos].bodyStart + stripComment(recs[pos].body).length;
                last = Math.max(last, recs[pos].end);
                multi = true;
                pos++;
            }
            return scalar('plain', tokenStart, end, { marker, multi });
        }

        function block(ind, depth, owner) {
            if (depth > LIMITS.maxDepth) fail('This file is nested too deeply to edit in the tree.');
            const rec = recs[pos];
            const code = stripComment(rec.body);
            if (isSeq(code)) return sequence(ind, depth, owner);
            if (keyColon(code) >= 0 && code[0] !== '[' && code[0] !== '{') return mapping(ind, depth, owner);
            pos++;
            last = Math.max(last, rec.end);
            return inlineValue(code, rec.bodyStart, rec, ind - 1, owner);
        }

        function emptyOrBlock(ind, depth, anchorEnd, allowSameIndentSeq, col) {
            const owner = { anchorEnd, col };
            if (pos < recs.length && recs[pos].ind > ind) return block(recs[pos].ind, depth + 1, owner);
            if (allowSameIndentSeq && pos < recs.length && recs[pos].ind === ind && isSeq(stripComment(recs[pos].body))) return sequence(ind, depth + 1, owner);
            return scalar('null', anchorEnd, anchorEnd, {});
        }

        function sequence(ind, depth, owner) {
            tick();
            const node = { t: 'array', items: [], ind, owner, blockEnd: 0 };
            while (pos < recs.length && recs[pos].ind === ind && isSeq(stripComment(recs[pos].body))) {
                const rec = recs[pos];
                const code = stripComment(rec.body);
                const after = code.slice(1);
                const content = after.replace(/^ */, '');
                const dashEnd = rec.bodyStart + 1;
                const item = { dashStart: rec.bodyStart, lineStart: rec.start, node: null, entryEnd: 0 };
                if (content === '') {
                    pos++;
                    last = Math.max(last, rec.end);
                    item.node = emptyOrBlock(ind, depth, dashEnd, false, ind);
                } else {
                    const lead = after.length - content.length;
                    recs[pos] = { ind: ind + 1 + lead, body: content, start: rec.start, end: rec.end, bodyStart: dashEnd + lead, i: rec.i };
                    item.node = block(ind + 1 + lead, depth + 1, { anchorEnd: dashEnd, col: ind });
                }
                item.entryEnd = last;
                node.items.push(item);
            }
            node.blockEnd = last;
            return node;
        }

        function mapping(ind, depth, owner) {
            tick();
            const node = { t: 'object', members: [], ind, owner, blockEnd: 0 };
            while (pos < recs.length && recs[pos].ind === ind) {
                const rec = recs[pos];
                const code = stripComment(rec.body);
                if (isSeq(code)) break;
                const c = keyColon(code);
                if (c < 0) fail('Line ' + (rec.i + 1) + ': expected "key: value"');
                const after = code.slice(c + 1);
                const v = after.trim();
                const vOff = rec.bodyStart + c + 1 + (after.length - after.replace(/^\s+/, '').length);
                const member = { key: unquote(code.slice(0, c).trim()), keyStart: rec.bodyStart, lineStart: rec.start, node: null, entryEnd: 0 };
                pos++;
                last = Math.max(last, rec.end);
                if (splitMarkers(v).rest === '') member.node = emptyOrBlock(ind, depth, vOff + v.length, true, rec.bodyStart - rec.start);
                else member.node = inlineValue(v, vOff, rec, ind, { col: rec.bodyStart - rec.start });
                member.entryEnd = last;
                node.members.push(member);
            }
            if (pos < recs.length && recs[pos].ind > ind) fail('Line ' + (recs[pos].i + 1) + ': unexpected indentation');
            node.blockEnd = last;
            return node;
        }

        if (recs.length === 0) return { root: null, lines };
        const root = block(recs[0].ind, 0, { col: 0, anchorEnd: -1 });
        if (pos < recs.length) fail('Line ' + (recs[pos].i + 1) + ': unexpected content');
        return { root, lines };
    }

    function find(rootNode, path) {
        Kit.checkPath(path);
        let node = rootNode;
        let parent = null;
        let slot = null;
        for (const step of path) {
            if (node.t === 'scalar') fail(node.style === 'flow' ? FLOW_MESSAGE : 'There is nothing inside that value.');
            if (typeof step === 'number') {
                if (node.t !== 'array' || step >= node.items.length) fail('There is no item ' + String(step) + ' at that place.');
                parent = node;
                slot = node.items[step];
                node = slot.node;
            } else {
                if (node.t !== 'object') fail('There is no key "' + shorten(step) + '" at that place.');
                const hits = node.members.filter((m) => m.key === step);
                if (hits.length === 0) fail('There is no key "' + shorten(step) + '" at that place.');
                if (hits.length > 1) fail('The key "' + shorten(step) + '" appears more than once here, so the tree cannot tell which one to change. Use Code mode.');
                parent = node;
                slot = hits[0];
                node = slot.node;
            }
        }
        return { node, parent, slot };
    }

    const plainOk = (s) => /^[A-Za-z_][A-Za-z0-9_ ./-]*$/.test(s) && !/\s$/.test(s) && !RESERVED.test(s);

    /** Text for a new value; `style` keeps single or double quotes when the old value used them. */
    function valueText(spec, style) {
        if (!spec || typeof spec.type !== 'string') fail('Choose a type for the value.');
        switch (spec.type) {
            case 'string': {
                const s = typeof spec.value === 'string' ? spec.value : '';
                if (style === 'sq' && !/[\u0000-\u001f\u007f]/.test(s) && s.length <= LIMITS.maxString) return "'" + s.replace(/'/g, "''") + "'";
                if (style === 'dq' || !plainOk(s)) return Kit.quoted(s);
                if (s.length > LIMITS.maxString) fail('The text is too long.');
                return s;
            }
            case 'number': return Kit.numberText(spec.value);
            case 'boolean': return Kit.booleanText(spec.value);
            case 'null': return 'null';
            case 'object': return '{}';
            case 'array': return '[]';
            default: return fail('That type cannot be written.');
        }
    }

    function indentUnit(text) {
        const m = /\n( +)\S/.exec(text);
        return m ? m[1].length : 2;
    }

    function load(text) {
        const parsed = parse(text);
        if (!parsed.root) fail('The document is empty. Add content in Code mode first.');
        return parsed.root;
    }

    function setValue(text, path, spec) {
        const { node } = find(load(text), path);
        if (node.t !== 'scalar') fail('An object or an array cannot be replaced by a value. Delete it and add a new one.');
        if (node.style === 'alias') fail('This value is an alias (*name) to a value defined elsewhere. Change the value it points to instead.');
        if (spec && (spec.type === 'object' || spec.type === 'array')) fail('Use Add to create an object or an array.');
        const warnings = [];
        if (node.style === 'block') warnings.push('The block text (| or >) is replaced by a single line value.');
        if (node.multi) warnings.push('The value was written over several lines. It is now on one line.');
        if (node.marker.includes('&')) warnings.push('This value has the anchor ' + node.marker.split(/\s+/).find((m) => m[0] === '&') + '. Every alias that uses it shows the new value too.');
        const body = valueText(spec, node.style);
        return { text: node.style === 'null' ? splice(text, node.start, node.end, ' ' + body) : splice(text, node.start, node.end, body), warnings };
    }

    function keyText(key) {
        if (typeof key !== 'string' || key === '') fail('Enter a key.');
        if (key.length > LIMITS.maxKey) fail('The key is too long.');
        return /^[A-Za-z_][A-Za-z0-9_.-]*$/.test(key) && !RESERVED.test(key) ? key : Kit.quoted(key);
    }

    function addEntry(text, path, key, spec) {
        const { node } = find(load(text), path);
        const isObject = (node.t === 'object') || (node.t === 'scalar' && node.style === 'flow' && node.open === '{');
        if (node.t === 'scalar' && !(node.style === 'flow' && node.empty)) {
            fail(node.style === 'flow' ? FLOW_MESSAGE : 'Values can only be added inside an object or an array.');
        }
        const body = valueText(spec, '');
        const entry = isObject ? keyText(key) + ': ' + body : '- ' + body;
        if (node.t === 'scalar') {
            const owner = node.owner;
            if (!owner) fail('That value cannot be opened up here. Use Code mode.');
            const unit = indentUnit(text);
            if (owner.anchorEnd === -1) return { text: splice(text, node.start, node.end, entry), warnings: [] };
            let from = node.start;
            while (from > 0 && (text[from - 1] === ' ' || text[from - 1] === '\t')) from--;
            const removed = splice(text, from, node.end, '');
            const lineEnd = lineTable(removed).find((L) => L.start <= from && from <= L.end).end;
            return { text: insertAfterLine(removed, lineEnd, ' '.repeat(owner.col + unit) + entry), warnings: [] };
        }
        if (isObject) {
            if (node.members.some((m) => m.key === key)) fail('The key "' + shorten(key) + '" already exists here.');
            const col = node.members[0].keyStart - node.members[0].lineStart;
            return { text: insertAfterLine(text, node.blockEnd, ' '.repeat(col) + entry), warnings: [] };
        }
        return { text: insertAfterLine(text, node.blockEnd, ' '.repeat(node.ind) + entry), warnings: [] };
    }

    function deleteEntry(text, path) {
        if (!Array.isArray(path) || path.length === 0) fail('The whole document cannot be deleted.');
        const { parent, slot } = find(load(text), path);
        const isObject = parent.t === 'object';
        const list = isObject ? parent.members : parent.items;
        const startOf = (entry) => (isObject ? entry.keyStart : entry.dashStart);
        const warnings = [];
        const note = (from, to) => { if (text.slice(from, to).includes('#')) warnings.push('Comments inside the removed lines are removed with them.'); };
        if (list.length === 1) {
            const owner = parent.owner;
            warnings.push('The ' + (isObject ? 'object' : 'array') + ' is now empty and is written as ' + (isObject ? '{}' : '[]') + '.');
            if (owner.anchorEnd === -1) return { text: (isObject ? '{}' : '[]') + Kit.eolOf(text), warnings };
            note(owner.anchorEnd, parent.blockEnd);
            return { text: splice(text, owner.anchorEnd, parent.blockEnd, ' ' + (isObject ? '{}' : '[]')), warnings };
        }
        const at = list.indexOf(slot);
        const inline = text.slice(slot.lineStart, startOf(slot)).trim() !== '';
        if (inline) {
            note(startOf(slot), startOf(list[at + 1]));
            return { text: splice(text, startOf(slot), startOf(list[at + 1]), ''), warnings };
        }
        note(slot.lineStart, slot.entryEnd);
        return { text: removeLines(text, slot.lineStart, slot.entryEnd), warnings };
    }

    return { parse, setValue, addEntry, deleteEntry };
});
