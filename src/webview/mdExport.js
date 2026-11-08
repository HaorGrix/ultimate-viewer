/* Markdown export: the pure logic behind HTML, PDF and Word output.
 *  - exportCss / buildHtmlDocument: one self-contained, script-free HTML file with neutral styles.
 *  - htmlToModel: reads the rendered (already sanitised) preview into a plain block model.
 *  - buildDocx: maps that model to real Word structures with the vendored `docx` library.
 *  - pdfOptions / keepHeadingsWithNext: page-break rules for html2pdf.
 * Loaded in the webview as a classic script (window.UVMdExport) and in Node tests through module.exports.
 * Nothing here touches the network; images must already be data: URIs (the renderer replaces everything else). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVMdExport = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** Work budgets. A document over any of them is refused with a clear message instead of freezing the tab. */
    const LIMITS = {
        maxElements: 60000,
        maxImageBytes: 40 * 1024 * 1024,
        maxPdfHeightPx: 32000,
        maxCodeLines: 20000,
        /** Longest stretch of synchronous work before the page gets control back, in milliseconds. */
        sliceMs: 40,
    };
    const IMAGE_MAX_WIDTH_PX = 600;
    const MAX_LIST_LEVEL = 8;
    const SAFE_LINK = /^(?:https?:|mailto:)/i;

    class ExportError extends Error {
        /** @param {string} code  'too-large' | 'too-tall' | 'images-too-large' | 'unsupported' */
        constructor(code, message) {
            super(message);
            this.name = 'ExportError';
            this.code = code;
        }
    }

    // ---- time slicing -------------------------------------------------------

    /** Hands control back to the page so it can paint and handle input. */
    function pause() {
        return new Promise((resolve) => setTimeout(resolve, 0));
    }

    /** Creates a budget that reports `due()` once `sliceMs` has passed since the last pause. */
    function createSlicer(onProgress) {
        let started = Date.now();
        return {
            due: () => Date.now() - started > LIMITS.sliceMs,
            async yield(fraction) {
                if (onProgress) onProgress(Math.min(1, Math.max(0, fraction)));
                await pause();
                started = Date.now();
            },
        };
    }

    // ---- names and escaping -------------------------------------------------------

    function escapeHtml(text) {
        return String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    }

    // eslint-disable-next-line no-control-regex
    const RESERVED_NAME_CHARS = /[\\/:*?"<>|\u0000-\u001f]/g;

    /** Builds a file name that cannot escape a folder: no separators, control characters or reserved characters. */
    function safeFileName(name, extension) {
        const stem = String(name || 'document').replace(/\.(md|markdown)$/i, '')
            .replace(RESERVED_NAME_CHARS, '_').replace(/^\.+/, '').trim().slice(0, 120) || 'document';
        return stem + '.' + extension;
    }

    // ---- images ----------------------------------------------------------------

    const DATA_URI = /^data:([^;,]+)((?:;[^;,]+)*),(.*)$/is;

    /** Decodes a data: URI into { mime, bytes }, or null when it is not one. */
    function decodeDataUri(uri) {
        const match = DATA_URI.exec(String(uri));
        if (!match) return null;
        const base64 = /;base64/i.test(match[2]);
        let binary;
        try {
            binary = base64 ? atob(match[3].replace(/\s+/g, '')) : decodeURIComponent(match[3]);
        } catch {
            return null;
        }
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i) & 0xff;
        if (!base64) {
            const encoded = new TextEncoder().encode(binary);
            return { mime: match[1].toLowerCase(), bytes: encoded };
        }
        return { mime: match[1].toLowerCase(), bytes };
    }

    /** Reads width, height and the Word image type from PNG, JPEG, GIF and BMP bytes. Returns null for anything else. */
    function imageInfo(bytes) {
        const b = bytes;
        if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
            return { type: 'png', width: ((b[16] << 24) | (b[17] << 16) | (b[18] << 8) | b[19]) >>> 0, height: ((b[20] << 24) | (b[21] << 16) | (b[22] << 8) | b[23]) >>> 0 };
        }
        if (b.length > 10 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) {
            return { type: 'gif', width: b[6] | (b[7] << 8), height: b[8] | (b[9] << 8) };
        }
        if (b.length > 26 && b[0] === 0x42 && b[1] === 0x4d) {
            const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
            return { type: 'bmp', width: Math.abs(view.getInt32(18, true)), height: Math.abs(view.getInt32(22, true)) };
        }
        if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
            let i = 2;
            while (i + 9 < b.length) {
                if (b[i] !== 0xff) { i += 1; continue; }
                const marker = b[i + 1];
                if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { i += 2; continue; }
                const length = (b[i + 2] << 8) | b[i + 3];
                if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
                    return { type: 'jpg', height: (b[i + 5] << 8) | b[i + 6], width: (b[i + 7] << 8) | b[i + 8] };
                }
                i += 2 + length;
            }
        }
        return null;
    }

    /** Width and height of an SVG from its width/height attributes or its viewBox. */
    function svgDimensions(svg) {
        const head = /<svg\b[^>]*>/i.exec(svg);
        const tag = head ? head[0] : '';
        const num = (name) => {
            const m = new RegExp('\\s' + name + '\\s*=\\s*["\']\\s*([\\d.]+)\\s*(?:px)?\\s*["\']', 'i').exec(tag);
            return m ? parseFloat(m[1]) : 0;
        };
        let width = num('width');
        let height = num('height');
        const box = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*["']/i.exec(tag);
        if ((!width || !height) && box) {
            width = parseFloat(box[1]);
            height = parseFloat(box[2]);
        }
        return { width: width > 0 ? width : 600, height: height > 0 ? height : 400 };
    }

    /** Adds the namespace and explicit size an SVG needs to load as a standalone image. */
    function normalizeSvg(svg) {
        const { width, height } = svgDimensions(svg);
        return svg.replace(/<svg\b([^>]*)>/i, (all, attrs) => {
            let next = attrs.replace(/\s(?:width|height)\s*=\s*"[^"]*"/gi, '');
            if (!/\sxmlns\s*=/.test(next)) next += ' xmlns="http://www.w3.org/2000/svg"';
            return '<svg' + next + ' width="' + width + '" height="' + height + '">';
        });
    }

    /** Scales to the page width, keeping the aspect ratio. */
    function fitImage(width, height, maxWidth) {
        const limit = maxWidth || IMAGE_MAX_WIDTH_PX;
        if (!width || !height) return { width: Math.min(400, limit), height: 300 };
        const scale = width > limit ? limit / width : 1;
        return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
    }

    // ---- HTML export --------------------------------------------------------

    /** Neutral stylesheet for exported files. Light by default, dark when the reader's system asks for it. */
    function exportCss(scope, forceLight) {
        const s = scope || '.uv-export';
        const dark = (rules) => (forceLight ? '' : '@media (prefers-color-scheme: dark){' + rules + '}');
        const vars = (c) => s + '{--bg:' + c.bg + ';--fg:' + c.fg + ';--muted:' + c.muted + ';--border:' + c.border + ';--code:' + c.code +
            ';--link:' + c.link + ';--quote:' + c.quote + ';--k:' + c.k + ';--st:' + c.st + ';--n:' + c.n + ';--c:' + c.c + ';--t:' + c.t + ';}';
        const light = { bg: '#ffffff', fg: '#1f2328', muted: '#59636e', border: '#d1d9e0', code: '#f6f8fa', link: '#0969da', quote: '#59636e', k: '#cf222e', st: '#0a3069', n: '#0550ae', c: '#59636e', t: '#8250df' };
        const night = { bg: '#0d1117', fg: '#e6edf3', muted: '#9198a1', border: '#3d444d', code: '#161b22', link: '#4493f8', quote: '#9198a1', k: '#ff7b72', st: '#a5d6ff', n: '#79c0ff', c: '#9198a1', t: '#d2a8ff' };
        return [
            vars(light), dark(vars(night)),
            s + '{background:var(--bg);color:var(--fg);font:16px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans","Noto Sans Bengali",sans-serif;margin:0;padding:24px;}',
            s + ' main,' + s + ' .uv-export-page{max-width:860px;margin:0 auto;overflow-wrap:anywhere;}',
            s + ' h1,' + s + ' h2,' + s + ' h3,' + s + ' h4,' + s + ' h5,' + s + ' h6{line-height:1.25;margin:1.6em 0 .6em;break-after:avoid;page-break-after:avoid;}',
            s + ' h1,' + s + ' h2{border-bottom:1px solid var(--border);padding-bottom:.3em;}',
            s + ' p,' + s + ' ul,' + s + ' ol,' + s + ' table,' + s + ' pre,' + s + ' blockquote{margin:0 0 1em;}',
            s + ' a{color:var(--link);}',
            s + ' .uv-visually-hidden{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;}',
            s + ' code{font:.9em ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;background:var(--code);padding:.15em .35em;border-radius:4px;}',
            s + ' pre{background:var(--code);border:1px solid var(--border);border-radius:6px;padding:12px 14px;overflow:auto;break-inside:avoid;page-break-inside:avoid;white-space:pre-wrap;word-break:break-word;}',
            s + ' pre code{background:none;padding:0;border-radius:0;}',
            s + ' .hljs-keyword,' + s + ' .hljs-built_in,' + s + ' .hljs-literal{color:var(--k);}',
            s + ' .hljs-string,' + s + ' .hljs-regexp{color:var(--st);}',
            s + ' .hljs-number,' + s + ' .hljs-attr{color:var(--n);}',
            s + ' .hljs-comment,' + s + ' .hljs-quote{color:var(--c);font-style:italic;}',
            s + ' .hljs-title,' + s + ' .hljs-section,' + s + ' .hljs-function{color:var(--t);}',
            s + ' blockquote{border-left:4px solid var(--border);padding:0 1em;color:var(--quote);break-inside:avoid;page-break-inside:avoid;}',
            s + ' table{border-collapse:collapse;max-width:100%;display:block;overflow:auto;}',
            s + ' tr,' + s + ' img,' + s + ' figure,' + s + ' svg{break-inside:avoid;page-break-inside:avoid;}',
            s + ' th,' + s + ' td{border:1px solid var(--border);padding:6px 12px;text-align:left;}',
            s + ' th{background:var(--code);}',
            s + ' hr{border:0;border-top:1px solid var(--border);margin:1.6em 0;}',
            s + ' img{max-width:100%;height:auto;}',
            s + ' .uv-mermaid-figure,' + s + ' .uv-graphviz-figure{text-align:center;margin:0 0 1em;break-inside:avoid;page-break-inside:avoid;}',
            s + ' .uv-mermaid-figure svg,' + s + ' .uv-graphviz-figure svg{max-width:100%;height:auto;}',
            s + ' .uv-math{text-align:center;overflow:auto;}',
            s + ' details.uv-frontmatter{background:var(--bg);color:var(--fg);border:1px solid var(--border);}',
            s + ' details.uv-frontmatter summary{color:var(--fg);border-color:var(--border);}',
            s + ' .katex-html{display:none;}',
            s + ' .katex-mathml{position:static;clip:auto;width:auto;height:auto;overflow:visible;}',
            s + ' .uv-image-placeholder{display:inline-block;border:1px dashed var(--border);padding:4px 8px;color:var(--muted);}',
            s + ' .uv-image-label{display:block;font-weight:600;}',
            s + ' .uv-unsupported,' + s + ' .uv-mermaid-error{border:1px solid var(--border);border-left:4px solid var(--muted);padding:6px 10px;color:var(--muted);}',
            s + ' details.uv-frontmatter{border-radius:6px;padding:6px 10px;margin:0 0 1em;}',
            s + ' .uv-graphviz-figure svg,' + s + ' .uv-mermaid-figure svg{background:#fff;}',
            // The preview recolours Graphviz defaults to follow the editor theme; the exported page is always white.
            s + ' .uv-graphviz-figure svg polygon[fill="white"]{fill:#fff;}',
            s + ' .uv-graphviz-figure svg text[fill="#000000"],' + s + ' .uv-graphviz-figure svg text[fill="black"]{fill:#000;}',
            s + ' .uv-graphviz-figure svg [stroke="#000000"],' + s + ' .uv-graphviz-figure svg [stroke="black"]{stroke:#000;}',
            s + ' .uv-graphviz-figure svg polygon[fill="#000000"],' + s + ' .uv-graphviz-figure svg polygon[fill="black"]{fill:#000;}',
            s + ' .uv-unsupported>p{color:var(--fg);}',
            '@media print{' + s + '{padding:0;background:#fff;color:#000;}}',
        ].join('\n');
    }

    /** DOMPurify settings for the final pass over exported HTML. Scripts, frames, forms and every network-capable element are removed. */
    const EXPORT_SANITIZE = {
        USE_PROFILES: { html: true, svg: true, svgFilters: true, mathMl: true },
        ADD_TAGS: ['style', 'annotation'],
        FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'textarea', 'select', 'foreignObject', 'link', 'meta', 'base', 'audio', 'video', 'source', 'track'],
        ALLOW_DATA_ATTR: false,
        SANITIZE_NAMED_PROPS: true,
        RETURN_DOM_FRAGMENT: true,
    };
    const UNSAFE_STYLE = /url\(\s*(?!['"]?#)|expression\(|@import|\\|javascript:/i;

    /** Hooks that keep styling but remove anything able to fetch or run code. */
    function exportHooks() {
        return {
            uponSanitizeAttribute(node, data) {
                if (data.attrName === 'style') {
                    data.keepAttr = !UNSAFE_STYLE.test(data.attrValue);
                    if (data.keepAttr) data.forceKeepAttr = true;
                } else if (data.attrName === 'href' || data.attrName === 'xlink:href') {
                    const value = String(data.attrValue).trim();
                    if (!(value.startsWith('#') || SAFE_LINK.test(value))) data.keepAttr = false;
                } else if (data.attrName === 'src') {
                    if (!/^data:image\/(?:png|jpe?g|gif|bmp|webp|svg\+xml);/i.test(String(data.attrValue).trim())) data.keepAttr = false;
                }
            },
            uponSanitizeElement(node, data) {
                if (data.tagName === 'style' && UNSAFE_STYLE.test(node.textContent || '')) node.remove();
            },
        };
    }

    /** Runs DOMPurify with the export rules and returns an HTML string. */
    function sanitizeExport(purifier, html) {
        const hooks = exportHooks();
        Object.entries(hooks).forEach(([entry, fn]) => purifier.addHook(entry, fn));
        try {
            const fragment = purifier.sanitize(html, EXPORT_SANITIZE);
            const host = fragment.ownerDocument.createElement('div');
            host.appendChild(fragment);
            return host.innerHTML;
        } finally {
            Object.entries(hooks).forEach(([entry, fn]) => purifier.removeHook(entry, fn));
        }
    }

    /** In-page links point at "#slug" but the sanitiser prefixed the ids, so make the links match the ids. */
    function fixAnchorLinks(host, idPrefix) {
        const ids = new Set(Array.from(host.querySelectorAll('[id]')).map((el) => el.id));
        host.querySelectorAll('a[href^="#"]').forEach((link) => {
            let name = link.getAttribute('href').slice(1);
            try { name = decodeURIComponent(name); } catch { /* keep raw */ }
            const hit = [idPrefix + name, idPrefix + name.toLowerCase()].find((id) => ids.has(id));
            if (hit) link.setAttribute('href', '#' + hit);
        });
    }

    /**
     * Builds the standalone HTML file from the rendered preview.
     * @param {HTMLElement} content rendered Markdown (a clone is taken; the original is not changed)
     * @param {{ purifier: object, title: string, lang?: string, idPrefix?: string }} options
     * @returns {string} a complete document: no scripts, no remote resources, a policy meta that forbids both
     */
    function buildHtmlDocument(content, options) {
        const doc = content.ownerDocument;
        const clone = content.cloneNode(true);
        clone.querySelectorAll('.uv-toc, [hidden]').forEach((el) => el.remove());
        const body = sanitizeExport(options.purifier, clone.innerHTML);
        const host = doc.createElement('div');
        host.innerHTML = body;
        fixAnchorLinks(host, options.idPrefix || 'user-content-');
        const csp = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:";
        return '<!DOCTYPE html>\n<html lang="' + escapeHtml(options.lang || 'en') + '">\n<head>\n<meta charset="UTF-8">\n' +
            '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
            '<meta http-equiv="Content-Security-Policy" content="' + csp + '">\n' +
            '<meta name="color-scheme" content="light dark">\n<meta name="generator" content="Ultimate Viewer">\n' +
            '<title>' + escapeHtml(options.title) + '</title>\n<style>\n' + exportCss('.uv-export') + '\n</style>\n</head>\n' +
            '<body class="uv-export">\n<main>\n' + host.innerHTML + '\n</main>\n</body>\n</html>\n';
    }

    // ---- PDF rules -------------------------------------------------------------

    /** Properties html2canvas reads colours from. */
    const COLOR_PROPERTIES = ['color', 'background-color', 'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color', 'outline-color', 'text-decoration-color'];
    const SRGB_FUNCTION = /color\(\s*srgb\s+([-\d.e]+)\s+([-\d.e]+)\s+([-\d.e]+)(?:\s*\/\s*([\d.%]+))?\s*\)/gi;

    /** Turns the color(srgb r g b / a) form that computed color-mix() values take into rgb(), which html2canvas can parse. */
    function srgbToRgb(value) {
        return String(value).replace(SRGB_FUNCTION, (all, r, g, b, a) => {
            const channel = (v) => Math.max(0, Math.min(255, Math.round(parseFloat(v) * 255)));
            const alpha = a === undefined ? 1 : (a.endsWith('%') ? parseFloat(a) / 100 : parseFloat(a));
            return 'rgba(' + channel(r) + ', ' + channel(g) + ', ' + channel(b) + ', ' + alpha + ')';
        });
    }

    /**
     * html2canvas stops with "unsupported color function" on the color() values Chromium computes for color-mix().
     * Rewrites every such colour under `root` as an inline rgb() value; anything it cannot convert becomes `fallback`.
     */
    function flattenColors(root, fallback) {
        const view = root.ownerDocument.defaultView;
        root.querySelectorAll('*').forEach((el) => {
            const computed = view.getComputedStyle(el);
            COLOR_PROPERTIES.forEach((property) => {
                const value = computed.getPropertyValue(property);
                if (!/color\(/i.test(value)) return;
                const converted = srgbToRgb(value);
                el.style.setProperty(property, /color\(/i.test(converted) ? fallback : converted);
            });
        });
    }

    /** Wraps each heading and the block after it in a no-break group so a heading never ends a page alone. */
    function keepHeadingsWithNext(root) {
        const doc = root.ownerDocument;
        root.querySelectorAll('h1,h2,h3,h4,h5,h6').forEach((heading) => {
            const next = heading.nextElementSibling;
            if (!next || !heading.parentElement || next.matches('h1,h2,h3,h4,h5,h6')) return;
            if ((next.textContent || '').length > 1500 && next.matches('pre,table,ul,ol')) return;
            const group = doc.createElement('div');
            group.className = 'uv-keep';
            group.style.breakInside = 'avoid';
            group.style.pageBreakInside = 'avoid';
            heading.parentElement.insertBefore(group, heading);
            group.appendChild(heading);
            group.appendChild(next);
        });
    }

    /**
     * html2pdf settings. Blocks that fit on one page are never split across two.
     * html2pdf draws the whole document on one canvas and Chromium caps a canvas at 32767 pixels, so the scale falls
     * from 2 to 1 as the document grows; past `maxPdfHeightPx` (about 28 pages) the caller must refuse.
     */
    function pdfOptions(fileName, heightPx) {
        return {
            margin: [14, 12, 14, 12],
            filename: fileName,
            image: { type: 'jpeg', quality: 0.95 },
            html2canvas: { scale: Math.max(1, Math.min(2, Math.floor((32000 / Math.max(1, heightPx)) * 100) / 100)), useCORS: false, logging: false, backgroundColor: '#ffffff' },
            jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
            pagebreak: {
                mode: ['css', 'legacy'],
                avoid: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'pre', 'tr', 'img', 'blockquote', 'figure', '.uv-keep', '.uv-mermaid-figure', '.uv-graphviz-figure', '.uv-math'],
            },
        };
    }

    // ---- DOM to model -------------------------------------------------------------

    const BLOCK_TAGS = new Set(['P', 'DIV', 'UL', 'OL', 'LI', 'TABLE', 'PRE', 'BLOCKQUOTE', 'HR', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'DETAILS', 'SUMMARY', 'FIGURE', 'SECTION', 'ARTICLE', 'DL', 'DT', 'DD', 'MAIN', 'ASIDE', 'HEADER', 'FOOTER', 'NAV', 'FIGCAPTION']);
    const SKIP_CLASSES = ['uv-visually-hidden', 'katex-html', 'uv-toc', 'uv-frontmatter'];

    function isSkipped(el) {
        if (el.hidden || el.getAttribute('aria-hidden') === 'true') return true;
        return SKIP_CLASSES.some((name) => el.classList.contains(name));
    }

    function texOf(el) {
        const note = el.querySelector('annotation[encoding="application/x-tex"]');
        return note ? note.textContent : (el.textContent || '').trim();
    }

    /**
     * Reads rendered Markdown into a block model.
     * Blocks: heading, paragraph, list, table, code, quote, image, hr, math, diagram, details.
     * Inlines: text (bold, italic, strike, code, sup, sub, href), image, break, math.
     * @param {HTMLElement} rootEl
     * @param {{ onProgress?: (fraction: number) => void }} [options]
     * @returns {Promise<{ blocks: object[], elements: number }>}
     */
    async function htmlToModel(rootEl, options) {
        const opts = options || {};
        const total = rootEl.querySelectorAll('*').length;
        if (total > LIMITS.maxElements) throw new ExportError('too-large', 'The document has ' + total + ' elements; the limit is ' + LIMITS.maxElements + '.');
        const slicer = createSlicer(opts.onProgress);
        let seen = 0;

        async function tick() {
            seen += 1;
            if (slicer.due()) await slicer.yield(seen / Math.max(1, total));
        }

        function inlineStyle(el, style) {
            const next = Object.assign({}, style);
            switch (el.tagName) {
                case 'STRONG': case 'B': next.bold = true; break;
                case 'EM': case 'I': case 'CITE': next.italic = true; break;
                case 'DEL': case 'S': case 'STRIKE': next.strike = true; break;
                case 'CODE': case 'KBD': case 'SAMP': next.code = true; break;
                case 'SUP': next.sup = true; break;
                case 'SUB': next.sub = true; break;
                case 'U': case 'INS': next.underline = true; break;
                case 'MARK': next.mark = true; break;
                case 'A': {
                    const href = el.getAttribute('href') || '';
                    if (SAFE_LINK.test(href)) next.href = href;
                    break;
                }
                default: break;
            }
            return next;
        }

        async function inlines(node, style, out) {
            for (const child of Array.from(node.childNodes)) {
                if (child.nodeType === 3) {
                    const text = child.nodeValue.replace(/\s+/g, ' ');
                    if (text) out.push(Object.assign({ t: 'text', text }, style));
                    continue;
                }
                if (child.nodeType !== 1 || isSkipped(child)) continue;
                await tick();
                const tag = child.tagName;
                if (tag === 'BR') { out.push({ t: 'break' }); continue; }
                if (tag === 'IMG') { out.push({ t: 'image', src: child.getAttribute('src') || '', alt: child.getAttribute('alt') || '' }); continue; }
                if (child.classList.contains('uv-image-placeholder')) {
                    out.push(Object.assign({ t: 'text', text: '[' + (child.getAttribute('aria-label') || 'Image') + ']', italic: true }, style));
                    continue;
                }
                if (child.classList.contains('katex')) { out.push({ t: 'math', tex: texOf(child) }); continue; }
                if (tag === 'SVG' || tag === 'svg') continue;
                await inlines(child, inlineStyle(child, style), out);
            }
        }

        async function inlineRun(node) {
            const out = [];
            await inlines(node, {}, out);
            return trimInlines(out);
        }

        function trimInlines(list) {
            const items = list.slice();
            while (items.length && items[0].t === 'text' && !items[0].text.trim()) items.shift();
            while (items.length && items[items.length - 1].t === 'text' && !items[items.length - 1].text.trim()) items.pop();
            if (items.length && items[0].t === 'text') items[0] = Object.assign({}, items[0], { text: items[0].text.replace(/^\s+/, '') });
            const last = items.length - 1;
            if (last >= 0 && items[last].t === 'text') items[last] = Object.assign({}, items[last], { text: items[last].text.replace(/\s+$/, '') });
            return items;
        }

        function onlyImage(list) {
            return list.length === 1 && list[0].t === 'image';
        }

        async function listModel(el) {
            const items = [];
            for (const li of Array.from(el.children)) {
                if (li.tagName !== 'LI') continue;
                await tick();
                items.push({ blocks: await blocks(li) });
            }
            const start = el.tagName === 'OL' ? parseInt(el.getAttribute('start') || '1', 10) : 1;
            return { type: 'list', ordered: el.tagName === 'OL', start: Number.isFinite(start) ? start : 1, items };
        }

        async function tableModel(el) {
            const rows = [];
            for (const tr of Array.from(el.querySelectorAll('tr'))) {
                if (tr.closest('table') !== el) continue;
                await tick();
                const cells = [];
                for (const cell of Array.from(tr.children)) {
                    if (cell.tagName !== 'TD' && cell.tagName !== 'TH') continue;
                    cells.push({
                        header: cell.tagName === 'TH',
                        align: (cell.getAttribute('align') || '').toLowerCase(),
                        blocks: await blocks(cell),
                        colSpan: Math.max(1, parseInt(cell.getAttribute('colspan') || '1', 10) || 1),
                    });
                }
                if (cells.length) rows.push({ cells, header: cells.every((c) => c.header) });
            }
            return { type: 'table', rows };
        }

        async function blockOf(el, out) {
            const tag = el.tagName;
            if (/^H[1-6]$/.test(tag)) {
                out.push({ type: 'heading', level: Number(tag[1]), inlines: await inlineRun(el) });
            } else if (tag === 'P') {
                const list = await inlineRun(el);
                if (onlyImage(list)) out.push({ type: 'image', src: list[0].src, alt: list[0].alt });
                else if (list.length) out.push({ type: 'paragraph', inlines: list });
            } else if (tag === 'UL' || tag === 'OL') {
                out.push(await listModel(el));
            } else if (tag === 'TABLE') {
                out.push(await tableModel(el));
            } else if (tag === 'PRE') {
                const code = el.querySelector('code');
                const lang = ((code || el).className.match(/language-([\w-]+)/) || [])[1] || '';
                const text = (code || el).textContent.replace(/\n$/, '');
                if (text.split('\n').length > LIMITS.maxCodeLines) throw new ExportError('too-large', 'A code block has more than ' + LIMITS.maxCodeLines + ' lines.');
                out.push({ type: 'code', lang, text });
            } else if (tag === 'BLOCKQUOTE') {
                out.push({ type: 'quote', blocks: await blocks(el) });
            } else if (tag === 'HR') {
                out.push({ type: 'hr' });
            } else if (tag === 'DETAILS') {
                const summary = el.querySelector(':scope > summary');
                if (summary) out.push({ type: 'paragraph', inlines: trimInlines((await inlineRun(summary)).map((i) => (i.t === 'text' ? Object.assign({}, i, { bold: true }) : i))) });
                const rest = el.cloneNode(true);
                const dropped = rest.querySelector(':scope > summary');
                if (dropped) dropped.remove();
                (await blocks(rest)).forEach((b) => out.push(b));
            } else if (el.classList.contains('uv-math')) {
                out.push({ type: 'math', tex: texOf(el), display: true });
            } else if (tag === 'DIV' && (el.classList.contains('uv-mermaid') || el.classList.contains('uv-graphviz') || el.classList.contains('uv-plantuml'))) {
                const svg = el.querySelector('svg');
                if (svg) out.push({ type: 'diagram', svg: svg.outerHTML, label: el.querySelector('[aria-label]') ? el.querySelector('[aria-label]').getAttribute('aria-label') : 'Diagram' });
                else {
                    const code = el.querySelector('pre code');
                    if (code) out.push({ type: 'code', lang: '', text: code.textContent });
                    const note = el.querySelector('.uv-mermaid-error, .uv-unsupported');
                    if (note) out.push({ type: 'paragraph', inlines: [{ t: 'text', text: note.textContent, italic: true }] });
                }
            } else if (el.classList.contains('uv-mermaid-figure') || el.classList.contains('uv-graphviz-figure')) {
                const svg = el.querySelector('svg');
                if (svg) out.push({ type: 'diagram', svg: svg.outerHTML, label: el.getAttribute('aria-label') || 'Diagram' });
            } else {
                (await blocks(el)).forEach((b) => out.push(b));
            }
        }

        /** Reads the children of `node` as blocks; loose inline content becomes a paragraph. */
        async function blocks(node) {
            const out = [];
            let loose = [];
            const flush = () => {
                const list = trimInlines(loose);
                loose = [];
                if (!list.length) return;
                out.push(onlyImage(list) ? { type: 'image', src: list[0].src, alt: list[0].alt } : { type: 'paragraph', inlines: list });
            };
            for (const child of Array.from(node.childNodes)) {
                if (child.nodeType === 3) {
                    const text = child.nodeValue.replace(/\s+/g, ' ');
                    if (text.trim()) loose.push({ t: 'text', text });
                    else if (loose.length) loose.push({ t: 'text', text: ' ' });
                    continue;
                }
                if (child.nodeType !== 1 || isSkipped(child)) continue;
                await tick();
                const isBlock = BLOCK_TAGS.has(child.tagName) ||
                    (!child.classList.contains('uv-image-placeholder') && child.querySelector('p,ul,ol,table,pre,h1,h2,h3,h4,h5,h6,blockquote,.uv-math') !== null);
                if (isBlock) {
                    flush();
                    await blockOf(child, out);
                } else {
                    await inlines({ childNodes: [child] }, {}, loose);
                }
            }
            flush();
            return out;
        }

        const result = await blocks(rootEl);
        if (opts.onProgress) opts.onProgress(1);
        return { blocks: result, elements: total };
    }

    // ---- model to Word -------------------------------------------------------------

    const ORDERED_FORMATS = ['DECIMAL', 'LOWER_LETTER', 'LOWER_ROMAN'];
    const MONO = 'Consolas';
    const CODE_FILL = 'F6F8FA';

    /**
     * Builds a .docx from the block model.
     * @param {object} docx the vendored `docx` library (window.docx)
     * @param {{ blocks: object[] }} model from htmlToModel
     * @param {{ title?: string, rasterize?: (svg: string) => Promise<{ data: Uint8Array, width: number, height: number } | null>, onProgress?: (fraction: number) => void, language?: string }} [options]
     * @returns {Promise<Uint8Array>}
     */
    async function buildDocx(docx, model, options) {
        const opts = options || {};
        const D = docx;
        const slicer = createSlicer(opts.onProgress);
        const numbering = [];
        let listCount = 0;
        let imageBytes = 0;
        let done = 0;
        const totalBlocks = Math.max(1, model.blocks.length);

        function bulletLevels() {
            const marks = ['\u2022', '\u25E6', '\u25AA'];
            return Array.from({ length: MAX_LIST_LEVEL + 1 }, (_, level) => ({
                level, format: D.LevelFormat.BULLET, text: marks[level % 3], alignment: D.AlignmentType.LEFT,
                style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
            }));
        }
        numbering.push({ reference: 'uv-bullets', levels: bulletLevels() });

        function orderedReference(start) {
            listCount += 1;
            const reference = 'uv-ordered-' + listCount;
            numbering.push({
                reference,
                levels: Array.from({ length: MAX_LIST_LEVEL + 1 }, (_, level) => ({
                    level, format: D.LevelFormat[ORDERED_FORMATS[level % 3]], text: '%' + (level + 1) + '.', alignment: D.AlignmentType.LEFT,
                    start: level === 0 ? start : 1,
                    style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
                })),
            });
            return reference;
        }

        function runsOf(list, base) {
            const runs = [];
            for (const item of list) {
                if (item.t === 'break') { runs.push(new D.TextRun({ break: 1 })); continue; }
                if (item.t === 'math') { runs.push(new D.TextRun({ text: item.tex, italics: true, font: MONO, size: 20 })); continue; }
                if (item.t === 'image') {
                    runs.push(new D.TextRun({ text: '[' + (item.alt || 'image') + ']', italics: true }));
                    continue;
                }
                const props = {
                    text: item.text,
                    bold: item.bold || (base && base.bold) || undefined,
                    italics: item.italic || (base && base.italics) || undefined,
                    strike: item.strike || undefined,
                    superScript: item.sup || undefined,
                    subScript: item.sub || undefined,
                    underline: item.underline || item.href ? { type: D.UnderlineType.SINGLE } : undefined,
                    color: item.href ? '0563C1' : undefined,
                    highlight: item.mark ? 'yellow' : undefined,
                };
                if (item.code) {
                    props.font = MONO;
                    props.size = 20;
                    props.shading = { type: D.ShadingType.CLEAR, fill: 'EEF1F4', color: 'auto' };
                }
                const run = new D.TextRun(props);
                runs.push(item.href ? new D.ExternalHyperlink({ link: item.href, children: [run] }) : run);
            }
            return runs;
        }

        async function imageParagraph(src, alt, ctx, inlineOnly) {
            const decoded = decodeDataUri(src);
            const label = alt || 'image';
            if (!decoded) return null;
            imageBytes += decoded.bytes.length;
            if (imageBytes > LIMITS.maxImageBytes) throw new ExportError('images-too-large', 'The images add up to more than ' + Math.round(LIMITS.maxImageBytes / 1048576) + ' MB.');
            let info = imageInfo(decoded.bytes);
            let data = decoded.bytes;
            if (!info && /svg|webp/.test(decoded.mime) && opts.rasterize) {
                const text = /svg/.test(decoded.mime) ? new TextDecoder().decode(decoded.bytes) : null;
                const raster = text ? await opts.rasterize(text) : null;
                if (raster) { data = raster.data; info = { type: 'png', width: raster.width, height: raster.height }; }
            }
            if (!info) return null;
            const size = fitImage(info.width, info.height);
            const run = new D.ImageRun({ type: info.type, data, transformation: size, altText: { title: label, description: label, name: label } });
            return inlineOnly ? run : new D.Paragraph({ children: [run], alignment: D.AlignmentType.CENTER, spacing: { after: 160 }, indent: ctx.indent, border: ctx.border });
        }

        async function diagramParagraph(block, ctx) {
            const raster = opts.rasterize ? await opts.rasterize(block.svg) : null;
            if (!raster) return new D.Paragraph({ children: [new D.TextRun({ text: '[' + (block.label || 'Diagram') + ']', italics: true })] });
            const size = fitImage(raster.width, raster.height);
            const run = new D.ImageRun({ type: 'png', data: raster.data, transformation: size, altText: { title: block.label, description: block.label, name: block.label } });
            return new D.Paragraph({ children: [run], alignment: D.AlignmentType.CENTER, spacing: { after: 160 }, indent: ctx.indent, border: ctx.border });
        }

        /** Paragraph options shared by every block inside a quote or a list item. */
        function paragraphBase(ctx, extra) {
            return Object.assign({ indent: ctx.indent, border: ctx.border, spacing: { after: 120 } }, extra);
        }

        function quoteContext(ctx) {
            const left = ((ctx.indent && ctx.indent.left) || 0) + 480;
            return Object.assign({}, ctx, {
                indent: { left },
                border: { left: { style: D.BorderStyle.SINGLE, size: 18, color: '9AA4AF', space: 8 } },
            });
        }

        async function convertInlines(list, ctx, extra) {
            const out = [];
            const run = [];
            for (const item of list) {
                if (item.t === 'image') {
                    if (run.length) { out.push(...runsOf(run.splice(0))); }
                    const image = await imageParagraph(item.src, item.alt, ctx, true);
                    out.push(image || new D.TextRun({ text: '[' + (item.alt || 'image') + ']', italics: true }));
                } else {
                    run.push(item);
                }
            }
            if (run.length) out.push(...runsOf(run));
            return new D.Paragraph(Object.assign(paragraphBase(ctx, extra), { children: out }));
        }

        async function convertBlock(block, ctx) {
            if (slicer.due()) await slicer.yield(done / totalBlocks);
            switch (block.type) {
                case 'heading':
                    return [await convertInlines(block.inlines, ctx, { heading: D.HeadingLevel['HEADING_' + Math.min(6, block.level)], spacing: { before: 240, after: 120 }, keepNext: true })];
                case 'paragraph':
                    return [await convertInlines(block.inlines, ctx)];
                case 'image': {
                    const image = await imageParagraph(block.src, block.alt, ctx, false);
                    return [image || new D.Paragraph(paragraphBase(ctx, { children: [new D.TextRun({ text: '[' + (block.alt || 'image') + ']', italics: true })] }))];
                }
                case 'hr':
                    return [new D.Paragraph({ border: { bottom: { style: D.BorderStyle.SINGLE, size: 6, color: 'AAAAAA', space: 1 } }, spacing: { before: 120, after: 120 } })];
                case 'math':
                    return [new D.Paragraph(paragraphBase(ctx, { alignment: D.AlignmentType.CENTER, children: [new D.TextRun({ text: block.tex, italics: true, font: MONO, size: 22 })] }))];
                case 'diagram':
                    return [await diagramParagraph(block, ctx)];
                case 'code':
                    return block.text.split('\n').map((line, index, all) => new D.Paragraph({
                        children: [new D.TextRun({ text: line.replace(/\t/g, '    '), font: MONO, size: 19 })],
                        shading: { type: D.ShadingType.CLEAR, fill: CODE_FILL, color: 'auto' },
                        spacing: { before: 0, after: index === all.length - 1 ? 160 : 0, line: 252 },
                        indent: ctx.indent,
                        keepLines: true,
                        keepNext: index < all.length - 1 && all.length <= 40,
                    }));
                case 'quote': {
                    const inner = quoteContext(ctx);
                    const out = [];
                    for (const child of block.blocks) out.push(...await convertBlock(child, inner));
                    return out;
                }
                case 'list':
                    return convertList(block, ctx);
                case 'table':
                    return [await convertTable(block)];
                default:
                    return [];
            }
        }

        async function convertList(list, ctx) {
            const level = Math.min(MAX_LIST_LEVEL, ctx.listLevel === undefined ? 0 : ctx.listLevel + 1);
            const reference = list.ordered ? orderedReference(list.start) : 'uv-bullets';
            const out = [];
            for (const item of list.items) {
                let first = true;
                for (const child of item.blocks) {
                    if (child.type === 'list') {
                        out.push(...await convertList(child, Object.assign({}, ctx, { listLevel: level })));
                    } else if (child.type === 'paragraph' && first) {
                        out.push(await convertInlines(child.inlines, ctx, { numbering: { reference, level }, spacing: { after: 60 } }));
                        first = false;
                    } else {
                        const inner = Object.assign({}, ctx, { indent: { left: 720 * (level + 1) } });
                        if (first && child.type !== 'paragraph') {
                            out.push(new D.Paragraph({ numbering: { reference, level }, children: [], spacing: { after: 0 } }));
                            first = false;
                        }
                        out.push(...await convertBlock(child, inner));
                    }
                }
                if (first) out.push(new D.Paragraph({ numbering: { reference, level }, children: [] }));
            }
            return out;
        }

        const ALIGN = { left: 'LEFT', center: 'CENTER', right: 'RIGHT' };

        async function convertTable(table) {
            const rows = [];
            const columns = Math.max(1, ...table.rows.map((row) => row.cells.reduce((sum, c) => sum + c.colSpan, 0)));
            for (const row of table.rows) {
                const cells = [];
                for (const cell of row.cells) {
                    const children = [];
                    const inner = { indent: undefined, border: undefined };
                    for (const child of cell.blocks) {
                        const made = await convertBlock(child, inner);
                        made.forEach((p) => children.push(p));
                    }
                    if (!children.length) children.push(new D.Paragraph({ children: [] }));
                    if (cell.align && ALIGN[cell.align]) {
                        // Alignment belongs on the paragraphs; rebuild the simple ones with it.
                        for (let i = 0; i < children.length; i++) {
                            if (children[i] instanceof D.Paragraph && cell.blocks[i] && cell.blocks[i].type === 'paragraph') {
                                children[i] = await convertInlines(cell.blocks[i].inlines, inner, { alignment: D.AlignmentType[ALIGN[cell.align]], spacing: { after: 0 } });
                            }
                        }
                    }
                    cells.push(new D.TableCell({
                        children,
                        columnSpan: cell.colSpan > 1 ? cell.colSpan : undefined,
                        shading: cell.header ? { type: D.ShadingType.CLEAR, fill: 'EEF1F4', color: 'auto' } : undefined,
                        margins: { top: 60, bottom: 60, left: 100, right: 100 },
                        width: { size: Math.floor(100 * cell.colSpan / columns), type: D.WidthType.PERCENTAGE },
                    }));
                }
                rows.push(new D.TableRow({ children: cells, tableHeader: row.header, cantSplit: true }));
            }
            return new D.Table({ rows, width: { size: 100, type: D.WidthType.PERCENTAGE } });
        }

        const children = [];
        for (const block of model.blocks) {
            const made = await convertBlock(block, {});
            made.forEach((c) => children.push(c));
            done += 1;
            if (children[children.length - 1] instanceof D.Table) children.push(new D.Paragraph({ children: [], spacing: { after: 120 } }));
        }
        if (!children.length) children.push(new D.Paragraph({ children: [] }));

        const document = new D.Document({
            creator: 'Ultimate Viewer',
            title: opts.title || 'Document',
            styles: { default: { document: { run: { font: 'Calibri', size: 22 } } } },
            numbering: { config: numbering },
            sections: [{ properties: { page: { margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } }, children }],
        });
        if (opts.onProgress) opts.onProgress(0.95);
        const buffer = await D.Packer.toArrayBuffer(document);
        return new Uint8Array(buffer);
    }

    return {
        LIMITS, ExportError, createSlicer, pause, escapeHtml, safeFileName,
        decodeDataUri, imageInfo, svgDimensions, normalizeSvg, fitImage,
        exportCss, sanitizeExport, buildHtmlDocument, fixAnchorLinks,
        keepHeadingsWithNext, srgbToRgb, flattenColors, pdfOptions, htmlToModel, buildDocx,
    };
});
