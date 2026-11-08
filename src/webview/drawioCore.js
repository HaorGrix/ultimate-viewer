/* Draw.io (diagrams.net) files: decoding, a model of the cells, and an SVG renderer for the common shapes.
 * Pure logic with no DOM access of its own: the caller passes an XML parser (`parseXml(text) -> Document`) and the
 * fflate library for the compressed form. The file is hostile input: DOCTYPE and ENTITY declarations are refused
 * (no entity expansion), the inflated size is capped while it is produced, cell and page counts are capped, colours
 * and fonts are checked against short whitelists, labels are escaped, and images must be data URLs.
 * Loaded as a classic script (window.UVDrawio) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVDrawio = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MAX_FILE_BYTES = 20 * 1024 * 1024;
    const MAX_INFLATED_BYTES = 32 * 1024 * 1024;
    const MAX_CELLS = 20000;
    const MAX_PAGES = 100;
    const MAX_LABEL = 5000;
    const MAX_LINES = 200;
    const MAX_DEPTH = 50;
    /** Defaults of the file format, not theme colours: a diagram is drawn on its own paper. */
    const DEFAULT_FILL = '#ffffff';
    const DEFAULT_STROKE = '#000000';
    const DEFAULT_FONT = 'Helvetica, Arial, sans-serif';

    // ---- decoding --------------------------------------------------------

    /** Returns an error text when the XML declares a DTD or entities (the route to entity-expansion attacks), else null. */
    function dangerousXml(text) {
        return /<!DOCTYPE|<!ENTITY/i.test(text) ? 'The file declares a DTD or XML entities, which the viewer refuses.' : null;
    }

    /** Inflates a raw deflate stream, stopping as soon as the output would pass `cap` bytes. */
    function inflateCapped(fflate, data, cap) {
        const chunks = [];
        let total = 0;
        let failure = null;
        const inflater = new fflate.Inflate((chunk) => {
            if (failure) return;
            total += chunk.length;
            if (total > cap) { failure = new Error('The compressed diagram expands to more than ' + Math.round(cap / 1048576) + ' MB.'); return; }
            chunks.push(chunk);
        });
        // Small input slices bound the output of each step (deflate cannot expand more than about 1000 to 1).
        const slice = 4096;
        for (let i = 0; i < data.length && !failure; i += slice) inflater.push(data.subarray(i, Math.min(data.length, i + slice)), i + slice >= data.length);
        if (failure) throw failure;
        const out = new Uint8Array(total);
        let at = 0;
        for (const c of chunks) { out.set(c, at); at += c.length; }
        return out;
    }

    /** Draw.io's compressed form: base64, raw deflate, then URL-encoded XML. */
    function decompressDiagram(fflate, base64, cap) {
        const clean = base64.replace(/\s+/g, '');
        if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) throw new Error('The diagram data is not valid base64.');
        const binary = atob(clean);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        const inflated = inflateCapped(fflate, bytes, cap || MAX_INFLATED_BYTES);
        let text = '';
        for (let i = 0; i < inflated.length; i += 32768) text += String.fromCharCode.apply(null, inflated.subarray(i, i + 32768));
        try { return decodeURIComponent(text); } catch { return text; }
    }

    function parseChecked(parseXml, text) {
        const danger = dangerousXml(text);
        if (danger) throw new Error(danger);
        const doc = parseXml(text);
        if (!doc || !doc.documentElement || doc.getElementsByTagName('parsererror').length) throw new Error('The file is not valid XML.');
        return doc;
    }

    /**
     * Reads a .drawio file. Returns { pages: [{ name, id, source }] } where source is the mxGraphModel element or a
     * function that decodes it on demand, or throws an Error with a plain message.
     */
    function openDrawio(text, parseXml, fflate) {
        if (text.length > MAX_FILE_BYTES) throw new Error('The diagram file is too large.');
        const doc = parseChecked(parseXml, text);
        const rootEl = doc.documentElement;
        const name = rootEl.localName;
        if (name === 'mxGraphModel') return { pages: [{ name: 'Page-1', id: 'page-1', model: rootEl }] };
        if (name !== 'mxfile') throw new Error('This is not a draw.io file (no mxfile or mxGraphModel element).');
        const pages = [];
        const diagrams = Array.from(rootEl.getElementsByTagName('diagram'));
        for (const diagram of diagrams.slice(0, MAX_PAGES)) {
            const label = (diagram.getAttribute('name') || 'Page-' + (pages.length + 1)).slice(0, 100);
            const id = diagram.getAttribute('id') || 'page-' + (pages.length + 1);
            const inline = Array.from(diagram.children).find((c) => c.localName === 'mxGraphModel');
            if (inline) { pages.push({ name: label, id, model: inline }); continue; }
            const payload = (diagram.textContent || '').trim();
            pages.push({
                name: label, id,
                decode: () => {
                    if (!payload) throw new Error('This page is empty.');
                    const xml = payload.startsWith('<') ? payload : decompressDiagram(fflate, payload);
                    return parseChecked(parseXml, xml).documentElement;
                },
            });
        }
        if (!pages.length) throw new Error('The file has no diagram pages.');
        return { pages, truncated: diagrams.length > MAX_PAGES };
    }

    // ---- model -----------------------------------------------------------

    function parseStyle(text) {
        const style = Object.create(null);
        for (const part of String(text || '').split(';')) {
            if (!part) continue;
            const eq = part.indexOf('=');
            if (eq < 0) { if (!style.__shape) style.__shape = part.trim(); } else style[part.slice(0, eq).trim()] = part.slice(eq + 1).trim();
        }
        return style;
    }

    const num = (v, d) => { const n = parseFloat(v); return Number.isFinite(n) ? n : d; };

    /** Builds { cells (by id), order, background, notes } from an mxGraphModel element. */
    function buildModel(modelEl) {
        const cells = new Map();
        const order = [];
        const notes = new Set();
        const rootEl = Array.from(modelEl.children).find((c) => c.localName === 'root') || modelEl;
        let count = 0;
        const visit = (node, wrapper) => {
            if (count >= MAX_CELLS) { notes.add('The page has more than ' + MAX_CELLS + ' cells; the rest are not drawn.'); return; }
            const cellEl = node.localName === 'mxCell' ? node : Array.from(node.children).find((c) => c.localName === 'mxCell');
            if (!cellEl) return;
            count++;
            const src = wrapper || cellEl;
            const id = src.getAttribute('id') || cellEl.getAttribute('id') || 'cell-' + count;
            const geo = Array.from(cellEl.children).find((c) => c.localName === 'mxGeometry');
            const points = [];
            let sourcePoint = null;
            let targetPoint = null;
            if (geo) {
                for (const child of Array.from(geo.children)) {
                    if (child.localName === 'mxPoint' && child.getAttribute('as') === 'sourcePoint') sourcePoint = { x: num(child.getAttribute('x'), 0), y: num(child.getAttribute('y'), 0) };
                    else if (child.localName === 'mxPoint' && child.getAttribute('as') === 'targetPoint') targetPoint = { x: num(child.getAttribute('x'), 0), y: num(child.getAttribute('y'), 0) };
                    else if (child.localName === 'Array' && child.getAttribute('as') === 'points') {
                        for (const p of Array.from(child.children).slice(0, 200)) if (p.localName === 'mxPoint') points.push({ x: num(p.getAttribute('x'), 0), y: num(p.getAttribute('y'), 0) });
                    }
                }
            }
            const cell = {
                id, parent: cellEl.getAttribute('parent') || '',
                value: (wrapper ? wrapper.getAttribute('label') : cellEl.getAttribute('value')) || '',
                style: parseStyle(cellEl.getAttribute('style')),
                vertex: cellEl.getAttribute('vertex') === '1', edge: cellEl.getAttribute('edge') === '1',
                source: cellEl.getAttribute('source') || '', target: cellEl.getAttribute('target') || '',
                hidden: cellEl.getAttribute('visible') === '0',
                geo: geo ? { x: num(geo.getAttribute('x'), 0), y: num(geo.getAttribute('y'), 0), width: num(geo.getAttribute('width'), 0), height: num(geo.getAttribute('height'), 0), relative: geo.getAttribute('relative') === '1' } : null,
                points, sourcePoint, targetPoint,
            };
            if (!cells.has(id)) { cells.set(id, cell); order.push(id); }
        };
        for (const node of Array.from(rootEl.children)) {
            if (node.localName === 'mxCell') visit(node, null);
            else if (node.localName === 'object' || node.localName === 'UserObject') visit(node, node);
        }
        return { cells, order, notes, background: modelEl.getAttribute('background') || '' };
    }

    /** Absolute bounds of a vertex: its geometry plus the offsets of its parents. Layers add nothing. */
    function absoluteBounds(model, cell, depth = 0) {
        if (cell.abs) return cell.abs;
        if (!cell.geo || depth > MAX_DEPTH) return null;
        let { x, y } = cell.geo;
        const parent = model.cells.get(cell.parent);
        if (parent && parent.vertex) {
            const pb = absoluteBounds(model, parent, depth + 1);
            if (pb) { x += pb.x; y += pb.y; }
        }
        cell.abs = { x, y, width: cell.geo.width, height: cell.geo.height };
        return cell.abs;
    }

    function isHidden(model, cell) {
        for (let c = cell, i = 0; c && i < MAX_DEPTH; c = model.cells.get(c.parent), i++) if (c.hidden) return true;
        return false;
    }

    // ---- labels ----------------------------------------------------------

    const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

    /** Label text: HTML labels lose their tags (block tags become line breaks) and entities are decoded. Result is plain text. */
    function labelText(value, isHtml) {
        let text = String(value || '').slice(0, MAX_LABEL * 4);
        if (isHtml) {
            text = text.replace(/<br\s*\/?>|<\/(div|p|li|tr|h[1-6])>/gi, '\n').replace(/<[^>]*>/g, '');
        }
        text = text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
            if (e[0] === '#') {
                const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
                return cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : '';
            }
            return ENTITIES[e.toLowerCase()] !== undefined ? ENTITIES[e.toLowerCase()] : m;
        });
        // eslint-disable-next-line no-control-regex
        text = text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
        return text.length > MAX_LABEL ? text.slice(0, MAX_LABEL) : text;
    }

    /** Greedy wrap by estimated glyph width (no layout engine is available to a pure function). */
    function wrapLines(text, maxWidth, fontSize, bold) {
        const charW = fontSize * (bold ? 0.6 : 0.55);
        const per = Math.max(1, Math.floor(maxWidth / charW));
        const lines = [];
        for (const paragraph of text.split('\n')) {
            if (!Number.isFinite(maxWidth) || maxWidth <= 0) { lines.push(paragraph); continue; }
            let line = '';
            for (const word of paragraph.split(' ')) {
                let w = word;
                while (w.length > per) {
                    if (line) { lines.push(line); line = ''; }
                    lines.push(w.slice(0, per));
                    w = w.slice(per);
                }
                if (!line) line = w;
                else if ((line + ' ' + w).length <= per) line += ' ' + w;
                else { lines.push(line); line = w; }
            }
            lines.push(line);
            if (lines.length > MAX_LINES) break;
        }
        return lines.slice(0, MAX_LINES);
    }

    // ---- svg helpers -----------------------------------------------------

    const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const f = (n) => String(Math.round(n * 100) / 100);
    const color = (v, fallback) => {
        if (v === undefined || v === '' || v === 'default') return fallback;
        if (/^#[0-9a-f]{3,8}$/i.test(v) || /^[a-z]{3,20}$/i.test(v)) return v.toLowerCase() === 'none' ? 'none' : v;
        return fallback;
    };
    const fontFamily = (v) => (v && /^[A-Za-z0-9 ,'"-]{1,80}$/.test(v) ? v.replace(/"/g, "'") : DEFAULT_FONT);

    const SHAPES = {
        ellipse: 'ellipse', rhombus: 'rhombus', triangle: 'triangle', cylinder: 'cylinder', cylinder2: 'cylinder', cylinder3: 'cylinder',
        cloud: 'cloud', note: 'note', note2: 'note', umlActor: 'actor', actor: 'actor', swimlane: 'swimlane', hexagon: 'hexagon',
        parallelogram: 'parallelogram', trapezoid: 'trapezoid', process: 'process', step: 'step', document: 'document', folder: 'folder',
        image: 'image', text: 'text', line: 'line', datastore: 'cylinder', card: 'card',
    };

    function shapeKind(style, notes) {
        const name = style.shape || style.__shape || '';
        if (SHAPES[name]) return SHAPES[name];
        if (style.image) return 'image';
        if (/^mxgraph\./i.test(name)) notes.add('Stencil shapes (mxgraph.*) are drawn as plain boxes.');
        return 'rect';
    }

    /** SVG for the outline of a shape in the box (x, y, w, h). `a` holds the paint attributes as a string. */
    function outline(kind, b, style, a) {
        const { x, y, width: w, height: h } = b;
        const cx = x + w / 2;
        const cy = y + h / 2;
        const rounded = style.rounded === '1';
        switch (kind) {
            case 'ellipse': return `<ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${f(w / 2)}" ry="${f(h / 2)}" ${a}/>`;
            case 'rhombus': return `<polygon points="${f(cx)},${f(y)} ${f(x + w)},${f(cy)} ${f(cx)},${f(y + h)} ${f(x)},${f(cy)}" ${a}/>`;
            case 'triangle': {
                const dir = style.direction || 'east';
                const pts = dir === 'north' ? [[x, y + h], [cx, y], [x + w, y + h]] : dir === 'south' ? [[x, y], [x + w, y], [cx, y + h]] : dir === 'west' ? [[x + w, y], [x + w, y + h], [x, cy]] : [[x, y], [x + w, cy], [x, y + h]];
                return `<polygon points="${pts.map((p) => f(p[0]) + ',' + f(p[1])).join(' ')}" ${a}/>`;
            }
            case 'cylinder': {
                const ry = Math.min(h / 4, 15);
                return `<path d="M${f(x)},${f(y + ry)} a${f(w / 2)},${f(ry)} 0 0 1 ${f(w)},0 v${f(h - 2 * ry)} a${f(w / 2)},${f(ry)} 0 0 1 ${f(-w)},0 z" ${a}/>` +
                    `<path d="M${f(x)},${f(y + ry)} a${f(w / 2)},${f(ry)} 0 0 0 ${f(w)},0" fill="none" ${a.replace(/fill="[^"]*"/, '')}/>`;
            }
            case 'cloud': return `<path d="M${f(x + w * 0.25)},${f(y + h * 0.85)} a${f(w * 0.2)},${f(h * 0.25)} 0 0 1 ${f(-w * 0.05)},${f(-h * 0.5)} a${f(w * 0.2)},${f(h * 0.3)} 0 0 1 ${f(w * 0.25)},${f(-h * 0.3)} a${f(w * 0.25)},${f(h * 0.3)} 0 0 1 ${f(w * 0.4)},${f(h * 0.1)} a${f(w * 0.2)},${f(h * 0.3)} 0 0 1 ${f(w * 0.15)},${f(h * 0.45)} a${f(w * 0.2)},${f(h * 0.2)} 0 0 1 ${f(-w * 0.2)},${f(h * 0.3)} z" ${a}/>`;
            case 'note': {
                const k = Math.min(15, w / 4, h / 4);
                return `<path d="M${f(x)},${f(y)} H${f(x + w - k)} L${f(x + w)},${f(y + k)} V${f(y + h)} H${f(x)} z" ${a}/><path d="M${f(x + w - k)},${f(y)} V${f(y + k)} H${f(x + w)}" fill="none" ${a.replace(/fill="[^"]*"/, '')}/>`;
            }
            case 'actor': {
                const s = a.replace(/fill="[^"]*"/, 'fill="none"');
                return `<circle cx="${f(cx)}" cy="${f(y + h * 0.15)}" r="${f(Math.min(w, h) * 0.15)}" ${a}/>` +
                    `<path d="M${f(cx)},${f(y + h * 0.3)} V${f(y + h * 0.65)} M${f(x + w * 0.1)},${f(y + h * 0.42)} H${f(x + w * 0.9)} M${f(cx)},${f(y + h * 0.65)} L${f(x + w * 0.15)},${f(y + h)} M${f(cx)},${f(y + h * 0.65)} L${f(x + w * 0.85)},${f(y + h)}" ${s}/>`;
            }
            case 'hexagon': { const k = Math.min(w / 4, 25); return `<polygon points="${f(x + k)},${f(y)} ${f(x + w - k)},${f(y)} ${f(x + w)},${f(cy)} ${f(x + w - k)},${f(y + h)} ${f(x + k)},${f(y + h)} ${f(x)},${f(cy)}" ${a}/>`; }
            case 'parallelogram': { const k = Math.min(w / 4, 25); return `<polygon points="${f(x + k)},${f(y)} ${f(x + w)},${f(y)} ${f(x + w - k)},${f(y + h)} ${f(x)},${f(y + h)}" ${a}/>`; }
            case 'trapezoid': { const k = Math.min(w / 4, 25); return `<polygon points="${f(x + k)},${f(y)} ${f(x + w - k)},${f(y)} ${f(x + w)},${f(y + h)} ${f(x)},${f(y + h)}" ${a}/>`; }
            case 'step': { const k = Math.min(w / 4, 25); return `<polygon points="${f(x)},${f(y)} ${f(x + w - k)},${f(y)} ${f(x + w)},${f(cy)} ${f(x + w - k)},${f(y + h)} ${f(x)},${f(y + h)} ${f(x + k)},${f(cy)}" ${a}/>`; }
            case 'process': return `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" ${a}/><path d="M${f(x + w * 0.125)},${f(y)} V${f(y + h)} M${f(x + w * 0.875)},${f(y)} V${f(y + h)}" fill="none" ${a.replace(/fill="[^"]*"/, '')}/>`;
            case 'document': return `<path d="M${f(x)},${f(y)} H${f(x + w)} V${f(y + h * 0.85)} Q${f(x + w * 0.75)},${f(y + h * 0.7)} ${f(cx)},${f(y + h * 0.85)} T${f(x)},${f(y + h * 0.85)} z" ${a}/>`;
            case 'folder': return `<path d="M${f(x)},${f(y)} H${f(x + w * 0.4)} L${f(x + w * 0.5)},${f(y + 10)} H${f(x + w)} V${f(y + h)} H${f(x)} z" ${a}/>`;
            case 'line': return `<path d="M${f(x)},${f(cy)} H${f(x + w)}" fill="none" ${a.replace(/fill="[^"]*"/, '')}/>`;
            case 'text': return '';
            default: {
                const arc = rounded ? Math.min(w, h) * (num(style.arcSize, 20) / 100) : 0;
                return `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}"${arc ? ` rx="${f(arc)}" ry="${f(arc)}"` : ''} ${a}/>`;
            }
        }
    }

    /** The point where a ray from the centre of `b` toward `to` leaves the shape (box, ellipse or diamond). */
    function perimeterPoint(b, kind, to) {
        const cx = b.x + b.width / 2;
        const cy = b.y + b.height / 2;
        const dx = to.x - cx;
        const dy = to.y - cy;
        if (!dx && !dy) return { x: cx, y: cy };
        const hw = b.width / 2 || 0.0001;
        const hh = b.height / 2 || 0.0001;
        let t;
        if (kind === 'ellipse') t = 1 / Math.sqrt((dx * dx) / (hw * hw) + (dy * dy) / (hh * hh));
        else if (kind === 'rhombus') t = 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh);
        else t = Math.min(dx ? hw / Math.abs(dx) : Infinity, dy ? hh / Math.abs(dy) : Infinity);
        return { x: cx + dx * t, y: cy + dy * t };
    }

    // ---- edges -----------------------------------------------------------

    function arrow(type, tip, from, size, strokeW, filled, stroke) {
        const dx = tip.x - from.x;
        const dy = tip.y - from.y;
        const d = Math.hypot(dx, dy) || 1;
        const ux = dx / d;
        const uy = dy / d;
        const len = Math.max(8, size * 1.6 + strokeW * 2);
        const half = len * 0.38;
        const bx = tip.x - ux * len;
        const by = tip.y - uy * len;
        const px = -uy;
        const py = ux;
        const fill = filled ? stroke : DEFAULT_FILL;
        const base = `stroke="${stroke}" stroke-width="${f(strokeW)}"`;
        const point = (x, y) => f(x) + ',' + f(y);
        switch (type) {
            case 'none': return { svg: '', cut: 0 };
            case 'open': case 'openThin': case 'openAsync':
                return { svg: `<polyline points="${point(bx + px * half, by + py * half)} ${point(tip.x, tip.y)} ${point(bx - px * half, by - py * half)}" fill="none" ${base}/>`, cut: 0 };
            case 'oval': {
                const r = len * 0.35;
                return { svg: `<circle cx="${f(tip.x - ux * r)}" cy="${f(tip.y - uy * r)}" r="${f(r)}" fill="${fill}" ${base}/>`, cut: r * 2 };
            }
            case 'diamond': case 'diamondThin': {
                const mx = tip.x - ux * len / 2;
                const my = tip.y - uy * len / 2;
                return { svg: `<polygon points="${point(tip.x, tip.y)} ${point(mx + px * half, my + py * half)} ${point(bx, by)} ${point(mx - px * half, my - py * half)}" fill="${fill}" ${base}/>`, cut: len };
            }
            case 'block': case 'blockThin':
                return { svg: `<polygon points="${point(tip.x, tip.y)} ${point(bx + px * half, by + py * half)} ${point(bx - px * half, by - py * half)}" fill="${fill}" ${base}/>`, cut: len };
            default: {
                const nx = tip.x - ux * len * 0.75;
                const ny = tip.y - uy * len * 0.75;
                return { svg: `<polygon points="${point(tip.x, tip.y)} ${point(bx + px * half, by + py * half)} ${point(nx, ny)} ${point(bx - px * half, by - py * half)}" fill="${fill}" ${base}/>`, cut: len * 0.75 };
            }
        }
    }
    const KNOWN_ARROWS = new Set(['none', 'classic', 'classicThin', 'block', 'blockThin', 'open', 'openThin', 'openAsync', 'oval', 'diamond', 'diamondThin']);

    function edgePath(model, cell, notes) {
        const style = cell.style;
        const src = model.cells.get(cell.source);
        const tgt = model.cells.get(cell.target);
        const sb = src && absoluteBounds(model, src);
        const tb = tgt && absoluteBounds(model, tgt);
        const pts = cell.points.map((p) => ({ x: p.x, y: p.y }));
        const sKind = src ? shapeKind(src.style, new Set()) : 'rect';
        const tKind = tgt ? shapeKind(tgt.style, new Set()) : 'rect';
        const centre = (b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
        const exit = (b, k, sx, sy, toward) => (sx !== undefined && sy !== undefined ? { x: b.x + b.width * num(sx, 0.5), y: b.y + b.height * num(sy, 0.5) } : perimeterPoint(b, k, toward));
        let start = cell.sourcePoint;
        let end = cell.targetPoint;
        const fallbackTarget = pts[0] || (tb ? centre(tb) : end) || { x: 0, y: 0 };
        const fallbackSource = pts[pts.length - 1] || (sb ? centre(sb) : start) || { x: 0, y: 0 };
        if (sb) start = exit(sb, sKind, style.exitX, style.exitY, fallbackTarget);
        if (tb) end = exit(tb, tKind, style.entryX, style.entryY, fallbackSource);
        if (!start || !end) return null;
        let route = [start, ...pts, end];
        const orth = /orthogonal|elbow/i.test(style.edgeStyle || '');
        if (orth) {
            notes.add('Orthogonal and elbow edge routing is approximated.');
            const out = [route[0]];
            for (let i = 1; i < route.length; i++) {
                const a = out[out.length - 1];
                const b = route[i];
                if (a.x !== b.x && a.y !== b.y) {
                    const horizontalFirst = i === 1 ? Math.abs(b.x - a.x) >= Math.abs(b.y - a.y) : out.length < 2 || out[out.length - 2].y === a.y ? false : true;
                    if (route.length === 2) {
                        if (horizontalFirst) { const mx = (a.x + b.x) / 2; out.push({ x: mx, y: a.y }, { x: mx, y: b.y }); } else { const my = (a.y + b.y) / 2; out.push({ x: a.x, y: my }, { x: b.x, y: my }); }
                    } else out.push(horizontalFirst ? { x: b.x, y: a.y } : { x: a.x, y: b.y });
                }
                out.push(b);
            }
            route = out;
        }
        if (style.curved === '1') notes.add('Curved edges are drawn as straight lines.');
        return route;
    }

    function polylineMid(route) {
        let total = 0;
        const lens = [];
        for (let i = 1; i < route.length; i++) { const l = Math.hypot(route[i].x - route[i - 1].x, route[i].y - route[i - 1].y); lens.push(l); total += l; }
        let target = total / 2;
        for (let i = 0; i < lens.length; i++) {
            if (target <= lens[i] || i === lens.length - 1) {
                const t = lens[i] ? target / lens[i] : 0;
                return { x: route[i].x + (route[i + 1].x - route[i].x) * t, y: route[i].y + (route[i + 1].y - route[i].y) * t };
            }
            target -= lens[i];
        }
        return route[0];
    }

    // ---- text ------------------------------------------------------------

    function textSvg(cell, box, style, kind) {
        const raw = labelText(cell.value, style.html === '1');
        if (!raw) return '';
        const fs = num(style.fontSize, 12);
        const fstyle = num(style.fontStyle, 0);
        const bold = (fstyle & 1) === 1;
        const fill = color(style.fontColor, DEFAULT_STROKE);
        const spacing = num(style.spacing, 2);
        const wrap = style.whiteSpace === 'wrap' || style.html === '1';
        const align = style.align || (kind === 'text' ? 'left' : 'center');
        const inner = Math.max(0, box.width - 2 * spacing - num(style.spacingLeft, 0) - num(style.spacingRight, 0));
        const lines = wrapLines(raw, wrap && box.width > 0 ? inner : Infinity, fs, bold);
        const lh = fs * 1.25;
        const blockH = lines.length * lh;
        const vAlign = style.verticalAlign || 'middle';
        let top = vAlign === 'top' ? box.y + spacing + num(style.spacingTop, 0) : vAlign === 'bottom' ? box.y + box.height - blockH - spacing - num(style.spacingBottom, 0) : box.y + (box.height - blockH) / 2;
        if (style.verticalLabelPosition === 'bottom') top = box.y + box.height + 2;
        else if (style.verticalLabelPosition === 'top') top = box.y - blockH - 2;
        let x = align === 'left' ? box.x + spacing + num(style.spacingLeft, 0) : align === 'right' ? box.x + box.width - spacing - num(style.spacingRight, 0) : box.x + box.width / 2;
        if (style.labelPosition === 'right') { x = box.x + box.width + 4; }
        const anchor = style.labelPosition === 'right' ? 'start' : align === 'left' ? 'start' : align === 'right' ? 'end' : 'middle';
        const tspans = lines.map((line, i) => `<tspan x="${f(x)}" y="${f(top + lh * i + fs * 0.95)}">${esc(line)}</tspan>`).join('');
        const deco = (fstyle & 4) === 4 ? ' text-decoration="underline"' : '';
        return `<text font-family="${esc(fontFamily(style.fontFamily))}" font-size="${f(fs)}"${bold ? ' font-weight="bold"' : ''}${(fstyle & 2) === 2 ? ' font-style="italic"' : ''}${deco} fill="${fill}" text-anchor="${anchor}">${tspans}</text>`;
    }

    // ---- page ------------------------------------------------------------

    function safeImage(url) {
        return typeof url === 'string' && /^data:image\/(png|jpe?g|gif|webp|svg\+xml)(;base64)?,[A-Za-z0-9+/=%,._:;-]{1,4000000}$/i.test(url) ? url : null;
    }

    /**
     * Renders one page. Returns { svg, width, height, notes: string[], texts: [{ id, text }] }. The string is a
     * complete <svg> element; the caller sanitises it before use.
     */
    function renderPage(modelEl, options) {
        const model = buildModel(modelEl);
        const notes = model.notes;
        const parts = [];
        const texts = [];
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        const grow = (x, y) => { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); };
        const edges = [];
        let gradientNote = false;
        let shadowNote = false;
        for (const id of model.order) {
            const cell = model.cells.get(id);
            if (isHidden(model, cell)) continue;
            if (cell.edge) { edges.push(cell); continue; }
            if (!cell.vertex) continue;
            const b = absoluteBounds(model, cell);
            if (!b || (!b.width && !b.height && !cell.value)) continue;
            const style = cell.style;
            const kind = shapeKind(style, notes);
            if (style.gradientColor && !gradientNote) { notes.add('Gradients are drawn as flat fills.'); gradientNote = true; }
            if (style.shadow === '1' && !shadowNote) { notes.add('Shadows are not drawn.'); shadowNote = true; }
            grow(b.x, b.y); grow(b.x + b.width, b.y + b.height);
            const fillDefault = kind === 'text' || kind === 'image' || style.group !== undefined || style.__shape === 'group' ? 'none' : DEFAULT_FILL;
            const fill = color(style.fillColor, fillDefault);
            const stroke = color(style.strokeColor, kind === 'text' ? 'none' : DEFAULT_STROKE);
            const sw = num(style.strokeWidth, 1);
            const dash = style.dashed === '1' ? ` stroke-dasharray="${esc((style.dashPattern || '6 4').replace(/[^0-9. ]/g, '') || '6 4')}"` : '';
            const paint = `fill="${fill}" stroke="${stroke}" stroke-width="${f(sw)}"${dash}`;
            let body;
            let labelBox = b;
            if (kind === 'swimlane') {
                const horizontal = style.horizontal !== '0';
                const start = Math.min(num(style.startSize, 23), horizontal ? b.height : b.width);
                const head = horizontal ? { x: b.x, y: b.y, width: b.width, height: start } : { x: b.x, y: b.y, width: start, height: b.height };
                const bodyFill = color(style.swimlaneFillColor, 'none');
                body = (bodyFill !== 'none' ? `<rect x="${f(b.x)}" y="${f(b.y)}" width="${f(b.width)}" height="${f(b.height)}" fill="${bodyFill}" stroke="${stroke}" stroke-width="${f(sw)}"${dash}/>` : `<rect x="${f(b.x)}" y="${f(b.y)}" width="${f(b.width)}" height="${f(b.height)}" fill="none" stroke="${stroke}" stroke-width="${f(sw)}"${dash}/>`) +
                    `<rect x="${f(head.x)}" y="${f(head.y)}" width="${f(head.width)}" height="${f(head.height)}" ${paint}/>`;
                labelBox = head;
            } else if (kind === 'image') {
                const url = safeImage(style.image);
                if (url) body = `<image href="${esc(url)}" x="${f(b.x)}" y="${f(b.y)}" width="${f(b.width)}" height="${f(b.height)}" preserveAspectRatio="xMidYMid meet"/>`;
                else { notes.add('Images that are not embedded as data are not drawn.'); body = outline('rect', b, style, paint); }
            } else body = outline(kind, b, style, paint);
            const label = textSvg(cell, labelBox, style, kind);
            if (label) texts.push({ id, text: labelText(cell.value, style.html === '1') });
            const rot = num(style.rotation, 0);
            const opacity = style.opacity !== undefined ? ` opacity="${f(Math.min(100, Math.max(0, num(style.opacity, 100))) / 100)}"` : '';
            const transform = rot ? ` transform="rotate(${f(rot)} ${f(b.x + b.width / 2)} ${f(b.y + b.height / 2)})"` : '';
            parts.push(`<g data-cell="${esc(id)}"${opacity}${transform}>${body}${label}</g>`);
        }
        for (const cell of edges) {
            const route = edgePath(model, cell, notes);
            if (!route) continue;
            const style = cell.style;
            const stroke = color(style.strokeColor, DEFAULT_STROKE);
            const sw = num(style.strokeWidth, 1);
            const dash = style.dashed === '1' ? ` stroke-dasharray="${esc((style.dashPattern || '6 4').replace(/[^0-9. ]/g, '') || '6 4')}"` : '';
            let endType = style.endArrow || 'classic';
            let startType = style.startArrow || 'none';
            if (!KNOWN_ARROWS.has(endType) && endType !== 'none') { notes.add('Some arrowhead styles are drawn as the classic arrow.'); endType = 'classic'; }
            if (!KNOWN_ARROWS.has(startType) && startType !== 'none') { notes.add('Some arrowhead styles are drawn as the classic arrow.'); startType = 'classic'; }
            const pts = route.map((p) => ({ x: p.x, y: p.y }));
            const heads = [];
            if (pts.length >= 2) {
                const e = arrow(endType, pts[pts.length - 1], pts[pts.length - 2], num(style.endSize, 6), sw, style.endFill !== '0', stroke);
                const s = arrow(startType, pts[0], pts[1], num(style.startSize, 6), sw, style.startFill !== '0', stroke);
                const shorten = (end, prev, cut) => { const d = Math.hypot(end.x - prev.x, end.y - prev.y) || 1; const k = Math.min(cut, d - 0.01) / d; end.x -= (end.x - prev.x) * k; end.y -= (end.y - prev.y) * k; };
                if (e.cut) shorten(pts[pts.length - 1], pts[pts.length - 2], e.cut);
                if (s.cut) shorten(pts[0], pts[1], s.cut);
                heads.push(e.svg, s.svg);
            }
            for (const p of route) grow(p.x, p.y);
            let label = '';
            const text = labelText(cell.value, style.html === '1');
            if (text) {
                const mid = polylineMid(route);
                label = textSvg({ value: cell.value }, { x: mid.x - 40, y: mid.y - 8, width: 80, height: 16 }, Object.assign({}, style, { whiteSpace: undefined, verticalAlign: 'middle', align: 'center' }), 'edgeLabel');
                label = `<g>${label}</g>`;
                texts.push({ id: cell.id, text });
            }
            parts.push(`<g data-cell="${esc(cell.id)}"><polyline points="${pts.map((p) => f(p.x) + ',' + f(p.y)).join(' ')}" fill="none" stroke="${stroke}" stroke-width="${f(sw)}"${dash} stroke-linejoin="round"/>${heads.join('')}${label}</g>`);
        }
        if (!Number.isFinite(minX)) { minX = 0; minY = 0; maxX = 200; maxY = 100; }
        const pad = 20;
        const width = Math.max(1, Math.ceil(maxX - minX + pad * 2));
        const height = Math.max(1, Math.ceil(maxY - minY + pad * 2));
        const bg = color(model.background, (options && options.background) || DEFAULT_FILL);
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${f(minX - pad)} ${f(minY - pad)} ${width} ${height}" width="${width}" height="${height}" role="img">` +
            `<rect x="${f(minX - pad)}" y="${f(minY - pad)}" width="${width}" height="${height}" fill="${bg === 'none' ? DEFAULT_FILL : bg}"/>${parts.join('')}</svg>`;
        return { svg, width, height, notes: [...notes], texts };
    }

    /** Ids of the cells whose label contains `query` (case-insensitive). */
    function searchTexts(texts, query) {
        const q = String(query || '').trim().toLowerCase();
        if (!q) return [];
        return texts.filter((t) => t.text.toLowerCase().includes(q)).map((t) => t.id);
    }

    /** DOMPurify settings for the output: SVG only, no style elements, links, use, script or foreignObject. */
    const SANITIZE_OPTIONS = { USE_PROFILES: { svg: true }, FORBID_TAGS: ['style', 'a', 'use', 'script', 'foreignObject'], ADD_ATTR: ['data-cell'] };

    return {
        MAX_FILE_BYTES, MAX_INFLATED_BYTES, MAX_CELLS, MAX_PAGES, SANITIZE_OPTIONS,
        dangerousXml, inflateCapped, decompressDiagram, openDrawio, parseStyle, buildModel, absoluteBounds, labelText, wrapLines,
        shapeKind, perimeterPoint, renderPage, searchTexts, safeImage,
    };
});
