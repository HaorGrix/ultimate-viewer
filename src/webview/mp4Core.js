/* Reads the index of an MP4, MOV or M4A file (the ISO base media file format) without touching the picture or sound data.
 * Only the "moov" box is read into memory; the file itself is read in ranges through a reader, so a video of any size
 * can be opened. The result is a per-track table of samples (time, size, place in the file, keyframe or not) that
 * mp4Cut.js uses to plan a cut that copies the original bytes and never decodes or re-encodes anything.
 * Loaded in the webview as a classic script (window.UVMp4) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.UVMp4 = factory();
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MAX_MOOV_BYTES = 256 * 1024 * 1024;
    const MAX_SAMPLES = 20000000;
    const MAX_TOP_LEVEL_BOXES = 100000;
    /** What a file may start with: the type box, or the index or data of an old QuickTime movie. */
    const FIRST_BOXES = new Set(['ftyp', 'moov', 'mdat', 'free', 'skip', 'wide', 'pnot']);

    /** A problem the person can act on. `code` is stable for the interface, `message` is plain English for logs and tests. */
    class Mp4Error extends Error {
        constructor(code, message) {
            super(message);
            this.name = 'Mp4Error';
            this.code = code;
        }
    }

    const u16 = (b, o) => (b[o] << 8) | b[o + 1];
    const u32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
    const i32 = (b, o) => (b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3];
    const u64 = (b, o) => u32(b, o) * 4294967296 + u32(b, o + 4);
    const four = (b, o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);

    /** Boxes that only hold other boxes and that the planner needs to look into. */
    const CONTAINERS = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl', 'dinf', 'edts', 'tref', 'mvex']);
    /** Boxes that mean the samples are encrypted: such a file cannot be cut into something playable. */
    const PROTECTED = new Set(['saiz', 'saio', 'senc', 'sinf', 'encv', 'enca']);

    /**
     * Reads one box header at `offset` of `bytes`. A size of 0 means "to the end of the data"; a size of 1 means the
     * real size follows as 64 bits.
     * @returns {{ type: string, start: number, end: number, header: number } | null} null when the header is cut off or the size is impossible
     */
    function readHeader(bytes, offset, limit) {
        if (offset + 8 > limit) return null;
        let size = u32(bytes, offset);
        const type = four(bytes, offset + 4);
        let header = 8;
        if (size === 1) {
            if (offset + 16 > limit) return null;
            size = u64(bytes, offset + 8);
            header = 16;
        } else if (size === 0) {
            size = limit - offset;
        }
        if (size < header || offset + size > limit) return null;
        return { type, start: offset, end: offset + size, header };
    }

    /** Parses the children of a container into a tree. Boxes that are not containers keep only their position. */
    function parseTree(bytes, start, end, depth) {
        const nodes = [];
        let offset = start;
        while (offset < end) {
            const head = readHeader(bytes, offset, end);
            if (!head) throw new Mp4Error('broken', 'A box in the index is damaged.');
            const node = { type: head.type, start: head.start, end: head.end, header: head.header, children: null };
            if (CONTAINERS.has(head.type) && depth < 12) node.children = parseTree(bytes, head.start + head.header, head.end, depth + 1);
            nodes.push(node);
            offset = head.end;
        }
        return nodes;
    }

    const find = (nodes, type) => (nodes || []).find((n) => n.type === type) || null;
    const findAll = (nodes, type) => (nodes || []).filter((n) => n.type === type);
    const body = (bytes, node) => bytes.subarray(node.start + node.header, node.end);

    /**
     * Finds the top-level boxes of a file by reading only their headers.
     * @param {{ size: number, read(start: number, end: number): Promise<Uint8Array> }} reader
     * @returns {Promise<{ ftyp: Uint8Array | null, moov: { start: number, end: number } | null, mdats: { start: number, end: number }[], fragmented: boolean }>}
     */
    async function locate(reader) {
        const size = reader.size;
        let offset = 0;
        let ftyp = null;
        let moov = null;
        const mdats = [];
        let fragmented = false;
        let count = 0;
        while (offset < size) {
            count += 1;
            if (count > MAX_TOP_LEVEL_BOXES) throw new Mp4Error('broken', 'The file has too many boxes to be a normal video.');
            const head = await reader.read(offset, Math.min(size, offset + 16));
            if (head.length < 8) break;
            let boxSize = u32(head, 0);
            const type = four(head, 4);
            let header = 8;
            if (boxSize === 1) {
                if (head.length < 16) break;
                boxSize = u64(head, 8);
                header = 16;
            } else if (boxSize === 0) {
                boxSize = size - offset;
            }
            if (count === 1 && !FIRST_BOXES.has(type)) throw new Mp4Error('not-mp4', 'This is not an MP4 or MOV file.');
            if (boxSize < header) throw new Mp4Error('broken', 'A box of the file has an impossible size.');
            const end = Math.min(size, offset + boxSize);
            if (type === 'ftyp' && ftyp === null) ftyp = await reader.read(offset, end);
            else if (type === 'moov' && moov === null) moov = { start: offset, end };
            else if (type === 'mdat') mdats.push({ start: offset + header, end });
            else if (type === 'moof') fragmented = true;
            offset = end;
        }
        if (ftyp === null && moov === null) throw new Mp4Error('not-mp4', 'This is not an MP4 or MOV file.');
        return { ftyp, moov, mdats, fragmented };
    }

    /** Fixed-point 16.16 to a number. */
    const fixed = (value) => value / 65536;

    function parseTkhd(bytes, node) {
        const b = body(bytes, node);
        const version = b[0];
        const at = version === 1 ? 20 : 12;
        const trackId = u32(b, at);
        const duration = version === 1 ? u64(b, at + 8) : u32(b, at + 8);
        const matrixAt = (version === 1 ? 52 : 40) + 0;
        const matrix = [];
        for (let i = 0; i < 9; i += 1) matrix.push(i32(b, matrixAt + i * 4));
        const sizeAt = matrixAt + 36;
        return { version, flags: u32(b, 0) & 0xffffff, trackId, duration, matrix, matrixAt, width: fixed(u32(b, sizeAt)), height: fixed(u32(b, sizeAt + 4)) };
    }

    function parseMdhd(bytes, node) {
        const b = body(bytes, node);
        const version = b[0];
        return version === 1
            ? { version, timescale: u32(b, 20), duration: u64(b, 24) }
            : { version, timescale: u32(b, 12), duration: u32(b, 16) };
    }

    function parseMvhd(bytes, node) {
        const b = body(bytes, node);
        const version = b[0];
        return version === 1
            ? { version, timescale: u32(b, 20), duration: u64(b, 24) }
            : { version, timescale: u32(b, 12), duration: u32(b, 16) };
    }

    /** Reads an edit list. Only the shapes that map onto one plain timeline are accepted: empty time first, then one normal-speed edit. */
    function parseElst(bytes, node) {
        if (!node) return { emptyBefore: 0, mediaStart: 0, duration: null, simple: true };
        const b = body(bytes, node);
        const version = b[0];
        const count = u32(b, 4);
        let at = 8;
        let emptyBefore = 0;
        let mediaStart = null;
        let duration = null;
        let simple = true;
        for (let i = 0; i < count; i += 1) {
            let segment;
            let media;
            if (version === 1) {
                segment = u64(b, at);
                media = u32(b, at + 8) === 0xffffffff && u32(b, at + 12) === 0xffffffff ? -1 : u64(b, at + 8);
                at += 20;
            } else {
                segment = u32(b, at);
                media = i32(b, at + 4);
                at += 12;
            }
            const rate = i32(b, at - 4);
            if (media === -1) {
                if (mediaStart !== null) simple = false;
                emptyBefore += segment;
            } else if (mediaStart === null) {
                mediaStart = media;
                duration = segment;
                if (rate !== 0x10000) simple = false;
            } else {
                simple = false;
            }
        }
        return { emptyBefore, mediaStart: mediaStart === null ? 0 : mediaStart, duration, simple };
    }

    /** Expands the sample tables of one track into one value per sample. */
    function expandSamples(bytes, stbl, mdhd, trackType) {
        const stts = find(stbl, 'stts');
        const stsz = find(stbl, 'stsz');
        const stsc = find(stbl, 'stsc');
        const stco = find(stbl, 'stco');
        const co64 = find(stbl, 'co64');
        if (!stts || !stsz || !stsc || (!stco && !co64)) throw new Mp4Error('broken', 'A track has no sample table.');
        if (find(stbl, 'stz2')) throw new Mp4Error('unsupported', 'Compact sample sizes (stz2) are not supported.');

        const sz = body(bytes, stsz);
        const uniform = u32(sz, 4);
        const count = u32(sz, 8);
        if (count > MAX_SAMPLES) throw new Mp4Error('too-large', 'The video has too many frames to cut here.');
        const size = new Uint32Array(count);
        if (uniform === 0) {
            if (sz.length < 12 + count * 4) throw new Mp4Error('broken', 'A sample size table is cut off.');
            for (let i = 0; i < count; i += 1) size[i] = u32(sz, 12 + i * 4);
        } else {
            size.fill(uniform);
        }

        const st = body(bytes, stts);
        const sttsCount = u32(st, 4);
        const duration = new Uint32Array(count);
        const dts = new Float64Array(count);
        let index = 0;
        let time = 0;
        for (let e = 0; e < sttsCount; e += 1) {
            const n = u32(st, 8 + e * 8);
            const d = u32(st, 12 + e * 8);
            for (let k = 0; k < n && index < count; k += 1, index += 1) {
                duration[index] = d;
                dts[index] = time;
                time += d;
            }
        }
        if (index !== count) throw new Mp4Error('broken', 'The sample times do not match the sample sizes.');

        const ctts = find(stbl, 'ctts');
        let offsetCts = null;
        let cttsVersion = 0;
        if (ctts) {
            const c = body(bytes, ctts);
            cttsVersion = c[0];
            offsetCts = new Int32Array(count);
            const entries = u32(c, 4);
            let at = 0;
            for (let e = 0; e < entries; e += 1) {
                const n = u32(c, 8 + e * 8);
                const v = i32(c, 12 + e * 8);
                for (let k = 0; k < n && at < count; k += 1, at += 1) offsetCts[at] = v;
            }
        }

        const stss = find(stbl, 'stss');
        const sync = new Uint8Array(count);
        if (stss) {
            const s = body(bytes, stss);
            const entries = u32(s, 4);
            for (let e = 0; e < entries; e += 1) {
                const n = u32(s, 8 + e * 4);
                if (n >= 1 && n <= count) sync[n - 1] = 1;
            }
        } else {
            sync.fill(1);
        }

        const chunkSource = stco || co64;
        const chunkBody = body(bytes, chunkSource);
        const chunkCount = u32(chunkBody, 4);
        const wide = chunkSource.type === 'co64';
        const chunkOffset = (c) => (wide ? u64(chunkBody, 8 + c * 8) : u32(chunkBody, 8 + c * 4));
        const sc = body(bytes, stsc);
        const scCount = u32(sc, 4);
        const offset = new Float64Array(count);
        const description = new Uint16Array(count);
        let sample = 0;
        for (let e = 0; e < scCount; e += 1) {
            const first = u32(sc, 8 + e * 12);
            const per = u32(sc, 12 + e * 12);
            const desc = u32(sc, 16 + e * 12);
            const last = e + 1 < scCount ? u32(sc, 8 + (e + 1) * 12) - 1 : chunkCount;
            for (let chunk = first; chunk <= last && chunk <= chunkCount; chunk += 1) {
                let position = chunkOffset(chunk - 1);
                for (let k = 0; k < per && sample < count; k += 1, sample += 1) {
                    offset[sample] = position;
                    description[sample] = desc;
                    position += size[sample];
                }
            }
        }
        if (sample !== count) throw new Mp4Error('broken', 'The chunk table does not cover every sample.');
        return {
            count, size, duration, dts, cts: offsetCts, cttsVersion, sync, offset, description,
            hasStss: Boolean(stss), hasCtts: Boolean(ctts), timescale: mdhd.timescale, trackType,
        };
    }

    /**
     * Parses the bytes of a "moov" box.
     * @param {Uint8Array} moov the whole box, header included
     */
    function parseMovie(moov) {
        const root = readHeader(moov, 0, moov.length);
        if (!root || root.type !== 'moov') throw new Mp4Error('broken', 'The index of the file is not readable.');
        const tree = parseTree(moov, root.header, root.end, 0);
        if (find(tree, 'mvex')) throw new Mp4Error('fragmented', 'This video is stored in fragments.');
        if (find(tree, 'cmov')) throw new Mp4Error('unsupported', 'This file has a compressed index.');
        const mvhdNode = find(tree, 'mvhd');
        if (!mvhdNode) throw new Mp4Error('broken', 'The file has no movie header.');
        const mvhd = parseMvhd(moov, mvhdNode);
        const tracks = [];
        for (const trak of findAll(tree, 'trak')) {
            const tkhdNode = find(trak.children, 'tkhd');
            const mdia = find(trak.children, 'mdia');
            const mdhdNode = mdia && find(mdia.children, 'mdhd');
            const hdlr = mdia && find(mdia.children, 'hdlr');
            const minf = mdia && find(mdia.children, 'minf');
            const stblNode = minf && find(minf.children, 'stbl');
            if (!tkhdNode || !mdhdNode || !hdlr || !stblNode) throw new Mp4Error('broken', 'A track is missing its headers.');
            const handler = four(body(moov, hdlr), 8);
            const mdhd = parseMdhd(moov, mdhdNode);
            if (mdhd.timescale === 0) throw new Mp4Error('broken', 'A track has no time scale.');
            for (const node of stblNode.children) if (PROTECTED.has(node.type)) throw new Mp4Error('protected', 'This video is encrypted.');
            const stsd = find(stblNode.children, 'stsd');
            let sampleEntry = '';
            if (stsd) {
                const s = body(moov, stsd);
                sampleEntry = four(s, 12);
                if (PROTECTED.has(sampleEntry)) throw new Mp4Error('protected', 'This video is encrypted.');
            }
            const track = {
                trak, tkhd: parseTkhd(moov, tkhdNode), mdhd, handler, sampleEntry,
                edits: parseElst(moov, find(find(trak.children, 'edts') && find(trak.children, 'edts').children, 'elst')),
                stbl: stblNode, minf, mdia,
                samples: null,
            };
            if (!track.edits.simple) throw new Mp4Error('complex-edits', 'The timeline of this file has several edits.');
            const wanted = handler === 'vide' || handler === 'soun';
            track.samples = wanted ? expandSamples(moov, stblNode.children, mdhd, handler) : null;
            tracks.push(track);
        }
        if (tracks.length === 0) throw new Mp4Error('broken', 'The file has no tracks.');
        return { bytes: moov, tree, mvhdNode, mvhd, tracks };
    }

    /** The time (seconds, movie timeline) at which a sample of a track is shown. */
    function presentationTime(movie, track, index) {
        const s = track.samples;
        const media = s.dts[index] + (s.cts ? s.cts[index] : 0);
        return track.edits.emptyBefore / movie.mvhd.timescale + (media - track.edits.mediaStart) / s.timescale;
    }

    /** The end (seconds, movie timeline) of the last frame or sound block of a track, as the player shows it. */
    function trackEnd(movie, track) {
        const s = track.samples;
        if (!s || s.count === 0) return 0;
        let mediaEnd = 0;
        for (let i = 0; i < s.count; i += 1) mediaEnd = Math.max(mediaEnd, s.dts[i] + (s.cts ? s.cts[i] : 0) + s.duration[i]);
        let end = track.edits.emptyBefore / movie.mvhd.timescale + (mediaEnd - track.edits.mediaStart) / s.timescale;
        if (track.edits.duration !== null) end = Math.min(end, (track.edits.emptyBefore + track.edits.duration) / movie.mvhd.timescale);
        return end;
    }

    /** Opens a file through a reader and returns its movie model, with the facts the interface needs. */
    async function open(reader) {
        const found = await locate(reader);
        if (found.fragmented) throw new Mp4Error('fragmented', 'This video is stored in fragments.');
        if (!found.moov) throw new Mp4Error('no-index', 'The file has no index, so it cannot be played or cut.');
        const length = found.moov.end - found.moov.start;
        if (length > MAX_MOOV_BYTES) throw new Mp4Error('too-large', 'The index of this video is too large to read.');
        const moov = await reader.read(found.moov.start, found.moov.end);
        const movie = parseMovie(moov);
        movie.ftyp = found.ftyp;
        movie.mdats = found.mdats;
        movie.fileSize = reader.size;
        const reference = movie.tracks.find((t) => t.handler === 'vide' && t.samples && t.samples.count > 0) || movie.tracks.find((t) => t.handler === 'soun' && t.samples && t.samples.count > 0);
        if (!reference) throw new Mp4Error('no-media', 'The file has no picture or sound to cut.');
        movie.reference = reference;
        movie.duration = Math.max(...movie.tracks.filter((t) => t.samples).map((t) => trackEnd(movie, t)));
        // Every sample must lie inside the data of the file; otherwise a cut would copy bytes that are not there.
        for (const track of movie.tracks) {
            const s = track.samples;
            if (!s) continue;
            for (let i = 0; i < s.count; i += 1) {
                if (s.offset[i] + s.size[i] > reader.size) throw new Mp4Error('truncated', 'The file ends before its last frames.');
            }
        }
        return movie;
    }

    /** A reader over bytes that are already in memory. */
    function bytesReader(bytes) {
        return { size: bytes.length, read: async (start, end) => bytes.subarray(start, end) };
    }

    return { Mp4Error, open, locate, parseMovie, presentationTime, trackEnd, bytesReader, readHeader, find, findAll, body, u16, u32, i32, u64, four, MAX_MOOV_BYTES };
});
