/* Diagram export for the Convert menu: Mermaid (.mmd, .mermaid), draw.io (.drawio, .dio, drawio .xml) and Excalidraw (.excalidraw)
 * files become SVG or PNG (1x, 2x, 3x). Mermaid is drawn by the Mermaid library the Markdown viewer loads, draw.io by the draw.io
 * viewer's own renderer (UVDrawio), Excalidraw by excalidrawSvg.js; all of it runs in the page, nothing is fetched.
 * Graphviz (.gv, .dot) and PlantUML (.puml, .plantuml) are not offered: the page has no renderer for them when those files are open.
 * The page-side renderers are reached through window.UVDiagramRender ({ mermaid(source), drawio(text) } each resolving to SVG text);
 * this file installs a default that uses window.mermaid, window.DOMPurify and UVDrawio, and keeps one that is already present.
 * Every SVG is sanitised and then checked again by assertSafeSvg: no script, event handler, style import or external reference.
 * PNG is drawn on a canvas under the 50-megapixel cap of the picture converter. Registers itself in window.UVConvertGroups.
 * Classic script (window.UVDiagramConvert) and CommonJS for the Node tests. */
(function (root, factory) {
    const mod = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = mod;
    else {
        root.UVDiagramConvert = mod;
        root.UVConvertGroups = Array.isArray(root.UVConvertGroups) ? root.UVConvertGroups : [];
        root.UVConvertGroups.push({ global: 'UVDiagramConvert' });
    }
})(typeof self !== 'undefined' ? self : (typeof module === 'object' ? globalThis : this), function (root) {
    'use strict';

    const node = typeof module === 'object' && module.exports;
    const dep = (name, path) => (node ? require(path) : root[name]);
    const Media = dep('UVConvertMediaCore', '../../convertMediaCore.js');
    const Excalidraw = dep('UVExcalidrawSvg', './excalidrawSvg.js');

    const MAX_BYTES = 16 * 1024 * 1024;
    const MAX_SVG = 32 * 1024 * 1024;
    const MERMAID = Object.freeze(['mmd', 'mermaid']);
    const DRAWIO = Object.freeze(['drawio', 'dio']);
    const SCALE_OF = Object.freeze({ png: 1, 'png:2': 2, 'png:3': 3 });
    const TARGETS = Object.freeze([
        { format: 'svg', label: 'SVG (.svg)' },
        { format: 'png', label: 'PNG, 1x (.png)' },
        { format: 'png:2', label: 'PNG, 2x (.png)' },
        { format: 'png:3', label: 'PNG, 3x (.png)' },
    ]);

    class DiagramError extends Error { constructor(message, code) { super(message); this.name = 'DiagramError'; this.code = code || 'invalid'; } }
    const fail = (message, code) => { throw new DiagramError(message, code); };
    const lower = (e) => String(e || '').toLowerCase();

    // ---------------------------------------------------------------- which files, which targets

    const looksLikeDrawio = (bytes) => {
        if (!bytes) return false;
        const head = new TextDecoder('utf-8').decode(bytes.subarray(0, 4096));
        return /<mxfile[\s>]|<mxGraphModel[\s>]/.test(head);
    };

    /** The kind of diagram for an extension ('mermaid', 'drawio', 'excalidraw'), or null. A plain .xml counts only when it holds a draw.io document. */
    function kindOf(ext, bytes) {
        const e = lower(ext);
        if (MERMAID.includes(e)) return 'mermaid';
        if (DRAWIO.includes(e)) return 'drawio';
        if (e === 'xml' && looksLikeDrawio(bytes)) return 'drawio';
        if (e === 'excalidraw') return 'excalidraw';
        return null;
    }

    function targetsFor(ext, bytes) {
        return kindOf(ext, bytes) ? TARGETS.map((t) => ({ format: t.format, label: t.label })) : [];
    }

    // ---------------------------------------------------------------- SVG safety

    /** Attributes of the root element: fixed size from the viewBox (so the picture loads at its natural size), namespace present, no style or max-width. */
    function normaliseRoot(svg) {
        const open = /<svg\b[^>]*>/i.exec(svg);
        if (!open) fail('The renderer did not produce an SVG picture.', 'render');
        const tag = open[0];
        const natural = Media.svgSize(svg);
        const kept = [];
        const re = /\s([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*("([^"]*)"|'([^']*)')/g;
        let m;
        while ((m = re.exec(tag)) !== null) {
            const name = m[1].toLowerCase();
            if (['width', 'height', 'style', 'xmlns', 'version'].includes(name)) continue;
            kept.push(`${m[1]}="${(m[3] !== undefined ? m[3] : m[4]).replace(/"/g, '&quot;')}"`);
        }
        const head = ['<svg xmlns="http://www.w3.org/2000/svg"'].concat(kept, [`width="${natural.width}"`, `height="${natural.height}">`]).join(' ');
        return head + svg.slice(open.index + tag.length);
    }

    /** Throws unless the SVG holds nothing active and nothing external. Run on every output as the last gate. */
    function assertSafeSvg(svg) {
        const text = String(svg);
        const bad = (why) => fail('The diagram was not saved because it contains ' + why + '.', 'unsafe');
        const body = text.replace(/\sxmlns(:\w+)?="[^"]*"/g, '');
        if (/<\s*(script|foreignObject|iframe|object|embed|form|input|audio|video|animate|set)\b/i.test(body)) bad('active content');
        if (/\son[a-z]+\s*=/i.test(body)) bad('an event handler');
        if (/javascript:|vbscript:/i.test(body)) bad('a script address');
        if (/@import/i.test(body)) bad('a style import');
        if (/url\(\s*(?!['"]?#)/i.test(body)) bad('an external style reference');
        if (/\s(?:xlink:)?href\s*=\s*(["'])(?!#|data:image\/(?:png|jpeg|gif|webp);base64,)/i.test(body)) bad('an external link');
        if (/\ssrc\s*=/i.test(body)) bad('an external source');
        if (/<!ENTITY|<!DOCTYPE/i.test(body)) bad('an entity definition');
        return text;
    }

    /** The SVG file text: sanitised with the given purifier when there is one, normalised, checked, with an XML declaration. */
    function finishSvg(svg, purifier, options) {
        let text = String(svg);
        if (text.length > MAX_SVG) fail('The drawing is too large to export.', 'limit');
        if (purifier) text = purifier.sanitize(text, options);
        if (!text || !/<svg\b/i.test(text)) fail('The safety filter removed the whole drawing.', 'unsafe');
        text = normaliseRoot(text);
        assertSafeSvg(text);
        return '<?xml version="1.0" encoding="UTF-8"?>\n' + text + '\n';
    }

    /** The pixel size of a PNG at a scale, with the picture converter's caps. */
    function pngSize(svg, scale) {
        if (!Media.SCALES.includes(scale)) fail('The scale must be 1x, 2x or 3x.', 'invalid');
        const natural = Media.svgSize(svg);
        const size = { width: Math.max(1, Math.ceil(natural.width * scale)), height: Math.max(1, Math.ceil(natural.height * scale)) };
        const check = Media.checkPixels(size.width, size.height);
        if (!check.ok) fail(check.error, 'limit');
        return size;
    }

    // ---------------------------------------------------------------- page-side renderers (window.UVDiagramRender)

    const MERMAID_PURIFY = Object.freeze({
        USE_PROFILES: { svg: true, svgFilters: true },
        ADD_TAGS: ['style'],
        FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'input', 'foreignObject'],
        SANITIZE_NAMED_PROPS: true,
        ALLOW_DATA_ATTR: false,
    });
    const UNSAFE_STYLE = /url\(\s*(?!['"]?#)|expression\(|@import|\\|javascript:/i;

    function purifierWith(purify, options, hooks) {
        return {
            sanitize(svg) {
                const entries = Object.entries(hooks);
                entries.forEach(([name, fn]) => purify.addHook(name, fn));
                try { return purify.sanitize(svg, options); } finally { entries.forEach(([name, fn]) => purify.removeHook(name, fn)); }
            },
        };
    }

    const styleHooks = () => ({
        uponSanitizeAttribute(_node, data) { if (data.attrName === 'style') { data.keepAttr = !UNSAFE_STYLE.test(data.attrValue); if (data.keepAttr) data.forceKeepAttr = true; } },
        uponSanitizeElement(el, data) { if (data.tagName === 'style' && UNSAFE_STYLE.test(el.textContent || '')) el.remove(); },
    });

    let counter = 0;
    const defaultRenderer = {
        /** Mermaid source to sanitised SVG text, in Mermaid's light theme (the same settings the Markdown export uses). */
        async mermaid(source) {
            if (!root.mermaid || !root.DOMPurify) fail('The Mermaid library is not loaded in this view.', 'render');
            root.mermaid.initialize({
                startOnLoad: false, securityLevel: 'strict', theme: 'default', logLevel: 'fatal',
                suppressErrorRendering: true, htmlLabels: false, flowchart: { htmlLabels: false },
            });
            counter += 1;
            const id = 'uv-cv-mermaid-' + counter;
            try {
                const result = await root.mermaid.render(id, source);
                return purifierWith(root.DOMPurify, MERMAID_PURIFY, styleHooks()).sanitize(result.svg);
            } catch (error) {
                throw new DiagramError('The Mermaid diagram could not be drawn: ' + (error && error.message ? String(error.message) : String(error)), 'render');
            } finally {
                const doc = root.document;
                if (doc) for (const stray of [doc.getElementById(id), doc.getElementById('d' + id)]) if (stray) stray.remove();
            }
        },
        /** draw.io text to sanitised SVG text of the first page, plus the page count. */
        async drawio(text) {
            const D = root.UVDrawio;
            if (!D || !root.DOMPurify) fail('The draw.io renderer is not loaded in this view.', 'render');
            if (!root.fflate && root.document) {
                // A packed (compressed) draw.io file needs fflate, which the viewer loads only when it opens such a file.
                await new Promise((resolve) => {
                    const el = root.document.createElement('script');
                    el.src = new root.URL((root.__uvLibBase || 'libs/') + 'fflate.min.js', root.location.href).href;
                    el.onload = resolve; el.onerror = resolve;
                    root.document.head.appendChild(el);
                });
            }
            let file;
            try { file = D.openDrawio(text, (xml) => new root.DOMParser().parseFromString(xml, 'application/xml'), root.fflate); } catch (error) { fail('The diagram could not be opened: ' + error.message, 'invalid'); }
            if (!file.pages.length) fail('The diagram has no pages.', 'invalid');
            const entry = file.pages[0];
            if (entry.decode && !entry.model) entry.model = entry.decode();
            const rendered = D.renderPage(entry.model, {});
            return { svg: root.DOMPurify.sanitize(rendered.svg, D.SANITIZE_OPTIONS), pages: file.pages.length, notes: rendered.notes };
        },
    };
    const renderer = () => root.UVDiagramRender || defaultRenderer;
    if (!node && !root.UVDiagramRender) root.UVDiagramRender = defaultRenderer;

    // ---------------------------------------------------------------- PNG (browser canvas)

    async function rasterise(svg, scale) {
        const size = pngSize(svg, scale);
        const doc = root.document;
        if (!doc || !root.Image || !root.Blob) fail('This editor cannot draw pictures.', 'render');
        const url = root.URL.createObjectURL(new root.Blob([svg], { type: 'image/svg+xml' }));
        try {
            const img = await new Promise((resolve, reject) => {
                const i = new root.Image();
                i.onload = () => resolve(i);
                i.onerror = () => reject(new DiagramError('The drawing could not be turned into a picture.', 'render'));
                i.src = url;
            });
            const canvas = doc.createElement('canvas');
            canvas.width = size.width; canvas.height = size.height;
            const g = canvas.getContext('2d');
            if (!g) fail('A picture canvas is not available.', 'render');
            g.fillStyle = '#ffffff';
            g.fillRect(0, 0, size.width, size.height);
            g.drawImage(img, 0, 0, size.width, size.height);
            const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
            if (!blob || blob.type !== 'image/png') fail('The picture could not be encoded.', 'render');
            return new Uint8Array(await blob.arrayBuffer());
        } finally { root.URL.revokeObjectURL(url); }
    }

    // ---------------------------------------------------------------- the conversion

    function lossFor(kind, format, extra) {
        const notes = [];
        if (kind === 'mermaid') notes.push('The diagram is drawn in the default light theme. Links, click actions and tooltips are lost.');
        if (kind === 'drawio') notes.push('Only the first page is exported. Links, tooltips, layers that are hidden and shapes the viewer draws approximately are not exact.');
        if (kind === 'excalidraw') notes.push('The drawing is redrawn with clean lines, not the hand-drawn style. Freehand strokes, embedded images and frames are not drawn.');
        notes.push(format === 'svg' ? 'The source file is not stored inside the SVG, so the diagram can no longer be edited from it.' : 'The diagram becomes pixels and can no longer be edited or scaled without blur.');
        return notes.concat(extra || []);
    }

    async function toSvgText(kind, text) {
        if (kind === 'mermaid') return { svg: finishSvg(await renderer().mermaid(text)), warnings: [] };
        if (kind === 'drawio') {
            const out = await renderer().drawio(text);
            const warnings = [];
            if (out.pages > 1) warnings.push(`Only the first of ${out.pages} pages was exported.`);
            return { svg: finishSvg(out.svg), warnings: warnings.concat((out.notes || []).map(String)) };
        }
        const drawn = Excalidraw.render(text);
        return { svg: finishSvg(drawn.svg), warnings: Array.from(drawn.warnings) };
    }

    /**
     * @param {string} ext  extension of the open file
     * @param {string} format  'svg', 'png', 'png:2' or 'png:3'
     * @param {Uint8Array} bytes
     */
    async function convert(ext, format, bytes) {
        try {
            const kind = kindOf(ext, bytes);
            if (!kind) fail('This file type is not a diagram this converter reads.', 'unsupported');
            if (format !== 'svg' && !(format in SCALE_OF)) fail('Unknown output format.', 'unsupported');
            if (!bytes || !bytes.length) fail('The file is empty.', 'invalid');
            if (bytes.length > MAX_BYTES) fail('The diagram is larger than 16 MB.', 'limit');
            const text = new TextDecoder('utf-8').decode(bytes);
            const made = await toSvgText(kind, text);
            if (format === 'svg') return { ok: true, ext: 'svg', data: new TextEncoder().encode(made.svg), warnings: lossFor(kind, format, made.warnings) };
            return { ok: true, ext: 'png', data: await rasterise(made.svg, SCALE_OF[format]), warnings: lossFor(kind, format, made.warnings) };
        } catch (error) {
            return { ok: false, error: { message: error instanceof DiagramError ? error.message : 'The diagram could not be converted: ' + (error && error.message ? error.message : String(error)) } };
        }
    }

    return { TARGETS, kindOf, targetsFor, convert, normaliseRoot, assertSafeSvg, finishSvg, pngSize, lossFor, DiagramError };
});
