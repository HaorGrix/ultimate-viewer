import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const A = require('../src/webview/engines/editmedia/audioTagCore.js');
const B = require('../src/webview/engines/editmedia/tagsBytes.js');
const Ogg = require('../src/webview/engines/editmedia/tagsOgg.js');
const Mp4 = require('../src/webview/engines/editmedia/tagsMp4.js');

const cat = (...p) => B.concat(p.map((x) => (typeof x === 'string' ? B.latin1Bytes(x) : x)));
const AUDIO = Uint8Array.from({ length: 3000 }, (_, i) => (i * 7 + 3) & 255);
const ss = (n) => Uint8Array.of((n >>> 21) & 127, (n >>> 14) & 127, (n >>> 7) & 127, n & 127);
const tail = (out, audio) => out.subarray(out.length - audio.length);
const same = (a, b) => B.equalBytes(a, b);
const err = (fn) => { try { fn(); } catch (e) { return e instanceof B.TagError ? e.message : 'other:' + e.message; } return null; };
const PNG = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4);
const JPG = Uint8Array.of(0xff, 0xd8, 0xff, 0xe0, 9, 9, 9, 9);
const FRONT = { mime: 'image/png', data: PNG };

function id3Frame(version, id, data) {
  return cat(id, version === 4 ? ss(data.length) : B.put32be(data.length), new Uint8Array(2), data);
}
const t3 = (s) => cat(Uint8Array.of(0), s);
function mp3(version, frames, audio = AUDIO) {
  const body = B.concat(frames);
  return cat('ID3', Uint8Array.of(version, 0, 0), ss(body.length), body, audio);
}

describe('mp3 (ID3v2.3 and v2.4)', () => {
  const v3 = () => mp3(3, [id3Frame(3, 'TIT2', t3('Song')), id3Frame(3, 'TPE1', t3('Band')), id3Frame(3, 'TYER', t3('1999')), id3Frame(3, 'TXXX', t3('keep\0me')),
    id3Frame(3, 'COMM', cat(Uint8Array.of(0), 'eng', Uint8Array.of(0), 'hello')), id3Frame(3, 'TCON', t3('(17)')), id3Frame(3, 'APIC', cat(Uint8Array.of(0), 'image/jpeg', Uint8Array.of(0, 3, 0), JPG))]);
  it('reads text, comment, genre and the cover', () => {
    const r = A.read('mp3', v3());
    expect(r.tags).toMatchObject({ title: 'Song', artist: 'Band', year: '1999', comment: 'hello', genre: 'Rock' });
    expect(r.picture.mime).toBe('image/jpeg');
    expect(same(r.picture.data, JPG)).toBe(true);
  });
  it('writes edits, keeps unknown frames and leaves the audio bytes identical', () => {
    const out = A.write('mp3', v3(), { tags: { title: 'Été', album: 'New', comment: '' }, picture: FRONT });
    const r = A.read('mp3', out);
    expect(r.tags).toMatchObject({ title: 'Été', album: 'New', artist: 'Band', comment: '', year: '1999' });
    expect(same(r.picture.data, PNG)).toBe(true);
    expect(same(tail(out, AUDIO), AUDIO)).toBe(true);
    expect(B.latin1(out)).toContain('keep');
  });
  it('removes the cover and round trips v2.4 with UTF-8', () => {
    const src = mp3(4, [id3Frame(4, 'TIT2', cat(Uint8Array.of(3), B.utf8Bytes('Zażółć'))), id3Frame(4, 'TDRC', cat(Uint8Array.of(3), '2020-05-01'))]);
    expect(A.read('mp3', src).tags).toMatchObject({ title: 'Zażółć', year: '2020-05-01' });
    const out = A.write('mp3', src, { tags: { artist: 'Ünï 日本' }, picture: null });
    const r = A.read('mp3', out);
    expect(r.tags).toMatchObject({ artist: 'Ünï 日本', title: 'Zażółć' });
    expect(r.version).toBe('ID3v2.4');
    expect(same(tail(out, AUDIO), AUDIO)).toBe(true);
  });
  it('adds a tag to a file that has none', () => {
    const out = A.write('mp3', AUDIO, { tags: { title: 'Fresh' } });
    expect(A.read('mp3', out).tags.title).toBe('Fresh');
    expect(same(tail(out, AUDIO), AUDIO)).toBe(true);
  });
  it('refuses a tag larger than the file, a bad size byte, a NUL in text, and a bad cover', () => {
    const lie = v3().slice(0, 40);
    expect(err(() => A.read('mp3', lie))).toMatch(/larger than the file/);
    const bad = v3(); bad[6] = 0xff;
    expect(err(() => A.read('mp3', bad))).toMatch(/size is not valid/);
    expect(err(() => A.write('mp3', v3(), { tags: { title: 'a\0b' } }))).toMatch(/NUL/);
    expect(err(() => A.write('mp3', v3(), { picture: { mime: 'image/tiff', data: PNG } }))).toMatch(/JPEG, PNG/);
  });
  it('stops, with a note, at a frame that claims a huge size', () => {
    const huge = cat('TIT2', B.put32be(0x7fffffff), new Uint8Array(2), t3('x'));
    const src = mp3(3, [id3Frame(3, 'TPE1', t3('Band')), huge]);
    const r = A.read('mp3', src);
    expect(r.tags.artist).toBe('Band');
    expect(r.notes.join(' ')).toMatch(/larger than the tag/);
    expect(err(() => A.write('mp3', src, { tags: { title: 'x' } }))).toMatch(/damaged/);
  });
  it('handles truncated and garbage input without throwing anything but TagError', () => {
    const src = v3();
    for (let n = 0; n < src.length; n += 7) {
      const msg = err(() => A.read('mp3', src.subarray(0, n)));
      expect(msg === null || !msg.startsWith('other:')).toBe(true);
    }
    expect(err(() => A.read('mp3', new Uint8Array(0)))).toMatch(/empty/);
  });
  it('removes the tag-level unsynchronisation of v2.3', () => {
    const frame = id3Frame(3, 'TIT2', t3('A\xff\x00B'.replace('\x00', '')));
    const body = frame;
    const synced = [];
    body.forEach((x) => { synced.push(x); if (x === 0xff) synced.push(0); });
    const src = cat('ID3', Uint8Array.of(3, 0, 0x80), ss(synced.length), Uint8Array.from(synced), AUDIO);
    expect(A.read('mp3', src).tags.title).toBe('AÿB');
  });
});

describe('flac', () => {
  const comments = (entries) => {
    const v = B.utf8Bytes('ref');
    return cat(B.put32le(v.length), v, B.put32le(entries.length), ...entries.flatMap((e) => { const b = B.utf8Bytes(e); return [B.put32le(b.length), b]; }));
  };
  const block = (last, type, data) => cat(Uint8Array.of((last ? 128 : 0) | type, (data.length >> 16) & 255, (data.length >> 8) & 255, data.length & 255), data);
  const src = (entries = ['TITLE=Old', 'REPLAYGAIN_TRACK_GAIN=-3 dB', 'DATE=2001']) => cat('fLaC', block(false, 0, new Uint8Array(34)), block(false, 1, new Uint8Array(50)), block(true, 4, comments(entries)), AUDIO);
  it('reads, writes, keeps other entries and the frames after the metadata', () => {
    const out = A.write('flac', src(), { tags: { title: 'New', artist: 'Me' }, picture: FRONT });
    const r = A.read('flac', out);
    expect(r.tags).toMatchObject({ title: 'New', artist: 'Me', year: '2001' });
    expect(r.picture.mime).toBe('image/png');
    expect(B.latin1(out)).toContain('REPLAYGAIN_TRACK_GAIN');
    expect(same(tail(out, AUDIO), AUDIO)).toBe(true);
    const gone = A.write('flac', out, { picture: null });
    expect(A.read('flac', gone).picture).toBeNull();
  });
  it('refuses a block that runs past the end, a missing last flag, and a wrong marker', () => {
    expect(err(() => A.read('flac', src().subarray(0, 60)))).toMatch(/cut off/);
    expect(err(() => A.read('flac', cat('fLaC', block(false, 0, new Uint8Array(34)))))).toMatch(/cut off/);
    expect(err(() => A.read('flac', cat('fLaX', new Uint8Array(40))))).toMatch(/fLaC/);
    const lie = src(); lie[5] = 0xff;
    expect(err(() => A.read('flac', lie))).toMatch(/cut off|wrong/);
  });
  it('rejects a comment count that is far larger than the data', () => {
    const bad = cat(B.put32le(0), B.put32le(0x7fffffff));
    expect(err(() => A.read('flac', cat('fLaC', block(true, 4, bad), AUDIO)))).toMatch(/more than/);
  });
});

describe('ogg vorbis and opus', () => {
  function page(flags, serial, seq, packets, granule = 0) {
    const lacing = [];
    packets.forEach((p) => { let left = p.length; while (left >= 255) { lacing.push(255); left -= 255; } lacing.push(left); });
    const head = new Uint8Array(27 + lacing.length);
    head.set(B.ascii('OggS'));
    head[5] = flags;
    head[6] = granule;
    head.set(B.put32le(serial), 14);
    head.set(B.put32le(seq), 18);
    head[26] = lacing.length;
    head.set(lacing, 27);
    const p = cat(head, ...packets);
    p.set(B.put32le(Ogg.crc32(p)), 22);
    return p;
  }
  const comments = (entries) => {
    const v = B.utf8Bytes('enc');
    return cat(B.put32le(v.length), v, B.put32le(entries.length), ...entries.flatMap((e) => { const b = B.utf8Bytes(e); return [B.put32le(b.length), b]; }));
  };
  const audioPages = (serial, from, n) => Array.from({ length: n }, (_, i) => page(0, serial, from + i, [Uint8Array.from({ length: 300 }, (_, j) => (i + j) & 255)], i + 1));
  const vorbis = (entries, big = 0) => {
    const ident = cat(Uint8Array.of(1), 'vorbis', new Uint8Array(23));
    const comment = cat(Uint8Array.of(3), 'vorbis', comments(entries), Uint8Array.of(1));
    const setup = cat(Uint8Array.of(5), 'vorbis', new Uint8Array(big || 40));
    return cat(page(2, 7, 0, [ident]), page(0, 7, 1, [comment, setup]), ...audioPages(7, 2, 4));
  };
  const opus = (entries) => cat(page(2, 9, 0, [cat('OpusHead', new Uint8Array(11))]), page(0, 9, 1, [cat('OpusTags', comments(entries))]), ...audioPages(9, 2, 3));
  const audioOf = (bytes, skip) => Ogg.pages(bytes).slice(skip).map((p) => p.body);

  it('edits vorbis comments and renumbers the later pages with valid checksums', () => {
    const src = vorbis(['TITLE=Old', 'ARTIST=Who']);
    const out = A.write('ogg', src, { tags: { title: 'A much longer title '.repeat(40), album: 'Alb' } });
    const r = A.read('ogg', out);
    expect(r.tags.title.startsWith('A much longer')).toBe(true);
    expect(r.tags).toMatchObject({ artist: 'Who', album: 'Alb' });
    const pagesOut = Ogg.pages(out);
    pagesOut.forEach((p, i) => {
      expect(p.seq).toBe(i);
      const copy = out.slice(p.start, p.end);
      const stored = B.le32(copy, 22);
      copy.set(new Uint8Array(4), 22);
      expect(Ogg.crc32(copy)).toBe(stored);
    });
    const last4 = audioOf(out, pagesOut.length - 4);
    audioOf(src, Ogg.pages(src).length - 4).forEach((body, i) => expect(same(body, last4[i])).toBe(true));
  });
  it('writes a very large comment that needs several pages', () => {
    const out = A.write('ogg', vorbis(['TITLE=x', 'LYRICS=' + 'l'.repeat(30000)], 30000), { tags: { comment: 'z'.repeat(8000) } });
    expect(A.read('ogg', out).tags.comment.length).toBe(8000);
    expect(Ogg.pages(out).length).toBeGreaterThan(7);
    expect(B.latin1(out)).toContain('LYRICS=');
  });
  it('edits opus tags', () => {
    const out = A.write('opus', opus(['TITLE=Old']), { tags: { title: 'New', genre: 'Jazz' } });
    expect(A.read('opus', out)).toMatchObject({ format: 'opus', tags: { title: 'New', genre: 'Jazz' } });
  });
  it('refuses another codec, a cut header, and a page that claims too much', () => {
    const flacInOgg = cat(page(2, 1, 0, [cat('\x7fFLAC', new Uint8Array(30))]));
    expect(err(() => A.read('ogg', flacInOgg))).toMatch(/Ogg Vorbis and Opus/);
    expect(err(() => A.read('ogg', vorbis(['A=b']).subarray(0, 60)))).toMatch(/cut off|damaged/);
    const lie = vorbis(['A=b']); lie[26] = 255;
    expect(err(() => A.read('ogg', lie))).toMatch(/cut off|segment|page/);
    expect(err(() => A.read('ogg', cat('NotOgg', new Uint8Array(100))))).toMatch(/OggS/);
  });
});

describe('m4a', () => {
  const box = (type, ...parts) => { const body = cat(...parts); return cat(B.put32be(body.length + 8), type, body); };
  const dataBox = (flags, payload) => box('data', Uint8Array.of(0, 0, 0, flags, 0, 0, 0, 0), payload);
  const build = (items, moovFirst = true) => {
    const ftyp = box('ftyp', 'M4A ', new Uint8Array(4), 'M4A ');
    const mk = (offset) => {
      const stco = box('stco', Uint8Array.of(0, 0, 0, 0), B.put32be(1), B.put32be(offset));
      const trak = box('trak', box('mdia', box('minf', box('stbl', stco))));
      const meta = box('meta', new Uint8Array(4), box('hdlr', new Uint8Array(24)), box('ilst', ...items));
      return box('moov', box('mvhd', new Uint8Array(100)), trak, box('udta', meta));
    };
    const mdat = box('mdat', AUDIO);
    if (!moovFirst) { const m = mk(ftyp.length + 8); return cat(ftyp, mdat, m); }
    const size = mk(0).length;
    return cat(ftyp, mk(ftyp.length + size + 8), mdat);
  };
  const item = (type, text) => box(type, dataBox(1, B.utf8Bytes(text)));
  const trkn = (n, t) => box('trkn', dataBox(0, Uint8Array.of(0, 0, n >> 8, n & 255, t >> 8, t & 255, 0, 0)));
  const chunkOffset = (bytes) => { const r = Mp4.boxes(bytes, 0, bytes.length); const mdat = r.find((b) => b.type === 'mdat'); return mdat.start + 8; };
  const stcoValue = (bytes) => { const s = B.latin1(bytes).indexOf('stco'); return B.be32(bytes, s + 4 + 8 + 0); };

  it('reads the common tags and track numbers', () => {
    const r = A.read('m4a', build([item('©nam', 'T'), item('©ART', 'Ar'), trkn(3, 12), box('covr', dataBox(14, PNG))]));
    expect(r.tags).toMatchObject({ title: 'T', artist: 'Ar', track: '3/12' });
    expect(r.picture.mime).toBe('image/png');
  });
  it('writes edits, keeps other items, and moves the chunk offset so it still points at the audio', () => {
    const src = build([item('©nam', 'T'), item('aART', 'Keep'), trkn(1, 2)]);
    const out = A.write('m4a', src, { tags: { title: 'A much longer title than before '.repeat(5), track: '5/9', genre: 'Pop' }, picture: { mime: 'image/jpeg', data: JPG } });
    const r = A.read('m4a', out);
    expect(r.tags).toMatchObject({ track: '5/9', genre: 'Pop' });
    expect(r.picture.mime).toBe('image/jpeg');
    expect(B.latin1(out)).toContain('Keep');
    expect(stcoValue(out)).toBe(chunkOffset(out));
    expect(same(tail(out, AUDIO), AUDIO)).toBe(true);
  });
  it('does not move offsets when the audio comes before moov', () => {
    const src = build([item('©nam', 'T')], false);
    const before = stcoValue(src);
    const out = A.write('m4a', src, { tags: { title: 'Longer title here' } });
    expect(stcoValue(out)).toBe(before);
    expect(same(out.subarray(chunkOffset(out), chunkOffset(out) + AUDIO.length), AUDIO)).toBe(true);
  });
  it('creates the tag boxes when the file has none', () => {
    const ftyp = box('ftyp', 'M4A ', new Uint8Array(4), 'M4A ');
    const moov = box('moov', box('mvhd', new Uint8Array(100)));
    const out = A.write('m4a', cat(ftyp, moov, box('mdat', AUDIO)), { tags: { title: 'Made' } });
    expect(A.read('m4a', out).tags.title).toBe('Made');
  });
  it('refuses wrong box sizes, a bad track and an unsupported cover type', () => {
    const src = build([item('©nam', 'T')]);
    const lie = src.slice(); lie[ftypEnd(lie) + 3] = 255;
    expect(err(() => A.read('m4a', lie))).toMatch(/size|cut off|ftyp|moov/);
    expect(err(() => A.write('m4a', src, { tags: { track: 'abc' } }))).toMatch(/track must be/);
    expect(err(() => A.write('m4a', src, { picture: { mime: 'image/gif', data: PNG } }))).toMatch(/JPEG and PNG/);
    expect(err(() => A.read('m4a', src.subarray(0, 30)))).not.toBeNull();
    function ftypEnd(b) { return B.be32(b, 0); }
  });
});

describe('wav and aiff', () => {
  const riff = (chunks) => { const body = cat('WAVE', ...chunks); return cat('RIFF', B.put32le(body.length), body); };
  const ck = (id, data) => cat(id, B.put32le(data.length), data, data.length & 1 ? Uint8Array.of(0) : new Uint8Array(0));
  const wav = (extra = []) => riff([ck('fmt ', new Uint8Array(16)), ck('data', AUDIO), ...extra]);
  const info = (...pairs) => ck('LIST', cat('INFO', ...pairs.map(([id, v]) => ck(id, cat(v, Uint8Array.of(0))))));
  it('reads and writes LIST INFO without touching other chunks', () => {
    const src = wav([info(['INAM', 'Old'], ['ISFT', 'Tool'])]);
    expect(A.read('wav', src).tags.title).toBe('Old');
    const out = A.write('wav', src, { tags: { title: 'Nouveau', artist: 'Moi', year: '2020' } });
    const r = A.read('wav', out);
    expect(r.tags).toMatchObject({ title: 'Nouveau', artist: 'Moi', year: '2020' });
    expect(B.latin1(out)).toContain('ISFT');
    expect(B.le32(out, 4)).toBe(out.length - 8);
    const data = B.latin1(out).indexOf('data');
    expect(same(out.subarray(data + 8, data + 8 + AUDIO.length), AUDIO)).toBe(true);
  });
  it('returns an identical copy when nothing changed and refuses a cut-off data chunk', () => {
    const src = wav();
    expect(same(A.write('wav', src, { tags: { title: '' } }), src)).toBe(true);
    const cut = src.subarray(0, src.length - 100);
    expect(A.read('wav', cut).notes.join(' ')).toMatch(/cut off/);
    expect(err(() => A.write('wav', cut, { tags: { title: 'x' } }))).toMatch(/cut off/);
    expect(err(() => A.read('wav', cat('RIFX', new Uint8Array(40))))).toMatch(/RIFF/);
  });
  const be = (id, data) => cat(id, B.put32be(data.length), data, data.length & 1 ? Uint8Array.of(0) : new Uint8Array(0));
  const aiff = (chunks) => { const body = cat('AIFF', ...chunks); return cat('FORM', B.put32be(body.length), body); };
  it('edits AIFF NAME, AUTH and ANNO and refuses fields it cannot store', () => {
    const src = aiff([be('COMM', new Uint8Array(18)), be('NAME', B.ascii('Old')), be('SSND', AUDIO)]);
    expect(A.read('aiff', src).tags.title).toBe('Old');
    const out = A.write('aiff', src, { tags: { title: 'New title', artist: 'Me', comment: 'c' } });
    expect(A.read('aiff', out).tags).toMatchObject({ title: 'New title', artist: 'Me', comment: 'c' });
    expect(B.be32(out, 4)).toBe(out.length - 8);
    expect(err(() => A.write('aiff', src, { tags: { album: 'x' } }))).toMatch(/cannot store/);
    expect(err(() => A.write('wav', wav(), { picture: FRONT }))).toMatch(/cover/);
  });
});

describe('dispatch', () => {
  it('knows the extensions, builds save names and rejects others', () => {
    expect(A.EXTENSIONS).toEqual(['mp3', 'flac', 'm4a', 'ogg', 'opus', 'wav', 'aiff']);
    expect(A.saveName('a/b:c.mp3', 'mp3')).toBe('a_b_c-tagged.mp3');
    expect(err(() => A.read('mid', AUDIO))).toMatch(/not edited/);
  });
});
