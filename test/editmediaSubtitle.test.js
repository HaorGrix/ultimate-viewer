import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const S = require('../src/webview/engines/editmedia/subtitleEditCore.js');

const err = (fn) => { try { fn(); } catch (e) { return e instanceof S.SubtitleEditError ? e.message : 'other:' + e.message; } return null; };
const SRT = '1\n00:00:01,000 --> 00:00:03,500\nHello\nworld\n\n2\n00:00:04,000 --> 00:00:06,000 X1:10\n<i>Second</i>\n\n3\n00:01:00,250 --> 00:01:02,000\nThird\n';
const VTT = 'WEBVTT - demo\n\nNOTE keep this\n\nSTYLE\n::cue { color: red }\n\nintro\n00:01.000 --> 00:03.500 align:start\nHi there\n\n00:04.000 --> 00:06.000\nBye\n';
const ASS = '[Script Info]\nTitle: x\n\n[V4+ Styles]\nFormat: Name, Fontname\nStyle: Default,Arial\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:01.00,0:00:03.50,Default,,0,0,0,,Hello, comma\\Nline\nComment: 0,0:00:05.00,0:00:06.00,Default,,0,0,0,,note\nDialogue: 0,0:00:07.00,0:00:09.00,Default,,0,0,0,,Bye\n';
const LRC = '[ar:Artist]\n[ti:Song]\n[00:12.00]First line\n[00:15.50][01:30.00]Chorus <00:15.50>word\n[01:00.25]Last\n';
const MICRO = '{1}{1}23.976\n{24}{72}Hello|world\n{100}{150}Second\n';
const SUBVIEWER = '[INFORMATION]\n[TITLE]demo\n[END INFORMATION]\n[SUBTITLE]\n00:00:01.00,00:00:03.00\nHello[br]world\n\n00:00:05.00,00:00:07.50\nBye\n';

const FORMATS = { srt: SRT, vtt: VTT, ass: ASS, lrc: LRC, sub: MICRO };

describe('round trip without edits', () => {
  for (const [ext, text] of Object.entries(FORMATS)) {
    it(ext + ' writes back exactly the text it read', () => {
      const m = S.parse(ext, text);
      expect(m.cues.length).toBeGreaterThan(1);
      expect(S.serialize(m)).toBe(text);
    });
  }
  it('subviewer round trips', () => {
    const m = S.parse('sub', SUBVIEWER);
    expect(m.format).toBe('subviewer');
    expect(m.cues.map((c) => c.text)).toEqual(['Hello\nworld', 'Bye']);
    expect(S.serialize(m)).toBe(SUBVIEWER);
  });
  it('keeps a file with no final newline that way', () => {
    expect(S.serialize(S.parse('srt', SRT.trimEnd()))).toBe(SRT.trimEnd());
  });
});

describe('reading', () => {
  it('reads cue times and keeps ASS commas and line breaks in the text', () => {
    const a = S.parse('ass', ASS);
    expect(a.cues.map((c) => [c.start, c.end, c.text])).toEqual([[1000, 3500, 'Hello, comma\\Nline'], [7000, 9000, 'Bye']]);
  });
  it('reads multiple lyric stamps and the MicroDVD frame rate', () => {
    const l = S.parse('lrc', LRC);
    expect(l.cues.map((c) => c.start)).toEqual([12000, 15500, 60250]);
    expect(l.cues[1].stamps).toEqual([15500, 90000]);
    const m = S.parse('sub', MICRO);
    expect(m.fps).toBe(23.976);
    expect(m.cues[0].start).toBe(Math.round(24 * 1000 / 23.976));
  });
  it('treats vtt notes, styles and the header as untouched blocks', () => {
    const v = S.parse('vtt', VTT);
    expect(v.cues).toHaveLength(2);
    expect(v.cues[0].id).toBe('intro');
    expect(v.items.filter((i) => i.raw)).toHaveLength(3);
  });
});

describe('editing', () => {
  it('shifts every cue and rewrites only the times', () => {
    const m = S.parse('srt', SRT);
    expect(S.shift(m, 2500)).toEqual({ moved: 3, clamped: 0 });
    expect(S.serialize(m)).toContain('00:00:03,500 --> 00:00:06,000\nHello');
    expect(S.serialize(m)).toContain('00:00:06,500 --> 00:00:08,500 X1:10');
    expect(S.serialize(m)).toContain('00:01:02,750 --> 00:01:04,500');
  });
  it('clamps at zero and says how many cues were clamped', () => {
    const m = S.parse('srt', SRT);
    expect(S.shift(m, -3600).clamped).toBe(1);
    expect(S.serialize(m)).toContain('00:00:00,000 --> 00:00:00,000\nHello');
  });
  it('shifts only chosen cues', () => {
    const m = S.parse('srt', SRT);
    S.shift(m, 1000, [2]);
    expect(S.serialize(m)).toContain('00:01:01,250 --> 00:01:03,000');
    expect(S.serialize(m)).toContain('00:00:01,000 --> 00:00:03,500');
  });
  it('scales timing', () => {
    const m = S.parse('srt', SRT);
    S.scale(m, 2);
    expect(m.cues[0]).toMatchObject({ start: 2000, end: 7000 });
    expect(err(() => S.scale(m, 0))).toMatch(/between 0.1 and 10/);
    expect(S.fpsFactor(25, 23.976)).toBeCloseTo(1.0428, 3);
  });
  it('edits time and text of one cue, deletes a cue and renumbers', () => {
    const m = S.parse('srt', SRT);
    S.setStart(m, 0, 500);
    S.setEnd(m, 0, 2000);
    S.setText(m, 0, 'Changed\nline two');
    S.remove(m, 1);
    expect(S.renumber(m)).toBe(2);
    expect(S.serialize(m)).toBe('1\n00:00:00,500 --> 00:00:02,000\nChanged\nline two\n\n2\n00:01:00,250 --> 00:01:02,000\nThird\n');
    expect(S.parse('srt', S.serialize(m)).cues).toHaveLength(2);
  });
  it('edits ASS time and text in place and leaves Comment lines', () => {
    const m = S.parse('ass', ASS);
    S.shift(m, 1010);
    S.setText(m, 1, 'New text, with comma');
    const out = S.serialize(m);
    expect(out).toContain('Dialogue: 0,0:00:02.01,0:00:04.51,Default,,0,0,0,,Hello, comma\\Nline');
    expect(out).toContain('0:00:08.01,0:00:10.01,Default,,0,0,0,,New text, with comma');
    expect(out).toContain('Comment: 0,0:00:05.00,0:00:06.00,Default,,0,0,0,,note');
  });
  it('shifts lyric stamps including the second stamp and word times, but not the tags', () => {
    const m = S.parse('lrc', LRC);
    S.shift(m, 1000);
    const out = S.serialize(m);
    expect(out).toContain('[ar:Artist]');
    expect(out).toContain('[00:13.00]First line');
    expect(out).toContain('[00:16.50][01:31.00]Chorus <00:16.50>word');
  });
  it('edits MicroDVD in frames and keeps untouched frame numbers exactly', () => {
    const m = S.parse('sub', MICRO);
    S.setStart(m, 1, 5000);
    const out = S.serialize(m);
    expect(out).toContain('{24}{72}Hello|world');
    expect(out).toContain('{120}{150}Second');
  });
  it('refuses bad edits', () => {
    const m = S.parse('srt', SRT);
    expect(err(() => S.setStart(m, 0, NaN))).toMatch(/valid start/);
    expect(err(() => S.setStart(m, 99, 1))).toMatch(/valid start/);
    expect(err(() => S.setText(m, 0, 'a\n\nb'))).toMatch(/empty line/);
    expect(err(() => S.shift(m, NaN))).toMatch(/not a number/);
    expect(err(() => S.setEnd(S.parse('lrc', LRC), 0, 5))).toMatch(/no end times/);
    expect(err(() => S.setText(S.parse('ass', ASS), 0, 'a\nb'))).toMatch(/\\N/);
  });
  it('reports reversed and overlapping cues', () => {
    const m = S.parse('srt', SRT);
    S.setEnd(m, 1, 3000);
    S.setStart(m, 2, 3600);
    expect(S.problems(m).map((p) => p.code)).toEqual(['reversed']);
    S.setEnd(m, 0, 9000);
    expect(S.problems(m).some((p) => p.code === 'overlap')).toBe(true);
  });
});

describe('time input', () => {
  it('parses clocks and offsets', () => {
    expect(S.parseClock('1:02:03.456')).toBe(3723456);
    expect(S.parseClock('02:03,5')).toBe(123500);
    expect(S.parseClock('3.5')).toBe(3500);
    expect(S.parseClock('abc')).toBeNaN();
    expect(S.parseOffset('-1.5')).toBe(-1500);
    expect(S.parseOffset('+250ms')).toBe(250);
    expect(S.parseOffset('-0:01.5')).toBe(-1500);
    expect(S.parseOffset('soon')).toBeNaN();
    expect(S.formatTime(3723456)).toBe('1:02:03.456');
  });
});

describe('hostile input', () => {
  it('keeps malformed blocks as they are and does not throw', () => {
    const junk = '1\n00:00:01,000 -> nonsense\ntext\n\n99:99 --> x\n\n2\n00:00:05,000 --> 00:00:06,000\nok\n';
    const m = S.parse('srt', junk);
    expect(m.cues).toHaveLength(1);
    expect(S.serialize(m)).toBe(junk);
  });
  it('refuses unknown types, image based .sub files and oversized text', () => {
    expect(err(() => S.parse('txt', 'x'))).toMatch(/not edited/);
    expect(err(() => S.parse('sub', '\u0000\u0001\u0002 binary vobsub'))).toMatch(/image based/);
    expect(err(() => S.parse('srt', 'x'.repeat(20000001)))).toMatch(/too large/);
    expect(err(() => S.parse('srt', null))).toMatch(/too large/);
  });
  it('stops at the cue limit', () => {
    const many = Array.from({ length: S.MAX_CUES + 1 }, (_, i) => (i + 1) + '\n00:00:01,000 --> 00:00:02,000\nx\n').join('\n');
    expect(err(() => S.parse('srt', many))).toMatch(/more than/);
  });
  it('handles an ASS file whose Format line is missing or whose row is short', () => {
    const odd = '[Events]\nDialogue: 0,0:00:01.00,0:00:02.00,x\nFormat: Start, End, Text\nDialogue: 0:00:01.00,0:00:02.00\nDialogue: 0:00:03.00,0:00:04.00,T\n';
    const m = S.parse('ass', odd);
    expect(m.cues).toHaveLength(1);
    expect(S.serialize(m)).toBe(odd);
  });
  it('survives CRLF-free truncated lyric lines', () => {
    const m = S.parse('lrc', '[00:1\n[00:12.00\n[00:13.00]ok');
    expect(m.cues).toHaveLength(1);
  });
});
