/* Document converters, part 6: readers for Word (docx, dotx, docm), OpenDocument text (odt), Rich Text (rtf) and EPUB into the block
 * model. All of them are hostile-input safe: zip parts are unpacked through UVDocZip (size caps, streamed), XML through UVDocXml
 * (entities refused), and RTF is read by a flat tokenizer with a group depth cap. Nothing in a file is run. Each reader reports exactly
 * what it did not read. Classic script (window.UVDocOffice) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./docModel.js'), require('./docXml.js'), require('./docZip.js'), require('./docHtml.js'));
    else root.UVDocOffice = factory(root.UVDocModel, root.UVDocXml, root.UVDocZip, root.UVDocHtml);
})(typeof self !== 'undefined' ? self : this, function (M, X, Z, H) {
    'use strict';

    const MONO = /courier|consolas|mono|menlo|source code|fira code/i;
    const isOn = (v) => v !== '0' && v !== 'false' && v !== 'none';

    function mergeRuns(runs) {
        const out = [];
        for (const r of runs) {
            const p = out[out.length - 1];
            if (p && !p.br && !r.br && ['b', 'i', 'x', 'code', 'href'].every((k) => p[k] === r[k])) p.s += r.s; else out.push(Object.assign({}, r));
        }
        return out;
    }

    /** Pushes a paragraph-like block, merging consecutive code lines into one code block. */
    function emitCode(blocks, line, ctx) {
        const last = blocks[blocks.length - 1];
        if (last && last.t === 'code' && last.open) last.text += line + '\n';
        else ctx.push(blocks, { t: 'code', text: line + '\n', open: true });
    }
    const closeCode = (blocks) => { const last = blocks[blocks.length - 1]; if (last && last.t === 'code') delete last.open; };

    // ---- DOCX ----
    async function docx(bytes, ctx) {
        const zip = await Z.open(bytes, ctx);
        if (!zip.has('word/document.xml')) M.fail('This is not a Word document (word/document.xml is missing).', 'not-doc');
        const names = new Map();
        const rels = new Map();
        const nums = new Map();
        const abstract = new Map();
        const stylesXml = await zip.text('word/styles.xml');
        if (stylesXml) {
            let sid = '';
            X.walk(stylesXml, { start(n, a) { if (n === 'w:style') sid = a['w:styleId'] || ''; else if (n === 'w:name' && sid) names.set(sid, a['w:val'] || ''); }, end(n) { if (n === 'w:style') sid = ''; }, text() {} }, ctx);
        }
        const relXml = await zip.text('word/_rels/document.xml.rels');
        if (relXml) X.walk(relXml, { start(n, a) { if (n === 'Relationship' && a.TargetMode === 'External' && a.Id) rels.set(a.Id, M.safeHref(a.Target || '')); }, end() {}, text() {} }, ctx);
        const numXml = await zip.text('word/numbering.xml');
        if (numXml) {
            let aid = '';
            let nid = '';
            let lvl = -1;
            X.walk(numXml, {
                start(n, a) {
                    if (n === 'w:abstractNum') aid = a['w:abstractNumId'] || '';
                    else if (n === 'w:lvl') lvl = +a['w:ilvl'] || 0;
                    else if (n === 'w:numFmt' && aid && lvl >= 0) { if (!abstract.has(aid)) abstract.set(aid, []); abstract.get(aid)[lvl] = a['w:val'] !== 'bullet' && a['w:val'] !== 'none'; }
                    else if (n === 'w:num') nid = a['w:numId'] || '';
                    else if (n === 'w:abstractNumId' && nid) nums.set(nid, a['w:val'] || '');
                },
                end(n) { if (n === 'w:abstractNum') { aid = ''; lvl = -1; } else if (n === 'w:lvl') lvl = -1; else if (n === 'w:num') nid = ''; },
                text() {},
            }, ctx);
        }
        const xml = await zip.text('word/document.xml');
        const blocks = [];
        let para = null;
        let run = null;
        let inT = false;
        let inRPr = false;
        let href = '';
        let tbl = 0;
        let row = null;
        let cell = null;
        let images = 0;
        let notes = false;
        let tracked = false;
        const closeP = () => {
            if (!para) return;
            const runs = mergeRuns(para.c);
            const text = runs.map((r) => (r.br ? '' : r.s)).join('');
            const name = para.style && (names.get(para.style) || para.style);
            para = null;
            if (cell) { if (cell.c.length) cell.c.push({ br: true }); for (const r of runs) cell.c.push(r); return; }
            if (!text.trim() && !runs.some((r) => r.br)) { closeCode(blocks); return; }
            const h = name && /^heading\s*([1-6])$/i.exec(name);
            if (/^(source ?code|code|preformatted.*|plain text|html preformatted)$/i.test(name || '')) { emitCode(blocks, text, ctx); return; }
            closeCode(blocks);
            if (h) ctx.push(blocks, { t: 'h', l: +h[1], c: runs });
            else if (/^title$/i.test(name || '')) ctx.push(blocks, { t: 'h', l: 1, c: runs });
            else if (/^subtitle$/i.test(name || '')) ctx.push(blocks, { t: 'h', l: 2, c: runs });
            else if (/^(quote|intense quote|block text)$/i.test(name || '')) ctx.push(blocks, { t: 'quote', c: runs });
            else ctx.push(blocks, { t: 'p', c: runs });
        };
        const finishListItem = (p, runs) => {
            const aid = nums.get(p.numId);
            const ord = !!(aid !== undefined && abstract.get(aid) && abstract.get(aid)[p.ilvl]);
            closeCode(blocks);
            ctx.push(blocks, { t: 'li', ord, d: p.ilvl, c: runs });
        };
        X.walk(xml, {
            start(n, a) {
                ctx.tick();
                switch (n) {
                    case 'w:p': para = { style: '', numId: '', ilvl: 0, c: [] }; break;
                    case 'w:pStyle': if (para) para.style = a['w:val'] || ''; break;
                    case 'w:numId': if (para && a['w:val'] !== '0') para.numId = a['w:val'] || ''; break;
                    case 'w:ilvl': if (para) para.ilvl = Math.min(8, +a['w:val'] || 0); break;
                    case 'w:r': run = {}; break;
                    case 'w:rPr': if (run) inRPr = true; break;
                    case 'w:b': if (inRPr && isOn(a['w:val'])) run.b = true; break;
                    case 'w:i': if (inRPr && isOn(a['w:val'])) run.i = true; break;
                    case 'w:strike': case 'w:dstrike': if (inRPr && isOn(a['w:val'])) run.x = true; break;
                    case 'w:rFonts': if (inRPr && MONO.test(a['w:ascii'] || '')) run.code = true; break;
                    case 't': break;
                    case 'w:t': inT = true; break;
                    case 'w:tab': if (para && run) para.c.push(Object.assign({ s: '\t' }, run)); break;
                    case 'w:br': case 'w:cr': if (para && a['w:type'] !== 'page') para.c.push({ br: true }); break;
                    case 'w:hyperlink': href = a['r:id'] ? rels.get(a['r:id']) || '' : ''; break;
                    case 'w:drawing': case 'w:pict': case 'w:object': images++; break;
                    case 'w:footnoteReference': case 'w:endnoteReference': notes = true; break;
                    case 'w:ins': case 'w:del': tracked = true; break;
                    case 'w:tbl': tbl++; if (tbl === 1) { row = null; cell = null; blocks.push({ t: 'table', rows: [], open: true }); } else ctx.warn('Tables inside tables are flattened into the cell that holds them.'); break;
                    case 'w:tr': if (tbl === 1) row = []; break;
                    case 'w:tc': if (tbl === 1) cell = { c: [] }; break;
                    default:
                }
            },
            end(n) {
                switch (n) {
                    case 'w:rPr': inRPr = false; break;
                    case 'w:t': inT = false; break;
                    case 'w:r': run = null; inRPr = false; break;
                    case 'w:hyperlink': href = ''; break;
                    case 'w:p': {
                        const p = para;
                        if (p && !cell && p.numId) {
                            const runs = mergeRuns(p.c);
                            para = null;
                            if (runs.some((r) => r.br || r.s.trim())) finishListItem(p, runs);
                        } else closeP();
                        break;
                    }
                    case 'w:tc': if (tbl === 1 && cell && row) { while (cell.c.length && cell.c[cell.c.length - 1].br) cell.c.pop(); row.push(cell.c); cell = null; } break;
                    case 'w:tr': if (tbl === 1 && row) { const t = blocks[blocks.length - 1]; if (t.rows.length < M.LIMITS.tableRows) t.rows.push(row); else ctx.warn('A table was cut after ' + M.LIMITS.tableRows + ' rows.'); row = null; } break;
                    case 'w:tbl': tbl--; if (tbl === 0) { const t = blocks[blocks.length - 1]; delete t.open; if (!t.rows.length) blocks.pop(); } break;
                    default:
                }
            },
            text(s) {
                if (!inT || !para || !run) return;
                const r = Object.assign({ s }, run);
                if (href) r.href = href;
                para.c.push(r);
            },
        }, ctx);
        closeCode(blocks);
        if (images) ctx.warn('Pictures, drawings and embedded objects (' + images + ') are not kept.');
        if (notes) ctx.warn('Footnotes and endnotes are not included.');
        if (tracked) ctx.warn('Tracked changes: inserted text is kept and deleted text is left out.');
        if (zip.names.some((n) => /^word\/(header|footer|comments)/.test(n))) ctx.warn('Headers, footers and comments are not included.');
        ctx.warn('Fonts, colours, sizes and page layout are not kept; text boxes are not read.');
        return blocks;
    }

    // ---- ODT ----
    async function odt(bytes, ctx) {
        const zip = await Z.open(bytes, ctx);
        if (!zip.has('content.xml')) M.fail('This is not an OpenDocument text file (content.xml is missing).', 'not-doc');
        if (zip.has('META-INF/manifest.xml') && /encryption-data/.test(await zip.text('META-INF/manifest.xml'))) M.fail('This file is password protected. Open it in the viewer, enter its password when asked, then convert it from there.', 'encrypted');
        const xml = await zip.text('content.xml');
        const styleFlags = new Map();
        const listOrd = new Map();
        const blocks = [];
        const SKIP = new Set(['draw:frame', 'text:note', 'text:tracked-changes', 'office:annotation', 'text:table-of-content', 'text:bibliography']);
        let skip = 0;
        let curStyle = '';
        let curList = '';
        const lists = [];
        const spanStack = [];
        let href = '';
        let para = null;
        let tbl = 0;
        let row = null;
        let cell = null;
        let images = 0;
        let skipped = 0;
        const flagsNow = () => { const f = {}; for (const s of spanStack) Object.assign(f, styleFlags.get(s)); return f; };
        const add = (s, extra) => { if (para) para.c.push(Object.assign({ s }, flagsNow(), href ? { href } : {}, extra)); };
        const closePara = () => {
            const p = para;
            para = null;
            if (!p) return;
            const runs = mergeRuns(p.c);
            if (cell) { if (cell.c.length && runs.length) cell.c.push({ br: true }); for (const r of runs) cell.c.push(r); return; }
            const text = runs.map((r) => (r.br ? '' : r.s)).join('');
            if (p.kind === 'h') { closeCode(blocks); ctx.push(blocks, { t: 'h', l: p.level, c: runs }); return; }
            if (lists.length && p.inItem) { closeCode(blocks); if (text.trim() || runs.length) ctx.push(blocks, { t: 'li', ord: lists[lists.length - 1].ord, d: lists.length - 1, c: runs }); return; }
            if (/preformatted|source|code/i.test(p.style || '')) { emitCode(blocks, text, ctx); return; }
            closeCode(blocks);
            if (!text.trim() && !runs.some((r) => r.br)) return;
            ctx.push(blocks, { t: /quot/i.test(p.style || '') ? 'quote' : 'p', c: runs });
        };
        X.walk(xml, {
            start(n, a) {
                ctx.tick();
                if (SKIP.has(n)) { skip++; if (n === 'draw:frame') images++; else skipped++; return; }
                if (skip) return;
                switch (n) {
                    case 'style:style': curStyle = a['style:name'] || ''; if (curStyle && !styleFlags.has(curStyle)) styleFlags.set(curStyle, {}); break;
                    case 'style:text-properties': if (curStyle) {
                        const f = styleFlags.get(curStyle);
                        if (a['fo:font-weight'] === 'bold' || +a['fo:font-weight'] >= 600) f.b = true;
                        if (a['fo:font-style'] === 'italic') f.i = true;
                        if (a['style:text-line-through-style'] && a['style:text-line-through-style'] !== 'none') f.x = true;
                        if (MONO.test(a['style:font-name'] || '') || MONO.test(a['fo:font-family'] || '')) f.code = true;
                    } break;
                    case 'text:list-style': curList = a['style:name'] || ''; break;
                    case 'text:list-level-style-number': if (curList && !listOrd.has(curList)) listOrd.set(curList, true); break;
                    case 'text:list-level-style-bullet': case 'text:list-level-style-image': if (curList && !listOrd.has(curList)) listOrd.set(curList, false); break;
                    case 'text:list': lists.push({ ord: a['text:style-name'] !== undefined ? !!listOrd.get(a['text:style-name']) : (lists.length ? lists[lists.length - 1].ord : false) }); break;
                    case 'text:list-item': break;
                    case 'text:h': closePara(); para = { c: [], kind: 'h', level: Math.min(6, Math.max(1, +a['text:outline-level'] || 1)) }; break;
                    case 'text:p': closePara(); para = { c: [], kind: 'p', style: a['text:style-name'] || '', inItem: true }; break;
                    case 'text:span': spanStack.push(a['text:style-name'] || ''); break;
                    case 'text:a': href = M.safeHref(a['xlink:href'] || ''); break;
                    case 'text:s': add(' '.repeat(Math.min(1000, +a['text:c'] || 1))); break;
                    case 'text:tab': add('\t'); break;
                    case 'text:line-break': if (para) para.c.push({ br: true }); break;
                    case 'table:table': tbl++; if (tbl === 1) blocks.push({ t: 'table', rows: [], open: true }); else ctx.warn('Tables inside tables are flattened into the cell that holds them.'); break;
                    case 'table:table-row': if (tbl === 1) row = []; break;
                    case 'table:table-cell': if (tbl === 1) { cell = { c: [] }; const rep = Math.min(50, +a['table:number-columns-repeated'] || 1); cell.rep = rep; } break;
                    case 'table:covered-table-cell': if (tbl === 1 && row) row.push([]); break;
                    default:
                }
            },
            end(n) {
                if (SKIP.has(n)) { skip = Math.max(0, skip - 1); return; }
                if (skip) return;
                switch (n) {
                    case 'style:style': curStyle = ''; break;
                    case 'text:list-style': curList = ''; break;
                    case 'text:list': lists.pop(); break;
                    case 'text:h': case 'text:p': closePara(); break;
                    case 'text:span': spanStack.pop(); break;
                    case 'text:a': href = ''; break;
                    case 'table:table-cell': if (tbl === 1 && cell && row) { while (cell.c.length && cell.c[cell.c.length - 1].br) cell.c.pop(); row.push(cell.c); cell = null; } break;
                    case 'table:table-row': if (tbl === 1 && row) { const t = blocks[blocks.length - 1]; if (t.rows.length < M.LIMITS.tableRows) t.rows.push(row); else ctx.warn('A table was cut after ' + M.LIMITS.tableRows + ' rows.'); row = null; } break;
                    case 'table:table': tbl--; if (tbl === 0) { const t = blocks[blocks.length - 1]; delete t.open; if (!t.rows.length) blocks.pop(); } break;
                    default:
                }
            },
            text(s) { if (!skip && para) add(s); },
        }, ctx);
        closeCode(blocks);
        if (images) ctx.warn('Pictures and drawings (' + images + ') are not kept.');
        if (skipped) ctx.warn('Footnotes, comments, tracked changes and tables of contents are not included.');
        ctx.warn('Fonts, colours, sizes and page layout are not kept.');
        return blocks;
    }

    // ---- RTF ----
    const FONT_SIZES = new Map([[44, 1], [36, 2], [30, 3], [26, 4], [24, 5], [23, 6]]);
    const SKIP_DEST = new Set(['colortbl', 'stylesheet', 'info', 'pict', 'header', 'footer', 'headerl', 'headerr', 'footerl', 'footerr', 'footnote', 'listtable', 'listoverridetable', 'generator', 'themedata', 'datastore', 'latentstyles', 'rsidtbl', 'nonshppict', 'object', 'fldinst', 'xmlnstbl', 'revtbl', 'private', 'userprops', 'pgdsctbl', 'colorschememapping', 'filetbl']);
    const SYMBOLS = { bullet: '•', endash: '–', emdash: '—', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”', emspace: ' ', enspace: ' ', tab: '\t', qmspace: ' ' };

    function decodeBytes(buf, cp) {
        try { return new TextDecoder(cp === 65001 ? 'utf-8' : cp === 936 ? 'gbk' : cp === 932 ? 'shift_jis' : cp === 949 ? 'euc-kr' : cp === 950 ? 'big5' : 'windows-' + cp).decode(Uint8Array.from(buf)); } catch { return Array.from(buf, (b) => String.fromCharCode(b)).join(''); }
    }

    function rtf(bytes, ctx) {
        let text = '';
        for (let i = 0; i < bytes.length; i += 65536) text += String.fromCharCode.apply(null, bytes.subarray(i, i + 65536));
        if (!/^\s*\{\\rtf/.test(text.slice(0, 64))) M.fail('This is not an RTF document (it does not start with {\\rtf).', 'not-doc');
        const blocks = [];
        const fonts = new Map();
        const stack = [];
        let st = { b: false, i: false, x: false, uc: 1, fs: 22, f: -1, skip: false, href: '', fldinst: false, fonttbl: false };
        let cp = 1252;
        let para = [];
        let paraLi = 0;
        let hexBuf = [];
        let skipChars = 0;
        let fontEntry = -1;
        let fontName = '';
        let fldText = '';
        let tables = false;
        let pictures = 0;
        const flushHex = () => { if (hexBuf.length) { emit(decodeBytes(hexBuf, cp)); hexBuf = []; } };
        const emit = (s) => {
            if (st.skip || !s) return;
            if (st.fonttbl) { fontName += s; return; }
            if (st.fldinst) { fldText += s; return; }
            const last = para[para.length - 1];
            const run = { s, _fs: st.fs };
            if (st.b) run.b = true;
            if (st.i) run.i = true;
            if (st.x) run.x = true;
            if (MONO.test(fonts.get(st.f) || '')) run.code = true;
            if (st.href) run.href = st.href;
            if (last && !last.br && ['b', 'i', 'x', 'code', 'href', '_fs'].every((k) => last[k] === run[k])) last.s += s; else para.push(run);
        };
        const endPara = () => {
            flushHex();
            const runs = para;
            para = [];
            const lead = runs[0] && !runs[0].br ? /^(•|\d{1,4}\.)\t/.exec(runs[0].s) : null;
            const fs = runs.length && !runs[0].br ? runs[0]._fs : 22;
            const allBold = runs.length > 0 && runs.every((r) => r.br || r.b);
            for (const r of runs) delete r._fs;
            const plain = runs.map((r) => (r.br ? '' : r.s)).join('');
            if (!plain.trim() && !runs.some((r) => r.br)) { closeCode(blocks); return; }
            if (lead) {
                runs[0].s = runs[0].s.slice(lead[0].length);
                if (!runs[0].s) runs.shift();
                closeCode(blocks);
                ctx.push(blocks, { t: 'li', ord: lead[1] !== '•', d: Math.max(0, Math.min(8, Math.round(paraLi / 360) - 1)), c: runs });
            } else if (allBold && FONT_SIZES.has(fs)) { closeCode(blocks); for (const r of runs) delete r.b; ctx.push(blocks, { t: 'h', l: FONT_SIZES.get(fs), c: runs }); } else if (runs.every((r) => r.br || r.code)) emitCode(blocks, plain, ctx);
            else { closeCode(blocks); ctx.push(blocks, { t: paraLi >= 720 && runs.every((r) => r.br || r.i) ? 'quote' : 'p', c: runs }); }
        };
        const n = text.length;
        let i = 0;
        while (i < n) {
            ctx.tick();
            const ch = text[i];
            if (ch === '{') {
                if (stack.length >= 256) M.fail('The RTF is nested too deeply to convert.', 'too-deep');
                stack.push(st);
                st = Object.assign({}, st);
                i++;
                if (text.startsWith('\\*', i)) { st.skip = true; i += 2; }
            } else if (ch === '}') {
                flushHex();
                const closing = st;
                st = stack.length ? stack.pop() : Object.assign({}, st);
                if (closing.fldinst && !st.fldinst) { const h = /HYPERLINK\s+"([^"]*)"/i.exec(fldText); st.href = h ? M.safeHref(h[1]) : ''; fldText = ''; }
                i++;
            } else if (ch === '\\') {
                const next = text[i + 1];
                if (next === "'") {
                    const v = parseInt(text.substr(i + 2, 2), 16);
                    i += 4;
                    if (skipChars > 0) { skipChars--; continue; }
                    if (!Number.isNaN(v) && !st.skip) hexBuf.push(v);
                    continue;
                }
                flushHex();
                if (next === '\\' || next === '{' || next === '}') { if (skipChars > 0) skipChars--; else emit(next); i += 2; continue; }
                if (next === '~') { emit(' '); i += 2; continue; }
                if (next === '_') { emit('‑'); i += 2; continue; }
                if (next === '-' || next === '|' || next === ':') { i += 2; continue; }
                if (next === '\n' || next === '\r') { endPara(); i += 2; continue; }
                if (next === '*') { st.skip = true; i += 2; continue; }
                const m = /^\\([a-zA-Z]{1,32})(-?\d{1,10})? ?/.exec(text.slice(i, i + 60));
                if (!m) { i++; continue; }
                i += m[0].length;
                const word = m[1];
                const num = m[2] === undefined ? null : parseInt(m[2], 10);
                if (word === 'u' && num !== null) {
                    const unit = num < 0 ? num + 65536 : num;
                    emit(String.fromCharCode(unit));
                    skipChars = st.uc;
                    continue;
                }
                if (SKIP_DEST.has(word) && stack.length) {
                    if (word === 'fldinst') { st.fldinst = true; st.skip = false; } else st.skip = true;
                    if (word === 'pict' || word === 'object') pictures++;
                    continue;
                }
                switch (word) {
                    case 'fonttbl': st.fonttbl = true; break;
                    case 'f': if (st.fonttbl) { if (fontEntry >= 0 && fontName) fonts.set(fontEntry, fontName); fontEntry = num; fontName = ''; } else st.f = num; break;
                    case 'par': case 'sect': if (!st.skip && !st.fonttbl) endPara(); break;
                    case 'line': if (!st.skip) para.push({ br: true }); break;
                    case 'pard': paraLi = 0; break;
                    case 'li': paraLi = num || 0; break;
                    case 'b': st.b = num !== 0; break;
                    case 'i': st.i = num !== 0; break;
                    case 'strike': st.x = num !== 0; break;
                    case 'fs': st.fs = num || 22; break;
                    case 'uc': st.uc = num === null ? 1 : num; break;
                    case 'ansicpg': cp = num || 1252; break;
                    case 'trowd': tables = true; break;
                    case 'cell': emit('\t'); break;
                    case 'row': if (!st.skip) endPara(); break;
                    default: if (Object.prototype.hasOwnProperty.call(SYMBOLS, word)) emit(SYMBOLS[word]);
                }
            } else if (ch === '\r' || ch === '\n') { i++; } else {
                flushHex();
                let j = i;
                while (j < n && text[j] !== '{' && text[j] !== '}' && text[j] !== '\\' && text[j] !== '\r' && text[j] !== '\n') j++;
                let seg = text.slice(i, j);
                i = j;
                if (st.fonttbl && seg.includes(';')) { fontName += seg.slice(0, seg.indexOf(';')); if (fontEntry >= 0) fonts.set(fontEntry, fontName); fontName = ''; fontEntry = -1; seg = ''; }
                if (skipChars > 0) { const cut = Math.min(skipChars, seg.length); skipChars -= cut; seg = seg.slice(cut); }
                emit(seg);
            }
        }
        flushHex();
        endPara();
        closeCode(blocks);
        if (tables) ctx.warn('Tables are read as lines with tab-separated cells.');
        if (pictures) ctx.warn('Pictures and embedded objects (' + pictures + ') are not kept.');
        ctx.warn('Fonts, colours and page layout are not kept; headers, footers and footnotes are not included.');
        return blocks;
    }

    // ---- EPUB ----
    function resolvePath(base, href) {
        const clean = decodeURIComponent(href.split('#')[0].split('?')[0]);
        const parts = (clean.startsWith('/') ? clean.slice(1) : (base ? base + '/' : '') + clean).split('/');
        const out = [];
        for (const p of parts) { if (p === '..') out.pop(); else if (p !== '.' && p !== '') out.push(p); }
        return out.join('/');
    }

    async function epub(bytes, ctx) {
        const zip = await Z.open(bytes, ctx);
        if (!zip.has('META-INF/container.xml')) M.fail('This is not an EPUB (META-INF/container.xml is missing).', 'not-doc');
        let opfPath = '';
        X.walk(await zip.text('META-INF/container.xml', 1 << 20), { start(n, a) { if (n === 'rootfile' && !opfPath) opfPath = a['full-path'] || ''; }, end() {}, text() {} }, ctx);
        if (!opfPath || !zip.has(opfPath)) M.fail('The EPUB package file is missing.', 'not-doc');
        const dir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/')) : '';
        const manifest = new Map();
        const spine = [];
        let title = '';
        let inTitle = false;
        X.walk(await zip.text(opfPath, 8 << 20), {
            start(n, a) {
                if (n === 'item' && a.id) manifest.set(a.id, { href: a.href || '', type: a['media-type'] || '' });
                else if (n === 'itemref' && a.idref && a.linear !== 'no') spine.push(a.idref);
                else if (/(^|:)title$/.test(n) && !title) inTitle = true;
            },
            end(n) { if (/(^|:)title$/.test(n)) inTitle = false; },
            text(s) { if (inTitle) title += s; },
        }, ctx);
        const blocks = [];
        if (title.trim()) ctx.push(blocks, { t: 'h', l: 1, c: [{ s: title.trim().slice(0, 300) }] });
        let used = 0;
        let cut = false;
        for (const id of spine.slice(0, 1000)) {
            const item = manifest.get(id);
            if (!item || !/x?html/.test(item.type)) continue;
            const path = resolvePath(dir, item.href);
            if (!zip.has(path)) continue;
            const html = await zip.text(path, 16 << 20);
            used += html.length;
            if (used > 48 * 1024 * 1024) { cut = true; break; }
            for (const b of H.parse(html, ctx)) ctx.push(blocks, b);
        }
        if (spine.length > 1000) cut = true;
        if (cut) ctx.warn('The book is very large, so only the first part was converted.');
        if (!blocks.length) M.fail('No readable chapters were found in this EPUB.', 'empty');
        ctx.warn('Cover and chapter images, fonts and style sheets are not kept; the table of contents file is not used, so chapters follow the reading order.');
        return blocks;
    }

    return { docx, odt, rtf, epub, resolvePath };
});
