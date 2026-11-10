/* Printing, pure logic: page geometry, splitting content into pages, the print file name, and a small PDF writer
 * that puts one JPEG per page. Nothing here touches the page, so it is tested in Node.
 * Loaded as a classic script (window.UVPrintCore) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVPrintCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** Work budgets. A document over a budget is cut at the budget and the person is told, never frozen or run out of memory. */
    const LIMITS = {
        /** Most pages one print copy holds. Each page is a JPEG of about 100 to 300 KB, so this keeps the copy near 75 MB. */
        maxPages: 250,
        /** Most spreadsheet rows and columns drawn. */
        maxSheetRows: 20000,
        maxSheetColumns: 60,
        /** Most characters of plain text drawn. */
        maxTextChars: 2000000,
        /** Longest stretch of synchronous work before the page gets control back, in milliseconds. */
        sliceMs: 40,
        /** Canvas scale and JPEG quality for a page: sharp enough to read small print, small enough to keep memory bounded. */
        scale: 3,
        jpegQuality: 0.92,
    };

    /** Canvas scale for a copy of this many pages: 288 dpi for short documents, lower as the page count grows to keep memory and file size bounded. */
    function scaleFor(pageCount) {
        if (pageCount <= 30) return LIMITS.scale;
        if (pageCount <= 100) return 2.5;
        return 2;
    }

    /** A4 in CSS pixels (96 per inch), the size a print layout is measured and drawn at. */
    const PAGE_PX = { portrait: { width: 793, height: 1122 }, landscape: { width: 1122, height: 793 } };
    /** A4 in PDF points (72 per inch). */
    const PAGE_PT = { portrait: { width: 595.28, height: 841.89 }, landscape: { width: 841.89, height: 595.28 } };
    const MARGIN_PX = 48;

    /** Width and height of the area content may fill on one page. */
    function contentSize(orientation) {
        const page = PAGE_PX[orientation === 'landscape' ? 'landscape' : 'portrait'];
        return { width: page.width - 2 * MARGIN_PX, height: page.height - 2 * MARGIN_PX };
    }

    /** Anything shorter than this left on a page is not worth starting a slice of a tall block in. */
    const MIN_SLICE_PX = 24;

    /**
     * Splits blocks into pages.
     * Each block is { height, keepWithNext?, snap?, snapBase?, repeatHeader?, firstRow? } in pixels. A block that fits goes on the current
     * page, or on a new one when it does not fit (a block marked keepWithNext moves with the block after it when both fit a page).
     * A block taller than a page is cut into slices, on line boundaries (`snapBase` plus a multiple of `snap`, the line height) when given, so a long code block
     * continues on the next page instead of being clipped. A table row marked repeatHeader that starts a page makes room for
     * the table's header, which the caller draws again.
     * @returns {{ pages: Array<Array<{ block: number, offset: number, height: number, header: boolean }>>, truncated: boolean }}
     */
    function paginate(blocks, pageHeight, options) {
        const maxPages = (options && options.maxPages) || LIMITS.maxPages;
        const pages = [[]];
        let used = 0;
        let truncated = false;
        const current = () => pages[pages.length - 1];
        const next = () => {
            if (pages.length >= maxPages) { truncated = true; return false; }
            pages.push([]);
            used = 0;
            return true;
        };
        const place = (index, offset, height) => {
            const block = blocks[index];
            const header = used === 0 && Boolean(block.repeatHeader) && !block.firstRow;
            if (header) used += block.repeatHeader;
            current().push({ block: index, offset, height, header });
            used += height;
        };

        for (let i = 0; i < blocks.length && !truncated; i++) {
            const block = blocks[i];
            const height = Math.max(0, block.height);
            const follower = block.keepWithNext && i + 1 < blocks.length ? blocks[i + 1] : null;
            const need = follower && height + follower.height <= pageHeight ? height + follower.height : height;
            if (height <= pageHeight) {
                if (used > 0 && used + need > pageHeight && !next()) break;
                place(i, 0, height);
                continue;
            }
            // Taller than a page: start it on a fresh page unless a useful amount of room is left, then cut it into slices.
            if (used > 0 && pageHeight - used < MIN_SLICE_PX * 4 && !next()) break;
            let offset = 0;
            while (offset < height) {
                const reserve = used === 0 && block.repeatHeader && !block.firstRow ? block.repeatHeader : 0;
                let room = pageHeight - used - reserve;
                if (block.snap && offset + room < height) {
                    const base = block.snapBase || 0;
                    room = base + Math.floor((offset + room - base) / block.snap) * block.snap - offset;
                }
                // A line height larger than the page would leave no room on an empty page; take the whole page instead of looping.
                if (room < MIN_SLICE_PX && used === 0) room = Math.max(MIN_SLICE_PX, pageHeight - reserve);
                if (room < MIN_SLICE_PX && room < height - offset) {
                    if (!next()) break;
                    continue;
                }
                const slice = Math.min(height - offset, room);
                place(i, offset, slice);
                offset += slice;
                if (offset < height && !next()) break;
            }
        }
        if (!current().length && pages.length > 1) pages.pop();
        return { pages, truncated };
    }

    // ---- names ----------------------------------------------------------------------

    // eslint-disable-next-line no-control-regex
    const RESERVED_NAME_CHARS = /[\\/:*?"<>|\u0000-\u001f]/g;

    /** A file name safe to hand to the host: no folders, no control characters, no leading dot, at most 120 characters. */
    function sanitizeBaseName(name) {
        const stem = String(name || '').replace(/^([\s\S]+)\.[A-Za-z0-9]{1,8}$/, '$1').replace(RESERVED_NAME_CHARS, '_').replace(/^[.\s]+/, '').trim().slice(0, 120);
        return stem || 'document';
    }

    /** The name of the print copy: the file's name without its extension, plus ".pdf". */
    function printFileName(name) {
        return sanitizeBaseName(name) + '.pdf';
    }

    /** True when the bytes start like a PDF (the header may follow up to 1024 bytes of leading data). */
    function looksLikePdf(bytes) {
        if (!bytes || bytes.byteLength < 8) return false;
        const head = bytes.subarray(0, Math.min(1024, bytes.byteLength));
        for (let i = 0; i + 4 < head.length; i++) {
            if (head[i] === 0x25 && head[i + 1] === 0x50 && head[i + 2] === 0x44 && head[i + 3] === 0x46 && head[i + 4] === 0x2d) return true;
        }
        return false;
    }

    // ---- PDF writer -----------------------------------------------------------------

    function pdfHexString(text) {
        let hex = 'FEFF';
        for (let i = 0; i < text.length; i++) hex += text.charCodeAt(i).toString(16).padStart(4, '0');
        return '<' + hex.toUpperCase() + '>';
    }

    function num(value) {
        return String(Math.round(value * 100) / 100);
    }

    /**
     * Writes a PDF with one full-page JPEG per page.
     * @param {Array<{ jpeg: Uint8Array, width: number, height: number, orientation?: string }>} pages  width and height in pixels
     * @param {{ title?: string }} [meta]
     */
    function buildPdf(pages, meta) {
        if (!pages.length) throw new Error('A PDF needs at least one page.');
        const encoder = new TextEncoder();
        const parts = [];
        const offsets = [];
        let length = 0;
        const push = (data) => {
            const bytes = typeof data === 'string' ? encoder.encode(data) : data;
            parts.push(bytes);
            length += bytes.length;
        };
        const count = pages.length;
        const pageObject = (i) => 3 + 3 * i;
        const info = 3 + 3 * count;
        const begin = (number) => { offsets[number] = length; push(number + ' 0 obj\n'); };

        push(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
        begin(1);
        push('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
        begin(2);
        push('<< /Type /Pages /Count ' + count + ' /Kids [' + pages.map((_, i) => pageObject(i) + ' 0 R').join(' ') + '] >>\nendobj\n');
        pages.forEach((page, i) => {
            const size = PAGE_PT[page.orientation === 'landscape' ? 'landscape' : 'portrait'];
            begin(pageObject(i));
            push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + num(size.width) + ' ' + num(size.height) + '] /Resources << /XObject << /Im0 ' + (pageObject(i) + 2) + ' 0 R >> >> /Contents ' + (pageObject(i) + 1) + ' 0 R >>\nendobj\n');
            const content = 'q ' + num(size.width) + ' 0 0 ' + num(size.height) + ' 0 0 cm /Im0 Do Q';
            begin(pageObject(i) + 1);
            push('<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream\nendobj\n');
            begin(pageObject(i) + 2);
            push('<< /Type /XObject /Subtype /Image /Width ' + page.width + ' /Height ' + page.height + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + page.jpeg.length + ' >>\nstream\n');
            push(page.jpeg);
            push('\nendstream\nendobj\n');
        });
        begin(info);
        push('<< /Producer (FileGrix) ' + (meta && meta.title ? '/Title ' + pdfHexString(meta.title) + ' ' : '') + '>>\nendobj\n');
        const xref = length;
        push('xref\n0 ' + (info + 1) + '\n0000000000 65535 f \n');
        for (let n = 1; n <= info; n++) push(String(offsets[n]).padStart(10, '0') + ' 00000 n \n');
        push('trailer\n<< /Size ' + (info + 1) + ' /Root 1 0 R /Info ' + info + ' 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');

        const out = new Uint8Array(length);
        let at = 0;
        parts.forEach((part) => { out.set(part, at); at += part.length; });
        return out;
    }

    /** Number of pages in a PDF this module wrote (or any PDF that does not hide its page objects in object streams). */
    function countPages(bytes) {
        let text = '';
        for (let i = 0; i < bytes.length; i += 65536) text += String.fromCharCode.apply(null, bytes.subarray(i, i + 65536));
        const matches = text.match(/\/Type\s*\/Page(?![A-Za-z])/g);
        return matches ? matches.length : 0;
    }

    // ---- styles ---------------------------------------------------------------------

    /** The only colours a print page uses. Every text and background pair in it meets WCAG AA (4.5:1); printCore tests check it. */
    const PALETTE = {
        paper: '#ffffff', text: '#1f2328', muted: '#59636e', link: '#0969da', border: '#d1d9e0', gridline: '#c8ced4',
        codeBg: '#f6f8fa', headBg: '#eef1f4', error: '#cf222e',
    };

    /** Relative luminance of a #rrggbb colour (WCAG 2.x). */
    function luminance(hex) {
        const channel = (i) => {
            const c = parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16) / 255;
            return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
        };
        return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2);
    }

    /** WCAG contrast ratio of two #rrggbb colours, 1 to 21. */
    function contrastRatio(a, b) {
        const hi = Math.max(luminance(a), luminance(b));
        const lo = Math.min(luminance(a), luminance(b));
        return (hi + 0.05) / (lo + 0.05);
    }

    /**
     * Styles for a print page. Always light, whatever the editor theme: paper is white. The page is drawn as a
     * separate image in which the document's style sheets do not apply, so nothing theme-derived can reach it:
     * colours come from PALETTE and from the content's own inline styles only.
     */
    function pageCss() {
        const c = PALETTE;
        // The bundled content font comes first; the page image carries it only when the page holds text it covers (pageRaster).
        const cf = 'var(--uv-content-family,"UV Content Font")';
        const sans = cf + ',system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans","Noto Sans Bengali","Noto Sans Arabic","Noto Sans Devanagari","Noto Sans Thai","PingFang SC","Microsoft YaHei","Noto Sans SC","Hiragino Sans","Yu Gothic","Noto Sans JP","Apple SD Gothic Neo","Malgun Gothic","Noto Sans KR","Leelawadee UI",sans-serif';
        const mono = cf + ',ui-monospace,SFMono-Regular,Menlo,Consolas,monospace';
        return [
            // Viewers that colour themselves from --uv-* tokens get paper colours.
            '.uv-print-scope{--uv-fg:' + c.text + ';--uv-bg:' + c.paper + ';--uv-fg-muted:' + c.muted + ';--uv-border:' + c.border + ';--uv-surface:' + c.paper + ';--uv-link:' + c.link + ';--uv-code-bg:' + c.codeBg + ';--uv-quote-border:' + c.border + ';--uv-accent:' + c.link + ';--uv-error:' + c.error + ';--uv-gridline:' + c.border + ';--uv-hover:' + c.headBg + ';}',
            '.uv-print-page{box-sizing:border-box;position:relative;overflow:hidden;background:' + c.paper + ';color:' + c.text + ';margin:0;}',
            '.uv-print-page *{box-sizing:border-box;}',
            '.uv-print-inner{margin:0;padding:0;background:' + c.paper + ';color:' + c.text + ';font:14px/1.5 ' + sans + ';overflow-wrap:break-word;}',
            '.uv-print-doc{line-height:1.65;}',
            '.uv-print-doc a{color:' + c.link + ';}',
            '.uv-print-doc h1,.uv-print-doc h2{line-height:1.25;}',
            '.uv-print-doc .doc-meta,.uv-print-doc .doc-empty,.uv-print-doc .doc-image-placeholder,.uv-print-doc .doc-headers dt{color:' + c.muted + ';}',
            '.uv-print-doc .doc-slide{margin:0 0 20px;padding:12px 20px;border:1px solid ' + c.border + ';border-radius:6px;background:' + c.paper + ';}',
            '.uv-print-doc .doc-headers{display:grid;grid-template-columns:auto 1fr;gap:4px 14px;}',
            '.uv-print-doc .doc-headers dd{margin:0;}',
            '.uv-print-doc .doc-mail-body{white-space:pre-wrap;font:inherit;background:' + c.codeBg + ';color:' + c.text + ';padding:12px;border-radius:6px;}',
            '.uv-print-text{margin:0;font:12px/16px ' + mono + ';white-space:pre-wrap;word-break:break-word;tab-size:4;color:' + c.text + ';}',
            '.uv-print-sheet{border-collapse:collapse;width:100%;table-layout:auto;font:11px/14px ' + sans + ';color:' + c.text + ';}',
            '.uv-print-sheet th,.uv-print-sheet td{border:1px solid ' + c.gridline + ';padding:2px 6px;text-align:left;vertical-align:top;overflow-wrap:break-word;}',
            '.uv-print-sheet td{min-width:4em;}',
            '.uv-print-sheet th{background:' + c.headBg + ';font-weight:600;}',
            '.uv-print-sheet td.uv-num{text-align:right;}',
            '.uv-print-title{margin:0 0 8px;font:600 14px/18px ' + sans + ';color:' + c.text + ';}',
            '.uv-print-figure{margin:0;display:flex;align-items:center;justify-content:center;width:100%;height:100%;}',
            '.uv-print-figure img,.uv-print-figure canvas{max-width:100%;max-height:100%;object-fit:contain;}',
        ].join('\n');
    }

    return { LIMITS, PAGE_PX, PAGE_PT, MARGIN_PX, MIN_SLICE_PX, contentSize, paginate, sanitizeBaseName, printFileName, looksLikePdf, buildPdf, countPages, pageCss, scaleFor, PALETTE, luminance, contrastRatio };
});
