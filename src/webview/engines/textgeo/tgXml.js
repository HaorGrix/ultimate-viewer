/* Text and geo editors, XML helpers on top of the offset scanner in the tree editor (treeEditXml.js): find elements, read and
 * replace their text, set attributes, remove or swap whole elements. Every change is a splice of the original text, so comments,
 * declarations, indentation and everything outside the edited node stay byte for byte. A file that declares entities is refused,
 * so nothing is ever expanded. Pure functions, no DOM. Loaded as a classic script (window.UVTgXml) and in Node through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./tgKit.js'), require('../text/treeEditXml.js'));
    else root.UVTgXml = factory(root.UVTgKit, root.UVTreeEditXml);
})(typeof self !== 'undefined' ? self : this, function (Kit, Xml) {
    'use strict';

    const { fail, splice, xmlEscape, attrEscape, xmlUnescape } = Kit;
    const local = (name) => name.slice(name.indexOf(':') + 1);

    /** Scans the text; refuses entity declarations and scanner failures with a plain sentence. */
    function parse(text) {
        Kit.checkSize(text);
        if (/<!ENTITY/i.test(text)) fail('This file declares XML entities. They are not expanded or edited here.');
        try {
            return Xml.scan(text);
        } catch (error) {
            fail(error && error.message ? error.message : 'The XML could not be read.');
        }
        return null;
    }

    const kids = (el) => el.kids.filter((k) => k.type === 'el').map((k) => k.el);
    const childrenNamed = (el, name) => kids(el).filter((k) => local(k.name) === name);
    const child = (el, name) => childrenNamed(el, name)[0] || null;

    /** All descendants (document order) with a local name; stops at `cap` results. */
    function descendants(el, name, cap) {
        const out = [];
        const stack = [el];
        const limit = cap || Kit.LIMITS.maxItems;
        while (stack.length && out.length < limit) {
            const node = stack.pop();
            const list = kids(node);
            for (let i = list.length - 1; i >= 0; i--) stack.push(list[i]);
            if (node !== el && local(node.name) === name) out.push(node);
        }
        return out.sort((a, b) => a.start - b.start);
    }

    /** The text of an element: text and CDATA parts joined, entities decoded. Elements inside make it null. */
    function textOf(text, el) {
        if (kids(el).length) return null;
        let out = '';
        for (const k of el.kids) {
            const raw = text.slice(k.start, k.end);
            out += k.cdata ? raw.slice(9, -3) : xmlUnescape(raw);
        }
        return out;
    }

    function attrOf(text, el, name) {
        const a = el.attrs.find((x) => x.name === name);
        return a ? xmlUnescape(text.slice(a.valStart, a.valEnd)) : null;
    }

    const cdataOf = (value) => '<![CDATA[' + value.replace(/\]\]>/g, ']]]]><![CDATA[>') + ']]>';

    /** Replaces the text of an element (keeps CDATA when the element used it). Returns the new text. */
    function setText(text, el, value) {
        if (kids(el).length) fail('That element holds other elements and cannot be edited as text.');
        const wasCdata = el.kids.some((k) => k.cdata);
        const body = wasCdata ? cdataOf(value) : xmlEscape(value);
        if (el.selfClose) {
            const open = text.slice(el.start, el.openEnd - 2).replace(/\s+$/, '');
            return splice(text, el.start, el.end, open + '>' + body + '</' + el.name + '>');
        }
        return splice(text, el.openEnd, el.closeStart, body);
    }

    function setAttr(text, el, name, value) {
        const a = el.attrs.find((x) => x.name === name);
        if (!a) fail('The attribute ' + name + ' is missing.');
        return splice(text, a.valStart, a.valEnd, attrEscape(value));
    }

    /** The whitespace that starts the line holding offset `at`, when only white space comes before it on that line. */
    function lineIndentAt(text, at) {
        const start = text.lastIndexOf('\n', at - 1) + 1;
        const lead = text.slice(start, at);
        return /^[ \t]*$/.test(lead) ? lead : '';
    }

    /** Appends a new child element `<name>value</name>` before the closing tag of `parent`. */
    function addChild(text, parent, name, value) {
        if (parent.selfClose) fail('That element is empty and cannot receive a child here.');
        const eol = Kit.eolOf(text);
        const base = lineIndentAt(text, parent.start);
        const unit = kids(parent).length ? lineIndentAt(text, kids(parent)[0].start) : base + '  ';
        const line = '<' + name + '>' + xmlEscape(value) + '</' + name + '>';
        const closeIndent = lineIndentAt(text, parent.closeStart);
        if (closeIndent !== '' || parent.kids.length === 0 || /\n[ \t]*$/.test(text.slice(parent.openEnd, parent.closeStart))) {
            const at = text.lastIndexOf('\n', parent.closeStart - 1) + 1;
            return splice(text, at, at, unit + line + eol);
        }
        return splice(text, parent.closeStart, parent.closeStart, line);
    }

    /** Removes a whole element, with its line when it stands alone on it. */
    function removeEl(text, el) {
        let from = el.start;
        let to = el.end;
        const lineStart = text.lastIndexOf('\n', from - 1) + 1;
        if (/^[ \t]*$/.test(text.slice(lineStart, from))) {
            let after = to;
            while (text[after] === ' ' || text[after] === '\t') after++;
            if (text[after] === '\r' && text[after + 1] === '\n') { from = lineStart; to = after + 2; } else if (text[after] === '\n') { from = lineStart; to = after + 1; } else if (after >= text.length) { from = lineStart; to = after; }
        }
        return splice(text, from, to, '');
    }

    /** Exchanges two elements that follow each other (the text between them stays in place). */
    function swap(text, a, b) {
        const [first, second] = a.start < b.start ? [a, b] : [b, a];
        return text.slice(0, first.start) + text.slice(second.start, second.end) + text.slice(first.end, second.start) + text.slice(first.start, first.end) + text.slice(second.end);
    }

    return { parse, kids, child, childrenNamed, descendants, textOf, attrOf, setText, setAttr, addChild, removeEl, swap, local, cdataOf };
});
