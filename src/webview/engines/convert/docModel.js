/* Document converters, part 1: the shared block model, the limits, and the writers (HTML, Markdown, plain text, RTF, DOCX).
 * Every reader in the other doc*.js files produces this model and every writer here consumes it, so a new format needs one reader
 * and one writer, not a pair per combination. Pure logic: no DOM, no network, no eval. Output text is built only from the model and
 * always escaped, so nothing from an input file can run in the result.
 *
 * Model: a list of blocks. Block: { t: 'h', l: 1..6, c } | { t: 'p', c } | { t: 'li', ord, d, n?, c } | { t: 'code', text } | { t: 'quote', c } |
 * { t: 'table', rows: Inline[][] (first row is the header) } | { t: 'hr' }. Inline c: runs { s, b?, i?, x?, code?, href? } or { br: true }.
 *
 * Classic script (window.UVDocModel) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('../../libs/jszip.min.js'));
    else root.UVDocModel = factory(root.JSZip);
})(typeof self !== 'undefined' ? self : this, function (JSZip) {
    'use strict';

    const LIMITS = Object.freeze({ inputBytes: 32 * 1024 * 1024, blocks: 200000, outputBytes: 64 * 1024 * 1024, millis: 20000, tableRows: 10000, tableCols: 200 });

    class DocError extends Error { constructor(code, message) { super(message); this.name = 'DocError'; this.code = code; } }
    const fail = (message, code) => { throw new DocError(code || 'invalid', message); };

    /** Tracks warnings (each said once), the time budget and the block count for one conversion. */
    function makeCtx() {
        const warns = new Set();
        const started = Date.now();
        let ticks = 0;
        return {
            warn: (m) => { warns.add(m); },
            warnings: () => Array.from(warns),
            tick() { if ((++ticks & 255) === 0 && Date.now() - started > LIMITS.millis) fail('The file took too long to convert and was stopped.', 'time'); },
            push(out, block) { if (out.length >= LIMITS.blocks) fail('The file has too many blocks to convert.', 'too-large'); out.push(block); },
            unpacked: 0,
        };
    }

    const SAFE_URL = /^(?:https?:|mailto:|tel:|#|\/|\.{1,2}\/|[^:]*$)/i;
    /** A link address that is safe to write into a document, or '' (javascript:, data:, file: and other schemes are never kept). */
    function safeHref(raw) {
        // eslint-disable-next-line no-control-regex -- control characters are exactly what is being removed or refused
        const u = String(raw || '').replace(/[\u0000-\u0020\u007f-\u009f\u200b-\u200f\u2028\u2029\ufeff]/g, '').slice(0, 2000);
        // eslint-disable-next-line no-control-regex -- control characters are exactly what is being removed or refused
        return u && SAFE_URL.test(u) ? String(raw).trim().replace(/[\u0000-\u001f\u007f-\u009f]/g, '').slice(0, 2000) : '';
    }

    const HTML_ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    const esc = (s) => String(s).replace(/[&<>"']/g, (c) => HTML_ESC[c]);
    // eslint-disable-next-line no-control-regex -- control characters are exactly what is being removed or refused
    const stripControl = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '');
    const plain = (c) => c.map((r) => (r.br ? '\n' : r.s)).join('');

    const CSS = 'body{font:16px/1.6 system-ui,sans-serif;max-width:46rem;margin:2rem auto;padding:0 1rem;color:#1f2328;background:#fff}'
        + 'h1,h2,h3,h4,h5,h6{line-height:1.25;margin:1.4em 0 .5em}pre,code{font-family:ui-monospace,Consolas,monospace;background:#f3f4f6}'
        + 'pre{padding:.75rem;overflow:auto}code{padding:.1em .3em}pre code{padding:0}blockquote{margin:1em 0;padding-left:1rem;border-left:4px solid #c9ced6;color:#4b5563}'
        + 'table{border-collapse:collapse;max-width:100%;display:block;overflow-x:auto}th,td{border:1px solid #c9ced6;padding:.35rem .6rem;text-align:left}th{background:#f3f4f6}a{color:#0b57d0}';

    // ---- HTML ----
    function inlHtml(c) {
        return c.map((r) => {
            if (r.br) return '<br>';
            let s = esc(r.s);
            if (r.code) s = '<code>' + s + '</code>';
            if (r.b) s = '<strong>' + s + '</strong>';
            if (r.i) s = '<em>' + s + '</em>';
            if (r.x) s = '<del>' + s + '</del>';
            if (r.href) s = '<a href="' + esc(r.href) + '" rel="noopener noreferrer">' + s + '</a>';
            return s;
        }).join('');
    }

    function bodyHtml(blocks) {
        const out = [];
        const stack = [];
        const closeTo = (len) => {
            while (stack.length > len) { const top = stack.pop(); out.push((top.open ? '</li>' : '') + '</' + top.tag + '>'); }
        };
        for (let k = 0; k < blocks.length; k++) {
            const b = blocks[k];
            if (b.t === 'li') {
                const d = Math.min(b.d, 8);
                const tag = b.ord ? 'ol' : 'ul';
                closeTo(d + 1);
                if (stack.length === d + 1 && stack[d].tag !== tag) closeTo(d);
                if (stack.length === d + 1) { if (stack[d].open) out.push('</li>'); stack[d].open = false; }
                while (stack.length < d + 1) {
                    if (stack.length && !stack[stack.length - 1].open) { out.push('<li>'); stack[stack.length - 1].open = true; }
                    out.push('<' + tag + '>'); stack.push({ tag, open: false });
                }
                out.push('<li>' + inlHtml(b.c)); stack[d].open = true;
                continue;
            }
            closeTo(0);
            if (b.t === 'h') out.push('<h' + b.l + '>' + inlHtml(b.c) + '</h' + b.l + '>');
            else if (b.t === 'p') out.push('<p>' + inlHtml(b.c) + '</p>');
            else if (b.t === 'quote') out.push('<blockquote><p>' + inlHtml(b.c) + '</p></blockquote>');
            else if (b.t === 'code') out.push('<pre><code>' + esc(b.text) + '</code></pre>');
            else if (b.t === 'hr') out.push('<hr>');
            else if (b.t === 'table') {
                const head = b.rows[0] || [];
                out.push('<table><thead><tr>' + head.map((c) => '<th>' + inlHtml(c) + '</th>').join('') + '</tr></thead><tbody>'
                    + b.rows.slice(1).map((r) => '<tr>' + r.map((c) => '<td>' + inlHtml(c) + '</td>').join('') + '</tr>').join('') + '</tbody></table>');
            }
        }
        closeTo(0);
        return out.join('\n');
    }

    /** A standalone page. The Content-Security-Policy meta tag forbids scripts, frames, forms and network access, so even a
     *  mistake in escaping could not run code when the page is opened. */
    function toHtml(blocks, title) {
        const heading = blocks.find((b) => b.t === 'h');
        const name = esc(title || (heading ? plain(heading.c) : '') || 'Document').slice(0, 200);
        return '<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n'
            + '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:">\n'
            + '<title>' + name + '</title>\n<style>' + CSS + '</style>\n</head>\n<body>\n' + bodyHtml(blocks) + '\n</body>\n</html>\n';
    }

    // ---- Markdown ----
    const mdEsc = (s) => s.replace(/([\\`*_[\]<>|~])/g, '\\$1').replace(/^(\s*)([#+-]|\d+[.)])(\s|$)/, '$1\\$2$3');
    function inlMd(c, inTable) {
        return c.map((r) => {
            if (r.br) return inTable ? ' ' : '  \n';
            let s;
            if (r.code) { const fence = /`/.test(r.s) ? '``' : '`'; s = fence + (/`/.test(r.s) ? ' ' + r.s + ' ' : r.s) + fence; } else s = mdEsc(r.s);
            if (inTable) s = s.replace(/\n/g, ' ');
            if (r.b) s = '**' + s + '**';
            if (r.i) s = '*' + s + '*';
            if (r.x) s = '~~' + s + '~~';
            if (r.href) s = '[' + s + '](' + r.href.replace(/[()\s]/g, (ch) => encodeURIComponent(ch)) + ')';
            return s;
        }).join('');
    }

    function toMd(blocks) {
        const out = [];
        const counters = [];
        const kinds = [];
        let prevLi = false;
        for (const b of blocks) {
            if (b.t === 'li') {
                const d = Math.min(b.d, 8);
                counters.length = d + 1;
                if (kinds[d] !== b.ord) counters[d] = 0;
                kinds[d] = b.ord;
                counters[d] = b.n || (counters[d] || 0) + 1;
                const pad = '   '.repeat(d);
                const mark = b.ord ? counters[d] + '. ' : '- ';
                if (!prevLi && out.length) out.push('');
                out.push(pad + mark + inlMd(b.c));
                prevLi = true;
                continue;
            }
            counters.length = 0;
            kinds.length = 0;
            prevLi = false;
            if (out.length) out.push('');
            if (b.t === 'h') out.push('#'.repeat(b.l) + ' ' + inlMd(b.c).replace(/\n/g, ' '));
            else if (b.t === 'p') out.push(inlMd(b.c));
            else if (b.t === 'quote') out.push(inlMd(b.c).split('\n').map((l) => '> ' + l).join('\n'));
            else if (b.t === 'code') { const fence = '`'.repeat(Math.max(3, (b.text.match(/`+/g) || ['']).reduce((m, x) => Math.max(m, x.length), 0) + 1)); out.push(fence + (/^[\w+#.-]{1,20}$/.test(b.lang || '') ? b.lang : '') + '\n' + b.text.replace(/\n$/, '') + '\n' + fence); }
            else if (b.t === 'hr') out.push('---');
            else if (b.t === 'table') {
                const cols = Math.max(1, ...b.rows.map((r) => r.length));
                const row = (r) => '| ' + Array.from({ length: cols }, (_, i) => inlMd(r[i] || [], true)).join(' | ') + ' |';
                out.push(row(b.rows[0] || []), '| ' + Array(cols).fill('---').join(' | ') + ' |', ...b.rows.slice(1).map(row));
            }
        }
        return out.join('\n') + '\n';
    }

    // ---- plain text ----
    function inlTxt(c) {
        return c.map((r) => (r.br ? '\n' : r.href && r.href !== r.s ? r.s + ' (' + r.href + ')' : r.s)).join('');
    }

    function toTxt(blocks) {
        const out = [];
        const counters = [];
        const kinds = [];
        let prevLi = false;
        for (const b of blocks) {
            if (b.t === 'li') {
                const d = Math.min(b.d, 8);
                counters.length = d + 1;
                if (kinds[d] !== b.ord) counters[d] = 0;
                kinds[d] = b.ord;
                counters[d] = b.n || (counters[d] || 0) + 1;
                if (!prevLi && out.length) out.push('');
                out.push('  '.repeat(d) + (b.ord ? counters[d] + '. ' : '- ') + inlTxt(b.c));
                prevLi = true;
                continue;
            }
            counters.length = 0;
            kinds.length = 0;
            prevLi = false;
            if (out.length) out.push('');
            if (b.t === 'code') out.push(b.text.replace(/\n$/, ''));
            else if (b.t === 'hr') out.push('----');
            else if (b.t === 'quote') out.push(inlTxt(b.c).split('\n').map((l) => '> ' + l).join('\n'));
            else if (b.t === 'table') out.push(b.rows.map((r) => r.map((c) => inlTxt(c).replace(/\s*\n\s*/g, ' ')).join('\t')).join('\n'));
            else out.push(inlTxt(b.c));
        }
        return out.join('\n') + '\n';
    }

    // ---- RTF ----
    const RTF_SIZE = [0, 44, 36, 30, 26, 24, 23];
    function rtfText(s) {
        let o = '';
        for (const ch of s) {
            const cp = ch.codePointAt(0);
            if (ch === '\\' || ch === '{' || ch === '}') o += '\\' + ch;
            else if (ch === '\n') o += '\\line ';
            else if (ch === '\t') o += '\\tab ';
            else if (cp >= 32 && cp < 127) o += ch;
            else if (cp < 32) continue;
            else if (cp > 0xffff) { const v = cp - 0x10000; o += '\\u' + (0xd800 + (v >> 10) - 65536) + '?\\u' + (0xdc00 + (v & 0x3ff) - 65536) + '?'; } else o += '\\u' + (cp > 32767 ? cp - 65536 : cp) + '?';
        }
        return o;
    }
    function inlRtf(c) {
        return c.map((r) => {
            if (r.br) return '\\line ';
            let s = rtfText(r.s);
            const on = (r.b ? '\\b ' : '') + (r.i ? '\\i ' : '') + (r.x ? '\\strike ' : '') + (r.code ? '\\f1 ' : '');
            s = '{' + on + s + '}';
            if (r.href) s = '{\\field{\\*\\fldinst{HYPERLINK "' + r.href.replace(/[\\{}"]/g, '') + '"}}{\\fldrslt{\\ul ' + s + '}}}';
            return s;
        }).join('');
    }
    function toRtf(blocks) {
        const out = ['{\\rtf1\\ansi\\ansicpg1252\\deff0{\\fonttbl{\\f0\\fswiss Calibri;}{\\f1\\fmodern Consolas;}}\\fs22'];
        for (const b of blocks) {
            if (b.t === 'h') out.push('\\pard\\sb240\\sa80{\\b\\fs' + RTF_SIZE[b.l] + ' ' + inlRtf(b.c) + '}\\par');
            else if (b.t === 'p') out.push('\\pard\\sa120 ' + inlRtf(b.c) + '\\par');
            else if (b.t === 'li') out.push('\\pard\\li' + (360 * (Math.min(b.d, 8) + 1)) + '\\fi-360\\sa40 ' + (b.ord ? rtfText((b.n || 1) + '.') : '\\bullet') + '\\tab ' + inlRtf(b.c) + '\\par');
            else if (b.t === 'quote') out.push('\\pard\\li720\\sa120{\\i ' + inlRtf(b.c) + '}\\par');
            else if (b.t === 'code') for (const line of b.text.replace(/\n$/, '').split('\n')) out.push('\\pard\\li360\\sa0{\\f1 ' + rtfText(line) + '}\\par');
            else if (b.t === 'hr') out.push('\\pard\\brdrb\\brdrs\\brdrw10\\brsp20\\par');
            else if (b.t === 'table') for (const r of b.rows) out.push('\\pard\\sa40 ' + r.map((c) => inlRtf(c)).join('\\tab ') + '\\par');
        }
        return out.join('\n') + '\n}\n';
    }

    // ---- DOCX ----
    const W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
    const xesc = (s) => stripControl(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

    function styles() {
        const sizes = [0, 40, 32, 28, 26, 24, 22];
        let s = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ' + W_NS + '><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>'
            + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>';
        for (let l = 1; l <= 6; l++) s += '<w:style w:type="paragraph" w:styleId="Heading' + l + '"><w:name w:val="heading ' + l + '"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="' + (l - 1) + '"/></w:pPr><w:rPr><w:b/><w:sz w:val="' + sizes[l] + '"/></w:rPr></w:style>';
        s += '<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="720"/></w:pPr><w:rPr><w:i/></w:rPr></w:style>'
            + '<w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0"/><w:ind w:left="360"/></w:pPr><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:sz w:val="20"/></w:rPr></w:style>'
            + '<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="40"/></w:pPr></w:style>'
            + '<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0B57D0"/><w:u w:val="single"/></w:rPr></w:style>'
            + '<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:color="999999"/><w:left w:val="single" w:sz="4" w:color="999999"/><w:bottom w:val="single" w:sz="4" w:color="999999"/><w:right w:val="single" w:sz="4" w:color="999999"/><w:insideH w:val="single" w:sz="4" w:color="999999"/><w:insideV w:val="single" w:sz="4" w:color="999999"/></w:tblBorders></w:tblPr></w:style></w:styles>';
        return s;
    }

    function numbering(restarts) {
        const lvls = (fmt, text) => Array.from({ length: 9 }, (_, i) => '<w:lvl w:ilvl="' + i + '"><w:start w:val="1"/><w:numFmt w:val="' + fmt + '"/><w:lvlText w:val="' + (fmt === 'bullet' ? '\u2022' : '%' + (i + 1) + '.') + '"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="' + (720 * (i + 1)) + '" w:hanging="360"/></w:pPr></w:lvl>').join('') + text;
        let s = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering ' + W_NS + '><w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>' + lvls('bullet', '') + '</w:abstractNum>'
            + '<w:abstractNum w:abstractNumId="2"><w:multiLevelType w:val="hybridMultilevel"/>' + lvls('decimal', '') + '</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num>';
        restarts.forEach((_, i) => { s += '<w:num w:numId="' + (i + 2) + '"><w:abstractNumId w:val="2"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>'; });
        return s + '</w:numbering>';
    }

    async function toDocx(blocks) {
        if (!JSZip) fail('The Word writer is not available in this window. Reload the window and try again.', 'unavailable');
        const rels = [];
        const relFor = (href) => { rels.push(href); return 'rId' + (rels.length + 10); };
        const runs = (c, extra) => c.map((r) => {
            if (r.br) return '<w:r><w:br/></w:r>';
            const rpr = (r.href ? '<w:rStyle w:val="Hyperlink"/>' : '') + (r.code ? '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/>' : '') + (r.b || extra === 'b' ? '<w:b/>' : '') + (r.i ? '<w:i/>' : '') + (r.x ? '<w:strike/>' : '');
            const run = '<w:r>' + (rpr ? '<w:rPr>' + rpr + '</w:rPr>' : '') + '<w:t xml:space="preserve">' + xesc(r.s) + '</w:t></w:r>';
            return r.href ? '<w:hyperlink r:id="' + relFor(r.href) + '">' + run + '</w:hyperlink>' : run;
        }).join('');
        const para = (style, c, ppr, extra) => '<w:p><w:pPr>' + (style ? '<w:pStyle w:val="' + style + '"/>' : '') + (ppr || '') + '</w:pPr>' + runs(c, extra) + '</w:p>';
        const body = [];
        const orderedRuns = [];
        let listKind = '';
        for (const b of blocks) {
            if (b.t === 'li') {
                const d = Math.min(b.d, 8);
                const kind = b.ord ? 'o' : 'u';
                if (d === 0 && listKind !== kind) { listKind = kind; if (b.ord) orderedRuns.push(1); }
                const numId = b.ord ? orderedRuns.length + 1 : 1;
                body.push(para('ListParagraph', b.c, '<w:numPr><w:ilvl w:val="' + d + '"/><w:numId w:val="' + numId + '"/></w:numPr>'));
                continue;
            }
            listKind = '';
            if (b.t === 'h') body.push(para('Heading' + b.l, b.c));
            else if (b.t === 'p') body.push(para('', b.c));
            else if (b.t === 'quote') body.push(para('Quote', b.c));
            else if (b.t === 'code') for (const line of b.text.replace(/\n$/, '').split('\n')) body.push(para('Code', [{ s: line }]));
            else if (b.t === 'hr') body.push('<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="999999"/></w:pBdr></w:pPr></w:p>');
            else if (b.t === 'table') {
                const cols = Math.max(1, ...b.rows.map((r) => r.length));
                body.push('<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="5000" w:type="pct"/></w:tblPr><w:tblGrid>' + '<w:gridCol w:w="' + Math.floor(9000 / cols) + '"/>'.repeat(cols) + '</w:tblGrid>'
                    + b.rows.map((r, ri) => '<w:tr>' + Array.from({ length: cols }, (_, ci) => '<w:tc>' + para('', r[ci] || [], '', ri === 0 ? 'b' : '') + '</w:tc>').join('') + '</w:tr>').join('') + '</w:tbl>', '<w:p/>');
            }
        }
        if (!body.length) body.push('<w:p/>');
        const doc = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ' + W_NS + '><w:body>' + body.join('') + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>';
        const zip = new JSZip();
        zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>');
        zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
        zip.file('word/document.xml', doc);
        zip.file('word/styles.xml', styles());
        zip.file('word/numbering.xml', numbering(orderedRuns));
        zip.file('word/_rels/document.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>'
            + rels.map((h, i) => '<Relationship Id="rId' + (i + 11) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="' + xesc(h) + '" TargetMode="External"/>').join('') + '</Relationships>');
        zip.forEach((_path, entry) => { entry.date = new Date(Date.UTC(2000, 0, 1)); }); // a fixed entry date, so the same input gives the same bytes
        return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
    }

    const encode = (s) => new TextEncoder().encode(s);

    /** Decodes file bytes as text: UTF-8 (BOM removed) or UTF-16 when a byte order mark says so. Never throws. */
    function decodeText(bytes) {
        if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
        if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
        return new TextDecoder('utf-8').decode(bytes).replace(/^\ufeff/, '');
    }

    return { LIMITS, DocError, fail, makeCtx, safeHref, esc, stripControl, plain, toHtml, bodyHtml, toMd, toTxt, toRtf, toDocx, encode, decodeText };
});
