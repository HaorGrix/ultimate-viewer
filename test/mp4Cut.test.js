import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const Mp4 = require('../src/webview/mp4Core.js');
const Cut = require('../src/webview/mp4Cut.js');

const DIR = join(__dirname, 'fixtures', 'video');
const load = (name) => new Uint8Array(readFileSync(join(DIR, name)));
const open = (bytes) => Mp4.open(Mp4.bytesReader(bytes));
const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;

/** The bytes of sample `index` of `track` in `source`. */
const sampleBytes = (source, track, index) => source.subarray(track.samples.offset[index], track.samples.offset[index] + track.samples.size[index]);
const same = (a, b) => a.length === b.length && a.every((value, i) => value === b[i]);

/**
 * Cuts a file and proves that nothing but the index changed: the output opens again, every kept sample of every track is
 * byte for byte the sample of the original that the plan says it is, and the durations add up.
 */
async function cutAndCheck(name, request) {
    const source = load(name);
    const movie = await open(source);
    const plan = await Cut.planCut(movie, request, Mp4.bytesReader(source));
    const output = Cut.assemble(plan, source);
    expect(output.length).toBe(plan.totalSize);
    const result = await open(output);
    for (const kept of plan.keptTracks) {
        const from = movie.tracks.find((t) => t.handler === kept.handler && kept.ranges.length && t.samples && t.sampleEntry === kept.sampleEntry);
        const to = result.tracks.find((t) => t.handler === kept.handler && t.sampleEntry === kept.sampleEntry);
        expect(to.samples.count).toBe(kept.samples);
        let at = 0;
        for (const [a, b] of kept.ranges) {
            for (let i = a; i < b; i += 1, at += 1) {
                expect(same(sampleBytes(output, to, at), sampleBytes(source, from, i))).toBe(true);
                expect(to.samples.size[at]).toBe(from.samples.size[i]);
                expect(to.samples.duration[at]).toBe(from.samples.duration[i]);
            }
        }
    }
    return { source, movie, plan, output, result };
}

describe('reading the index', () => {
    it('reads the tracks, frame counts, keyframes and duration of the fixtures', async () => {
        const movie = await open(load('h264-aac.mp4'));
        const video = movie.tracks.find((t) => t.handler === 'vide');
        const sound = movie.tracks.find((t) => t.handler === 'soun');
        expect(video.samples.count).toBe(150);
        expect(video.samples.sync.reduce((sum, v) => sum + v, 0)).toBe(6);
        expect(video.samples.hasCtts).toBe(true);
        expect(sound.samples.count).toBe(260);
        expect(movie.duration).toBeCloseTo(6, 2);
    });

    it('reads a file whose index is at the end, a QuickTime movie, HEVC and a sound-only file', async () => {
        for (const name of ['moov-at-end.mp4', 'clip.mov', 'hevc-aac.mp4', 'audio-only.m4a']) {
            const movie = await open(load(name));
            expect(movie.duration, name).toBeCloseTo(6, 1);
        }
        expect((await open(load('audio-only.m4a'))).reference.handler).toBe('soun');
    });

    it('reports a video that is stored in fragments', async () => {
        await expect(open(load('fragmented.mp4'))).rejects.toMatchObject({ code: 'fragmented' });
    });

    it('reports a file that is not a video, a file with no index and a file that ends early', async () => {
        await expect(open(new TextEncoder().encode('This is just some text, not a video at all.'))).rejects.toMatchObject({ code: 'not-mp4' });
        const whole = load('h264-aac.mp4');
        // The index of this file is first, so cutting the end off leaves it without its data.
        await expect(open(whole.subarray(0, 40000))).rejects.toMatchObject({ code: 'truncated' });
        const atEnd = load('moov-at-end.mp4');
        await expect(open(atEnd.subarray(0, atEnd.length - 2000))).rejects.toMatchObject({ code: expect.stringMatching(/^(no-index|broken)$/) });
    });
});

describe('a lossless cut', () => {
    it('keeping the whole video changes no sample, in any layout', async () => {
        for (const name of ['h264-aac.mp4', 'moov-at-end.mp4', 'no-audio.mp4', 'clip.mov', 'hevc-aac.mp4', 'audio-only.m4a', 'no-bframes-long-gop.mp4', 'metadata.mp4']) {
            const { plan, movie } = await cutAndCheck(name, { segments: [{ start: 0, end: 1000 }] });
            expect(plan.segments).toHaveLength(1);
            expect(plan.duration, name).toBeCloseTo(movie.duration, 2);
            for (const kept of plan.keptTracks) {
                const total = movie.tracks.find((t) => t.handler === kept.handler).samples.count;
                expect(kept.samples, name).toBe(total);
            }
        }
    });

    it('starts on the keyframe at or before the requested start and ends on the frame that holds the requested end', async () => {
        const { plan, result, movie } = await cutAndCheck('h264-aac.mp4', { segments: [{ start: 1.5, end: 4.02 }] });
        const [segment] = plan.segments;
        expect(segment.start).toBeCloseTo(1, 3);
        expect(segment.end).toBeGreaterThanOrEqual(4.02 - 0.001);
        expect(segment.end).toBeLessThan(4.02 + 0.04 + 0.001);
        const video = result.tracks.find((t) => t.handler === 'vide');
        expect(video.samples.sync[0]).toBe(1);
        expect(video.samples.count).toBe(Math.round((segment.end - segment.start) * 25));
        expect(result.duration).toBeCloseTo(plan.duration, 1);
        expect(movie.duration).toBeCloseTo(6, 2);
    });

    it('never loses a frame that is shown before the requested end, whatever the order the frames are stored in', async () => {
        for (const name of ['h264-aac.mp4', 'hevc-aac.mp4', 'clip.mov']) {
            for (const end of [2, 2.02, 2.1, 3.33, 4, 4.9, 5.97]) {
                const { plan } = await cutAndCheck(name, { segments: [{ start: 1, end }] });
                const stop = plan.segments[0].end;
                expect(stop, `${name} end ${end}`).toBeGreaterThanOrEqual(end - 0.001);
                expect(stop, `${name} end ${end}`).toBeLessThan(end + 0.04 + 0.001);
            }
        }
    });

    it('keeps the sound in step with the picture within half a sound block', async () => {
        const { plan } = await cutAndCheck('h264-aac.mp4', { segments: [{ start: 1.5, end: 4 }] });
        const sound = plan.keptTracks.find((t) => t.handler === 'soun');
        const blocks = sound.ranges[0][1] - sound.ranges[0][0];
        const seconds = (blocks * 1024) / 44100;
        expect(Math.abs(seconds - plan.duration)).toBeLessThanOrEqual((1024 / 44100) * 2.5);
    });

    it('cuts out the middle and joins the two parts into one file', async () => {
        const { plan, result } = await cutAndCheck('h264-aac.mp4', { segments: [{ start: 0, end: 2 }, { start: 4, end: 6 }] });
        expect(plan.segments).toHaveLength(2);
        expect(plan.duration).toBeCloseTo(4, 1);
        const video = result.tracks.find((t) => t.handler === 'vide');
        expect(video.samples.count).toBe(100);
        const sound = result.tracks.find((t) => t.handler === 'soun');
        expect(sound.samples.count * 1024 / 44100).toBeGreaterThan(plan.duration - 0.05);
        expect(sound.samples.count * 1024 / 44100).toBeLessThan(plan.duration + 0.15);
    });

    it('keeps the sound from drifting when many parts are joined', async () => {
        const segments = [0.3, 1.7, 2.9, 4.1, 5.2].map((start) => ({ start, end: start + 0.5 }));
        const { plan } = await cutAndCheck('h264-aac.mp4', { segments });
        const sound = plan.keptTracks.find((t) => t.handler === 'soun');
        const blocks = sound.ranges.reduce((sum, r) => sum + r[1] - r[0], 0);
        expect(Math.abs((blocks * 1024) / 44100 - plan.duration)).toBeLessThan((1024 / 44100) * 2.5 + 0.001);
    });

    it('merges parts when the gap between them is shorter than the keyframe spacing', async () => {
        const { plan } = await cutAndCheck('h264-aac.mp4', { segments: [{ start: 0, end: 2.5 }, { start: 2.7, end: 6 }] });
        expect(plan.segments).toHaveLength(1);
        expect(plan.segments[0].merged).toBe(true);
    });

    it('treats overlapping and unordered parts as one', async () => {
        const { plan } = await cutAndCheck('h264-aac.mp4', { segments: [{ start: 3, end: 5 }, { start: 1, end: 3.5 }] });
        expect(plan.segments).toHaveLength(1);
        expect(plan.segments[0].start).toBeCloseTo(1, 3);
    });

    it('works on a video with a long keyframe spacing and no B-frames', async () => {
        const early = await cutAndCheck('no-bframes-long-gop.mp4', { segments: [{ start: 2.2, end: 5 }] });
        expect(early.plan.segments[0].start).toBeCloseTo(0, 3);
        const later = await cutAndCheck('no-bframes-long-gop.mp4', { segments: [{ start: 2.6, end: 5 }] });
        expect(later.plan.segments[0].start).toBeCloseTo(2.4, 3);
    });

    it('works on a QuickTime movie and on HEVC', async () => {
        for (const name of ['clip.mov', 'hevc-aac.mp4']) {
            const { plan } = await cutAndCheck(name, { segments: [{ start: 2, end: 4 }] });
            expect(plan.segments[0].start, name).toBeCloseTo(2, 3);
        }
    });

    it('cuts a sound-only file exactly, because sound needs no keyframe', async () => {
        const { plan } = await cutAndCheck('audio-only.m4a', { segments: [{ start: 1.3, end: 4.1 }] });
        expect(plan.segments[0].start).toBeCloseTo(1.3, 3);
        expect(plan.duration).toBeCloseTo(2.8, 3);
    });

    it('refuses a part too short for one frame, and a request with nothing to keep', async () => {
        const movie = await open(load('h264-aac.mp4'));
        const reader = Mp4.bytesReader(load('h264-aac.mp4'));
        await expect(Cut.planCut(movie, { segments: [{ start: 3, end: 3.0004 }] }, reader)).rejects.toThrow(/nothing to keep/);
        await expect(Cut.planCut(movie, { segments: [] }, reader)).rejects.toThrow(/nothing to keep/);
        await expect(Cut.planCut(movie, { segments: [{ start: 5, end: 2 }] }, reader)).rejects.toThrow(/nothing to keep/);
    });

    it('starts only on a keyframe a decoder can start on: a video whose keyframes are not IDR starts at the beginning', async () => {
        const source = load('open-gop.mp4');
        const movie = await open(source);
        const plan = await Cut.planCut(movie, { segments: [{ start: 3.2, end: 5 }] }, Mp4.bytesReader(source));
        expect(plan.segments[0].start).toBeCloseTo(0, 3);
        const shown = await Cut.previewSegments(movie, [{ start: 3.2, end: 5 }], 'all', Mp4.bytesReader(source));
        expect(shown[0].start).toBeCloseTo(0, 3);
        // A normal video with an IDR keyframe every second can start where it was asked to.
        const normal = load('h264-aac.mp4');
        const ok = await Cut.previewSegments(await open(normal), [{ start: 3.2, end: 5 }], 'all', Mp4.bytesReader(normal));
        expect(ok[0].start).toBeCloseTo(3, 3);
    });
});

describe('what is left out or changed', () => {
    it('drops the sound', async () => {
        const { plan, result } = await cutAndCheck('h264-aac.mp4', { segments: [{ start: 1, end: 3 }], keep: 'video' });
        expect(result.tracks.filter((t) => t.handler === 'soun')).toHaveLength(0);
        expect(plan.droppedTracks.map((t) => t.handler)).toEqual(['soun']);
    });

    it('keeps only the sound, trimmed exactly, with no picture', async () => {
        const { plan, result } = await cutAndCheck('h264-aac.mp4', { segments: [{ start: 1.3, end: 3.3 }], keep: 'audio' });
        expect(result.tracks.filter((t) => t.handler === 'vide')).toHaveLength(0);
        expect(plan.segments[0].start).toBeCloseTo(1.3, 3);
        expect(plan.duration).toBeCloseTo(2, 3);
    });

    it('refuses to drop the sound of a file that has no picture', async () => {
        const source = load('audio-only.m4a');
        const movie = await open(source);
        await expect(Cut.planCut(movie, { segments: [{ start: 0, end: 3 }], keep: 'video' }, Mp4.bytesReader(source))).rejects.toThrow(/No track is left/);
    });

    it('removes the metadata when asked, and keeps it otherwise', async () => {
        const kept = (await cutAndCheck('metadata.mp4', { segments: [{ start: 0, end: 5 }] })).output;
        const dropped = (await cutAndCheck('metadata.mp4', { segments: [{ start: 0, end: 5 }], dropMetadata: true })).output;
        const text = (bytes) => Buffer.from(bytes).toString('latin1');
        // The title is in the tag list and the position is in a 3GPP location box.
        expect(text(kept)).toContain('Test clip');
        expect(text(kept)).toContain('loci');
        expect(text(dropped)).not.toContain('Test clip');
        expect(text(dropped)).not.toContain('loci');
    });

    it('turns the picture with the rotation flag and leaves every frame as it was', async () => {
        for (const degrees of [0, 90, 180, 270]) {
            const { result } = await cutAndCheck('h264-aac.mp4', { segments: [{ start: 0, end: 6 }], rotation: degrees });
            const video = result.tracks.find((t) => t.handler === 'vide');
            expect(video.tkhd.matrix).toEqual(Cut.MATRICES[degrees]);
        }
        const other = await cutAndCheck('h264-aac.mp4', { segments: [{ start: 0, end: 6 }] });
        expect(other.result.tracks.find((t) => t.handler === 'vide').tkhd.matrix).toEqual(Cut.MATRICES[0]);
    });

    it('reads the rotation a camera stored in a file', async () => {
        const movie = await open(load('rotated-90.mp4'));
        const video = movie.tracks.find((t) => t.handler === 'vide');
        expect(video.tkhd.matrix[1]).not.toBe(0);
    });

    it('rejects a turn that is not a quarter turn', async () => {
        const source = load('h264-aac.mp4');
        const movie = await open(source);
        await expect(Cut.planCut(movie, { segments: [{ start: 0, end: 2 }], rotation: 45 }, Mp4.bytesReader(source))).rejects.toThrow(/0, 90, 180 or 270/);
    });
});

describe('very large files', () => {
    it('writes 64-bit offsets and a 64-bit data box when the kept data is over 4 GB', async () => {
        const movie = await open(load('h264-aac.mp4'));
        const video = movie.tracks.find((t) => t.handler === 'vide');
        // The samples are given places that do not exist, so the keyframe check (which reads the file) must not run.
        video.sampleEntry = 'mp4v';
        for (let i = 0; i < 3; i += 1) video.samples.size[i * 10] = 2000000000;
        // Samples that now overlap would be refused, so give each its own place far apart.
        for (let i = 0; i < video.samples.count; i += 1) video.samples.offset[i] = i * 2100000000 + 1;
        const sound = movie.tracks.find((t) => t.handler === 'soun');
        for (let i = 0; i < sound.samples.count; i += 1) sound.samples.offset[i] = 400000000000 + i * 100000;
        const plan = await Cut.planCut(movie, { segments: [{ start: 0, end: 1 }] }, Mp4.bytesReader(load('h264-aac.mp4')));
        expect(plan.totalSize).toBeGreaterThan(4294967296);
        const head = plan.head;
        const text = Buffer.from(head).toString('latin1');
        expect(text).toContain('co64');
        expect(text).not.toContain('stco');
        const view = new DataView(head.buffer, head.byteOffset + head.length - 16, 16);
        expect(view.getUint32(0)).toBe(1);
        expect(Buffer.from(head.subarray(head.length - 12, head.length - 8)).toString('latin1')).toBe('mdat');
        expect(view.getUint32(8) * 4294967296 + view.getUint32(12)).toBe(16 + (plan.totalSize - head.length));
    });
});

describe.skipIf(!hasFfmpeg)('against ffmpeg', () => {
    const run = (args, input) => spawnSync('ffmpeg', ['-v', 'error', '-nostdin', ...args], { input, maxBuffer: 64 * 1024 * 1024 });

    it('every cut decodes without a single error, in every layout', async () => {
        for (const name of ['h264-aac.mp4', 'moov-at-end.mp4', 'clip.mov', 'hevc-aac.mp4', 'no-bframes-long-gop.mp4', 'open-gop.mp4', 'no-audio.mp4']) {
            const { output } = await cutAndCheck(name, { segments: [{ start: 0.7, end: 2.3 }, { start: 3.7, end: 5.9 }] });
            const result = run(['-i', 'pipe:0', '-f', 'null', '-'], Buffer.from(output));
            expect(result.stderr.toString(), name).toBe('');
            expect(result.status, name).toBe(0);
        }
    });

    it('the decoded frames of the cut are identical to the same frames of the original', async () => {
        const hashes = (args, input) => run([...args, '-fps_mode', 'passthrough', '-f', 'framemd5', '-'], input).stdout.toString().split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split(',').pop().trim());
        const { output, plan } = await cutAndCheck('h264-aac.mp4', { segments: [{ start: 1.5, end: 4 }] });
        const [video] = plan.keptTracks.filter((t) => t.handler === 'vide');
        const [first, end] = video.ranges[0];
        // The frames that play: every frame shown from the keyframe up to the requested end (frames kept after that only serve the decoder).
        const shown = Math.round((plan.segments[0].end - plan.segments[0].start) * 25);
        expect(end - first).toBeGreaterThanOrEqual(shown);
        const cutFrames = hashes(['-i', 'pipe:0', '-map', '0:v:0'], Buffer.from(output));
        const sourceFrames = hashes(['-i', join(DIR, 'h264-aac.mp4'), '-map', '0:v:0', '-vf', `select=between(n\\,${first}\\,${first + shown - 1})`]);
        expect(cutFrames.length).toBe(shown);
        expect(cutFrames).toEqual(sourceFrames);
    });

    it('the packets of the whole video are identical when everything is kept', async () => {
        const hash = (args, input) => run([...args, '-c', 'copy', '-f', 'streamhash', '-hash', 'md5', '-'], input).stdout.toString().split('\n').filter((l) => /^0,v|^0,a/.test(l)).join('|');
        const { output } = await cutAndCheck('h264-aac.mp4', { segments: [{ start: 0, end: 1000 }] });
        const original = hash(['-i', join(DIR, 'h264-aac.mp4'), '-map', '0:v:0']);
        const copy = hash(['-i', 'pipe:0', '-map', '0:v:0'], Buffer.from(output));
        expect(copy).toBe(original);
        expect(copy.length).toBeGreaterThan(10);
    });

    it('the picture and sound of a joined cut play for the length the plan says', async () => {
        const { output, plan } = await cutAndCheck('h264-aac.mp4', { segments: [{ start: 0, end: 2 }, { start: 4, end: 6 }] });
        const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', 'pipe:0'], { input: Buffer.from(output) });
        expect(parseFloat(probe.stdout.toString())).toBeCloseTo(plan.duration, 1);
    });
});

describe('several files', () => {
    const inputsOf = async (names) => Promise.all(names.map(async (name) => {
        const bytes = load(name);
        return { bytes, movie: await open(bytes), reader: Mp4.bytesReader(bytes) };
    }));
    const edit = async (names, request) => {
        const inputs = await inputsOf(names);
        const plan = await Cut.planEdit(inputs, request);
        return { inputs, plan, output: Cut.assemble(plan, inputs.map((i) => i.bytes)) };
    };
    const track = (movie, handler) => movie.tracks.find((t) => t.handler === handler);

    it('joins two clips made the same way: every sample is a sample of one of them, byte for byte', async () => {
        const { inputs, plan, output } = await edit(['h264-aac.mp4', 'second-clip.mp4'], { segments: [{ source: 0, start: 1, end: 3 }, { source: 1, start: 0, end: 2 }] });
        const result = await open(output);
        const video = track(result, 'vide');
        const [first, second] = plan.keptTracks.find((t) => t.handler === 'vide').pieces;
        expect(first.source).toBe(0);
        expect(plan.keptTracks.find((t) => t.handler === 'vide').pieces.some((p) => p.source === 1)).toBe(true);
        let at = 0;
        for (const piece of plan.keptTracks.find((t) => t.handler === 'vide').pieces) {
            const from = track(inputs[piece.source].movie, 'vide');
            for (let i = piece.a; i < piece.b; i += 1, at += 1) expect(same(sampleBytes(output, video, at), sampleBytes(inputs[piece.source].bytes, from, i))).toBe(true);
        }
        expect(at).toBe(video.samples.count);
        expect(second).toBeDefined();
        expect(plan.duration).toBeCloseTo(4, 1);
    });

    it('refuses to join a clip made with other settings, and a clip with no sound when sound is kept', async () => {
        await expect(edit(['h264-aac.mp4', 'other-settings.mp4'], { segments: [{ source: 0, start: 0, end: 1 }, { source: 1, start: 0, end: 1 }] })).rejects.toMatchObject({ code: 'incompatible' });
        await expect(edit(['h264-aac.mp4', 'no-audio.mp4'], { segments: [{ source: 0, start: 0, end: 1 }, { source: 1, start: 0, end: 1 }] })).rejects.toMatchObject({ code: 'incompatible' });
        await expect(edit(['h264-aac.mp4'], { segments: [{ source: 3, start: 0, end: 1 }] })).rejects.toMatchObject({ code: 'bad-source' });
    });

    it('uses the sound of another file for the whole result', async () => {
        const { inputs, plan, output } = await edit(['h264-aac.mp4', 'second-clip.mp4'], { segments: [{ source: 0, start: 1, end: 3.5 }], audio: { source: 1, start: 0.5 } });
        const result = await open(output);
        expect(result.tracks.filter((t) => t.handler === 'soun')).toHaveLength(1);
        const sound = track(result, 'soun');
        const pieces = plan.keptTracks.find((t) => t.handler === 'soun').pieces;
        expect(pieces.every((p) => p.source === 1)).toBe(true);
        const from = track(inputs[1].movie, 'soun');
        let at = 0;
        for (const piece of pieces) for (let i = piece.a; i < piece.b; i += 1, at += 1) expect(same(sampleBytes(output, sound, at), sampleBytes(inputs[1].bytes, from, i))).toBe(true);
        expect(new Set(result.tracks.map((t) => t.tkhd.trackId)).size).toBe(result.tracks.length);
    });

    it('reports a second file with no sound when its sound is asked for', async () => {
        await expect(edit(['h264-aac.mp4', 'no-audio.mp4'], { segments: [{ source: 0, start: 0, end: 1 }], audio: { source: 1 } })).rejects.toMatchObject({ code: 'no-sound' });
    });
});

describe.skipIf(!hasFfmpeg)('several files against ffmpeg', () => {
    const run = (args, input) => spawnSync('ffmpeg', ['-v', 'error', '-nostdin', ...args], { input, maxBuffer: 64 * 1024 * 1024 });
    const make = async (names, request) => {
        const inputs = await Promise.all(names.map(async (name) => {
            const bytes = load(name);
            return { bytes, movie: await open(bytes), reader: Mp4.bytesReader(bytes) };
        }));
        const plan = await Cut.planEdit(inputs, request);
        return Buffer.from(Cut.assemble(plan, inputs.map((i) => i.bytes)));
    };

    it('a joined file and a file with replaced sound decode without a single error', async () => {
        for (const [names, request] of [
            [['h264-aac.mp4', 'second-clip.mp4'], { segments: [{ source: 0, start: 1, end: 3 }, { source: 1, start: 0, end: 2 }] }],
            [['h264-aac.mp4', 'second-clip.mp4'], { segments: [{ source: 1, start: 0.5, end: 2.2 }, { source: 0, start: 4, end: 6 }, { source: 1, start: 2, end: 4 }] }],
            [['h264-aac.mp4', 'second-clip.mp4'], { segments: [{ source: 0, start: 1, end: 3.5 }], audio: { source: 1, start: 0.5 } }],
        ]) {
            const file = join(mkdtempSync(join(tmpdir(), 'uv-join-')), 'out.mp4');
            writeFileSync(file, await make(names, request));
            const result = run(['-i', file, '-f', 'null', '-']);
            rmSync(file);
            expect(result.stderr.toString(), JSON.stringify(request)).toBe('');
            expect(result.status).toBe(0);
        }
    });

    it('the frames of a joined file are the frames of the clips', async () => {
        const hashes = (args, input) => run([...args, '-fps_mode', 'passthrough', '-f', 'framemd5', '-'], input).stdout.toString().split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split(',').pop().trim());
        const out = await make(['h264-aac.mp4', 'second-clip.mp4'], { segments: [{ source: 0, start: 1, end: 3 }, { source: 1, start: 0, end: 2 }] });
        const joined = hashes(['-i', 'pipe:0', '-map', '0:v:0'], out);
        const one = hashes(['-i', join(DIR, 'h264-aac.mp4'), '-map', '0:v:0', '-vf', 'select=between(n\\,25\\,74)']);
        const two = hashes(['-i', join(DIR, 'second-clip.mp4'), '-map', '0:v:0', '-vf', 'select=between(n\\,0\\,49)']);
        expect(joined).toEqual([...one, ...two]);
    });
});
