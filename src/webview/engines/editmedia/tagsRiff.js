/* Tags in RIFF/WAVE (the LIST INFO chunk) and AIFF (NAME, AUTH and ANNO chunks). Only the tag chunks change; every other chunk,
 * including the audio data, is copied byte for byte. A file whose last chunk is cut off is not rewritten.
 * Loaded as a classic script (window.UVTagsRiff) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./tagsBytes.js'));
    else root.UVTagsRiff = factory(root.UVTagsBytes);
})(typeof self !== 'undefined' ? self : this, function (B) {
    'use strict';

    const MAX_CHUNKS = 100000;
    const INFO = { title: 'INAM', artist: 'IART', album: 'IPRD', year: 'ICRD', track: 'ITRK', genre: 'IGNR', comment: 'ICMT' };
    const AIFF = { title: 'NAME', artist: 'AUTH', comment: 'ANNO' };

    /** Walks the chunks of a RIFF (little endian) or FORM (big endian) file. */
    function layout(bytes, kind) {
        const little = kind === 'wav';
        const sig = little ? 'RIFF' : 'FORM';
        if (bytes.length < 12 || B.tag4(bytes, 0) !== sig) throw new B.TagError('This is not a ' + (little ? 'WAV' : 'AIFF') + ' file (no ' + sig + ' header).');
        const form = B.tag4(bytes, 8);
        if (little ? form !== 'WAVE' : (form !== 'AIFF' && form !== 'AIFC')) throw new B.TagError('The file type inside the header is ' + JSON.stringify(form) + ', not ' + (little ? 'WAVE' : 'AIFF') + '.');
        const declared = (little ? B.le32(bytes, 4) : B.be32(bytes, 4)) + 8;
        const limit = Math.min(declared, bytes.length);
        const chunks = [];
        let pos = 12;
        let cut = declared > bytes.length;
        while (pos + 8 <= limit) {
            if (chunks.length >= MAX_CHUNKS) throw new B.TagError('The file has too many chunks.');
            const id = B.tag4(bytes, pos);
            const size = little ? B.le32(bytes, pos + 4) : B.be32(bytes, pos + 4);
            const end = pos + 8 + size;
            if (end > limit) { cut = true; break; }
            const padded = Math.min(end + (size & 1), limit);
            chunks.push({ id, start: pos, dataStart: pos + 8, dataEnd: end, end: padded });
            pos = padded;
        }
        return { little, chunks, form, trailing: bytes.subarray(pos >= limit ? limit : pos), cut, tailStart: pos };
    }

    const put = (little, n) => (little ? B.put32le(n) : B.put32be(n));
    function chunkBytes(little, id, data) {
        return B.concat([B.ascii(id), put(little, data.length), data, data.length & 1 ? Uint8Array.of(0) : new Uint8Array(0)]);
    }
    const emptyTags = () => ({ title: '', artist: '', album: '', year: '', track: '', genre: '', comment: '' });

    function infoEntries(bytes, list) {
        const out = [];
        let pos = list.dataStart + 4;
        while (pos + 8 <= list.dataEnd) {
            const id = B.tag4(bytes, pos);
            const size = B.le32(bytes, pos + 4);
            if (pos + 8 + size > list.dataEnd) break;
            out.push({ id, value: B.stripNul(B.utf8OrLatin1(bytes.subarray(pos + 8, pos + 8 + size))) });
            pos += 8 + size + (size & 1);
            if (out.length > 1000) break;
        }
        return out;
    }
    const infoLists = (bytes, l) => l.chunks.filter((c) => c.id === 'LIST' && B.tag4(bytes, c.dataStart) === 'INFO');

    function read(bytes, kind) {
        const l = layout(bytes, kind);
        const out = { format: kind, container: kind === 'wav' ? 'RIFF' : 'AIFF', version: kind === 'wav' ? 'LIST INFO' : 'NAME, AUTH and ANNO chunks', tags: emptyTags(), picture: null, notes: [], editable: true };
        if (l.cut) out.notes.push('The file is cut off. Tags can be read but a copy cannot be written.');
        if (kind === 'wav') {
            for (const list of infoLists(bytes, l)) {
                for (const e of infoEntries(bytes, list)) {
                    const field = Object.keys(INFO).find((f) => INFO[f] === e.id);
                    if (field && !out.tags[field]) out.tags[field] = e.value;
                }
            }
        } else {
            for (const [field, id] of Object.entries(AIFF)) {
                const chunk = l.chunks.find((c) => c.id === id);
                if (chunk) out.tags[field] = B.stripNul(B.utf8OrLatin1(bytes.subarray(chunk.dataStart, chunk.dataEnd)));
            }
            if (l.chunks.some((c) => c.id === 'ID3 ')) out.notes.push('The file also holds an ID3 chunk. It is kept as it is and not shown here.');
        }
        return out;
    }

    function textBytes(value) {
        return B.concat([B.utf8Bytes(value), Uint8Array.of(0)]);
    }

    function write(bytes, kind, edits) {
        const l = layout(bytes, kind);
        if (l.cut) throw new B.TagError('The file is cut off, so a copy with new tags cannot be written safely.');
        const current = read(bytes, kind).tags;
        const setTags = edits.tags || {};
        const changed = (f) => Object.prototype.hasOwnProperty.call(setTags, f) && String(setTags[f]) !== current[f];
        const little = l.little;
        if (kind === 'wav') {
            const lists = infoLists(bytes, l);
            const entries = [];
            for (const list of lists) entries.push(...infoEntries(bytes, list));
            let next = entries.slice();
            for (const [field, id] of Object.entries(INFO)) {
                if (!changed(field)) continue;
                const value = B.cleanText(setTags[field], field, field === 'comment' ? 8192 : 1024);
                const at = next.findIndex((e) => e.id === id);
                next = next.filter((e) => e.id !== id);
                if (value !== '') { if (at >= 0) next.splice(Math.min(at, next.length), 0, { id, value }); else next.push({ id, value }); }
            }
            const touched = ['title', 'artist', 'album', 'year', 'track', 'genre', 'comment'].some(changed);
            if (!touched) return B.concat([bytes]);
            const infoParts = [B.ascii('INFO')].concat(next.map((e) => chunkBytes(true, e.id, textBytes(e.value))));
            const body = B.concat(infoParts);
            const newList = next.length ? chunkBytes(true, 'LIST', body) : new Uint8Array(0);
            const dropped = new Set(lists);
            const parts = [bytes.subarray(0, 12)];
            for (const c of l.chunks) if (!dropped.has(c)) parts.push(bytes.subarray(c.start, c.end));
            parts.push(newList, bytes.subarray(l.tailStart));
            const out = B.concat(parts);
            out.set(B.put32le(out.length - 8), 4);
            return out;
        }
        const replaced = new Set();
        const added = [];
        for (const [field, id] of Object.entries(AIFF)) {
            if (!changed(field)) continue;
            const value = B.cleanText(setTags[field], field, field === 'comment' ? 8192 : 1024);
            replaced.add(id);
            if (value !== '') added.push(chunkBytes(false, id, B.utf8Bytes(value)));
        }
        const parts = [bytes.subarray(0, 12)];
        for (const c of l.chunks) if (!replaced.has(c.id)) parts.push(bytes.subarray(c.start, c.end));
        parts.push(...added, bytes.subarray(l.tailStart));
        const out = B.concat(parts);
        out.set(B.put32be(out.length - 8), 4);
        return out;
    }

    return { read, write, layout, WAV_FIELDS: ['title', 'artist', 'album', 'year', 'track', 'genre', 'comment'], AIFF_FIELDS: ['title', 'artist', 'comment'] };
});
