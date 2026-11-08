/* Spreadsheet scanner (xlsx, xlsm, xltx, xltm; ods; xls through the SheetJS library when it is loaded).
 *
 * Reports hidden and very hidden sheets, hidden rows and columns that hold data, cell comments and threaded comments, cells whose font is white on
 * a white or same-colour fill or smaller than 2 pt, number formats that hide values (;;;), cells far outside the block of real data, defined names
 * that are hidden or point outside the workbook, external links and data connections, data validation messages, drawing alternative text,
 * macros and document properties.
 *
 * The sheet XML is read as a stream of tags (no tree), because a sheet can hold millions of cells.
 *
 * Classic script (window.UVHiddenExcel) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'), require('./xmlLite.js'), require('./textScan.js'), require('./ooxmlShared.js'));
    else root.UVHiddenExcel = factory(root.UVHiddenCore, root.UVHiddenXml, root.UVHiddenText, root.UVHiddenOoxml);
})(typeof self !== 'undefined' ? self : this, function (Core, Xml, Text, Ox) {
    'use strict';

    const MAX_CELLS = 6000000;
    const SAMPLE = 5;
    const MAX_COORDS = 200000;

    // ---- shared strings and styles --------------------------------------------------------

    function sharedStrings(text) {
        const out = [];
        let pos = 0;
        while (out.length < 2000000) {
            const open = text.indexOf('<si', pos);
            if (open < 0) break;
            const after = text[open + 3];
            if (after !== '>' && after !== ' ' && after !== '/') { pos = open + 3; continue; }
            const close = text.indexOf('</si>', open);
            const stop = close < 0 ? text.length : close;
            const inner = text.slice(open, stop).replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
            let value = '';
            const re = /<t(?:\s[^>]*)?>([^<]*)<\/t>/g;
            let m;
            while ((m = re.exec(inner))) value += Xml.decodeEntities(m[1]);
            out.push(value);
            pos = close < 0 ? text.length : close + 5;
        }
        return out;
    }

    const colourOf = (node) => {
        if (!node) return { rgb: '', theme: '' };
        const theme = Ox.attr(node, 'theme');
        const tint = Ox.attr(node, 'tint');
        return { rgb: Ox.hexColour(Ox.attr(node, 'rgb')), theme: theme !== undefined && (tint === undefined || parseFloat(tint) === 0) ? theme : '' };
    };
    const isWhite = (c) => c.rgb === 'FFFFFF' || c.theme === '0';

    function emptySection(section) {
        return /^[\s_*]*(?:""|)[\s_*]*$/.test(section);
    }

    /** Per cell style index: what makes a value in that style hard to see. */
    function styleFlags(tree) {
        const flags = [];
        if (!tree) return flags;
        const fmts = new Map();
        for (const n of Xml.find(tree.root, 'numFmt')) fmts.set(Ox.attr(n, 'numFmtId'), Ox.attr(n, 'formatCode') || '');
        const fonts = Xml.find(Xml.child(tree.root.children.find((c) => c.name === 'styleSheet') || tree.root, 'fonts') || tree.root, 'font').map((f) => ({ sz: parseFloat(Ox.attr(Xml.child(f, 'sz'), 'val')), colour: colourOf(Xml.child(f, 'color')) }));
        const fillsRoot = Xml.find(tree.root, 'fills')[0];
        const fills = fillsRoot ? fillsRoot.children.filter((f) => f.name === 'fill').map((f) => {
            const pattern = Xml.child(f, 'patternFill');
            if (!pattern || Ox.attr(pattern, 'patternType') !== 'solid') return { rgb: '', theme: '', none: true };
            return Object.assign(colourOf(Xml.child(pattern, 'fgColor')), { none: false });
        }) : [];
        const xfsRoot = Xml.find(tree.root, 'cellXfs')[0];
        const xfs = xfsRoot ? xfsRoot.children.filter((x) => x.name === 'xf') : [];
        xfs.forEach((xf, index) => {
            const reasons = [];
            const font = fonts[parseInt(Ox.attr(xf, 'fontId') || '0', 10)];
            const fill = fills[parseInt(Ox.attr(xf, 'fillId') || '0', 10)];
            const fmtId = Ox.attr(xf, 'numFmtId') || '0';
            const code = fmts.get(fmtId) || '';
            if (font) {
                if (font.sz > 0 && font.sz < 2) reasons.push('tiny font (' + font.sz + ' pt)');
                const background = fill && !fill.none ? fill : { rgb: 'FFFFFF', theme: '' };
                if (isWhite(font.colour) && (isWhite(background) || !fill || fill.none)) reasons.push('white text on a white fill');
                else if (font.colour.rgb && font.colour.rgb === background.rgb) reasons.push('text colour equal to the cell fill');
            }
            if (code) {
                const sections = code.split(';');
                if (sections.length >= 4 && sections.every(emptySection)) reasons.push('number format "' + code + '" hides every value');
                else if (sections.length >= 2 && sections.slice(0, 3).every(emptySection)) reasons.push('number format "' + code + '" hides numbers');
            }
            if (reasons.length) flags[index] = reasons;
        });
        return flags;
    }

    // ---- sheet streaming ------------------------------------------------------------------

    function cellParts(ref) {
        const m = /^([A-Z]{1,3})(\d{1,7})$/.exec(ref || '');
        return m ? { col: Core.columnNumber(m[1]), row: parseInt(m[2], 10) } : null;
    }

    function parseCols(text, end) {
        const ranges = [];
        const open = text.indexOf('<cols');
        if (open < 0 || open > end) return ranges;
        const close = text.indexOf('</cols>', open);
        const block = text.slice(open, close < 0 ? end : close);
        let at = 0;
        while ((at = block.indexOf('<col ', at)) >= 0) {
            const tag = Xml.readTag(block, at, false);
            if (!tag) break;
            at = tag.end;
            if (/^(?:1|true)$/i.test(tag.attrs.hidden || '')) ranges.push([parseInt(tag.attrs.min, 10), parseInt(tag.attrs.max, 10)]);
        }
        return ranges.filter(([a, b]) => a > 0 && b >= a);
    }

    const inRanges = (ranges, col) => ranges.some(([a, b]) => col >= a && col <= b);

    /** Streams a worksheet. Calls `onCell(cell)` for every cell with a value: { ref, col, row, style, type, value, rowHidden }. */
    async function streamSheet(text, run, onCell) {
        const dataStart = text.indexOf('<sheetData');
        const dataEnd = text.indexOf('</sheetData>');
        if (dataStart < 0) return { cells: 0, tailAt: text.length, hiddenCols: [] };
        const hiddenCols = parseCols(text, dataStart);
        let pos = dataStart;
        let rowHidden = false;
        let rowIndex = 0;
        let cells = 0;
        let nextRow = -2;
        let nextCell = -2;
        const limit = dataEnd < 0 ? text.length : dataEnd;
        while (pos < limit) {
            if (nextRow !== -1 && nextRow < pos) nextRow = text.indexOf('<row', pos);
            if (nextCell !== -1 && nextCell < pos) nextCell = text.indexOf('<c ', pos);
            const r = nextRow < 0 ? Infinity : nextRow;
            const c = nextCell < 0 ? Infinity : nextCell;
            const at = Math.min(r, c);
            if (at === Infinity || at >= limit) break;
            if (at === r) {
                const tag = Xml.readTag(text, at, false);
                if (!tag) { pos = at + 4; continue; }
                rowHidden = /^(?:1|true)$/i.test(tag.attrs.hidden || '');
                rowIndex = tag.attrs.r ? parseInt(tag.attrs.r, 10) : rowIndex + 1;
                pos = tag.end;
                continue;
            }
            const tag = Xml.readTag(text, at, false);
            if (!tag) { pos = at + 3; continue; }
            pos = tag.end;
            let value = '';
            let hasValue = false;
            if (!tag.selfClosing) {
                const close = text.indexOf('</c>', pos);
                const inner = text.slice(pos, close < 0 ? Math.min(limit, pos + 40000) : Math.min(close, pos + 40000));
                const v = /<v>([^<]*)<\/v>/.exec(inner);
                if (v) { value = Xml.decodeEntities(v[1]); hasValue = value !== ''; }
                else if (inner.indexOf('<is') >= 0) {
                    const re = /<t(?:\s[^>]*)?>([^<]*)<\/t>/g;
                    let m;
                    while ((m = re.exec(inner))) value += Xml.decodeEntities(m[1]);
                    hasValue = value !== '';
                }
                pos = close < 0 ? limit : close + 4;
            }
            if (++cells > MAX_CELLS) { run.cover({ notChecked: ['cells after the first ' + MAX_CELLS + ' in a sheet'] }); break; }
            if (cells % 4000 === 0) await run.tick();
            if (!hasValue) continue;
            const parts = cellParts(tag.attrs.r) || { col: 0, row: rowIndex };
            onCell({ ref: tag.attrs.r || '', col: parts.col, row: parts.row, style: parseInt(tag.attrs.s || '0', 10), type: tag.attrs.t || 'n', value, rowHidden, colHidden: inRanges(hiddenCols, parts.col) });
        }
        return { cells, tailAt: dataEnd < 0 ? text.length : dataEnd, hiddenCols };
    }

    // ---- comments, validation, links ------------------------------------------------------

    async function sheetExtras(pkg, run, partName, sheetName, tailText, rels, hiddenSheet) {
        const where = (cell) => 'Sheet ' + sheetName + (cell ? ', cell ' + cell : '');
        const loc = (cell) => (cell ? { sheet: sheetName, cell } : { sheet: sheetName });
        const tail = await Xml.parseAsync(tailText, { html: false }, () => run.tick());
        for (const dv of Xml.find(tail.root, 'dataValidation')) {
            const pieces = ['errorTitle', 'error', 'promptTitle', 'prompt'].map((k) => Ox.attr(dv, k)).filter(Boolean);
            if (!pieces.length) continue;
            const cell = (Ox.attr(dv, 'sqref') || '').split(' ')[0];
            const text = pieces.join(' | ');
            run.add({ severity: 'info', category: 'comment', where: where(cell), location: loc(cell.split(':')[0]), summary: 'Data validation message (shown when the cell is selected or a value is rejected)', excerpt: text });
            await Text.scanText(text, run, { where: where(cell), location: loc(cell.split(':')[0]), hidden: true, label: 'in a data validation message' });
        }
        const targets = new Map(rels.filter((r) => r.type === 'hyperlink' && r.external).map((r) => [r.id, r.target]));
        for (const h of Xml.find(tail.root, 'hyperlink')) {
            const cell = Ox.attr(h, 'ref') || '';
            const tip = Ox.attr(h, 'tooltip') || '';
            const target = targets.get(Ox.attr(h, 'r:id')) || '';
            const scheme = Core.urlScheme(target);
            if (scheme === 'javascript' || scheme === 'vbscript' || scheme === 'data') run.add({ severity: 'suspicious', category: 'dangerous-url', where: where(cell), location: loc(cell.split(':')[0]), summary: scheme + ': address in a hyperlink', excerpt: target });
            const mismatch = Core.linkMismatch(Ox.attr(h, 'display') || '', target);
            if (mismatch) run.add({ severity: 'warning', category: 'link-mismatch', where: where(cell), location: loc(cell.split(':')[0]), summary: 'Link text shows ' + mismatch.shown + ' but the link goes to ' + mismatch.target, excerpt: target });
            if (tip) await Text.scanText(tip, run, { where: where(cell), location: loc(cell.split(':')[0]), hidden: true, label: 'in a hyperlink tooltip' });
        }
        for (const rel of rels) {
            const target = Ox.resolvePart(partName, rel.target);
            if (rel.type === 'comments') {
                const tree = await Ox.readXml(pkg, target, run);
                if (!tree) continue;
                const authors = Xml.find(tree.root, 'author').map((a) => Xml.textOf(a));
                for (const c of Xml.find(tree.root, 'comment')) {
                    const text = Xml.find(c, 't').map((t) => Xml.textOf(t)).join('').trim();
                    if (!text) continue;
                    const cell = Ox.attr(c, 'ref') || '';
                    const author = authors[parseInt(Ox.attr(c, 'authorId') || '-1', 10)];
                    run.add({ severity: 'info', category: 'comment', where: where(cell), location: loc(cell), summary: 'Cell comment' + (author ? ' by ' + author : '') + ' (' + Core.plural(text.length, 'character') + ')', excerpt: text });
                    await Text.scanText(text, run, { where: where(cell), location: loc(cell), hidden: true, label: 'in a cell comment' });
                }
            } else if (rel.type === 'threadedComments') {
                const tree = await Ox.readXml(pkg, target, run);
                if (!tree) continue;
                for (const c of Xml.find(tree.root, 'threadedComment')) {
                    const text = Xml.textOf(Xml.child(c, 'text') || c).trim();
                    if (!text) continue;
                    const cell = Ox.attr(c, 'ref') || '';
                    run.add({ severity: 'info', category: 'comment', where: where(cell), location: loc(cell), summary: 'Threaded comment (' + Core.plural(text.length, 'character') + ')', excerpt: text });
                    await Text.scanText(text, run, { where: where(cell), location: loc(cell), hidden: true, label: 'in a threaded comment' });
                }
            } else if (rel.type === 'drawing') {
                const tree = await Ox.readXml(pkg, target, run);
                if (!tree) continue;
                for (const d of Xml.find(tree.root, ['xdr:cNvPr', 'cdr:cNvPr'])) {
                    await Ox.altText(run, Ox.attr(d, 'descr') || '', 'Sheet ' + sheetName + ', drawing', { sheet: sheetName }, 'Alternative text');
                    await Ox.altText(run, Ox.attr(d, 'title') || '', 'Sheet ' + sheetName + ', drawing', { sheet: sheetName }, 'Title');
                }
                for (const t of Xml.find(tree.root, 'a:t')) {
                    const text = Xml.textOf(t).trim();
                    if (text && hiddenSheet) await Text.scanText(text, run, { where: 'Sheet ' + sheetName + ', drawing text', location: { sheet: sheetName }, hidden: true });
                }
            }
        }
    }

    // ---- far cells ------------------------------------------------------------------------

    function percentile(sorted, p) {
        return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] : 0;
    }

    function farCells(coords) {
        if (coords.length < 12) return [];
        const rows = coords.map((c) => c.row).sort((a, b) => a - b);
        const cols = coords.map((c) => c.col).sort((a, b) => a - b);
        const rowLimit = percentile(rows, 0.95) + 200;
        const colLimit = percentile(cols, 0.95) + 20;
        return coords.filter((c) => c.row > rowLimit || c.col > colLimit);
    }

    // ---- workbook -------------------------------------------------------------------------

    /** Counts everything added but keeps only the first 50 items, so a sheet with a million hidden cells costs no memory. */
    function bucket() {
        return { count: 0, list: [], add(item) { this.count++; if (this.list.length < 50) this.list.push(item); } };
    }

    function describeCells(cells) {
        return cells.slice(0, SAMPLE).map((c) => c.ref + ': ' + Core.clip(c.text, 60)).join('; ');
    }

    async function scanXlsx(input, run) {
        run.scanner = 'excel';
        const pkg = await Ox.openPackage(input.libs && input.libs.JSZip, input.bytes, run);
        if (!pkg) return;
        const workbook = await Ox.readXml(pkg, 'xl/workbook.xml', run);
        if (!workbook) { run.cover({ notChecked: ['the workbook part is missing or unreadable'] }); return; }
        const wbRels = await Ox.relationships(pkg, 'xl/workbook.xml', run);
        const sstText = await Ox.readText(pkg, 'xl/sharedStrings.xml', run);
        const sst = sstText ? sharedStrings(sstText) : [];
        const flags = styleFlags(await Ox.readXml(pkg, 'xl/styles.xml', run));
        const interesting = new Map();
        const needsScan = (value) => {
            if (value.length < 8 && !/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\uD800-\uDBFF]/.test(value)) return false;
            return Text.matchingPatterns(value).length > 0 || /[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]|[\uDB40][\uDC00-\uDC7F]/.test(value) || / {120,}/.test(value);
        };
        const sheets = Xml.find(workbook.root, 'sheet');
        let seen = 0;
        for (const sheet of sheets) {
            const name = Ox.attr(sheet, 'name') || 'Sheet';
            const state = Ox.attr(sheet, 'state') || 'visible';
            const rel = wbRels.find((r) => r.id === Ox.attr(sheet, 'r:id'));
            const partName = rel ? Ox.resolvePart('xl/workbook.xml', rel.target) : '';
            const sheetHidden = state === 'hidden' || state === 'veryHidden';
            const text = partName ? await Ox.readText(pkg, partName, run) : null;
            if (++seen > 500) { run.cover({ notChecked: ['sheets after the first 500'] }); break; }
            const pending = [];
            const hiddenRowCells = bucket();
            const hiddenColCells = bucket();
            const reasonCells = new Map();
            const coords = [];
            let valueCells = 0;
            if (text) {
                const rels = partName ? await Ox.relationships(pkg, partName, run) : [];
                const stream = await streamSheet(text, run, (cell) => {
                    const display = cell.type === 's' ? (sst[parseInt(cell.value, 10)] || '') : cell.value;
                    const record = { ref: cell.ref, text: display, row: cell.row, col: cell.col };
                    valueCells++;
                    if (coords.length < MAX_COORDS) coords.push({ row: cell.row, col: cell.col, ref: cell.ref });
                    const hiddenHere = sheetHidden || cell.rowHidden || cell.colHidden;
                    if (cell.rowHidden) hiddenRowCells.add(record);
                    if (cell.colHidden && !cell.rowHidden) hiddenColCells.add(record);
                    for (const reason of flags[cell.style] || []) {
                        if (!reasonCells.has(reason)) reasonCells.set(reason, bucket());
                        reasonCells.get(reason).add(record);
                    }
                    const flagged = hiddenHere || flags[cell.style];
                    if (cell.type === 's' || cell.type === 'inlineStr' || cell.type === 'str') {
                        const key = cell.type === 's' ? 's' + cell.value : null;
                        let go = key !== null ? interesting.get(key) : undefined;
                        if (go === undefined) { go = needsScan(display); if (key !== null) interesting.set(key, go); }
                        if (go) pending.push({ ref: cell.ref, text: display, hidden: Boolean(flagged) });
                    }
                });
                const tailText = text.slice(stream.tailAt);
                if (tailText.length < 20000000) await sheetExtras(pkg, run, partName, name, tailText, rels, sheetHidden);
            }
            for (const p of pending.splice(0)) {
                await Text.scanText(p.text, run, { where: 'Sheet ' + name + ', cell ' + p.ref, location: { sheet: name, cell: p.ref }, hidden: p.hidden, label: 'in a cell' });
            }
            const count = valueCells;
            const firstCells = coords.slice(0, SAMPLE);
            if (sheetHidden) {
                run.add({
                    severity: 'warning',
                    category: 'hidden-sheet',
                    where: 'Sheet ' + name,
                    location: { sheet: name },
                    summary: (state === 'veryHidden' ? 'Very hidden sheet' : 'Hidden sheet') + ' "' + name + '" with ' + Core.plural(count, 'cell') + ' holding values' + (state === 'veryHidden' ? '. A very hidden sheet cannot be shown from the Unhide menu.' : ''),
                    excerpt: firstCells.map((c) => c.ref).join(', '),
                });
            }
            for (const [label, cells] of [['hidden rows', hiddenRowCells], ['hidden columns', hiddenColCells]]) {
                if (!cells.count) continue;
                const first = cells.list[0];
                run.add({ severity: 'warning', category: 'hidden-row-column', where: 'Sheet ' + name + ', cell ' + first.ref, location: { sheet: name, cell: first.ref }, summary: Core.plural(cells.count, 'cell') + ' with values in ' + label, excerpt: describeCells(cells.list) });
                for (const cell of cells.list.slice(0, 20)) await Text.scanText(cell.text, run, { where: 'Sheet ' + name + ', cell ' + cell.ref, location: { sheet: name, cell: cell.ref }, hidden: true, label: 'in ' + label });
            }
            for (const [reason, cells] of reasonCells) {
                const format = reason.startsWith('number format');
                const first = cells.list[0];
                run.add({ severity: 'warning', category: format ? 'cell-format' : 'hidden-text', where: 'Sheet ' + name + ', cell ' + first.ref, location: { sheet: name, cell: first.ref }, summary: Core.plural(cells.count, 'cell') + ' with values drawn with ' + reason, excerpt: describeCells(cells.list) });
                for (const cell of cells.list.slice(0, 50)) await Text.scanText(cell.text, run, { where: 'Sheet ' + name + ', cell ' + cell.ref, location: { sheet: name, cell: cell.ref }, hidden: true, label: 'in a hard-to-see cell' });
            }
            const far = farCells(coords);
            if (far.length) {
                const first = far[0];
                run.add({ severity: 'warning', category: 'far-cells', where: 'Sheet ' + name + ', cell ' + first.ref, location: { sheet: name, cell: first.ref }, summary: Core.plural(far.length, 'cell') + ' with values far outside the main block of data (the first is at ' + first.ref + ')', excerpt: far.slice(0, SAMPLE).map((c) => c.ref).join(', ') });
            }
            await run.tick();
        }
        for (const dn of Xml.find(workbook.root, 'definedName')) {
            const name = Ox.attr(dn, 'name') || '';
            const formula = Xml.textOf(dn).trim();
            if (name.startsWith('_xlnm.')) continue;
            const hidden = /^(?:1|true)$/i.test(Ox.attr(dn, 'hidden') || '');
            const outside = /\[\d+\]|https?:\/\/|\\\\|file:|[A-Za-z]:\\/.test(formula);
            if (!hidden && !outside) continue;
            run.add({ severity: 'warning', category: hidden ? 'hidden-row-column' : 'external-reference', where: 'Defined name ' + name, location: { entry: 'xl/workbook.xml' }, summary: hidden ? 'Hidden defined name "' + name + '"' + (outside ? ' that points outside the workbook' : '') : 'Defined name "' + name + '" points outside the workbook', excerpt: formula });
            await Text.scanText(formula, run, { where: 'Defined name ' + name, location: { entry: 'xl/workbook.xml' }, hidden: true, label: 'in a defined name' });
        }
        const connections = await Ox.readXml(pkg, 'xl/connections.xml', run);
        if (connections) {
            for (const c of Xml.find(connections.root, 'connection')) {
                const detail = [Ox.attr(c, 'connection'), Ox.attr(c, 'sourceFile'), Ox.attr(Xml.find(c, 'webPr')[0], 'url'), Ox.attr(Xml.find(c, 'dbPr')[0], 'command')].filter(Boolean).join(' | ');
                run.add({ severity: 'warning', category: 'external-reference', where: 'Data connection ' + (Ox.attr(c, 'name') || ''), location: { entry: 'xl/connections.xml' }, summary: 'Data connection "' + (Ox.attr(c, 'name') || '?') + '" can load data from outside the file', excerpt: detail });
            }
        }
        for (const q of pkg.names.filter((n) => /^xl\/queryTables\//.test(n))) run.add({ severity: 'warning', category: 'external-reference', where: 'Package entry ' + q, location: { entry: q }, summary: 'The workbook contains a query table', excerpt: q });
        await Ox.documentProperties(pkg, run);
        await Ox.customXml(pkg, run);
        await Ox.externalRelationships(pkg, run);
        await Ox.packageParts(pkg, run);
        run.cover({
            checked: ['hidden and very hidden sheets', 'hidden rows and columns that hold values', 'cell comments and threaded comments', 'white-on-white, same-colour and under 2 pt cells', 'number formats that hide values', 'cells far from the main block of data (the first ' + MAX_COORDS + ' values of each sheet)', 'defined names that are hidden or point outside', 'external links, data connections and query tables', 'data validation messages and hyperlink tooltips', 'drawing alternative text', 'macros and embedded objects', 'document properties'],
            notChecked: ['colours and formats applied only through conditional formatting', 'formula results and the formulas themselves', 'cells with a very large row or column span beyond the first ' + MAX_CELLS + ' cells of a sheet', 'text inside charts and images', 'the code in macros'],
        });
    }

    // ---- OpenDocument spreadsheet ---------------------------------------------------------

    async function scanOds(input, run) {
        run.scanner = 'excel';
        const pkg = await Ox.openPackage(input.libs && input.libs.JSZip, input.bytes, run);
        if (!pkg) return;
        const content = await Ox.readXml(pkg, 'content.xml', run);
        if (content) {
            const hiddenStyles = new Set();
            for (const s of Xml.find(content.root, 'style:style')) {
                const props = Xml.child(s, 'style:table-properties');
                if (props && Ox.attr(props, 'table:display') === 'false') hiddenStyles.add(Ox.attr(s, 'style:name'));
            }
            for (const table of Xml.find(content.root, 'table:table')) {
                const name = Ox.attr(table, 'table:name') || 'Sheet';
                const tableHidden = Ox.attr(table, 'table:display') === 'false' || hiddenStyles.has(Ox.attr(table, 'table:style-name'));
                let row = 0;
                const hiddenRows = [];
                let cellCount = 0;
                let rowSeen = 0;
                for (const tr of Xml.find(table, 'table:table-row')) {
                    if (++rowSeen % 500 === 0) await run.tick();
                    const repeat = Math.min(1048576, parseInt(Ox.attr(tr, 'table:number-rows-repeated') || '1', 10) || 1);
                    const vis = Ox.attr(tr, 'table:visibility');
                    const text = Xml.find(tr, 'text:p').map((p) => Xml.textOf(p)).join(' ').trim();
                    if (text) cellCount++;
                    if (text && (vis === 'collapse' || vis === 'filter')) hiddenRows.push({ ref: 'row ' + (row + 1), text });
                    row += repeat;
                }
                if (tableHidden) run.add({ severity: 'warning', category: 'hidden-sheet', where: 'Sheet ' + name, location: { sheet: name }, summary: 'Hidden sheet "' + name + '" with ' + Core.plural(cellCount, 'row') + ' holding values', excerpt: '' });
                if (hiddenRows.length) run.add({ severity: 'warning', category: 'hidden-row-column', where: 'Sheet ' + name, location: { sheet: name }, summary: Core.plural(hiddenRows.length, 'hidden row') + ' with values', excerpt: describeCells(hiddenRows) });
                for (const r of hiddenRows.slice(0, 50)) await Text.scanText(r.text, run, { where: 'Sheet ' + name + ', ' + r.ref, location: { sheet: name }, hidden: true, label: 'in a hidden row' });
                for (const src of Xml.find(table, 'table:table-source')) {
                    const href = Ox.attr(src, 'xlink:href');
                    if (href) run.add({ severity: 'warning', category: 'external-reference', where: 'Sheet ' + name, location: { sheet: name }, summary: 'The sheet is linked to another file', excerpt: href });
                }
            }
            for (const a of Xml.find(content.root, 'office:annotation')) {
                const text = Xml.find(a, 'text:p').map((p) => Xml.textOf(p)).join(' ').trim();
                if (!text) continue;
                const creator = Xml.find(a, 'dc:creator')[0];
                run.add({ severity: 'info', category: 'comment', where: 'Annotation', location: { entry: 'content.xml' }, summary: 'Cell comment' + (creator ? ' by ' + Xml.textOf(creator) : ''), excerpt: text });
                await Text.scanText(text, run, { where: 'Annotation', location: { entry: 'content.xml' }, hidden: true, label: 'in a cell comment' });
            }
        }
        const meta = await Ox.readXml(pkg, 'meta.xml', run);
        if (meta) {
            const fields = [];
            for (const tag of ['dc:title', 'dc:subject', 'dc:description', 'meta:keyword', 'dc:creator', 'meta:initial-creator']) {
                for (const n of Xml.find(meta.root, tag)) { const v = Xml.textOf(n).trim(); if (v) fields.push([tag.split(':')[1], v]); }
            }
            for (const n of Xml.find(meta.root, 'meta:user-defined')) { const v = Xml.textOf(n).trim(); if (v) fields.push(['custom ' + (Ox.attr(n, 'meta:name') || ''), v]); }
            if (fields.length) {
                run.add({ severity: 'info', category: 'metadata', where: 'Document properties', location: { entry: 'meta.xml' }, summary: 'Document properties: ' + fields.map((f) => f[0]).join(', '), excerpt: fields.map((f) => f[0] + ': ' + f[1]).join('; ') });
                for (const [label, value] of fields) await Text.scanText(value, run, { where: 'Document properties, ' + label, location: { entry: 'meta.xml' }, hidden: true, label: 'in a document property' });
            }
        }
        await Ox.packageParts(pkg, run);
        run.cover({
            checked: ['hidden sheets and collapsed or filtered rows that hold text', 'cell annotations', 'tables linked to other files', 'document properties', 'macros and scripts by entry name'],
            notChecked: ['hidden columns', 'white or tiny text from cell styles', 'number formats that hide values', 'cells far from the data', 'database and external-link settings outside the sheets', 'very large files are read only up to the element limit'],
        });
    }

    // ---- legacy xls through SheetJS -------------------------------------------------------

    async function scanXls(input, run) {
        run.scanner = 'excel';
        const XLSX = input.libs && input.libs.XLSX;
        if (!XLSX) {
            run.cover({ notChecked: ['the file is a legacy .xls workbook and the spreadsheet library is not loaded'] });
            return;
        }
        let wb;
        try {
            wb = XLSX.read(input.bytes, { type: 'array', cellStyles: true, cellNF: true, bookVBA: true, cellFormula: false, cellHTML: false });
        } catch (error) {
            run.cover({ notChecked: ['the legacy workbook could not be read (' + Core.clip(error && error.message, 80) + ')'] });
            return;
        }
        const states = (wb.Workbook && wb.Workbook.Sheets) || [];
        for (let i = 0; i < wb.SheetNames.length; i++) {
            const name = wb.SheetNames[i];
            const ws = wb.Sheets[name];
            const hidden = states[i] ? states[i].Hidden : 0;
            const cells = ws ? Object.keys(ws).filter((k) => k[0] !== '!') : [];
            if (hidden) run.add({ severity: 'warning', category: 'hidden-sheet', where: 'Sheet ' + name, location: { sheet: name }, summary: (hidden === 2 ? 'Very hidden sheet' : 'Hidden sheet') + ' "' + name + '" with ' + Core.plural(cells.length, 'cell') + ' holding values', excerpt: cells.slice(0, SAMPLE).join(', ') });
            if (!ws) continue;
            const rows = ws['!rows'] || [];
            const cols = ws['!cols'] || [];
            const hiddenCells = [];
            const comments = [];
            const formatted = [];
            let n = 0;
            for (const ref of cells) {
                if (++n % 4000 === 0) await run.tick();
                const cell = ws[ref];
                const p = cellParts(ref);
                if (!p) continue;
                const text = cell.w !== undefined ? String(cell.w) : String(cell.v === undefined ? '' : cell.v);
                if (rows[p.row - 1] && rows[p.row - 1].hidden && text) hiddenCells.push({ ref, text });
                else if (cols[p.col - 1] && cols[p.col - 1].hidden && text) hiddenCells.push({ ref, text });
                if (cell.c) for (const c of cell.c) comments.push({ ref, text: String(c.t || '').trim(), author: c.a });
                if (cell.z && cell.v !== undefined && cell.v !== '') {
                    const sections = String(cell.z).split(';');
                    if (sections.length >= 4 && sections.every(emptySection)) formatted.push({ ref, text: String(cell.v) });
                }
            }
            if (hiddenCells.length) run.add({ severity: 'warning', category: 'hidden-row-column', where: 'Sheet ' + name + ', cell ' + hiddenCells[0].ref, location: { sheet: name, cell: hiddenCells[0].ref }, summary: Core.plural(hiddenCells.length, 'cell') + ' with values in hidden rows or columns', excerpt: describeCells(hiddenCells) });
            if (formatted.length) run.add({ severity: 'warning', category: 'cell-format', where: 'Sheet ' + name + ', cell ' + formatted[0].ref, location: { sheet: name, cell: formatted[0].ref }, summary: Core.plural(formatted.length, 'cell') + ' whose number format hides every value', excerpt: describeCells(formatted) });
            for (const c of comments.slice(0, 300)) {
                if (!c.text) continue;
                run.add({ severity: 'info', category: 'comment', where: 'Sheet ' + name + ', cell ' + c.ref, location: { sheet: name, cell: c.ref }, summary: 'Cell comment' + (c.author ? ' by ' + c.author : ''), excerpt: c.text });
                await Text.scanText(c.text, run, { where: 'Sheet ' + name + ', cell ' + c.ref, location: { sheet: name, cell: c.ref }, hidden: true, label: 'in a cell comment' });
            }
            for (const c of hiddenCells.slice(0, 50)) await Text.scanText(c.text, run, { where: 'Sheet ' + name + ', cell ' + c.ref, location: { sheet: name, cell: c.ref }, hidden: true, label: 'in a hidden cell' });
        }
        if (wb.vbaraw) run.add({ severity: 'warning', category: 'macro', where: 'Workbook', location: {}, summary: 'The workbook contains a macro project (VBA)', excerpt: '' });
        const props = wb.Props || {};
        const fields = Object.keys(props).filter((k) => typeof props[k] === 'string' && props[k]).map((k) => [k, props[k]]);
        if (fields.length) {
            run.add({ severity: 'info', category: 'metadata', where: 'Document properties', location: {}, summary: 'Document properties: ' + fields.map((f) => f[0]).join(', '), excerpt: fields.map((f) => f[0] + ': ' + f[1]).join('; ') });
            for (const [label, value] of fields) await Text.scanText(value, run, { where: 'Document properties, ' + label, location: {}, hidden: true, label: 'in a document property' });
        }
        run.cover({
            checked: ['hidden and very hidden sheets', 'hidden rows and columns that hold values', 'cell comments', 'number formats that hide values', 'macro presence', 'document properties'],
            notChecked: ['white or tiny text from cell styles', 'cells far from the data', 'defined names and external links', 'data validation messages', 'the code in macros', 'hidden rows in legacy files when the library does not report them', 'legacy files are read through a general library, which may omit some details'],
        });
    }

    return { scanXlsx, scanOds, scanXls, sharedStrings, styleFlags, farCells };
});
