/* Tree editing for property lists (XML .plist). The XML scanner of treeEditXml.js finds every <dict>, <array> and value with its
 * offsets, and a change is a splice of the original text there: comments, the XML declaration, DOCTYPE, indentation and the order
 * of keys stay as they were. Paths are keys (for dictionaries) and indexes (for arrays), only compared with text. Binary <data>
 * is never decoded or changed. Each function returns { text, warnings } or throws EditError.
 * No DOM. Loaded as a classic script (window.UVTreeEditPlist) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./treeEditKit.js'), require('./treeEditXml.js'), require('./treeFormats.js'));
    else root.UVTreeEditPlist = factory(root.UVTreeEditKit, root.UVTreeEditXml, root.UVTreeFormats);
})(typeof self !== 'undefined' ? self : this, function (Kit, Xml, Formats) {
    'use strict';

    const { fail, shorten, splice, eolOf, lineIndent, LIMITS } = Kit;
    const DATE = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/;
    const elementsOf = (el) => el.kids.filter((k) => k.type === 'el').map((k) => k.el);
    const innerText = (text, el) => (el.selfClose ? '' : Formats.decodeEntities(text.slice(el.openEnd, el.closeStart)));

    /** The property list root: the <plist> element and the value inside it. */
    function load(text) {
        const top = Xml.scan(text);
        if (top.name !== 'plist') fail('This is not a property list.');
        const content = elementsOf(top)[0];
        if (!content) fail('The property list is empty.');
        return content;
    }

    /** Walks a path of keys and indexes. Returns { el, parent, keyEl } where parent is the dict or array element. */
    function find(content, text, path) {
        Kit.checkPath(path);
        let el = content;
        let parent = null;
        let keyEl = null;
        let index = -1;
        for (const step of path) {
            const kids = elementsOf(el);
            if (el.name === 'dict' && typeof step === 'string') {
                const hits = [];
                for (let k = 0; k + 1 < kids.length; k += 2) if (innerText(text, kids[k]) === step) hits.push(k);
                if (hits.length === 0) fail('There is no key "' + shorten(step) + '" at that place.');
                if (hits.length > 1) fail('The key "' + shorten(step) + '" appears more than once here, so the tree cannot tell which one to change. Use Code mode.');
                parent = el;
                keyEl = kids[hits[0]];
                index = hits[0] + 1;
                el = kids[index];
            } else if (el.name === 'array' && typeof step === 'number') {
                if (step >= kids.length) fail('There is no item ' + String(step) + ' at that place.');
                parent = el;
                keyEl = null;
                index = step;
                el = kids[step];
            } else fail('There is nothing at that place.');
        }
        return { el, parent, keyEl, index };
    }

    function valueElement(spec) {
        if (!spec || typeof spec.type !== 'string') fail('Choose a type for the value.');
        switch (spec.type) {
            case 'string': return '<string>' + Xml.escapeText(typeof spec.value === 'string' ? spec.value : '') + '</string>';
            case 'number': {
                const raw = Kit.numberText(spec.value);
                return /^-?\d+$/.test(raw) ? '<integer>' + raw + '</integer>' : '<real>' + raw + '</real>';
            }
            case 'boolean': return '<' + Kit.booleanText(spec.value) + '/>';
            case 'datetime': {
                const raw = typeof spec.value === 'string' ? spec.value.trim() : '';
                if (!DATE.test(raw)) fail('"' + shorten(raw) + '" is not a property list date. Use a form like 2024-05-01T10:30:00Z.');
                return '<date>' + raw + '</date>';
            }
            case 'object': return '<dict/>';
            case 'array': return '<array/>';
            default: return fail('That type cannot be written here.');
        }
    }

    function setValue(text, path, spec) {
        const { el } = find(load(text), text, path);
        if (el.name === 'dict' || el.name === 'array') fail('A dictionary or a list cannot be replaced by a value. Delete it and add a new one.');
        if (el.name === 'data') fail('Binary data cannot be edited in the tree.');
        if (spec && (spec.type === 'object' || spec.type === 'array')) fail('Use Add to create a dictionary or a list.');
        const warnings = [];
        if (spec && spec.type === 'string' && el.name !== 'string') warnings.push('The type of this value changes to text.');
        return { text: splice(text, el.start, el.end, valueElement(spec)), warnings };
    }

    /** Opens an empty <dict/> or <array/> and puts `inner` inside it on its own indented lines when the element was on a line of its own. */
    function openContainer(text, el, inner) {
        const base = lineIndent(text, el.start);
        const eol = eolOf(text);
        const unit = Xml.indentUnit(text);
        const open = '<' + el.name + '>';
        const close = '</' + el.name + '>';
        return splice(text, el.start, el.end, open + eol + base + unit + inner + eol + base + close);
    }

    function addEntry(text, path, key, spec) {
        const content = load(text);
        const { el } = find(content, text, path);
        if (el.name !== 'dict' && el.name !== 'array') fail('Values can only be added inside a dictionary or a list.');
        const value = valueElement(spec);
        const isDict = el.name === 'dict';
        if (isDict) {
            if (typeof key !== 'string' || key === '') fail('Enter a key.');
            if (key.length > LIMITS.maxKey) fail('The key is too long.');
            const kids = elementsOf(el);
            for (let k = 0; k + 1 < kids.length; k += 2) if (innerText(text, kids[k]) === key) fail('The key "' + shorten(key) + '" already exists here.');
        }
        const entry = isDict ? '<key>' + Xml.escapeText(key) + '</key>' : '';
        const kids = elementsOf(el);
        if (kids.length === 0) {
            if (el.selfClose) return { text: openContainer(text, el, entry + (isDict ? eolOf(text) + lineIndent(text, el.start) + Xml.indentUnit(text) : '') + value), warnings: [] };
            const base = lineIndent(text, el.start);
            const unit = Xml.indentUnit(text);
            const eol = eolOf(text);
            const body = eol + base + unit + entry + (isDict ? eol + base + unit : '') + value + eol + base;
            return { text: splice(text, el.openEnd, el.closeStart, text.slice(el.openEnd, el.closeStart).includes('\n') ? body : entry + value), warnings: [] };
        }
        const last = kids[kids.length - 1];
        const first = isDict ? kids[kids.length - 2] : last;
        const prevEnd = isDict ? (kids.length > 2 ? kids[kids.length - 3].end : el.openEnd) : (kids.length > 1 ? kids[kids.length - 2].end : el.openEnd);
        const gapBefore = text.slice(prevEnd, first.start);
        const gapBetween = isDict ? text.slice(first.end, last.start) : '';
        return { text: splice(text, last.end, last.end, (/\n/.test(gapBefore) ? gapBefore : '') + entry + gapBetween + value), warnings: [] };
    }

    function deleteEntry(text, path) {
        if (!Array.isArray(path) || path.length === 0) fail('The whole document cannot be deleted.');
        const { el, keyEl } = find(load(text), text, path);
        const warnings = text.slice(keyEl ? keyEl.start : el.start, el.end).includes('<!--') ? ['Comments inside the removed part are removed with it.'] : [];
        return { text: Xml.removeSpan(text, keyEl ? keyEl.start : el.start, el.end), warnings };
    }

    return { setValue, addEntry, deleteEntry };
});
