/* iTunes style tags for m4a: the ilst list inside moov/udta/meta. Reads and writes title, artist, album, year, track, genre,
 * comment and the cover picture. Other items are copied unchanged. When the moov box changes size and the media data comes
 * after it, every chunk offset (stco and co64) is moved by the same amount so the audio still plays; the audio bytes
 * themselves are never touched.
 * Loaded as a classic script (window.UVTagsMp4) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./tagsBytes.js'), require('./tagsId3.js'));
    else root.UVTagsMp4 = factory(root.UVTagsBytes, root.UVTagsId3);
})(typeof self !== 'undefined' ? self : this, function (B, Id3) {
    'use strict';

    const MAX_BOXES = 100000;
    const NAME = { title: '©nam', artist: '©ART', album: '©alb', year: '©day', genre: '©gen', comment: '©cmt' };

    /** Boxes between start and end. Each is { type, start, end, header } (header = 8, or 16 for a 64-bit size). */
    function boxes(bytes, start, end) {
        const out = [];
        let pos = start;
        while (pos < end) {
            if (out.length >= MAX_BOXES) throw new B.TagError('The file has too many boxes.');
            B.need(bytes, pos, 8, 'A box header');
            let size = B.be32(bytes, pos);
            const type = B.latin1(bytes.subarray(pos + 4, pos + 8));
            let header = 8;
            if (size === 1) {
                B.need(bytes, pos, 16, 'A box header');
                const hi = B.be32(bytes, pos + 8);
                if (hi > 0x1fffff) throw new B.TagError('A box is larger than this editor handles.');
                size = hi * 0x100000000 + B.be32(bytes, pos + 12);
                header = 16;
            } else if (size === 0) size = end - pos;
            if (size < header || pos + size > end) throw new B.TagError('The box "' + type + '" has a size that does not fit the file.');
            out.push({ type, start: pos, end: pos + size, header });
            pos += size;
        }
        return out;
    }
    const find = (list, type) => list.find((b) => b.type === type) || null;
    function makeBox(type, parts) {
        const body = B.concat(parts);
        return B.concat([B.put32be(body.length + 8), B.latin1Bytes(type), body]);
    }

    /** meta may or may not start with a 4 byte version field. */
    function metaChildrenStart(bytes, meta) {
        const at = meta.start + meta.header;
        return at + 8 <= meta.end && B.tag4(bytes, at + 4) === 'hdlr' ? at : at + 4;
    }

    function locate(bytes) {
        if (B.tag4(bytes, 4) !== 'ftyp') throw new B.TagError('This is not an MP4 audio file (no ftyp box).');
        const top = boxes(bytes, 0, bytes.length);
        const moov = find(top, 'moov');
        if (!moov) throw new B.TagError('The file has no moov box.');
        const moovKids = boxes(bytes, moov.start + moov.header, moov.end);
        const udta = find(moovKids, 'udta');
        const udtaKids = udta ? boxes(bytes, udta.start + udta.header, udta.end) : [];
        const meta = find(udtaKids, 'meta');
        let metaKids = [];
        let metaStart = 0;
        if (meta) { metaStart = metaChildrenStart(bytes, meta); metaKids = boxes(bytes, metaStart, meta.end); }
        const ilst = find(metaKids, 'ilst');
        const items = ilst ? boxes(bytes, ilst.start + ilst.header, ilst.end) : [];
        return { top, moov, moovKids, udta, udtaKids, meta, metaKids, metaStart, ilst, items };
    }

    /** The data boxes of an item: [{ flags, payload }]. */
    function dataOf(bytes, item) {
        return boxes(bytes, item.start + item.header, item.end).filter((b) => b.type === 'data' && b.end - b.start >= 16).map((b) => ({
            flags: (bytes[b.start + 9] << 16) | (bytes[b.start + 10] << 8) | bytes[b.start + 11], payload: bytes.subarray(b.start + 16, b.end),
        }));
    }
    const textOf = (bytes, item) => {
        const d = dataOf(bytes, item)[0];
        return d ? B.utf8(d.payload) : '';
    };

    function read(bytes) {
        const at = locate(bytes);
        const out = { format: 'm4a', container: 'MP4', version: 'iTunes tags', tags: { title: '', artist: '', album: '', year: '', track: '', genre: '', comment: '' }, picture: null, notes: [], editable: true };
        if (at.moov && boxes(bytes, 0, bytes.length).some((b) => b.type === 'moof')) out.notes.push('This is a fragmented MP4. Its chunk tables are not rewritten, so saving a copy is refused.');
        for (const item of at.items) {
            const kind = Object.keys(NAME).find((k) => NAME[k] === item.type);
            if (kind) out.tags[kind] = textOf(bytes, item);
            else if (item.type === 'trkn') {
                const d = dataOf(bytes, item)[0];
                if (d && d.payload.length >= 6) { const n = B.be16(d.payload, 2); const total = B.be16(d.payload, 4); out.tags.track = n ? (total ? n + '/' + total : String(n)) : ''; }
            } else if (item.type === 'gnre' && !out.tags.genre) {
                const d = dataOf(bytes, item)[0];
                if (d && d.payload.length >= 2) out.tags.genre = Id3.GENRES[B.be16(d.payload, 0) - 1] || '';
            } else if (item.type === 'covr') {
                const d = dataOf(bytes, item)[0];
                if (d && !out.picture && d.payload.length) out.picture = { mime: d.flags === 14 ? 'image/png' : d.flags === 13 ? 'image/jpeg' : Id3.sniffImage(d.payload) || 'image/jpeg', type: 3, data: d.payload };
            }
        }
        return out;
    }

    function textItem(type, value) {
        return makeBox(type, [makeBox('data', [Uint8Array.of(0, 0, 0, 1, 0, 0, 0, 0), B.utf8Bytes(value)])]);
    }
    function trackItem(value) {
        const m = /^\s*(\d{1,5})\s*(?:\/\s*(\d{1,5}))?\s*$/.exec(value);
        if (!m) throw new B.TagError('The track must be a number, or two numbers such as 3/12.');
        const n = Number(m[1]);
        const total = Number(m[2] || 0);
        if (n > 65535 || total > 65535) throw new B.TagError('The track numbers cannot be larger than 65535.');
        return makeBox('trkn', [makeBox('data', [Uint8Array.of(0, 0, 0, 0, 0, 0, 0, 0), Uint8Array.of(0, 0, n >> 8, n & 255, total >> 8, total & 255, 0, 0)])]);
    }
    function coverItem(picture) {
        if (!picture || !(picture.data instanceof Uint8Array) || picture.data.length === 0) throw new B.TagError('The cover picture is empty.');
        if (picture.data.length > B.MAX_PICTURE_BYTES) throw new B.TagError('The cover picture is larger than 16 MB.');
        const flag = { 'image/jpeg': 13, 'image/png': 14 }[picture.mime];
        if (!flag) throw new B.TagError('Only JPEG and PNG covers can be stored in an m4a file.');
        return makeBox('covr', [makeBox('data', [Uint8Array.of(0, 0, 0, flag, 0, 0, 0, 0), picture.data])]);
    }

    function patchOffsets(moov, oldEnd, delta) {
        if (delta === 0) return;
        const walk = (start, end, path) => {
            for (const box of boxes(moov, start, end)) {
                if (path.length < 4 && ['trak', 'mdia', 'minf', 'stbl'].includes(box.type) && (path.length === 0 || true)) walk(box.start + box.header, box.end, path.concat(box.type));
                if (box.type === 'stco' || box.type === 'co64') {
                    const wide = box.type === 'co64';
                    const at = box.start + box.header;
                    B.need(moov, at, 8, 'A chunk offset table');
                    const count = B.be32(moov, at + 4);
                    B.need(moov, at + 8, count * (wide ? 8 : 4), 'A chunk offset table');
                    for (let i = 0; i < count; i++) {
                        const p = at + 8 + i * (wide ? 8 : 4);
                        const value = wide ? B.be32(moov, p) * 0x100000000 + B.be32(moov, p + 4) : B.be32(moov, p);
                        if (value < oldEnd) continue;
                        const next = value + delta;
                        if (next < 0 || (!wide && next > 0xffffffff)) throw new B.TagError('A chunk offset no longer fits; the file would need 64-bit offsets.');
                        if (wide) { moov.set(B.put32be(Math.floor(next / 0x100000000)), p); moov.set(B.put32be(next % 0x100000000), p + 4); } else moov.set(B.put32be(next), p);
                    }
                }
            }
        };
        const kids = boxes(moov, 8, moov.length);
        for (const k of kids) if (k.type === 'trak') walk(k.start + k.header, k.end, ['trak']);
    }

    function write(bytes, edits) {
        const at = locate(bytes);
        if (at.top.some((b) => b.type === 'moof')) throw new B.TagError('Fragmented MP4 files are not edited.');
        const current = read(bytes).tags;
        const setTags = edits.tags || {};
        const changed = (f) => Object.prototype.hasOwnProperty.call(setTags, f) && String(setTags[f]) !== current[f];
        const replaced = new Set();
        const added = [];
        for (const field of Object.keys(NAME)) {
            if (!changed(field)) continue;
            const value = B.cleanText(setTags[field], field, field === 'comment' ? 8192 : 1024);
            replaced.add(NAME[field]);
            if (field === 'genre') replaced.add('gnre');
            if (value !== '') added.push(textItem(NAME[field], value));
        }
        if (changed('track')) {
            const value = B.cleanText(setTags.track, 'track', 16).trim();
            replaced.add('trkn');
            if (value !== '') added.push(trackItem(value));
        }
        if (edits.picture !== undefined) {
            replaced.add('covr');
            if (edits.picture !== null) added.push(coverItem(edits.picture));
        }
        const keptItems = at.items.filter((i) => !replaced.has(i.type)).map((i) => bytes.subarray(i.start, i.end));
        const ilst = makeBox('ilst', keptItems.concat(added));
        const hdlr = makeBox('hdlr', [Uint8Array.of(0, 0, 0, 0, 0, 0, 0, 0), B.ascii('mdir'), B.ascii('appl'), new Uint8Array(9)]);
        let meta;
        if (at.meta) {
            const lead = bytes.subarray(at.meta.start + at.meta.header, at.metaStart);
            const kids = at.metaKids.filter((k) => k.type !== 'ilst').map((k) => bytes.subarray(k.start, k.end));
            meta = makeBox('meta', [lead, ...kids, ilst]);
        } else meta = makeBox('meta', [new Uint8Array(4), hdlr, ilst]);
        const udtaKids = at.udta ? at.udtaKids.filter((k) => k.type !== 'meta').map((k) => bytes.subarray(k.start, k.end)) : [];
        const udta = makeBox('udta', [...udtaKids, meta]);
        const moovKids = at.moovKids.filter((k) => k.type !== 'udta').map((k) => bytes.subarray(k.start, k.end));
        const moov = makeBox('moov', [...moovKids, udta]);
        if (moov.length > 0xffffffff) throw new B.TagError('The moov box would be too large.');
        patchOffsets(moov, at.moov.end, moov.length - (at.moov.end - at.moov.start));
        return B.concat([bytes.subarray(0, at.moov.start), moov, bytes.subarray(at.moov.end)]);
    }

    return { read, write, boxes, FIELDS: ['title', 'artist', 'album', 'year', 'track', 'genre', 'comment'] };
});
