/* Vorbis comments (the tag format of FLAC, Ogg Vorbis and Opus) and the FLAC container. Reads and writes title, artist, album,
 * date, track, genre and comment; a FLAC file also has a cover picture block. Entries this editor does not touch (replay gain,
 * lyrics, extra artists, embedded pictures in Ogg) are copied unchanged. The FLAC audio frames are copied byte for byte.
 * Loaded as a classic script (window.UVTagsVorbis) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./tagsBytes.js'), require('./tagsId3.js'));
    else root.UVTagsVorbis = factory(root.UVTagsBytes, root.UVTagsId3);
})(typeof self !== 'undefined' ? self : this, function (B, Id3) {
    'use strict';

    const MAX_ENTRIES = 100000;
    const MAX_BLOCKS = 2000;
    const KEYS = { title: ['TITLE'], artist: ['ARTIST'], album: ['ALBUM'], year: ['DATE', 'YEAR'], track: ['TRACKNUMBER'], genre: ['GENRE'], comment: ['COMMENT', 'DESCRIPTION'] };

    /** Parses a comment block that starts at bytes[0]. Returns { vendor, entries: [{ key, value }], length }. */
    function parseComments(bytes) {
        B.need(bytes, 0, 4, 'The comment block');
        const vendorLength = B.le32(bytes, 0);
        B.need(bytes, 4, vendorLength + 4, 'The comment block');
        const vendor = B.utf8(bytes.subarray(4, 4 + vendorLength));
        let pos = 4 + vendorLength;
        const count = B.le32(bytes, pos);
        pos += 4;
        if (count > MAX_ENTRIES) throw new B.TagError('The comment block lists ' + count + ' entries, which is more than this editor reads.');
        const entries = [];
        for (let i = 0; i < count; i++) {
            B.need(bytes, pos, 4, 'A comment entry');
            const length = B.le32(bytes, pos);
            B.need(bytes, pos + 4, length, 'A comment entry');
            const text = B.utf8(bytes.subarray(pos + 4, pos + 4 + length));
            pos += 4 + length;
            const eq = text.indexOf('=');
            entries.push(eq < 1 ? { key: '', value: text } : { key: text.slice(0, eq).toUpperCase(), value: text.slice(eq + 1), rawKey: text.slice(0, eq) });
        }
        return { vendor, entries, length: pos };
    }

    function buildComments(vendor, entries) {
        const parts = [];
        const v = B.utf8Bytes(vendor);
        parts.push(B.put32le(v.length), v, B.put32le(entries.length));
        for (const e of entries) {
            const text = B.utf8Bytes(e.key ? (e.rawKey || e.key) + '=' + e.value : e.value);
            parts.push(B.put32le(text.length), text);
        }
        return B.concat(parts);
    }

    function tagsOf(entries) {
        const tags = { title: '', artist: '', album: '', year: '', track: '', genre: '', comment: '' };
        for (const [field, keys] of Object.entries(KEYS)) {
            const found = entries.find((e) => keys.includes(e.key));
            if (found) tags[field] = found.value;
        }
        return tags;
    }

    /** Applies edited fields to the entry list: unchanged fields keep their entries; an empty value removes them. */
    function applyTags(entries, setTags) {
        const current = tagsOf(entries);
        let out = entries.slice();
        for (const [field, keys] of Object.entries(KEYS)) {
            if (!Object.prototype.hasOwnProperty.call(setTags, field) || String(setTags[field]) === current[field]) continue;
            const value = B.cleanText(setTags[field], field, field === 'comment' ? 8192 : 1024);
            out = out.filter((e) => !keys.includes(e.key));
            if (value !== '') out.push({ key: keys[0], value });
        }
        return out;
    }

    // ---- FLAC picture block ------------------------------------------------------------------
    function parsePicture(block) {
        B.need(block, 0, 8, 'The picture block');
        const type = B.be32(block, 0);
        const mimeLength = B.be32(block, 4);
        B.need(block, 8, mimeLength + 4, 'The picture block');
        const mime = B.latin1(block.subarray(8, 8 + mimeLength)).toLowerCase();
        let pos = 8 + mimeLength;
        const descLength = B.be32(block, pos);
        B.need(block, pos + 4, descLength + 20, 'The picture block');
        pos += 4 + descLength + 16;
        const dataLength = B.be32(block, pos);
        B.need(block, pos + 4, dataLength, 'The picture data');
        return { type, mime: mime === '-->' ? '' : (mime || Id3.sniffImage(block.subarray(pos + 4)) || ''), data: block.subarray(pos + 4, pos + 4 + dataLength) };
    }
    function buildPicture(picture) {
        if (!picture || !(picture.data instanceof Uint8Array) || picture.data.length === 0) throw new B.TagError('The cover picture is empty.');
        if (picture.data.length > B.MAX_PICTURE_BYTES) throw new B.TagError('The cover picture is larger than 16 MB.');
        if (!['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(picture.mime)) throw new B.TagError('The cover picture must be a JPEG, PNG, GIF or WebP image.');
        const mime = B.ascii(picture.mime);
        return B.concat([B.put32be(3), B.put32be(mime.length), mime, B.put32be(0), new Uint8Array(16), B.put32be(picture.data.length), picture.data]);
    }

    // ---- FLAC container ------------------------------------------------------------------------
    function flacBlocks(bytes) {
        if (B.tag4(bytes, 0) !== 'fLaC') throw new B.TagError('This is not a FLAC file (no fLaC marker).');
        const blocks = [];
        let pos = 4;
        for (;;) {
            if (blocks.length >= MAX_BLOCKS) throw new B.TagError('The file has too many metadata blocks.');
            B.need(bytes, pos, 4, 'A FLAC metadata block header');
            const last = (bytes[pos] & 0x80) !== 0;
            const type = bytes[pos] & 0x7f;
            const length = (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3];
            if (type === 127) throw new B.TagError('A FLAC metadata block has an invalid type.');
            B.need(bytes, pos + 4, length, 'A FLAC metadata block');
            blocks.push({ type, data: bytes.subarray(pos + 4, pos + 4 + length) });
            pos += 4 + length;
            if (last) break;
        }
        return { blocks, audioStart: pos };
    }

    function readFlac(bytes) {
        const { blocks } = flacBlocks(bytes);
        const out = { format: 'flac', container: 'FLAC', version: 'Vorbis comments', tags: tagsOf([]), picture: null, notes: [], editable: true };
        const vc = blocks.find((b) => b.type === 4);
        if (vc) out.tags = tagsOf(parseComments(vc.data).entries);
        const pics = blocks.filter((b) => b.type === 6).map((b) => { try { return parsePicture(b.data); } catch (error) { out.notes.push('A picture block is damaged and was not read.'); return null; } }).filter(Boolean);
        out.picture = pics.find((p) => p.type === 3) || pics[0] || null;
        return out;
    }

    function writeFlac(bytes, edits) {
        const { blocks, audioStart } = flacBlocks(bytes);
        const vc = blocks.find((b) => b.type === 4);
        const parsed = vc ? parseComments(vc.data) : { vendor: 'FileGrix', entries: [] };
        const entries = applyTags(parsed.entries, edits.tags || {});
        const kept = blocks.filter((b) => b.type !== 4 && b.type !== 1);
        let pictures = kept.filter((b) => b.type === 6);
        if (edits.picture !== undefined) {
            const decoded = pictures.map((b) => { try { return { b, p: parsePicture(b.data) }; } catch (error) { return { b, p: null }; } });
            const chosen = decoded.find((x) => x.p && x.p.type === 3) || decoded.find((x) => x.p) || null;
            const dropIt = chosen ? chosen.b : null;
            const replacement = edits.picture === null ? null : { type: 6, data: buildPicture(edits.picture) };
            const rebuilt = [];
            let placed = false;
            for (const b of kept) {
                if (b === dropIt) { if (replacement) { rebuilt.push(replacement); placed = true; } continue; }
                rebuilt.push(b);
            }
            if (replacement && !placed) rebuilt.push(replacement);
            kept.length = 0;
            kept.push(...rebuilt);
            pictures = kept.filter((b) => b.type === 6);
        }
        const withoutComment = kept.filter((b) => b.type !== 6);
        const list = withoutComment.concat([{ type: 4, data: buildComments(parsed.vendor, entries) }], pictures);
        const parts = [B.ascii('fLaC')];
        list.forEach((b, i) => {
            if (b.data.length > 0xffffff) throw new B.TagError('A metadata block is larger than FLAC allows (16 MB).');
            parts.push(Uint8Array.of((i === list.length - 1 ? 0x80 : 0) | b.type, (b.data.length >>> 16) & 255, (b.data.length >>> 8) & 255, b.data.length & 255), b.data);
        });
        parts.push(bytes.subarray(audioStart));
        return B.concat(parts);
    }

    return { parseComments, buildComments, tagsOf, applyTags, readFlac, writeFlac, parsePicture, buildPicture, FIELDS: ['title', 'artist', 'album', 'year', 'track', 'genre', 'comment'] };
});
