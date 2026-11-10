/* Document converters, part 2: a small Markdown reader (CommonMark subset plus pipe tables and strikethrough) into the block model.
 * Raw HTML in the Markdown is kept as plain text, never passed through, so nothing in the input can become markup. Link addresses are
 * checked (javascript:, data: and similar are dropped). Nesting of emphasis and links is capped. Classic script (window.UVDocMd) and
 * CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./docModel.js'));
    else root.UVDocMd = factory(root.UVDocModel);
})(typeof self !== 'undefined' ? self : this, function (M) {
    'use strict';

    const MAX_NEST = 6;
    const BR = '\u0001';

    function plainRuns(text, flags, out) {
        const parts = text.split(BR);
        parts.forEach((p, i) => {
            if (i) out.push({ br: true });
            const s = p.replace(/\s*\n\s*/g, ' ');
            if (s) out.push(Object.assign({ s }, flags));
        });
    }

    /** Parses inline Markdown into runs. ctx collects warnings. */
    function inline(text, ctx, flags, depth) {
        const out = [];
        let buf = '';
        const flush = () => { if (buf) { plainRuns(buf, flags, out); buf = ''; } };
        let i = 0;
        const n = text.length;
        while (i < n) {
            ctx.tick();
            const c = text[i];
            if (c === '\\' && i + 1 < n && /[\\`*_{}[\]()#+\-.!|<>~]/.test(text[i + 1])) { buf += text[i + 1]; i += 2; continue; }
            if (c === '`') {
                const m = /^(`+)([\s\S]*?[^`])\1(?!`)/.exec(text.slice(i));
                if (m) { flush(); out.push(Object.assign({ s: m[2].replace(/\n/g, ' ').replace(/^ (.*) $/, '$1') }, flags, { code: true })); i += m[0].length; continue; }
            }
            if (c === '!' && text[i + 1] === '[') {
                const m = /^!\[([^\]]*)\]\(([^)]*)\)/.exec(text.slice(i));
                if (m) { buf += m[1]; ctx.warn('Images are not kept; their alt text is written instead.'); i += m[0].length; continue; }
            }
            if (c === '[' && depth < MAX_NEST) {
                const close = findBracket(text, i);
                if (close > 0 && text[close + 1] === '(') {
                    const m = /^\(\s*<?([^)\s>]*)>?(?:\s+"[^"]*")?\s*\)/.exec(text.slice(close + 1));
                    if (m) {
                        flush();
                        const href = M.safeHref(m[1]);
                        if (!href && m[1]) ctx.warn('A link with an unsafe address (such as javascript:) was kept as plain text.');
                        for (const r of inline(text.slice(i + 1, close), ctx, href ? Object.assign({}, flags, { href }) : flags, depth + 1)) out.push(r);
                        i = close + 1 + m[0].length;
                        continue;
                    }
                }
            }
            if (c === '<') {
                const m = /^<((?:https?:\/\/|mailto:)[^\s<>]+)>/i.exec(text.slice(i));
                if (m) { flush(); out.push(Object.assign({ s: m[1] }, flags, { href: M.safeHref(m[1]) })); i += m[0].length; continue; }
                if (/^<\/?[a-zA-Z!][^>]*>/.test(text.slice(i))) ctx.warn('Raw HTML in the Markdown is shown as text, not rendered.');
            }
            if ((c === '*' || c === '_' || c === '~') && depth < MAX_NEST) {
                const two = text.substr(i, 2);
                const strong = two === '**' || two === '__';
                const strike = two === '~~';
                const tok = strong || strike ? two : c;
                if ((strong || strike || c !== '~') && (c !== '_' || !/\w/.test(text[i - 1] || ' '))) {
                    const end = findClose(text, i + tok.length, tok, c === '_');
                    if (end > i + tok.length && !/^\s/.test(text.slice(i + tok.length, i + tok.length + 1))) {
                        flush();
                        const f = Object.assign({}, flags, strike ? { x: true } : strong ? { b: true } : { i: true });
                        for (const r of inline(text.slice(i + tok.length, end), ctx, f, depth + 1)) out.push(r);
                        i = end + tok.length;
                        continue;
                    }
                }
            }
            buf += c;
            i++;
        }
        flush();
        return out;
    }

    function findBracket(text, start) {
        let d = 0;
        for (let k = start; k < text.length; k++) {
            if (text[k] === '\\') k++;
            else if (text[k] === '[') d++;
            else if (text[k] === ']' && --d === 0) return k;
        }
        return -1;
    }

    function findClose(text, from, tok, underscore) {
        let k = from;
        while ((k = text.indexOf(tok, k)) >= 0) {
            if (text[k - 1] === '\\') { k++; continue; }
            if (tok.length === 1 && text[k + 1] === tok) { k += 2; continue; }
            if (underscore && /\w/.test(text[k + tok.length] || ' ')) { k++; continue; }
            if (/\s/.test(text[k - 1] || '')) { k++; continue; }
            return k;
        }
        return -1;
    }

    const SEPARATOR = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/;
    const LIST = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;

    function splitRow(line) {
        let s = line.trim();
        if (s.startsWith('|')) s = s.slice(1);
        if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
        const cells = [];
        let cur = '';
        for (let k = 0; k < s.length; k++) {
            if (s[k] === '\\' && s[k + 1] === '|') { cur += '|'; k++; } else if (s[k] === '|') { cells.push(cur.trim()); cur = ''; } else cur += s[k];
        }
        cells.push(cur.trim());
        return cells;
    }

    /** Markdown text to blocks. */
    function parse(text, ctx) {
        // eslint-disable-next-line no-control-regex -- control characters are exactly what is being removed
        const lines = text.replace(/\r\n?/g, '\n').replace(/[\u0000\u0001]/g, '').split('\n');
        const blocks = [];
        const indents = [];
        let i = 0;
        let lastLi = null;
        if (lines[0] === '---') {
            const end = lines.indexOf('---', 1);
            if (end > 0 && lines.slice(1, end).every((l) => /^[\w-]+\s*:|^\s|^$|^#/.test(l))) {
                ctx.push(blocks, { t: 'code', text: lines.slice(1, end).join('\n') });
                ctx.warn('The front matter at the top is kept as a code block.');
                i = end + 1;
            }
        }
        const inl = (s) => inline(s, ctx, {}, 0);
        while (i < lines.length) {
            ctx.tick();
            const line = lines[i];
            if (!line.trim()) { i++; continue; }
            const fence = /^(\s*)(`{3,}|~{3,})\s*([^`\s]*)/.exec(line);
            if (fence) {
                const body = [];
                i++;
                while (i < lines.length && !new RegExp('^\\s*' + fence[2][0] + '{' + fence[2].length + ',}\\s*$').test(lines[i])) body.push(lines[i++].replace(new RegExp('^\\s{0,' + fence[1].length + '}'), ''));
                i++;
                ctx.push(blocks, { t: 'code', text: body.join('\n') + '\n', lang: fence[3] });
                lastLi = null; indents.length = 0;
                continue;
            }
            const atx = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
            if (atx) { ctx.push(blocks, { t: 'h', l: atx[1].length, c: inl(atx[2]) }); i++; lastLi = null; indents.length = 0; continue; }
            if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) { ctx.push(blocks, { t: 'hr' }); i++; lastLi = null; indents.length = 0; continue; }
            if (/^\s{0,3}>/.test(line)) {
                const q = [];
                while (i < lines.length && /^\s{0,3}>/.test(lines[i])) q.push(lines[i++].replace(/^\s{0,3}>\s?/, ''));
                ctx.push(blocks, { t: 'quote', c: inl(q.join(BR + '\n').replace(new RegExp(BR + '\\n$'), '')) });
                lastLi = null; indents.length = 0;
                continue;
            }
            const li = LIST.exec(line);
            if (li) {
                const indent = li[1].replace(/\t/g, '    ').length;
                while (indents.length && indent < indents[indents.length - 1]) indents.pop();
                if (!indents.length || indent > indents[indents.length - 1]) indents.push(indent);
                const ord = /\d/.test(li[2]);
                lastLi = { t: 'li', ord, d: indents.length - 1, n: ord ? parseInt(li[2], 10) : 0, c: inl(li[3]) };
                if (!ord) delete lastLi.n;
                ctx.push(blocks, lastLi);
                i++;
                continue;
            }
            if (lastLi && /^\s{2,}\S/.test(line) && !SEPARATOR.test(line)) {
                for (const r of inl(' ' + line.trim())) lastLi.c.push(r);
                i++;
                continue;
            }
            if (line.includes('|') && i + 1 < lines.length && SEPARATOR.test(lines[i + 1]) && lines[i + 1].includes('-') && (lines[i + 1].includes('|') || splitRow(line).length === 1)) {
                const head = splitRow(line);
                const rows = [head.map(inl)];
                i += 2;
                while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
                    const cells = splitRow(lines[i++]);
                    rows.push(Array.from({ length: head.length }, (_, k) => inl(cells[k] || '')));
                    if (rows.length > M.LIMITS.tableRows) { ctx.warn('The table was cut after ' + M.LIMITS.tableRows + ' rows.'); break; }
                }
                ctx.push(blocks, { t: 'table', rows });
                lastLi = null; indents.length = 0;
                continue;
            }
            const para = [];
            while (i < lines.length && lines[i].trim() && !/^\s{0,3}(#{1,6}\s|>|`{3,}|~{3,})/.test(lines[i]) && !LIST.test(lines[i]) && !(para.length && /^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(lines[i]))) {
                const hard = / {2,}$|\\$/.test(lines[i]);
                para.push(lines[i].replace(/( {2,}|\\)$/, '').trim() + (hard ? BR : ''));
                i++;
                const setext = i < lines.length && /^\s{0,3}(=+|-+)\s*$/.exec(lines[i]);
                if (setext && para.length) { i++; ctx.push(blocks, { t: 'h', l: setext[1][0] === '=' ? 1 : 2, c: inl(para.join('\n')) }); para.length = 0; break; }
            }
            if (para.length) ctx.push(blocks, { t: 'p', c: inl(para.join('\n').replace(new RegExp(BR + '$'), '')) });
            lastLi = null; indents.length = 0;
        }
        return blocks;
    }

    return { parse, inline };
});
