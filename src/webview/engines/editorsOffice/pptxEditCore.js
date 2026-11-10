/* Slide text editor logic for pptx, pptm, ppsx and potx: read the slides and their text, edit paragraph text, reorder
 * and delete slides, and write a new .pptx by changing only the XML parts inside the original zip. Media, layouts,
 * masters and themes are copied untouched. Pure: JSZip is passed in. Macros (pptm) are dropped.
 * Loaded as a classic script (window.UVPptxEditCore) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./officeXml.js'));
    else root.UVPptxEditCore = factory(root.UVOfficeXml);
})(typeof self !== 'undefined' ? self : this, function (X) {
    'use strict';

    const LIMITS = Object.freeze({ maxSlides: 2000, maxEntries: 20000, maxXmlBytes: 8 * 1024 * 1024, maxShapesPerSlide: 5000, maxParagraphsPerShape: 5000, maxTextChars: 20000 });
    const EXTENSIONS = Object.freeze(['pptx', 'pptm', 'ppsx', 'potx']);
    const MAIN_TYPE = 'application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml';
    const SLIDE_PREFIX = 'ppt/slides/';
    const { OfficeError } = X;

    /** Plain sentences naming what a save loses, for the confirmation. */
    function lossNotes(ext) {
        const notes = [
            'Only the text you changed, the slide order and deleted slides differ from the original. Pictures, layouts, themes and notes are copied unchanged.',
            'A changed paragraph keeps the look of its first piece of text; other formatting inside that paragraph (mixed colours, bold words, links) becomes one style.',
            'Slide sections and custom shows are removed when slides are moved or deleted, because they point at the old order.',
        ];
        if (ext === 'pptm') notes.push('Macros are dropped: the copy is a plain .pptx without VBA code.');
        if (ext === 'ppsx') notes.push('The slide show setting is dropped: the copy opens in the editing view, not straight into the show.');
        if (ext === 'potx') notes.push('The template setting is dropped: the copy is a normal presentation.');
        return notes;
    }

    function copyName(name) {
        const base = String(name || 'presentation').replace(/\.[^.]*$/, '') || 'presentation';
        return base + '-edited.pptx';
    }

    /** Collapses line breaks to spaces, removes characters XML cannot hold and cuts at the text limit. */
    function cleanText(text) {
        return X.cleanXmlText(String(text === undefined || text === null ? '' : text).replace(/\r\n?|\n/g, ' ')).slice(0, LIMITS.maxTextChars);
    }

    /** Resolves a relationship target against the folder of the part that owns the rels file. Returns null for anything outside the package. */
    function resolveTarget(baseDir, target) {
        if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('\\')) return null;
        const parts = target.startsWith('/') ? [] : baseDir.split('/').filter(Boolean);
        for (const part of target.split('/')) {
            if (part === '' || part === '.') continue;
            if (part === '..') { if (parts.length === 0) return null; parts.pop(); } else parts.push(part);
        }
        const path = parts.join('/');
        // eslint-disable-next-line no-control-regex
        return path === '' || /[\u0000-\u001f\\]/.test(path) ? null : path;
    }

    function relsPathFor(part) {
        const at = part.lastIndexOf('/');
        return part.slice(0, at + 1) + '_rels/' + part.slice(at + 1) + '.rels';
    }

    /** Relationships of a part as [{ id, type, target (resolved path or null), mode }]. A missing rels file is an empty list. */
    async function readRels(zip, part) {
        const path = relsPathFor(part);
        if (!zip.file(path)) return [];
        const xml = await X.readXml(zip, path, LIMITS.maxXmlBytes, path);
        const dir = part.slice(0, part.lastIndexOf('/') + 1);
        return X.elements(xml, 'Relationship', 0, undefined, 20000).map((el) => ({
            id: X.attr(xml, el.start, 'Id'),
            type: X.attr(xml, el.start, 'Type'),
            target: X.attr(xml, el.start, 'TargetMode') === 'External' ? null : resolveTarget(dir, X.attr(xml, el.start, 'Target')),
            raw: xml.slice(el.start, el.end),
        }));
    }

    /** The text elements of a paragraph in order, as one string (a line break counts as a space). */
    function paragraphText(xml, p) {
        let out = '';
        let at = p.start;
        for (;;) {
            const t = X.findOpen(xml, 'a:t', at);
            const br = X.findOpen(xml, 'a:br', at);
            const next = t === -1 ? br : br === -1 ? t : Math.min(t, br);
            if (next === -1 || next >= p.end) return out;
            if (next === br) {
                out += ' ';
                at = X.elementEnd(xml, 'a:br', br);
            } else {
                const end = X.elementEnd(xml, 'a:t', t);
                if (end === -1) throw new OfficeError('xml-broken', 'A text element is not closed.');
                const gt = xml.indexOf('>', t);
                out += xml.charCodeAt(gt - 1) === 47 ? '' : X.decode(xml.slice(gt + 1, end - '</a:t>'.length));
                at = end;
            }
        }
    }

    /** Shapes of a slide that hold a text body: [{ index, name, start, end, paragraphs: [{ start, end, text }] }]. */
    function readShapes(xml) {
        const shapes = [];
        for (const sp of X.elements(xml, 'p:sp', 0, undefined, LIMITS.maxShapesPerSlide)) {
            const bodyStart = X.findOpen(xml, 'p:txBody', sp.start);
            if (bodyStart === -1 || bodyStart >= sp.end) continue;
            const bodyEnd = X.elementEnd(xml, 'p:txBody', bodyStart);
            if (bodyEnd === -1 || bodyEnd > sp.end) continue;
            const paragraphs = X.elements(xml, 'a:p', bodyStart, bodyEnd, LIMITS.maxParagraphsPerShape)
                .map((p) => ({ start: p.start, end: p.end, text: paragraphText(xml, p) }));
            const nameAt = X.findOpen(xml, 'p:cNvPr', sp.start);
            const name = nameAt !== -1 && nameAt < sp.end ? X.attr(xml, nameAt, 'name') : '';
            shapes.push({ index: shapes.length, name, start: sp.start, end: sp.end, paragraphs });
        }
        return shapes;
    }

    /**
     * Opens a deck. Returns { zip, ext, slides: [{ path, number, shapes: [{ index, name, paragraphs: string[] }] }] }.
     * Throws OfficeError for a file that is not a presentation package or is over a limit.
     */
    async function loadDeck(JSZip, bytes, ext) {
        let zip;
        try {
            zip = await JSZip.loadAsync(bytes);
        } catch {
            throw new OfficeError('zip', 'This file is not a readable presentation package.');
        }
        const names = Object.keys(zip.files);
        if (names.length > LIMITS.maxEntries) throw new OfficeError('too-many', 'The file holds more than ' + LIMITS.maxEntries + ' parts.');
        if (!zip.file('ppt/presentation.xml')) throw new OfficeError('not-pptx', 'The file has no ppt/presentation.xml.');
        const presentation = await X.readXml(zip, 'ppt/presentation.xml', LIMITS.maxXmlBytes, 'presentation');
        const listAt = X.findOpen(presentation, 'p:sldIdLst', 0);
        if (listAt === -1) throw new OfficeError('no-slides', 'The presentation has no slide list.');
        const listEnd = X.elementEnd(presentation, 'p:sldIdLst', listAt);
        const ids = listEnd === -1 ? [] : X.elements(presentation, 'p:sldId', listAt, listEnd, LIMITS.maxSlides).map((el) => X.attr(presentation, el.start, 'r:id'));
        const rels = await readRels(zip, 'ppt/presentation.xml');
        const slides = [];
        for (const id of ids) {
            const rel = rels.find((r) => r.id === id && /\/slide$/.test(r.type));
            if (!rel || !rel.target || !rel.target.startsWith(SLIDE_PREFIX) || !zip.file(rel.target)) throw new OfficeError('bad-slide', 'A slide in the list points at a part that is missing or outside the slide folder.');
            if (slides.some((s) => s.path === rel.target)) throw new OfficeError('bad-slide', 'Two list entries point at the same slide.');
            const xml = await X.readXml(zip, rel.target, LIMITS.maxXmlBytes, rel.target);
            const shapes = readShapes(xml).map((s) => ({ index: s.index, name: s.name, paragraphs: s.paragraphs.map((p) => p.text) }));
            slides.push({ path: rel.target, number: slides.length + 1, shapes });
        }
        if (slides.length === 0) throw new OfficeError('no-slides', 'The presentation has no slides.');
        return { zip, ext: String(ext || 'pptx').toLowerCase(), slides };
    }

    /**
     * Checks a plan against a deck and returns the changes in plain sentences.
     * plan: { order: slide paths kept, in their new order, texts: { [slidePath]: { [shapeIndex]: string[] } } }
     */
    function describeChanges(deck, plan) {
        const known = new Map(deck.slides.map((s) => [s.path, s]));
        if (!plan || !Array.isArray(plan.order) || plan.order.length === 0) throw new OfficeError('empty', 'A presentation needs at least one slide.');
        const seen = new Set();
        for (const path of plan.order) {
            if (!known.has(path)) throw new OfficeError('unknown-slide', 'The plan names a slide the deck does not have.');
            if (seen.has(path)) throw new OfficeError('duplicate', 'A slide appears twice in the order.');
            seen.add(path);
        }
        const changes = [];
        const removed = deck.slides.filter((s) => !seen.has(s.path));
        removed.forEach((s) => changes.push('Delete slide ' + s.number));
        const moved = plan.order.filter((p) => known.get(p)).map((p) => known.get(p).number);
        const base = deck.slides.filter((s) => seen.has(s.path)).map((s) => s.number);
        if (moved.some((n, i) => n !== base[i])) changes.push('New slide order: ' + moved.join(', '));
        for (const slide of deck.slides) {
            if (!seen.has(slide.path)) continue;
            const edits = (plan.texts && plan.texts[slide.path]) || {};
            for (const shape of slide.shapes) {
                const next = edits[shape.index];
                if (next === undefined) continue;
                if (!Array.isArray(next) || next.length !== shape.paragraphs.length) throw new OfficeError('shape', 'The text for slide ' + slide.number + ' does not match its shape.');
                next.forEach((text, i) => {
                    if (cleanText(text) !== shape.paragraphs[i]) changes.push('Slide ' + slide.number + ', ' + (shape.name || 'shape ' + (shape.index + 1)) + ', paragraph ' + (i + 1) + ' changed');
                });
            }
        }
        return changes;
    }

    function newRun(rPr, text) {
        return '<a:r>' + rPr + '<a:t>' + X.escapeText(text) + '</a:t></a:r>';
    }

    /** The replacement XML for one paragraph whose text changed. Keeps pPr, the first run's rPr and endParaRPr. */
    function rewriteParagraph(xml, p, text) {
        const slice = xml.slice(p.start, p.end);
        if (slice.endsWith('/>') && xml.indexOf('>', p.start) === p.end - 1) {
            return text === '' ? slice : slice.slice(0, -2) + '>' + newRun('', text) + '</a:p>';
        }
        const runs = [];
        for (const tag of ['a:r', 'a:fld', 'a:br']) X.elements(xml, tag, p.start, p.end, LIMITS.maxTextChars).forEach((el) => runs.push(el));
        runs.sort((a, b) => a.start - b.start);
        if (runs.length === 0) {
            if (text === '') return slice;
            const end = X.findOpen(xml, 'a:endParaRPr', p.start);
            const insertAt = end !== -1 && end < p.end ? end : p.end - '</a:p>'.length;
            return xml.slice(p.start, insertAt) + newRun('', text) + xml.slice(insertAt, p.end);
        }
        const first = runs[0];
        const rPrAt = X.findOpen(xml, 'a:rPr', first.start);
        let rPr = '';
        if (rPrAt !== -1 && rPrAt < first.end) {
            const rPrEnd = X.elementEnd(xml, 'a:rPr', rPrAt);
            rPr = rPrEnd === -1 ? '' : xml.slice(rPrAt, rPrEnd);
        }
        const last = runs[runs.length - 1];
        return xml.slice(p.start, first.start) + (text === '' ? '' : newRun(rPr, text)) + xml.slice(last.end, p.end);
    }

    function applyTextEdits(xml, plan, slidePath, deckSlide) {
        const edits = (plan.texts && plan.texts[slidePath]) || {};
        const ops = [];
        for (const shape of readShapes(xml)) {
            const next = edits[shape.index];
            if (next === undefined) continue;
            shape.paragraphs.forEach((p, i) => {
                const text = cleanText(next[i]);
                if (text !== deckSlide.shapes[shape.index].paragraphs[i]) ops.push({ start: p.start, end: p.end, replacement: rewriteParagraph(xml, p, text) });
            });
        }
        ops.sort((a, b) => b.start - a.start);
        let out = xml;
        for (const op of ops) out = out.slice(0, op.start) + op.replacement + out.slice(op.end);
        return { xml: out, changed: ops.length > 0 };
    }

    function removeBlocks(xml, tag, test) {
        let out = xml;
        const list = X.elements(out, tag, 0, undefined, 100000);
        for (let i = list.length - 1; i >= 0; i--) {
            if (test(out.slice(list[i].start, list[i].end))) out = out.slice(0, list[i].start) + out.slice(list[i].end);
        }
        return out;
    }

    /** Presentation XML with the kept slide ids in the new order, and no section or custom show lists. */
    function rewritePresentation(xml, keptIds, reordered, deleted) {
        const listAt = X.findOpen(xml, 'p:sldIdLst', 0);
        const listEnd = X.elementEnd(xml, 'p:sldIdLst', listAt);
        const gt = xml.indexOf('>', listAt);
        const items = X.elements(xml, 'p:sldId', listAt, listEnd, LIMITS.maxSlides);
        const byRid = new Map(items.map((el) => [X.attr(xml, el.start, 'r:id'), xml.slice(el.start, el.end)]));
        let out = xml.slice(0, gt + 1) + keptIds.map((id) => byRid.get(id)).join('') + '</p:sldIdLst>' + xml.slice(listEnd);
        if (reordered || deleted) {
            out = removeBlocks(out, 'p:ext', (block) => block.includes('<p14:sectionLst'));
            out = removeBlocks(out, 'p:custShowLst', () => true);
        }
        return out;
    }

    /**
     * Builds the new .pptx. Returns { bytes, changes, notes }. The deck's zip is not changed; a copy is written.
     * Slides that other kept slides link to cannot be deleted (the link would dangle), and that is reported.
     */
    async function buildDeck(JSZip, deck, plan) {
        const changes = describeChanges(deck, plan);
        const keep = new Set(plan.order);
        const deleted = deck.slides.filter((s) => !keep.has(s.path));
        const ext = deck.ext;
        const out = await JSZip.loadAsync(await deck.zip.generateAsync({ type: 'uint8array', compression: 'STORE' }));

        for (const slide of deck.slides) {
            if (!keep.has(slide.path)) continue;
            const rels = await readRels(out, slide.path);
            const dead = rels.find((r) => r.target && deleted.some((d) => d.path === r.target));
            if (dead) throw new OfficeError('linked', 'Slide ' + slide.number + ' links to a slide you deleted. Remove the link first or keep that slide.');
            const xml = await X.readXml(out, slide.path, LIMITS.maxXmlBytes, slide.path);
            const result = applyTextEdits(xml, plan, slide.path, slide);
            if (result.changed) out.file(slide.path, result.xml);
        }

        const presentationRels = await readRels(out, 'ppt/presentation.xml');
        const ridOf = (path) => (presentationRels.find((r) => r.target === path && /\/slide$/.test(r.type)) || {}).id;
        const keptIds = plan.order.map(ridOf);
        const order = deck.slides.filter((s) => keep.has(s.path)).map((s) => s.path);
        const reordered = plan.order.some((p, i) => p !== order[i]);
        let presentation = await X.readXml(out, 'ppt/presentation.xml', LIMITS.maxXmlBytes, 'presentation');
        presentation = rewritePresentation(presentation, keptIds, reordered, deleted.length > 0);

        const dropParts = new Set();
        const dropRelIds = new Set();
        for (const slide of deleted) {
            dropParts.add(slide.path);
            dropRelIds.add(ridOf(slide.path));
            const slideRels = await readRels(out, slide.path);
            slideRels.filter((r) => r.target && /\/notesSlide$/.test(r.type)).forEach((r) => dropParts.add(r.target));
        }
        const notes = lossNotes(ext);
        if (ext !== 'pptx') {
            presentationRels.filter((r) => /\/vbaProject$/.test(r.type) && r.target).forEach((r) => { dropRelIds.add(r.id); dropParts.add(r.target); });
        }
        let relsXml = await X.readXml(out, relsPathFor('ppt/presentation.xml'), LIMITS.maxXmlBytes, 'presentation relationships');
        relsXml = removeBlocks(relsXml, 'Relationship', (block) => dropRelIds.has(X.attr(block, 0, 'Id')));
        let types = await X.readXml(out, '[Content_Types].xml', LIMITS.maxXmlBytes, 'content types');
        types = removeBlocks(types, 'Override', (block) => {
            const name = X.attr(block, 0, 'PartName').replace(/^\//, '');
            return dropParts.has(name);
        });
        types = removeBlocks(types, 'Default', (block) => /vbaProject/i.test(block));
        types = types.replace(/(<Override\b[^>]*PartName="\/ppt\/presentation\.xml"[^>]*ContentType=")[^"]*(")/, '$1' + MAIN_TYPE + '$2')
            .replace(/(<Override\b[^>]*ContentType=")[^"]*("[^>]*PartName="\/ppt\/presentation\.xml")/, '$1' + MAIN_TYPE + '$2');

        for (const part of dropParts) {
            out.remove(part);
            out.remove(relsPathFor(part));
        }
        out.file('ppt/presentation.xml', presentation);
        out.file(relsPathFor('ppt/presentation.xml'), relsXml);
        out.file('[Content_Types].xml', types);
        const bytes = await out.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } });
        return { bytes, changes, notes };
    }

    return { LIMITS, EXTENSIONS, OfficeError, lossNotes, copyName, cleanText, loadDeck, describeChanges, buildDeck, resolveTarget };
});
