/* Feed (RSS and Atom) item editor and link shortcut (.url, .webloc) editor logic. Feed items are changed by splicing the XML
 * text through the offset scanner, so everything outside the edited element stays byte for byte. Links are checked: only http,
 * https, mailto and file are accepted (javascript: and data: are refused). No DOM.
 * view(text, ext) describes the form; apply(text, ext, op) returns { ok, text, warnings } or { ok: false, error }. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./tgKit.js'), require('./tgXml.js'));
    else root.UVTgFeed = factory(root.UVTgKit, root.UVTgXml);
})(typeof self !== 'undefined' ? self : this, function (Kit, X) {
    'use strict';

    const { fail, ok, guard, field, splice } = Kit;
    const EXTENSIONS = ['rss', 'atom', 'url', 'webloc'];
    const ISO = /^\d{4}-\d{2}-\d{2}(?:[Tt ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:[Zz]|[+-]\d{2}:\d{2})?)?$/;

    function feedInfo(text) {
        const rootEl = X.parse(text);
        const name = X.local(rootEl.name);
        if (name === 'rss') {
            const channel = X.child(rootEl, 'channel');
            if (!channel) fail('This RSS file has no channel.');
            return { atom: false, parent: channel, items: X.childrenNamed(channel, 'item') };
        }
        if (name === 'feed') return { atom: true, parent: rootEl, items: X.childrenNamed(rootEl, 'entry') };
        return fail('This is not an RSS or Atom feed.');
    }

    const FIELDS = [['title', 'Title'], ['link', 'Link'], ['date', 'Date'], ['summary', 'Summary']];
    const tagOf = (atom, key) => (key === 'date' ? (atom ? 'updated' : 'pubDate') : key === 'summary' ? (atom ? 'summary' : 'description') : key);

    function readField(text, atom, item, key) {
        const el = X.child(item, tagOf(atom, key));
        if (!el) return '';
        if (atom && key === 'link') {
            const link = X.childrenNamed(item, 'link').find((l) => (X.attrOf(text, l, 'rel') || 'alternate') === 'alternate') || el;
            return X.attrOf(text, link, 'href') || '';
        }
        const v = X.textOf(text, el);
        return v === null ? '' : v;
    }

    function feedView(text) {
        const info = feedInfo(text);
        return {
            ok: true, kind: 'form', canAdd: true, canDelete: true, canMove: true, addLabel: info.atom ? 'Add entry' : 'Add item', global: [], actions: [],
            notes: ['Everything outside the edited element is kept as it is.'],
            total: info.items.length, truncated: info.items.length > Kit.LIMITS.maxItems,
            items: info.items.slice(0, Kit.LIMITS.maxItems).map((item, i) => ({
                title: (info.atom ? 'Entry ' : 'Item ') + (i + 1), actions: [],
                fields: FIELDS.map(([key, label]) => field(key, label, readField(text, info.atom, item, key), { kind: key === 'summary' ? 'textarea' : 'text', readOnly: Boolean(X.child(item, tagOf(info.atom, key)) && X.textOf(text, X.child(item, tagOf(info.atom, key))) === null && !(info.atom && key === 'link')), hint: key === 'link' ? 'http, https, mailto or file' : undefined })),
            })),
        };
    }

    function feedApply(text, op) {
        const info = feedInfo(text);
        const pick = () => { if (!Number.isInteger(op.item) || !info.items[op.item]) fail('That entry does not exist.'); return info.items[op.item]; };
        let out;
        if (op.type === 'set') {
            const item = pick();
            const spec = FIELDS.find(([k]) => k === op.key);
            if (!spec) fail('That field cannot be edited.');
            const value = op.key === 'summary' ? Kit.textValue(op.value, spec[1]) : Kit.lineValue(op.value, spec[1]).trim();
            if (op.key === 'link') Kit.safeUrl(value, 'The link');
            if (op.key === 'date' && value !== '') {
                if (info.atom ? !ISO.test(value) : Number.isNaN(Date.parse(value))) fail(info.atom ? 'The date must look like 2026-11-03T10:00:00Z.' : 'The date must look like Tue, 3 Nov 2026 10:00:00 +0000.');
            }
            const tag = tagOf(info.atom, op.key);
            const el = X.child(item, tag);
            if (info.atom && op.key === 'link') {
                const link = X.childrenNamed(item, 'link').find((l) => (X.attrOf(text, l, 'rel') || 'alternate') === 'alternate');
                if (!link || !link.attrs.some((a) => a.name === 'href')) fail('This entry has no link to edit.');
                out = X.setAttr(text, link, 'href', value);
            } else if (el) out = X.setText(text, el, value);
            else if (value === '') return ok(text);
            else out = X.addChild(text, item, tag, value);
        } else if (op.type === 'add') {
            const eol = Kit.eolOf(text);
            const p = info.parent;
            if (p.selfClose) fail('The feed is empty and cannot receive an item here.');
            const now = new Date();
            const inner = info.atom
                ? '<title>New entry</title><id>urn:uuid:' + Kit.randomId(8) + '-' + Kit.randomId(4) + '-' + Kit.randomId(4) + '-' + Kit.randomId(4) + '-' + Kit.randomId(12) + '</id><updated>' + now.toISOString().replace(/\.\d+Z$/, 'Z') + '</updated>'
                : '<title>New item</title>';
            const node = info.atom ? 'entry' : 'item';
            const at = p.closeStart;
            const lineStart = text.lastIndexOf('\n', at - 1) + 1;
            const indent = /^[ \t]*$/.test(text.slice(lineStart, at)) ? text.slice(lineStart, at) : '';
            out = indent || text.slice(p.openEnd, at).includes('\n')
                ? splice(text, lineStart, lineStart, (indent + '  ') + '<' + node + '>' + inner + '</' + node + '>' + eol)
                : splice(text, at, at, '<' + node + '>' + inner + '</' + node + '>');
        } else if (op.type === 'delete') out = X.removeEl(text, pick());
        else if (op.type === 'move') {
            const i = pick() && op.item;
            const j = i + (op.dir < 0 ? -1 : 1);
            if (!info.items[j]) fail('The entry cannot move further.');
            out = X.swap(text, info.items[i], info.items[j]);
        } else fail('Unknown change.');
        X.parse(out);
        return ok(out);
    }

    // ---- link shortcuts ---------------------------------------------------------------------------

    function urlLine(text) {
        const m = /^(URL=)(.*?)(\r?)$/im.exec(text);
        if (!m) fail('This shortcut has no URL line.');
        return { start: m.index + m[1].length, end: m.index + m[1].length + m[2].length, value: m[2].trim() };
    }

    function weblocString(text) {
        const rootEl = X.parse(text);
        const dict = X.child(rootEl, 'dict');
        if (!dict) fail('This is not a link file (no dictionary).');
        const list = X.kids(dict);
        for (let i = 0; i + 1 < list.length; i++) if (X.local(list[i].name) === 'key' && X.textOf(text, list[i]) === 'URL' && X.local(list[i + 1].name) === 'string') return list[i + 1];
        return fail('This link file has no URL entry.');
    }

    function shortcutView(text, ext) {
        const value = ext === 'url' ? urlLine(text).value : X.textOf(text, weblocString(text)) || '';
        const bad = Kit.ALLOWED_SCHEMES.includes(Kit.schemeOf(value)) ? [] : ['The current link uses a scheme that is not allowed. Enter an http, https, mailto or file link to replace it.'];
        return { ok: true, kind: 'form', canAdd: false, canDelete: false, canMove: false, global: [], actions: [], notes: bad, total: 1, truncated: false, items: [{ title: 'Link', actions: [], fields: [field('URL', 'URL', value, { hint: 'http, https, mailto or file' })] }] };
    }

    function shortcutApply(text, ext, op) {
        if (op.type !== 'set' || op.key !== 'URL') fail('Only the URL can be edited.');
        const url = Kit.safeUrl(op.value, 'The URL');
        if (ext === 'url') {
            const l = urlLine(text);
            return ok(splice(text, l.start, l.end, url));
        }
        const out = X.setText(text, weblocString(text), url);
        X.parse(out);
        return ok(out);
    }

    function view(text, ext) { return guard(() => (ext === 'url' || ext === 'webloc' ? (Kit.checkSize(text), shortcutView(text, ext)) : feedView(text))); }
    function apply(text, ext, op) { return guard(() => (ext === 'url' || ext === 'webloc' ? (Kit.checkSize(text), shortcutApply(text, ext, op)) : feedApply(text, op))); }

    return { EXTENSIONS, view, apply };
});
