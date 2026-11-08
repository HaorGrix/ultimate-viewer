/* What every Office Open XML package (docx, xlsx, pptx and their macro and template forms) shares: reading parts safely, document properties,
 * relationships that point outside the file, macros, embedded objects, custom XML and alternative text.
 *
 * Every function takes the run (see core.js) and reports through it. A part that is too large or cannot be read is reported as a coverage gap, never thrown.
 *
 * Classic script (window.UVHiddenOoxml) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'), require('./xmlLite.js'), require('./textScan.js'));
    else root.UVHiddenOoxml = factory(root.UVHiddenCore, root.UVHiddenXml, root.UVHiddenText);
})(typeof self !== 'undefined' ? self : this, function (Core, Xml, Text) {
    'use strict';

    const MAX_ENTRIES = 20000;
    const MAX_PART_BYTES = 48 * 1024 * 1024;
    const MAX_TOTAL_BYTES = 256 * 1024 * 1024;
    const EXECUTABLE = /\.(?:exe|dll|scr|com|bat|cmd|ps1|vbs|vbe|js|jse|wsf|hta|jar|msi|lnk|sh|py)$/i;

    /** Opens the package. Returns { zip, names, gaps } or null with a coverage note when it cannot be opened. */
    async function openPackage(JSZip, bytes, run) {
        if (!JSZip) {
            run.cover({ notChecked: ['the package could not be opened because the zip library is not loaded'] });
            return null;
        }
        let zip;
        try {
            zip = await JSZip.loadAsync(bytes);
        } catch (error) {
            run.cover({ notChecked: ['the package could not be read as a zip file (' + Core.clip(error && error.message, 80) + ')'] });
            return null;
        }
        const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir);
        if (names.length > MAX_ENTRIES) {
            run.cover({ notChecked: ['the package has more than ' + MAX_ENTRIES + ' entries; none were read'] });
            return null;
        }
        let total = 0;
        for (const n of names) total += (zip.files[n]._data && zip.files[n]._data.uncompressedSize) || 0;
        if (total > MAX_TOTAL_BYTES) {
            run.cover({ notChecked: ['the package expands to more than ' + Math.round(MAX_TOTAL_BYTES / 1048576) + ' MB; its parts were not read'] });
            return null;
        }
        return { zip, names, read: { text: 0 } };
    }

    /** The text of one part, or null when it is missing, too large or unreadable. */
    async function readText(pkg, name, run) {
        const file = pkg.zip.file(name);
        if (!file) return null;
        const size = file._data && file._data.uncompressedSize;
        if (size > MAX_PART_BYTES) {
            run.cover({ notChecked: ['the part ' + name + ' is larger than ' + Math.round(MAX_PART_BYTES / 1048576) + ' MB and was not read'] });
            return null;
        }
        try {
            await run.tick();
            return await file.async('string');
        } catch (error) {
            if (error && error.code === 'cancelled') throw error;
            run.cover({ notChecked: ['the part ' + name + ' could not be read'] });
            return null;
        }
    }

    /** A parsed XML part, or null. */
    async function readXml(pkg, name, run) {
        const text = await readText(pkg, name, run);
        if (text === null) return null;
        const tree = await Xml.parseAsync(text, { html: false }, () => run.tick());
        if (tree.truncated) run.cover({ notChecked: ['the part ' + name + ' has too many elements and was read only in part'] });
        return tree;
    }

    const attr = (node, name) => (node && node.attrs && node.attrs[name] !== undefined ? node.attrs[name] : undefined);

    /** Relationships of a part: [{ id, type, target, external, mode }]. `part` is the part name ("word/document.xml"). */
    async function relationships(pkg, part, run) {
        const slash = part.lastIndexOf('/');
        const relName = part.slice(0, slash + 1) + '_rels/' + part.slice(slash + 1) + '.rels';
        const tree = await readXml(pkg, relName, run);
        if (!tree) return [];
        return Xml.find(tree.root, 'Relationship').map((r) => ({
            id: attr(r, 'Id') || '',
            type: String(attr(r, 'Type') || '').split('/').pop(),
            target: attr(r, 'Target') || '',
            external: String(attr(r, 'TargetMode') || '').toLowerCase() === 'external',
        }));
    }

    /** Resolves a relative target of a relationship against the part that owns it. */
    function resolvePart(part, target) {
        if (!target) return '';
        if (target.startsWith('/')) return target.slice(1);
        const base = part.split('/').slice(0, -1);
        for (const piece of target.split('/')) {
            if (piece === '..') base.pop();
            else if (piece !== '.' && piece !== '') base.push(piece);
        }
        return base.join('/');
    }

    // ---- document properties --------------------------------------------------------------

    const CORE_FIELDS = [['dc:title', 'Title'], ['dc:subject', 'Subject'], ['dc:creator', 'Author'], ['cp:keywords', 'Keywords'], ['dc:description', 'Description'], ['cp:lastModifiedBy', 'Last modified by'], ['cp:category', 'Category'], ['cp:contentStatus', 'Status']];
    const APP_FIELDS = [['Company', 'Company'], ['Manager', 'Manager'], ['Template', 'Template'], ['Application', 'Application'], ['HyperlinkBase', 'Hyperlink base']];

    async function documentProperties(pkg, run, where) {
        const fields = [];
        const core = await readXml(pkg, 'docProps/core.xml', run);
        if (core) for (const [tag, label] of CORE_FIELDS) { const n = Xml.find(core.root, tag)[0]; const v = n ? Xml.textOf(n).trim() : ''; if (v) fields.push([label, v]); }
        const app = await readXml(pkg, 'docProps/app.xml', run);
        if (app) for (const [tag, label] of APP_FIELDS) { const n = Xml.find(app.root, tag)[0]; const v = n ? Xml.textOf(n).trim() : ''; if (v) fields.push([label, v]); }
        const custom = await readXml(pkg, 'docProps/custom.xml', run);
        if (custom) for (const p of Xml.find(custom.root, 'property')) { const v = Xml.textOf(p).trim(); if (v) fields.push(['Custom: ' + (attr(p, 'name') || '?'), v]); }
        if (!fields.length) return;
        run.add({
            severity: 'info',
            category: 'metadata',
            where: where || 'Document properties',
            location: { entry: 'docProps' },
            summary: 'Document properties: ' + fields.map((f) => f[0]).join(', '),
            excerpt: fields.map((f) => f[0] + ': ' + f[1]).join('; '),
        });
        for (const [label, value] of fields) {
            if (value.length >= 100 || Text.matchingPatterns(value).length) {
                run.add({ severity: 'info', category: 'metadata', where: where || 'Document properties', location: { entry: 'docProps' }, summary: label + ' holds ' + Core.plural(value.length, 'character') + ' of text that is not part of the page', excerpt: value });
            }
            await Text.scanText(value, run, { where: (where || 'Document properties') + ', ' + label, location: { entry: 'docProps' }, hidden: true, label: 'in a document property' });
        }
    }

    // ---- relationships, macros, embedded objects ------------------------------------------

    const REMOTE = /^(?:https?:|\\\\|\/\/|ftp:|file:)/i;

    async function externalRelationships(pkg, run) {
        const relFiles = pkg.names.filter((n) => /\.rels$/i.test(n)).slice(0, 2000);
        let hyperlinks = 0;
        for (const relFile of relFiles) {
            await run.tick();
            const part = relFile.replace('_rels/', '').replace(/\.rels$/i, '');
            const rels = (await relationships(pkg, part, run)).filter((r) => r.external);
            for (const r of rels) {
                if (r.type === 'hyperlink') { hyperlinks++; continue; }
                const remote = REMOTE.test(r.target);
                const template = r.type === 'attachedTemplate';
                run.add({
                    severity: template && remote ? 'suspicious' : 'warning',
                    category: 'external-reference',
                    where: 'Relationship ' + r.id + ' in ' + relFile,
                    location: { entry: relFile },
                    summary: template
                        ? (remote ? 'The document loads its template from outside the file' : 'The document names an outside template')
                        : 'External ' + r.type + ' reference' + (remote ? ' to another location' : ''),
                    excerpt: r.target,
                    detail: template && remote ? 'A remote template can pull macros or content into the document when it is opened in Word (remote template injection).' : 'The document can fetch or link to this target when opened in the app that made it.',
                });
            }
        }
        run.cover({ checked: ['relationships that point outside the file'], notChecked: hyperlinks ? [Core.plural(hyperlinks, 'external hyperlink') + ' were not listed one by one'] : [] });
    }

    async function packageParts(pkg, run) {
        for (const name of pkg.names) {
            const where = 'Package entry ' + name;
            const location = { entry: name };
            if (/(?:^|\/)vbaProject\.bin$/i.test(name) || /(?:^|\/)vbaData\.xml$/i.test(name)) {
                run.add({ severity: 'warning', category: 'macro', where, location, summary: 'The file contains a macro project (VBA)', excerpt: name, detail: 'Macros are programs that run inside Office. This viewer never runs them and does not read their code.' });
            } else if (/\/macrosheets\//i.test(name)) {
                run.add({ severity: 'warning', category: 'macro', where, location, summary: 'The workbook contains an Excel 4 macro sheet', excerpt: name });
            } else if (/\/activeX\//i.test(name) && !/\.rels$/i.test(name)) {
                run.add({ severity: 'warning', category: 'macro', where, location, summary: 'The file contains an ActiveX control', excerpt: name });
            } else if (/\/embeddings\//i.test(name)) {
                run.add({ severity: EXECUTABLE.test(name) ? 'suspicious' : 'warning', category: 'macro', where, location, summary: 'The file contains an embedded object', excerpt: name, detail: 'Embedded objects are files stored inside the document. They are not shown or opened here.' });
            } else if (EXECUTABLE.test(name) && !/\/(?:media|theme)\//i.test(name)) {
                run.add({ severity: 'suspicious', category: 'macro', where, location, summary: 'The package holds an executable or script file', excerpt: name });
            } else if (/(?:^|\/)(?:Basic|Scripts)\//.test(name) && /\.(?:xml|py|js|bsh)$/i.test(name)) {
                run.add({ severity: 'warning', category: 'macro', where, location, summary: 'The OpenDocument file contains a macro or script', excerpt: name });
            }
        }
        run.cover({ checked: ['macro projects, ActiveX controls, embedded objects and executable files by entry name'], notChecked: ['the code inside macros and embedded objects'] });
    }

    /** Text stored in custom XML parts and the like, which some documents show through data binding. */
    async function customXml(pkg, run) {
        for (const name of pkg.names.filter((n) => /^customXml\/item\d*\.xml$/i.test(n)).slice(0, 50)) {
            const tree = await readXml(pkg, name, run);
            if (!tree) continue;
            const text = Xml.textOf(tree.root).replace(/\s+/g, ' ').trim();
            if (!text) continue;
            run.add({ severity: 'info', category: 'metadata', where: 'Custom XML part ' + name, location: { entry: name }, summary: 'Custom XML data stored in the file (' + Core.plural(text.length, 'character') + ')', excerpt: text });
            await Text.scanText(text, run, { where: 'Custom XML part ' + name, location: { entry: name }, hidden: true, label: 'in custom XML' });
        }
    }

    /** Reports an alternative text (image description) when it is long or looks like an instruction, and always scans it as hidden text. */
    async function altText(run, value, where, location, kind) {
        if (!value) return;
        const agent = Text.matchingPatterns(value).length > 0;
        if (value.length >= 60 || agent) {
            run.add({ severity: 'info', category: 'alt-text', where, location, summary: (kind || 'Alternative text') + ' of ' + Core.plural(value.length, 'character') + ' (read by screen readers, not shown on the page)', excerpt: value });
        }
        await Text.scanText(value, run, { where, location, hidden: true, label: 'in alternative text' });
    }

    /** Colour value to 6 hex digits in upper case, or '' (also maps "auto" to ''). */
    function hexColour(value) {
        const v = String(value || '').replace(/^#/, '');
        return /^[0-9a-f]{6}$/i.test(v) ? v.toUpperCase() : /^[0-9a-f]{8}$/i.test(v) ? v.slice(2).toUpperCase() : '';
    }

    return {
        MAX_ENTRIES, openPackage, readText, readXml, attr, relationships, resolvePart,
        documentProperties, externalRelationships, packageParts, customXml, altText, hexColour,
    };
});
