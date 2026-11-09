/* Page tools for PDF files: delete, rotate, extract, merge and reorder pages, built on pdf-lib (MIT), which runs in the page.
 * Pure logic with no DOM. The pdf-lib namespace is passed in, so Vitest can load this file with the npm copy.
 *
 * Delete, extract and merge copy the chosen pages into a new document, so only what those pages use is written: a
 * deleted page is really gone from the file (pdf-lib would otherwise keep its objects). To make that hold, anything
 * on a copied page that points at another page is removed first: links and actions that go to other pages, form
 * fields (their field tree reaches every page), and page-private data. The result reports what was dropped.
 * Rotate and reorder change the document in place and drop nothing.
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
        return { bytes, pageCount: expectedPages, dropped: { fields: 0, links: 0 } };
    }

    function requirePages(pages, total) {
        if (!Array.isArray(pages) || pages.length === 0) throw new PagesError('empty-selection');
        if (!pages.every((n) => Number.isInteger(n) && n >= 1 && n <= total)) throw new PagesError('empty-selection');
    }

    /** Page keys that can reach other pages or carry private application data; they are not copied. */
    const PAGE_KEYS_DROPPED = ['B', 'PieceInfo', 'AA', 'Thumb'];
    /** Annotation actions that are kept: opening a web address cannot reach another page. Every other action is dropped. */
    const ACTION_KEPT = '/URI';

    /**
     * Cuts the references from the chosen pages to the rest of the document, on the loaded copy (never the file).
     * @returns {{ fields: number, links: number }} how many form fields and links or actions were removed
     */
    function detachPages(PDFLib, doc, indices) {
        const { PDFName, PDFArray, PDFDict } = PDFLib;
        const context = doc.context;
        const dropped = { fields: 0, links: 0 };
        for (const index of indices) {
            const node = doc.getPage(index).node;
            for (const key of PAGE_KEYS_DROPPED) node.delete(PDFName.of(key));
            const annots = context.lookupMaybe(node.get(PDFName.of('Annots')), PDFArray);
            if (!annots) continue;
            const kept = [];
            for (const ref of annots.asArray()) {
                const annot = context.lookupMaybe(ref, PDFDict);
                if (!annot) continue;
                const subtype = annot.get(PDFName.of('Subtype'));
                if (subtype && String(subtype) === '/Widget') { dropped.fields++; continue; }
                annot.delete(PDFName.of('P'));
                annot.delete(PDFName.of('AA'));
                if (annot.get(PDFName.of('Dest')) !== undefined) { annot.delete(PDFName.of('Dest')); dropped.links++; }
                const action = context.lookupMaybe(annot.get(PDFName.of('A')), PDFDict);
                if (annot.get(PDFName.of('A')) !== undefined && (!action || String(action.get(PDFName.of('S'))) !== ACTION_KEPT)) { annot.delete(PDFName.of('A')); dropped.links++; }
                kept.push(ref);
            }
            node.set(PDFName.of('Annots'), context.obj(kept));
        }
        return dropped;
    }

    function copyInfo(source, target) {
        const text = (read) => { try { return read.call(source); } catch { return undefined; } };
        const title = text(source.getTitle);
        const author = text(source.getAuthor);
        const subject = text(source.getSubject);
        const keywords = text(source.getKeywords);
        if (title) target.setTitle(title, { showInWindowTitleBar: false });
        if (author) target.setAuthor(author);
        if (subject) target.setSubject(subject);
        if (keywords) target.setKeywords([keywords]);
    }

    /** Copies the chosen pages of each source (1-based numbers, in the order given) into one new document. */
    async function copyInto(PDFLib, parts, expectedPages) {
        const out = await PDFLib.PDFDocument.create({ updateMetadata: false });
        const dropped = { fields: 0, links: 0 };
        for (const part of parts) {
            const indices = part.pages.map((n) => n - 1);
            const found = detachPages(PDFLib, part.doc, indices);
            dropped.fields += found.fields;
            dropped.links += found.links;
            const copied = await out.copyPages(part.doc, indices);
            copied.forEach((page) => out.addPage(page));
        }
        if (parts.length === 1) copyInfo(parts[0].doc, out);
        const result = await finish(PDFLib, out, expectedPages);
        return { ...result, dropped };
    }

    /** Removes the listed pages (1-based) by copying the others into a new document, so the removed pages are not in the file at all. */
    async function deletePages(PDFLib, bytes, pages) {
        const doc = await load(PDFLib, bytes, 'document');
        const total = doc.getPageCount();
        requirePages(pages, total);
        const removed = new Set(pages);
        if (removed.size >= total) throw new PagesError('all-pages');
        const kept = [];
        for (let n = 1; n <= total; n++) if (!removed.has(n)) kept.push(n);
        return copyInto(PDFLib, [{ doc, pages: kept }], kept.length);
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
        const doc = await load(PDFLib, bytes, 'document');
        requirePages(pages, doc.getPageCount());
        return copyInto(PDFLib, [{ doc, pages }], pages.length);
    }

    /** Joins documents end to end, in the order given. */
    async function mergeDocuments(PDFLib, list) {
        if (!Array.isArray(list) || list.length < 2) throw new PagesError('invalid', 'merge needs two documents');
        if (list.length > MAX_MERGE_DOCUMENTS) throw new PagesError('too-many-files');
        const total = list.reduce((sum, item) => sum + (item.bytes ? item.bytes.byteLength : 0), 0);
        if (total > MAX_TOTAL_BYTES) throw new PagesError('too-large', 'merge');
        const parts = [];
        let pageCount = 0;
        for (const item of list) {
            const doc = await load(PDFLib, item.bytes, item.name);
            pageCount += doc.getPageCount();
            if (pageCount > MAX_PAGES) throw new PagesError('too-many-pages', item.name);
            parts.push({ doc, pages: doc.getPageIndices().map((i) => i + 1) });
        }
        return copyInto(PDFLib, parts, pageCount);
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
        // eslint-disable-next-line no-control-regex
        const stem = String(sourceName || 'document').replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '').slice(0, 120) || 'document';
        return stem + '-' + label + '.pdf';
    }

    return {
        MAX_SOURCE_BYTES, MAX_TOTAL_BYTES, MAX_PAGES, MAX_MERGE_DOCUMENTS, ROTATIONS, PagesError,
        parsePageList, describePages, isPermutation, suggestName,
        deletePages, rotatePages, extractPages, mergeDocuments, reorderPages,
    };
});
