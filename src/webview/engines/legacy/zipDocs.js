/* Readers for zip-based documents: Visio (.vsdx: page list, shape text, embedded images) and the Apple iWork bundles (.pages,
 * .numbers, .key: preview image, and text found in the document parts). Visio text comes from the XML. iWork text is best effort:
 * old bundles keep XML (index.xml) that is read; new bundles keep Snappy-compressed IWA parts whose strings are picked out of the
 * binary records, so order and formatting are not decoded. Limits: 5000 entries, 20 MB per part, 50 pages. Takes JSZip as an
 * argument. Loaded as a classic script (window.UVZipDocs) and in Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVZipDocs = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MAX_ENTRIES = 5000;
    const MAX_PART = 20 * 1024 * 1024;
    const MAX_PAGES = 50;
    const MAX_IMAGES = 24;
    const MAX_STRINGS = 4000;
    const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
    const decodeEntities = (s) => s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
        if (e[0] === '#') {
            const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
            return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
        }
        return Object.prototype.hasOwnProperty.call(ENT, e.toLowerCase()) ? ENT[e.toLowerCase()] : m;
    });

    async function open(JSZip, bytes) {
        const zip = await JSZip.loadAsync(bytes);
        const names = Object.keys(zip.files);
        if (names.length > MAX_ENTRIES) throw new Error('The archive has more than ' + MAX_ENTRIES + ' entries.');
        return zip;
    }

    async function readPart(zip, name, limit) {
        const file = zip.file(name);
        if (!file) return null;
        const size = file._data && typeof file._data.uncompressedSize === 'number' ? file._data.uncompressedSize : 0;
        if (size > (limit || MAX_PART)) throw new Error('The part ' + name + ' is larger than ' + Math.round((limit || MAX_PART) / 1048576) + ' MB.');
        return file.async('uint8array');
    }

    function imageMime(name, b) {
        if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
        if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
        if (b.length > 4 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'image/gif';
        if (b.length > 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57) return 'image/webp';
        return '';
    }

    // ---------------------------------------------------------------- Visio

    async function readVsdx(JSZip, bytes) {
        const zip = await open(JSZip, bytes);
        if (!zip.file('visio/document.xml') && !zip.file('visio/pages/pages.xml')) throw new Error('This archive is not a Visio drawing (visio/pages/pages.xml is missing).');
        const notes = ['Shapes are listed by their text; drawing geometry, connectors and styles are not decoded.'];
        const pagesXml = await readPart(zip, 'visio/pages/pages.xml');
        const relsXml = await readPart(zip, 'visio/pages/_rels/pages.xml.rels');
        const td = new TextDecoder();
        const rels = {};
        if (relsXml) for (const m of td.decode(relsXml).matchAll(/<Relationship\b[^>]*>/g)) {
            const id = /\bId="([^"]*)"/.exec(m[0]);
            const target = /\bTarget="([^"]*)"/.exec(m[0]);
            if (id && target) rels[id[1]] = target[1];
        }
        const pageList = [];
        if (pagesXml) for (const m of td.decode(pagesXml).matchAll(/<Page\b([^>]*)>([\s\S]*?)<\/Page>/g)) {
            const name = /\bName="([^"]*)"/.exec(m[1]);
            const rid = /<Rel\b[^>]*\br:id="([^"]*)"/.exec(m[2]);
            if (pageList.length < MAX_PAGES) pageList.push({ name: name ? decodeEntities(name[1]) : 'Page ' + (pageList.length + 1), target: rid && rels[rid[1]] ? 'visio/pages/' + rels[rid[1]].replace(/^\/?(visio\/pages\/)?/, '') : '' });
        }
        if (pageList.length === 0) {
            Object.keys(zip.files).filter((n) => /^visio\/pages\/page\d+\.xml$/.test(n)).slice(0, MAX_PAGES).forEach((n, i) => pageList.push({ name: 'Page ' + (i + 1), target: n }));
        }
        const pages = [];
        for (const p of pageList) {
            const xml = p.target ? await readPart(zip, p.target) : null;
            const texts = [];
            if (xml) for (const m of td.decode(xml).matchAll(/<Shape\b([^>]*)>([\s\S]*?)<\/Shape>/g)) {
                const textNode = /<Text\b[^>]*>([\s\S]*?)<\/Text>/.exec(m[2]);
                if (!textNode) continue;
                const t = decodeEntities(textNode[1].replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
                if (t && texts.length < 5000) texts.push(t);
            }
            pages.push({ title: p.name, paragraphs: texts });
        }
        const images = [];
        for (const name of Object.keys(zip.files)) {
            if (!/^visio\/media\//.test(name) || images.length >= MAX_IMAGES) continue;
            const data = await readPart(zip, name, 8 * 1024 * 1024);
            const mime = data ? imageMime(name, data) : '';
            if (mime) images.push({ name: name.replace(/^visio\/media\//, ''), mime, bytes: data });
        }
        const core = await readPart(zip, 'docProps/core.xml');
        const meta = [['Pages', String(pages.length)]];
        if (core) for (const [tag, label] of [['dc:title', 'Title'], ['dc:creator', 'Author']]) {
            const m = new RegExp('<' + tag + '[^>]*>([^<]*)</' + tag + '>').exec(td.decode(core));
            if (m && m[1].trim()) meta.push([label, decodeEntities(m[1]).trim()]);
        }
        if (pages.length === 0) notes.push('This drawing has no pages.');
        return { meta, notes, sections: pages, images };
    }

    // ---------------------------------------------------------------- iWork

    /** Snappy raw block decompression (the IWA parts hold chunks of it). Returns null when the data is damaged. */
    function snappy(src, limit) {
        let i = 0;
        let length = 0;
        let shift = 0;
        for (;;) {
            if (i >= src.length || shift > 28) return null;
            const b = src[i++];
            length |= (b & 0x7f) << shift;
            shift += 7;
            if (!(b & 0x80)) break;
        }
        if (length > limit) return null;
        const out = new Uint8Array(length);
        let o = 0;
        while (i < src.length && o < length) {
            const tag = src[i++];
            const kind = tag & 3;
            if (kind === 0) {
                let n = tag >> 2;
                if (n >= 60) {
                    const extra = n - 59;
                    if (i + extra > src.length) return null;
                    n = 0;
                    for (let k = 0; k < extra; k++) n |= src[i++] << (8 * k);
                }
                n += 1;
                if (i + n > src.length || o + n > length) return null;
                out.set(src.subarray(i, i + n), o);
                i += n;
                o += n;
            } else {
                let n;
                let offset;
                if (kind === 1) { if (i >= src.length) return null; n = ((tag >> 2) & 7) + 4; offset = ((tag >> 5) << 8) | src[i++]; } else if (kind === 2) { if (i + 2 > src.length) return null; n = (tag >> 2) + 1; offset = src[i] | (src[i + 1] << 8); i += 2; } else { if (i + 4 > src.length) return null; n = (tag >> 2) + 1; offset = (src[i] | (src[i + 1] << 8) | (src[i + 2] << 16) | (src[i + 3] << 24)) >>> 0; i += 4; }
                if (offset === 0 || offset > o || o + n > length) return null;
                for (let k = 0; k < n; k++, o++) out[o] = out[o - offset];
            }
        }
        return o === length ? out : null;
    }

    /** IWA part: chunks of [0x00, length (3 bytes)] + snappy data. */
    function iwaBytes(data) {
        const chunks = [];
        let at = 0;
        let total = 0;
        while (at + 4 <= data.length) {
            if (data[at] !== 0) return null;
            const len = data[at + 1] | (data[at + 2] << 8) | (data[at + 3] << 16);
            if (at + 4 + len > data.length) return null;
            const plain = snappy(data.subarray(at + 4, at + 4 + len), 1 << 24);
            if (!plain) return null;
            total += plain.length;
            if (total > MAX_PART) return null;
            chunks.push(plain);
            at += 4 + len;
        }
        const out = new Uint8Array(total);
        let o = 0;
        for (const c of chunks) { out.set(c, o); o += c.length; }
        return out;
    }

    /** Picks readable text runs out of binary records: UTF-8 runs of at least 12 characters that contain a space and no control characters. */
    function textRuns(bytes) {
        const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
        const found = [];
        let run = '';
        const close = () => {
            const s = run.trim();
            run = '';
            if (s.length >= 12 && /\s/.test(s) && /\p{L}{3}/u.test(s) && !/^[\w+/=-]{40,}$/.test(s) && found.length < MAX_STRINGS) found.push(s);
        };
        for (const ch of text) {
            const c = ch.charCodeAt(0);
            if (c < 0x20 || (c >= 0x7f && c <= 0x9f) || c === 0xfffd) close();
            else run += ch;
        }
        close();
        return found;
    }

    async function readIwork(JSZip, bytes, kindLabel) {
        const zip = await open(JSZip, bytes);
        const names = Object.keys(zip.files);
        const td = new TextDecoder();
        const notes = [];
        const images = [];
        const previewName = names.find((n) => /^(preview\.(jpg|jpeg|png)|QuickLook\/Preview\.(jpg|jpeg|png)|Data\/.*preview.*\.(jpg|png))$/i.test(n));
        if (previewName) {
            const data = await readPart(zip, previewName, 8 * 1024 * 1024);
            const mime = data ? imageMime(previewName, data) : '';
            if (mime) images.push({ name: 'Preview', mime, bytes: data });
        }
        const paragraphs = [];
        const xmlName = names.find((n) => /^(index\.xml|index\.apxl)$/i.test(n));
        const iwaNames = names.filter((n) => /\.iwa$/i.test(n)).slice(0, 200);
        let source = '';
        if (xmlName) {
            const xml = td.decode((await readPart(zip, xmlName, 64 * 1024 * 1024)) || new Uint8Array(0));
            for (const m of xml.matchAll(/<(?:sf:t|sf:ct|sf:p)\b[^>]*>([\s\S]*?)<\/(?:sf:t|sf:ct|sf:p)>/g)) {
                const t = decodeEntities(m[1].replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
                if (t && paragraphs.length < MAX_STRINGS) paragraphs.push(t);
            }
            source = 'index.xml';
        } else if (iwaNames.length > 0) {
            const seen = new Set();
            for (const name of iwaNames) {
                const raw = await readPart(zip, name);
                const plain = raw ? iwaBytes(raw) : null;
                if (!plain) { notes.push(name + ' could not be decompressed.'); continue; }
                for (const s of textRuns(plain)) if (!seen.has(s) && paragraphs.length < MAX_STRINGS) { seen.add(s); paragraphs.push(s); }
            }
            source = 'the compressed document parts (' + iwaNames.length + ')';
        } else {
            notes.push('This bundle has no readable document parts. It may be an iWork file saved as a package folder or an unknown version.');
        }
        if (source) notes.push('Text was taken from ' + source + ' on a best-effort basis. Layout, order, tables, formulas, charts and slide structure are not decoded.');
        if (images.length === 0) notes.push('The bundle has no preview image.');
        return { meta: [['Format', kindLabel], ['Parts', String(names.length)]], notes, sections: [{ title: 'Text found', paragraphs }], images };
    }

    return { readVsdx, readIwork, snappy, iwaBytes, textRuns };
});
