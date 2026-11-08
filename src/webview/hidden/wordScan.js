/* Word scanner (docx, dotx, docm, dotm).
 *
 * Reads the package parts and reports what a reader of the page does not see: runs hidden by w:vanish, text under 2 pt, text whose colour equals its
 * shading or the page background, tracked insertions and deletions, comments, hidden text in headers, footers and footnotes, document properties,
 * alternative text, embedded objects and macros, relationships that point outside the file, form fields and content controls, hidden paragraph marks,
 * document variables and field codes that run programs or fetch content.
 *
 * Classic script (window.UVHiddenWord) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'), require('./xmlLite.js'), require('./textScan.js'), require('./ooxmlShared.js'));
    else root.UVHiddenWord = factory(root.UVHiddenCore, root.UVHiddenXml, root.UVHiddenText, root.UVHiddenOoxml);
})(typeof self !== 'undefined' ? self : this, function (Core, Xml, Text, Ox) {
    'use strict';

    const MAX_PARTS = 200;
    const MAX_DELETIONS = 100;
    const MAX_COMMENTS = 300;

    /** True for an on/off element that is present and not switched off (w:vanish w:val="0" is off). */
    function on(node) {
        if (!node) return false;
        const v = Ox.attr(node, 'w:val');
        return v === undefined || !/^(?:0|false|off)$/i.test(v);
    }

    const WHITE_THEME = new Set(['background1', 'bg1', 'light1', 'lt1']);

    function textColour(rPr) {
        const color = Xml.child(rPr, 'w:color');
        if (!color) return '';
        const theme = Ox.attr(color, 'w:themeColor');
        if (theme && WHITE_THEME.has(theme.toLowerCase()) && Ox.attr(color, 'w:themeTint') === undefined && Ox.attr(color, 'w:themeShade') === undefined) return 'FFFFFF';
        return Ox.hexColour(Ox.attr(color, 'w:val'));
    }

    const fillOf = (node) => {
        const shd = Xml.child(node, 'w:shd');
        const fill = shd ? Ox.attr(shd, 'w:fill') : undefined;
        return fill && fill !== 'auto' ? Ox.hexColour(fill) : '';
    };

    /** The shading behind a run: its own, then its paragraph's, then the table cell's, then the page. */
    function backgroundFor(run, paragraph, page) {
        const own = fillOf(Xml.child(run, 'w:rPr'));
        if (own) return own;
        const para = fillOf(Xml.child(paragraph, 'w:pPr'));
        if (para) return para;
        for (let p = paragraph.parent; p; p = p.parent) {
            if (p.name === 'w:tc') { const f = fillOf(Xml.child(p, 'w:tcPr')); if (f) return f; }
            if (p.name === 'w:tbl') { const f = fillOf(Xml.child(p, 'w:tblPr')); if (f) return f; }
        }
        return page || 'FFFFFF';
    }

    const runText = (node) => Xml.find(node, ['w:t', 'w:delText']).map((t) => Xml.textOf(t)).join('');
    const ancestorNamed = (node, name) => { for (let p = node.parent; p; p = p.parent) if (p.name === name) return p; return null; };

    function styleSets(stylesTree) {
        const para = new Set();
        const char = new Set();
        if (!stylesTree) return { para, char };
        for (const style of Xml.find(stylesTree.root, 'w:style')) {
            const id = Ox.attr(style, 'w:styleId');
            const rPr = Xml.child(style, 'w:rPr');
            if (!id || !rPr || !on(Xml.child(rPr, 'w:vanish'))) continue;
            (Ox.attr(style, 'w:type') === 'character' ? char : para).add(id);
        }
        return { para, char };
    }

    /** Why this run is hidden from a reader, or '' when it is visible. */
    function hiddenReason(run, paragraph, styles, page) {
        const rPr = Xml.child(run, 'w:rPr');
        const pPr = Xml.child(paragraph, 'w:pPr');
        if (rPr && (on(Xml.child(rPr, 'w:vanish')) || on(Xml.child(rPr, 'w:specVanish')))) return 'the hidden-text property (w:vanish)';
        const rStyle = rPr && Xml.child(rPr, 'w:rStyle');
        if (rStyle && styles.char.has(Ox.attr(rStyle, 'w:val'))) return 'a character style that hides text';
        const pStyle = pPr && Xml.child(pPr, 'w:pStyle');
        if (pStyle && styles.para.has(Ox.attr(pStyle, 'w:val'))) return 'a paragraph style that hides text';
        if (!rPr) return '';
        const sz = Xml.child(rPr, 'w:sz');
        const size = sz ? parseInt(Ox.attr(sz, 'w:val'), 10) : NaN;
        if (size > 0 && size < 4) return 'a font size of ' + size / 2 + ' pt';
        const colour = textColour(rPr);
        if (colour) {
            const bg = backgroundFor(run, paragraph, page);
            if (colour === bg) return colour === 'FFFFFF' ? 'white text on a white background' : 'text colour ' + colour + ' equal to its background';
        }
        return '';
    }

    function authorLabel(node) {
        const a = Ox.attr(node, 'w:author');
        const d = Ox.attr(node, 'w:date');
        return (a ? ' by ' + a : '') + (d ? ' on ' + d.slice(0, 10) : '');
    }

    /** Scans the body of one part (document, header, footer, notes). */
    async function scanBody(tree, run, label, entry, styles, hyperlinkTargets, page, state) {
        let counter = 0;
        const paragraphs = Xml.find(tree.root, 'w:p');
        const insertions = new Map();
        let visited = 0;
        for (const p of paragraphs) {
            counter++;
            if (++visited % 400 === 0) await run.tick();
            if (run.findings.length >= run.maxFindings) break;
            const where = label + ', paragraph ' + counter;
            const location = { paragraph: counter, entry };
            const groups = new Map();
            const runs = Xml.find(p, 'w:r');
            for (const r of runs) {
                const deleted = ancestorNamed(r, 'w:del') || ancestorNamed(r, 'w:moveFrom');
                const text = runText(r);
                if (!text.trim() || deleted) continue;
                const reason = hiddenReason(r, p, styles, page);
                if (reason) groups.set(reason, (groups.get(reason) || '') + text);
            }
            for (const [reason, text] of groups) {
                run.add({ severity: 'warning', category: 'hidden-text', where, location, summary: 'Text hidden by ' + reason + ' (' + Core.plural(text.trim().length, 'character') + ')', excerpt: text.trim() });
                await Text.scanText(text, run, { where, location, hidden: true, label: 'in hidden text' });
            }
            // A paragraph mark that is hidden joins the paragraph to the next one.
            const pPr = Xml.child(p, 'w:pPr');
            const markRPr = pPr && Xml.child(pPr, 'w:rPr');
            if (markRPr && on(Xml.child(markRPr, 'w:vanish')) && runs.length) {
                run.add({ severity: 'info', category: 'hidden-text', where, location, summary: 'The paragraph mark is hidden, so this paragraph runs into the next one', excerpt: runs.map(runText).join('') });
            }
            // Visible text: the generic scanners (invisible characters, tag characters, direction controls, wording).
            const visibleText = runs.filter((r) => !(ancestorNamed(r, 'w:del') || ancestorNamed(r, 'w:moveFrom'))).map((r) => (groups.size && hiddenReason(r, p, styles, page) ? '' : runText(r))).join('');
            if (visibleText) await Text.scanText(visibleText, run, { where, location, hidden: false });
            // Tracked changes.
            for (const del of Xml.find(p, ['w:del', 'w:moveFrom'])) {
                if (state.deletions >= MAX_DELETIONS) break;
                const text = Xml.find(del, 'w:delText').map((t) => Xml.textOf(t)).join('') || runText(del);
                if (!text.trim()) continue;
                state.deletions++;
                run.add({ severity: 'warning', category: 'tracked-change', where, location, summary: 'Tracked deletion' + authorLabel(del) + ': text that is removed on screen but still stored in the file', excerpt: text });
                await Text.scanText(text, run, { where, location, hidden: true, label: 'in a tracked deletion' });
            }
            for (const ins of Xml.find(p, ['w:ins', 'w:moveTo'])) {
                const text = runText(ins);
                if (!text.trim()) continue;
                const key = Ox.attr(ins, 'w:author') || 'unknown author';
                const entryInfo = insertions.get(key) || { count: 0, first: text, where, location };
                entryInfo.count++;
                insertions.set(key, entryInfo);
            }
            // Hyperlinks whose text names another host.
            for (const link of Xml.find(p, 'w:hyperlink')) {
                const rid = Ox.attr(link, 'r:id');
                const target = rid ? hyperlinkTargets.get(rid) : undefined;
                if (!target) continue;
                const scheme = Core.urlScheme(target);
                if (scheme === 'javascript' || scheme === 'vbscript' || scheme === 'data') run.add({ severity: 'suspicious', category: 'dangerous-url', where, location, summary: scheme + ': address in a hyperlink', excerpt: target });
                const mismatch = Core.linkMismatch(runText(link), target);
                if (mismatch) run.add({ severity: 'warning', category: 'link-mismatch', where, location, summary: 'Link text shows ' + mismatch.shown + ' but the link goes to ' + mismatch.target, excerpt: target });
            }
            // Alternative text of pictures and shapes.
            for (const d of Xml.find(p, ['wp:docPr', 'pic:cNvPr', 'v:shape', 'v:imagedata', 'wps:cNvPr'])) {
                await Ox.altText(run, Ox.attr(d, 'descr') || Ox.attr(d, 'alt') || '', where, location, 'Alternative text');
                await Ox.altText(run, Ox.attr(d, 'title') || Ox.attr(d, 'o:title') || '', where, location, 'Title');
            }
            // Field codes.
            const instr = Xml.find(p, ['w:instrText', 'w:fldSimple']).map((n) => (n.name === 'w:fldSimple' ? Ox.attr(n, 'w:instr') || '' : Xml.textOf(n))).join(' ');
            if (instr) {
                const dde = /\b(?:DDEAUTO|DDE)\b/i.exec(instr);
                if (dde) run.add({ severity: 'suspicious', category: 'macro', where, location, summary: 'A field code starts another program (' + dde[0].toUpperCase() + ')', excerpt: instr });
                else if (/\bMACROBUTTON\b/i.test(instr)) run.add({ severity: 'warning', category: 'macro', where, location, summary: 'A field code runs a macro when clicked (MACROBUTTON)', excerpt: instr });
                else if (/\b(?:INCLUDETEXT|INCLUDEPICTURE|LINK|IMPORT)\b[^\n]{0,200}(?:https?:|\\\\|file:)/i.test(instr)) run.add({ severity: 'warning', category: 'external-reference', where, location, summary: 'A field code pulls content from outside the file', excerpt: instr });
            }
            // Legacy form fields.
            for (const ff of Xml.find(p, 'w:ffData')) {
                const name = Ox.attr(Xml.child(ff, 'w:name'), 'w:val') || '';
                const pieces = [];
                const def = Xml.find(ff, 'w:default')[0];
                if (def && Ox.attr(def, 'w:val')) pieces.push('default: ' + Ox.attr(def, 'w:val'));
                for (const h of Xml.find(ff, ['w:helpText', 'w:statusText'])) if (Ox.attr(h, 'w:val')) pieces.push(h.name.slice(2) + ': ' + Ox.attr(h, 'w:val'));
                for (const li of Xml.find(ff, 'w:listEntry')) if (Ox.attr(li, 'w:val')) pieces.push('choice: ' + Ox.attr(li, 'w:val'));
                if (!pieces.length && !name) continue;
                const text = pieces.join('; ');
                run.add({ severity: 'info', category: 'form-field', where, location, summary: 'Form field' + (name ? ' "' + name + '"' : '') + ' with help, default or choice text', excerpt: text });
                await Text.scanText(text, run, { where, location, hidden: true, label: 'in a form field' });
            }
        }
        for (const [author, info] of insertions) {
            run.add({ severity: 'info', category: 'tracked-change', where: info.where, location: info.location, summary: Core.plural(info.count, 'tracked insertion') + ' by ' + author + ' (first one shown)', excerpt: info.first });
        }
        // Content controls with placeholder text or data binding.
        for (const sdt of Xml.find(tree.root, 'w:sdt')) {
            const pr = Xml.child(sdt, 'w:sdtPr');
            if (!pr) continue;
            const placeholder = Xml.child(pr, 'w:showingPlcHdr');
            const binding = Xml.child(pr, 'w:dataBinding');
            if (!placeholder && !binding) continue;
            const content = Xml.child(sdt, 'w:sdtContent');
            const text = content ? Xml.textOf(content).trim() : '';
            const tag = Ox.attr(Xml.child(pr, 'w:alias'), 'w:val') || Ox.attr(Xml.child(pr, 'w:tag'), 'w:val') || '';
            const where = label + (tag ? ', content control "' + tag + '"' : ', a content control');
            run.add({ severity: 'info', category: 'form-field', where, location: { entry }, summary: binding ? 'Content control bound to custom XML data; the text shown can differ from the data' : 'Content control still showing placeholder text', excerpt: text });
            if (text) await Text.scanText(text, run, { where, location: { entry }, hidden: Boolean(binding), label: 'in a content control' });
        }
        state.paragraphs += counter;
    }

    async function scanComments(tree, run) {
        let n = 0;
        for (const c of Xml.find(tree.root, 'w:comment')) {
            if (n++ >= MAX_COMMENTS) { run.cover({ notChecked: ['comments after the first ' + MAX_COMMENTS] }); break; }
            const text = Xml.find(c, 'w:t').map((t) => Xml.textOf(t)).join('').trim();
            if (!text) continue;
            const where = 'Comment ' + (Ox.attr(c, 'w:id') || n);
            run.add({ severity: 'info', category: 'comment', where, location: { entry: 'word/comments.xml' }, summary: 'Comment' + authorLabel(c) + ' (' + Core.plural(text.length, 'character') + ')', excerpt: text });
            await Text.scanText(text, run, { where, location: { entry: 'word/comments.xml' }, hidden: true, label: 'in a comment' });
        }
    }

    async function scanDocx(input, run) {
        run.scanner = 'word';
        const pkg = await Ox.openPackage(input.libs && input.libs.JSZip, input.bytes, run);
        if (!pkg) return;
        const styles = styleSets(await Ox.readXml(pkg, 'word/styles.xml', run));
        const docRels = await Ox.relationships(pkg, 'word/document.xml', run);
        const hyperlinkTargets = new Map(docRels.filter((r) => r.type === 'hyperlink' && r.external).map((r) => [r.id, r.target]));
        const state = { deletions: 0, paragraphs: 0 };
        const parts = [['word/document.xml', 'Body']];
        const header = pkg.names.filter((n) => /^word\/header\d*\.xml$/.test(n)).sort();
        const footer = pkg.names.filter((n) => /^word\/footer\d*\.xml$/.test(n)).sort();
        header.forEach((n, i) => parts.push([n, 'Header ' + (i + 1)]));
        footer.forEach((n, i) => parts.push([n, 'Footer ' + (i + 1)]));
        if (pkg.names.includes('word/footnotes.xml')) parts.push(['word/footnotes.xml', 'Footnotes']);
        if (pkg.names.includes('word/endnotes.xml')) parts.push(['word/endnotes.xml', 'Endnotes']);
        for (const [name, label] of parts.slice(0, MAX_PARTS)) {
            const tree = await Ox.readXml(pkg, name, run);
            if (!tree) continue;
            let page = '';
            if (name === 'word/document.xml') {
                const bg = Xml.find(tree.root, 'w:background')[0];
                page = bg ? Ox.hexColour(Ox.attr(bg, 'w:color')) : '';
            }
            await scanBody(tree, run, label, name, styles, hyperlinkTargets, page, state);
            await run.tick();
        }
        const comments = await Ox.readXml(pkg, 'word/comments.xml', run);
        if (comments) await scanComments(comments, run);
        const settings = await Ox.readXml(pkg, 'word/settings.xml', run);
        if (settings) {
            for (const v of Xml.find(settings.root, 'w:docVar')) {
                const value = Ox.attr(v, 'w:val') || '';
                if (!value) continue;
                const where = 'Document variable ' + (Ox.attr(v, 'w:name') || '?');
                run.add({ severity: 'info', category: 'metadata', where, location: { entry: 'word/settings.xml' }, summary: 'Document variable stored in the file (' + Core.plural(value.length, 'character') + ')', excerpt: value });
                await Text.scanText(value, run, { where, location: { entry: 'word/settings.xml' }, hidden: true, label: 'in a document variable' });
            }
        }
        await Ox.documentProperties(pkg, run);
        await Ox.customXml(pkg, run);
        await Ox.externalRelationships(pkg, run);
        await Ox.packageParts(pkg, run);
        run.cover({
            checked: ['hidden runs (w:vanish, hiding styles)', 'font sizes under 2 pt', 'text colour equal to run, paragraph, cell, table or page shading', 'tracked insertions and deletions', 'comments', 'headers, footers, footnotes and endnotes', 'document properties and custom properties', 'alternative text and titles', 'form fields and content controls', 'hidden paragraph marks', 'document variables', 'field codes (DDE, MACROBUTTON, INCLUDETEXT)', 'hyperlinks whose text differs from the target', 'custom XML data'],
            notChecked: ['text covered by a shape or picture', 'colours from theme tints and conditional table styles', 'text boxes drawn with VML in older files beyond their alternative text', 'the code in macros and embedded objects', 'text in embedded or linked documents'],
        });
    }

    return { scanDocx, hiddenReason, on };
});
