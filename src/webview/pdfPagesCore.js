/* Page tools for PDF files: delete, rotate, extract, merge and reorder pages, built on pdf-lib (MIT), which runs in the page.
 * Pure logic with no DOM. The pdf-lib namespace is passed in, so Vitest can load this file with the npm copy.
 *
 * Every tool takes bytes and returns new bytes. Nothing here writes a file: the result goes to the host's export
 * dialog, which asks where to save and before replacing, so the original file is never touched.
 * Password-protected PDFs are refused: pdf-lib cannot decrypt them, and a copy written without the password
 * would silently drop the person's protection. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVPdfPagesCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** A source PDF larger than this is refused (it is parsed in memory, and so is the result). */
    const MAX_SOURCE_BYTES = 100 * 1024 * 1024;
    /** All inputs of a merge together stay under this size. */
    const MAX_TOTAL_BYTES = 200 * 1024 * 1024;
    /** The result never has more pages than this. */
    const MAX_PAGES = 5000;
    /** A merge takes at most this many documents, the open one included. */
    const MAX_MERGE_DOCUMENTS = 20;
    const ROTATIONS = [90, 180, 270];

    class PagesError extends Error {
        /** @param code one of 'too-large', 'too-many-pages', 'too-many-files', 'encrypted', 'invalid', 'empty-selection', 'all-pages', 'bad-order', 'verify' */
        constructor(code, detail) {
            super(code + (detail ? ': ' + detail : ''));
            this.name = 'PagesError';
            this.code = code;
            this.detail = detail || null;
        }
    }

    /**
     * Reads a page list such as "1-3, 5, 8-" (a trailing dash means "to the last page", a leading one "from the first").
     * Pages come back ascending and without repeats.
     * @returns {{ ok: true, pages: number[] } | { ok: false, error: 'empty' | 'syntax' | 'range' }}
     */
    function parsePageList(text, total) {
        const source = String(text || '').trim();
        if (source === '') return { ok: false, error: 'empty' };
        const chosen = new Set();
        for (const token of source.split(/[\s,;]+/).filter(Boolean)) {
            const match = /^(\d*)(-?)(\d*)$/.exec(token);
            if (!match || (match[1] === '' && match[3] === '')) return { ok: false, error: 'syntax' };
            let from;
            let to;
            if (match[2] === '') {
                if (match[3] !== '') return { ok: false, error: 'syntax' };
                from = to = Number(match[1]);
            } else {
                from = match[1] === '' ? 1 : Number(match[1]);
                to = match[3] === '' ? total : Number(match[3]);
            }
            if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 1 || to > total || from > to) return { ok: false, error: 'range' };
            for (let n = from; n <= to; n++) chosen.add(n);
        }
        return { ok: true, pages: [...chosen].sort((a, b) => a - b) };
    }

    /** "3, 5-7" for a list of page numbers, collapsing runs. */
    function describePages(pages) {
        const parts = [];
        for (let i = 0; i < pages.length;) {
            let j = i;
            while (j + 1 < pages.length && pages[j + 1] === pages[j] + 1) j++;
            parts.push(j > i ? pages[i] + '-' + pages[j] : String(pages[i]));
            i = j + 1;
        }
        return parts.join(', ');
    }

    /** Checks that `order` lists every page 1..total exactly once. */
    function isPermutation(order, total) {
        if (!Array.isArray(order) || order.length !== total) return false;
        const seen = new Set(order);
        if (seen.size !== total) return false;
        return order.every((n) => Number.isInteger(n) && n >= 1 && n <= total);
    }

    function isEncryptedError(PDFLib, error) {
        // pdf-lib is compiled to ES5, where `instanceof` fails for its error subclasses, so the message is checked as well.
        return Boolean(error) && (error.name === 'EncryptedPDFError' || (PDFLib.EncryptedPDFError && error instanceof PDFLib.EncryptedPDFError) || /is encrypted/.test(String(error.message)));
    }

    /** Loads one PDF for a page tool, with the size, page and encryption checks. Resolves to a pdf-lib PDFDocument. */
    async function load(PDFLib, bytes, name) {
        if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) throw new PagesError('invalid', name);
        if (bytes.byteLength > MAX_SOURCE_BYTES) throw new PagesError('too-large', name);
        let doc;
        try {
            doc = await PDFLib.PDFDocument.load(bytes, { ignoreEncryption: false, updateMetadata: false, parseSpeed: PDFLib.ParseSpeeds.Fast });
        } catch (error) {
            if (isEncryptedError(PDFLib, error)) throw new PagesError('encrypted', name);
            throw new PagesError('invalid', name);
        }
        const count = doc.getPageCount();
        if (count === 0) throw new PagesError('invalid', name);
        if (count > MAX_PAGES) throw new PagesError('too-many-pages', name);
        return doc;
    }

    /** Writes the document, then reads it back to make sure it opens and has the expected number of pages. */
    async function finish(PDFLib, doc, expectedPages) {
        let bytes;
        try {
            bytes = await doc.save({ updateFieldAppearances: false });
        } catch (error) {
            throw new PagesError('verify', error && error.message);
        }
        const check = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false, parseSpeed: PDFLib.ParseSpeeds.Fast }).catch((error) => {
            throw new PagesError('verify', error && error.message);
        });
        if (check.getPageCount() !== expectedPages) throw new PagesError('verify', 'page count');
        return { bytes, pageCount: expectedPages };
    }

    function requirePages(pages, total) {
        if (!Array.isArray(pages) || pages.length === 0) throw new PagesError('empty-selection');
        if (!pages.every((n) => Number.isInteger(n) && n >= 1 && n <= total)) throw new PagesError('empty-selection');
    }

    /** Removes the listed pages (1-based). The rest of the document, its bookmarks and metadata stay as they were. */
    async function deletePages(PDFLib, bytes, pages) {
        const doc = await load(PDFLib, bytes, 'document');
        const total = doc.getPageCount();
        requirePages(pages, total);
        const unique = [...new Set(pages)].sort((a, b) => b - a);
        if (unique.length >= total) throw new PagesError('all-pages');
        for (const n of unique) doc.removePage(n - 1);
        return finish(PDFLib, doc, total - unique.length);
    }

    /** Turns the listed pages clockwise by 90, 180 or 270 degrees on top of their current rotation. */
    async function rotatePages(PDFLib, bytes, pages, degrees) {
        if (!ROTATIONS.includes(degrees)) throw new PagesError('invalid', 'rotation');
        const doc = await load(PDFLib, bytes, 'document');
        const total = doc.getPageCount();
        requirePages(pages, total);
        for (const n of new Set(pages)) {
            const page = doc.getPage(n - 1);
            page.setRotation(PDFLib.degrees((page.getRotation().angle + degrees) % 360));
        }
        return finish(PDFLib, doc, total);
    }

    /** Copies the listed pages, in the order given, into a new document. */
    async function extractPages(PDFLib, bytes, pages) {
        const source = await load(PDFLib, bytes, 'document');
        requirePages(pages, source.getPageCount());
        const out = await PDFLib.PDFDocument.create({ updateMetadata: false });
        const copied = await out.copyPages(source, pages.map((n) => n - 1));
        copied.forEach((page) => out.addPage(page));
        return finish(PDFLib, out, pages.length);
    }

    /** Joins documents end to end, in the order given. */
    async function mergeDocuments(PDFLib, list) {
        if (!Array.isArray(list) || list.length < 2) throw new PagesError('invalid', 'merge needs two documents');
        if (list.length > MAX_MERGE_DOCUMENTS) throw new PagesError('too-many-files');
        const total = list.reduce((sum, item) => sum + (item.bytes ? item.bytes.byteLength : 0), 0);
        if (total > MAX_TOTAL_BYTES) throw new PagesError('too-large', 'merge');
        const out = await PDFLib.PDFDocument.create({ updateMetadata: false });
        let pageCount = 0;
        for (const item of list) {
            const source = await load(PDFLib, item.bytes, item.name);
            pageCount += source.getPageCount();
            if (pageCount > MAX_PAGES) throw new PagesError('too-many-pages', item.name);
            const copied = await out.copyPages(source, source.getPageIndices());
            copied.forEach((page) => out.addPage(page));
        }
        return finish(PDFLib, out, pageCount);
    }

    /** Puts the pages in a new order. `order` lists every page number once, in the order they should appear. */
    async function reorderPages(PDFLib, bytes, order) {
        const doc = await load(PDFLib, bytes, 'document');
        const total = doc.getPageCount();
        if (!isPermutation(order, total)) throw new PagesError('bad-order');
        const pages = doc.getPages();
        for (let i = total - 1; i >= 0; i--) doc.removePage(i);
        for (const n of order) doc.addPage(pages[n - 1]);
        return finish(PDFLib, doc, total);
    }

    /** A save-dialog file name next to the source: "report.pdf" and "merged" give "report-merged.pdf". Safe for the host's name check. */
    function suggestName(sourceName, label) {
        const stem = String(sourceName || 'document').replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '').slice(0, 120) || 'document';
        return stem + '-' + label + '.pdf';
    }

    return {
        MAX_SOURCE_BYTES, MAX_TOTAL_BYTES, MAX_PAGES, MAX_MERGE_DOCUMENTS, ROTATIONS, PagesError,
        parsePageList, describePages, isPermutation, suggestName,
        deletePages, rotatePages, extractPages, mergeDocuments, reorderPages,
    };
});
