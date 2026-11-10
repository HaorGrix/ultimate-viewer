/* Document converters, part 3: a small, safe XML event walker used by the Word, OpenDocument and EPUB readers.
 * It never expands entities from the file: a file that defines any (<!ENTITY) is refused, and only the five built-in entities plus
 * numeric references are decoded. Depth, node count and time are capped. Names are kept as written (w:p, text:p).
 * Classic script (window.UVDocXml) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./docModel.js'));
    else root.UVDocXml = factory(root.UVDocModel);
})(typeof self !== 'undefined' ? self : this, function (M) {
    'use strict';

    const MAX_DEPTH = 200;
    const MAX_NODES = 3000000;
    const BASIC = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

    function decode(s, extra) {
        if (s.indexOf('&') < 0) return s;
        return s.replace(/&(#x[0-9a-fA-F]{1,6}|#\d{1,7}|[a-zA-Z][a-zA-Z0-9]{1,10});/g, (m, name) => {
            if (name[0] === '#') {
                const cp = name[1] === 'x' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
                return cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) && (cp >= 32 || cp === 9 || cp === 10 || cp === 13) ? String.fromCodePoint(cp) : '�';
            }
            if (name in BASIC) return BASIC[name];
            return extra && Object.prototype.hasOwnProperty.call(extra, name) ? extra[name] : m;
        });
    }

    const ATTR = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

    /**
     * Walks XML text and calls handlers.start(name, attrs, selfClosing), handlers.end(name) and handlers.text(string).
     * Throws a DocError for entity definitions, unbalanced input beyond repair, or limits.
     */
    function walk(xml, handlers, ctx) {
        if (/<!ENTITY/i.test(xml)) M.fail('The file defines XML entities, which are refused for safety.', 'entity');
        const n = xml.length;
        let i = 0;
        let depth = 0;
        let nodes = 0;
        while (i < n) {
            ctx.tick();
            const lt = xml.indexOf('<', i);
            if (lt < 0) { handlers.text(decode(xml.slice(i))); break; }
            if (lt > i) handlers.text(decode(xml.slice(i, lt)));
            if (++nodes > MAX_NODES) M.fail('The file has too many elements to convert.', 'too-large');
            if (xml.startsWith('<!--', lt)) { const e = xml.indexOf('-->', lt + 4); if (e < 0) M.fail('The XML is damaged (an unclosed comment).'); i = e + 3; continue; }
            if (xml.startsWith('<![CDATA[', lt)) { const e = xml.indexOf(']]>', lt); if (e < 0) M.fail('The XML is damaged (an unclosed CDATA section).'); handlers.text(xml.slice(lt + 9, e)); i = e + 3; continue; }
            if (xml.startsWith('<?', lt)) { const e = xml.indexOf('?>', lt); if (e < 0) M.fail('The XML is damaged (an unclosed instruction).'); i = e + 2; continue; }
            if (xml.startsWith('<!', lt)) {
                let k = lt + 2;
                let bracket = 0;
                while (k < n && !(xml[k] === '>' && bracket === 0)) { if (xml[k] === '[') bracket++; else if (xml[k] === ']') bracket--; k++; }
                if (k >= n) M.fail('The XML is damaged (an unclosed declaration).');
                i = k + 1;
                continue;
            }
            let e = lt + 1;
            let quote = '';
            while (e < n) {
                const ch = xml[e];
                if (quote) { if (ch === quote) quote = ''; } else if (ch === '"' || ch === "'") quote = ch; else if (ch === '>') break;
                e++;
            }
            if (e >= n) M.fail('The XML is damaged (an unclosed tag).');
            const inner = xml.slice(lt + 1, e);
            i = e + 1;
            if (inner[0] === '/') { depth = Math.max(0, depth - 1); handlers.end(inner.slice(1).trim()); continue; }
            const selfClosing = inner.endsWith('/');
            const body = selfClosing ? inner.slice(0, -1) : inner;
            const sp = body.search(/\s/);
            const name = sp < 0 ? body : body.slice(0, sp);
            const attrs = {};
            if (sp > 0) {
                ATTR.lastIndex = 0;
                let m;
                while ((m = ATTR.exec(body.slice(sp)))) attrs[m[1]] = decode(m[2] !== undefined ? m[2] : m[3]);
            }
            handlers.start(name, attrs, selfClosing);
            if (selfClosing) handlers.end(name);
            else if (++depth > MAX_DEPTH) M.fail('The XML is nested too deeply to convert.', 'too-deep');
        }
    }

    return { walk, decode };
});
