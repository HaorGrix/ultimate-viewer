/* PowerPoint (.pptx) rendering: every slide becomes a scaled card built with DOM calls only.
 * Loaded in the webview as a classic script (exposes window.UVPptx) and in Node tests through module.exports.
 * File text always goes through textContent; nothing here uses innerHTML, eval or Function. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVPptx = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const DEFAULT_SIZE = { cx: 12192000, cy: 6858000 };
    const DEFAULT_FONT_PT = 18;
    const TITLE_FONT_PT = 32;
    const EMU_PER_PT = 12700;
    const DEFAULT_INSET = { l: 91440, r: 91440, t: 45720, b: 45720 };
    const WHITE = '#ffffff';
    const MIME = {
        png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
        svg: 'image/svg+xml', bmp: 'image/bmp',
    };
    const SCHEME_ALIAS = { tx1: 'dk1', bg1: 'lt1', tx2: 'dk2', bg2: 'lt2' };
    const ALIGN = { l: 'left', ctr: 'center', r: 'right', just: 'justify' };
    const ANCHOR = { t: 'flex-start', ctr: 'center', b: 'flex-end' };

    // ---- XML helpers ------------------------------------------------------

    /** Direct element children with the given local name. */
    function kids(el, name) {
        if (!el) return [];
        return Array.from(el.children).filter((c) => c.localName === name);
    }

    function kid(el, name) {
        return kids(el, name)[0] || null;
    }

    /** All descendant elements with the given local name, in document order. */
    function desc(el, name) {
        return el ? Array.from(el.getElementsByTagNameNS('*', name)) : [];
    }

    function relId(el) {
        return el.getAttributeNS(NS_R, 'id') || el.getAttribute('r:id') || el.getAttributeNS(NS_R, 'embed') || el.getAttribute('r:embed');
    }

    function num(el, attr, fallback) {
        const v = el ? parseFloat(el.getAttribute(attr)) : NaN;
        return Number.isFinite(v) ? v : fallback;
    }

    /** Resolves a relationship target against the folder of the part that owns it. */
    function resolvePath(partPath, target) {
        const parts = target.charAt(0) === '/' ? [] : partPath.split('/').slice(0, -1);
        for (const seg of target.split('/')) {
            if (seg === '..') parts.pop();
            else if (seg && seg !== '.') parts.push(seg);
        }
        return parts.join('/');
    }

    /** Context shared by all parts of one deck. */
    function createPackage(zip, doc) {
        const win = doc.defaultView;
        const Parser = win.DOMParser;
        return {
            async text(path) {
                const entry = zip.file(path);
                return entry ? entry.async('string') : null;
            },
            async xml(path) {
                const text = await this.text(path);
                if (text === null) return null;
                const parsed = new Parser().parseFromString(text, 'application/xml');
                if (parsed.getElementsByTagName('parsererror').length) throw new Error('Invalid XML in ' + path);
                return parsed;
            },
            /** Map of relationship id to { target (absolute path), type } for the part at `path`. */
            async rels(path) {
                const dir = path.split('/').slice(0, -1).join('/');
                const name = path.split('/').pop();
                const relsPath = (dir ? dir + '/' : '') + '_rels/' + name + '.rels';
                const map = new Map();
                let xml;
                try { xml = await this.xml(relsPath); } catch { return map; }
                if (!xml) return map;
                for (const r of desc(xml.documentElement, 'Relationship')) {
                    if (r.getAttribute('TargetMode') === 'External') continue;
                    map.set(r.getAttribute('Id'), { target: resolvePath(path, r.getAttribute('Target') || ''), type: r.getAttribute('Type') || '' });
                }
                return map;
            },
            async bytes(path) {
                const entry = zip.file(path);
                return entry ? entry.async('uint8array') : null;
            },
        };
    }

    // ---- colour -----------------------------------------------------------

    /** Maps scheme colour names (accent1, dk1, ...) to "#rrggbb" using the theme part. */
    function readThemeColours(themeXml) {
        const out = {};
        if (!themeXml) return out;
        const scheme = desc(themeXml.documentElement, 'clrScheme')[0];
        for (const entry of scheme ? Array.from(scheme.children) : []) {
            const c = entry.firstElementChild;
            const hex = c && (c.localName === 'srgbClr' ? c.getAttribute('val') : c.getAttribute('lastClr'));
            if (hex && /^[0-9a-f]{6}$/i.test(hex)) out[entry.localName] = '#' + hex.toLowerCase();
        }
        return out;
    }

    /** Reads an a:solidFill (or any colour container) into "#rrggbb", or null. */
    function readFill(el, palette) {
        const solid = el && (el.localName === 'solidFill' ? el : kid(el, 'solidFill'));
        const c = solid && solid.firstElementChild;
        if (!c) return null;
        if (c.localName === 'srgbClr' && /^[0-9a-f]{6}$/i.test(c.getAttribute('val') || '')) return '#' + c.getAttribute('val').toLowerCase();
        if (c.localName === 'schemeClr') {
            const name = c.getAttribute('val');
            return palette[SCHEME_ALIAS[name] || name] || null;
        }
        return null;
    }

    /** Text colour for `fg` on `bg`, lifted to 4.5:1 contrast when the theme helper is present. */
    function readableColour(fg, bg, theme) {
        if (!theme || !fg) return fg;
        const f = theme.parseColor(fg), b = theme.parseColor(bg || WHITE);
        if (!f || !b) return fg;
        return theme.toCss(theme.ensureContrast(f, b, 4.5));
    }

    // ---- geometry ---------------------------------------------------------

    const IDENTITY = { tx: 0, ty: 0, sx: 1, sy: 1 };

    function readXfrm(el) {
        const xfrm = el && (kid(el, 'xfrm') || desc(el, 'xfrm')[0]);
        const off = xfrm && kid(xfrm, 'off');
        const ext = xfrm && kid(xfrm, 'ext');
        if (!off || !ext) return null;
        return {
            x: num(off, 'x', 0), y: num(off, 'y', 0), cx: num(ext, 'cx', 0), cy: num(ext, 'cy', 0),
            rot: num(xfrm, 'rot', 0) / 60000, flipH: xfrm.getAttribute('flipH') === '1', flipV: xfrm.getAttribute('flipV') === '1',
            chOff: kid(xfrm, 'chOff'), chExt: kid(xfrm, 'chExt'),
        };
    }

    /** Child transform of a group: maps the group's child coordinates into slide EMU. */
    function groupContext(parent, xf) {
        const kx = xf.chExt && num(xf.chExt, 'cx', 0) ? xf.cx / num(xf.chExt, 'cx', 1) : 1;
        const ky = xf.chExt && num(xf.chExt, 'cy', 0) ? xf.cy / num(xf.chExt, 'cy', 1) : 1;
        const cox = num(xf.chOff, 'x', 0), coy = num(xf.chOff, 'y', 0);
        return {
            tx: parent.tx + parent.sx * (xf.x - cox * kx), ty: parent.ty + parent.sy * (xf.y - coy * ky),
            sx: parent.sx * kx, sy: parent.sy * ky,
        };
    }

    function pct(value, total) {
        return Number(((value / total) * 100).toFixed(4)) + '%';
    }

    function place(el, xf, ctx, size) {
        const s = el.style;
        s.position = 'absolute';
        s.left = pct(ctx.tx + ctx.sx * xf.x, size.cx);
        s.top = pct(ctx.ty + ctx.sy * xf.y, size.cy);
        s.width = pct(ctx.sx * xf.cx, size.cx);
        s.height = pct(ctx.sy * xf.cy, size.cy);
        const transforms = [];
        if (xf.rot) transforms.push('rotate(' + xf.rot + 'deg)');
        if (xf.flipH) transforms.push('scaleX(-1)');
        if (xf.flipV) transforms.push('scaleY(-1)');
        if (transforms.length) s.transform = transforms.join(' ');
    }

    // ---- text -------------------------------------------------------------

    function cqw(emu, size) {
        return Number(((emu / size.cx) * 100).toFixed(4)) + 'cqw';
    }

    /** Applies run properties (a:rPr) to a span. */
    function styleRun(span, rPr, fallbackPt, ctx) {
        const pt = rPr && rPr.getAttribute('sz') ? num(rPr, 'sz', 0) / 100 : fallbackPt;
        span.style.fontSize = cqw(pt * EMU_PER_PT, ctx.size);
        if (rPr) {
            if (rPr.getAttribute('b') === '1') span.style.fontWeight = '700';
            if (rPr.getAttribute('i') === '1') span.style.fontStyle = 'italic';
            const deco = [];
            if (rPr.getAttribute('u') && rPr.getAttribute('u') !== 'none') deco.push('underline');
            if (rPr.getAttribute('strike') && rPr.getAttribute('strike') !== 'noStrike') deco.push('line-through');
            if (deco.length) span.style.textDecoration = deco.join(' ');
            const colour = readFill(rPr, ctx.palette);
            if (colour) span.style.color = readableColour(colour, ctx.bg, ctx.theme);
        }
    }

    /** Bullet marker text for a paragraph, or null. `counters` tracks automatic numbering per level. */
    function bulletFor(pPr, level, counters) {
        const auto = pPr && kid(pPr, 'buAutoNum');
        const char = pPr && kid(pPr, 'buChar');
        if (auto) {
            counters[level] = (counters[level] || 0) + num(auto, 'startAt', 1) - (counters[level] ? 1 : 0);
            counters.length = level + 1;
            return counters[level] + '.';
        }
        counters.length = 0;
        return char ? char.getAttribute('char') || '•' : null;
    }

    /** Builds paragraphs from a p:txBody / a:txBody into `host`. */
    function renderParagraphs(doc, txBody, host, ctx, fallbackPt) {
        const counters = [];
        for (const p of kids(txBody, 'p')) {
            const pPr = kid(p, 'pPr');
            const level = num(pPr, 'lvl', 0);
            const para = doc.createElement('p');
            para.className = 'uv-pptx-para';
            const algn = pPr && pPr.getAttribute('algn');
            if (algn && ALIGN[algn]) para.style.textAlign = ALIGN[algn];
            const marker = bulletFor(pPr, level, counters);
            const indent = num(pPr, 'marL', marker ? 342900 * (level + 1) : 0);
            if (indent) para.style.paddingLeft = cqw(indent, ctx.size);
            if (marker) {
                const m = doc.createElement('span');
                m.className = 'uv-pptx-bullet';
                m.setAttribute('aria-hidden', 'true');
                m.textContent = marker + ' ';
                para.appendChild(m);
            }
            let any = false;
            for (const node of Array.from(p.children)) {
                if (node.localName === 'br') {
                    para.appendChild(doc.createElement('br'));
                    any = true;
                } else if (node.localName === 'r' || node.localName === 'fld') {
                    const span = doc.createElement('span');
                    span.textContent = (kid(node, 't') || {}).textContent || '';
                    styleRun(span, kid(node, 'rPr'), fallbackPt, ctx);
                    para.appendChild(span);
                    any = true;
                }
            }
            if (!any) {
                para.style.minHeight = cqw((num(kid(p, 'endParaRPr'), 'sz', fallbackPt * 100) / 100) * EMU_PER_PT, ctx.size);
                para.appendChild(doc.createElement('br'));
            }
            host.appendChild(para);
        }
    }

    function placeholderType(sp) {
        const ph = desc(kid(sp, 'nvSpPr'), 'ph')[0];
        return ph ? ph.getAttribute('type') || 'body' : null;
    }

    function renderTextShape(doc, sp, xf, ctx) {
        const box = doc.createElement('div');
        box.className = 'uv-pptx-shape';
        place(box, xf, ctx.group, ctx.size);
        const spPr = kid(sp, 'spPr');
        const fill = readFill(spPr, ctx.palette);
        const geom = spPr && kid(spPr, 'prstGeom');
        if (fill) box.style.backgroundColor = fill;
        if (geom && geom.getAttribute('prst') === 'ellipse') box.style.borderRadius = '50%';
        const txBody = kid(sp, 'txBody');
        if (!txBody) return box;
        const bodyPr = kid(txBody, 'bodyPr');
        const anchor = bodyPr && bodyPr.getAttribute('anchor');
        if (anchor && ANCHOR[anchor]) box.style.justifyContent = ANCHOR[anchor];
        const inset = (name, key) => cqw(num(bodyPr, name, DEFAULT_INSET[key]), ctx.size);
        box.style.padding = [inset('tIns', 't'), inset('rIns', 'r'), inset('bIns', 'b'), inset('lIns', 'l')].join(' ');
        const type = placeholderType(sp);
        const isTitle = type === 'title' || type === 'ctrTitle';
        const inner = Object.assign({}, ctx, { bg: fill || ctx.bg });
        renderParagraphs(doc, txBody, box, inner, isTitle ? TITLE_FONT_PT : DEFAULT_FONT_PT);
        if (isTitle) box.classList.add('uv-pptx-title');
        return box;
    }

    // ---- tables, pictures, placeholders ----------------------------------

    function renderTable(doc, xf, ctx, tbl) {
        const wrap = doc.createElement('div');
        wrap.className = 'uv-pptx-table-wrap';
        place(wrap, xf, ctx.group, ctx.size);
        const table = doc.createElement('table');
        table.className = 'uv-pptx-table';
        const cols = kids(kid(tbl, 'tblGrid'), 'gridCol');
        const totalW = cols.reduce((sum, c) => sum + num(c, 'w', 0), 0);
        if (totalW) {
            const group = doc.createElement('colgroup');
            for (const c of cols) {
                const col = doc.createElement('col');
                col.style.width = pct(num(c, 'w', 0), totalW);
                group.appendChild(col);
            }
            table.appendChild(group);
        }
        const body = doc.createElement('tbody');
        for (const tr of kids(tbl, 'tr')) {
            const row = doc.createElement('tr');
            for (const tc of kids(tr, 'tc')) {
                if (tc.getAttribute('hMerge') === '1' || tc.getAttribute('vMerge') === '1') continue;
                const cell = doc.createElement('td');
                if (tc.getAttribute('gridSpan')) cell.colSpan = num(tc, 'gridSpan', 1);
                if (tc.getAttribute('rowSpan')) cell.rowSpan = num(tc, 'rowSpan', 1);
                const fill = readFill(kid(tc, 'tcPr'), ctx.palette);
                if (fill) cell.style.backgroundColor = fill;
                const txBody = kid(tc, 'txBody');
                if (txBody) renderParagraphs(doc, txBody, cell, Object.assign({}, ctx, { bg: fill || ctx.bg }), DEFAULT_FONT_PT * 0.75);
                row.appendChild(cell);
            }
            body.appendChild(row);
        }
        table.appendChild(body);
        wrap.appendChild(table);
        return wrap;
    }

    function renderUnsupported(doc, name, xf, ctx) {
        const box = doc.createElement('div');
        box.className = 'uv-pptx-unsupported';
        if (xf) place(box, xf, ctx.group, ctx.size);
        box.textContent = ctx.t('Unsupported content: {name}', { name });
        return box;
    }

    function shapeName(el) {
        const props = desc(el, 'cNvPr')[0];
        return (props && props.getAttribute('name')) || '';
    }

    async function renderPicture(doc, pic, xf, ctx) {
        const name = shapeName(pic);
        if (desc(pic, 'videoFile').length || desc(pic, 'audioFile').length) return renderUnsupported(doc, name, xf, ctx);
        const blip = desc(pic, 'blip')[0];
        const rel = blip && ctx.rels.get(relId(blip));
        const ext = rel ? rel.target.split('.').pop().toLowerCase() : '';
        const bytes = rel && MIME[ext] ? await ctx.pkg.bytes(rel.target) : null;
        if (!bytes) return renderUnsupported(doc, name, xf, ctx);
        const url = doc.defaultView.URL.createObjectURL(new doc.defaultView.Blob([bytes], { type: MIME[ext] }));
        ctx.urls.push(url);
        const img = doc.createElement('img');
        img.className = 'uv-pptx-picture';
        img.src = url;
        const cNvPr = desc(pic, 'cNvPr')[0];
        img.alt = (cNvPr && cNvPr.getAttribute('descr')) || ctx.t('Picture');
        place(img, xf, ctx.group, ctx.size);
        return img;
    }

    // ---- slides -----------------------------------------------------------

    /** Layout placeholder geometry used when a slide shape inherits its position. */
    function layoutXfrm(layoutXml, sp) {
        const ph = desc(kid(sp, 'nvSpPr'), 'ph')[0];
        if (!ph || !layoutXml) return null;
        const idx = ph.getAttribute('idx'), type = ph.getAttribute('type');
        for (const cand of desc(layoutXml.documentElement, 'sp')) {
            const cph = desc(kid(cand, 'nvSpPr'), 'ph')[0];
            if (!cph) continue;
            const same = idx !== null ? cph.getAttribute('idx') === idx : cph.getAttribute('type') === type;
            if (same) return readXfrm(kid(cand, 'spPr'));
        }
        return null;
    }

    async function renderShapes(doc, tree, host, ctx) {
        for (const node of Array.from(tree.children)) {
            const name = node.localName;
            try {
                if (name === 'grpSp') {
                    const xf = readXfrm(kid(node, 'grpSpPr'));
                    const inner = xf ? Object.assign({}, ctx, { group: groupContext(ctx.group, xf) }) : ctx;
                    await renderShapes(doc, node, host, inner);
                } else if (name === 'sp') {
                    const xf = readXfrm(kid(node, 'spPr')) || layoutXfrm(ctx.layout, node);
                    if (xf && (kid(node, 'txBody') || readFill(kid(node, 'spPr'), ctx.palette))) host.appendChild(renderTextShape(doc, node, xf, ctx));
                } else if (name === 'pic') {
                    const xf = readXfrm(kid(node, 'spPr'));
                    if (xf) host.appendChild(await renderPicture(doc, node, xf, ctx));
                } else if (name === 'graphicFrame') {
                    const xf = readXfrm(node);
                    const tbl = desc(node, 'tbl')[0];
                    host.appendChild(tbl && xf ? renderTable(doc, xf, ctx, tbl) : renderUnsupported(doc, shapeName(node), xf, ctx));
                }
            } catch {
                host.appendChild(renderUnsupported(doc, shapeName(node), null, ctx));
            }
        }
    }

    function slideBackground(slideXml, palette) {
        const bg = desc(slideXml.documentElement, 'bg')[0];
        const bgPr = bg && kid(bg, 'bgPr');
        return readFill(bgPr, palette);
    }

    /** Text of the body placeholder(s) of a notes slide, one string per paragraph. */
    function notesParagraphs(notesXml) {
        const out = [];
        for (const sp of desc(notesXml.documentElement, 'sp')) {
            if (placeholderType(sp) !== 'body') continue;
            for (const p of desc(kid(sp, 'txBody'), 'p')) {
                const text = desc(p, 't').map((t) => t.textContent).join('');
                if (text.trim()) out.push(text);
            }
        }
        return out;
    }

    async function renderNotes(doc, pkg, rels, t) {
        const rel = Array.from(rels.values()).find((r) => /\/notesSlide$/.test(r.type));
        const xml = rel && (await pkg.xml(rel.target));
        const lines = xml ? notesParagraphs(xml) : [];
        if (!lines.length) return null;
        const details = doc.createElement('details');
        details.className = 'uv-pptx-notes';
        const summary = doc.createElement('summary');
        summary.textContent = t('Speaker notes');
        details.appendChild(summary);
        for (const line of lines) {
            const p = doc.createElement('p');
            p.textContent = line;
            details.appendChild(p);
        }
        return details;
    }

    function failedCard(doc, card, n, t) {
        card.textContent = '';
        card.classList.add('uv-pptx-failed');
        const msg = doc.createElement('div');
        msg.className = 'uv-pptx-unsupported';
        msg.textContent = t('Slide {n} could not be displayed', { n });
        card.appendChild(msg);
    }

    async function renderSlide(doc, deck, path, n, total) {
        const { pkg, size, palette, theme, t, urls } = deck;
        const item = doc.createElement('div');
        item.className = 'uv-pptx-item';
        const card = doc.createElement('div');
        card.className = 'uv-pptx-slide';
        card.setAttribute('role', 'group');
        card.setAttribute('aria-label', t('Slide {n} of {total}', { n, total }));
        card.style.aspectRatio = size.cx + ' / ' + size.cy;
        item.appendChild(card);
        let notes = null;
        const urlMark = urls.length;
        try {
            const slideXml = await pkg.xml(path);
            if (!slideXml) throw new Error('Missing slide part');
            const rels = await pkg.rels(path);
            const layoutRel = Array.from(rels.values()).find((r) => /\/slideLayout$/.test(r.type));
            let layout = null;
            try { layout = layoutRel ? await pkg.xml(layoutRel.target) : null; } catch { layout = null; }
            const bg = slideBackground(slideXml, palette) || WHITE;
            card.style.backgroundColor = bg;
            card.style.color = theme ? theme.toCss(theme.readableOn(theme.parseColor(bg) || theme.WHITE)) : '#000000';
            const tree = desc(slideXml.documentElement, 'spTree')[0];
            if (!tree) throw new Error('Slide has no shape tree');
            await renderShapes(doc, tree, card, { pkg, size, palette, theme, t, urls, rels, layout, bg, group: IDENTITY });
            notes = await renderNotes(doc, pkg, rels, t).catch(() => null);
        } catch {
            // The failed card replaces the slide, so the pictures made for it are released now.
            for (const url of urls.splice(urlMark)) doc.defaultView.URL.revokeObjectURL(url);
            failedCard(doc, card, n, t);
        }
        if (notes) item.appendChild(notes);
        return item;
    }

    // ---- entry point ------------------------------------------------------

    async function loadDeck(JSZipLib, bytes, doc) {
        let zip;
        try {
            zip = await JSZipLib.loadAsync(bytes);
        } catch {
            throw new Error('Not a PowerPoint file: the file is not a zip archive');
        }
        const pkg = createPackage(zip, doc);
        let presentation;
        try {
            presentation = await pkg.xml('ppt/presentation.xml');
        } catch {
            throw new Error('Not a PowerPoint file: ppt/presentation.xml is not valid');
        }
        if (!presentation) throw new Error('Not a PowerPoint file: ppt/presentation.xml is missing');
        return { pkg, presentation };
    }

    /**
     * Renders every slide of a .pptx into `container`.
     * @param {{ loadAsync: (data: Uint8Array) => Promise<object> }} JSZipLib  the JSZip constructor
     * @param {Uint8Array} bytes  the .pptx file
     * @param {HTMLElement} container  empty element that receives the slide list
     * @param {{ t: (key: string, vars?: object) => string }} deps  translation function
     * @returns {Promise<{ slideCount: number, destroy: () => void }>}
     *   rejects with an Error starting "Not a PowerPoint file" when the file is not a usable deck
     */
    async function render(JSZipLib, bytes, container, deps) {
        const doc = container.ownerDocument;
        const t = deps.t;
        const { pkg, presentation } = await loadDeck(JSZipLib, bytes, doc);
        const sldSz = desc(presentation.documentElement, 'sldSz')[0];
        const size = {
            cx: num(sldSz, 'cx', DEFAULT_SIZE.cx) || DEFAULT_SIZE.cx,
            cy: num(sldSz, 'cy', DEFAULT_SIZE.cy) || DEFAULT_SIZE.cy,
        };
        const presRels = await pkg.rels('ppt/presentation.xml');
        const paths = desc(presentation.documentElement, 'sldId')
            .map((s) => presRels.get(relId(s)))
            .filter(Boolean)
            .map((r) => r.target);
        const palette = await pkg.xml('ppt/theme/theme1.xml').then(readThemeColours, () => ({}));
        const urls = [];
        const deck = { pkg, size, palette, theme: doc.defaultView.UVTheme || null, t, urls };

        const release = () => {
            for (const url of urls.splice(0)) doc.defaultView.URL.revokeObjectURL(url);
            container.textContent = '';
        };
        try {
            container.setAttribute('role', 'region');
            container.setAttribute('aria-label', t('Slides'));
            container.classList.add('uv-pptx');
            const list = doc.createDocumentFragment();
            for (let i = 0; i < paths.length; i++) list.appendChild(await renderSlide(doc, deck, paths[i], i + 1, paths.length));
            container.appendChild(list);
        } catch (error) {
            release();
            throw error;
        }

        /** The nearest ancestor that scrolls, which bounds what is on screen. */
        const scrollRoot = () => {
            for (let el = container; el; el = el.parentElement) {
                const overflow = doc.defaultView.getComputedStyle(el).overflowY;
                if ((overflow === 'auto' || overflow === 'scroll') && el.scrollHeight > el.clientHeight) return el;
            }
            return doc.documentElement;
        };
        const items = () => Array.from(container.children).filter((el) => el.classList.contains('uv-pptx-item'));
        return {
            slideCount: paths.length,
            /** Scrolls to a one based slide and marks it for a moment. False when the deck has no such slide. */
            goToSlide(n) {
                const item = items()[n - 1];
                if (!item) return false;
                item.scrollIntoView({ block: 'start' });
                item.classList.add('uv-cite-flash');
                doc.defaultView.setTimeout(() => item.classList.remove('uv-cite-flash'), 2200);
                return true;
            },
            /** The one based number of the slide at the top of the screen. */
            currentSlide() {
                const top = scrollRoot().getBoundingClientRect().top;
                const list = items();
                const index = list.findIndex((el) => el.getBoundingClientRect().bottom > top + 1);
                return list.length ? Math.max(0, index) + 1 : 0;
            },
            destroy: release,
        };
    }

    return { render };
});
