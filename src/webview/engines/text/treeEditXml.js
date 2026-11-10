/* Tree editing for XML (also .xsd, .xsl, .rdf, .resx, .csproj, .xaml and the other XML based types). The file is scanned once to
 * find every element, attribute and text part with its offsets, and a change is a splice of the original text at those offsets:
 * comments, declarations, DOCTYPE, whitespace, quoting and attribute order outside the edited node stay byte for byte as they
 * were. Paths are lists of child positions in the tree (attributes first, then text and child elements in document order, the
 * same order the tree shows), so two elements with the same name are told apart. Each function returns { text, warnings } or
 * throws EditError. Also exports the scanner for the property list editor.
 * No DOM. Loaded as a classic script (window.UVTreeEditXml) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./treeEditKit.js'));
    else root.UVTreeEditXml = factory(root.UVTreeEditKit);
})(typeof self !== 'undefined' ? self : this, function (Kit) {
    'use strict';

    const { fail, shorten, splice, eolOf, lineIndent, removeLines, LIMITS } = Kit;
    const NAME = /^[A-Za-z_][A-Za-z0-9_.-]*(?::[A-Za-z_][A-Za-z0-9_.-]*)?$/;
    const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/;
    const SPACE = /\s/;

    /**
     * Scans XML into elements { name, start, nameEnd, openEnd, closeStart, end, selfClose, attrs, kids }. Attributes are
     * { name, wsStart, end, quote, valStart, valEnd }. Kids are { type: 'el', el } or { type: 'text', start, end, cdata }.
     * Text that is only white space is not kept. Comments and processing instructions are skipped. Throws EditError.
     */
    function scan(text) {
        const n = text.length;
        const t0 = Date.now();
        let count = 0;
        let rootEl = null;
        const stack = [];
        let i = 0;
        const tick = (k) => {
            count += k;
            if (count > LIMITS.maxNodes) fail('This file has too many elements to edit in the tree.');
            if ((count & 1023) < k && Date.now() - t0 > LIMITS.maxMs) fail('Reading the file took too long.');
        };
        const addText = (start, end, cdata) => {
            const raw = text.slice(start, end);
            if (raw.trim() === '') return;
            if (!stack.length) fail('Text outside the root element.');
            tick(1);
            stack[stack.length - 1].kids.push({ type: 'text', start, end, cdata });
        };
        while (i < n) {
            const lt = text.indexOf('<', i);
            if (lt < 0) { addText(i, n, false); break; }
            if (lt > i) addText(i, lt, false);
            i = lt;
            if (text.startsWith('<!--', i)) { const e = text.indexOf('-->', i + 4); if (e < 0) fail('A comment is not closed.'); i = e + 3; continue; }
            if (text.startsWith('<![CDATA[', i)) { const e = text.indexOf(']]>', i); if (e < 0) fail('A CDATA section is not closed.'); addText(i, e + 3, true); i = e + 3; continue; }
            if (text.startsWith('<?', i)) { const e = text.indexOf('?>', i); if (e < 0) fail('A processing instruction is not closed.'); i = e + 2; continue; }
            if (text.startsWith('<!', i)) {
                let level = 0;
                let j = i;
                for (; j < n; j++) { if (text[j] === '[') level++; else if (text[j] === ']') level--; else if (text[j] === '>' && level <= 0) break; }
                if (j >= n) fail('A declaration is not closed.');
                i = j + 1;
                continue;
            }
            if (text[i + 1] === '/') {
                const e = text.indexOf('>', i);
                if (e < 0) fail('A closing tag is not closed.');
                const top = stack.pop();
                if (!top || top.name !== text.slice(i + 2, e).trim()) fail('A closing tag does not match its opening tag.');
                top.closeStart = i;
                top.end = e + 1;
                i = e + 1;
                continue;
            }
            const m = /^<([^\s/>=]+)/.exec(text.slice(i, i + 512));
            if (!m) fail('Expected a tag name after "<".');
            const el = { name: m[1], start: i, nameEnd: i + m[0].length, openEnd: 0, closeStart: -1, end: 0, selfClose: false, attrs: [], kids: [], parent: stack.length ? stack[stack.length - 1] : null };
            i = el.nameEnd;
            for (;;) {
                const wsStart = i;
                while (i < n && SPACE.test(text[i])) i++;
                if (i >= n) fail('A tag is not closed.');
                if (text[i] === '>') { i++; break; }
                if (text[i] === '/' && text[i + 1] === '>') { el.selfClose = true; i += 2; break; }
                const am = /^[^\s=/>]+/.exec(text.slice(i, i + 512));
                if (!am) fail('Unexpected character in a tag.');
                i += am[0].length;
                while (i < n && SPACE.test(text[i])) i++;
                if (text[i] !== '=') fail('Expected "=" after an attribute name.');
                i++;
                while (i < n && SPACE.test(text[i])) i++;
                const q = text[i];
                if (q !== '"' && q !== "'") fail('An attribute value must be in quotes.');
                const e = text.indexOf(q, i + 1);
                if (e < 0) fail('An attribute value is not closed.');
                tick(1);
                el.attrs.push({ name: am[0], wsStart, end: e + 1, quote: q, valStart: i + 1, valEnd: e });
                i = e + 1;
            }
            el.openEnd = i;
            tick(1);
            if (stack.length) stack[stack.length - 1].kids.push({ type: 'el', el });
            else if (!rootEl) rootEl = el;
            else fail('More than one root element.');
            if (el.selfClose) el.end = i;
            else {
                if (stack.length >= LIMITS.maxDepth) fail('Elements are nested too deeply to edit in the tree.');
                stack.push(el);
            }
        }
        if (stack.length) fail('An element is not closed.');
        if (!rootEl) fail('No root element.');
        return rootEl;
    }

    /** The children the tree shows for an element: attributes, then text and elements. Null when the tree shows the element as one text row. */
    function children(el) {
        if (el.attrs.length === 0 && el.kids.length === 1 && el.kids[0].type === 'text') return null;
        return el.attrs.map((a) => ({ type: 'attr', attr: a, owner: el })).concat(el.kids.map((k) => (k.type === 'el' ? { type: 'el', el: k.el } : { type: 'text', kid: k, owner: el })));
    }

    /** Walks a path of child positions; the result is { type: 'el'|'attr'|'text', ... } (a one text row element is { type: 'el' }). */
    function find(rootEl, path) {
        Kit.checkPath(path);
        let node = { type: 'el', el: rootEl };
        for (const step of path) {
            if (typeof step !== 'number') fail('That path is not valid.');
            const list = node.type === 'el' ? children(node.el) : null;
            if (!list) fail('There is nothing inside that row.');
            if (step >= list.length) fail('There is no row ' + String(step + 1) + ' at that place.');
            node = list[step];
        }
        return node;
    }

    /** The trimmed part of a plain text chunk (the tree shows it trimmed); the inner part of a CDATA section. */
    function editRange(text, kid) {
        if (kid.cdata) return { start: kid.start + 9, end: kid.end - 3 };
        const raw = text.slice(kid.start, kid.end);
        const lead = raw.length - raw.replace(/^\s+/, '').length;
        return { start: kid.start + lead, end: kid.end - (raw.length - raw.replace(/\s+$/, '').length) };
    }

    function checkText(value, cdata) {
        if (typeof value !== 'string') fail('Enter some text.');
        if (value.length > LIMITS.maxString) fail('The text is too long.');
        if (CONTROL.test(value)) fail('That text contains a character that XML does not allow.');
        if (cdata && value.includes(']]>')) fail('Text inside a CDATA section cannot contain "]]>".');
        return value;
    }

    const escapeText = (v) => checkText(v, false).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const escapeAttr = (v, quote) => checkText(v, false).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(quote === '"' ? /"/g : /'/g, quote === '"' ? '&quot;' : '&apos;').replace(/\t/g, '&#9;').replace(/\n/g, '&#10;').replace(/\r/g, '&#13;');

    function indentUnit(text) {
        const m = /\n([ \t]+)\S/.exec(text);
        return m ? m[1] : '  ';
    }

    /** Removes `[from, to)`, and the whole line(s) when nothing else is on them. */
    function removeSpan(text, from, to) {
        const lineStart = text.lastIndexOf('\n', from - 1) + 1;
        let lineEnd = text.indexOf('\n', to);
        if (lineEnd < 0) lineEnd = text.length;
        if (text.slice(lineStart, from).trim() === '' && text.slice(to, lineEnd).trim() === '') return removeLines(text, lineStart, lineEnd > lineStart && text[lineEnd - 1] === '\r' ? lineEnd - 1 : lineEnd);
        return splice(text, from, to, '');
    }

    /** The text with `entry` (an element or text) added as the last content of `el`; a self closing tag is opened first. */
    function insertContent(text, el, entry) {
        if (el.selfClose) {
            let s = el.openEnd - 2;
            while (s > el.nameEnd && SPACE.test(text[s - 1]) && el.attrs.length === 0) s--;
            return splice(text, s, el.openEnd, '>' + entry + '</' + el.name + '>');
        }
        const last = el.kids[el.kids.length - 1];
        if (last) {
            const end = last.type === 'el' ? last.el.end : editRange(text, last).end + (last.cdata ? 3 : 0);
            const start = last.type === 'el' ? last.el.start : last.start;
            const gap = last.type === 'el' ? text.slice(el.kids.length > 1 ? (el.kids[el.kids.length - 2].type === 'el' ? el.kids[el.kids.length - 2].el.end : el.kids[el.kids.length - 2].end) : el.openEnd, start) : '';
            return splice(text, end, end, /^\s*\n\s*$/.test(gap) ? gap + entry : entry);
        }
        const inner = text.slice(el.openEnd, el.closeStart);
        if (!inner.includes('\n')) return splice(text, el.openEnd, el.closeStart, entry);
        const base = lineIndent(text, el.start);
        return splice(text, el.openEnd, el.closeStart, eolOf(text) + base + indentUnit(text) + entry + eolOf(text) + base);
    }

    function setValue(text, path, spec) {
        if (!spec || spec.type !== 'string' || typeof spec.value !== 'string') fail('Enter the new text.');
        const rootEl = scan(text);
        const node = find(rootEl, path);
        if (node.type === 'attr') {
            const a = node.attr;
            return { text: splice(text, a.valStart, a.valEnd, escapeAttr(spec.value, a.quote)), warnings: [] };
        }
        if (node.type === 'text') {
            const r = editRange(text, node.kid);
            return { text: splice(text, r.start, r.end, node.kid.cdata ? checkText(spec.value, true) : escapeText(spec.value)), warnings: [] };
        }
        const el = node.el;
        const list = children(el);
        if (list === null) {
            const r = editRange(text, el.kids[0]);
            return { text: splice(text, r.start, r.end, el.kids[0].cdata ? checkText(spec.value, true) : escapeText(spec.value)), warnings: [] };
        }
        if (el.attrs.length === 0 && el.kids.length === 0) return { text: insertContent(text, el, escapeText(spec.value)), warnings: [] };
        return fail('Choose an attribute, a text row or an element that holds only text. To change an element that has children, add or delete rows inside it.');
    }

    function addEntry(text, path, key, spec) {
        const rootEl = scan(text);
        const node = find(rootEl, path);
        if (node.type !== 'el') fail('Values can only be added inside an element.');
        const el = node.el;
        if (!spec || typeof spec.type !== 'string') fail('Choose what to add.');
        const value = typeof spec.value === 'string' ? spec.value : '';
        if (spec.type === 'attribute') {
            if (!NAME.test(key)) fail('An attribute name uses letters, digits, "_", "-", "." and one optional prefix with ":".');
            if (el.attrs.some((a) => a.name === key)) fail('The attribute "' + shorten(key) + '" already exists here.');
            const quote = el.attrs.length ? el.attrs[0].quote : '"';
            const at = el.attrs.length ? el.attrs[el.attrs.length - 1].end : el.nameEnd;
            return { text: splice(text, at, at, ' ' + key + '=' + quote + escapeAttr(value, quote) + quote), warnings: [] };
        }
        if (spec.type === 'text') {
            if (value === '') fail('Enter some text.');
            return { text: insertContent(text, el, escapeText(value)), warnings: [] };
        }
        if (spec.type === 'element') {
            if (!NAME.test(key)) fail('An element name uses letters, digits, "_", "-", "." and one optional prefix with ":".');
            return { text: insertContent(text, el, value === '' ? '<' + key + '/>' : '<' + key + '>' + escapeText(value) + '</' + key + '>'), warnings: [] };
        }
        return fail('That type cannot be added to XML.');
    }

    function deleteEntry(text, path) {
        if (!Array.isArray(path) || path.length === 0) fail('The whole document cannot be deleted.');
        const node = find(scan(text), path);
        if (node.type === 'attr') return { text: splice(text, node.attr.wsStart, node.attr.end, ''), warnings: [] };
        if (node.type === 'text') {
            if (node.kid.cdata) return { text: removeSpan(text, node.kid.start, node.kid.end), warnings: [] };
            const r = editRange(text, node.kid);
            return { text: splice(text, r.start, r.end, ''), warnings: [] };
        }
        const warnings = text.slice(node.el.start, node.el.end).includes('<!--') ? ['Comments inside the removed element are removed with it.'] : [];
        return { text: removeSpan(text, node.el.start, node.el.end), warnings };
    }

    return { scan, children, find, setValue, addEntry, deleteEntry, removeSpan, insertContent, escapeText, indentUnit, NAME };
});
