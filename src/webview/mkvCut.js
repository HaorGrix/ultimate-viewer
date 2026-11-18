/* Plans a cut of a WebM or Matroska file that changes no picture and no sound: the chosen frames and sound blocks are
 * copied byte for byte. Only the file around them is written again: the header, the list of tracks, the index (Cues), the
 * start of every cluster and, in the first cluster of a part, the time stamps of its blocks (a part always starts at 0).
 * Nothing is decoded or encoded, so the quality of every kept frame is exactly the quality of the original.
 *
 * A part starts at the last keyframe at or before the requested start and ends at the requested end. Frames that come after
 * the keyframe in the file but are shown before it are left out, because they need frames that are not kept.
 *
 * The result is a plan in the same form as mp4Cut.js makes: new header bytes, then byte ranges. Because the clusters
 * need new bytes of their own, a range whose source is -1 points into `plan.inline`, bytes the plan carries itself.
 * Loaded as a classic script (window.UVMkv) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVMkv = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    class MkvError extends Error {
        constructor(code, message) {
            super(message);
            this.name = 'MkvError';
            this.code = code;
        }
    }

    const ID = {
        EBML: 0x1a45dfa3, DocType: 0x4282, Segment: 0x18538067, SeekHead: 0x114d9b74, Seek: 0x4dbb, SeekID: 0x53ab, SeekPosition: 0x53ac,
        Info: 0x1549a966, TimecodeScale: 0x2ad7b1, Duration: 0x4489, Tracks: 0x1654ae6b, TrackEntry: 0xae, TrackNumber: 0xd7, TrackUID: 0x73c5,
        TrackType: 0x83, CodecID: 0x86, DefaultDuration: 0x23e383, Video: 0xe0, PixelWidth: 0xb0, PixelHeight: 0xba, Cues: 0x1c53bb6b,
        CuePoint: 0xbb, CueTime: 0xb3, CueTrackPositions: 0xb7, CueTrack: 0xf7, CueClusterPosition: 0xf1, Cluster: 0x1f43b675, Timecode: 0xe7,
        SimpleBlock: 0xa3, BlockGroup: 0xa0, Block: 0xa1, ReferenceBlock: 0xfb, Tags: 0x1254c367, Attachments: 0x1941a469, Chapters: 0x1043a770,
        Void: 0xec, CRC32: 0xbf,
    };
    const MAX_RANGES = 2000000;
    const MAX_CLUSTER_BYTES = 256 * 1024 * 1024;
    const MAX_CLUSTER_HOPS = 100000;
    /** How many video blocks after the end are looked at for frames that are shown before it but stored after it. */
    const REORDER_WINDOW = 32;
    /** How many clusters back a keyframe is looked for. */
    const MAX_BACK = 200;
    const MIN_PART = 0.05;
    const IDENTITY = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000];
    const EXTENSIONS = ['webm', 'mkv', 'mka'];

    // ---------------------------------------------------------------- reading numbers

    const vintLength = (first) => (first === 0 ? 9 : Math.clz32(first) - 23);

    function readId(bytes, at) {
        const length = vintLength(bytes[at]);
        if (length > 4 || at + length > bytes.length) throw new MkvError('broken', 'The file is damaged.');
        let id = 0;
        for (let i = 0; i < length; i += 1) id = id * 256 + bytes[at + i];
        return { id, length };
    }

    function readSize(bytes, at) {
        const length = vintLength(bytes[at]);
        if (length > 8 || at + length > bytes.length) throw new MkvError('broken', 'The file is damaged.');
        let value = bytes[at] & (0xff >> length);
        let allOnes = value === (0xff >> length);
        for (let i = 1; i < length; i += 1) {
            value = value * 256 + bytes[at + i];
            if (bytes[at + i] !== 0xff) allOnes = false;
        }
        return { value, length, unknown: allOnes };
    }

    const readUint = (bytes, at, length) => {
        let value = 0;
        for (let i = 0; i < length; i += 1) value = value * 256 + bytes[at + i];
        return value;
    };

    function readFloat(bytes, at, length) {
        const view = new DataView(bytes.buffer, bytes.byteOffset + at, length);
        if (length === 4) return view.getFloat32(0);
        if (length === 8) return view.getFloat64(0);
        return 0;
    }

    /** The child elements of a buffer between two offsets: { id, start, dataStart, end } with offsets in the buffer. */
    function children(bytes, from, to) {
        const out = [];
        let at = from;
        while (at < to) {
            const { id, length: idLength } = readId(bytes, at);
            const size = readSize(bytes, at + idLength);
            if (size.unknown) throw new MkvError('unknown-size', 'This file has an element of unknown length, as a live recording has.');
            const dataStart = at + idLength + size.length;
            const end = dataStart + size.value;
            if (end > to) throw new MkvError('broken', 'The file is damaged.');
            out.push({ id, start: at, dataStart, end });
            at = end;
        }
        return out;
    }

    // ---------------------------------------------------------------- writing numbers

    const concat = (parts) => {
        const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
        let at = 0;
        for (const p of parts) { out.set(p, at); at += p.length; }
        return out;
    };

    function uintBytes(value, length) {
        let n = length;
        if (!n) {
            n = 1;
            while (n < 8 && value >= 2 ** (8 * n)) n += 1;
        }
        const out = new Uint8Array(n);
        let rest = value;
        for (let i = n - 1; i >= 0; i -= 1) { out[i] = rest % 256; rest = Math.floor(rest / 256); }
        return out;
    }

    const idBytes = (id) => uintBytes(id, id > 0xffffff ? 4 : id > 0xffff ? 3 : id > 0xff ? 2 : 1);

    /** A size in 8 bytes, whatever the number: the size of a piece can then be written before its content is known. */
    function size8(value) {
        const out = uintBytes(value, 8);
        out[0] = 0x01;
        return out;
    }

    function sizeBytes(value) {
        let n = 1;
        while (n < 8 && value >= 2 ** (7 * n) - 1) n += 1;
        const out = uintBytes(value, n);
        out[0] |= 0x80 >> (n - 1);
        return out;
    }

    const element = (id, body) => concat([idBytes(id), sizeBytes(body.length), body]);
    const uintElement = (id, value, length) => element(id, uintBytes(value, length));

    // ---------------------------------------------------------------- the index of the file

    async function readHeader(reader, at) {
        const bytes = await reader.read(at, Math.min(reader.size, at + 16));
        const { id, length: idLength } = readId(bytes, 0);
        const size = readSize(bytes, idLength);
        return { id, start: at, dataStart: at + idLength + size.length, size: size.value, unknown: size.unknown, end: size.unknown ? -1 : at + idLength + size.length + size.value };
    }

    function parseTracks(bytes) {
        const root = children(bytes, 0, bytes.length);
        const tracksEl = root.find((e) => e.id === ID.Tracks);
        if (!tracksEl) throw new MkvError('no-media', 'The file has no tracks.');
        const tracks = [];
        for (const entry of children(bytes, tracksEl.dataStart, tracksEl.end)) {
            if (entry.id !== ID.TrackEntry) continue;
            const track = { number: 0, uid: 0, type: 0, codec: '', defaultDuration: 0, width: 0, height: 0, entry: bytes.subarray(entry.start, entry.end) };
            for (const child of children(bytes, entry.dataStart, entry.end)) {
                const length = child.end - child.dataStart;
                if (child.id === ID.TrackNumber) track.number = readUint(bytes, child.dataStart, length);
                else if (child.id === ID.TrackUID) track.uid = readUint(bytes, child.dataStart, length);
                else if (child.id === ID.TrackType) track.type = readUint(bytes, child.dataStart, length);
                else if (child.id === ID.CodecID) track.codec = String.fromCharCode(...bytes.subarray(child.dataStart, child.end));
                else if (child.id === ID.DefaultDuration) track.defaultDuration = readUint(bytes, child.dataStart, length);
                else if (child.id === ID.Video) {
                    for (const v of children(bytes, child.dataStart, child.end)) {
                        if (v.id === ID.PixelWidth) track.width = readUint(bytes, v.dataStart, v.end - v.dataStart);
                        else if (v.id === ID.PixelHeight) track.height = readUint(bytes, v.dataStart, v.end - v.dataStart);
                    }
                }
            }
            track.handler = track.type === 1 ? 'vide' : track.type === 2 ? 'soun' : 'other';
            track.sampleEntry = track.codec;
            track.samples = { count: 1 };
            track.tkhd = { matrix: IDENTITY };
            tracks.push(track);
        }
        if (tracks.length === 0) throw new MkvError('no-media', 'The file has no tracks.');
        return tracks;
    }

    function parseCues(bytes, base, trackNumber) {
        const root = children(bytes, 0, bytes.length);
        const cues = root.find((e) => e.id === ID.Cues);
        const list = [];
        if (!cues) return list;
        for (const point of children(bytes, cues.dataStart, cues.end)) {
            if (point.id !== ID.CuePoint) continue;
            let time = 0;
            const found = [];
            for (const child of children(bytes, point.dataStart, point.end)) {
                if (child.id === ID.CueTime) time = readUint(bytes, child.dataStart, child.end - child.dataStart);
                else if (child.id === ID.CueTrackPositions) {
                    let track = 0;
                    let position = -1;
                    for (const part of children(bytes, child.dataStart, child.end)) {
                        if (part.id === ID.CueTrack) track = readUint(bytes, part.dataStart, part.end - part.dataStart);
                        else if (part.id === ID.CueClusterPosition) position = readUint(bytes, part.dataStart, part.end - part.dataStart);
                    }
                    if (position >= 0) found.push({ track, position });
                }
            }
            for (const f of found) if (f.track === trackNumber) list.push({ time, pos: base + f.position });
        }
        const seen = new Set();
        return list.filter((c) => (seen.has(c.pos) ? false : seen.add(c.pos))).sort((a, b) => a.time - b.time);
    }

    async function clusterAt(movie, pos) {
        const h = await readHeader(movie.reader, pos);
        if (h.id !== ID.Cluster) throw new MkvError('broken', 'The file is damaged.');
        if (h.unknown) throw new MkvError('unknown-size', 'This file has a cluster of unknown length, as a live recording has.');
        const end = Math.min(h.end, movie.segmentEnd);
        const head = await movie.reader.read(h.dataStart, Math.min(end, h.dataStart + 64));
        let tc = 0;
        let at = 0;
        while (at < head.length) {
            const { id, length: idLength } = readId(head, at);
            const size = readSize(head, at + idLength);
            const dataStart = at + idLength + size.length;
            if (id === ID.Timecode) { tc = readUint(head, dataStart, size.value); break; }
            if (id !== ID.CRC32 && id !== ID.Void) break;
            at = dataStart + size.value;
        }
        return { start: pos, dataStart: h.dataStart, end, tc };
    }

    /**
     * Reads the index of a WebM or Matroska file: the tracks, the length, and the places of the clusters. The data of the file
     * is not read. Reader: { size, read(start, end) }.
     */
    async function open(reader) {
        if (reader.size < 32) throw new MkvError('not-mkv', 'This file is not a WebM or Matroska video.');
        const first = await readHeader(reader, 0).catch(() => null);
        if (!first || first.id !== ID.EBML || first.unknown) throw new MkvError('not-mkv', 'This file is not a WebM or Matroska video.');
        const ebml = await reader.read(0, first.end);
        let docType = '';
        for (const child of children(ebml, first.dataStart, ebml.length)) if (child.id === ID.DocType) docType = String.fromCharCode(...ebml.subarray(child.dataStart, child.end));
        if (docType !== 'webm' && docType !== 'matroska') throw new MkvError('not-mkv', 'This file is not a WebM or Matroska video.');
        const segment = await readHeader(reader, first.end).catch(() => null);
        if (!segment || segment.id !== ID.Segment) throw new MkvError('not-mkv', 'This file is not a WebM or Matroska video.');
        if (!segment.unknown && segment.end > reader.size) throw new MkvError('truncated', 'The file ends before the last frames of the video, so it cannot be cut.');
        const segmentStart = segment.dataStart;
        const segmentEnd = segment.unknown ? reader.size : Math.min(reader.size, segment.end);

        const top = {};
        let at = segmentStart;
        let firstCluster = -1;
        while (at < segmentEnd) {
            let h;
            try { h = await readHeader(reader, at); } catch (error) { if (error instanceof MkvError) break; throw error; }
            if (h.id === ID.Cluster) { firstCluster = at; break; }
            if (h.unknown) throw new MkvError('unknown-size', 'This file has an element of unknown length, as a live recording has.');
            top[h.id] = top[h.id] || { start: at, end: Math.min(h.end, segmentEnd) };
            at = h.end;
        }
        if (firstCluster < 0) throw new MkvError('no-index', 'The file has no video or sound data.');
        const movie = { kind: 'mkv', docType, reader, fileSize: reader.size, segmentStart, segmentEnd, ebml, firstCluster, };

        // Elements that sit after the clusters are found through the SeekHead.
        if (top[ID.SeekHead]) {
            const seek = await reader.read(top[ID.SeekHead].start, top[ID.SeekHead].end);
            const root = children(seek, 0, seek.length)[0];
            for (const entry of root ? children(seek, root.dataStart, root.end) : []) {
                if (entry.id !== ID.Seek) continue;
                let wanted = 0;
                let position = -1;
                for (const part of children(seek, entry.dataStart, entry.end)) {
                    if (part.id === ID.SeekID) wanted = readUint(seek, part.dataStart, part.end - part.dataStart);
                    else if (part.id === ID.SeekPosition) position = readUint(seek, part.dataStart, part.end - part.dataStart);
                }
                if (position >= 0 && !top[wanted] && [ID.Cues, ID.Tags, ID.Attachments, ID.Chapters].includes(wanted)) {
                    try {
                        const h = await readHeader(reader, segmentStart + position);
                        if (h.id === wanted && !h.unknown && h.end <= segmentEnd) top[wanted] = { start: h.start, end: h.end };
                    } catch (error) { if (!(error instanceof MkvError)) throw error; }
                }
            }
        }
        if (!top[ID.Info] || !top[ID.Tracks]) throw new MkvError('no-index', 'The file has no index of its tracks.');
        const info = await reader.read(top[ID.Info].start, top[ID.Info].end);
        const tracksBytes = await reader.read(top[ID.Tracks].start, top[ID.Tracks].end);
        movie.infoBytes = info;
        movie.tracksBytes = tracksBytes;
        movie.tracks = parseTracks(tracksBytes);
        let scale = 1000000;
        let durationTicks = 0;
        const infoRoot = children(info, 0, info.length)[0];
        for (const child of children(info, infoRoot.dataStart, infoRoot.end)) {
            if (child.id === ID.TimecodeScale) scale = readUint(info, child.dataStart, child.end - child.dataStart);
            else if (child.id === ID.Duration) durationTicks = readFloat(info, child.dataStart, child.end - child.dataStart);
        }
        movie.scale = scale;
        const picture = movie.tracks.find((t) => t.handler === 'vide');
        movie.reference = picture || movie.tracks[0];
        movie.frameDuration = movie.reference.defaultDuration ? movie.reference.defaultDuration / 1e9 : 0.04;
        movie.hasVideo = Boolean(picture);
        if (top[ID.Tags]) movie.tagsBytes = await reader.read(top[ID.Tags].start, top[ID.Tags].end);
        if (top[ID.Attachments]) movie.attachments = top[ID.Attachments];

        movie.cues = [];
        if (top[ID.Cues]) movie.cues = parseCues(await reader.read(top[ID.Cues].start, top[ID.Cues].end), segmentStart, movie.reference.number);
        if (movie.cues.length === 0) {
            // No index of keyframes: the clusters are found one after the other, from each header to the next.
            movie.clusters = [];
            let pos = firstCluster;
            while (pos < segmentEnd) {
                if (movie.clusters.length > MAX_CLUSTER_HOPS) throw new MkvError('too-large', 'This video has too many clusters to be cut here.');
                let h;
                try { h = await readHeader(reader, pos); } catch (error) { if (error instanceof MkvError) break; throw error; }
                if (h.id === ID.Cluster) movie.clusters.push(await clusterAt(movie, pos));
                if (h.unknown) break;
                pos = h.end;
            }
            if (movie.clusters.length === 0) throw new MkvError('no-index', 'The file has no video or sound data.');
        }
        movie.durationTicks = durationTicks;
        if (!(durationTicks > 0)) movie.durationTicks = await lastTime(movie);
        movie.duration = (movie.durationTicks * scale) / 1e9;
        if (!(movie.duration > 0)) throw new MkvError('no-media', 'The file has no picture or sound to cut.');
        return movie;
    }

    async function lastCluster(movie) {
        if (movie.clusters) return movie.clusters[movie.clusters.length - 1];
        let ref = await clusterAt(movie, movie.cues[movie.cues.length - 1].pos);
        for (;;) {
            if (ref.end >= movie.segmentEnd) return ref;
            let h;
            try { h = await readHeader(movie.reader, ref.end); } catch (error) { if (error instanceof MkvError) return ref; throw error; }
            if (h.id !== ID.Cluster) return ref;
            ref = await clusterAt(movie, ref.end);
        }
    }

    async function lastTime(movie) {
        const parsed = await parseCluster(movie, await lastCluster(movie));
        let last = 0;
        for (const b of parsed.blocks) last = Math.max(last, b.time);
        return last + (movie.frameDuration * 1e9) / movie.scale;
    }

    // ---------------------------------------------------------------- the blocks of a cluster

    function blockHeader(bytes, at) {
        const length = vintLength(bytes[at]);
        const track = readUint(bytes, at, length) & (2 ** (7 * length) - 1);
        const rel = (bytes[at + length] << 8) | bytes[at + length + 1];
        return { track, rel: rel >= 0x8000 ? rel - 0x10000 : rel, flags: bytes[at + length + 2], trackLength: length };
    }

    /** Reads one cluster and lists its blocks in file order. Offsets are positions in the file. */
    async function parseCluster(movie, cluster) {
        if (cluster.end - cluster.dataStart > MAX_CLUSTER_BYTES) throw new MkvError('too-large', 'This video has a cluster that is too large to be cut here.');
        const bytes = await movie.reader.read(cluster.dataStart, cluster.end);
        const blocks = [];
        let tc = cluster.tc;
        for (const child of children(bytes, 0, bytes.length)) {
            if (child.id === ID.Timecode) {
                tc = readUint(bytes, child.dataStart, child.end - child.dataStart);
            } else if (child.id === ID.SimpleBlock) {
                const h = blockHeader(bytes, child.dataStart);
                blocks.push({ kind: 'simple', track: h.track, rel: h.rel, flags: h.flags, key: Boolean(h.flags & 0x80), trackLength: h.trackLength, start: cluster.dataStart + child.start, end: cluster.dataStart + child.end, frameStart: cluster.dataStart + child.dataStart + h.trackLength + 3 });
            } else if (child.id === ID.BlockGroup) {
                let block = null;
                let reference = false;
                let blockFirst = false;
                for (const part of children(bytes, child.dataStart, child.end)) {
                    if (part.id === ID.Block && !block) { block = part; blockFirst = part.start === child.dataStart; }
                    else if (part.id === ID.ReferenceBlock) reference = true;
                }
                if (!block) continue;
                const h = blockHeader(bytes, block.dataStart);
                blocks.push({ kind: 'group', track: h.track, rel: h.rel, flags: h.flags, key: !reference, trackLength: h.trackLength, blockFirst, start: cluster.dataStart + child.start, end: cluster.dataStart + child.end, blockEnd: cluster.dataStart + block.end, frameStart: cluster.dataStart + block.dataStart + h.trackLength + 3 });
            }
        }
        for (const b of blocks) b.time = tc + b.rel;
        return { cluster, tc, blocks };
    }

    // ---------------------------------------------------------------- finding places

    const toTicks = (movie, seconds) => Math.round((seconds * 1e9) / movie.scale);
    const toSeconds = (movie, ticks) => (ticks * movie.scale) / 1e9;

    /** The cluster before or at a time, and the way back to the clusters before it. */
    async function clusterNear(movie, ticks, back = 0) {
        if (movie.clusters) {
            let index = movie.clusters.findIndex((c, i) => i === movie.clusters.length - 1 || movie.clusters[i + 1].tc > ticks);
            index = Math.max(0, index - back);
            return { ref: movie.clusters[index], index };
        }
        let index = 0;
        for (let i = 0; i < movie.cues.length; i += 1) if (movie.cues[i].time <= ticks) index = i;
        index = Math.max(0, index - back);
        return { ref: await clusterAt(movie, movie.cues[index].pos), index };
    }

    async function nextCluster(movie, ref) {
        if (ref.end >= movie.segmentEnd) return null;
        let pos = ref.end;
        while (pos < movie.segmentEnd) {
            let h;
            try { h = await readHeader(movie.reader, pos); } catch (error) { if (error instanceof MkvError) return null; throw error; }
            if (h.id === ID.Cluster) return clusterAt(movie, pos);
            if (h.unknown) return null;
            pos = h.end;
        }
        return null;
    }

    /** Where a part that is asked to start at `startTicks` really starts: the last keyframe of the picture at or before it. */
    async function findStart(movie, startTicks, withPicture) {
        const clamped = Math.max(0, Math.min(startTicks, movie.durationTicks));
        if (!withPicture) {
            const { ref } = await clusterNear(movie, clamped);
            return { time: clamped, parsed: await parseCluster(movie, ref), index: -1 };
        }
        const pictureNumber = movie.reference.number;
        for (let back = 0; back < MAX_BACK; back += 1) {
            const { ref, index } = await clusterNear(movie, clamped, back);
            const parsed = await parseCluster(movie, ref);
            let found = -1;
            parsed.blocks.forEach((b, i) => {
                if (b.track === pictureNumber && b.key && b.time <= clamped && (found < 0 || b.time >= parsed.blocks[found].time)) found = i;
            });
            if (found >= 0) return { time: parsed.blocks[found].time, parsed, index: found };
            if (index === 0) break;
        }
        const { ref } = await clusterNear(movie, 0);
        const parsed = await parseCluster(movie, ref);
        const keyIndex = parsed.blocks.findIndex((b) => b.track === pictureNumber && b.key);
        if (keyIndex < 0) throw new MkvError('open-gop', 'The picture of this video has no keyframe to start a cut at.');
        return { time: parsed.blocks[keyIndex].time, parsed, index: keyIndex };
    }

    async function resolveParts(movie, segments, withPicture) {
        if (!segments || segments.length === 0) throw new MkvError('empty', 'There is nothing to keep.');
        const resolved = [];
        for (const seg of segments) {
            if (!(seg.end - seg.start >= MIN_PART)) throw new MkvError('too-short', 'A part is too short to hold a whole frame.');
            const startTicks = toTicks(movie, seg.start);
            const endTicks = Math.min(toTicks(movie, seg.end), movie.durationTicks);
            const found = await findStart(movie, startTicks, withPicture);
            if (endTicks <= found.time) throw new MkvError('too-short', 'A part is too short to hold a whole frame.');
            const last = resolved[resolved.length - 1];
            if (last && found.time <= last.endTicks && found.time >= last.startTicks) {
                last.endTicks = Math.max(last.endTicks, endTicks);
                last.requestedEnd = Math.max(last.requestedEnd, seg.end);
                last.merged = true;
            } else {
                resolved.push({ requestedStart: seg.start, requestedEnd: seg.end, startTicks: found.time, endTicks, found, merged: false });
            }
        }
        return resolved;
    }

    const shownPart = (movie, part) => ({ source: 0, requestedStart: part.requestedStart, requestedEnd: part.requestedEnd, start: toSeconds(movie, part.startTicks), end: toSeconds(movie, part.endTicks), merged: part.merged });

    /** What a cut would keep, without planning it: where each part starts and ends. */
    async function previewEdit(inputs, segments, keep) {
        const movie = inputs[0].movie;
        return (await resolveParts(movie, segments, keep !== 'audio' && movie.hasVideo)).map((part) => shownPart(movie, part));
    }

    // ---------------------------------------------------------------- the plan

    /** The blocks of a part, in file order, from the keyframe to the end. */
    async function collectPart(movie, part, tracks, withPicture) {
        const pictureNumber = movie.reference.number;
        const groups = [];
        let parsed = part.found.parsed;
        let startIndex = part.found.index;
        let afterEnd = 0;
        let ended = false;
        while (parsed && !ended) {
            const kept = [];
            parsed.blocks.forEach((b, i) => {
                if (ended || !tracks.has(b.track)) return;
                const isPicture = withPicture && b.track === pictureNumber;
                if (startIndex >= 0 && parsed === part.found.parsed && isPicture && i < startIndex) return;
                if (b.time < part.startTicks) return;
                if (b.time < part.endTicks) { kept.push(b); return; }
                if (isPicture) {
                    afterEnd += 1;
                    if (afterEnd > REORDER_WINDOW) ended = true;
                } else if (!withPicture) {
                    ended = true;
                }
            });
            if (kept.length) groups.push({ tc: parsed.tc, blocks: kept });
            if (ended) break;
            const next = await nextCluster(movie, parsed.cluster);
            parsed = next ? await parseCluster(movie, next) : null;
        }
        return groups;
    }

    /** The EBML header of a block that is written again with a new time (relative to its cluster). */
    function newBlockHead(b, rel) {
        const track = uintBytes(b.track, b.trackLength);
        track[0] |= 0x80 >> (b.trackLength - 1);
        const head = new Uint8Array(b.trackLength + 3);
        head.set(track, 0);
        head[b.trackLength] = (rel >> 8) & 0xff;
        head[b.trackLength + 1] = rel & 0xff;
        head[b.trackLength + 2] = b.flags;
        return head;
    }

    /**
     * Builds the plan of an edit of one WebM or Matroska file.
     * @param {{ movie: object, reader: object }[]} inputs only the first is used: clips of other files cannot be joined here
     * @param {{ segments: {start: number, end: number}[], keep?: 'all' | 'video' | 'audio', dropMetadata?: boolean }} request
     */
    async function planEdit(inputs, request) {
        if (inputs.length > 1) throw new MkvError('unsupported', 'Clips of other files cannot be joined to a WebM or Matroska video here.');
        if (request.audio) throw new MkvError('unsupported', 'The sound of another file cannot be used in a WebM or Matroska video here.');
        const movie = inputs[0].movie;
        const keep = request.keep || 'all';
        const withPicture = keep !== 'audio' && movie.hasVideo;
        const tracks = movie.tracks.filter((t) => (keep === 'video' ? t.handler === 'vide' : keep === 'audio' ? t.handler === 'soun' : true));
        if (tracks.length === 0) throw new MkvError('nothing-left', 'Nothing would be left to save.');
        const numbers = new Set(tracks.map((t) => t.number));
        const dropped = movie.tracks.filter((t) => !numbers.has(t.number));
        const parts = await resolveParts(movie, request.segments, withPicture);

        const pieces = [];
        const clusterOffsets = [];
        let clusterBytes = 0;
        let offset = 0;
        const kept = new Map();
        for (const part of parts) {
            const groups = await collectPart(movie, part, numbers, withPicture);
            for (const group of groups) {
                const outTimes = group.blocks.map((b) => b.time - part.startTicks + offset);
                let newTc = group.tc - part.startTicks + offset;
                const rewrite = newTc < 0 || outTimes.some((t) => t < 0);
                if (rewrite) newTc = Math.min(...outTimes);
                const body = [];
                group.blocks.forEach((b, i) => {
                    kept.set(b.track, (kept.get(b.track) || 0) + 1);
                    if (!rewrite) { body.push({ start: b.start, end: b.end }); return; }
                    const rel = outTimes[i] - newTc;
                    if (rel > 32767) throw new MkvError('unsupported', 'The time stamps of this video cannot be rewritten for a cut.');
                    const head = newBlockHead(b, rel);
                    const frame = b.end - b.frameStart - (b.kind === 'group' ? b.end - b.blockEnd : 0);
                    if (b.kind === 'simple') {
                        body.push({ inline: concat([idBytes(ID.SimpleBlock), size8(head.length + frame), head]) });
                        body.push({ start: b.frameStart, end: b.frameStart + frame });
                    } else {
                        if (!b.blockFirst) throw new MkvError('unsupported', 'This video stores its blocks in a way that cannot be cut.');
                        const blockLength = head.length + frame;
                        const rest = b.end - b.blockEnd;
                        const blockEl = concat([idBytes(ID.Block), size8(blockLength), head]);
                        body.push({ inline: concat([idBytes(ID.BlockGroup), size8(blockEl.length + frame + rest), blockEl]) });
                        body.push({ start: b.frameStart, end: b.frameStart + frame });
                        if (rest > 0) body.push({ start: b.blockEnd, end: b.end });
                    }
                });
                const tcElement = uintElement(ID.Timecode, newTc);
                const bodyLength = body.reduce((sum, p) => sum + (p.inline ? p.inline.length : p.end - p.start), 0);
                const head = concat([idBytes(ID.Cluster), size8(tcElement.length + bodyLength), tcElement]);
                const first = group.blocks.findIndex((b) => (withPicture ? b.track === movie.reference.number && b.key : true));
                clusterOffsets.push({ offset: clusterBytes, time: first >= 0 ? outTimes[first] : outTimes[0] });
                pieces.push({ inline: head }, ...body);
                clusterBytes += head.length + bodyLength;
            }
            offset += part.endTicks - part.startTicks;
        }
        if (pieces.length === 0) throw new MkvError('empty', 'There is nothing to keep.');

        // The file around the clusters.
        const durationTicks = offset;
        const infoRoot = children(movie.infoBytes, 0, movie.infoBytes.length)[0];
        const infoParts = children(movie.infoBytes, infoRoot.dataStart, infoRoot.end)
            .filter((c) => c.id !== ID.Duration && c.id !== ID.Void && c.id !== ID.CRC32)
            .map((c) => movie.infoBytes.subarray(c.start, c.end));
        const durationBytes = new Uint8Array(8);
        new DataView(durationBytes.buffer).setFloat64(0, durationTicks);
        const durationElement = concat([idBytes(ID.Duration), sizeBytes(8), durationBytes]);
        const info = element(ID.Info, concat([...infoParts, durationElement]));
        const tracksElement = dropped.length === 0 ? movie.tracksBytes : element(ID.Tracks, concat(tracks.map((t) => t.entry)));
        const keepsMetadata = !request.dropMetadata && dropped.length === 0;
        const tags = keepsMetadata && movie.tagsBytes ? movie.tagsBytes : new Uint8Array(0);
        const attachments = !request.dropMetadata && movie.attachments ? movie.attachments : null;
        const attachmentLength = attachments ? attachments.end - attachments.start : 0;
        const cueTrack = (withPicture ? movie.reference : tracks[0]).number;
        const buildCues = (base) => element(ID.Cues, concat(clusterOffsets.map((c) => element(ID.CuePoint, concat([
            uintElement(ID.CueTime, c.time, 8),
            element(ID.CueTrackPositions, concat([uintElement(ID.CueTrack, cueTrack), uintElement(ID.CueClusterPosition, base + c.offset, 8)])),
        ])))));
        const fixedLength = info.length + tracksElement.length + tags.length;
        const cuesLength = buildCues(0).length;
        const cues = buildCues(fixedLength + cuesLength + attachmentLength);
        const segmentData = fixedLength + cues.length + attachmentLength + clusterBytes;
        const head = concat([movie.ebml, idBytes(ID.Segment), size8(segmentData), info, tracksElement, tags, cues]);

        // The ranges: the attachments, then the clusters, with the bytes the plan carries itself pointing into `inline`.
        const inline = [];
        let inlineLength = 0;
        const ranges = [];
        const push = (source, start, end) => {
            const last = ranges[ranges.length - 1];
            if (last && last[0] === source && last[2] === start) last[2] = end; else ranges.push([source, start, end]);
        };
        if (attachments) push(0, attachments.start, attachments.end);
        for (const p of pieces) {
            if (p.inline) {
                inline.push(p.inline);
                push(-1, inlineLength, inlineLength + p.inline.length);
                inlineLength += p.inline.length;
            } else {
                push(0, p.start, p.end);
            }
        }
        if (ranges.length > MAX_RANGES) throw new MkvError('too-fragmented', 'The kept parts are spread over too many places to copy.');
        return {
            lossless: true,
            segments: parts.map((p) => shownPart(movie, p)),
            duration: toSeconds(movie, durationTicks),
            head,
            inline: concat(inline),
            ranges,
            totalSize: head.length + attachmentLength + clusterBytes,
            keptTracks: tracks.map((t) => ({ handler: t.handler, sampleEntry: t.sampleEntry, samples: kept.get(t.number) || 0 })),
            droppedTracks: dropped.map((t) => ({ handler: t.handler, sampleEntry: t.sampleEntry })),
        };
    }

    const planCut = (movie, request, reader) => planEdit([{ movie, reader }], { ...request, segments: request.segments.map((s) => ({ ...s, source: 0 })) });

    /** Puts the new header and the copied ranges together, for tests and for a page that holds the file in memory. */
    function assemble(plan, sources) {
        const list = Array.isArray(sources) ? sources : [sources];
        const parts = [plan.head];
        for (const [source, start, end] of plan.ranges) parts.push(source < 0 ? plan.inline.subarray(start, end) : list[source].subarray(start, end));
        return concat(parts);
    }

    /** The times (seconds) of the keyframes of the picture, at most `max` of them, spread over the whole video. */
    function keyframeTimes(movie, max) {
        const all = movie.cues.length ? movie.cues.map((c) => toSeconds(movie, c.time)) : movie.clusters.map((c) => toSeconds(movie, c.tc));
        if (all.length <= max) return all;
        const out = [];
        for (let i = 0; i < max; i += 1) out.push(all[Math.floor((i * all.length) / max)]);
        return out;
    }

    return { MkvError, EXTENSIONS, open, planEdit, planCut, previewEdit, assemble, keyframeTimes, rotationOf: () => 0 };
});
