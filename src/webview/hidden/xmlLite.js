/* A small, tolerant XML and HTML tokenizer for the hidden-content scanners.
 *
 * It exists because the scanners must run in Node (no DOMParser) and must survive hostile input: every step moves forward
 * through the text with indexOf, no regular expression can backtrack over the whole input, and the tree is capped in
 * nodes and depth. It does not validate anything. DOCTYPE and ENTITY declarations are skipped, never expanded.
 *
 * parse(text, { html, maxNodes, maxDepth }) returns { root, truncated, nodes }.
 *   node:    { name, attrs, children, text, start, parent }  (text is the element's direct text, joined)
 *   comment: { name: '#comment', text, start }
 *   'name' keeps the namespace prefix as written ("w:r"); attribute names are lower case for HTML only.
 *
 * Classic script (window.UVHiddenXml) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVHiddenXml = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
    const RAW = new Set(['script', 'style', 'textarea', 'title']);
    const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00A0' };

    function decodeEntities(text) {
        if (text.indexOf('&') < 0) return text;
        return text.replace(/&(#x[0-9a-fA-F]{1,6}|#\d{1,7}|[a-zA-Z]{2,8});/g, (whole, body) => {
            if (body[0] === '#') {
                const cp = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
                return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : whole;
            }
            return Object.prototype.hasOwnProperty.call(NAMED, body) ? NAMED[body] : whole;
        });
    }

    const isSpace = (c) => c === 32 || c === 9 || c === 10 || c === 13 || c === 12;

    /** Reads a tag starting at `text[at] === '<'`. Returns { name, attrs, closing, selfClosing, end } or null when it is not a tag. */
    function readTag(text, at, html) {
        let i = at + 1;
        const closing = text[i] === '/';
        if (closing) i++;
        const nameStart = i;
        while (i < text.length) {
            const c = text.charCodeAt(i);
            if (isSpace(c) || c === 47 || c === 62) break;
            i++;
        }
        if (i === nameStart || i - nameStart > 128) return null;
        let name = text.slice(nameStart, i);
        if (!/^[A-Za-z_!?][\w:.-]*$/.test(name)) return null;
        if (html) name = name.toLowerCase();
        const attrs = {};
        let selfClosing = false;
        let count = 0;
        while (i < text.length) {
            while (i < text.length && isSpace(text.charCodeAt(i))) i++;
            const c = text[i];
            if (c === undefined) return { name, attrs, closing, selfClosing, end: text.length };
            if (c === '>') return { name, attrs, closing, selfClosing, end: i + 1 };
            if (c === '/') { selfClosing = true; i++; continue; }
            const attrStart = i;
            while (i < text.length) {
                const d = text.charCodeAt(i);
                if (isSpace(d) || d === 61 || d === 62 || d === 47) break;
                i++;
            }
            let attrName = text.slice(attrStart, i);
            if (!attrName) { i++; continue; }
            if (html) attrName = attrName.toLowerCase();
            while (i < text.length && isSpace(text.charCodeAt(i))) i++;
            let value = '';
            if (text[i] === '=') {
                i++;
                while (i < text.length && isSpace(text.charCodeAt(i))) i++;
                const quote = text[i];
                if (quote === '"' || quote === "'") {
                    const close = text.indexOf(quote, i + 1);
                    const stop = close < 0 ? text.length : close;
                    value = text.slice(i + 1, stop);
                    i = close < 0 ? text.length : close + 1;
                } else {
                    const valueStart = i;
                    while (i < text.length && !isSpace(text.charCodeAt(i)) && text[i] !== '>') i++;
                    value = text.slice(valueStart, i);
                }
            }
            if (count++ < 200) attrs[attrName] = decodeEntities(value);
        }
        return { name, attrs, closing, selfClosing, end: text.length };
    }

    function* parseSteps(text, options) {
        const o = Object.assign({ html: false, maxNodes: 400000, maxDepth: 200 }, options || {});
        const source = String(text);
        const rootNode = { name: '#root', attrs: {}, children: [], text: '', start: 0, parent: null };
        let current = rootNode;
        let depth = 0;
        let nodes = 0;
        let truncated = false;
        let i = 0;
        // The next closing tag of a raw-text element, remembered so many scripts in one file do not search the whole text each time.
        const closers = new Map();
        const nextClose = (name, from) => {
            let best = -1;
            for (const form of ['</' + name, '</' + name.toUpperCase()]) {
                let entry = closers.get(form);
                if (!entry || (entry.pos >= 0 && entry.pos < from)) {
                    entry = { pos: source.indexOf(form, from) };
                    closers.set(form, entry);
                }
                if (entry.pos >= 0 && (best < 0 || entry.pos < best)) best = entry.pos;
            }
            return best;
        };
        const addText = (from, to) => {
            if (to > from) current.text += decodeEntities(source.slice(from, to));
        };
        let steps = 0;
        while (i < source.length) {
            if ((++steps & 8191) === 0) yield;
            const lt = source.indexOf('<', i);
            if (lt < 0) { addText(i, source.length); break; }
            addText(i, lt);
            if (nodes >= o.maxNodes) { truncated = true; break; }
            if (source.startsWith('<!--', lt)) {
                const end = source.indexOf('-->', lt + 4);
                const stop = end < 0 ? source.length : end;
                current.children.push({ name: '#comment', text: source.slice(lt + 4, stop), start: lt, parent: current });
                nodes++;
                i = end < 0 ? source.length : end + 3;
                continue;
            }
            if (source.startsWith('<![CDATA[', lt)) {
                const end = source.indexOf(']]>', lt + 9);
                const stop = end < 0 ? source.length : end;
                current.text += source.slice(lt + 9, stop);
                i = end < 0 ? source.length : end + 3;
                continue;
            }
            if (source[lt + 1] === '?' || source[lt + 1] === '!') {
                const end = source.indexOf('>', lt + 2);
                i = end < 0 ? source.length : end + 1;
                continue;
            }
            const tag = readTag(source, lt, o.html);
            if (!tag) { addText(lt, lt + 1); i = lt + 1; continue; }
            i = tag.end;
            if (tag.closing) {
                let node = current;
                let hops = 0;
                while (node && node !== rootNode && node.name !== tag.name && hops++ < 64) node = node.parent;
                if (node && node !== rootNode && node.name === tag.name) { current = node.parent; depth = Math.max(0, depth - (hops + 1)); }
                continue;
            }
            const node = { name: tag.name, attrs: tag.attrs, children: [], text: '', start: lt, parent: current };
            current.children.push(node);
            nodes++;
            if (o.html && RAW.has(tag.name) && !tag.selfClosing) {
                const close = nextClose(tag.name, i);
                const stop = close < 0 ? source.length : close;
                node.text = source.slice(i, stop);
                const gt = source.indexOf('>', stop);
                i = close < 0 || gt < 0 ? source.length : gt + 1;
                continue;
            }
            if (tag.selfClosing || (o.html && VOID.has(tag.name))) continue;
            if (depth < o.maxDepth) { current = node; depth++; }
        }
        return { root: rootNode, truncated, nodes };
    }

    /** Parses the whole text at once. */
    function parse(text, options) {
        const steps = parseSteps(text, options);
        for (;;) {
            const next = steps.next();
            if (next.done) return next.value;
        }
    }

    /** Parses the text, calling `tick` every few thousand tags so a large file does not block the page. */
    async function parseAsync(text, options, tick) {
        const steps = parseSteps(text, options);
        for (;;) {
            const next = steps.next();
            if (next.done) return next.value;
            if (tick) await tick();
        }
    }

    /** Visits every element and comment in document order, without recursion. `visit(node, depth)` may return false to skip the children. */
    function walk(node, visit) {
        const stack = [[node, 0]];
        while (stack.length) {
            const [n, d] = stack.pop();
            if (visit(n, d) === false) continue;
            const kids = n.children || [];
            for (let k = kids.length - 1; k >= 0; k--) stack.push([kids[k], d + 1]);
        }
    }

    /** All elements below `node` (and `node` itself) whose name is in `names`, in document order. */
    function find(node, names) {
        const set = new Set(Array.isArray(names) ? names : [names]);
        const out = [];
        walk(node, (n) => { if (set.has(n.name)) out.push(n); });
        return out;
    }

    /** The first child of `node` with this name, or null. */
    const child = (node, name) => (node && node.children ? node.children.find((c) => c.name === name) || null : null);

    /** The text of `node` and everything below it, in document order. Elements in `skip` (by name) are left out. */
    function textOf(node, skip) {
        const parts = [];
        const omit = skip ? new Set(skip) : null;
        walk(node, (n) => {
            if (omit && omit.has(n.name)) return false;
            if (n.name === '#comment') return false;
            if (n.text) parts.push(n.text);
            return true;
        });
        return parts.join('');
    }

    return { parse, parseAsync, walk, find, child, textOf, decodeEntities, readTag };
});
