/* Excalidraw scene to SVG: a safe, plain renderer for the JSON of an .excalidraw file. It draws rectangles, ellipses, diamonds,
 * lines, arrows and text with clean (not hand-drawn) strokes. Freehand strokes, embedded images and frames are not drawn and are
 * reported in the warnings. The input is hostile: counts, sizes and coordinates are capped, every colour and font is checked
 * against a strict pattern, and all text is escaped, so the output holds no script, no style element and no external reference.
 * Pure logic, no DOM. Classic script (window.UVExcalidrawSvg) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVExcalidrawSvg = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MAX_ELEMENTS = 20000;
    const MAX_POINTS = 5000;
    const MAX_TEXT = 20000;
    const MAX_COORD = 1e6;
    const PAD = 20;
    const LINE_HEIGHT = 1.25;
    const SHAPES = new Set(['rectangle', 'ellipse', 'diamond', 'line', 'arrow', 'text']);

    class ExcalidrawError extends Error { constructor(message) { super(message); this.name = 'ExcalidrawError'; } }

    const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
        // eslint-disable-next-line no-control-regex -- control characters cannot appear in XML and are removed on purpose
        .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '');
    const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= MAX_COORD ? v : d);
    const f = (n) => String(Math.round(n * 100) / 100);

    const COLOR = /^(#[0-9a-fA-F]{3,8}|transparent|[a-zA-Z]{3,20}|rgba?\(\s*[0-9.]+%?\s*(,\s*[0-9.]+%?\s*){2,3}\))$/;
    const color = (v, fallback) => (typeof v === 'string' && COLOR.test(v.trim()) ? v.trim() : fallback);

    const fontFamily = (id) => (id === 3 ? 'ui-monospace, Menlo, Consolas, monospace' : 'system-ui, -apple-system, Segoe UI, Helvetica, Arial, sans-serif');
    const dash = (style, w) => (style === 'dashed' ? ` stroke-dasharray="${f(w * 4)} ${f(w * 3)}"` : style === 'dotted' ? ` stroke-dasharray="${f(w)} ${f(w * 2)}"` : '');

    function parseScene(text) {
        let scene;
        try { scene = JSON.parse(text); } catch (error) { throw new ExcalidrawError('The file is not valid JSON: ' + error.message); }
        if (!scene || typeof scene !== 'object' || !Array.isArray(scene.elements)) throw new ExcalidrawError('The file is not an Excalidraw scene (no elements list).');
        if (scene.elements.length > MAX_ELEMENTS) throw new ExcalidrawError(`The scene has ${scene.elements.length} elements. At most ${MAX_ELEMENTS} are drawn.`);
        return scene;
    }

    /** Points of a line or arrow in absolute coordinates, or null when the list is unusable. */
    function absPoints(el) {
        if (!Array.isArray(el.points) || el.points.length < 2 || el.points.length > MAX_POINTS) return null;
        const out = [];
        for (const p of el.points) {
            if (!Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) return null;
            out.push([num(el.x, 0) + p[0], num(el.y, 0) + p[1]]);
        }
        return out.every((p) => Math.abs(p[0]) <= MAX_COORD && Math.abs(p[1]) <= MAX_COORD) ? out : null;
    }

    function arrowhead(kind, tip, from, size, stroke, w) {
        const dx = tip[0] - from[0]; const dy = tip[1] - from[1];
        const d = Math.hypot(dx, dy) || 1;
        const ux = dx / d; const uy = dy / d;
        const bx = tip[0] - ux * size; const by = tip[1] - uy * size;
        const px = -uy * size * 0.5; const py = ux * size * 0.5;
        const pt = (x, y) => f(x) + ',' + f(y);
        const base = `stroke="${stroke}" stroke-width="${f(w)}" stroke-linejoin="round" stroke-linecap="round"`;
        switch (kind) {
            case 'arrow': return `<polyline points="${pt(bx + px, by + py)} ${pt(tip[0], tip[1])} ${pt(bx - px, by - py)}" fill="none" ${base}/>`;
            case 'triangle': return `<polygon points="${pt(tip[0], tip[1])} ${pt(bx + px, by + py)} ${pt(bx - px, by - py)}" fill="${stroke}" ${base}/>`;
            case 'bar': return `<line x1="${f(tip[0] + px)}" y1="${f(tip[1] + py)}" x2="${f(tip[0] - px)}" y2="${f(tip[1] - py)}" ${base}/>`;
            case 'dot': return `<circle cx="${f(tip[0] - ux * size * 0.25)}" cy="${f(tip[1] - uy * size * 0.25)}" r="${f(size * 0.25)}" fill="${stroke}" ${base}/>`;
            default: return '';
        }
    }

    function textLines(el) {
        const raw = typeof el.text === 'string' ? el.text.slice(0, MAX_TEXT) : '';
        return raw.split(/\r\n|\r|\n/).slice(0, 500);
    }

    /** Box of an element after rotation (the four corners), for the page bounds. */
    function bounds(el) {
        const x = num(el.x, 0); const y = num(el.y, 0);
        const pts = (el.type === 'line' || el.type === 'arrow') ? absPoints(el) : null;
        let box;
        if (pts) {
            const xs = pts.map((p) => p[0]); const ys = pts.map((p) => p[1]);
            box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
        } else {
            const w = Math.abs(num(el.width, 0)); const h = Math.abs(num(el.height, 0));
            box = [x, y, x + w, y + h];
        }
        const a = num(el.angle, 0);
        if (!a) return box;
        const cx = (box[0] + box[2]) / 2; const cy = (box[1] + box[3]) / 2;
        const cos = Math.cos(a); const sin = Math.sin(a);
        const corners = [[box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]]].map(([px, py]) => [cx + (px - cx) * cos - (py - cy) * sin, cy + (px - cx) * sin + (py - cy) * cos]);
        return [Math.min(...corners.map((c) => c[0])), Math.min(...corners.map((c) => c[1])), Math.max(...corners.map((c) => c[0])), Math.max(...corners.map((c) => c[1]))];
    }

    function drawElement(el, warnings) {
        const x = num(el.x, 0); const y = num(el.y, 0);
        const w = Math.abs(num(el.width, 0)); const h = Math.abs(num(el.height, 0));
        const sw = Math.min(Math.max(num(el.strokeWidth, 1), 0.5), 20);
        const stroke = color(el.strokeColor, '#1e1e1e');
        const bgRaw = color(el.backgroundColor, 'transparent');
        const fill = bgRaw === 'transparent' ? 'none' : bgRaw;
        const opacity = Math.min(Math.max(num(el.opacity, 100), 0), 100) / 100;
        const angle = num(el.angle, 0);
        const cx = x + w / 2; const cy = y + h / 2;
        const open = `<g${opacity < 1 ? ` opacity="${f(opacity)}"` : ''}${angle ? ` transform="rotate(${f(angle * 180 / Math.PI)} ${f(cx)} ${f(cy)})"` : ''}>`;
        const common = `stroke="${stroke}" stroke-width="${f(sw)}" fill="${fill}"${dash(el.strokeStyle, sw)}`;
        switch (el.type) {
            case 'rectangle': {
                const r = el.roundness ? Math.min(w, h) * 0.12 : 0;
                return `${open}<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" rx="${f(r)}" ${common}/></g>`;
            }
            case 'ellipse': return `${open}<ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${f(w / 2)}" ry="${f(h / 2)}" ${common}/></g>`;
            case 'diamond': return `${open}<polygon points="${f(cx)},${f(y)} ${f(x + w)},${f(cy)} ${f(cx)},${f(y + h)} ${f(x)},${f(cy)}" stroke-linejoin="round" ${common}/></g>`;
            case 'line': case 'arrow': {
                const pts = absPoints(el);
                if (!pts) { warnings.add('A line or arrow with unusable points was skipped.'); return ''; }
                const list = pts.map((p) => f(p[0]) + ',' + f(p[1])).join(' ');
                let out = `${open}<polyline points="${list}" fill="none" stroke="${stroke}" stroke-width="${f(sw)}" stroke-linecap="round" stroke-linejoin="round"${dash(el.strokeStyle, sw)}/>`;
                if (el.type === 'arrow') {
                    const size = Math.max(10, sw * 5);
                    const end = el.endArrowhead === undefined ? 'arrow' : el.endArrowhead;
                    const last = pts.length - 1;
                    if (end) out += arrowhead(end, pts[last], pts[last - 1], size, stroke, sw);
                    if (el.startArrowhead) out += arrowhead(el.startArrowhead, pts[0], pts[1], size, stroke, sw);
                }
                return out + '</g>';
            }
            case 'text': {
                const size = Math.min(Math.max(num(el.fontSize, 20), 4), 400);
                const align = el.textAlign === 'center' ? 'middle' : el.textAlign === 'right' ? 'end' : 'start';
                const ax = align === 'middle' ? cx : align === 'end' ? x + w : x;
                const lines = textLines(el);
                const spans = lines.map((line, i) => `<tspan x="${f(ax)}" y="${f(y + size * (LINE_HEIGHT * i + 1))}">${esc(line) || ' '}</tspan>`).join('');
                return `${open}<text font-family="${fontFamily(el.fontFamily)}" font-size="${f(size)}" fill="${stroke}" text-anchor="${align}" xml:space="preserve">${spans}</text></g>`;
            }
            default: return '';
        }
    }

    /**
     * @param {string} text  the .excalidraw JSON
     * @returns {{ svg: string, width: number, height: number, warnings: Set<string> }}
     */
    function render(text) {
        const scene = parseScene(text);
        const warnings = new Set();
        const items = [];
        let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
        for (const el of scene.elements) {
            if (!el || typeof el !== 'object' || el.isDeleted) continue;
            if (!SHAPES.has(el.type)) {
                if (el.type === 'freedraw') warnings.add('Freehand strokes are not drawn.');
                else if (el.type === 'image') warnings.add('Embedded images are not drawn.');
                else if (el.type !== 'frame' && el.type !== 'magicframe') warnings.add('Elements of type "' + String(el.type).slice(0, 30) + '" are not drawn.');
                else warnings.add('Frames are not drawn.');
                continue;
            }
            const drawn = drawElement(el, warnings);
            if (!drawn) continue;
            const b = bounds(el);
            minX = Math.min(minX, b[0]); minY = Math.min(minY, b[1]); maxX = Math.max(maxX, b[2]); maxY = Math.max(maxY, b[3]);
            items.push(drawn);
        }
        if (!items.length) throw new ExcalidrawError('The scene has nothing this converter can draw.');
        const width = Math.max(1, Math.ceil(maxX - minX + PAD * 2));
        const height = Math.max(1, Math.ceil(maxY - minY + PAD * 2));
        const bg = color(scene.appState && scene.appState.viewBackgroundColor, '#ffffff');
        const vx = f(minX - PAD); const vy = f(minY - PAD);
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx} ${vy} ${width} ${height}" width="${width}" height="${height}">` +
            `<rect x="${vx}" y="${vy}" width="${width}" height="${height}" fill="${bg === 'transparent' ? '#ffffff' : bg}"/>${items.join('')}</svg>`;
        return { svg, width, height, warnings };
    }

    return { MAX_ELEMENTS, ExcalidrawError, parseScene, render };
});
