import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const M = require('../src/webview/engines/media/mediaMeta.js');
const fixture = (name) => new Uint8Array(readFileSync(new URL('./fixtures/media/' + name, import.meta.url)));
const u8 = (a) => Uint8Array.from(a);
const text = (s) => [...s].map((c) => c.charCodeAt(0));
const le32 = (n) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
const le16 = (n) => [n & 255, n >> 8];
const be32 = (n) => le32(n).reverse();
const rows = (r) => Object.fromEntries(r.rows);

describe('real container fixtures', () => {
    it('reads Matroska duration, codecs and tags', () => {
        const b = fixture('sample.mkv');
        expect(M.sniff(b)).toBe('matroska');
        const r = M.scan('matroska', b);
        expect(r.ok).toBe(true);
        expect(r.tracks.map((t) => t.kind)).toEqual(['Video', 'Audio']);
        expect(r.tracks[0].detail).toMatch(/160 x 120/);
        expect(r.duration).toBeGreaterThan(0.5);
    });
    it('reads FLV metadata', () => {
        const r = M.scan('flv', fixture('sample.flv'));
        expect(r.tracks[0]).toMatchObject({ kind: 'Video' });
        expect(r.tracks[0].detail).toMatch(/160 x 120/);
        expect(r.duration).toBeGreaterThan(0.5);
    });
    it('reads MP4 family tracks for m4v and 3gp', () => {
        const m4v = M.scan('iso', fixture('sample.m4v'));
        expect(m4v.tracks[0].kind).toBe('Video');
        expect(m4v.tracks[0].detail).toMatch(/160 x 120/);
        const gp = M.scan('iso', fixture('sample.3gp'));
        expect(gp.container).toBe('3GPP');
        expect(gp.tracks[0].codec).toBe('s263');
    });
    it('reads ASF video and audio streams', () => {
        const wmv = M.scan('asf', fixture('sample.wmv'));
        expect(wmv.tracks.map((t) => t.kind)).toEqual(['Video', 'Audio']);
        expect(wmv.tracks[0].codec).toBe('WMV2');
        const wma = M.scan('asf', fixture('sample.wma'));
        expect(wma.tracks[0]).toMatchObject({ kind: 'Audio', codec: 'WMA v2' });
        expect(wma.duration).toBeGreaterThan(0.5);
    });
    it('reads a MIDI note list with times', () => {
        const r = M.scan('midi', fixture('sample.mid'));
        expect(r.notes.length).toBe(4);
        expect(r.notes[0].startSec).toBe(0);
        expect(r.notes[3].endSec).toBeCloseTo(r.duration, 1);
        expect(M.noteName(60)).toBe('C4');
    });
});

describe('hand built containers', () => {
    it('reads an AVI header', () => {
        const chunk = (id, data) => [...text(id), ...le32(data.length), ...data, ...(data.length & 1 ? [0] : [])];
        const list = (kind, ...parts) => { const body = [...text(kind), ...parts.flat()]; return [...text('LIST'), ...le32(body.length), ...body]; };
        const avih = chunk('avih', [...le32(40000), ...new Array(12).fill(0), ...le32(50), ...new Array(12).fill(0), ...le32(320), ...le32(240)]);
        const strh = chunk('strh', [...text('vids'), ...text('MJPG'), ...new Array(12).fill(0), ...le32(1), ...le32(25), ...new Array(8).fill(0)]);
        const strf = chunk('strf', [...le32(40), ...le32(320), ...le32(240), ...le16(1), ...le16(24), ...text('MJPG'), ...new Array(20).fill(0)]);
        const body = [...text('AVI '), ...list('hdrl', chunk('avih', avih.slice(8)), list('strl', strh, strf)), ...list('INFO', chunk('INAM', [...text('Clip'), 0]))];
        const file = u8([...text('RIFF'), ...le32(body.length), ...body]);
        const r = M.scan('avi', file);
        expect(r.ok).toBe(true);
        expect(r.duration).toBe(2);
        expect(r.tracks[0]).toMatchObject({ kind: 'Video', codec: 'MJPG' });
        expect(r.tags).toContainEqual(['Title', 'Clip']);
    });
    it('reads MPEG audio and marks it playable', () => {
        const frame = [0xff, 0xfb, 0x90, 0x00];
        const file = u8([...frame, ...new Array(16000).fill(0)]);
        const r = M.scan('mpeg', file);
        expect(r.tracks[0].detail).toMatch(/128 kbit\/s, 44100 Hz/);
        expect(r.playable).toBe('audio/mpeg');
        expect(r.duration).toBeCloseTo(1, 0);
    });
    it('reads an MPEG program stream with a video sequence header and clock based duration', () => {
        const pack = (secs) => { const t = secs * 90000; return [0, 0, 1, 0xba, 0x44 | ((t >> 27) & 0x38) | ((t >> 28) & 3), (t >> 20) & 255, 0x04 | ((t >> 12) & 0xf8) | ((t >> 13) & 3), (t >> 5) & 255, 0x04 | ((t << 3) & 0xf8), 1, 0, 0, 0xf8]; };
        const seq = [0, 0, 1, 0xb3, 0x2d, 0x01, 0xe0, 0x34, 0, 0, 0, 0];
        const file = u8([...pack(0), ...seq, ...new Array(64).fill(0x55), ...pack(10), 0, 0, 0, 0]);
        const r = M.scan('mpeg', file);
        expect(r.tracks[0].detail).toMatch(/720 x 480, 29.97 fps/);
        expect(r.duration).toBe(10);
        expect(r.playable).toBeNull();
    });
    it('reads Ogg Opus head, tags and duration', () => {
        const page = (header, granule, payload) => [...text('OggS'), 0, header, ...le32(granule), 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, payload.length, ...payload];
        const head = [...text('OpusHead'), 1, 2, ...le16(312), ...le32(44100), 0, 0, 0];
        const comment = 'ARTIST=Someone';
        const tags = [...text('OpusTags'), ...le32(3), ...text('lib'), ...le32(1), ...le32(comment.length), ...text(comment)];
        const file = u8([...page(2, 0, head), ...page(0, 0, tags), ...page(4, 48000 * 3 + 312, [1, 2, 3])]);
        const r = M.scan('opus', file);
        expect(r.ok).toBe(true);
        expect(r.tags).toContainEqual(['ARTIST', 'Someone']);
        expect(r.duration).toBe(3);
        expect(r.playable).toMatch(/opus/);
    });
    it('reads MIDI tempo changes into note times', () => {
        const track = [0, 0xff, 0x51, 3, 0x07, 0xa1, 0x20, 0, 0x90, 60, 100, 0x60, 0x80, 60, 0, 0x60, 0xff, 0x51, 3, 0x03, 0xd0, 0x90, 0, 0x90, 62, 100, 0x60, 0x80, 62, 0, 0, 0xff, 0x2f, 0];
        const file = u8([...text('MThd'), ...be32(6), 0, 0, 0, 1, 0, 96, ...text('MTrk'), ...be32(track.length), ...track]);
        const r = M.scan('midi', file);
        expect(r.notes[0].endSec).toBeCloseTo(0.5, 2);
        expect(r.notes[1].startSec).toBeCloseTo(1, 2);
        expect(r.notes[1].endSec - r.notes[1].startSec).toBeCloseTo(0.25, 2);
        expect(rows(r).Notes).toBe('2');
    });
});

describe('hostile input', () => {
    it('never throws on any prefix of any fixture', () => {
        for (const name of ['sample.mkv', 'sample.flv', 'sample.m4v', 'sample.3gp', 'sample.wmv', 'sample.wma', 'sample.mid']) {
            const b = fixture(name);
            const kind = M.sniff(b);
            expect(kind).not.toBeNull();
            const step = Math.max(1, Math.floor(b.length / 120));
            for (let n = 0; n < b.length; n += step) {
                const r = M.scan(kind, b.slice(0, n));
                expect(typeof r.ok).toBe('boolean');
            }
        }
    });
    it('reports a clear error for the wrong container and random bytes', () => {
        expect(M.scan('avi', u8(new Array(40).fill(1))).ok).toBe(false);
        expect(M.scan('matroska', u8([0x1a, 0x45, 0xdf, 0xa3, 0x80, 1, 2, 3, 4, 5, 6, 7])).ok).toBe(false);
        expect(M.scan('midi', u8(text('MThd'))).error).toMatch(/MIDI/);
        expect(M.sniff(u8(new Array(40).fill(9)))).toBeNull();
    });
    it('caps the MIDI note count', () => {
        const events = [];
        for (let i = 0; i < 5000; i++) events.push(0, 0x90, i % 128, 90, 1, 0x80, i % 128, 0);
        const file = u8([...text('MThd'), ...be32(6), 0, 0, 0, 1, 0, 96, ...text('MTrk'), ...be32(events.length), ...events]);
        expect(M.scan('midi', file).notes.length).toBe(5000);
    });
});
