/* Plans a cut of an MP4, MOV or M4A file that changes no picture and no sound: the chosen frames and sound blocks are
 * copied byte for byte, and only the index of the file is written again. Nothing is decoded or encoded, so the quality
 * of every kept frame is exactly the quality of the original.
 *
 * What it can do: keep one or several time ranges (trim, cut out the middle, join the ranges, split into parts), drop the
 * sound, keep only the sound, drop the metadata, and turn the picture with the rotation flag.
 * What it cannot do: start a range anywhere but on a keyframe. A range starts at the last keyframe at or before the
 * requested start and ends on the frame that holds the requested end, so nothing that was asked for is lost.
 *
 * The result is a "plan": the new header bytes (type box, index and the header of the data box) plus a list of byte
 * ranges of the original file that follow it. The extension writes the new file from the plan, so the video never has to
 * pass through the page. Loaded as a classic script (window.UVMp4Cut) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('./mp4Core.js'));
    } else {
        root.UVMp4Cut = factory(root.UVMp4);
    }
})(typeof self !== 'undefined' ? self : this, function (Mp4) {
    'use strict';

    const { Mp4Error } = Mp4;
    const MAX_RANGES = 2000000;
    /** The smallest range worth keeping, in seconds. */
    const EPSILON = 0.0005;
    /** Matrices (a b u c d v x y w) of the four turns, as stored in a track header. */
    const MATRICES = {
        0: [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000],
        90: [0, 0x10000, 0, -0x10000, 0, 0, 0, 0, 0x40000000],
        180: [-0x10000, 0, 0, 0, -0x10000, 0, 0, 0, 0x40000000],
        270: [0, -0x10000, 0, 0x10000, 0, 0, 0, 0, 0x40000000],
    };

    // ---------------------------------------------------------------- bytes

    function concat(parts) {
        let length = 0;
        for (const part of parts) length += part.length;
        const out = new Uint8Array(length);
        let at = 0;
        for (const part of parts) {
            out.set(part, at);
            at += part.length;
        }
        return out;
    }

    function box(type, parts) {
        const length = parts.reduce((sum, part) => sum + part.length, 0);
        const out = new Uint8Array(8 + length);
        const view = new DataView(out.buffer);
        view.setUint32(0, 8 + length);
        for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
        let at = 8;
        for (const part of parts) {
            out.set(part, at);
            at += part.length;
        }
        return out;
    }

    /** Writes a 64-bit unsigned number (safe up to 2^53). */
    function setU64(view, at, value) {
        view.setUint32(at, Math.floor(value / 4294967296));
        view.setUint32(at + 4, value % 4294967296);
    }

    // ---------------------------------------------------------------- choosing samples

    function sampleData(track) {
        const s = track.samples;
        if (!s.pres) {
            const movieScale = track.movieScale;
            s.pres = new Float64Array(s.count);
            for (let i = 0; i < s.count; i += 1) {
                s.pres[i] = track.edits.emptyBefore / movieScale + (s.dts[i] + (s.cts ? s.cts[i] : 0) - track.edits.mediaStart) / s.timescale;
            }
            s.syncList = [];
            for (let i = 0; i < s.count; i += 1) if (s.sync[i]) s.syncList.push(i);
        }
        return s;
    }

    /** True when frames that follow the keyframe in the file are shown before it: they would need the video before the cut. */
    function hasLeadingFrames(s, index) {
        if (!s.cts) return false;
        const first = s.dts[index] + s.cts[index];
        for (let k = index + 1; k < s.count && k < index + 256; k += 1) {
            if (s.sync[k]) return false;
            if (s.dts[k] + s.cts[k] < first) return true;
        }
        return false;
    }

    /** The size in bytes of the length that starts each unit of a picture, from the codec configuration, or 0 when it is not known. */
    function unitLengthSize(movie, track) {
        const stsd = Mp4.find(track.stbl.children, 'stsd');
        const raw = movie.bytes.subarray(stsd.start, stsd.end);
        const at = (name) => {
            for (let i = 0; i + 8 < raw.length; i += 1) {
                if (raw[i] === name.charCodeAt(0) && raw[i + 1] === name.charCodeAt(1) && raw[i + 2] === name.charCodeAt(2) && raw[i + 3] === name.charCodeAt(3)) return i + 4;
            }
            return -1;
        };
        const avc = at('avcC');
        if (avc >= 0) return (raw[avc + 4] & 3) + 1;
        const hevc = at('hvcC');
        if (hevc >= 0) return (raw[hevc + 21] & 3) + 1;
        return 0;
    }

    /**
     * True when a decoder can start on this keyframe with nothing before it. H.264 may continue to refer to pictures before a
     * keyframe that is not an "IDR", so only IDR counts; in HEVC an IDR, a broken-link or a clean random access picture counts.
     * Codecs that keep no state from picture to picture (and any codec this does not know) are always clean.
     */
    async function isCleanStart(movie, track, index, reader) {
        const s = sampleData(track);
        if (!s.clean) s.clean = new Map();
        if (s.clean.has(index)) return s.clean.get(index);
        let clean = true;
        const entry = track.sampleEntry;
        const isAvc = entry === 'avc1' || entry === 'avc3';
        const isHevc = entry === 'hvc1' || entry === 'hev1';
        if ((isAvc || isHevc) && reader) {
            const lengthSize = unitLengthSize(movie, track);
            if (lengthSize > 0) {
                clean = false;
                const end = s.offset[index] + s.size[index];
                // The first units are often notes (SEI) of a few hundred bytes before the picture itself, so hop from unit to unit, reading only each unit's length and type.
                let position = s.offset[index];
                for (let units = 0; units < 32 && position + lengthSize + 1 <= end; units += 1) {
                    const head = await reader.read(position, position + lengthSize + 1);
                    if (head.length < lengthSize + 1) break;
                    let length = 0;
                    for (let i = 0; i < lengthSize; i += 1) length = length * 256 + head[i];
                    const header = head[lengthSize];
                    if (isAvc) {
                        const type = header & 0x1f;
                        if (type === 5) { clean = true; break; }
                        if (type >= 1 && type <= 4) break;
                    } else {
                        const type = (header >> 1) & 0x3f;
                        if (type >= 16 && type <= 21) { clean = true; break; }
                        if (type <= 15) break;
                    }
                    if (length <= 0) break;
                    position += lengthSize + length;
                }
            }
        }
        s.clean.set(index, clean);
        return clean;
    }

    /** The decoder needs a clean start: the last keyframe at or before `time` that is a clean random access point and has no frames shown before it. */
    async function startSample(movie, track, time, reader) {
        const s = sampleData(track);
        const list = s.syncList;
        if (list.length === 0) throw new Mp4Error('no-keyframes', 'The video has no keyframes.');
        let at = -1;
        for (let i = 0; i < list.length; i += 1) {
            if (s.pres[list[i]] <= time + EPSILON) at = i;
            else break;
        }
        if (at < 0) at = 0;
        for (let i = at; i >= 0; i -= 1) {
            if (!hasLeadingFrames(s, list[i]) && (await isCleanStart(movie, track, list[i], reader))) return list[i];
        }
        throw new Mp4Error('open-gop', 'The keyframes of this video cannot start a clean cut.');
    }

    /** How many samples after the last wanted one are looked at for a frame that is shown earlier but decoded later (the most a video reorders is 16). */
    const REORDER_WINDOW = 32;

    /**
     * The end of the samples to keep: one past the last sample that is shown before `time`. Frames are stored in decoding
     * order, so a frame shown before `time` can come after a reference frame that is shown later; that reference frame is kept
     * too (it is needed to decode the frames in front of it), and the edit list stops playback at the right frame.
     */
    function endSample(track, from, time) {
        const s = sampleData(track);
        const limit = track.edits.mediaStart + (time - track.edits.emptyBefore / track.movieScale) * s.timescale - EPSILON * s.timescale;
        let last = from;
        let since = 0;
        for (let i = from; i < s.count; i += 1) {
            if (s.dts[i] + (s.cts ? s.cts[i] : 0) < limit) {
                last = i;
                since = 0;
            } else {
                since += 1;
                if (since > REORDER_WINDOW) break;
            }
        }
        return last + 1;
    }

    /**
     * The end of the samples to keep when another part follows: the samples up to the first one that is shown at or after `time`.
     * A frame shown before `time` that is stored after such a sample is left out, because keeping the later reference frame
     * would play it in front of the next part (only the last part has an edit list that stops playback).
     */
    function strictEndSample(track, from, time) {
        const s = sampleData(track);
        const limit = track.edits.mediaStart + (time - track.edits.emptyBefore / track.movieScale) * s.timescale - EPSILON * s.timescale;
        let end = from;
        while (end < s.count && s.dts[end] + (s.cts ? s.cts[end] : 0) < limit) end += 1;
        return end;
    }

    /** The time at which the last frame shown before `time` ends: where the kept part really stops when it is cut at `time`. */
    function coverEnd(track, from, to, time) {
        const s = sampleData(track);
        const limit = track.edits.mediaStart + (time - track.edits.emptyBefore / track.movieScale) * s.timescale - EPSILON * s.timescale;
        let max = -Infinity;
        for (let i = from; i < to; i += 1) {
            const shown = s.dts[i] + (s.cts ? s.cts[i] : 0);
            if (shown < limit) max = Math.max(max, shown + s.duration[i]);
        }
        return track.edits.emptyBefore / track.movieScale + (max - track.edits.mediaStart) / s.timescale;
    }

    /** The time at which the last kept frame ends. */
    function rangeEnd(track, from, to) {
        const s = sampleData(track);
        let max = -Infinity;
        for (let i = from; i < to; i += 1) max = Math.max(max, s.dts[i] + (s.cts ? s.cts[i] : 0) + s.duration[i]);
        return track.edits.emptyBefore / track.movieScale + (max - track.edits.mediaStart) / s.timescale;
    }

    /**
     * Turns the requested ranges into the ranges that can be copied: sorted, clamped to the video, each starting on a
     * keyframe, and merged when the keyframe of one starts before the previous one ends (the gap is shorter than the
     * keyframe spacing, so it cannot be cut out without re-encoding).
     * @returns {{ requestedStart: number, requestedEnd: number, start: number, end: number, from: number, to: number, merged: boolean }[]}
     */
    function plainRanges(movie, segments) {
        const wanted = segments
            .map((range) => ({ start: Math.max(0, Number(range.start)), end: Math.min(movie.duration, Number(range.end)) }))
            .filter((range) => Number.isFinite(range.start) && Number.isFinite(range.end) && range.end - range.start > EPSILON)
            .sort((a, b) => a.start - b.start);
        if (wanted.length === 0) throw new Mp4Error('empty', 'There is nothing to keep.');
        const out = [wanted[0]];
        for (let i = 1; i < wanted.length; i += 1) {
            const last = out[out.length - 1];
            if (wanted[i].start <= last.end) last.end = Math.max(last.end, wanted[i].end); else out.push(wanted[i]);
        }
        return out;
    }

    /** Resolves one wanted range against the picture track `ref` of `movie`: the keyframe it starts on and the samples it keeps. */
    async function resolveOne(movie, ref, start, end, reader) {
        const from = await startSample(movie, ref, start, reader);
        const toStrict = strictEndSample(ref, from, end);
        const toCover = endSample(ref, from, end);
        if (toCover <= from) throw new Mp4Error('too-short', 'A kept part is too short to hold a whole frame.');
        const s = sampleData(ref);
        return { requestedStart: start, requestedEnd: end, start: s.pres[from], from, to: toStrict, toStrict, toCover, merged: false, atEnd: toCover >= s.count, ref };
    }

    /**
     * A part that another part follows stops at the last frame that can be kept without playing anything extra. The last part
     * keeps every frame shown before the requested end, including the reference frames stored after them, and stops on the frame
     * that holds the requested end (the edit list ends playback there).
     */
    function settleEnds(list) {
        list.forEach((seg, index) => {
            const last = index === list.length - 1;
            seg.to = last ? seg.toCover : seg.toStrict;
            if (seg.to <= seg.from) throw new Mp4Error('too-short', 'A kept part is too short to hold a whole frame.');
            const actual = rangeEnd(seg.ref, seg.from, seg.to);
            seg.end = last ? Math.min(actual, coverEnd(seg.ref, seg.from, seg.toCover, seg.requestedEnd)) : actual;
            seg.atEnd = last && seg.toCover >= sampleData(seg.ref).count;
        });
        return list;
    }

    /** The picture track of a movie that can be cut, or null. */
    const pictureOf = (movie) => movie.tracks.find((t) => t.handler === 'vide' && t.samples && t.samples.count > 0) || null;

    /**
     * Turns the requested ranges into the ranges that can be copied. When every range is of the first file they are sorted,
     * clamped to the video, each starting on a keyframe, and merged when the keyframe of one starts before the previous one ends
     * (the gap is shorter than the keyframe spacing, so it cannot be cut out without re-encoding). Ranges of several files keep the
     * order they were given in.
     */
    async function resolveEdit(inputs, segments, picture) {
        const single = segments.every((seg) => !seg.source);
        if (single) {
            const movie = inputs[0].movie;
            const ref = picture ? pictureOf(movie) : null;
            const wanted = plainRanges(movie, segments);
            if (!ref) return wanted.map((r) => ({ source: 0, requestedStart: r.start, requestedEnd: r.end, start: r.start, end: r.end, merged: false, atEnd: r.end >= movie.duration - EPSILON }));
            const out = [];
            const reader = inputs[0].reader;
            let current = await resolveOne(movie, ref, wanted[0].start, wanted[0].end, reader);
            for (let i = 1; i < wanted.length; i += 1) {
                const next = await resolveOne(movie, ref, wanted[i].start, wanted[i].end, reader);
                if (next.from < current.toStrict) {
                    current = await resolveOne(movie, ref, current.requestedStart, Math.max(current.requestedEnd, wanted[i].end), reader);
                    current.merged = true;
                } else {
                    out.push(current);
                    current = next;
                }
            }
            out.push(current);
            out.forEach((seg) => { seg.source = 0; });
            return picture ? settleEnds(out) : out;
        }
        const out = [];
        for (const seg of segments) {
            const index = seg.source || 0;
            const input = inputs[index];
            if (!input) throw new Mp4Error('bad-source', 'A part names a file that was not added.');
            const movie = input.movie;
            const start = Math.max(0, Number(seg.start));
            const end = Math.min(movie.duration, Number(seg.end));
            if (!Number.isFinite(start) || !Number.isFinite(end) || end - start <= EPSILON) continue;
            const ref = picture ? pictureOf(movie) : null;
            if (picture && !ref) throw new Mp4Error('incompatible', 'One of the clips has no picture.');
            if (!ref) out.push({ source: index, requestedStart: start, requestedEnd: end, start, end, merged: false, atEnd: end >= movie.duration - EPSILON });
            else out.push({ ...(await resolveOne(movie, ref, start, end, input.reader)), source: index });
        }
        if (out.length === 0) throw new Mp4Error('empty', 'There is nothing to keep.');
        return picture ? settleEnds(out) : out;
    }

    /** The ranges as they will be cut, for the interface to show before anything is written. `keep` is the same as for planEdit. */
    async function previewEdit(inputs, segments, keep) {
        for (const input of inputs) for (const track of input.movie.tracks) track.movieScale = input.movie.mvhd.timescale;
        const picture = keep !== 'audio' && Boolean(pictureOf(inputs[0].movie));
        return resolveEdit(inputs, segments, picture);
    }

    async function previewSegments(movie, segments, keep, reader) {
        return previewEdit([{ movie, reader }], segments, keep, reader);
    }

    /** The first sample of `track` whose start is nearest to `time` (seconds, movie timeline); `before` picks the last one that starts at or before it. */
    function nearestSample(track, time, before) {
        const s = sampleData(track);
        let low = 0;
        let high = s.count - 1;
        let best = 0;
        while (low <= high) {
            const mid = (low + high) >> 1;
            if (s.pres[mid] <= time) {
                best = mid;
                low = mid + 1;
            } else {
                high = mid - 1;
            }
        }
        if (before || best + 1 >= s.count) return best;
        return time - s.pres[best] <= s.pres[best + 1] - time ? best : best + 1;
    }

    /** The boundary between sound blocks (0 to count, where count is the end of the track) that is nearest to `time`. */
    function nearestBoundary(track, time) {
        const s = sampleData(track);
        if (time <= boundary(track, 0)) return 0;
        const low = nearestSample(track, time, true);
        if (low >= s.count - 1 && time >= boundary(track, s.count)) return s.count;
        return time - boundary(track, low) <= boundary(track, low + 1) - time ? low : low + 1;
    }

    /** Start of sample `index` in seconds, or the end of the track when `index` is past the last sample. */
    function boundary(track, index) {
        const s = sampleData(track);
        if (index < s.count) return s.pres[index];
        const last = s.count - 1;
        return track.edits.emptyBefore / track.movieScale + (s.dts[last] + s.duration[last] - track.edits.mediaStart) / s.timescale;
    }

    /**
     * Chooses the samples of a sound track for each range so that the sound follows the picture. Each range takes whole
     * sound blocks. The first range is trimmed exactly (the part of the first block before the start is skipped by the
     * edit list); every later range picks the block that keeps the sound in step with the picture, so the sound never
     * drifts from the picture by more than half a block, however many ranges are joined. `tracks[k]` is the sound track
     * that range k is taken from (the same track for every range, or one track per file when clips are joined).
     * @returns {{ pieces: { track: object, a: number, b: number }[], skip: number, delay: number }} skip: seconds of the first block that are not played; delay: seconds the sound starts after the picture
     */
    function soundRanges(tracks, segments) {
        const pieces = [];
        let outVideo = 0;
        let outSound = 0;
        let skip = 0;
        let delay = 0;
        segments.forEach((segment, k) => {
            const track = tracks[k];
            const s = sampleData(track);
            const lag = outSound - outVideo;
            let a;
            let epsilon = 0;
            if (k === 0) {
                // One block before the start is kept as well: the sound codec needs it to decode the first block that is played. The edit list hides it.
                a = Math.max(0, nearestSample(track, segment.start, true) - 1);
                const first = boundary(track, a);
                if (first > segment.start) delay = first - segment.start;
                else skip = segment.start - first;
                outSound = delay > 0 ? delay : -skip;
            } else {
                a = nearestSample(track, segment.start + lag, false);
                epsilon = boundary(track, a) - (segment.start + lag);
            }
            const target = segment.end + epsilon;
            const b = segment.atEnd ? s.count : Math.min(s.count, Math.max(a + 1, nearestBoundary(track, target)));
            pieces.push({ track, a, b });
            outSound += boundary(track, b) - boundary(track, a);
            outVideo += segment.end - segment.start;
        });
        return { pieces, skip, delay };
    }

    // ---------------------------------------------------------------- tables

    function runLength(values) {
        const runs = [];
        for (let i = 0; i < values.length;) {
            let j = i + 1;
            while (j < values.length && values[j] === values[i]) j += 1;
            runs.push([j - i, values[i]]);
            i = j;
        }
        return runs;
    }

    function fullBox(type, version, flags, body) {
        return box(type, [new Uint8Array([version, (flags >> 16) & 255, (flags >> 8) & 255, flags & 255]), body]);
    }

    function pairsBody(runs, signed) {
        const out = new Uint8Array(4 + runs.length * 8);
        const view = new DataView(out.buffer);
        view.setUint32(0, runs.length);
        runs.forEach((run, i) => {
            view.setUint32(4 + i * 8, run[0]);
            if (signed) view.setInt32(8 + i * 8, run[1]); else view.setUint32(8 + i * 8, run[1]);
        });
        return out;
    }

    function stszBox(sizes) {
        const uniform = sizes.length > 0 && sizes.every((size) => size === sizes[0]);
        const out = new Uint8Array(8 + (uniform ? 0 : sizes.length * 4));
        const view = new DataView(out.buffer);
        view.setUint32(0, uniform ? sizes[0] : 0);
        view.setUint32(4, sizes.length);
        if (!uniform) sizes.forEach((size, i) => view.setUint32(8 + i * 4, size));
        return fullBox('stsz', 0, 0, out);
    }

    function stscBox(chunks) {
        const runs = [];
        chunks.forEach((chunk, i) => {
            const last = runs[runs.length - 1];
            if (!last || last[1] !== chunk.samples || last[2] !== chunk.desc) runs.push([i + 1, chunk.samples, chunk.desc]);
        });
        const out = new Uint8Array(4 + runs.length * 12);
        const view = new DataView(out.buffer);
        view.setUint32(0, runs.length);
        runs.forEach((run, i) => {
            view.setUint32(4 + i * 12, run[0]);
            view.setUint32(8 + i * 12, run[1]);
            view.setUint32(12 + i * 12, run[2]);
        });
        return fullBox('stsc', 0, 0, out);
    }

    function chunkOffsetBox(offsets, wide) {
        const out = new Uint8Array(4 + offsets.length * (wide ? 8 : 4));
        const view = new DataView(out.buffer);
        view.setUint32(0, offsets.length);
        offsets.forEach((offset, i) => {
            if (wide) setU64(view, 4 + i * 8, offset); else view.setUint32(4 + i * 4, offset);
        });
        return fullBox(wide ? 'co64' : 'stco', 0, 0, out);
    }

    function stssBox(numbers) {
        const out = new Uint8Array(4 + numbers.length * 4);
        const view = new DataView(out.buffer);
        view.setUint32(0, numbers.length);
        numbers.forEach((n, i) => view.setUint32(4 + i * 4, n));
        return fullBox('stss', 0, 0, out);
    }

    function edtsBox(entries) {
        const wide = entries.some((e) => e.duration > 0xffffffff || e.media > 0x7fffffff);
        const out = new Uint8Array(4 + entries.length * (wide ? 20 : 12));
        const view = new DataView(out.buffer);
        view.setUint32(0, entries.length);
        entries.forEach((e, i) => {
            if (wide) {
                const at = 4 + i * 20;
                setU64(view, at, e.duration);
                if (e.media < 0) {
                    view.setUint32(at + 8, 0xffffffff);
                    view.setUint32(at + 12, 0xffffffff);
                } else {
                    setU64(view, at + 8, e.media);
                }
                view.setUint32(at + 16, 0x10000);
            } else {
                const at = 4 + i * 12;
                view.setUint32(at, e.duration);
                view.setInt32(at + 4, e.media);
                view.setUint32(at + 8, 0x10000);
            }
        });
        return box('edts', [fullBox('elst', wide ? 1 : 0, 0, out)]);
    }

    // ---------------------------------------------------------------- planning

    /** The bytes that tell a decoder about the codec of a track. Two clips can be joined only when these are the same. */
    function descriptionOf(track) {
        const stsd = Mp4.find(track.stbl.children, 'stsd');
        const out = track.movie.bytes.slice(stsd.start, stsd.end);
        maskBitrates(out);
        return out;
    }

    /** Zeroes the bitrate fields (the `btrt` box and the ones in an AAC `esds` box): they describe the clip, not the codec, and differ between clips made the same way. */
    function maskBitrates(bytes) {
        for (let at = 0; at + 16 <= bytes.length; at += 1) {
            if (bytes[at] === 0x62 && bytes[at + 1] === 0x74 && bytes[at + 2] === 0x72 && bytes[at + 3] === 0x74) bytes.fill(0, at + 4, at + 16);
        }
        for (let at = 0; at + 4 <= bytes.length; at += 1) {
            if (bytes[at] !== 0x65 || bytes[at + 1] !== 0x73 || bytes[at + 2] !== 0x64 || bytes[at + 3] !== 0x73) continue;
            let p = at + 8; // after the type and the version and flags
            const length = () => {
                let n = 0;
                for (let i = 0; i < 4 && p < bytes.length; i += 1) {
                    const b = bytes[p++];
                    n = (n << 7) | (b & 0x7f);
                    if (!(b & 0x80)) break;
                }
                return n;
            };
            if (bytes[p++] !== 0x03) return;
            length();
            const flags = bytes[p + 2];
            p += 3;
            if (flags & 0x80) p += 2;
            if (flags & 0x40) p += 1 + bytes[p];
            if (flags & 0x20) p += 2;
            if (bytes[p++] !== 0x04) return;
            length();
            p += 5; // object type, stream type and buffer size
            if (p + 8 <= bytes.length) bytes.fill(0, p, p + 8);
            return;
        }
    }

    function sameTrackKind(a, b) {
        if (a.handler !== b.handler || a.mdhd.timescale !== b.mdhd.timescale) return false;
        const x = descriptionOf(a);
        const y = descriptionOf(b);
        return x.length === y.length && x.every((value, i) => value === y[i]);
    }

    const soundsOf = (movie) => movie.tracks.filter((t) => t.handler === 'soun' && t.samples && t.samples.count > 0);

    /**
     * Builds the plan for an edit of one or several files.
     * @param {{ movie: object, reader: { size: number, read(start: number, end: number): Promise<Uint8Array> } }[]} inputs the files; the first is the one that is open
     * @param {{ segments: {source?: number, start: number, end: number}[], keep?: 'all' | 'video' | 'audio', audio?: {source: number, start?: number} | null, dropMetadata?: boolean, rotation?: number | null }} request
     *   segments: the parts to keep, in the order they are joined (source: which file, 0 when left out). audio: use the sound of another file for the whole result.
     * @returns the new header bytes, the byte ranges (source, start, end) that follow it, and a description of what was kept
     */
    async function planEdit(inputs, request) {
        const keep = request.keep || 'all';
        inputs.forEach(({ movie }, source) => movie.tracks.forEach((track) => { track.movieScale = movie.mvhd.timescale; track.movie = movie; track.source = source; }));
        if (request.rotation !== undefined && request.rotation !== null && !MATRICES[request.rotation]) throw new Mp4Error('bad-rotation', 'The turn must be 0, 90, 180 or 270 degrees.');
        const lead = inputs[0].movie;
        const mts = lead.mvhd.timescale;
        const external = request.audio || null;
        if (external && !inputs[external.source]) throw new Mp4Error('bad-source', 'The sound names a file that was not added.');

        // What is kept: the first file's picture track and its sound tracks, or the sound of another file. Anything else is left out and listed.
        const picture = keep === 'audio' ? null : pictureOf(lead);
        const templateSounds = keep === 'video' || external ? [] : soundsOf(lead);
        const used = [...new Set(request.segments.map((seg) => seg.source || 0))];
        for (const index of used) {
            if (!inputs[index]) throw new Mp4Error('bad-source', 'A part names a file that was not added.');
            const movie = inputs[index].movie;
            if (picture) {
                const other = pictureOf(movie);
                if (!other) throw new Mp4Error('incompatible', 'One of the clips has no picture.');
                if (!sameTrackKind(picture, other)) throw new Mp4Error('incompatible', 'The clips were not made with the same settings, so they cannot be joined without re-encoding.');
            }
            const sounds = soundsOf(movie);
            if (sounds.length < templateSounds.length) throw new Mp4Error('incompatible', 'One of the clips has no sound, or fewer sound tracks than the first.');
            templateSounds.forEach((track, j) => {
                if (!sameTrackKind(track, sounds[j])) throw new Mp4Error('incompatible', 'The clips were not made with the same settings, so they cannot be joined without re-encoding.');
            });
        }
        const replacement = external ? soundsOf(inputs[external.source].movie)[0] : null;
        if (external && !replacement) throw new Mp4Error('no-sound', 'The other file has no sound.');
        const kept = [picture, ...templateSounds, replacement].filter(Boolean);
        if (kept.length === 0) throw new Mp4Error('nothing-left', 'No track is left to keep.');
        const dropped = lead.tracks.filter((t) => !kept.includes(t));

        const segments = await resolveEdit(inputs, request.segments, Boolean(picture));
        const duration = segments.reduce((sum, seg) => sum + (seg.end - seg.start), 0);

        // The samples each output track takes, as pieces: sample numbers of a track of one of the files.
        const specs = [];
        if (picture) specs.push({ template: picture, pieces: segments.map((seg) => ({ track: seg.ref, a: seg.from, b: seg.to })), skip: 0, delay: 0 });
        templateSounds.forEach((template, j) => {
            const result = soundRanges(segments.map((seg) => soundsOf(inputs[seg.source].movie)[j]), segments);
            specs.push({ template, pieces: result.pieces, skip: result.skip, delay: result.delay });
        });
        if (replacement) {
            const from = Math.max(0, Number(external.start) || 0);
            const result = soundRanges([replacement], [{ start: from, end: from + duration, atEnd: from + duration >= boundary(replacement, replacement.samples.count) - EPSILON }]);
            specs.push({ template: replacement, pieces: result.pieces, skip: result.skip, delay: result.delay });
        }

        // The samples of each output track in output order, as flat lists.
        const outTracks = specs.map((spec) => {
            const pieces = spec.pieces;
            let count = 0;
            for (const piece of pieces) count += piece.b - piece.a;
            const withCts = pieces.some((piece) => piece.track.samples.cts);
            const withStss = pieces.some((piece) => piece.track.samples.hasStss);
            const sizes = new Array(count);
            const durations = new Array(count);
            const cto = withCts ? new Array(count) : null;
            const syncNumbers = [];
            const place = { source: new Uint8Array(count), offset: new Float64Array(count), description: new Uint16Array(count) };
            let at = 0;
            let dts = 0;
            let minPresentation = Infinity;
            let cttsVersion = 0;
            for (const { track, a, b } of pieces) {
                const s = sampleData(track);
                if (s.cts && s.cttsVersion === 1) cttsVersion = 1;
                for (let i = a; i < b; i += 1, at += 1) {
                    sizes[at] = s.size[i];
                    durations[at] = s.duration[i];
                    if (cto) cto[at] = s.cts ? s.cts[i] : 0;
                    if (withStss && (s.hasStss ? s.sync[i] : 1)) syncNumbers.push(at + 1);
                    place.source[at] = track.source;
                    place.offset[at] = s.offset[i];
                    place.description[at] = s.description[i];
                    minPresentation = Math.min(minPresentation, dts + (cto ? cto[at] : 0));
                    dts += s.duration[i];
                }
            }
            return { track: spec.template, shift: { skip: spec.skip, delay: spec.delay }, sizes, durations, cto, cttsVersion, withStss, syncNumbers, place, count, mediaDuration: dts, minPresentation, allSync: syncNumbers.length === count, chunkList: [], chunkOffsets: [], pieces };
        });

        // Track numbers: the first file's numbers are kept; a track from another file takes a free number when its own is taken.
        const taken = new Set();
        for (const out of outTracks) {
            let id = out.track.tkhd.trackId;
            if (taken.has(id)) id = Math.max(...taken, ...lead.tracks.map((t) => t.tkhd.trackId)) + 1;
            taken.add(id);
            out.trackId = id;
        }

        // File layout: runs of samples that sit next to each other in one file (one chunk each), placed in the order of the files.
        const runs = [];
        for (const out of outTracks) {
            const { source, offset, description } = out.place;
            let begin = 0;
            for (let at = 1; at <= out.count; at += 1) {
                const joined = at < out.count && source[at] === source[at - 1] && description[at] === description[at - 1] && offset[at] === offset[at - 1] + out.sizes[at - 1];
                if (joined) continue;
                const run = { out, firstOut: begin, samples: at - begin, desc: description[begin], source: source[begin], start: offset[begin], end: offset[at - 1] + out.sizes[at - 1], position: 0 };
                runs.push(run);
                out.chunkList.push(run);
                begin = at;
            }
        }
        const byPlace = runs.slice().sort((a, b) => a.source - b.source || a.start - b.start || a.end - b.end);
        const ranges = [];
        let payload = 0;
        for (const run of byPlace) {
            const last = ranges[ranges.length - 1];
            run.position = payload;
            // Runs that touch are one range; runs that overlap (the same frames used twice) stay separate.
            if (last && last[0] === run.source && run.start === last[2]) last[2] = run.end; else ranges.push([run.source, run.start, run.end]);
            payload += run.end - run.start;
        }
        if (ranges.length > MAX_RANGES) throw new Mp4Error('too-fragmented', 'The kept parts are spread over too many places to copy.');

        const ftyp = lead.ftyp || new Uint8Array(0);
        const wide = payload + lead.bytes.length + ftyp.length + 65536 > 0xfffffff0;
        const mdatHeader = payload + 8 > 0xffffffff ? 16 : 8;
        const nextTrackId = Math.max(...taken) + 1;
        const options = { duration, mts, wide, dropMetadata: Boolean(request.dropMetadata), rotation: request.rotation, dropped, movieDuration: Math.round(duration * mts), nextTrackId };
        const build = (base) => {
            for (const out of outTracks) { out.chunkOffsets = out.chunkList.map((run) => base + run.position); out.wide = wide; }
            return rebuildMoov(lead, outTracks, options);
        };
        // The index holds the places of the data, and the data starts after the index: measure it first, then write it for real.
        const base = ftyp.length + build(0).length + mdatHeader;
        const moov = build(base);
        const header = new Uint8Array(mdatHeader);
        const view = new DataView(header.buffer);
        if (mdatHeader === 8) {
            view.setUint32(0, 8 + payload);
        } else {
            view.setUint32(0, 1);
            setU64(view, 8, 16 + payload);
        }
        header.set([0x6d, 0x64, 0x61, 0x74], 4);
        const head = concat([ftyp, moov, header]);
        const describe = (spec) => ({ handler: spec.template.handler, sampleEntry: spec.template.sampleEntry, ranges: spec.pieces.map((p) => [p.a, p.b]), samples: spec.pieces.reduce((sum, p) => sum + p.b - p.a, 0), pieces: spec.pieces.map((p) => ({ source: p.track.source, a: p.a, b: p.b })) });
        return {
            lossless: true,
            segments: segments.map((seg) => ({ source: seg.source, requestedStart: seg.requestedStart, requestedEnd: seg.requestedEnd, start: seg.start, end: seg.end, merged: seg.merged })),
            duration,
            head,
            ranges,
            totalSize: head.length + payload,
            keptTracks: specs.map(describe),
            droppedTracks: dropped.map((track) => ({ handler: track.handler, sampleEntry: track.sampleEntry })),
        };
    }

    /** The plan for a cut of one file. */
    async function planCut(movie, request, reader) {
        return planEdit([{ movie, reader }], { ...request, segments: request.segments.map((seg) => ({ ...seg, source: 0 })) });
    }

    // ---------------------------------------------------------------- writing the index

    const copyOf = (bytes, node) => bytes.subarray(node.start, node.end);

    function patchedCopy(bytes, node, patch) {
        const out = bytes.slice(node.start, node.end);
        patch(new DataView(out.buffer), node.header);
        return out;
    }

    function rebuildMoov(lead, outTracks, o) {
        const bytes = lead.bytes;
        const droppedIds = new Set(o.dropped.map((t) => t.tkhd.trackId));
        const parts = [];
        const after = [];
        for (const node of lead.tree) {
            if (node.type === 'mvhd') {
                parts.push(patchedCopy(bytes, node, (view, header) => {
                    const version = bytes[node.start + header];
                    if (version === 1) {
                        setU64(view, header + 24, Math.round(o.duration * o.mts));
                        view.setUint32(header + 108, o.nextTrackId);
                    } else {
                        view.setUint32(header + 16, Math.round(o.duration * o.mts));
                        view.setUint32(header + 96, o.nextTrackId);
                    }
                }));
            } else if (node.type === 'trak' || node.type === 'mvex') {
                continue;
            } else if ((node.type === 'udta' || node.type === 'meta') && o.dropMetadata) {
                continue;
            } else {
                after.push(copyOf(bytes, node));
            }
        }
        for (const out of outTracks) parts.push(rebuildTrak(lead, out, o, droppedIds));
        return box('moov', parts.concat(after));
    }

    function rebuildTrak(lead, out, o, droppedIds) {
        const track = out.track;
        const bytes = track.movie.bytes;
        const node = track.trak;
        const shift = out.shift;
        const movieDuration = o.movieDuration;
        const delay = Math.round(shift.delay * o.mts);
        const segmentDuration = Math.max(0, movieDuration - delay);
        // A picture track starts at its earliest shown frame (the frames are shown later than they are decoded when there are B-frames); a sound track skips the part of its first block that is before the cut.
        const mediaStart = track.handler === 'vide'
            ? Math.max(0, out.minPresentation === Infinity ? 0 : out.minPresentation)
            : Math.round(shift.skip * track.samples.timescale);
        const entries = [];
        if (delay > 0) entries.push({ duration: delay, media: -1 });
        entries.push({ duration: segmentDuration, media: mediaStart });
        const parts = [];
        for (const child of node.children) {
            if (child.type === 'tkhd') {
                parts.push(patchedCopy(bytes, child, (view, header) => {
                    const version = bytes[child.start + header];
                    const idAt = header + (version === 1 ? 20 : 12);
                    view.setUint32(idAt, out.trackId);
                    const durationAt = header + (version === 1 ? 28 : 20);
                    if (version === 1) setU64(view, durationAt, movieDuration); else view.setUint32(durationAt, movieDuration);
                    if (o.rotation !== undefined && o.rotation !== null && track.handler === 'vide') {
                        const matrix = MATRICES[o.rotation];
                        const at = header + (version === 1 ? 52 : 40);
                        matrix.forEach((value, i) => view.setInt32(at + i * 4, value));
                    }
                }));
                parts.push(edtsBox(entries));
            } else if (child.type === 'edts') {
                continue;
            } else if (child.type === 'mdia') {
                parts.push(rebuildMdia(bytes, out, child));
            } else if (child.type === 'tref') {
                // References to other tracks only make sense inside the file they come from.
                if (track.movie !== lead) continue;
                const kept = (child.children || []).filter((reference) => {
                    const ids = [];
                    for (let at = reference.start + reference.header; at + 4 <= reference.end; at += 4) ids.push(Mp4.u32(bytes, at));
                    return !ids.some((id) => droppedIds.has(id));
                });
                if (kept.length) parts.push(box('tref', kept.map((reference) => copyOf(bytes, reference))));
            } else if ((child.type === 'udta' || child.type === 'meta') && o.dropMetadata) {
                continue;
            } else {
                parts.push(copyOf(bytes, child));
            }
        }
        return box('trak', parts);
    }

    function rebuildMdia(bytes, out, node) {
        const parts = [];
        for (const child of node.children) {
            if (child.type === 'mdhd') {
                parts.push(patchedCopy(bytes, child, (view, header) => {
                    const version = bytes[child.start + header];
                    if (version === 1) setU64(view, header + 24, out.mediaDuration); else view.setUint32(header + 16, out.mediaDuration);
                }));
            } else if (child.type === 'minf') {
                const inner = [];
                for (const part of child.children) {
                    if (part.type === 'stbl') inner.push(rebuildStbl(bytes, out, part)); else inner.push(copyOf(bytes, part));
                }
                parts.push(box('minf', inner));
            } else {
                parts.push(copyOf(bytes, child));
            }
        }
        return box('mdia', parts);
    }

    function rebuildStbl(bytes, out, node) {
        const stsd = node.children.find((c) => c.type === 'stsd');
        const parts = [copyOf(bytes, stsd)];
        parts.push(fullBox('stts', 0, 0, pairsBody(runLength(out.durations), false)));
        if (out.cto) parts.push(fullBox('ctts', out.cttsVersion, 0, pairsBody(runLength(out.cto), true)));
        if (out.withStss && !out.allSync) parts.push(stssBox(out.syncNumbers));
        parts.push(stscBox(out.chunkList));
        parts.push(stszBox(out.sizes));
        parts.push(chunkOffsetBox(out.chunkOffsets, out.wide));
        return box('stbl', parts);
    }

    /** The times (seconds) of the keyframes of the picture, thinned to at most `limit` for drawing. */
    function keyframeTimes(movie, limit) {
        const track = movie.tracks.find((t) => t.handler === 'vide' && t.samples && t.samples.count > 0);
        if (!track) return [];
        track.movieScale = movie.mvhd.timescale;
        const s = sampleData(track);
        const list = s.syncList;
        const step = Math.max(1, Math.ceil(list.length / Math.max(1, limit)));
        const out = [];
        for (let i = 0; i < list.length; i += step) out.push(s.pres[list[i]]);
        return out;
    }

    /** The turn (0, 90, 180 or 270 degrees) a track header stores, or null for a matrix that is not a plain turn (a mirror, a skew). */
    function rotationOf(matrix) {
        for (const degrees of [0, 90, 180, 270]) {
            const known = MATRICES[degrees];
            if (known.every((value, i) => value === matrix[i] || (i >= 6 && i < 8 && matrix[i] === 0 && value === 0))) return degrees;
        }
        return null;
    }

    /** 83.5 seconds as "1:23.500"; an hour or more as "1:02:03.500". */
    function formatTime(seconds) {
        const total = Math.max(0, seconds);
        const whole = Math.floor(total);
        const millis = Math.round((total - whole) * 1000);
        const carry = millis === 1000 ? 1 : 0;
        const secs = whole + carry;
        const h = Math.floor(secs / 3600);
        const m = Math.floor((secs % 3600) / 60);
        const sec = secs % 60;
        const ms = String(millis === 1000 ? 0 : millis).padStart(3, '0');
        return (h > 0 ? h + ':' + String(m).padStart(2, '0') : String(m)) + ':' + String(sec).padStart(2, '0') + '.' + ms;
    }

    /** 83.5 seconds as "1m23.500s": a time that can be part of a file name (no colon). */
    function fileTime(seconds) {
        const total = Math.max(0, seconds);
        const whole = Math.floor(total);
        const millis = Math.min(999, Math.round((total - whole) * 1000));
        const h = Math.floor(whole / 3600);
        const m = Math.floor((whole % 3600) / 60);
        const sec = whole % 60;
        return (h > 0 ? h + 'h' + String(m).padStart(2, '0') + 'm' : m + 'm') + String(sec).padStart(2, '0') + '.' + String(millis).padStart(3, '0') + 's';
    }

    /** Reads "83.5", "1:23.5" or "1:02:03.5" as seconds. Returns null for anything else. */
    function parseTime(text) {
        const clean = String(text).trim().replace(',', '.');
        if (!/^\d+(:\d{1,2}){0,2}(\.\d{0,3})?$/.test(clean) && !/^\d+(\.\d+)?$/.test(clean)) return null;
        const parts = clean.split(':').map(Number);
        if (parts.some((n) => !Number.isFinite(n))) return null;
        if (parts.length > 1 && parts.slice(1).some((n) => n >= 60)) return null;
        return parts.reduce((total, n) => total * 60 + n, 0);
    }

    /** Puts the new header and the copied ranges together: for tests, and for a page that has the whole file in memory. `sources` is the bytes of the file, or the bytes of each file. */
    function assemble(plan, sources) {
        const list = Array.isArray(sources) ? sources : [sources];
        const parts = [plan.head];
        for (const [source, start, end] of plan.ranges) parts.push(list[source].subarray(start, end));
        return concat(parts);
    }

    return { planEdit, planCut, previewEdit, previewSegments, assemble, keyframeTimes, rotationOf, formatTime, fileTime, parseTime, MATRICES, EPSILON };
});
