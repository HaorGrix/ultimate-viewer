/* Pure rules for converting pictures and PDF pages to image files: which targets a source offers, the pixel and page
 * caps, header-only size reading (so a huge picture is refused before it is decoded), SVG sizing, the page range
 * parser, scale math and the loss notes. No DOM and no codecs; convertMedia.js does the drawing and encoding.
 * Classic script (window.UVConvertMediaCore) and CommonJS for Node tests. Every input is hostile: sizes are read from
 * bounded headers and every number is range checked. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVConvertMediaCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** Most pixels (width x height) read or drawn in one conversion. */
    const MAX_PIXELS = 50 * 1000 * 1000;
    /** Longest side of any canvas the conversion draws; browsers refuse far less than this on some devices. */
    const MAX_SIDE = 16384;
    /** Most pages saved in one run. */
    const MAX_PDF_PAGES = 200;
    /** Most bytes of image data collected in one zip. */
    const MAX_TOTAL_BYTES = 200 * 1024 * 1024;
    const SCALES = Object.freeze([1, 2, 3]);

    const IMAGE_SOURCES = Object.freeze(['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif', 'tga', 'ppm', 'pgm', 'pnm', 'svg', 'svgz', 'ico', 'cur']);
    const TARGETS = Object.freeze({
        png: { format: 'png', mime: 'image/png', ext: 'png', label: 'PNG', lossy: false },
        jpg: { format: 'jpg', mime: 'image/jpeg', ext: 'jpg', label: 'JPEG', lossy: true },
        webp: { format: 'webp', mime: 'image/webp', ext: 'webp', label: 'WebP', lossy: true },
    });
    const VECTOR = Object.freeze(['svg', 'svgz']);
    const ICONS = Object.freeze(['ico', 'cur']);

    const lower = (ext) => String(ext || '').toLowerCase();
    const isImageSource = (ext) => IMAGE_SOURCES.includes(lower(ext));
    const isVector = (ext) => VECTOR.includes(lower(ext));

    /** Targets offered for a picture extension, never the format it already is. */
    function imageTargets(ext) {
        const e = lower(ext);
        if (!isImageSource(e)) return [];
        const same = e === 'jpeg' ? 'jpg' : e;
        return Object.values(TARGETS).filter((target) => target.format !== same);
    }

    /** Checks a pixel size against the caps. Returns { ok: true } or { ok: false, error }. */
    function checkPixels(width, height) {
        if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) return { ok: false, error: 'The picture has no usable size.' };
        if (width > MAX_SIDE || height > MAX_SIDE) return { ok: false, error: `The picture is ${width} x ${height} pixels. The longest side may be at most ${MAX_SIDE}.` };
        if (width * height > MAX_PIXELS) return { ok: false, error: `The picture is ${width} x ${height} pixels. At most ${MAX_PIXELS / 1e6} megapixels are converted.` };
        return { ok: true };
    }

    // ---- sizes read from headers, before anything is decoded ----------------------------------------------------------

    /** Width and height of a PNG, JPEG, GIF, BMP or WebP from the header, or null when it is not one of them or is cut off. */
    function headerSize(bytes) {
        if (!bytes || bytes.length < 12) return null;
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const tag = (at, text) => { for (let i = 0; i < text.length; i++) if (bytes[at + i] !== text.charCodeAt(i)) return false; return true; };
        if (bytes[0] === 0x89 && tag(1, 'PNG') && bytes.length >= 24 && tag(12, 'IHDR')) return { width: view.getUint32(16), height: view.getUint32(20) };
        if (tag(0, 'GIF8') && bytes.length >= 10) return { width: view.getUint16(6, true), height: view.getUint16(8, true) };
        if (tag(0, 'BM') && bytes.length >= 26) {
            const dib = view.getUint32(14, true);
            if (dib === 12) return { width: view.getUint16(18, true), height: view.getUint16(20, true) };
            if (dib >= 40) return { width: Math.abs(view.getInt32(18, true)), height: Math.abs(view.getInt32(22, true)) };
            return null;
        }
        if (bytes[0] === 0xff && bytes[1] === 0xd8) {
            let at = 2;
            for (let guard = 0; guard < 4096 && at + 4 <= bytes.length; guard++) {
                if (bytes[at] !== 0xff) return null;
                const marker = bytes[at + 1];
                if (marker === 0xff) { at++; continue; }
                if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { at += 2; continue; }
                const length = view.getUint16(at + 2);
                if (length < 2) return null;
                if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
                    return at + 9 <= bytes.length ? { width: view.getUint16(at + 7), height: view.getUint16(at + 5) } : null;
                }
                at += 2 + length;
            }
            return null;
        }
        if (tag(0, 'RIFF') && tag(8, 'WEBP') && bytes.length >= 30) {
            if (tag(12, 'VP8X')) return { width: 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16)), height: 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16)) };
            if (tag(12, 'VP8L') && bytes[20] === 0x2f) {
                const bits = view.getUint32(21, true);
                return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
            }
            if (tag(12, 'VP8 ')) return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
        }
        return null;
    }

    /** Refuses a picture that is too large, from its header alone. Unknown headers pass; the decoded size is checked again. */
    function checkBytes(bytes) {
        const size = headerSize(bytes);
        return size ? checkPixels(size.width, size.height) : { ok: true };
    }

    // ---- SVG size ----------------------------------------------------------------------------------------------------------

    function lengthPx(value) {
        const match = /^\s*([0-9]*\.?[0-9]+)\s*(px|pt|pc|mm|cm|in)?\s*$/i.exec(String(value || ''));
        if (!match) return null;
        const factor = { px: 1, pt: 96 / 72, pc: 16, mm: 96 / 25.4, cm: 96 / 2.54, in: 96 }[(match[2] || 'px').toLowerCase()];
        const px = Number(match[1]) * factor;
        return px > 0 && Number.isFinite(px) ? px : null;
    }

    /** The natural size of an SVG from width and height, else its viewBox, else 300 x 150 (the browser default). */
    function svgSize(text) {
        const open = /<svg\b[^>]*>/i.exec(String(text).slice(0, 65536));
        const tagText = open ? open[0] : '';
        const attr = (name) => { const m = new RegExp('\\s' + name + '\\s*=\\s*("([^"]*)"|\'([^\']*)\')', 'i').exec(tagText); return m ? (m[2] !== undefined ? m[2] : m[3]) : null; };
        let width = lengthPx(attr('width'));
        let height = lengthPx(attr('height'));
        const box = (attr('viewBox') || '').trim().split(/[\s,]+/).map(Number);
        if (box.length === 4 && box.every(Number.isFinite) && box[2] > 0 && box[3] > 0) {
            if (!width && !height) { width = box[2]; height = box[3]; } else if (!width) width = height * box[2] / box[3];
            else if (!height) height = width * box[3] / box[2];
        }
        return { width: Math.max(1, Math.round(width || 300)), height: Math.max(1, Math.round(height || 150)) };
    }

    /** The output size when the person picks a width: height follows the natural proportions. */
    function sizeForWidth(natural, width) {
        const w = Math.round(Number(width));
        if (!Number.isFinite(w) || w < 1) return null;
        return { width: w, height: Math.max(1, Math.round(w * natural.height / natural.width)) };
    }

    // ---- PDF pages -----------------------------------------------------------------------------------------------------------

    /** Pixel size of a page drawn at a scale. Page sizes are in points at scale 1. */
    function pageSizeAt(size, scale) {
        return { width: Math.max(1, Math.ceil(size.width * scale)), height: Math.max(1, Math.ceil(size.height * scale)) };
    }

    function checkScale(scale) {
        return SCALES.includes(scale);
    }

    /** Parses "1-3, 5, 8-" into ascending unique page numbers. Empty text means every page. Returns { ok, pages } or { ok: false, error }. */
    function parseRange(text, pageCount) {
        if (!Number.isInteger(pageCount) || pageCount < 1) return { ok: false, error: 'The document has no pages.' };
        const source = String(text || '').trim();
        if (source === '') return { ok: true, pages: Array.from({ length: pageCount }, (_, i) => i + 1) };
        if (source.length > 200) return { ok: false, error: 'The page range is too long.' };
        const wanted = new Set();
        for (const part of source.split(',')) {
            const m = /^\s*(\d+)?\s*(-)?\s*(\d+)?\s*$/.exec(part);
            if (!m || (m[1] === undefined && m[3] === undefined)) return { ok: false, error: `"${part.trim()}" is not a page or a range such as 2-5.` };
            const from = m[1] === undefined ? 1 : Number(m[1]);
            const to = m[2] ? (m[3] === undefined ? pageCount : Number(m[3])) : from;
            if (from < 1 || to < 1 || from > pageCount || to > pageCount) return { ok: false, error: `Pages must be between 1 and ${pageCount}.` };
            if (to < from) return { ok: false, error: `"${part.trim()}" counts backwards.` };
            for (let n = from; n <= to; n++) wanted.add(n);
        }
        return { ok: true, pages: [...wanted].sort((a, b) => a - b) };
    }

    /** Checks the list of pages and the scale against the caps. sizeOf(n) gives { width, height } in points. */
    function planPages(pages, scale, sizeOf) {
        if (!checkScale(scale)) return { ok: false, error: 'The scale must be 1x, 2x or 3x.' };
        if (!pages.length) return { ok: false, error: 'No pages were chosen.' };
        if (pages.length > MAX_PDF_PAGES) return { ok: false, error: `At most ${MAX_PDF_PAGES} pages are saved at once. Choose a smaller range.` };
        for (const n of pages) {
            const size = sizeOf(n);
            if (!size) return { ok: false, error: `Page ${n} has no usable size.` };
            const px = pageSizeAt(size, scale);
            const check = checkPixels(px.width, px.height);
            if (!check.ok) return { ok: false, error: `Page ${n}: ${check.error} Try a lower scale.` };
        }
        return { ok: true, pages, scale };
    }

    function baseName(name) {
        // eslint-disable-next-line no-control-regex -- control characters are removed from the suggested file name on purpose
        const clean = String(name || '').replace(/\.[^./\\]*$/, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '');
        let cut = '';
        for (const ch of clean) { if (cut.length + ch.length > 120) break; cut += ch; }
        return cut.replace(/[ .]+$/, '') || 'converted';
    }

    /** Name of one page image: report-page-03.png, padded to the width of the last page number. */
    function pageFileName(source, num, total, ext) {
        return `${baseName(source)}-page-${String(num).padStart(String(total).length, '0')}.${ext}`;
    }

    function imageFileName(source, ext) {
        return `${baseName(source)}.${ext}`;
    }

    function zipFileName(source) {
        return `${baseName(source)}-pages.zip`;
    }

    // ---- what is lost ----------------------------------------------------------------------------------------------------------

    /** The honest list of what converting a picture loses, shown before anything is written. */
    function imageLoss(sourceExt, targetFormat) {
        const e = lower(sourceExt);
        const notes = ['Metadata (camera data, colour profile, text notes) is not kept.'];
        if (e === 'gif') notes.push('Animation is lost: only the first frame is converted.');
        if (ICONS.includes(e)) notes.push('Only one size of the icon is converted, the one the image decoder shows (normally the largest).');
        if (isVector(e)) notes.push('The drawing becomes pixels at the chosen size and can no longer be scaled without blur. Text, links and scripts inside it are lost.');
        if (targetFormat === 'jpg') notes.push('JPEG has no transparency: transparent areas become white.', 'JPEG compression loses fine detail; the quality setting trades size against detail.');
        if (targetFormat === 'webp') notes.push('WebP compression loses fine detail; the quality setting trades size against detail.');
        if (targetFormat === 'png' && !isVector(e) && lower(e) !== 'bmp') notes.push('PNG is lossless but may be larger than a JPEG or WebP file.');
        return notes;
    }

    /** What converting PDF pages to pictures loses. */
    function pdfLoss(targetFormat, pageCount) {
        const notes = ['Pages become pictures: text can no longer be selected or searched, and links, forms and bookmarks are lost.', 'Annotations are drawn only as the viewer shows them.'];
        if (targetFormat === 'jpg') notes.push('JPEG has no transparency: the page background is white. Compression loses fine detail.');
        if (pageCount > 1) notes.push(`${pageCount} pages are saved as one zip file of pictures.`);
        return notes;
    }

    function clampQuality(percent) {
        const n = Number(percent);
        if (!Number.isFinite(n)) return 0.9;
        return Math.min(100, Math.max(1, Math.round(n))) / 100;
    }

    return {
        MAX_PIXELS, MAX_SIDE, MAX_PDF_PAGES, MAX_TOTAL_BYTES, SCALES, IMAGE_SOURCES, TARGETS,
        isImageSource, isVector, imageTargets, checkPixels, headerSize, checkBytes, svgSize, sizeForWidth,
        pageSizeAt, checkScale, parseRange, planPages, pageFileName, imageFileName, zipFileName, baseName,
        imageLoss, pdfLoss, clampQuality,
    };
});
