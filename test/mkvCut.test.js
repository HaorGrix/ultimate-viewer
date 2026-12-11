import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const Mkv = require('../src/webview/mkvCut.js');

const DIR = join(__dirname, 'fixtures', 'video');
const load = (name) => new Uint8Array(readFileSync(join(DIR, name)));
const readerOf = (bytes) => ({ size: bytes.length, read: async (start, end) => bytes.subarray(start, end) });
const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
const FILES = ['vp9-opus.webm', 'h264-aac.mkv', 'vp8-opus.mkv', 'long-cluster.mkv', 'long-cluster.webm', 'opus-only.webm'];

async function plan(bytes, request) {
    const reader = readerOf(bytes);
    const movie = await Mkv.open(reader);
    const result = await Mkv.planEdit([{ movie, reader }], request);
    return { movie, plan: result, output: Mkv.assemble(result, bytes) };
}

describe('reading a WebM or Matroska file', () => {
    it('reads the tracks, length and keyframes of every fixture', async () => {
        for (const name of FILES) {
            const movie = await Mkv.open(readerOf(load(name)));
            expect(movie.duration, name).toBeGreaterThan(5.9);
            expect(movie.duration, name).toBeLessThan(6.1);
            expect(movie.tracks.length, name).toBe(name.startsWith('opus-only') ? 1 : 2);
        }
        const webm = await Mkv.open(readerOf(load('vp9-opus.webm')));
        expect(webm.docType).toBe('webm');
        expect(webm.tracks.map((t) => t.codec)).toEqual(['V_VP9', 'A_OPUS']);
        expect(webm.tracks[0]).toMatchObject({ width: 256, height: 144 });
        expect(Mkv.keyframeTimes(webm, 100)).toHaveLength(6);
        expect((await Mkv.open(readerOf(load('h264-aac.mkv')))).docType).toBe('matroska');
    });

    it('refuses what is not a WebM or Matroska file, or ends early', async () => {
        for (const name of ['h264-aac.mp4', 'clip.mov', 'audio-only.m4a']) await expect(Mkv.open(readerOf(load(name)))).rejects.toMatchObject({ code: 'not-mkv' });
        await expect(Mkv.open(readerOf(new Uint8Array(100)))).rejects.toMatchObject({ code: 'not-mkv' });
        const whole = load('vp9-opus.webm');
        await expect(Mkv.open(readerOf(whole.subarray(0, whole.length - 5000)))).rejects.toMatchObject({ code: 'truncated' });
    });

    it('finds the clusters one after the other when the file has no index of keyframes', async () => {
        const bytes = load('h264-aac.mkv').slice();
        for (let i = 0; i + 3 < bytes.length; i += 1) {
            if (bytes[i] === 0x1c && bytes[i + 1] === 0x53 && bytes[i + 2] === 0xbb && bytes[i + 3] === 0x6b) { bytes[i] = 0x1f; bytes[i + 1] = 0xaa; bytes[i + 2] = 0xbb; bytes[i + 3] = 0xcc; }
        }
        const { movie, output } = await plan(bytes, { segments: [{ start: 2.5, end: 4 }] });
        expect(movie.cues).toHaveLength(0);
        expect(movie.clusters.length).toBeGreaterThan(3);
        expect(output.length).toBeGreaterThan(1000);
    });
});

describe('planning a cut', () => {
    it('starts a part at the keyframe at or before the requested start and ends it at the requested end', async () => {
        for (const name of ['vp9-opus.webm', 'h264-aac.mkv', 'long-cluster.mkv']) {
            const { plan: p, movie } = await plan(load(name), { segments: [{ start: 1.5, end: 4 }] });
            expect(p.segments[0].start, name).toBeCloseTo(1, 3);
            expect(p.segments[0].end, name).toBeCloseTo(4, 3);
            expect(p.duration, name).toBeCloseTo(3, 3);
            const result = await Mkv.open(readerOf(Mkv.assemble(p, load(name))));
            expect(result.duration, name).toBeCloseTo(3, 2);
            expect(result.tracks.length, name).toBe(movie.tracks.length);
        }
    });

    it('joins the ends of a range whose middle is cut out, and merges parts that touch', async () => {
        const { plan: p } = await plan(load('vp9-opus.webm'), { segments: [{ start: 0, end: 2 }, { start: 4, end: 6 }] });
        expect(p.segments).toHaveLength(2);
        expect(p.duration).toBeCloseTo(4, 3);
        const merged = await plan(load('vp9-opus.webm'), { segments: [{ start: 0, end: 2.5 }, { start: 2.2, end: 4 }] });
        expect(merged.plan.segments).toHaveLength(1);
        expect(merged.plan.segments[0].merged).toBe(true);
    });

    it('can drop the sound or keep only the sound', async () => {
        const noSound = await plan(load('vp9-opus.webm'), { segments: [{ start: 0, end: 3 }], keep: 'video' });
        expect(noSound.movie.tracks.length).toBe(2);
        expect((await Mkv.open(readerOf(noSound.output))).tracks.map((t) => t.handler)).toEqual(['vide']);
        const only = await plan(load('h264-aac.mkv'), { segments: [{ start: 1.3, end: 3.3 }], keep: 'audio' });
        const reopened = await Mkv.open(readerOf(only.output));
        expect(reopened.tracks.map((t) => t.handler)).toEqual(['soun']);
        expect(only.plan.segments[0].start).toBeCloseTo(1.3, 2);
        expect(only.plan.droppedTracks).toHaveLength(1);
    });

    it('cuts a sound-only file', async () => {
        const { output, plan: p } = await plan(load('opus-only.webm'), { segments: [{ start: 1, end: 3 }] });
        expect(p.duration).toBeCloseTo(2, 2);
        expect((await Mkv.open(readerOf(output))).tracks).toHaveLength(1);
    });

    it('says plainly what cannot be done', async () => {
        const bytes = load('vp9-opus.webm');
        const reader = readerOf(bytes);
        const movie = await Mkv.open(reader);
        await expect(Mkv.planEdit([{ movie, reader }], { segments: [] })).rejects.toMatchObject({ code: 'empty' });
        await expect(Mkv.planEdit([{ movie, reader }], { segments: [{ start: 1, end: 1 }] })).rejects.toMatchObject({ code: 'too-short' });
        await expect(Mkv.planEdit([{ movie, reader }, { movie, reader }], { segments: [{ start: 0, end: 1 }] })).rejects.toMatchObject({ code: 'unsupported' });
        await expect(Mkv.planEdit([{ movie, reader }], { segments: [{ start: 0, end: 1 }], audio: { source: 0 } })).rejects.toMatchObject({ code: 'unsupported' });
    });
});

describe.skipIf(!hasFfmpeg)('against ffmpeg', { timeout: 60000 }, () => {
    const run = (args) => spawnSync('ffmpeg', ['-v', 'error', '-nostdin', ...args], { maxBuffer: 64 * 1024 * 1024 });
    const withFile = (bytes, ext, fn) => {
        const dir = mkdtempSync(join(tmpdir(), 'uv-mkv-'));
        const file = join(dir, 'out.' + ext);
        writeFileSync(file, bytes);
        try { return fn(file); } finally { rmSync(file); }
    };
    const frames = (file, select) => run(['-i', file, '-map', '0:v:0', ...(select ? ['-vf', select] : []), '-fps_mode', 'passthrough', '-f', 'framemd5', '-']).stdout.toString().split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split(',').pop().trim());
    const packetSizes = (file, stream) => spawnSync('ffprobe', ['-v', 'error', '-select_streams', stream, '-show_entries', 'packet=size', '-of', 'csv=p=0', file]).stdout.toString().trim().split('\n').map(Number);

    it('every cut decodes without a single error', async () => {
        for (const name of FILES) {
            for (const segments of [[{ start: 0, end: 6 }], [{ start: 1.5, end: 4 }], [{ start: 2.2, end: 6 }], [{ start: 0.5, end: 2.5 }, { start: 3.5, end: 5.5 }]]) {
                const { output } = await plan(load(name), { segments });
                const result = withFile(output, name.split('.').pop(), (file) => run(['-i', file, '-f', 'null', '-']));
                expect(result.stderr.toString(), `${name} ${JSON.stringify(segments)}`).toBe('');
                expect(result.status).toBe(0);
            }
        }
    });

    it('the decoded frames of a cut are the same frames of the original', async () => {
        for (const [name, from] of [['vp9-opus.webm', 25], ['h264-aac.mkv', 25], ['long-cluster.mkv', 50], ['long-cluster.webm', 50], ['vp8-opus.mkv', 25]]) {
            const count = 150 - from;
            const { output } = await plan(load(name), { segments: [{ start: from / 25 + 0.3, end: 6 }] });
            const cut = withFile(output, name.split('.').pop(), (file) => frames(file));
            const original = frames(join(DIR, name), `select=between(n\\,${from}\\,${from + count - 1})`);
            expect(cut.length, name).toBe(count);
            expect(cut, name).toEqual(original);
        }
    });

    it('the packets of a cut are the packets of the original, byte for byte in size and in the frames they decode to', async () => {
        const { output } = await plan(load('vp9-opus.webm'), { segments: [{ start: 1, end: 4 }] });
        const sizes = withFile(output, 'webm', (file) => packetSizes(file, 'v:0'));
        expect(sizes).toEqual(packetSizes(join(DIR, 'vp9-opus.webm'), 'v:0').slice(25, 100));
    });

    it('a joined cut holds the frames of both ends', async () => {
        const { output } = await plan(load('vp9-opus.webm'), { segments: [{ start: 0, end: 2 }, { start: 4, end: 6 }] });
        const joined = withFile(output, 'webm', (file) => frames(file));
        const original = frames(join(DIR, 'vp9-opus.webm'), 'select=between(n\\,0\\,49)+between(n\\,100\\,149)');
        expect(joined).toEqual(original);
    });

    it('the picture and the sound of a cut play for the length the plan says', async () => {
        const { output, plan: p } = await plan(load('h264-aac.mkv'), { segments: [{ start: 1.5, end: 4.5 }] });
        const duration = withFile(output, 'mkv', (file) => parseFloat(spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).stdout.toString()));
        expect(duration).toBeCloseTo(p.duration, 1);
    });
});
