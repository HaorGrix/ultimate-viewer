/* Legacy document dispatcher: picks the reader for a file extension, turns every result into one display model, and says which
 * viewer kind a file belongs to (UVLegacyDetect.kindFor). The model is
 *   { title, meta: [label, value][], notes: string[], attachments: {name, size}[], images: {name, mime, bytes}[],
 *     sections: { title, blocks: ({type:'p', text} | {type:'table', rows} | {type:'break'})[] }[],
 *     items: { title, fields: [label, value][], body, attachments, note }[], raw: string | null }.
 * Loaded as a classic script (window.UVLegacy, window.UVLegacyDetect) and in Node tests through module.exports. */
(function (root, factory) {
    const deps = typeof module === 'object' && module.exports
        ? { Word: require('./wordBinary.js'), Ppt: require('./pptBinary.js'), Msg: require('./msgReader.js'), Ebook: require('./ebook.js'), Mail: require('./mailCards.js'), Zip: require('./zipDocs.js') }
        : { Word: root.UVWordBinary, Ppt: root.UVPptBinary, Msg: root.UVMsgReader, Ebook: root.UVEbook, Mail: root.UVMailCards, Zip: root.UVZipDocs };
    const api = factory(deps);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else { root.UVLegacy = api; root.UVLegacyDetect = { kindFor: api.kindFor, EXTENSIONS: api.EXTENSIONS }; }
})(typeof self !== 'undefined' ? self : this, function (deps) {
    'use strict';

    const OLE_EXTENSIONS = ['doc', 'dot', 'wps', 'ppt', 'pps', 'msg'];
    const CONTENT_EXTENSIONS = ['mobi', 'azw3', 'fb2', 'vsdx', 'pages', 'numbers', 'key', 'ics', 'vcf', 'mbox'];
    const EXTENSIONS = OLE_EXTENSIONS.concat(CONTENT_EXTENSIONS);
    const LABELS = {
        doc: 'Word 97 document', dot: 'Word 97 template', wps: 'Word 97 document (WPS)', ppt: 'PowerPoint 97 presentation', pps: 'PowerPoint 97 slide show',
        msg: 'Outlook message', mobi: 'MOBI e-book', azw3: 'AZW3 e-book', fb2: 'FictionBook e-book', vsdx: 'Visio drawing', pages: 'Pages document',
        numbers: 'Numbers spreadsheet', key: 'Keynote presentation', ics: 'Calendar', vcf: 'Contacts', mbox: 'Mailbox',
    };
    const MAX_RAW = 2 * 1024 * 1024;

    /** The viewer kind for a file: 'legacy' (this viewer), 'xls' (spreadsheet viewer reads xlsb), 'odt' (document viewer reads ott), or null. */
    function kindFor(ext, sniffed) {
        if (ext === 'xlsb') return 'xls';
        if (ext === 'ott') return 'odt';
        if (OLE_EXTENSIONS.includes(ext)) return sniffed === 'ole' ? 'legacy' : null;
        // A .key file is a Keynote zip or, just as often, a PEM or DER private key: only a zip goes to this viewer.
        if (ext === 'key' && ['text', 'json', 'html', 'binary'].includes(sniffed)) return null;
        return CONTENT_EXTENSIONS.includes(ext) ? 'legacy' : null;
    }

    const empty = () => ({ title: '', meta: [], notes: [], attachments: [], images: [], sections: [], items: [], raw: null });
    const paras = (list) => list.map((text) => ({ type: 'p', text }));

    function decodeText(bytes) {
        let start = 0;
        let label = 'utf-8';
        if (bytes[0] === 0xff && bytes[1] === 0xfe) { label = 'utf-16le'; start = 2; } else if (bytes[0] === 0xfe && bytes[1] === 0xff) { label = 'utf-16be'; start = 2; } else if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) start = 3;
        try {
            return new TextDecoder(label, { fatal: label === 'utf-8' }).decode(bytes.subarray(start));
        } catch {
            return new TextDecoder('windows-1252').decode(bytes.subarray(start));
        }
    }

    /** Reads a file into the display model. deps2: { JSZip, parseEml } from the page. Throws a plain-sentence Error when the file cannot be read. */
    async function read(ext, bytes, deps2) {
        const model = empty();
        model.label = LABELS[ext] || ext;
        if (ext === 'doc' || ext === 'dot' || ext === 'wps') {
            const r = deps.Word.read(bytes);
            model.title = r.title;
            model.meta = r.meta;
            model.notes = r.notes;
            model.sections = [{ title: '', blocks: r.blocks }];
        } else if (ext === 'ppt' || ext === 'pps') {
            const r = deps.Ppt.read(bytes);
            model.meta = [['Slides', String(r.slideCount)]].concat(r.meta);
            model.notes = r.notes;
            model.sections = r.slides.map((s) => ({ title: 'Slide ' + s.number + (s.title ? ': ' + s.title : ''), blocks: paras(s.paragraphs) }));
            if (r.speakerNotes.length > 0) model.sections.push({ title: 'Notes', blocks: paras(r.speakerNotes) });
        } else if (ext === 'msg') {
            const r = deps.Msg.read(bytes);
            model.title = r.title;
            model.meta = r.meta;
            model.notes = r.notes;
            model.attachments = r.attachments;
            model.sections = [{ title: '', blocks: paras(r.body.replace(/\r\n?/g, '\n').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)) }];
        } else if (ext === 'mobi' || ext === 'azw3' || ext === 'fb2') {
            const r = ext === 'fb2' ? deps.Ebook.readFb2(bytes) : deps.Ebook.readMobi(bytes);
            const title = r.meta.find((m) => m[0] === 'Title');
            model.title = title ? title[1] : '';
            model.meta = r.meta.filter((m) => m[0] !== 'Title').concat([['Chapters', String(r.chapters.length)]]);
            model.notes = r.notes;
            if (r.cover) model.images = [{ name: 'Cover', mime: r.cover.mime, bytes: r.cover.bytes }];
            model.sections = r.chapters.map((c) => ({ title: c.title, blocks: paras(c.paragraphs) }));
        } else if (ext === 'vsdx') {
            const r = await deps.Zip.readVsdx(deps2.JSZip, bytes);
            Object.assign(model, { meta: r.meta, notes: r.notes, images: r.images, sections: r.sections.map((s) => ({ title: s.title, blocks: paras(s.paragraphs) })) });
        } else if (ext === 'pages' || ext === 'numbers' || ext === 'key') {
            const r = await deps.Zip.readIwork(deps2.JSZip, bytes, LABELS[ext]);
            Object.assign(model, { meta: r.meta, notes: r.notes, images: r.images, sections: r.sections.map((s) => ({ title: s.title, blocks: paras(s.paragraphs) })) });
        } else if (ext === 'mbox' || ext === 'ics' || ext === 'vcf') {
            const r = ext === 'mbox' ? deps.Mail.readMbox(bytes, deps2.parseEml) : ext === 'ics' ? deps.Mail.readIcs(decodeText(bytes)) : deps.Mail.readVcf(decodeText(bytes));
            Object.assign(model, { meta: r.meta, notes: r.notes, items: r.items });
            model.raw = bytes.length > MAX_RAW ? decodeText(bytes.subarray(0, MAX_RAW)) + '\n[cut: the file is larger than 2 MB]' : decodeText(bytes);
        } else {
            throw new Error('No reader for .' + ext + ' files.');
        }
        return model;
    }

    return { read, kindFor, EXTENSIONS, LABELS, decodeText };
});
