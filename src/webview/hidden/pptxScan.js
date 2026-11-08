/* PowerPoint scanner (pptx, pptm, ppsx, potx).
 *
 * Reports hidden slides, speaker notes, shapes hidden in the selection pane, shapes placed outside the slide, text that is white on a white (or
 * same-colour) background or smaller than 2 pt, alternative text, comments, text in slide layouts and masters that no slide shows, embedded objects,
 * macros, external links and program-launching hyperlinks.
 *
 * Classic script (window.UVHiddenPptx) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'), require('./xmlLite.js'), require('./textScan.js'), require('./ooxmlShared.js'));
    else root.UVHiddenPptx = factory(root.UVHiddenCore, root.UVHiddenXml, root.UVHiddenText, root.UVHiddenOoxml);
})(typeof self !== 'undefined' ? self : this, function (Core, Xml, Text, Ox) {
    'use strict';

    const MAX_SLIDES = 2000;
    const PLACEHOLDER_NOTES = new Set(['sldImg', 'sldNum', 'hdr', 'ftr', 'dt']);
    const WHITE_SCHEME = new Set(['bg1', 'lt1', 'background1']);

    const paragraphsOf = (node) => Xml.find(node, 'a:p').map((p) => Xml.find(p, 'a:t').map((t) => Xml.textOf(t)).join('')).filter((t) => t.trim());

    function slideSize(tree) {
        const sz = tree ? Xml.find(tree.root, 'p:sldSz')[0] : null;
        return { cx: sz ? parseInt(Ox.attr(sz, 'cx'), 10) || 9144000 : 9144000, cy: sz ? parseInt(Ox.attr(sz, 'cy'), 10) || 6858000 : 6858000 };
    }

    function backgroundOf(tree) {
        const bg = Xml.find(tree.root, 'p:bg')[0];
        if (!bg) return '';
        const fill = Xml.find(bg, 'a:solidFill')[0];
        if (!fill) return '';
        const rgb = Xml.child(fill, 'a:srgbClr');
        if (rgb) return Ox.hexColour(Ox.attr(rgb, 'val'));
        const scheme = Xml.child(fill, 'a:schemeClr');
        return scheme && WHITE_SCHEME.has(Ox.attr(scheme, 'val')) ? 'FFFFFF' : '';
    }

    /** Colour of a run of text: 6 hex digits, 'FFFFFF' for the white scheme colours, '' when it follows the theme. */
    function runColour(rPr) {
        const fill = rPr ? Xml.child(rPr, 'a:solidFill') : null;
        if (!fill) return '';
        const rgb = Xml.child(fill, 'a:srgbClr');
        if (rgb) return Ox.hexColour(Ox.attr(rgb, 'val'));
        const scheme = Xml.child(fill, 'a:schemeClr');
        return scheme && WHITE_SCHEME.has(Ox.attr(scheme, 'val')) && !Xml.child(scheme, 'a:lumMod') && !Xml.child(scheme, 'a:shade') ? 'FFFFFF' : '';
    }

    function offSlide(shape, size) {
        const xfrm = Xml.find(shape, 'a:xfrm')[0];
        if (!xfrm) return false;
        const off = Xml.child(xfrm, 'a:off');
        const ext = Xml.child(xfrm, 'a:ext');
        if (!off || !ext) return false;
        const x = parseInt(Ox.attr(off, 'x'), 10);
        const y = parseInt(Ox.attr(off, 'y'), 10);
        const w = parseInt(Ox.attr(ext, 'cx'), 10) || 0;
        const h = parseInt(Ox.attr(ext, 'cy'), 10) || 0;
        if (![x, y].every(Number.isFinite)) return false;
        return x + w <= 0 || y + h <= 0 || x >= size.cx || y >= size.cy;
    }

    function placeholderType(shape) {
        const ph = Xml.find(shape, 'p:ph')[0];
        return ph ? Ox.attr(ph, 'type') || 'body' : '';
    }

    /** Scans the shapes of one slide, layout or master. `master` is true for layouts and masters, where only hidden or off-slide text counts. */
    async function scanShapes(tree, run, label, entry, size, slideNumber, master) {
        const bg = backgroundOf(tree) || 'FFFFFF';
        const where = (extra) => label + (extra ? ', ' + extra : '');
        const location = slideNumber ? { slide: slideNumber, entry } : { entry };
        for (const shape of Xml.find(tree.root, ['p:sp', 'p:graphicFrame', 'p:pic', 'p:grpSp', 'p:cxnSp'])) {
            await run.tick();
            const cNvPr = Xml.find(shape, ['p:cNvPr'])[0];
            const name = cNvPr ? Ox.attr(cNvPr, 'name') || '' : '';
            const text = paragraphsOf(shape).join(' ');
            if (master && placeholderType(shape)) continue;
            if (cNvPr && !master) {
                await Ox.altText(run, Ox.attr(cNvPr, 'descr') || '', where(name ? 'shape "' + name + '"' : 'a shape'), location, 'Alternative text');
                await Ox.altText(run, Ox.attr(cNvPr, 'title') || '', where(name ? 'shape "' + name + '"' : 'a shape'), location, 'Title');
            }
            if (shape.name !== 'p:grpSp' && text) {
                const shapeWhere = where('shape "' + (name || 'unnamed') + '"');
                if (cNvPr && /^(?:1|true)$/i.test(Ox.attr(cNvPr, 'hidden') || '')) {
                    run.add({ severity: 'warning', category: 'hidden-element', where: shapeWhere, location, summary: 'A shape hidden in the selection pane holds text', excerpt: text });
                    await Text.scanText(text, run, { where: shapeWhere, location, hidden: true, label: 'in a hidden shape' });
                } else if (offSlide(shape, size)) {
                    run.add({ severity: 'warning', category: 'off-slide', where: shapeWhere, location, summary: 'A shape outside the slide area holds text that is never shown in the slide show', excerpt: text });
                    await Text.scanText(text, run, { where: shapeWhere, location, hidden: true, label: 'in a shape off the slide' });
                } else if (master) {
                    run.add({ severity: 'info', category: 'hidden-element', where: shapeWhere, location, summary: 'Text in a ' + (label.startsWith('Master') ? 'slide master' : 'slide layout') + ' that no placeholder shows', excerpt: text });
                    await Text.scanText(text, run, { where: shapeWhere, location, hidden: true, label: 'in a layout or master' });
                }
            }
            if (shape.name === 'p:grpSp') continue;
            const groups = new Map();
            for (const r of Xml.find(shape, 'a:r')) {
                const t = Xml.find(r, 'a:t').map((x) => Xml.textOf(x)).join('');
                if (!t.trim()) continue;
                const rPr = Xml.child(r, 'a:rPr');
                const sz = rPr ? parseInt(Ox.attr(rPr, 'sz'), 10) : NaN;
                let reason = '';
                if (sz > 0 && sz < 200) reason = 'a font size of ' + sz / 100 + ' pt';
                else {
                    const colour = runColour(rPr);
                    if (colour && colour === bg) reason = colour === 'FFFFFF' ? 'white text on a white background' : 'text colour equal to the slide background';
                }
                if (reason) groups.set(reason, (groups.get(reason) || '') + t);
            }
            for (const [reason, t] of groups) {
                const shapeWhere = where('shape "' + (name || 'unnamed') + '"');
                run.add({ severity: 'warning', category: 'hidden-text', where: shapeWhere, location, summary: 'Text hidden by ' + reason + ' (' + Core.plural(t.trim().length, 'character') + ')', excerpt: t.trim() });
                await Text.scanText(t, run, { where: shapeWhere, location, hidden: true, label: 'in hidden text' });
            }
        }
        for (const link of Xml.find(tree.root, ['a:hlinkClick', 'a:hlinkMouseOver'])) {
            const action = Ox.attr(link, 'action') || '';
            if (/^ppaction:\/\/(?:program|hlinkfile)/i.test(action)) {
                run.add({ severity: /program/i.test(action) ? 'suspicious' : 'warning', category: 'action', where: where(), location, summary: /program/i.test(action) ? 'A click action starts another program' : 'A click action opens another file', excerpt: action });
            }
        }
    }

    async function scanPptx(input, run) {
        run.scanner = 'pptx';
        const pkg = await Ox.openPackage(input.libs && input.libs.JSZip, input.bytes, run);
        if (!pkg) return;
        const presentation = await Ox.readXml(pkg, 'ppt/presentation.xml', run);
        if (!presentation) { run.cover({ notChecked: ['the presentation part is missing or unreadable'] }); return; }
        const size = slideSize(presentation);
        const presRels = await Ox.relationships(pkg, 'ppt/presentation.xml', run);
        const order = Xml.find(presentation.root, 'p:sldId').map((s) => presRels.find((r) => r.id === Ox.attr(s, 'r:id'))).filter(Boolean).map((r) => Ox.resolvePart('ppt/presentation.xml', r.target));
        const usedLayouts = new Set();
        let number = 0;
        for (const part of order.slice(0, MAX_SLIDES)) {
            number++;
            const tree = await Ox.readXml(pkg, part, run);
            if (!tree) continue;
            const rels = await Ox.relationships(pkg, part, run);
            for (const r of rels) if (r.type === 'slideLayout') usedLayouts.add(Ox.resolvePart(part, r.target));
            const label = 'Slide ' + number;
            const hiddenSlide = Xml.find(tree.root, 'p:sld').some((s) => Ox.attr(s, 'show') === '0');
            const slideText = paragraphsOf(tree.root).join(' ');
            if (hiddenSlide) {
                run.add({ severity: 'warning', category: 'hidden-slide', where: label, location: { slide: number }, summary: 'Hidden slide: skipped in the slide show but still in the file' + (slideText ? ' (' + Core.plural(slideText.length, 'character') + ' of text)' : ''), excerpt: slideText });
                await Text.scanText(slideText, run, { where: label, location: { slide: number }, hidden: true, label: 'on a hidden slide' });
            } else if (slideText) {
                await Text.scanText(slideText, run, { where: label, location: { slide: number }, hidden: false });
            }
            await scanShapes(tree, run, label, part, size, number, false);
            for (const rel of rels) {
                const target = Ox.resolvePart(part, rel.target);
                if (rel.type === 'notesSlide') {
                    const notes = await Ox.readXml(pkg, target, run);
                    if (!notes) continue;
                    const lines = [];
                    for (const sp of Xml.find(notes.root, 'p:sp')) {
                        if (PLACEHOLDER_NOTES.has(placeholderType(sp))) continue;
                        lines.push(...paragraphsOf(sp));
                    }
                    const text = lines.join('\n').trim();
                    if (!text) continue;
                    run.add({ severity: 'info', category: 'speaker-notes', where: label + ', speaker notes', location: { slide: number, entry: target }, summary: 'Speaker notes (' + Core.plural(text.length, 'character') + ', not shown on the slide)', excerpt: text });
                    await Text.scanText(text, run, { where: label + ', speaker notes', location: { slide: number, entry: target }, hidden: true, label: 'in speaker notes' });
                } else if (rel.type === 'comments' || rel.type === 'modernComment') {
                    const comments = await Ox.readXml(pkg, target, run);
                    if (!comments) continue;
                    for (const c of Xml.find(comments.root, ['p:cm', 'p188:cm'])) {
                        const text = Xml.textOf(c).replace(/\s+/g, ' ').trim();
                        if (!text) continue;
                        run.add({ severity: 'info', category: 'comment', where: label + ', comment', location: { slide: number, entry: target }, summary: 'Comment (' + Core.plural(text.length, 'character') + ')', excerpt: text });
                        await Text.scanText(text, run, { where: label + ', comment', location: { slide: number, entry: target }, hidden: true, label: 'in a comment' });
                    }
                }
            }
        }
        if (order.length > MAX_SLIDES) run.cover({ notChecked: ['slides after the first ' + MAX_SLIDES] });
        const layouts = pkg.names.filter((n) => /^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(n)).map((n) => [n, 'Layout ' + (n.match(/(\d+)\.xml$/) || [])[1]]);
        const masters = pkg.names.filter((n) => /^ppt\/slideMasters\/slideMaster\d+\.xml$/.test(n)).map((n) => [n, 'Master ' + (n.match(/(\d+)\.xml$/) || [])[1]]);
        for (const [part, label] of [...layouts, ...masters].slice(0, 200)) {
            const tree = await Ox.readXml(pkg, part, run);
            if (tree) await scanShapes(tree, run, label + (usedLayouts.has(part) || label.startsWith('Master') ? '' : ' (not used by any slide)'), part, size, 0, true);
        }
        await Ox.documentProperties(pkg, run);
        await Ox.customXml(pkg, run);
        await Ox.externalRelationships(pkg, run);
        await Ox.packageParts(pkg, run);
        run.cover({
            checked: ['hidden slides', 'speaker notes', 'shapes hidden in the selection pane', 'shapes outside the slide area', 'white, same-colour and under 2 pt text', 'alternative text', 'comments', 'text in layouts and masters', 'program-launching click actions', 'embedded objects, macros, external links', 'document properties'],
            notChecked: ['text covered by another shape or picture', 'colours from theme tints, gradients and picture fills behind text', 'text inside embedded charts and images', 'animations that hide text until a click', 'the code in macros'],
        });
    }

    return { scanPptx, offSlide };
});
