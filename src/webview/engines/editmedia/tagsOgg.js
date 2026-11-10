/* Ogg Vorbis and Opus tags. The comment header lives in the first pages of the stream; changing it changes how many pages the
 * headers need, so the headers are written again and every later page gets a new sequence number and checksum. The audio
 * data inside those pages is not changed. Only a single logical stream is edited; Ogg FLAC, Speex and files whose headers share
 * a page with audio are refused with a plain message.
 * Loaded as a classic script (window.UVTagsOgg) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./tagsBytes.js'), require('./tagsVorbis.js'));
    else root.UVTagsOgg = factory(root.UVTagsBytes, root.UVTagsVorbis);
})(typeof self !== 'undefined' ? self : this, function (B, V) {
    'use strict';

    const MAX_PAGES = 2000000;
    const CRC = (() => {
        const table = new Uint32Array(256);
        for (let i = 0; i < 256; i++) {
            let r = i << 24;
            for (let j = 0; j < 8; j++) r = (r & 0x80000000) ? ((r << 1) ^ 0x04c11db7) : (r << 1);
            table[i] = r >>> 0;
        }
        return table;
    })();
    function crc32(bytes) {
        let crc = 0;
        for (let i = 0; i < bytes.length; i++) crc = ((crc << 8) ^ CRC[((crc >>> 24) & 255) ^ bytes[i]]) >>> 0;
        return crc >>> 0;
    }

    function pages(bytes) {
        const list = [];
        let pos = 0;
        while (pos < bytes.length) {
            if (list.length >= MAX_PAGES) throw new B.TagError('The file has too many Ogg pages.');
            B.need(bytes, pos, 27, 'An Ogg page header');
            if (B.tag4(bytes, pos) !== 'OggS') {
                if (list.length === 0) throw new B.TagError('This is not an Ogg file (no OggS marker).');
                throw new B.TagError('The Ogg stream is damaged at byte ' + pos + '.');
            }
            const segments = bytes[pos + 26];
            B.need(bytes, pos + 27, segments, 'An Ogg segment table');
            let body = 0;
            for (let i = 0; i < segments; i++) body += bytes[pos + 27 + i];
            const end = pos + 27 + segments + body;
            B.need(bytes, pos, end - pos, 'An Ogg page');
            list.push({ start: pos, end, flags: bytes[pos + 5], serial: B.le32(bytes, pos + 14), seq: B.le32(bytes, pos + 18), lacing: bytes.subarray(pos + 27, pos + 27 + segments), body: bytes.subarray(pos + 27 + segments, end) });
            pos = end;
        }
        if (list.length === 0) throw new B.TagError('This is not an Ogg file.');
        return list;
    }

    /** Finds the header packets. Returns { kind: 'vorbis' | 'opus', packets, headerPages, serial }. */
    function headers(bytes) {
        const all = pages(bytes);
        const first = all[0];
        if (!(first.flags & 0x02)) throw new B.TagError('The first Ogg page is not the start of a stream.');
        const probe = first.body;
        let kind;
        let wanted;
        if (probe.length > 7 && probe[0] === 1 && B.latin1(probe.subarray(1, 7)) === 'vorbis') { kind = 'vorbis'; wanted = 3; }
        else if (B.latin1(probe.subarray(0, 8)) === 'OpusHead') { kind = 'opus'; wanted = 2; }
        else throw new B.TagError('Only Ogg Vorbis and Opus files are edited (this stream is another codec such as Ogg FLAC or Speex).');
        const packets = [];
        let current = [];
        let used = 0;
        for (const page of all) {
            if (page.serial !== first.serial) throw new B.TagError('The file holds more than one stream, which is not edited.');
            let at = 0;
            for (let i = 0; i < page.lacing.length; i++) {
                current.push(page.body.subarray(at, at + page.lacing[i]));
                at += page.lacing[i];
                if (page.lacing[i] < 255) { packets.push(B.concat(current)); current = []; }
            }
            used++;
            if (packets.length >= wanted) {
                if (current.length) throw new B.TagError('The Ogg header shares a page with audio, which this editor does not rewrite.');
                if (packets.length > wanted) throw new B.TagError('The Ogg header shares a page with audio, which this editor does not rewrite.');
                return { kind, packets, headerPages: used, serial: first.serial, all };
            }
            if (used > 64) break;
        }
        throw new B.TagError('The Ogg headers are cut off.');
    }

    function commentOffset(kind) { return kind === 'vorbis' ? 7 : 8; }

    function read(bytes, ext) {
        const h = headers(bytes);
        const packet = h.packets[1];
        const expect = h.kind === 'vorbis' ? (packet[0] === 3 && B.latin1(packet.subarray(1, 7)) === 'vorbis') : B.latin1(packet.subarray(0, 8)) === 'OpusTags';
        if (!expect) throw new B.TagError('The comment header is missing or damaged.');
        const parsed = V.parseComments(packet.subarray(commentOffset(h.kind)));
        const hasPicture = parsed.entries.some((e) => e.key === 'METADATA_BLOCK_PICTURE');
        return {
            format: ext === 'opus' || h.kind === 'opus' ? 'opus' : 'ogg', container: 'Ogg', version: h.kind === 'opus' ? 'Opus tags' : 'Vorbis comments', tags: V.tagsOf(parsed.entries), picture: null, editable: true,
            notes: hasPicture ? ['The file has an embedded picture. It is kept as it is and not shown here.'] : [],
        };
    }

    function pageBytes(flags, granule, serial, seq, lacing, body) {
        const header = new Uint8Array(27 + lacing.length);
        header.set(B.ascii('OggS'), 0);
        header[5] = flags;
        header.set(granule, 6);
        header.set(B.put32le(serial), 14);
        header.set(B.put32le(seq), 18);
        header[26] = lacing.length;
        header.set(lacing, 27);
        const page = B.concat([header, body]);
        page.set(B.put32le(crc32(page)), 22);
        return page;
    }
    function laceOf(length) {
        const out = [];
        let left = length;
        while (left >= 255) { out.push(255); left -= 255; }
        out.push(left);
        return out;
    }

    /** Pages for a list of packets: each page holds up to 255 segments; a packet may continue on the next page. */
    function buildPages(packets, serial, firstSeq, firstFlags) {
        const segments = [];
        packets.forEach((packet) => {
            const lace = laceOf(packet.length);
            let at = 0;
            lace.forEach((len, i) => { segments.push({ data: packet.subarray(at, at + len), ends: i === lace.length - 1 }); at += len; });
        });
        const out = [];
        let seq = firstSeq;
        for (let i = 0; i < segments.length; i += 255) {
            const slice = segments.slice(i, i + 255);
            const continued = i > 0 && !segments[i - 1].ends;
            const finalPage = i + 255 >= segments.length;
            const endsPacket = slice.some((s) => s.ends);
            const granule = finalPage || endsPacket ? new Uint8Array(8) : new Uint8Array(8).fill(255);
            const flags = (continued ? 1 : 0) | (i === 0 ? firstFlags : 0);
            out.push(pageBytes(flags, finalPage ? new Uint8Array(8) : granule, serial, seq++, Uint8Array.from(slice.map((s) => s.data.length)), B.concat(slice.map((s) => s.data))));
        }
        return { pages: out, nextSeq: seq };
    }

    function write(bytes, edits) {
        const h = headers(bytes);
        const old = h.packets[1];
        const parsed = V.parseComments(old.subarray(commentOffset(h.kind)));
        const entries = V.applyTags(parsed.entries, edits.tags || {});
        const comments = V.buildComments(parsed.vendor, entries);
        const comment = h.kind === 'vorbis' ? B.concat([Uint8Array.of(3), B.ascii('vorbis'), comments, Uint8Array.of(1)]) : B.concat([B.ascii('OpusTags'), comments]);
        const ident = buildPages([h.packets[0]], h.serial, 0, 0x02);
        const rest = buildPages(h.kind === 'vorbis' ? [comment, h.packets[2]] : [comment], h.serial, ident.nextSeq, 0);
        const parts = ident.pages.concat(rest.pages);
        let seq = rest.nextSeq;
        for (let i = h.headerPages; i < h.all.length; i++) {
            const page = bytes.slice(h.all[i].start, h.all[i].end);
            if (h.all[i].serial === h.serial) {
                page.set(B.put32le(seq++), 18);
                page.set(new Uint8Array(4), 22);
                page.set(B.put32le(crc32(page)), 22);
            }
            parts.push(page);
        }
        return B.concat(parts);
    }

    return { read, write, crc32, pages, FIELDS: V.FIELDS };
});
