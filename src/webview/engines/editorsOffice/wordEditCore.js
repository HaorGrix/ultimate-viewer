/* Word-family text editor logic: turn dotx, dotm, docm, odt, rtf, doc, wps and epub content into a list of blocks
 * (headings, paragraphs, list items, tables), change the list, and describe what a save loses. Layout is not
 * edited or kept. The blocks are written by docxWriteCore.js. Pure: JSZip and, for epub, a parsed HTML document are passed in.
 * Loaded as a classic script (window.UVWordEditCore) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./officeXml.js'));
    else root.UVWordEditCore = factory(root.UVOfficeXml);
})(typeof self !== 'undefined' ? self : this, function (X) {
    'use strict';

    const { OfficeError } = X;
    const EXTENSIONS = Object.freeze(['dotx', 'dotm', 'docm', 'odt', 'rtf', 'doc', 'wps', 'epub']);
    const LIMITS = Object.freeze({ maxBlocks: 20000, maxXmlBytes: 32 * 1024 * 1024, maxTextChars: 200000, maxTableCells: 20000 });

    const LOSS = {
        common: [
            'Only the text is kept. Page layout, fonts, colours, headers, footers, pictures, comments, tracked changes and fields are not carried over.',
            'Headings, paragraphs, bullet and numbered lists, tables and whole-paragraph bold and italic are kept.',
        ],
        dotx: ['The template setting is dropped: the copy is a normal document.'],
        dotm: ['The template setting is dropped and macros are removed: the copy is a plain .docx without VBA code.'],
        docm: ['Macros are removed: the copy is a plain .docx without VBA code.'],
        odt: ['Headings and lists in an OpenDocument file are shown as paragraphs, because the reader here keeps paragraph text only.'],
        rtf: ['Headings, lists and tables in an RTF file are shown as paragraphs, because the reader here keeps paragraph text only.'],
        doc: ['The reader here extracts the text of the old Word format; styles and tables may be simplified.'],
        wps: ['The reader here extracts the text of the WPS format; styles and tables may be simplified.'],
        epub: ['Chapters become headings followed by their text. Cover, images, styles and the table of contents are not carried over.'],
    };

    function lossNotes(ext) {
        return LOSS.common.concat(LOSS[ext] || []);
    }

    function copyName(name) {
        const base = String(name || 'document').replace(/\.[^.]*$/, '') || 'document';
        return base + '-edited.docx';
    }

    const clip = (text) => X.cleanXmlText(text).slice(0, LIMITS.maxTextChars);

    function ensureLimit(blocks) {
        if (blocks.length > LIMITS.maxBlocks) throw new OfficeError('too-many', 'The document has more than ' + LIMITS.maxBlocks + ' blocks. Only smaller documents can be edited here.');
        return blocks;
    }

    // ---- sources ------------------------------------------------------------------------------

    /** A plain list of paragraph texts (rtf, odt). Empty paragraphs are kept out. */
    function fromParagraphs(list) {
        const blocks = (Array.isArray(list) ? list : []).filter((t) => typeof t === 'string' && t.trim() !== '').map((t) => ({ type: 'para', text: clip(t) }));
        return ensureLimit(blocks);
    }

    /** The legacy reader's model: sections with a title and blocks { type: 'p' | 'table' | 'break' }. */
    function fromLegacy(model) {
        const blocks = [];
        const sections = model && Array.isArray(model.sections) ? model.sections : [];
        if (model && model.title) blocks.push({ type: 'heading', level: 1, text: clip(model.title) });
        for (const section of sections) {
            if (section.title) blocks.push({ type: 'heading', level: 2, text: clip(section.title) });
            for (const block of section.blocks || []) {
                if (block.type === 'p' && typeof block.text === 'string' && block.text.trim() !== '') blocks.push({ type: 'para', text: clip(block.text) });
                else if (block.type === 'table' && Array.isArray(block.rows) && block.rows.length > 0) blocks.push({ type: 'table', rows: block.rows.map((r) => (Array.isArray(r) ? r : []).map((c) => clip(String(c)))) });
            }
        }
        return ensureLimit(blocks);
    }

    /** Walks a parsed HTML document (from an epub chapter) into blocks. */
    function htmlToBlocks(doc, into) {
        const blocks = into || [];
        const text = (el) => clip((el.textContent || '').replace(/\s+/g, ' ').trim());
        const walk = (node, listOrdered) => {
            for (const el of Array.from(node.children || [])) {
                const tag = el.tagName.toLowerCase();
                if (/^h[1-6]$/.test(tag)) { const t = text(el); if (t) blocks.push({ type: 'heading', level: Number(tag[1]), text: t }); } else if (tag === 'p' || tag === 'pre' || tag === 'blockquote') { const t = text(el); if (t) blocks.push({ type: 'para', text: t }); } else if (tag === 'ul' || tag === 'ol') {
                    for (const li of Array.from(el.children).filter((c) => c.tagName.toLowerCase() === 'li')) { const t = text(li); if (t) blocks.push({ type: 'list', ordered: tag === 'ol', text: t }); }
                } else if (tag === 'table') {
                    const rows = Array.from(el.querySelectorAll('tr')).map((tr) => Array.from(tr.children).map((c) => text(c)));
                    if (rows.length > 0) blocks.push({ type: 'table', rows });
                } else if (tag === 'script' || tag === 'style' || tag === 'head') {
                    continue;
                } else if (el.children.length > 0) {
                    walk(el, listOrdered);
                } else { const t = text(el); if (t) blocks.push({ type: 'para', text: t }); }
                if (blocks.length > LIMITS.maxBlocks) throw new OfficeError('too-many', 'The book has more than ' + LIMITS.maxBlocks + ' blocks.');
            }
        };
        walk(doc.body || doc.documentElement, false);
        return blocks;
    }

    /** epub: the parsed book { title, author, chapters: [{ title, html }] } and a function (html) => Document. */
    function fromEpub(book, parseHtml) {
        const blocks = [];
        if (book && book.title) blocks.push({ type: 'heading', level: 1, text: clip(book.title) });
        if (book && book.author) blocks.push({ type: 'para', text: clip(book.author), italic: true });
        for (const chapter of (book && book.chapters) || []) {
            if (chapter.title) blocks.push({ type: 'heading', level: 2, text: clip(chapter.title) });
            htmlToBlocks(parseHtml(String(chapter.html || '')), blocks);
            ensureLimit(blocks);
        }
        return blocks;
    }

    function styleLevel(style) {
        const m = /^(?:heading|Heading)\s*([1-6])$/.exec(style);
        if (m) return Number(m[1]);
        if (/^title$/i.test(style)) return 1;
        if (/^subtitle$/i.test(style)) return 2;
        return 0;
    }

    function paragraphOf(xml, p) {
        let inner = xml.slice(p.start, p.end);
        // Text boxes hold their own paragraphs; their text is not part of the outer paragraph.
        for (;;) {
            const at = X.findOpen(inner, 'w:txbxContent', 0);
            if (at === -1) break;
            const end = X.elementEnd(inner, 'w:txbxContent', at);
            if (end === -1) break;
            inner = inner.slice(0, at) + inner.slice(end);
        }
        const pPrAt = X.findOpen(inner, 'w:pPr', 0);
        const pPrEnd = pPrAt === -1 ? -1 : X.elementEnd(inner, 'w:pPr', pPrAt);
        const pPr = pPrAt === -1 || pPrEnd === -1 ? '' : inner.slice(pPrAt, pPrEnd);
        const styleAt = X.findOpen(pPr, 'w:pStyle', 0);
        const style = styleAt === -1 ? '' : X.attr(pPr, styleAt, 'w:val');
        const isList = X.findOpen(pPr, 'w:numPr', 0) !== -1;
        let text = '';
        let runCount = 0;
        let boldRuns = 0;
        let italicRuns = 0;
        for (const run of X.elements(inner, 'w:r', 0, undefined, 1000000)) {
            const tokens = [];
            for (const tag of ['w:t', 'w:tab', 'w:br', 'w:cr', 'w:noBreakHyphen']) {
                for (const el of X.elements(inner, tag, run.start, run.end, 1000000)) tokens.push({ tag, el });
            }
            tokens.sort((a, b) => a.el.start - b.el.start);
            let part = '';
            for (const { tag, el } of tokens) {
                if (tag === 'w:t') {
                    const gt = inner.indexOf('>', el.start);
                    if (inner.charCodeAt(gt - 1) !== 47) part += X.decode(inner.slice(gt + 1, el.end - '</w:t>'.length));
                } else if (tag === 'w:tab') part += '\t';
                else if (tag === 'w:noBreakHyphen') part += '-';
                else part += '\n';
            }
            text += part;
            if (part.trim() !== '') {
                runCount++;
                const rPrAt = X.findOpen(inner, 'w:rPr', run.start);
                const rPr = rPrAt !== -1 && rPrAt < run.end ? inner.slice(rPrAt, X.elementEnd(inner, 'w:rPr', rPrAt)) : '';
                const on = (tag) => { const at = X.findOpen(rPr, tag, 0); if (at === -1) return false; const v = X.attr(rPr, at, 'w:val'); return v !== '0' && v !== 'false' && v !== 'off'; };
                if (on('w:b')) boldRuns++;
                if (on('w:i')) italicRuns++;
            }
        }
        return { text, level: styleLevel(style), isList, bold: runCount > 0 && boldRuns === runCount, italic: runCount > 0 && italicRuns === runCount };
    }

    /** Text of all paragraphs inside a table cell, joined with line breaks. Nested tables are flattened to text. */
    function cellText(xml, cell) {
        const lines = X.elements(xml, 'w:p', cell.start, cell.end, 100000).map((p) => paragraphOf(xml, p).text);
        return clip(lines.join('\n').replace(/\n+$/, ''));
    }

    /** Blocks from word/document.xml of a dotx, dotm or docm file. */
    async function fromDocx(JSZip, bytes) {
        let zip;
        try {
            zip = await JSZip.loadAsync(bytes);
        } catch {
            throw new OfficeError('zip', 'This file is not a readable Word package.');
        }
        if (Object.keys(zip.files).length > 20000) throw new OfficeError('too-many', 'The file holds too many parts.');
        const xml = await X.readXml(zip, 'word/document.xml', LIMITS.maxXmlBytes, 'document');
        const bodyAt = X.findOpen(xml, 'w:body', 0);
        if (bodyAt === -1) throw new OfficeError('no-body', 'The document has no body.');
        const bodyEnd = X.elementEnd(xml, 'w:body', bodyAt);
        const blocks = [];
        let at = xml.indexOf('>', bodyAt) + 1;
        const stop = bodyEnd === -1 ? xml.length : bodyEnd;
        let cells = 0;
        while (at < stop) {
            const p = X.findOpen(xml, 'w:p', at);
            const tbl = X.findOpen(xml, 'w:tbl', at);
            const sdt = X.findOpen(xml, 'w:sdtContent', at);
            const next = [p, tbl, sdt].filter((n) => n !== -1 && n < stop);
            if (next.length === 0) break;
            const here = Math.min(...next);
            if (here === sdt) { at = xml.indexOf('>', sdt) + 1; continue; }
            if (here === tbl) {
                const end = X.elementEnd(xml, 'w:tbl', tbl);
                if (end === -1) throw new OfficeError('xml-broken', 'A table is not closed.');
                const rows = X.elements(xml, 'w:tr', xml.indexOf('>', tbl) + 1, end, 100000).map((tr) => X.elements(xml, 'w:tc', tr.start + 1, tr.end, 10000).map((tc) => { cells++; return cellText(xml, tc); }));
                if (cells > LIMITS.maxTableCells) throw new OfficeError('too-many', 'The tables have too many cells to edit here.');
                if (rows.length > 0) blocks.push({ type: 'table', rows });
                at = end;
            } else {
                const end = X.elementEnd(xml, 'w:p', p);
                if (end === -1) throw new OfficeError('xml-broken', 'A paragraph is not closed.');
                const para = paragraphOf(xml, { start: p, end });
                if (para.text.trim() !== '') {
                    if (para.level > 0) blocks.push({ type: 'heading', level: para.level, text: clip(para.text) });
                    else if (para.isList) blocks.push({ type: 'list', ordered: false, text: clip(para.text) });
                    else blocks.push({ type: 'para', text: clip(para.text), bold: para.bold || undefined, italic: para.italic || undefined });
                }
                at = end;
            }
            ensureLimit(blocks);
        }
        return blocks;
    }

    // ---- editing the list ---------------------------------------------------------------------

    const clone = (blocks) => JSON.parse(JSON.stringify(blocks));

    /** A block kept in range: type one of heading/para/list/table, level 1-6. */
    function setKind(block, kind) {
        const text = block.type === 'table' ? '' : block.text || '';
        if (kind === 'para') return { type: 'para', text };
        if (kind === 'list') return { type: 'list', ordered: false, text };
        if (kind === 'ordered') return { type: 'list', ordered: true, text };
        const m = /^h([1-6])$/.exec(kind);
        if (m) return { type: 'heading', level: Number(m[1]), text };
        throw new OfficeError('kind', 'Unknown block kind.');
    }

    function kindOf(block) {
        if (block.type === 'heading') return 'h' + block.level;
        if (block.type === 'list') return block.ordered ? 'ordered' : 'list';
        return block.type;
    }

    function move(blocks, index, delta) {
        const to = index + delta;
        if (index < 0 || index >= blocks.length || to < 0 || to >= blocks.length) return blocks;
        const out = blocks.slice();
        const [item] = out.splice(index, 1);
        out.splice(to, 0, item);
        return out;
    }

    function remove(blocks, index) {
        return blocks.filter((_, i) => i !== index);
    }

    function insertAfter(blocks, index) {
        if (blocks.length >= LIMITS.maxBlocks) throw new OfficeError('too-many', 'The document is at the block limit.');
        const out = blocks.slice();
        out.splice(index + 1, 0, { type: 'para', text: '' });
        return out;
    }

    /** Plain sentences naming what differs between the original blocks and the edited ones. */
    function describeChanges(original, edited) {
        const changes = [];
        const sig = (b) => JSON.stringify(b);
        const same = original.length === edited.length && original.every((b, i) => sig(b) === sig(edited[i]));
        if (same) return changes;
        const before = new Set(original.map(sig));
        const after = new Set(edited.map(sig));
        const removed = original.filter((b) => !after.has(sig(b))).length;
        const added = edited.filter((b) => !before.has(sig(b))).length;
        if (removed) changes.push(removed + ' block' + (removed === 1 ? '' : 's') + ' removed or changed');
        if (added) changes.push(added + ' block' + (added === 1 ? '' : 's') + ' added or changed');
        if (!removed && !added) changes.push('Blocks were reordered');
        changes.push('The copy has ' + edited.length + ' block' + (edited.length === 1 ? '' : 's'));
        return changes;
    }

    return { EXTENSIONS, LIMITS, OfficeError, lossNotes, copyName, fromParagraphs, fromLegacy, fromEpub, fromDocx, htmlToBlocks, clone, setKind, kindOf, move, remove, insertAfter, describeChanges };
});
