/* ID3v2.3 and ID3v2.4 tags for mp3: read title, artist, album, year, track, genre, comment and the cover picture, and write
 * a new file whose audio bytes are exactly the original ones. Frames this editor does not touch are copied unchanged
 * (same bytes, same flags). ID3v2.2 is read as "not edited" and an ID3v1 block at the end of the file is never touched.
 * Loaded as a classic script (window.UVTagsId3) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./tagsBytes.js'));
    else root.UVTagsId3 = factory(root.UVTagsBytes);
})(typeof self !== 'undefined' ? self : this, function (B) {
    'use strict';

    const MAX_FRAMES = 5000;
    const GENRES = ['Blues', 'Classic Rock', 'Country', 'Dance', 'Disco', 'Funk', 'Grunge', 'Hip-Hop', 'Jazz', 'Metal', 'New Age', 'Oldies', 'Other', 'Pop', 'R&B', 'Rap', 'Reggae', 'Rock', 'Techno', 'Industrial', 'Alternative', 'Ska', 'Death Metal', 'Pranks', 'Soundtrack', 'Euro-Techno', 'Ambient', 'Trip-Hop', 'Vocal', 'Jazz+Funk', 'Fusion', 'Trance', 'Classical', 'Instrumental', 'Acid', 'House', 'Game', 'Sound Clip', 'Gospel', 'Noise', 'Alternative Rock', 'Bass', 'Soul', 'Punk', 'Space', 'Meditative', 'Instrumental Pop', 'Instrumental Rock', 'Ethnic', 'Gothic', 'Darkwave', 'Techno-Industrial', 'Electronic', 'Pop-Folk', 'Eurodance', 'Dream', 'Southern Rock', 'Comedy', 'Cult', 'Gangsta', 'Top 40', 'Christian Rap', 'Pop/Funk', 'Jungle', 'Native American', 'Cabaret', 'New Wave', 'Psychedelic', 'Rave', 'Showtunes', 'Trailer', 'Lo-Fi', 'Tribal', 'Acid Punk', 'Acid Jazz', 'Polka', 'Retro', 'Musical', 'Rock & Roll', 'Hard Rock'];
    const FIELD_FRAME = { title: 'TIT2', artist: 'TPE1', album: 'TALB', track: 'TRCK', genre: 'TCON' };

    const synchsafe = (b, at) => ((b[at] & 0x7f) << 21) | ((b[at + 1] & 0x7f) << 14) | ((b[at + 2] & 0x7f) << 7) | (b[at + 3] & 0x7f);
    function putSynchsafe(n) { return Uint8Array.of((n >>> 21) & 0x7f, (n >>> 14) & 0x7f, (n >>> 7) & 0x7f, n & 0x7f); }

    function unsync(bytes) {
        const out = [];
        for (let i = 0; i < bytes.length; i++) {
            out.push(bytes[i]);
            if (bytes[i] === 0xff && bytes[i + 1] === 0x00) i++;
        }
        return Uint8Array.from(out);
    }

    /** Finds the tag at the start of the file. Returns { version, flags, bodyStart, bodyEnd, audioStart } or null when there is none. */
    function locate(bytes) {
        if (bytes.length < 10 || bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) return null;
        const version = bytes[3];
        if (version < 2 || version > 4) throw new B.TagError('This ID3 tag version (2.' + version + ') is not known.');
        for (let i = 6; i < 10; i++) if (bytes[i] & 0x80) throw new B.TagError('The ID3 tag size is not valid.');
        const size = synchsafe(bytes, 6);
        const flags = bytes[5];
        const footer = version === 4 && (flags & 0x10) ? 10 : 0;
        if (10 + size + footer > bytes.length) throw new B.TagError('The ID3 tag says it is larger than the file, so the file is cut off or damaged.');
        return { version, flags, bodyStart: 10, bodyEnd: 10 + size, audioStart: 10 + size + footer };
    }

    /** Splits the tag body into frames. Stops, with a note, at the first frame that cannot be real. */
    function readFrames(bytes, tag) {
        let body = bytes.subarray(tag.bodyStart, tag.bodyEnd);
        const notes = [];
        if (tag.version === 3 && (tag.flags & 0x80)) body = unsync(body);
        let pos = 0;
        if (tag.flags & 0x40) {
            if (body.length < 6) throw new B.TagError('The ID3 extended header is cut off.');
            pos = tag.version === 4 ? synchsafe(body, 0) : 4 + B.be32(body, 0);
            if (pos > body.length) throw new B.TagError('The ID3 extended header size is wrong.');
        }
        const frames = [];
        while (pos + 10 <= body.length) {
            if (body[pos] === 0) break;
            const id = B.latin1(body.subarray(pos, pos + 4));
            if (!/^[A-Z0-9]{4}$/.test(id)) { notes.push('A frame header at byte ' + pos + ' is not valid; reading stopped there.'); break; }
            const size = tag.version === 4 ? synchsafe(body, pos + 4) : B.be32(body, pos + 4);
            if (pos + 10 + size > body.length) { notes.push('Frame ' + id + ' says it is larger than the tag; it and the frames after it were not read.'); break; }
            if (frames.length >= MAX_FRAMES) { notes.push('The tag has more than ' + MAX_FRAMES + ' frames; the rest were not read.'); break; }
            frames.push({ id, flags: body.subarray(pos + 8, pos + 10), data: body.subarray(pos + 10, pos + 10 + size) });
            pos += 10 + size;
        }
        return { frames, notes };
    }

    function frameOpaque(frame, version) {
        const f1 = frame.flags[0];
        const f2 = frame.flags[1];
        return version === 4 ? (f2 & 0x0c) !== 0 : (f1 & 0xc0) !== 0;
    }
    /** The frame payload ready to decode: removes the v2.4 data length indicator and per-frame unsynchronisation. */
    function payload(frame, version) {
        if (frameOpaque(frame, version)) return null;
        let data = frame.data;
        if (version === 4) {
            if (frame.flags[1] & 0x01) data = data.subarray(4);
            if (frame.flags[1] & 0x02) data = unsync(data);
        }
        return data;
    }

    /** Index of the end of a terminated string at `from` for the encoding, and the width of the terminator. */
    function terminator(data, from, enc) {
        if (enc === 1 || enc === 2) {
            for (let i = from; i + 1 < data.length; i += 2) if (data[i] === 0 && data[i + 1] === 0) return { end: i, next: i + 2 };
            return { end: data.length, next: data.length };
        }
        for (let i = from; i < data.length; i++) if (data[i] === 0) return { end: i, next: i + 1 };
        return { end: data.length, next: data.length };
    }
    function decodeText(data, enc) {
        if (enc === 0) return B.latin1(data);
        if (enc === 3) return B.utf8(data);
        if (enc === 1 || enc === 2) {
            let little = enc === 1;
            let d = data;
            if (d.length >= 2 && d[0] === 0xff && d[1] === 0xfe) { little = true; d = d.subarray(2); }
            else if (d.length >= 2 && d[0] === 0xfe && d[1] === 0xff) { little = false; d = d.subarray(2); }
            else if (enc === 1) little = true;
            return B.utf16(d, little);
        }
        return null;
    }

    function textOf(frame, version) {
        const data = payload(frame, version);
        if (!data || data.length < 1) return null;
        const text = decodeText(data.subarray(1), data[0]);
        if (text === null) return null;
        // eslint-disable-next-line no-control-regex
        return text.split('\u0000').filter((part, i, all) => part !== '' || all.length === 1).join(' / ').replace(/\u0000/g, '');
    }
    function commentOf(frame, version) {
        const data = payload(frame, version);
        if (!data || data.length < 5) return null;
        const enc = data[0];
        const desc = terminator(data, 4, enc);
        const text = decodeText(data.subarray(desc.next), enc);
        return text === null ? null : { language: B.latin1(data.subarray(1, 4)), description: decodeText(data.subarray(4, desc.end), enc) || '', text: B.stripNul(text) };
    }
    function pictureOf(frame, version) {
        const data = payload(frame, version);
        if (!data || data.length < 4) return null;
        const enc = data[0];
        const mimeEnd = terminator(data, 1, 0);
        if (mimeEnd.next >= data.length) return null;
        const type = data[mimeEnd.next];
        const desc = terminator(data, mimeEnd.next + 1, enc);
        const picture = data.subarray(desc.next);
        let mime = B.latin1(data.subarray(1, mimeEnd.end)).toLowerCase();
        if (mime === 'jpg' || mime === '') mime = sniffImage(picture) || 'image/jpeg';
        return { mime, type, data: picture };
    }
    function sniffImage(d) {
        if (d.length > 3 && d[0] === 0xff && d[1] === 0xd8) return 'image/jpeg';
        if (d.length > 7 && d[0] === 0x89 && d[1] === 0x50 && d[2] === 0x4e && d[3] === 0x47) return 'image/png';
        if (d.length > 5 && d[0] === 0x47 && d[1] === 0x49 && d[2] === 0x46) return 'image/gif';
        if (d.length > 11 && B.tag4(d, 0) === 'RIFF' && B.tag4(d, 8) === 'WEBP') return 'image/webp';
        return null;
    }
    function genreName(text) {
        const m = /^\((\d{1,3})\)(.*)$/.exec(text);
        if (m) return m[2] || GENRES[Number(m[1])] || text;
        return /^\d{1,3}$/.test(text) && GENRES[Number(text)] ? GENRES[Number(text)] : text;
    }
    const front = (pics) => pics.find((p) => p.picture && p.picture.type === 3) || pics.find((p) => p.picture) || null;

    /** Reads the tag. `tags` is { title, artist, album, year, track, genre, comment } (empty strings when absent). */
    function read(bytes) {
        const tag = locate(bytes);
        const out = { format: 'mp3', container: 'ID3', version: '', tags: { title: '', artist: '', album: '', year: '', track: '', genre: '', comment: '' }, picture: null, notes: [], editable: true };
        if (!tag) { out.version = 'none'; return out; }
        if (tag.version === 2) { out.version = 'ID3v2.2'; out.editable = false; out.notes.push('ID3v2.2 tags are older than this editor handles, so they are not shown or edited.'); return out; }
        out.version = 'ID3v2.' + tag.version;
        const { frames, notes } = readFrames(bytes, tag);
        out.notes.push(...notes);
        const first = (id) => frames.find((f) => f.id === id);
        for (const [field, id] of Object.entries(FIELD_FRAME)) {
            const frame = first(id);
            const text = frame ? textOf(frame, tag.version) : '';
            out.tags[field] = text === null ? '' : text;
            if (text === null) out.notes.push('Frame ' + id + ' is compressed, encrypted or in an unknown text encoding and was not read.');
        }
        out.tags.genre = genreName(out.tags.genre);
        const yearFrame = first('TDRC') || first('TYER');
        out.tags.year = yearFrame ? textOf(yearFrame, tag.version) || '' : '';
        const comments = frames.filter((f) => f.id === 'COMM').map((f) => commentOf(f, tag.version)).filter(Boolean);
        const comment = comments.find((c) => c.description === '') || comments[0];
        out.tags.comment = comment ? comment.text : '';
        const pics = frames.filter((f) => f.id === 'APIC').map((f) => ({ frame: f, picture: pictureOf(f, tag.version) }));
        const chosen = front(pics);
        out.picture = chosen ? chosen.picture : null;
        return out;
    }

    function frameBytes(version, id, data, flags) {
        const size = version === 4 ? putSynchsafe(data.length) : B.put32be(data.length);
        return B.concat([B.ascii(id), size, flags || new Uint8Array(2), data]);
    }
    function encodeText(version, text) {
        if (version === 4) return B.concat([Uint8Array.of(3), B.utf8Bytes(text)]);
        if (B.fitsLatin1(text)) return B.concat([Uint8Array.of(0), B.latin1Bytes(text)]);
        return B.concat([Uint8Array.of(1, 0xff, 0xfe), B.utf16Bytes(text, true)]);
    }
    function encodeComment(version, language, text) {
        const lang = /^[a-z]{3}$/i.test(language) ? B.ascii(language) : B.ascii('eng');
        const t = encodeText(version, text);
        const emptyDescription = t[0] === 1 ? Uint8Array.of(0xff, 0xfe, 0, 0) : Uint8Array.of(0);
        return B.concat([t.subarray(0, 1), lang, emptyDescription, t.subarray(1)]);
    }
    function encodePicture(picture) {
        if (!picture || !(picture.data instanceof Uint8Array) || picture.data.length === 0) throw new B.TagError('The cover picture is empty.');
        if (picture.data.length > B.MAX_PICTURE_BYTES) throw new B.TagError('The cover picture is larger than 16 MB.');
        if (!['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(picture.mime)) throw new B.TagError('The cover picture must be a JPEG, PNG, GIF or WebP image.');
        return B.concat([Uint8Array.of(0), B.ascii(picture.mime), Uint8Array.of(0, 3, 0), picture.data]);
    }

    /**
     * Returns a new file with the edits applied and the original audio bytes after the tag. `edits.tags` holds the fields to
     * set (an empty string removes the frame; a value equal to the current one leaves the frame as it was). `edits.picture` is
     * undefined (keep), null (remove the cover) or { mime, data } (replace or add the front cover).
     */
    function write(bytes, edits) {
        const tag = locate(bytes);
        if (tag && tag.version === 2) throw new B.TagError('ID3v2.2 tags are not edited.');
        const version = tag ? tag.version : 3;
        const parsed = tag ? readFrames(bytes, tag) : { frames: [], notes: [] };
        if (parsed.notes.length) throw new B.TagError('The tag is damaged (' + parsed.notes[0] + ') so it cannot be rewritten safely.');
        const current = read(bytes).tags;
        let frames = parsed.frames.map((f) => ({ id: f.id, flags: f.flags, data: f.data, raw: true }));
        const setTags = edits.tags || {};
        const drop = (pred) => { frames = frames.filter((f) => !pred(f)); };
        const add = (id, data) => frames.push({ id, flags: new Uint8Array(2), data, raw: false });
        const changed = (field) => Object.prototype.hasOwnProperty.call(setTags, field) && String(setTags[field]) !== current[field];

        for (const [field, id] of Object.entries(FIELD_FRAME)) {
            if (!changed(field)) continue;
            const value = B.cleanText(setTags[field], field, 1024);
            drop((f) => f.id === id);
            if (value !== '') add(id, encodeText(version, value));
        }
        if (changed('year')) {
            const value = B.cleanText(setTags.year, 'year', 32);
            drop((f) => f.id === 'TDRC' || f.id === 'TYER');
            if (value !== '') add(version === 4 ? 'TDRC' : 'TYER', encodeText(version, value));
        }
        if (changed('comment')) {
            const value = B.cleanText(setTags.comment, 'comment', 8192);
            const comms = frames.filter((f) => f.id === 'COMM').map((f) => ({ f, c: commentOf(f, version) }));
            const target = comms.find((x) => x.c && x.c.description === '') || comms[0] || null;
            const language = target && target.c ? target.c.language : 'eng';
            if (target) drop((f) => f === target.f);
            if (value !== '') add('COMM', encodeComment(version, language, value));
        }
        if (edits.picture !== undefined) {
            const pics = frames.filter((f) => f.id === 'APIC').map((f) => ({ frame: f, picture: pictureOf(f, version) }));
            const chosen = front(pics);
            if (chosen) drop((f) => f === chosen.frame);
            if (edits.picture !== null) add('APIC', encodePicture(edits.picture));
        }
        const body = B.concat(frames.map((f) => frameBytes(version, f.id, f.data, f.flags)));
        if (body.length > 0x0fffffff) throw new B.TagError('The tag would be larger than an ID3 tag can be.');
        const audio = bytes.subarray(tag ? tag.audioStart : 0);
        const header = B.concat([B.ascii('ID3'), Uint8Array.of(version, 0, 0), putSynchsafe(body.length)]);
        return B.concat([header, body, audio]);
    }

    return { read, write, locate, GENRES, sniffImage, FIELDS: ['title', 'artist', 'album', 'year', 'track', 'genre', 'comment'] };
});
