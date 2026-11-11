/* Office extraction converters: text, Markdown, HTML, CSV and JSON taken out of presentations (ppt, pps, pptx, pptm, ppsx, potx, odp, key),
 * iWork documents (pages, numbers), legacy Word files (doc, dot, wps), spreadsheets the table converters do not read (xlsb, xltx, xltm),
 * Visio drawings (vsdx), e-books (fb2, mobi, azw3) and Outlook messages (msg). Nothing here parses a binary format itself: the legacy
 * readers (UVLegacy, UVPptBinary, UVMsgReader), the vendored SheetJS and the safe zip and XML walkers of the document converters do that;
 * this file only reads the OOXML and OpenDocument presentation XML, joins everything into one small model and writes it out.
 * Contract (see convertExtras.js): targetsFor(ext) lists [{ format, label, ext }]; convert(ext, format, bytes) returns a promise of
 * { ok: true, ext, data, warnings } or { ok: false, error: { code, message } } and never rejects. Registered as a converter group at the end.
 * Classic script (window.UVOfficeConvert) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('./docModel.js'), require('./docXml.js'), require('./docZip.js'), require('../legacy/readers.js'), require('../legacy/pptBinary.js'), require('../legacy/msgReader.js'), require('../../libs/xlsx.full.min.js'), require('../../libs/jszip.min.js'));
    } else root.UVOfficeConvert = factory(root.UVDocModel, root.UVDocXml, root.UVDocZip, root.UVLegacy, root.UVPptBinary, root.UVMsgReader, root.XLSX, root.JSZip);
})(typeof self !== 'undefined' ? self : this, function (M, X, Z, Legacy, Ppt, Msg, XLSX, JSZip) {
    'use strict';

    const OUT = Object.freeze({
        txt: { label: 'Plain text (.txt)', ext: 'txt' },
        md: { label: 'Markdown (.md)', ext: 'md' },
        html: { label: 'HTML page (.html)', ext: 'html' },
        csv: { label: 'CSV table (.csv)', ext: 'csv' },
        json: { label: 'JSON (.json)', ext: 'json' },
        'csv-zip': { label: 'CSV files, one per sheet (.zip)', ext: 'zip' },
        eml: { label: 'Email-style text (.txt)', ext: 'txt' },
    });
    const SLIDES = ['ppt', 'pps', 'pptx', 'pptm', 'ppsx', 'potx', 'odp'];
    const TARGETS = Object.freeze(Object.assign(
        {},
        ...SLIDES.map((e) => ({ [e]: ['txt', 'md', 'html', 'csv', 'json'] })),
        ...['key', 'pages', 'numbers'].map((e) => ({ [e]: ['txt', 'md', 'html', 'json'] })),
        ...['doc', 'dot', 'wps', 'fb2', 'mobi', 'azw3'].map((e) => ({ [e]: ['txt', 'md', 'html'] })),
        ...['xlsb', 'xltx', 'xltm'].map((e) => ({ [e]: ['csv-zip', 'json'] })),
        { vsdx: ['txt', 'md', 'html', 'csv', 'json'], msg: ['txt', 'md', 'html', 'eml'] },
    ));
    const ZIP_BASED = new Set(['pptx', 'pptm', 'ppsx', 'potx', 'odp', 'key', 'pages', 'numbers', 'vsdx', 'xlsb', 'xltx', 'xltm']);
    const LABEL = {
        ppt: 'PowerPoint 97', pps: 'PowerPoint 97', pptx: 'PowerPoint', pptm: 'PowerPoint', ppsx: 'PowerPoint', potx: 'PowerPoint', odp: 'OpenDocument presentation',
        key: 'Keynote', pages: 'Pages', numbers: 'Numbers', doc: 'Word 97', dot: 'Word 97', wps: 'Word 97', xlsb: 'Excel', xltx: 'Excel', xltm: 'Excel',
        vsdx: 'Visio', fb2: 'FictionBook', mobi: 'MOBI', azw3: 'AZW3', msg: 'Outlook message',
    };

    const SOURCE_LIMIT = 64 * 1024 * 1024;
    const MAX_SLIDES = 2000;
    const MAX_SHAPE_TEXTS = 50000;
    const MAX_SHEETS = 200;
    const MAX_SHEET_ROWS = 100000;
    const MAX_SHEET_COLS = 1000;
    const PART_LIMIT = 16 * 1024 * 1024;
    const SKIP_PLACEHOLDERS = new Set(['sldNum', 'dt', 'ftr', 'hdr', 'sldImg']);

    const fail = (code, message) => ({ ok: false, error: { code, message } });
    const clean = (s) => M.stripControl(String(s)).trim();

    function targetsFor(ext) {
        const keys = TARGETS[String(ext || '').toLowerCase()];
        return keys ? keys.map((k) => ({ format: k, label: OUT[k].label, ext: OUT[k].ext })) : [];
    }

    // ---- zip part paths ----
    function resolvePath(baseDir, target) {
        const parts = (String(target).startsWith('/') ? String(target).slice(1) : baseDir + target).split('/');
        const out = [];
        for (const p of parts) { if (p === '..') out.pop(); else if (p && p !== '.') out.push(p); }
        return out.join('/');
    }

    function relsOf(xml, ctx) {
        const map = new Map();
        if (!xml) return map;
        X.walk(xml, { start(n, a) { if (n === 'Relationship' && a.Id && a.Target && a.TargetMode !== 'External') map.set(a.Id, { target: a.Target, type: a.Type || '' }); }, end() {}, text() {} }, ctx);
        return map;
    }

    // ---- presentations: OOXML ----
    /** Paragraph texts of a slide or notes part, each with its placeholder type (title, body, ...) or null for a free shape or a table cell. */
    function shapeTexts(xml, ctx) {
        const out = [];
        const sp = [];
        let para = null;
        let inT = false;
        X.walk(xml, {
            start(n, a) {
                ctx.tick();
                if (n === 'p:sp') sp.push({ ph: null });
                else if (n === 'p:ph' && sp.length) sp[sp.length - 1].ph = a.type || 'body';
                else if (n === 'a:p') para = '';
                else if (n === 'a:t') inT = true;
                else if (n === 'a:br' && para !== null) para += '\n';
            },
            end(n) {
                if (n === 'p:sp') sp.pop();
                else if (n === 'a:t') inT = false;
                else if (n === 'a:p') {
                    const text = clean(para || '');
                    if (text) {
                        if (out.length >= MAX_SHAPE_TEXTS) M.fail('A slide holds too much text to convert.', 'too-large');
                        out.push({ ph: sp.length ? sp[sp.length - 1].ph : null, text });
                    }
                    para = null;
                }
            },
            text(s) { if (inT && para !== null) para += s; },
        }, ctx);
        return out;
    }

    async function readPptx(bytes, ctx) {
        const zip = await Z.open(bytes, ctx);
        if (!zip.has('ppt/presentation.xml')) M.fail('This is not a PowerPoint presentation (ppt/presentation.xml is missing).', 'not-doc');
        const presRels = relsOf(await zip.text('ppt/_rels/presentation.xml.rels', PART_LIMIT), ctx);
        const paths = [];
        X.walk(await zip.text('ppt/presentation.xml', PART_LIMIT), { start(n, a) { const r = n === 'p:sldId' ? presRels.get(a['r:id']) : null; if (r) paths.push(resolvePath('ppt/', r.target)); }, end() {}, text() {} }, ctx);
        if (!paths.length) {
            const num = (p) => Number((/slide(\d+)\.xml$/.exec(p) || [0, 0])[1]);
            paths.push(...zip.names.filter((p) => /^ppt\/slides\/slide\d+\.xml$/.test(p)).sort((a, b) => num(a) - num(b)));
        }
        const slides = [];
        for (const path of paths.slice(0, MAX_SLIDES)) {
            if (!zip.has(path)) continue;
            const items = shapeTexts(await zip.text(path, PART_LIMIT), ctx);
            const title = items.find((i) => i.ph === 'title' || i.ph === 'ctrTitle');
            const slide = { n: slides.length + 1, title: title ? title.text.replace(/\s*\n\s*/g, ' ') : '', text: items.filter((i) => i !== title && !SKIP_PLACEHOLDERS.has(i.ph)).map((i) => i.text), notes: [] };
            const dir = path.slice(0, path.lastIndexOf('/') + 1);
            const rels = relsOf(await zip.text(dir + '_rels/' + path.slice(dir.length) + '.rels', PART_LIMIT), ctx);
            for (const r of rels.values()) {
                if (!/\/notesSlide$/.test(r.type)) continue;
                const np = resolvePath(dir, r.target);
                if (zip.has(np)) slide.notes = shapeTexts(await zip.text(np, PART_LIMIT), ctx).filter((i) => i.ph === 'body').map((i) => i.text);
            }
            slides.push(slide);
        }
        if (paths.length > MAX_SLIDES) ctx.warn('Only the first ' + MAX_SLIDES + ' slides are converted.');
        return { kind: 'slides', title: '', meta: [['Slides', String(slides.length)]], slides };
    }

    // ---- presentations: OpenDocument ----
    async function readOdp(bytes, ctx) {
        const zip = await Z.open(bytes, ctx);
        if (!zip.has('content.xml')) M.fail('This is not an OpenDocument presentation (content.xml is missing).', 'not-doc');
        const slides = [];
        const frames = [];
        let slide = null;
        let para = null;
        let pdepth = 0;
        X.walk(await zip.text('content.xml', PART_LIMIT), {
            start(n, a) {
                ctx.tick();
                if (n === 'draw:page') {
                    if (slides.length >= MAX_SLIDES) M.fail('The presentation has too many slides to convert.', 'too-large');
                    slide = { n: slides.length + 1, title: '', text: [], notes: [] };
                    slides.push(slide);
                } else if (n === 'draw:frame') frames.push(a['presentation:class'] || '');
                else if (n === 'text:p' || n === 'text:h') { if (pdepth++ === 0) para = ''; } else if (para !== null) {
                    if (n === 'text:line-break') para += '\n';
                    else if (n === 'text:tab') para += '\t';
                    else if (n === 'text:s') para += ' '.repeat(Math.min(Number(a['text:c']) || 1, 80));
                }
            },
            end(n) {
                if (n === 'draw:frame') frames.pop();
                else if (n === 'draw:page') slide = null;
                else if ((n === 'text:p' || n === 'text:h') && --pdepth === 0 && para !== null) {
                    const text = clean(para);
                    para = null;
                    if (!text || !slide) return;
                    const cls = frames.length ? frames[frames.length - 1] : '';
                    if (cls === 'title') slide.title = slide.title ? slide.title + ' ' + text : text;
                    else if (cls === 'notes') slide.notes.push(text);
                    else if (!['header', 'footer', 'date-time', 'page-number'].includes(cls)) slide.text.push(text);
                }
            },
            text(s) { if (para !== null) para += s; },
        }, ctx);
        return { kind: 'slides', title: '', meta: [['Slides', String(slides.length)]], slides };
    }

    function readPpt(bytes) {
        const r = Ppt.read(bytes);
        return {
            kind: 'slides', title: '', meta: [['Slides', String(r.slideCount)]].concat(r.meta), notes: r.notes,
            slides: r.slides.map((s) => ({ n: s.number, title: s.title, text: s.paragraphs, notes: [] })),
            loose: r.speakerNotes,
        };
    }

    // ---- legacy readers ----
    function legacyModel(ext, bytes) {
        if (!Legacy) M.fail('The legacy document readers are not available in this window. Reload the window and try again.', 'unavailable');
        return Legacy.read(ext, bytes, { JSZip }).catch((e) => M.fail(String((e && e.message) || 'The file could not be read.').slice(0, 300), 'invalid'));
    }

    async function readLegacy(ext, bytes) {
        const model = await legacyModel(ext, bytes);
        return { kind: 'sections', title: model.title, meta: model.meta, notes: model.notes, sections: model.sections.map((s) => ({ title: s.title, blocks: s.blocks })) };
    }

    async function readMsg(bytes) {
        let r;
        try { r = Msg.read(bytes); } catch (e) { M.fail(String((e && e.message) || 'The message could not be read.').slice(0, 300), 'invalid'); }
        return { kind: 'mail', title: r.title, meta: r.meta, notes: r.notes, body: r.body, attachments: r.attachments };
    }

    // ---- spreadsheets ----
    const isoOrText = (v) => (v instanceof Date ? (Number.isNaN(v.getTime()) ? '' : v.toISOString()) : v);

    function readSheets(bytes, ctx) {
        if (!XLSX) M.fail('The spreadsheet reader is not available in this window. Reload the window and try again.', 'unavailable');
        Z.scan(bytes);
        let book;
        try { book = XLSX.read(bytes, { type: 'array', cellDates: true, sheetRows: MAX_SHEET_ROWS + 1, bookVBA: false, cellFormula: false, cellStyles: false }); } catch { M.fail('The spreadsheet could not be read. The file may be damaged or password protected.', 'invalid'); }
        const names = (book.SheetNames || []).slice(0, MAX_SHEETS);
        if (!names.length) M.fail('The workbook has no sheets.', 'empty');
        if ((book.SheetNames || []).length > MAX_SHEETS) ctx.warn('Only the first ' + MAX_SHEETS + ' sheets are converted.');
        const sheets = names.map((name) => {
            ctx.tick();
            const aoa = XLSX.utils.sheet_to_json(book.Sheets[name], { header: 1, raw: true, defval: null, blankrows: false });
            if (aoa.length > MAX_SHEET_ROWS) { ctx.warn('Only the first ' + MAX_SHEET_ROWS + ' rows of each sheet are converted.'); aoa.length = MAX_SHEET_ROWS; }
            return { name, rows: aoa.map((r) => { if (r.length > MAX_SHEET_COLS) { ctx.warn('Only the first ' + MAX_SHEET_COLS + ' columns of each sheet are converted.'); } return r.slice(0, MAX_SHEET_COLS).map(isoOrText); }) };
        });
        return { kind: 'sheets', sheets };
    }

    // ---- model to text blocks ----
    const run = (s, extra) => [Object.assign({ s }, extra)];
    const para = (text) => ({ t: 'p', c: String(text).split('\n').flatMap((line, i) => (i ? [{ br: true }, { s: line }] : [{ s: line }])) });
    const field = (label, value) => ({ t: 'li', ord: false, d: 0, c: [{ s: label + ': ', b: true }, { s: value }] });

    function blocksOf(doc, ctx) {
        const out = [];
        const push = (b) => ctx.push(out, b);
        if (doc.title) push({ t: 'h', l: 1, c: run(doc.title) });
        for (const [k, v] of doc.meta || []) push(field(k, v));
        if (doc.kind === 'slides') {
            for (const s of doc.slides) {
                push({ t: 'h', l: 2, c: run('Slide ' + s.n + (s.title ? ': ' + s.title : '')) });
                for (const line of s.text) push(para(line));
                for (const line of s.notes) push({ t: 'quote', c: run('Notes: ' + line) });
            }
            if (doc.loose && doc.loose.length) {
                push({ t: 'h', l: 2, c: run('Speaker notes') });
                for (const line of doc.loose) push(para(line));
            }
        } else if (doc.kind === 'sections') {
            for (const s of doc.sections) {
                if (s.title) push({ t: 'h', l: 2, c: run(s.title) });
                for (const b of s.blocks) {
                    ctx.tick();
                    if (b.type === 'p') push(para(b.text));
                    else if (b.type === 'table') push({ t: 'table', rows: b.rows.slice(0, M.LIMITS.tableRows).map((r) => r.slice(0, M.LIMITS.tableCols).map((c) => run(String(c)))) });
                    else if (b.type === 'break') push({ t: 'hr' });
                }
            }
        } else if (doc.kind === 'mail') {
            for (const line of String(doc.body).replace(/\r\n?/g, '\n').split(/\n{2,}/)) if (line.trim()) push(para(line.trim()));
            if (doc.attachments.length) {
                push({ t: 'h', l: 2, c: run('Attachments') });
                for (const a of doc.attachments) push({ t: 'li', ord: false, d: 0, c: run(a.name + ' (' + a.size + ' bytes)') });
            }
        }
        return out;
    }

    function hasContent(doc) {
        if (doc.kind === 'slides') return doc.slides.length > 0;
        if (doc.kind === 'sections') return doc.sections.some((s) => s.blocks.some((b) => b.type === 'p' || b.type === 'table'));
        if (doc.kind === 'mail') return Boolean(doc.title || doc.body || doc.meta.length);
        return false;
    }

    // ---- CSV and JSON ----
    function csvCell(v, ctx) {
        if (v === null || v === undefined) return '';
        let s = M.stripControl(String(v)).replace(/\r\n?/g, '\n');
        if (typeof v === 'string' && /^[=+\-@]/.test(s)) { s = "'" + s; ctx.warn('Text that starts with =, +, - or @ gets a leading apostrophe so a spreadsheet does not run it as a formula.'); }
        return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }
    const csvText = (rows, ctx) => rows.map((r) => r.map((v) => csvCell(v, ctx)).join(',')).join('\r\n') + '\r\n';

    function csvRows(doc) {
        if (doc.kind === 'slides') {
            const rows = [['slide', 'title', 'text', 'notes']];
            for (const s of doc.slides) rows.push([s.n, s.title, s.text.join('\n'), s.notes.join('\n')]);
            return rows;
        }
        const rows = [['page', 'text']];
        for (const s of doc.sections) for (const b of s.blocks) if (b.type === 'p') rows.push([s.title, b.text]);
        return rows;
    }

    function jsonOf(doc) {
        const meta = Object.fromEntries((doc.meta || []).map(([k, v]) => [k, v]));
        if (doc.kind === 'slides') return { title: doc.title, meta, slides: doc.slides.map((s) => ({ slide: s.n, title: s.title, text: s.text, notes: s.notes })), unmatchedNotes: doc.loose || [] };
        if (doc.kind === 'sheets') return { sheets: doc.sheets.map((s) => ({ name: s.name, rows: s.rows })) };
        return {
            title: doc.title, meta,
            sections: doc.sections.map((s) => ({ title: s.title, paragraphs: s.blocks.filter((b) => b.type === 'p').map((b) => b.text), tables: s.blocks.filter((b) => b.type === 'table').map((b) => b.rows) })),
        };
    }

    // ---- mail text ----
    const headerLine = (v) => String(v).replace(/[\r\n]+/g, ' ').trim();
    const metaValue = (doc, label) => { const m = doc.meta.find((x) => x[0] === label); return m ? m[1] : ''; };

    function mailText(doc, eml) {
        const head = [['Subject', doc.title]].concat(['From', 'To', 'Cc', 'Date'].map((l) => [l, metaValue(doc, l)])).filter((h) => h[1]);
        const body = String(doc.body).replace(/\r\n?/g, '\n');
        if (eml) {
            const lines = head.map(([k, v]) => k + ': ' + headerLine(v)).concat(['MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: 8bit', '']);
            return lines.concat(body.split('\n')).join('\r\n') + '\r\n';
        }
        const extra = doc.meta.filter((m) => !['From', 'To', 'Cc', 'Date'].includes(m[0])).map(([k, v]) => k + ': ' + headerLine(v));
        const files = doc.attachments.length ? '\n\nAttachments:\n' + doc.attachments.map((a) => '- ' + a.name + ' (' + a.size + ' bytes)').join('\n') : '';
        return head.map(([k, v]) => k + ': ' + headerLine(v)).concat(extra).join('\n') + '\n\n' + body + files + '\n';
    }

    // ---- losses, said per source and per target ----
    function sourceWarnings(ext, doc) {
        const w = [];
        if (SLIDES.includes(ext)) w.push('Layout, pictures, charts, shapes without text, animations, transitions and formatting are lost. Only slide titles, text and speaker notes are written.');
        if (ext === 'ppt' || ext === 'pps') w.push('Speaker notes are not matched to slides in this older format; they are listed together after the slides (and are left out of CSV and JSON slide rows).');
        if (SLIDES.includes(ext) && ext !== 'ppt' && ext !== 'pps') w.push('Slide numbers, dates and footers are not written. Hidden slides are included.');
        if (ext === 'key') w.push('Keynote slides are not decoded: only the text found inside the file is written, without slide order or layout.');
        if (ext === 'pages') w.push('Only the text found inside the file is written, without order, styles, layout, images or tables.');
        if (ext === 'numbers') w.push('Numbers tables, formulas and charts are not decoded: only loose text found inside the file is written.');
        if (ext === 'doc' || ext === 'dot' || ext === 'wps') w.push('Headings, styles, lists, images, headers, footers, footnotes and layout are lost. Paragraphs and table rows are kept.');
        if (['xlsb', 'xltx', 'xltm'].includes(ext)) w.push('Values are written as saved. Formulas, formatting, colours, charts, merged cells, macros and hidden-sheet flags are not kept. Dates are written as ISO 8601 text.');
        if (ext === 'vsdx') w.push('Only the text of shapes is written, per page. Geometry, connectors, styles and images are lost.');
        if (['fb2', 'mobi', 'azw3'].includes(ext)) w.push('Images, the cover, fonts, formatting and links are lost. Chapters become headings.');
        if (ext === 'azw3') w.push('AZW3 markup is flattened, so chapter breaks are approximate.');
        if (ext === 'msg') w.push('Attachment contents, inline images, rich formatting and compressed RTF bodies are lost. Attachment names are listed.');
        return w.concat(doc.notes || []);
    }

    const TARGET_WARNINGS = Object.freeze({
        txt: 'Formatting is removed: headings, bold and tables become plain text.',
        md: 'Only structure is written: headings, lists and simple tables. Colours, fonts and page layout are not.',
        html: 'The page uses its own plain built-in style. Scripts cannot run in it, and it loads nothing from the network.',
        eml: 'The result is plain text with mail-style headers and is saved as .txt (rename it to .eml to open it in a mail app). Attachments are not included.',
    });

    // ---- writers ----
    async function write(doc, format, ctx) {
        if (format === 'csv-zip') {
            const zip = new JSZip();
            const seen = new Set();
            doc.sheets.forEach((s, i) => {
                // eslint-disable-next-line no-control-regex -- control characters are exactly what is being removed
                let base = s.name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '').trim().slice(0, 80) || 'Sheet';
                base = String(i + 1).padStart(2, '0') + '-' + base;
                let name = base;
                for (let k = 2; seen.has(name.toLowerCase()); k++) name = base + '-' + k;
                seen.add(name.toLowerCase());
                zip.file(name + '.csv', M.encode('﻿' + csvText(s.rows, ctx)));
            });
            zip.forEach((_path, entry) => { entry.date = new Date(Date.UTC(2000, 0, 1)); }); // a fixed entry date, so the same input gives the same bytes
            return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
        }
        if (format === 'json') return M.encode(JSON.stringify(jsonOf(doc), null, 2) + '\n');
        if (format === 'csv') return M.encode('﻿' + csvText(csvRows(doc), ctx));
        if (doc.kind === 'mail' && (format === 'txt' || format === 'eml')) return M.encode(mailText(doc, format === 'eml'));
        const blocks = blocksOf(doc, ctx);
        if (format === 'md') return M.encode(M.toMd(blocks));
        if (format === 'html') return M.encode(M.toHtml(blocks, doc.title || 'Document'));
        return M.encode(M.toTxt(blocks));
    }

    async function read(ext, bytes, ctx) {
        if (['pptx', 'pptm', 'ppsx', 'potx'].includes(ext)) return readPptx(bytes, ctx);
        if (ext === 'odp') return readOdp(bytes, ctx);
        if (ext === 'ppt' || ext === 'pps') return readPpt(bytes);
        if (ext === 'msg') return readMsg(bytes);
        if (['xlsb', 'xltx', 'xltm'].includes(ext)) return readSheets(bytes, ctx);
        return readLegacy(ext, bytes);
    }

    /** Converts file bytes. Returns a promise of { ok: true, ext, data, warnings } or { ok: false, error: { code, message } }. Never rejects. */
    async function convert(ext, format, bytes) {
        try {
            const from = String(ext || '').toLowerCase();
            if (!TARGETS[from]) return fail('unsupported', 'Files of this type cannot be converted here.');
            if (!TARGETS[from].includes(format)) return fail('unsupported', 'Choose a different target format.');
            if (!(bytes instanceof Uint8Array) || bytes.length === 0) return fail('invalid', 'The file is empty.');
            if (bytes.length > SOURCE_LIMIT) return fail('too-large', 'The file is larger than the conversion limit.');
            const ctx = M.makeCtx();
            if (ZIP_BASED.has(from) && !['pptx', 'pptm', 'ppsx', 'potx', 'odp'].includes(from)) Z.scan(bytes);
            const doc = await read(from, bytes, ctx);
            if (doc.kind !== 'sheets' && !hasContent(doc)) {
                const iwork = ['key', 'pages', 'numbers'].includes(from);
                return fail(iwork ? 'not-decoded' : 'empty', iwork ? 'No text could be decoded from this ' + LABEL[from] + ' file. Its content format is not decoded.' : 'The file holds no readable content.');
            }
            const data = await write(doc, format, ctx);
            if (data.length > M.LIMITS.outputBytes) return fail('too-large', 'The result is larger than the conversion limit.');
            const warnings = sourceWarnings(from, doc);
            if (TARGET_WARNINGS[format]) warnings.push(TARGET_WARNINGS[format]);
            return { ok: true, ext: OUT[format].ext, data, warnings: warnings.concat(ctx.warnings()) };
        } catch (e) {
            if (e instanceof M.DocError) return fail(e.code, e.message);
            if (e && e.name === 'RangeError') return fail('too-large', 'The file is too large or too deeply nested to convert.');
            return fail('internal', 'The conversion failed unexpectedly.');
        }
    }

    const api = { targetsFor, convert, TARGETS };
    if (typeof window !== 'undefined') {
        if (!Array.isArray(window.UVConvertGroups)) window.UVConvertGroups = [];
        window.UVConvertGroups.push({ global: 'UVOfficeConvert' });
    }
    return api;
});
