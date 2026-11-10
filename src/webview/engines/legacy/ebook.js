/* E-book readers: MOBI and AZW3 (PalmDB container, PalmDOC compression) and FictionBook 2 (fb2, XML). Gives metadata, a cover when
 * the file has one, and the text split into chapters. Encrypted (DRM) books and the Huffman/CDIC compression are reported, not read.
 * AZW3 (KF8) markup is flattened to text, so its chapter breaks are approximate. Loaded as a classic script (window.UVEbook). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVEbook = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MAX_RECORDS = 20000;
    const MAX_TEXT = 12 * 1024 * 1024;
    const MAX_CHAPTERS = 2000;
    const MAX_EXTH = 200;
    const EXTH_NAMES = { 100: 'Author', 101: 'Publisher', 103: 'Description', 104: 'ISBN', 105: 'Subject', 106: 'Published', 503: 'Title', 524: 'Language' };
    const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

    const decodeEntities = (s) => s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
        if (e[0] === '#') {
            const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
            return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
        }
        return Object.prototype.hasOwnProperty.call(ENTITIES, e.toLowerCase()) ? ENTITIES[e.toLowerCase()] : m;
    });

    /** Markup to chapters: a chapter starts at a heading or a page break. Returns [{title, paragraphs}]. */
    function htmlToChapters(html, fallbackTitle) {
        const cleaned = html.replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, '');
        const parts = cleaned.split(/(<h[1-3][^>]*>[\s\S]*?<\/h[1-3]>|<mbp:pagebreak[^>]*>)/i);
        const chapters = [];
        let current = { title: fallbackTitle, paragraphs: [] };
        const flush = () => { if (current.paragraphs.length > 0 || current.title !== fallbackTitle) chapters.push(current); };
        for (const part of parts) {
            if (/^<h[1-3]/i.test(part)) {
                if (current.paragraphs.length > 0 && chapters.length < MAX_CHAPTERS) chapters.push(current);
                current = { title: decodeEntities(part.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim() || fallbackTitle, paragraphs: [] };
            } else if (/^<mbp:pagebreak/i.test(part)) {
                if (current.paragraphs.length > 0 && chapters.length < MAX_CHAPTERS) { chapters.push(current); current = { title: fallbackTitle, paragraphs: [] }; }
            } else {
                const text = decodeEntities(part.replace(/<\/(p|div|li|tr|blockquote)>|<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, ''));
                for (const line of text.split(/\n+/)) {
                    const t = line.replace(/\s+/g, ' ').trim();
                    if (t) current.paragraphs.push(t);
                }
            }
        }
        flush();
        return chapters.slice(0, MAX_CHAPTERS);
    }

    function palmDocDecompress(data, out, limit) {
        let i = 0;
        while (i < data.length && out.length < limit) {
            const c = data[i++];
            if (c === 0 || (c >= 9 && c <= 0x7f)) out.push(c);
            else if (c >= 1 && c <= 8) { for (let k = 0; k < c && i < data.length; k++) out.push(data[i++]); } else if (c >= 0xc0) { out.push(0x20, c ^ 0x80); } else {
                if (i >= data.length) break;
                const pair = ((c << 8) | data[i++]) & 0x3fff;
                const distance = pair >> 3;
                const length = (pair & 7) + 3;
                if (distance === 0 || distance > out.length) break;
                for (let k = 0; k < length; k++) out.push(out[out.length - distance]);
            }
        }
    }

    /** Length of the extra data after the text of one record (trailing entries and the multibyte overlap), read from the end. */
    function trailingSize(rec, flags) {
        let size = 0;
        for (let bit = 15; bit >= 1; bit--) {
            if (!(flags & (1 << bit))) continue;
            let value = 0;
            let shift = 0;
            for (let p = rec.length - size - 1; p >= 0; p--) {
                value |= (rec[p] & 0x7f) << shift;
                shift += 7;
                if ((rec[p] & 0x80) || shift > 28) break;
            }
            size += value;
        }
        if (flags & 1) size += (rec[rec.length - size - 1] & 3) + 1;
        return Math.min(size, rec.length);
    }

    function imageType(b) {
        if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
        if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
        if (b.length > 4 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'image/gif';
        return '';
    }

    function readMobi(bytes) {
        const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        if (bytes.length < 80) throw new Error('The file is too short to be a MOBI book.');
        const count = v.getUint16(76, false);
        if (count < 1 || count > MAX_RECORDS || 78 + count * 8 > bytes.length) throw new Error('The book record list is damaged.');
        const offsets = [];
        for (let i = 0; i < count; i++) offsets.push(v.getUint32(78 + i * 8, false));
        const record = (n) => {
            const from = offsets[n];
            const to = n + 1 < count ? offsets[n + 1] : bytes.length;
            if (from === undefined || from > to || to > bytes.length) throw new Error('A book record lies outside the file.');
            return bytes.subarray(from, to);
        };
        // An AZW3 that also holds the older MOBI 6 text has a BOUNDARY record; the newer (KF8) book starts after it.
        let base = 0;
        const notes = [];
        for (let n = 1; n < Math.min(count, 4000); n++) {
            const r = record(n);
            if (r.length === 8 && String.fromCharCode(...r) === 'BOUNDARY') { base = n + 1; notes.push('This file holds a newer (KF8) book; its markup is flattened to text, so chapter breaks are approximate.'); break; }
        }
        const r0 = record(base);
        const rv = new DataView(r0.buffer, r0.byteOffset, r0.byteLength);
        if (r0.length < 16) throw new Error('The book header record is cut off.');
        const compression = rv.getUint16(0, false);
        const recordCount = rv.getUint16(8, false);
        const encryption = rv.getUint16(12, false);
        const meta = [];
        let encoding = 'windows-1252';
        let extraFlags = 0;
        let firstImage = -1;
        let coverOffset = -1;
        if (r0.length >= 132 && String.fromCharCode(...r0.subarray(16, 20)) === 'MOBI') {
            const headerLength = rv.getUint32(20, false);
            if (rv.getUint32(28, false) === 65001) encoding = 'utf-8';
            firstImage = rv.getUint32(108, false);
            if (headerLength >= 0xe4 && r0.length >= 0xf4) extraFlags = rv.getUint16(0xf2, false);
            const nameAt = rv.getUint32(84, false);
            const nameLen = rv.getUint32(88, false);
            if (nameLen > 0 && nameAt + nameLen <= r0.length) meta.push(['Title', new TextDecoder(encoding).decode(r0.subarray(nameAt, nameAt + nameLen))]);
            const exthAt = 16 + headerLength;
            if ((rv.getUint32(128, false) & 0x40) && exthAt + 12 <= r0.length && String.fromCharCode(...r0.subarray(exthAt, exthAt + 4)) === 'EXTH') {
                const total = Math.min(rv.getUint32(exthAt + 8, false), MAX_EXTH);
                let at = exthAt + 12;
                for (let i = 0; i < total && at + 8 <= r0.length; i++) {
                    const type = rv.getUint32(at, false);
                    const len = rv.getUint32(at + 4, false);
                    if (len < 8 || at + len > r0.length) break;
                    const data = r0.subarray(at + 8, at + len);
                    if (type === 201 && data.length === 4) coverOffset = new DataView(data.buffer, data.byteOffset, 4).getUint32(0, false);
                    else if (EXTH_NAMES[type]) {
                        const value = new TextDecoder(encoding).decode(data).trim();
                        const label = EXTH_NAMES[type];
                        if (value) { const old = meta.findIndex((r) => r[0] === label); if (old >= 0) meta[old][1] = value; else meta.push([label, value]); }
                    }
                    at += len;
                }
            }
        } else notes.push('The MOBI header is missing, so the text encoding is assumed to be Windows-1252.');
        let cover = null;
        if (coverOffset >= 0 && firstImage >= 0 && firstImage < 0xffff) {
            const n = base + firstImage + coverOffset;
            if (n < count) {
                const data = record(n);
                const mime = imageType(data);
                if (mime) cover = { mime, bytes: data.slice() };
            }
        }
        if (encryption !== 0) { notes.push('The book is protected by DRM; its text is not decoded.'); return { meta, notes, cover, chapters: [] }; }
        if (compression !== 1 && compression !== 2) { notes.push('This book uses a compression that is not decoded (' + (compression === 17480 ? 'Huffman/CDIC' : 'type ' + compression) + ').'); return { meta, notes, cover, chapters: [] }; }
        const out = [];
        for (let n = base + 1; n <= base + recordCount && n < count && out.length < MAX_TEXT; n++) {
            const rec = record(n);
            const text = rec.subarray(0, rec.length - trailingSize(rec, extraFlags));
            if (compression === 2) palmDocDecompress(text, out, MAX_TEXT);
            else for (const b of text) out.push(b);
        }
        if (out.length >= MAX_TEXT) notes.push('The text is cut at ' + Math.round(MAX_TEXT / 1048576) + ' MB.');
        const html = new TextDecoder(encoding).decode(Uint8Array.from(out));
        const title = (meta.find((r) => r[0] === 'Title') || [])[1] || 'Book';
        return { meta, notes, cover, chapters: htmlToChapters(html, title) };
    }

    // ---------------------------------------------------------------- fb2

    /** Tolerant element scanner for FictionBook: tags with attributes and text, nesting capped. Entities decoded; no markup is kept. */
    function scanXml(xml, maxDepth) {
        const root = { name: '#root', attrs: {}, children: [], text: '' };
        const stack = [root];
        const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
        let m;
        let nodes = 0;
        while ((m = re.exec(xml)) !== null) {
            if (++nodes > 2000000) throw new Error('The book has too many elements to read safely.');
            const top = stack[stack.length - 1];
            if (m[6] !== undefined) { top.children.push({ text: decodeEntities(m[6]) }); continue; }
            if (m[1] !== undefined && m[0].startsWith('<![CDATA[')) { top.children.push({ text: m[1] }); continue; }
            if (m[3] === undefined) continue;
            const name = m[3].toLowerCase().replace(/^.*:/, '');
            if (m[2] === '/') { if (stack.length > 1 && stack[stack.length - 1].name === name) stack.pop(); continue; }
            const attrs = {};
            const ar = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
            let a;
            while ((a = ar.exec(m[4] || '')) !== null) attrs[a[1].toLowerCase().replace(/^.*:/, '')] = decodeEntities(a[2] !== undefined ? a[2] : a[3]);
            const node = { name, attrs, children: [] };
            top.children.push(node);
            if (m[5] !== '/') {
                if (stack.length >= maxDepth) throw new Error('The book elements are nested too deeply.');
                stack.push(node);
            }
        }
        return root;
    }

    const textOf = (n) => (n.text !== undefined ? n.text : (n.children || []).map(textOf).join(''));
    const norm = (s) => s.replace(/\s+/g, ' ').trim();
    const firstChild = (n, name) => (n.children || []).find((c) => c.name === name);
    const allChildren = (n, name) => (n.children || []).filter((c) => c.name === name);
    function descend(n, names) {
        let cur = n;
        for (const name of names) { cur = cur && firstChild(cur, name); }
        return cur || null;
    }

    function readFb2(bytes) {
        const head = new TextDecoder('ascii').decode(bytes.subarray(0, 200));
        const enc = /encoding=["']([\w-]+)["']/i.exec(head);
        let xml;
        try {
            xml = new TextDecoder(enc ? enc[1] : 'utf-8').decode(bytes);
        } catch {
            xml = new TextDecoder('utf-8').decode(bytes);
        }
        const doc = scanXml(xml, 64);
        const book = firstChild(doc, 'fictionbook');
        if (!book) throw new Error('This is not a FictionBook file (no FictionBook element).');
        const info = descend(book, ['description', 'title-info']);
        const meta = [];
        const notes = [];
        if (info) {
            const title = firstChild(info, 'book-title');
            if (title) meta.push(['Title', norm(textOf(title))]);
            const authors = allChildren(info, 'author').map((a) => norm(['first-name', 'middle-name', 'last-name'].map((k) => (firstChild(a, k) ? textOf(firstChild(a, k)) : '')).join(' '))).filter(Boolean);
            if (authors.length) meta.push(['Author', authors.join(', ')]);
            const genres = allChildren(info, 'genre').map((g) => norm(textOf(g))).filter(Boolean);
            if (genres.length) meta.push(['Genre', genres.join(', ')]);
            const lang = firstChild(info, 'lang');
            if (lang) meta.push(['Language', norm(textOf(lang))]);
            const date = firstChild(info, 'date');
            if (date) meta.push(['Date', norm(textOf(date))]);
            const annotation = firstChild(info, 'annotation');
            if (annotation) meta.push(['Annotation', norm(textOf(annotation))]);
        }
        let cover = null;
        const coverImage = info && descend(info, ['coverpage', 'image']);
        if (coverImage && coverImage.attrs.href) {
            const id = coverImage.attrs.href.replace(/^#/, '');
            const bin = allChildren(book, 'binary').find((b) => b.attrs.id === id);
            if (bin) {
                try {
                    const raw = atob(textOf(bin).replace(/\s+/g, ''));
                    const data = Uint8Array.from(raw, (c) => c.charCodeAt(0));
                    const mime = imageType(data);
                    if (mime) cover = { mime, bytes: data };
                } catch {
                    notes.push('The cover image could not be decoded.');
                }
            }
        }
        const chapters = [];
        const addSection = (section, depth) => {
            if (chapters.length >= MAX_CHAPTERS) return;
            const t = firstChild(section, 'title');
            const paragraphs = [];
            for (const c of section.children) {
                if (c.name === 'p' || c.name === 'v' || c.name === 'subtitle' || c.name === 'text-author') { const s = norm(textOf(c)); if (s) paragraphs.push(s); } else if (c.name === 'epigraph' || c.name === 'cite' || c.name === 'poem') { const s = norm(textOf(c)); if (s) paragraphs.push(s); }
            }
            if (t || paragraphs.length > 0) chapters.push({ title: t ? norm(textOf(t)) : 'Section ' + (chapters.length + 1), paragraphs, depth });
            for (const c of allChildren(section, 'section')) if (depth < 32) addSection(c, depth + 1);
        };
        for (const body of allChildren(book, 'body')) {
            if (body.attrs.name === 'notes') continue;
            const bt = firstChild(body, 'title');
            if (bt && !allChildren(body, 'section').length) chapters.push({ title: norm(textOf(bt)), paragraphs: [] });
            for (const s of allChildren(body, 'section')) addSection(s, 0);
        }
        return { meta, notes, cover, chapters };
    }

    return { readMobi, readFb2, palmDocDecompress, htmlToChapters, scanXml };
});
