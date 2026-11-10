/* Document converters: Markdown, HTML, Word, OpenDocument, RTF, EPUB, notebooks, mail, calendar, contacts and small tables into each
 * other. This file only decides which conversions exist and wires a reader to a writer; the work is in docModel.js (model and writers),
 * docMd.js, docHtml.js, docXml.js, docZip.js, docOffice.js and docData.js. Contract (see convertExtras.js): targetsFor(ext) lists
 * [{ format, label, ext }]; convert(ext, format, bytes) returns a promise of { ok: true, ext, data, warnings } or
 * { ok: false, error: { code, message } } and never rejects. Registered as a converter group at the end of this file.
 * Classic script (window.UVDocConvert) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./docModel.js'), require('./docMd.js'), require('./docHtml.js'), require('./docOffice.js'), require('./docData.js'));
    else root.UVDocConvert = factory(root.UVDocModel, root.UVDocMd, root.UVDocHtml, root.UVDocOffice, root.UVDocData);
})(typeof self !== 'undefined' ? self : this, function (M, Md, H, O, D) {
    'use strict';

    const OUT = Object.freeze({
        html: { label: 'HTML page (.html)', ext: 'html' },
        docx: { label: 'Word document (.docx)', ext: 'docx' },
        txt: { label: 'Plain text (.txt)', ext: 'txt' },
        rtf: { label: 'Rich Text (.rtf)', ext: 'rtf' },
        md: { label: 'Markdown (.md)', ext: 'md' },
        py: { label: 'Python script (.py)', ext: 'py' },
        csv: { label: 'CSV summary (.csv)', ext: 'csv' },
        json: { label: 'JSON summary (.json)', ext: 'json' },
        'md-table': { label: 'Markdown table (.md)', ext: 'md' },
        'html-table': { label: 'HTML table (.html)', ext: 'html' },
    });
    const TARGETS = Object.freeze({
        md: ['html', 'docx', 'txt', 'rtf'], markdown: ['html', 'docx', 'txt', 'rtf'],
        html: ['md', 'txt'], htm: ['md', 'txt'],
        docx: ['html', 'txt'], dotx: ['html', 'txt'], docm: ['html', 'txt'],
        odt: ['txt', 'html', 'md'], rtf: ['txt', 'md', 'html'], epub: ['txt', 'md', 'html'],
        ipynb: ['md', 'py', 'html'],
        eml: ['txt', 'html', 'md', 'csv', 'json'], mbox: ['txt', 'html', 'md', 'csv', 'json'],
        ics: ['csv', 'json'], vcf: ['csv', 'json'],
        csv: ['md-table', 'html-table'], tsv: ['md-table', 'html-table'], json: ['md-table', 'html-table'],
    });
    const SOURCE_LIMIT = { epub: 64 * 1024 * 1024, mbox: 64 * 1024 * 1024 };

    function targetsFor(ext) {
        const keys = TARGETS[String(ext || '').toLowerCase()];
        return keys ? keys.map((k) => ({ format: k, label: OUT[k].label, ext: OUT[k].ext })) : [];
    }

    /** Warnings that are true of every conversion into a target, whatever the source. */
    const TARGET_WARNINGS = Object.freeze({
        txt: 'Formatting is removed: headings, bold, italic and tables become plain text. Link addresses are written in brackets after the link text.',
        md: 'Only structure is written: headings, lists, bold, italic, links, code and simple tables. Colours, fonts and page layout are not.',
        html: 'The page uses its own plain built-in style. Scripts cannot run in it, and it loads nothing from the network.',
        docx: 'Plain built-in styles are used. Raw HTML in the source is shown as text. Tables get a simple grid.',
        rtf: 'Plain built-in styles are used, and tables are written as tab-separated lines.',
    });

    const fail = (code, message) => ({ ok: false, error: { code, message } });

    async function toBlocks(from, bytes, ctx) {
        switch (from) {
            case 'md': case 'markdown': return Md.parse(M.decodeText(bytes), ctx);
            case 'html': case 'htm': return H.parse(M.decodeText(bytes), ctx);
            case 'docx': case 'dotx': case 'docm': return O.docx(bytes, ctx);
            case 'odt': return O.odt(bytes, ctx);
            case 'rtf': return O.rtf(bytes, ctx);
            case 'epub': return O.epub(bytes, ctx);
            case 'ipynb': return D.notebook(bytes, ctx, 'blocks');
            case 'eml': case 'mbox': return D.mailBlocks(D.messages(from, bytes, ctx), ctx);
            default: return M.fail('Files of this type cannot be converted here.', 'unsupported');
        }
    }

    async function run(from, format, bytes, ctx) {
        let data;
        const ext = OUT[format].ext;
        if (format === 'csv' || format === 'json') {
            let rows;
            if (from === 'ics') rows = D.calendar(bytes, ctx);
            else if (from === 'vcf') rows = D.contacts(bytes, ctx);
            else rows = D.mailSummary(D.messages(from, bytes, ctx));
            if (from === 'eml' || from === 'mbox') ctx.warn('Only the headers and counts are written (index, date, from, to, cc, subject, message id, attachments, body size); message text is not.');
            data = M.encode(format === 'csv' ? D.summaryCsv(rows, ctx) : D.summaryJson(rows));
        } else if (format === 'py') data = M.encode(D.notebook(bytes, ctx, 'py'));
        else if (format === 'md-table' || format === 'html-table') {
            const rows = D.grid(from, bytes, ctx);
            const blocks = D.tableBlocks(rows);
            data = M.encode(format === 'md-table' ? M.toMd(blocks) : M.toHtml(blocks, 'Table'));
            ctx.warn('Every value is written as text; types, number formats and formulas are not kept. The first row is used as the header.');
        } else {
            const blocks = await toBlocks(from, bytes, ctx);
            if (!blocks.length) M.fail('The file holds no readable content.', 'empty');
            if (format === 'html') data = M.encode(M.toHtml(blocks));
            else if (format === 'md') data = M.encode(M.toMd(blocks));
            else if (format === 'txt') data = M.encode(M.toTxt(blocks));
            else if (format === 'rtf') data = M.encode(M.toRtf(blocks));
            else if (format === 'docx') data = await M.toDocx(blocks);
            else M.fail('Choose a different target format.', 'unsupported');
        }
        if (TARGET_WARNINGS[format]) ctx.warn(TARGET_WARNINGS[format]);
        if (data.length > M.LIMITS.outputBytes) M.fail('The result is larger than the conversion limit.', 'too-large');
        return { ok: true, ext, data, warnings: ctx.warnings() };
    }

    /** Converts file bytes. Returns a promise of { ok: true, ext, data, warnings } or { ok: false, error: { code, message } }. Never rejects. */
    async function convert(ext, format, bytes) {
        try {
            const from = String(ext || '').toLowerCase();
            if (!TARGETS[from]) return fail('unsupported', 'Files of this type cannot be converted here.');
            if (!targetsFor(from).some((t) => t.format === format)) return fail('unsupported', 'Choose a different target format.');
            if (!(bytes instanceof Uint8Array) || bytes.length === 0) return fail('invalid', 'The file is empty.');
            if (bytes.length > (SOURCE_LIMIT[from] || M.LIMITS.inputBytes)) return fail('too-large', 'The file is larger than the conversion limit.');
            return await run(from, format, bytes, M.makeCtx());
        } catch (e) {
            if (e instanceof M.DocError) return fail(e.code, e.message);
            if (e && e.name === 'RangeError') return fail('too-large', 'The file is too large or too deeply nested to convert.');
            return fail('internal', 'The conversion failed unexpectedly.');
        }
    }

    const api = { targetsFor, convert, TARGETS };
    if (typeof window !== 'undefined') {
        if (!Array.isArray(window.UVConvertGroups)) window.UVConvertGroups = [];
        window.UVConvertGroups.push({ global: 'UVDocConvert' });
    }
    return api;
});
