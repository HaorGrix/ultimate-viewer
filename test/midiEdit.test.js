import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const M = require('../src/webview/engines/editors2/midiEditCore.js');
const archive = require('../src/webview/engines/editors2/archiveEditCore.js');
const tar = require('../src/webview/engines/editors2/tarEditCore.js');
const image = require('../src/webview/engines/editors2/imageEditCore.js');

const code = (fn) => { try { fn(); } catch (e) { return e instanceof M.MidiEditError ? e.code : 'other:' + e.message; } return null; };

/** Format 1, 96 ticks per quarter: a tempo track and one track with a program change, two notes (one written with running status and a zero-velocity off) and a lyric. */
function sample() {
    const tempo = [0x00, 0xff, 0x51, 0x03, 0x07, 0xa1, 0x20, 0x00, 0xff, 0x2f, 0x00];
    const track = [
        0x00, 0xc0, 0x05,
        0x00, 0x90, 60, 100,
        0x60, 0x80, 60, 40,
        0x00, 0x90, 64, 90,
        0x60, 0x64, 0x00, // running status (0x90): velocity 0 for key 100, a note-off for a note never opened, ignored
        0x00, 0xff, 0x05, 0x02, 0x68, 0x69,
        0x30, 0x80, 64, 0x40,
        0x00, 0xff, 0x2f, 0x00,
    ];
    return build(1, 96, [tempo, track]);
}
function build(format, division, tracks) {
    const out = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, format, 0, tracks.length, division >> 8, division & 255];
    for (const t of tracks) out.push(0x4d, 0x54, 0x72, 0x6b, 0, 0, (t.length >> 8) & 255, t.length & 255, ...t);
    return Uint8Array.from(out);
}

describe('parse', () => {
    it('reads notes, keeps other events and the tempo', () => {
        const m = M.parse(sample());
        expect(m.format).toBe(1);
        expect(m.division).toBe(96);
        expect(m.tempoUs).toBe(500000);
        expect(m.notes.map((n) => [n.track, n.start, n.duration, n.key, n.velocity])).toEqual([[1, 0, 96, 60, 100], [1, 96, 144, 64, 90]]);
        expect(m.tracks[1].others.length).toBe(2);
    });
    it('refuses truncated, oversized, SMPTE and damaged input without throwing anything else', () => {
        const ok = sample();
        expect(code(() => M.parse(ok.subarray(0, ok.length - 5)))).toBe('cut');
        expect(code(() => M.parse(ok.subarray(0, 10)))).toBe('format');
        expect(code(() => M.parse(new Uint8Array(M.LIMITS.maxBytes + 1)))).toBe('big');
        expect(code(() => M.parse(build(1, 0xe728, [[0x00, 0xff, 0x2f, 0x00]])))).toBe('smpte');
        expect(code(() => M.parse(build(1, 96, [[0x00, 0x90, 0xf0, 100, 0x00, 0xff, 0x2f, 0x00]])))).toBe('damaged');
        expect(code(() => M.parse(build(1, 96, [[0x00, 0x90, 60, 100, 0x81]])))).toBe('damaged');
        expect(code(() => M.parse(build(1, 96, [[0x00, 0xff, 0x01, 0x7f, 0x41]])))).toBe('damaged');
        expect(code(() => M.parse(build(1, 96, [[0x00, 0xf1, 0x00]])))).toBe('damaged');
        expect(code(() => M.parse(build(1, 96, [[0x00, 0x40, 0x00]])))).toBe('damaged');
        expect(code(() => M.parse(null))).toBe('data');
    });
    it('ends a note that never gets an off at the end of its track and says so', () => {
        const m = M.parse(build(0, 96, [[0x00, 0x90, 60, 100, 0x60, 0xff, 0x2f, 0x00]]));
        expect(m.unmatched).toBe(1);
        expect(m.notes[0].duration).toBe(96);
        expect(M.describeChanges(m, { notes: m.notes, tempoUs: null }).notes.join(' ')).toMatch(/no end/);
    });
    it('stops at the note limit', () => {
        const body = [];
        for (let i = 0; i < M.LIMITS.maxNotes + 1; i++) body.push(0x00, 0x90, 60, 100, 0x01, 0x80, 60, 0);
        body.push(0x00, 0xff, 0x2f, 0x00);
        const big = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96, 0x4d, 0x54, 0x72, 0x6b, (body.length >>> 24) & 255, (body.length >>> 16) & 255, (body.length >>> 8) & 255, body.length & 255];
        const bytes = new Uint8Array(big.length + body.length);
        bytes.set(big, 0);
        bytes.set(body, big.length);
        expect(code(() => M.parse(bytes))).toBe('big');
    });
});

describe('edits and the writer', () => {
    it('round trips unchanged notes and keeps non-note events', () => {
        const a = M.parse(sample());
        const out = M.write(a, { notes: a.notes, tempoUs: null });
        const b = M.parse(out);
        expect(b.notes.map((n) => [n.start, n.duration, n.key, n.velocity])).toEqual(a.notes.map((n) => [n.start, n.duration, n.key, n.velocity]));
        expect(b.tracks[1].others.map((e) => Array.from(e.bytes))).toEqual(a.tracks[1].others.map((e) => Array.from(e.bytes)));
        expect(b.tempoUs).toBe(500000);
        expect(b.format).toBe(1);
        expect(M.write(b, { notes: b.notes, tempoUs: null })).toEqual(out);
    });
    it('transposes, refuses out of range, leaves drums alone', () => {
        const a = M.parse(sample());
        const up = M.transpose(a.notes, 12, null);
        expect(up.notes.map((n) => n.key)).toEqual([72, 76]);
        expect(a.notes.map((n) => n.key)).toEqual([60, 64]);
        expect(code(() => M.transpose(a.notes, 70, null))).toBe('range');
        expect(code(() => M.transpose(a.notes, 1.5, null))).toBe('value');
        const drum = [Object.assign({}, a.notes[0], { channel: 9 })];
        expect(M.transpose(drum, 5, null).moved).toBe(0);
        expect(M.transpose(a.notes, 2, new Set([1])).notes.map((n) => n.key)).toEqual([60, 66]);
    });
    it('quantises starts to the grid and rejects an impossible grid', () => {
        const a = M.parse(sample());
        const shifted = M.update(a.notes, 1, 'start', 100);
        expect(M.quantise(shifted, M.gridTicks(96, 'eighth'), null).notes[1].start).toBe(96);
        expect(M.quantise(shifted, 48, null).moved).toBe(1);
        expect(code(() => M.gridTicks(90, 'sixteenth'))).toBe('grid');
        expect(code(() => M.quantise(a.notes, 0, null))).toBe('value');
    });
    it('edits cells with validation and deletes notes', () => {
        const a = M.parse(sample());
        expect(M.update(a.notes, 0, 'velocity', 127)[0].velocity).toBe(127);
        for (const [field, value] of [['velocity', 0], ['velocity', 128], ['key', -1], ['key', 'x'], ['duration', 0], ['start', 1.5], ['pitch', 1]]) expect(code(() => M.update(a.notes, 0, field, value)), field + value).toBe('value');
        expect(code(() => M.update(a.notes, 99, 'key', 1))).toBe('value');
        expect(M.remove(a.notes, new Set([0])).length).toBe(1);
    });
    it('sets one tempo and the writer drops the old tempo events', () => {
        const a = M.parse(sample());
        expect(code(() => M.tempoFromBpm(10))).toBe('value');
        expect(code(() => M.tempoFromBpm('abc'))).toBe('value');
        const us = M.tempoFromBpm(60);
        const b = M.parse(M.write(a, { notes: a.notes, tempoUs: us }));
        expect(b.tempoUs).toBe(1000000);
        expect(b.tracks[0].others.filter((e) => e.bytes[1] === 0x51).length).toBe(1);
    });
    it('writes deleted notes out of the file and lists the changes', () => {
        const a = M.parse(sample());
        const state = { notes: M.remove(M.transpose(a.notes, 1, new Set([0])).notes, new Set([1])), tempoUs: 400000 };
        expect(M.parse(M.write(a, state)).notes.length).toBe(1);
        const { lines, notes } = M.describeChanges(a, state);
        expect(lines).toEqual(['Change 1 note', 'Delete 1 note', 'Set the tempo to 150 beats per minute for the whole piece']);
        expect(notes.join(' ')).toMatch(/new standard MIDI file/);
    });
    it('keeps undo and redo', () => {
        const h = M.createHistory({ notes: [], tempoUs: null });
        h.push({ notes: [1], tempoUs: null });
        expect(h.undo()).toBe(true);
        expect(h.state.notes).toEqual([]);
        expect(h.redo()).toBe(true);
        expect(h.canRedo()).toBe(false);
        expect(M.copyName('a/b.MID')).toBe('a_b-edited.mid');
    });
});

describe('notes for the other binary editors', () => {
    it('names the signature loss for ipa, appx, msix and aab and keeps crx out of the zip editor', () => {
        for (const ext of ['ipa', 'appx', 'msix', 'aab']) expect(archive.describeChanges([], { ext }).notes.join(' ')).toMatch(/signature .* invalidated/);
        expect(archive.describeChanges([], { ext: 'cbz' }).notes.length).toBe(0);
        for (const ext of ['cbz', 'kmz', 'ipa', 'appx', 'msix', 'egg', 'aab']) expect(archive.EDITABLE_EXTENSIONS).toContain(ext);
        expect(archive.EDITABLE_EXTENSIONS).not.toContain('crx');
    });
    it('treats a gem as a tar and says what no longer matches', () => {
        expect(tar.EDITABLE_EXTENSIONS).toContain('gem');
        expect(tar.notesFor('gem', {}).join(' ')).toMatch(/checksums/);
    });
    it('describes decoded raster types and never offers their own format', () => {
        for (const ext of ['ico', 'cur', 'icns', 'tif', 'tiff', 'pgm', 'ppm', 'pnm', 'apng', 'avif', 'heic', 'jxl', 'psd']) {
            expect(image.EDITABLE_EXTENSIONS).toContain(ext);
            expect(image.isDecoded(ext)).toBe(true);
            expect(image.sameFormat(ext)).toBeNull();
            expect(image.decodedNotes(ext)[0]).toMatch(/not rewritten/);
        }
        expect(image.isDecoded('png')).toBe(false);
        expect(image.decodedNotes('psd').join(' ')).toMatch(/Layers/);
        expect(image.decodedNotes('apng').join(' ')).toMatch(/first frame/);
    });
});
