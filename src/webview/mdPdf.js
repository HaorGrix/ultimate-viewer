/* global performance */
/* Markdown to PDF, one page at a time.
 *
 * html2pdf draws a whole document on one canvas and Chromium caps a canvas at 32,767 pixels, which limited exports to
 * about 28 pages. This module avoids the single canvas:
 *   1. The document is laid out once, at the width of a page's text area, and each top-level block is measured.
 *   2. planPages() (pure, unit tested) decides which blocks, or which rows, list items or code lines of a block that
 *      is taller than a page, go on which page. Headings stay with the block after them, a table row, a code line
 *      and an image are never cut where a page break can avoid it.
 *   3. composePdf() builds a small DOM for ONE page, rasterises it with the browser's own layout (pageRaster.js; html2canvas
 *      only as a fallback), adds it to a jsPDF document as a JPEG page and
 *      releases the canvas before the next page starts. Memory therefore holds one canvas plus the JPEG bytes
 *      already written, not the whole document.
 * Work cap: LIMITS. Text is not selectable (pages are pictures, as before): selectable text would need an invisible
 * text layer, and jsPDF's built-in fonts cannot draw Bengali or most non-Latin scripts, so the layer would be wrong
 * for exactly the documents that need it.
 * Classic script (window.UVMdPdf) and CommonJS for the Node tests. Needs window.UVPageRaster and window.html2pdf only in composePdf(). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVMdPdf = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** Work budgets. Beyond either the export stops with a message that says which limit was reached. */
    const LIMITS = {
        /** Pages in one PDF. */
        maxPages: 2000,
        /** Bytes of page images held while the PDF is built (the output is a little larger). */
        maxOutputBytes: 150 * 1024 * 1024,
        /** Elements in the rendered document. */
        maxElements: 250000,
    };
    const MIN_UNITS = 2;
    const MIN_CLIP_PX = 96;
    const MAX_KEEP_CHAIN = 4;
    /** Picture and diagram height limit, so one never needs cutting across two pages. */
    const MEDIA_MARGIN_PX = 24;

    const PAPER = {
        a4: { widthMm: 210, heightMm: 297, jsPdfFormat: 'a4' },
        letter: { widthMm: 215.9, heightMm: 279.4, jsPdfFormat: 'letter' },
    };
    const MARGIN_MM = { top: 14, bottom: 14, side: 12 };

    class PdfPlanError extends Error {
        /** @param {'too-many-pages' | 'too-big'} code */
        constructor(code, message, detail) {
            super(message);
            this.name = 'PdfPlanError';
            this.code = code;
            this.detail = detail || {};
        }
    }

    const mmToPx = (mm) => Math.round((mm * 96) / 25.4);

    /** Letter in the places that use it, A4 everywhere else. */
    function paperForLanguage(language) {
        return /^(?:en-(?:US|CA|PH)|es-(?:MX|US)|fil|tl)\b/i.test(String(language || '')) ? 'letter' : 'a4';
    }

    /** Page and text-area sizes in CSS pixels for a paper name. */
    function pageGeometry(paper) {
        const spec = PAPER[paper] || PAPER.a4;
        const pageWidthPx = mmToPx(spec.widthMm);
        const pageHeightPx = mmToPx(spec.heightMm);
        const sidePx = mmToPx(MARGIN_MM.side);
        const topPx = mmToPx(MARGIN_MM.top);
        const bottomPx = mmToPx(MARGIN_MM.bottom);
        return {
            paper: PAPER[paper] ? paper : 'a4', widthMm: spec.widthMm, heightMm: spec.heightMm, jsPdfFormat: spec.jsPdfFormat,
            pageWidthPx, pageHeightPx, sidePx, topPx, bottomPx,
            contentWidthPx: pageWidthPx - 2 * sidePx,
            contentHeightPx: pageHeightPx - topPx - bottomPx - 2,
        };
    }

    /** Raster scale and JPEG quality for a document of this many pages, so the output stays inside the byte cap. */
    function renderSettings(pageCount) {
        if (pageCount <= 30) return { scale: 3, quality: 0.92 };
        if (pageCount <= 100) return { scale: 2.5, quality: 0.9 };
        if (pageCount <= 300) return { scale: 2, quality: 0.85 };
        if (pageCount <= 800) return { scale: 1.5, quality: 0.8 };
        return { scale: 1.25, quality: 0.75 };
    }

    /**
     * Splits blocks into pages.
     * @param {{
     *   height: number, keep?: boolean,
     *   count?: number, chunkHeight?: (from: number, to: number) => number
     * }[]} blocks Outer heights in pixels, in document order. `keep` means "stay on the page of the next block".
     *   A block taller than a page may give `count` units (table rows, list items, code lines) and `chunkHeight`,
     *   the height of units from..to with whatever must repeat (a table header); otherwise it is cut by height.
     * @param {number} pageHeight height of the text area in pixels
     * @param {{ maxPages?: number }} [options]
     * @returns {({ index: number, from?: number, to?: number, clipTop?: number, clipHeight?: number })[][]}
     *   one list of pieces per page: a whole block, a unit range, or a height range
     * @throws {PdfPlanError} code 'too-many-pages' when the plan would pass the page cap
     */
    function planPages(blocks, pageHeight, options) {
        const maxPages = (options && options.maxPages) || LIMITS.maxPages;
        const H = Math.floor(pageHeight);
        if (!(H >= 100)) throw new RangeError('The page is too short to lay out.');
        const pages = [[]];
        let used = 0;
        const current = () => pages[pages.length - 1];

        function newPage() {
            if (current().length === 0) { used = 0; return; }
            if (pages.length >= maxPages) throw new PdfPlanError('too-many-pages', 'The document needs more than ' + maxPages + ' pages.', { maxPages });
            pages.push([]);
            used = 0;
        }
        const units = (block) => (block.count > 1 && typeof block.chunkHeight === 'function' ? block.count : 0);
        /** Height the start of a block needs before it may begin on a page. */
        function lead(block) {
            if (block.height <= H) return block.height;
            if (units(block)) return block.chunkHeight(0, Math.min(block.count, MIN_UNITS));
            return Math.min(block.height, MIN_CLIP_PX);
        }

        for (let i = 0; i < blocks.length; i++) {
            const block = blocks[i];
            let need = lead(block);
            for (let hops = 0, at = i, tail = block; tail.keep && at + 1 < blocks.length && hops < MAX_KEEP_CHAIN; hops++) {
                at += 1;
                tail = blocks[at];
                need += lead(tail);
            }
            if (used > 0 && used + need > H) newPage();

            if (block.height <= H - used) {
                current().push({ index: i });
                used += block.height;
                continue;
            }
            if (units(block)) {
                let from = 0;
                while (from < block.count) {
                    const room = H - used;
                    let to = from + 1;
                    while (to < block.count && block.chunkHeight(from, to + 1) <= room) to++;
                    const firstFits = block.chunkHeight(from, from + 1) <= room;
                    const minTo = Math.min(block.count, from + MIN_UNITS);
                    if ((!firstFits || (to < block.count && to < minTo)) && used > 0) { newPage(); continue; }
                    // Do not leave a lone unit on the last page of the block.
                    if (to < block.count && block.count - to < MIN_UNITS && to - from > MIN_UNITS) to = block.count - MIN_UNITS;
                    current().push({ index: i, from, to });
                    used += block.chunkHeight(from, to);
                    from = to;
                    if (from < block.count) newPage();
                }
                continue;
            }
            let y = 0;
            while (y < block.height) {
                const room = H - used;
                const left = block.height - y;
                if (room < Math.min(left, MIN_CLIP_PX) && used > 0) { newPage(); continue; }
                const take = Math.max(1, Math.min(left, room));
                current().push({ index: i, clipTop: y, clipHeight: take });
                y += take;
                used += take;
                if (y < block.height) newPage();
            }
        }
        if (pages.length > 1 && pages[pages.length - 1].length === 0) pages.pop();
        return pages;
    }

    /** Running total of image bytes against the output cap. */
    function addOutputBytes(total, added) {
        const next = total + added;
        if (next > LIMITS.maxOutputBytes) {
            throw new PdfPlanError('too-big', 'The PDF would be larger than ' + Math.round(LIMITS.maxOutputBytes / 1048576) + ' MB.', { maxOutputBytes: LIMITS.maxOutputBytes });
        }
        return next;
    }

    // ---- Document properties ------------------------------------------------

    // eslint-disable-next-line no-control-regex
    const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g;

    function cleanText(value, max) {
        const joined = Array.isArray(value) ? value.join(', ') : String(value == null ? '' : value);
        return joined.replace(CONTROL, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
    }

    /**
     * Title and author for the exported files. They come from the front matter when it has a `title` and `author`,
     * and only ever as plain text (the outputs escape them; control characters and long values are cut here).
     * @param {Object<string, string | string[]> | null} data parsed front matter
     * @param {string} fallbackTitle the file name without its extension
     * @returns {{ title: string, author: string }}
     */
    function documentMeta(data, fallbackTitle) {
        const fromData = (key) => (data && Object.prototype.hasOwnProperty.call(data, key) ? cleanText(data[key], 200) : '');
        return { title: fromData('title') || cleanText(fallbackTitle, 200) || 'Document', author: fromData('author') };
    }

    // ---- Measuring (browser only) -------------------------------------------

    const HEADING = /^H[1-6]$/;

    function cssPx(value) {
        const n = parseFloat(value);
        return Number.isFinite(n) ? n : 0;
    }

    function prefixSums(values) {
        const sums = [0];
        for (const v of values) sums.push(sums[sums.length - 1] + v);
        return sums;
    }

    /** Units of a block taller than a page: table rows, list items or visual code lines, or null when it must be cut by height. */
    function unitsFor(el, height) {
        const view = el.ownerDocument.defaultView;
        if (el.tagName === 'TABLE') {
            const rows = Array.from(el.tBodies).flatMap((body) => Array.from(body.rows));
            if (rows.length < 2) return null;
            const sums = prefixSums(rows.map((row) => row.getBoundingClientRect().height));
            const overhead = Math.max(0, height - sums[rows.length]);
            return { kind: 'rows', count: rows.length, chunkHeight: (a, b) => overhead + sums[b] - sums[a] };
        }
        if (el.tagName === 'UL' || el.tagName === 'OL') {
            const items = Array.from(el.children).filter((child) => child.tagName === 'LI');
            if (items.length < 2) return null;
            const tops = items.map((item) => item.getBoundingClientRect().top);
            const bottom = el.getBoundingClientRect().top + height;
            const heights = items.map((_, i) => (i + 1 < items.length ? tops[i + 1] : bottom - cssPx(view.getComputedStyle(el).marginBottom)) - tops[i]);
            const sums = prefixSums(heights);
            const overhead = Math.max(0, height - sums[items.length]);
            return { kind: 'items', count: items.length, chunkHeight: (a, b) => overhead + sums[b] - sums[a] };
        }
        if (el.tagName === 'PRE') {
            const style = view.getComputedStyle(el);
            let lineHeight = cssPx(style.lineHeight);
            if (!lineHeight) lineHeight = cssPx(style.fontSize) * 1.2;
            const topExtra = cssPx(style.borderTopWidth) + cssPx(style.paddingTop);
            const bottomExtra = cssPx(style.borderBottomWidth) + cssPx(style.paddingBottom);
            const text = (height - topExtra - bottomExtra - cssPx(style.marginBottom)) / lineHeight;
            const count = Math.round(text);
            if (count < 2 || Math.abs(text - count) > 0.25) return null;
            return { kind: 'lines', count, lineHeight, topExtra, chunkHeight: (a, b) => (b - a) * lineHeight + (a === 0 ? topExtra : 0) + (b === count ? height - topExtra - count * lineHeight : 0) };
        }
        return null;
    }

    /**
     * Measures the top-level blocks of a laid-out document.
     * @param {HTMLElement} content the element whose children are the blocks, attached to the page and at text-area width
     * @param {number} pageHeight height of the text area in pixels
     * @returns {{ el: Element, height: number, keep: boolean, count?: number, chunkHeight?: Function, kind?: string, lineHeight?: number, topExtra?: number }[]}
     */
    function measureBlocks(content, pageHeight) {
        const view = content.ownerDocument.defaultView;
        const kids = Array.from(content.children);
        const rects = kids.map((kid) => kid.getBoundingClientRect());
        return kids.map((el, i) => {
            const marginBottom = cssPx(view.getComputedStyle(el).marginBottom);
            const height = Math.max(0, i + 1 < kids.length ? rects[i + 1].top - rects[i].top : rects[i].height + marginBottom);
            const block = { el, height: Math.max(height, rects[i].height), keep: HEADING.test(el.tagName) && i + 1 < kids.length };
            if (block.height > pageHeight) {
                const split = unitsFor(el, block.height);
                if (split) Object.assign(block, split);
            }
            return block;
        });
    }

    // ---- Building one page (browser only) -----------------------------------

    /** CSS that keeps pictures and diagrams inside one page, on top of the shared export styles. */
    function pageCss(scope, geometry) {
        const max = Math.max(200, geometry.contentHeightPx - MEDIA_MARGIN_PX);
        return scope + ' img{max-height:' + max + 'px;object-fit:contain;}' +
            scope + ' .uv-mermaid-figure svg,' + scope + ' .uv-graphviz-figure svg{max-height:' + max + 'px;}' +
            scope + ' pre{overflow:visible;}' + scope + ' table{overflow:visible;}';
    }

    function clipBox(doc, node, top, height) {
        const box = doc.createElement('div');
        box.style.cssText = 'height:' + Math.max(1, Math.round(height)) + 'px;overflow:hidden;position:relative;';
        node.style.marginTop = '-' + Math.round(top) + 'px';
        node.style.marginBottom = '0';
        box.appendChild(node);
        return box;
    }

    /** The DOM for one piece of a block. */
    function pieceNode(doc, block, piece) {
        const el = block.el;
        if (typeof piece.from === 'number') {
            if (block.kind === 'lines') {
                const first = piece.from === 0;
                const top = first ? 0 : block.topExtra + piece.from * block.lineHeight;
                return clipBox(doc, el.cloneNode(true), top, block.chunkHeight(piece.from, piece.to));
            }
            const copy = el.cloneNode(false);
            if (block.kind === 'rows') {
                Array.from(el.children).forEach((child) => {
                    if (child.tagName === 'COLGROUP' || child.tagName === 'CAPTION' || child.tagName === 'THEAD') copy.appendChild(child.cloneNode(true));
                });
                const body = doc.createElement('tbody');
                const rows = Array.from(el.tBodies).flatMap((b) => Array.from(b.rows));
                rows.slice(piece.from, piece.to).forEach((row) => body.appendChild(row.cloneNode(true)));
                copy.appendChild(body);
            } else {
                const items = Array.from(el.children).filter((child) => child.tagName === 'LI');
                if (el.tagName === 'OL') copy.setAttribute('start', String((Number.isFinite(el.start) ? el.start : 1) + piece.from));
                items.slice(piece.from, piece.to).forEach((item) => copy.appendChild(item.cloneNode(true)));
            }
            return copy;
        }
        if (typeof piece.clipTop === 'number') return clipBox(doc, el.cloneNode(true), piece.clipTop, piece.clipHeight);
        return el.cloneNode(true);
    }

    function buildSlice(doc, geometry, css, blocks, pieces) {
        const slice = doc.createElement('div');
        slice.className = 'uv-export uv-pdf-root';
        slice.style.cssText = 'box-sizing:border-box;position:relative;overflow:hidden;background:#fff;margin:0;width:' + geometry.pageWidthPx + 'px;height:' + geometry.pageHeightPx +
            'px;padding:' + geometry.topPx + 'px ' + geometry.sidePx + 'px ' + geometry.bottomPx + 'px;';
        const style = doc.createElement('style');
        style.textContent = css;
        const flow = doc.createElement('div');
        flow.style.cssText = 'display:flow-root;width:' + geometry.contentWidthPx + 'px;';
        pieces.forEach((piece) => flow.appendChild(pieceNode(doc, blocks[piece.index], piece)));
        if (flow.firstElementChild) flow.firstElementChild.style.marginTop = '0';
        slice.append(style, flow);
        return slice;
    }

    // ---- Composing (browser only) --------------------------------------------

    const pause = () => new Promise((resolve) => setTimeout(resolve, 0));

    /** Memory and timing facts for the last export, read by tests and the support log. */
    const stats = { pages: 0, scale: 0, bytes: 0, peakHeapBytes: 0, ms: 0 };

    function sampleHeap() {
        const memory = typeof performance !== 'undefined' ? performance.memory : null;
        if (memory && memory.usedJSHeapSize > stats.peakHeapBytes) stats.peakHeapBytes = memory.usedJSHeapSize;
    }

    /** The canvas as JPEG bytes (no base64 copy, which would triple the memory held per page). */
    function canvasToJpeg(canvas, quality) {
        return new Promise((resolve, reject) => {
            canvas.toBlob((blob) => {
                if (!blob) { reject(new Error('The page could not be encoded.')); return; }
                blob.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer)), reject);
            }, 'image/jpeg', quality);
        });
    }

    /** A jsPDF document with no pages, taken from html2pdf's worker (the bundle keeps jsPDF private). */
    async function createPdf(win, geometry) {
        const seed = win.document.createElement('div');
        seed.textContent = ' ';
        const pdf = await win.html2pdf().set({ margin: 0, jsPDF: { unit: 'mm', format: geometry.jsPdfFormat, orientation: 'portrait', compress: true } }).from(seed).toPdf().get('pdf');
        pdf.deletePage(1);
        return pdf;
    }

    /**
     * Lays out the page content, plans the pages and writes the PDF.
     * @param {{
     *   win: Window, content: HTMLElement, css: string, paper: string,
     *   title: string, author: string,
     *   onProgress?: (state: { phase: 'layout' | 'page', page?: number, pages?: number }) => void,
     *   isCancelled?: () => boolean, makeError: (code: string, message: string) => Error
     * }} opts `content` holds the final (sanitised) document blocks; it is moved into a measuring host and removed again
     * @returns {Promise<Uint8Array>}
     */
    /** The page raster is another script's global. A window whose files were updated under it may lack it: say so plainly. */
    function needRaster(win) {
        if (win.UVPageRaster) return;
        if (win.UVSkew) win.UVSkew.need(win, ['UVPageRaster']);
        throw new Error('The page drawing script is missing.');
    }

    async function composePdf(opts) {
        const win = opts.win;
        const doc = win.document;
        needRaster(win);
        const geometry = pageGeometry(opts.paper);
        const css = opts.css + '\n' + pageCss('.uv-pdf-root', geometry);
        const started = performance.now();
        Object.assign(stats, { pages: 0, scale: 0, bytes: 0, peakHeapBytes: 0, ms: 0 });
        const cancelled = () => { if (opts.isCancelled && opts.isCancelled()) throw opts.makeError('cancelled', 'Export cancelled.'); };
        const progress = opts.onProgress || (() => {});

        if (opts.content.querySelectorAll('*').length > LIMITS.maxElements) throw opts.makeError('too-large', 'The document has too many elements for PDF export.');
        progress({ phase: 'layout' });
        const host = doc.createElement('div');
        host.className = 'uv-export uv-pdf-root';
        host.setAttribute('aria-hidden', 'true');
        host.style.cssText = 'position:absolute;left:-100000px;top:0;padding:0;margin:0;width:' + geometry.contentWidthPx + 'px;';
        const style = doc.createElement('style');
        style.textContent = css;
        const flow = doc.createElement('div');
        flow.style.cssText = 'display:flow-root;';
        flow.appendChild(opts.content);
        host.append(style, flow);
        doc.body.appendChild(host);
        let blocks;
        let plan;
        try {
            cancelled();
            blocks = measureBlocks(opts.content, geometry.contentHeightPx);
            // The measuring host (and its large layout) is released before any page is drawn.
            plan = planPages(blocks, geometry.contentHeightPx);
        } catch (error) {
            host.remove();
            if (error instanceof PdfPlanError) throw opts.makeError(error.code, error.message);
            throw error;
        }
        // Blocks now live only in memory: the laid-out copy must not stay in the document while pages are drawn.
        host.remove();
        cancelled();

        const settings = renderSettings(plan.length);
        stats.scale = settings.scale;
        const pdf = await createPdf(win, geometry);
        pdf.setProperties({ title: opts.title, author: opts.author, creator: 'Ultimate Viewer' });
        const staging = doc.createElement('div');
        staging.setAttribute('aria-hidden', 'true');
        staging.style.cssText = 'position:fixed;left:-100000px;top:0;width:' + geometry.pageWidthPx + 'px;pointer-events:none;';
        doc.body.appendChild(staging);
        let total = 0;
        try {
            for (let n = 0; n < plan.length; n++) {
                cancelled();
                progress({ phase: 'page', page: n + 1, pages: plan.length });
                const slice = buildSlice(doc, geometry, css, blocks, plan[n]);
                staging.appendChild(slice);
                let canvas = null;
                let image;
                try {
                    canvas = await win.UVPageRaster.drawPage(win, slice, { width: geometry.pageWidthPx, height: geometry.pageHeightPx, scale: settings.scale });
                    image = await canvasToJpeg(canvas, settings.quality);
                } finally {
                    if (canvas) { canvas.width = 0; canvas.height = 0; }
                    slice.remove();
                }
                total = addOutputBytes(total, image.length);
                pdf.addPage();
                pdf.addImage(image, 'JPEG', 0, 0, geometry.widthMm, geometry.heightMm, 'page' + n, 'FAST');
                image = null;
                sampleHeap();
                await pause();
            }
        } catch (error) {
            if (error instanceof PdfPlanError) throw opts.makeError(error.code, error.message);
            throw error;
        } finally {
            staging.remove();
        }
        cancelled();
        const buffer = pdf.output('arraybuffer');
        stats.pages = plan.length;
        stats.bytes = buffer.byteLength;
        stats.ms = Math.round(performance.now() - started);
        sampleHeap();
        return new Uint8Array(buffer);
    }

    return {
        LIMITS, PdfPlanError, pageGeometry, paperForLanguage, renderSettings, planPages, addOutputBytes,
        documentMeta, measureBlocks, pageCss, composePdf, stats,
    };
});
