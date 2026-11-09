/* Underline and strikethrough annotations for PDF, written as a PDF incremental update.
 * Pure logic with no DOM. pdf-lib (passed in) is used only to read the file's structure; the new bytes are written
 * here and appended after the original ones, so every original byte stays where it was.
 *
 * An incremental update adds new objects (the annotation and its drawing), a changed copy of the page (or of its
 * annotation list) and a new cross-reference section that points back at the old one. A file whose last
 * cross-reference is a table gets a table; one that uses a cross-reference stream gets a stream.
 * Password-protected files are refused: the new objects would have to be encrypted. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVPdfMarkupCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const KINDS = {
        underline: { subtype: 'Underline', label: 'Underline' },
        strikeout: { subtype: 'StrikeOut', label: 'Strikethrough' },
    };
    /** Ink colours for the two kinds, as [r, g, b] fractions. They are drawn on the page, so they do not follow the editor theme. */
    const COLOURS = { underline: [0.05, 0.25, 0.85], strikeout: [0.8, 0.05, 0.05] };
    /** One markup covers at most this many text boxes. */
    const MAX_QUADS = 500;
    const MAX_PAGE_TREE_NODES = 20000;
    const TAIL_BYTES = 4096;

    class MarkupError extends Error {
        /** @param code 'encrypted', 'invalid', 'no-page' or 'verify' */
        constructor(code, detail) {
            super(code + (detail ? ': ' + detail : ''));
            this.name = 'MarkupError';
            this.code = code;
        }
    }

    const latin1 = (bytes) => new TextDecoder('latin1').decode(bytes);
    const ascii = (text) => {
        const out = new Uint8Array(text.length);
        for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i) & 0xff;
        return out;
    };
    const num = (n) => String(Math.round(n * 1000) / 1000);
    const pad = (n, width) => String(n).padStart(width, '0');

    /**
     * Turns text boxes on screen into quadrilaterals in page space.
     * @param {{ left: number, top: number, right: number, bottom: number }[]} rects boxes in page pixels (origin at the top left of the drawn page)
     * @param {(x: number, y: number) => number[]} toPdf maps a page pixel to a point in PDF space (the page viewport's convertToPdfPoint)
     * @returns {number[][]} each quad is [x1,y1, x2,y2, x3,y3, x4,y4]: top left, top right, bottom left, bottom right as seen on screen
     */
    function quadsFromRects(rects, toPdf) {
        const usable = rects.filter((r) => r.right - r.left > 0.5 && r.bottom - r.top > 0.5);
        // A box that lies inside another is the wrapper of the same text: keep the inner one.
        const inner = usable.filter((a) => !usable.some((b) => b !== a && b.left >= a.left - 0.5 && b.right <= a.right + 0.5 && b.top >= a.top - 0.5 && b.bottom <= a.bottom + 0.5 && (b.right - b.left) * (b.bottom - b.top) < (a.right - a.left) * (a.bottom - a.top)));
        return inner.slice(0, MAX_QUADS).map((r) => [...toPdf(r.left, r.top), ...toPdf(r.right, r.top), ...toPdf(r.left, r.bottom), ...toPdf(r.right, r.bottom)]);
    }

    function boundsOf(quads) {
        let llx = Infinity; let lly = Infinity; let urx = -Infinity; let ury = -Infinity;
        for (const q of quads) {
            for (let i = 0; i < 8; i += 2) {
                llx = Math.min(llx, q[i]); urx = Math.max(urx, q[i]);
                lly = Math.min(lly, q[i + 1]); ury = Math.max(ury, q[i + 1]);
            }
        }
        return [llx, lly, urx, ury];
    }

    /** The drawing of one markup: a line along the bottom of each box (underline) or through its middle (strikethrough). */
    function appearanceContent(kind, colour, quads) {
        const ops = [`q ${colour.map(num).join(' ')} RG 1 J`];
        for (const q of quads) {
            const [tlx, tly, trx, try_, blx, bly, brx, bry] = q;
            const height = Math.hypot(tlx - blx, tly - bly);
            ops.push(`${num(Math.max(0.5, Math.min(1.5, height * 0.07)))} w`);
            const along = kind === 'underline' ? 0.06 : 0.5;
            const ax = blx + (tlx - blx) * along; const ay = bly + (tly - bly) * along;
            const bx = brx + (trx - brx) * along; const by = bry + (try_ - bry) * along;
            ops.push(`${num(ax)} ${num(ay)} m ${num(bx)} ${num(by)} l S`);
        }
        ops.push('Q');
        return ops.join('\n');
    }

    /** Page references in reading order, found by walking the page tree (bounded, and safe against loops). */
    function pageRefs(PDFLib, doc) {
        const { PDFName, PDFDict, PDFArray, PDFRef } = PDFLib;
        const context = doc.context;
        const refs = [];
        const seen = new Set();
        let budget = MAX_PAGE_TREE_NODES;
        const root = context.lookup(context.trailerInfo.Root, PDFDict);
        const pages = root && root.get(PDFName.of('Pages'));
        const walk = (ref) => {
            if (!(ref instanceof PDFRef) || seen.has(ref.tag) || budget-- <= 0) return;
            seen.add(ref.tag);
            const node = context.lookup(ref);
            if (!(node instanceof PDFDict)) return;
            const kids = context.lookup(node.get(PDFName.of('Kids')));
            if (kids instanceof PDFArray) kids.asArray().forEach(walk);
            else refs.push(ref);
        };
        walk(pages);
        return refs;
    }

    /** Where the last cross-reference section starts, and whether it is a table or a stream. */
    function lastXref(bytes) {
        const tail = latin1(bytes.subarray(Math.max(0, bytes.length - TAIL_BYTES)));
        const found = /startxref\s+(\d+)\s*(?:%%EOF)?\s*$/.exec(tail) || [...tail.matchAll(/startxref\s+(\d+)/g)].pop();
        if (!found) throw new MarkupError('invalid', 'no startxref');
        const offset = Number(found[1]);
        if (!Number.isSafeInteger(offset) || offset <= 0 || offset >= bytes.length) throw new MarkupError('invalid', 'startxref');
        const head = latin1(bytes.subarray(offset, Math.min(bytes.length, offset + 4096)));
        const isTable = /^\s*xref/.test(head);
        let size;
        if (isTable) {
            const trailerAt = tail.lastIndexOf('trailer');
            size = trailerAt >= 0 ? /\/Size\s+(\d+)/.exec(tail.slice(trailerAt)) : null;
        } else {
            size = /\/Size\s+(\d+)/.exec(head);
        }
        return { offset, isTable, size: size ? Number(size[1]) : 0 };
    }

    function objectBytes(obj) {
        const out = new Uint8Array(obj.sizeInBytes());
        obj.copyBytesInto(out, 0);
        return out;
    }

    function concat(parts) {
        const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
        let at = 0;
        for (const p of parts) { out.set(p, at); at += p.length; }
        return out;
    }

    /**
     * Appends the markups to a PDF.
     * @param {object} PDFLib the pdf-lib namespace
     * @param {Uint8Array} original the PDF as it is (already holding any other edits)
     * @param {{ page: number, kind: 'underline' | 'strikeout', colour?: number[], quads: number[][] }[]} markups page is 1-based
     * @returns {Promise<Uint8Array>} `original` followed by the update; the first `original.length` bytes are unchanged
     */
    async function appendMarkups(PDFLib, original, markups) {
        const { PDFDocument, PDFName, PDFArray, PDFRef, PDFDict } = PDFLib;
        if (!markups.length) return original;
        let doc;
        try {
            doc = await PDFDocument.load(original, { ignoreEncryption: false, updateMetadata: false, parseSpeed: PDFLib.ParseSpeeds.Fast });
        } catch (error) {
            if (error && (error.name === 'EncryptedPDFError' || /is encrypted/.test(String(error.message)))) throw new MarkupError('encrypted');
            throw new MarkupError('invalid', error && error.message);
        }
        const context = doc.context;
        const info = lastXref(original);
        const rootRef = context.trailerInfo.Root;
        if (!(rootRef instanceof PDFRef)) throw new MarkupError('invalid', 'no catalog');
        const refs = pageRefs(PDFLib, doc);

        let next = Math.max(context.largestObjectNumber + 1, info.size);
        const objects = new Map();
        const put = (number, generation, bytes) => objects.set(number, { generation, bytes });
        const changed = new Map();
        const text = (s) => ascii(s);

        for (const markup of markups) {
            const pageRef = refs[markup.page - 1];
            if (!pageRef) throw new MarkupError('no-page', String(markup.page));
            const kind = KINDS[markup.kind];
            if (!kind) throw new MarkupError('invalid', 'kind');
            if (!markup.quads.length || markup.quads.length > MAX_QUADS) throw new MarkupError('invalid', 'quads');
            const colour = markup.colour || COLOURS[markup.kind];
            const [llx, lly, urx, ury] = boundsOf(markup.quads).map((v, i) => (i < 2 ? v - 1 : v + 1));
            const bbox = `[${[llx, lly, urx, ury].map(num).join(' ')}]`;

            const content = appearanceContent(markup.kind, colour, markup.quads);
            const apNumber = next++;
            put(apNumber, 0, concat([text(`<< /Type /XObject /Subtype /Form /BBox ${bbox} /Resources << >> /Length ${content.length} >>\nstream\n`), text(content), text('\nendstream')]));
            const annotNumber = next++;
            const quadText = markup.quads.map((q) => q.map(num).join(' ')).join(' ');
            put(annotNumber, 0, text(`<< /Type /Annot /Subtype /${kind.subtype} /Rect ${bbox} /QuadPoints [${quadText}] /C [${colour.map(num).join(' ')}] /F 4 /CA 1 /AP << /N ${apNumber} 0 R >> /P ${pageRef.objectNumber} ${pageRef.generationNumber} R >>`));
            const annotRef = PDFRef.of(annotNumber, 0);

            const page = context.lookup(pageRef);
            if (!(page instanceof PDFDict)) throw new MarkupError('invalid', 'page');
            const annots = page.get(PDFName.of('Annots'));
            if (annots instanceof PDFRef) {
                const list = context.lookup(annots);
                if (!(list instanceof PDFArray)) throw new MarkupError('invalid', 'Annots');
                list.push(annotRef);
                changed.set(annots.objectNumber, { ref: annots, object: list });
            } else if (annots instanceof PDFArray) {
                annots.push(annotRef);
                changed.set(pageRef.objectNumber, { ref: pageRef, object: page });
            } else if (annots === undefined) {
                page.set(PDFName.of('Annots'), context.obj([annotRef]));
                changed.set(pageRef.objectNumber, { ref: pageRef, object: page });
            } else {
                throw new MarkupError('invalid', 'Annots');
            }
        }
        for (const { ref, object } of changed.values()) put(ref.objectNumber, ref.generationNumber, objectBytes(object));

        const parts = [];
        let length = original.length;
        const push = (bytes) => { parts.push(bytes); length += bytes.length; };
        push(text('\n'));
        const offsets = new Map();
        for (const number of [...objects.keys()].sort((a, b) => a - b)) {
            const { generation, bytes } = objects.get(number);
            offsets.set(number, { offset: length, generation });
            push(concat([text(`${number} ${generation} obj\n`), bytes, text('\nendobj\n')]));
        }

        const trailerEntries = [`/Root ${rootRef.objectNumber} ${rootRef.generationNumber} R`, `/Prev ${info.offset}`];
        if (context.trailerInfo.Info instanceof PDFRef) trailerEntries.push(`/Info ${context.trailerInfo.Info.objectNumber} ${context.trailerInfo.Info.generationNumber} R`);
        const id = context.trailerInfo.ID;
        const idText = id instanceof PDFArray ? latin1(objectBytes(id)) : null;
        if (idText) trailerEntries.push(`/ID ${idText}`);

        const numbers = [...offsets.keys()].sort((a, b) => a - b);
        const sections = [];
        for (const n of numbers) {
            const last = sections[sections.length - 1];
            if (last && last.start + last.numbers.length === n) last.numbers.push(n); else sections.push({ start: n, numbers: [n] });
        }
        const startXref = length;
        if (info.isTable) {
            const lines = ['xref'];
            for (const section of sections) {
                lines.push(`${section.start} ${section.numbers.length}`);
                for (const n of section.numbers) lines.push(`${pad(offsets.get(n).offset, 10)} ${pad(offsets.get(n).generation, 5)} n `);
            }
            const size = Math.max(next, info.size);
            push(text(`${lines.join('\n')}\ntrailer\n<< /Size ${size} ${trailerEntries.join(' ')} >>\nstartxref\n${startXref}\n%%EOF\n`));
        } else {
            const streamNumber = next++;
            offsets.set(streamNumber, { offset: startXref, generation: 0 });
            const entries = [...offsets.keys()].sort((a, b) => a - b);
            const streamSections = [];
            for (const n of entries) {
                const last = streamSections[streamSections.length - 1];
                if (last && last.start + last.numbers.length === n) last.numbers.push(n); else streamSections.push({ start: n, numbers: [n] });
            }
            const data = new Uint8Array(entries.length * 7);
            entries.forEach((n, i) => {
                const { offset, generation } = offsets.get(n);
                const at = i * 7;
                data[at] = 1;
                data[at + 1] = (offset >>> 24) & 0xff; data[at + 2] = (offset >>> 16) & 0xff; data[at + 3] = (offset >>> 8) & 0xff; data[at + 4] = offset & 0xff;
                data[at + 5] = (generation >>> 8) & 0xff; data[at + 6] = generation & 0xff;
            });
            const index = streamSections.map((s) => `${s.start} ${s.numbers.length}`).join(' ');
            const size = Math.max(next, info.size);
            push(concat([
                text(`${streamNumber} 0 obj\n<< /Type /XRef /Size ${size} /W [1 4 2] /Index [${index}] ${trailerEntries.join(' ')} /Length ${data.length} >>\nstream\n`),
                data,
                text(`\nendstream\nendobj\nstartxref\n${startXref}\n%%EOF\n`),
            ]));
        }

        const result = concat([original, ...parts]);
        await verifyUpdate(PDFLib, result, markups, refs.length);
        return result;
    }

    /** Reads the result back: the page count is unchanged and each marked page lists a markup of the right kind. (The original bytes are the start of the result by construction.) */
    async function verifyUpdate(PDFLib, result, markups, expectedPages) {
        let doc;
        try {
            doc = await PDFLib.PDFDocument.load(result, { updateMetadata: false, parseSpeed: PDFLib.ParseSpeeds.Fast });
        } catch (error) {
            throw new MarkupError('verify', error && error.message);
        }
        const refsAfter = pageRefs(PDFLib, doc);
        if (refsAfter.length !== expectedPages) throw new MarkupError('verify', 'page count');
        const { PDFName, PDFArray, PDFDict } = PDFLib;
        for (const page of new Set(markups.map((m) => m.page))) {
            const dict = doc.context.lookup(refsAfter[page - 1], PDFDict);
            const list = doc.context.lookupMaybe(dict.get(PDFName.of('Annots')), PDFArray);
            const subtypes = list ? list.asArray().map((ref) => { const a = doc.context.lookup(ref); return a instanceof PDFDict && a.get(PDFName.of('Subtype')) ? String(a.get(PDFName.of('Subtype'))) : ''; }) : [];
            for (const m of markups.filter((x) => x.page === page)) {
                if (!subtypes.includes('/' + KINDS[m.kind].subtype)) throw new MarkupError('verify', 'annotation missing');
            }
        }
    }

    return { KINDS, COLOURS, MAX_QUADS, MarkupError, quadsFromRects, appendMarkups, pageRefs };
});
