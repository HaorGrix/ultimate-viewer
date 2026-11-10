/* Document converters, part 4: the HTML reader. Input HTML is never parsed by the browser: a small tokenizer reads it and builds the
 * block model, so scripts, styles, frames, forms, event handlers and every unknown tag are dropped by construction and nothing can run.
 * Only a short list of structural tags is understood. Classic script (window.UVDocHtml) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./docModel.js'), require('./docXml.js'));
    else root.UVDocHtml = factory(root.UVDocModel, root.UVDocXml);
})(typeof self !== 'undefined' ? self : this, function (M, X) {
    'use strict';

    const NAMED = { nbsp: ' ', copy: '©', reg: '®', trade: '™', ndash: '–', mdash: '—', hellip: '…', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', bull: '•', middot: '·', euro: '€', pound: '£', yen: '¥', cent: '¢', times: '×', divide: '÷', deg: '°', plusmn: '±', frac12: '½', para: '¶', sect: '§', larr: '←', rarr: '→', uarr: '↑', darr: '↓', shy: '' };
    const DROP = new Set(['script', 'style', 'template', 'iframe', 'object', 'embed', 'noscript', 'svg', 'math', 'title', 'canvas', 'audio', 'video', 'select', 'textarea', 'button', 'applet', 'frameset', 'form']);
    const BLOCK = new Set(['p', 'div', 'section', 'article', 'header', 'footer', 'main', 'nav', 'aside', 'figure', 'figcaption', 'address', 'details', 'summary', 'dl', 'dt', 'dd', 'center', 'fieldset']);
    const VOID_DROP = new Set(['input', 'link', 'meta', 'base', 'source', 'track', 'param']);
    const MAX_DEPTH = 256;

    /** HTML text to blocks. ctx collects warnings. */
    function parse(html, ctx) {
        const blocks = [];
        const text = String(html);
        let inl = [];
        let bold = 0, ital = 0, code = 0, strike = 0;
        let hrefs = [];
        let pre = false;
        let preBuf = '';
        const lists = [];
        let heading = 0;
        let li = null;
        let table = null;
        let cell = null;
        let quote = 0;
        let imgs = 0;
        let depth = 0;

        const flags = () => { const f = {}; if (bold) f.b = true; if (ital) f.i = true; if (code) f.code = true; if (strike) f.x = true; if (hrefs.length) f.href = hrefs[hrefs.length - 1]; return f; };
        const addText = (s) => {
            if (!s) return;
            const target = cell ? cell.c : inl;
            const last = target[target.length - 1];
            const f = flags();
            if (last && !last.br && ['b', 'i', 'code', 'x', 'href'].every((k) => last[k] === f[k])) last.s += s;
            else target.push(Object.assign({ s }, f));
        };
        const trimRuns = (runs) => {
            while (runs.length && !runs[0].br && !runs[0].s.trim()) runs.shift();
            while (runs.length && !runs[runs.length - 1].br && !runs[runs.length - 1].s.trim()) runs.pop();
            if (runs.length && !runs[0].br) runs[0].s = runs[0].s.replace(/^\s+/, '');
            if (runs.length && !runs[runs.length - 1].br) runs[runs.length - 1].s = runs[runs.length - 1].s.replace(/\s+$/, '');
            return runs;
        };
        const flush = () => {
            const runs = trimRuns(inl);
            inl = [];
            if (!runs.length) return;
            if (heading) ctx.push(blocks, { t: 'h', l: heading, c: runs });
            else if (li) ctx.push(blocks, { t: 'li', ord: li.ord, d: li.d, c: runs });
            else if (quote) ctx.push(blocks, { t: 'quote', c: runs });
            else ctx.push(blocks, { t: 'p', c: runs });
            if (li) li.used = true;
        };

        const tag = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|<!--[\s\S]*?-->|<![^>]*>|<\?[^>]*>/g;
        let last = 0;
        let m;
        while ((m = tag.exec(text))) {
            ctx.tick();
            const chunk = text.slice(last, m.index);
            last = tag.lastIndex;
            if (chunk) {
                const s = X.decode(chunk, NAMED);
                if (pre) preBuf += s; else addText(s.replace(/[ \t\r\n\f]+/g, ' '));
            }
            if (!m[2]) continue;
            const closing = m[1] === '/';
            const name = m[2].toLowerCase();
            const attrs = m[3];
            if (!closing && DROP.has(name)) {
                const close = new RegExp('</' + name + '\\s*>', 'ig');
                close.lastIndex = tag.lastIndex;
                const c = close.exec(text);
                tag.lastIndex = c ? close.lastIndex : text.length;
                last = tag.lastIndex;
                if (name === 'script' || name === 'iframe' || name === 'object' || name === 'embed' || name === 'form') ctx.warn('Scripts, frames, embedded objects and forms were removed. Nothing from them is run or kept.');
                else if (name === 'style') ctx.warn('Style sheets were removed; the result uses its own plain styling.');
                else if (name === 'svg' || name === 'math' || name === 'canvas' || name === 'audio' || name === 'video') ctx.warn('Drawings, formulas, audio and video were not kept.');
                continue;
            }
            if (VOID_DROP.has(name)) continue;
            if (!closing && ++depth > MAX_DEPTH * 4) M.fail('The HTML is nested too deeply to convert.', 'too-deep');
            if (closing) depth = Math.max(0, depth - 1);
            if (/^h[1-6]$/.test(name)) { flush(); heading = closing ? 0 : +name[1]; continue; }
            switch (name) {
                case 'br': if (cell) cell.c.push({ br: true }); else inl.push({ br: true }); break;
                case 'hr': flush(); ctx.push(blocks, { t: 'hr' }); break;
                case 'b': case 'strong': bold = Math.max(0, bold + (closing ? -1 : 1)); break;
                case 'i': case 'em': case 'cite': case 'var': ital = Math.max(0, ital + (closing ? -1 : 1)); break;
                case 'code': case 'kbd': case 'samp': case 'tt': if (!pre) code = Math.max(0, code + (closing ? -1 : 1)); break;
                case 's': case 'del': case 'strike': strike = Math.max(0, strike + (closing ? -1 : 1)); break;
                case 'a': {
                    if (closing) { hrefs.pop(); break; }
                    const h = /\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(' ' + attrs);
                    const raw = h ? X.decode(h[1] !== undefined ? h[1] : h[2] !== undefined ? h[2] : h[3]) : '';
                    const safe = M.safeHref(raw);
                    if (raw && !safe) ctx.warn('A link with an unsafe address (such as javascript:) was kept as plain text.');
                    hrefs.push(safe);
                    if (!safe) hrefs[hrefs.length - 1] = '';
                    break;
                }
                case 'img': {
                    imgs++;
                    const alt = /\salt\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(' ' + attrs);
                    if (alt) addText(X.decode(alt[1] !== undefined ? alt[1] : alt[2], NAMED));
                    break;
                }
                case 'ul': case 'ol': flush(); if (closing) lists.pop(); else lists.push({ ord: name === 'ol' }); break;
                case 'li':
                    flush();
                    if (closing) li = null; else li = { ord: lists.length ? lists[lists.length - 1].ord : false, d: Math.max(0, lists.length - 1), used: false };
                    break;
                case 'blockquote': flush(); quote = Math.max(0, quote + (closing ? -1 : 1)); break;
                case 'pre':
                    if (closing) { if (pre) ctx.push(blocks, { t: 'code', text: preBuf.replace(/^\n/, '').replace(/\n*$/, '\n') }); pre = false; preBuf = ''; } else { flush(); pre = true; preBuf = ''; }
                    break;
                case 'table': flush(); if (closing) { if (table) { if (table.rows.length) ctx.push(blocks, { t: 'table', rows: table.rows }); table = null; } cell = null; } else table = table || { rows: [] }; break;
                case 'tr': if (table) { if (closing) { if (table.row && table.row.length) table.rows.push(table.row); table.row = null; } else table.row = []; } break;
                case 'td': case 'th':
                    if (table && table.row) {
                        if (closing) { if (cell) { trimRuns(cell.c); table.row.push(cell.c); } cell = null; } else { cell = { c: [] }; }
                    }
                    break;
                default: if (BLOCK.has(name)) flush();
            }
        }
        if (last < text.length) { const s = X.decode(text.slice(last), NAMED); if (pre) preBuf += s; else addText(s.replace(/[ \t\r\n\f]+/g, ' ')); }
        if (pre && preBuf) ctx.push(blocks, { t: 'code', text: preBuf.replace(/\n*$/, '\n') });
        flush();
        if (table && table.rows.length) ctx.push(blocks, { t: 'table', rows: table.rows });
        if (imgs) ctx.warn('Images are not kept; ' + (imgs === 1 ? 'its' : 'their') + ' alt text is written instead.');
        return blocks;
    }

    return { parse, NAMED };
});
