import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TEXT_ENGINE_EXTENSIONS, shouldTakeOver, BINARY_VIEWER_EXTENSIONS, TEXT_VIEWER_EXTENSIONS } from '../src/takeoverRules';
import { isEditable } from '../src/formats';

const require = createRequire(__filename);
const Types = require('../src/webview/engines/text/textTypes.js');
const ViewTypes = require('../src/webview/engines/views/viewTypes.js');
const Codec = require('../src/webview/engines/text/textCodec.js');
const Lines = require('../src/webview/engines/text/textLines.js');
const { validate } = require('../src/webview/engines/text/textValidate.js');
const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8')) as { contributes: { customEditors: { viewType: string; priority?: string; selector: { filenamePattern: string }[] }[] } };
const text = pkg.contributes.customEditors.find((e) => e.viewType === 'ultimateViewer.text')!;
const preview = pkg.contributes.customEditors.find((e) => e.viewType === 'ultimateViewer.preview')!;
const html = pkg.contributes.customEditors.find((e) => e.viewType === 'ultimateViewer.html')!;
const sorted = (list: Iterable<string>): string[] => [...list].sort();

describe('text engine registration', () => {
    it('keeps the selector, the host rules and the viewer list identical', () => {
        const selector = [...text.selector, ...html.selector].map((s) => s.filenamePattern.replace('*.', ''));
        expect(text.priority).toBe('option');
        expect(html.priority).toBe('default');
        expect(sorted(html.selector.map((s) => s.filenamePattern.replace('*.', '')))).toEqual(['htm', 'html']);
        expect(sorted(selector)).toEqual(sorted(TEXT_ENGINE_EXTENSIONS));
        expect(sorted([...Types.EXTENSIONS, ...ViewTypes.ALL])).toEqual(sorted(TEXT_ENGINE_EXTENSIONS));
        for (const ext of ViewTypes.ALL) expect(Types.isTextType(ext), `${ext} is claimed by the code viewer and by a special view`).toBe(false);
        expect(new Set(selector).size).toBe(selector.length);
    });
    it('does not overlap the viewers FileGrix already has', () => {
        const owned = new Set(preview.selector.map((s) => s.filenamePattern.replace('*.', '')));
        for (const ext of TEXT_ENGINE_EXTENSIONS) {
            expect(owned.has(ext), ext).toBe(false);
            expect(BINARY_VIEWER_EXTENSIONS.has(ext) || TEXT_VIEWER_EXTENSIONS.has(ext), ext).toBe(false);
        }
    });
    it('never takes a tab over, and allows editing', () => {
        const base = { scheme: 'file', enabled: true, associations: {}, ownViewTypes: [], exempt: false };
        for (const ext of ['ts', 'json', 'yaml', 'log']) expect(shouldTakeOver({ ...base, extension: ext, fileName: `a.${ext}` })).toBe(false);
        expect(isEditable('ts', { allowEditing: true, editWordDocuments: false })).toBe(true);
        expect(isEditable('ts', { allowEditing: false, editWordDocuments: false })).toBe(false);
    });
    it('names a highlight language that the bundled libraries have', () => {
        const hljs = new Function(readFileSync(join(__dirname, '..', 'src/webview/libs/highlight.min.js'), 'utf8') + readFileSync(join(__dirname, '..', 'src/webview/libs/highlight-extra.min.js'), 'utf8') + ';return hljs;')() as { getLanguage(n: string): unknown };
        for (const lang of new Set(Object.values(Types.LANGUAGE_OF) as string[])) expect(hljs.getLanguage(lang), lang).toBeTruthy();
    });
});

describe('codec', () => {
    const roundTrip = (bytes: Uint8Array) => {
        const info = Codec.detect(bytes);
        const split = Codec.splitBreaks(Codec.decode(bytes, info));
        return Codec.encode(split.text, { encoding: info.encoding, bom: info.bom, breaks: split.breaks, dominant: split.dominant });
    };
    it('gives back the same bytes for BOMs, mixed line endings, UTF-16 and invalid UTF-8', () => {
        const samples = [
            Uint8Array.from([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('a\r\nb\nc\rd')]),
            new TextEncoder().encode('x\n\ny\n'),
            Uint8Array.from(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('hi\r\nthere', 'utf16le')])),
            Uint8Array.from(Buffer.from('hello\nworld', 'utf16le')),
            Uint8Array.from([0x63, 0x61, 0x66, 0xe9, 0x0a, 0x81, 0x80]),
        ];
        for (const bytes of samples) expect(Array.from(roundTrip(bytes))).toEqual(Array.from(bytes));
    });
    it('detects encodings and refuses binary and UTF-32', () => {
        expect(Codec.detect(new TextEncoder().encode('plain')).encoding).toBe('utf-8');
        expect(Codec.detect(Uint8Array.from([0x63, 0xe9])).encoding).toBe('windows-1252');
        expect(Codec.detect(Uint8Array.from([0x7f, 0x45, 0x4c, 0x46, 0, 1, 2, 3])).kind).toBe('binary');
        expect(Codec.detect(Uint8Array.from([0xff, 0xfe, 0, 0, 65, 0, 0, 0])).kind).toBe('unsupported');
    });
    it('gives new lines the dominant ending and refuses characters Windows-1252 cannot hold', () => {
        const fmt = { encoding: 'utf-8', bom: 'none', breaks: Uint8Array.from([1, 1]), dominant: 1 };
        expect(new TextDecoder().decode(Codec.encode('a\nb\nc\nd', fmt))).toBe('a\r\nb\r\nc\r\nd');
        expect(() => Codec.encode('\u4e2d', { ...fmt, encoding: 'windows-1252' })).toThrow(/Windows-1252/);
    });
});

describe('line tools', () => {
    it('indexes, windows and clips', () => {
        const starts = Lines.buildIndex('a\nbb\n\nccc');
        expect(Array.from(starts)).toEqual([0, 2, 5, 6]);
        expect(Lines.lineText('a\nbb\n\nccc', starts, 4)).toBe('ccc');
        expect(Lines.lineOfOffset(starts, 5)).toBe(3);
        const w = Lines.windowRange(1e9, 800, 20, 3000000);
        expect(w.last - w.first + 1).toBeLessThanOrEqual(Lines.MAX_PAINTED);
        expect(Lines.clipLine('x'.repeat(Lines.MAX_LINE_CHARS + 5)).hidden).toBe(5);
    });
    it('finds matches without treating the query as a pattern', () => {
        expect(Lines.findMatches('a.b A.B axb', 'a.b', false).matches).toEqual([0, 4]);
        expect(Lines.findMatches('aaa', 'a', true).matches).toHaveLength(3);
        expect(Lines.stepMatch([1, 2, 3], 2, 1)).toBe(0);
    });
    it('flags bidirectional controls and cuts highlight output into lines', () => {
        expect(Lines.countHidden('a\u202eb').bidi).toBe(1);
        expect(Lines.splitHighlighted('<span class="hljs-comment">/* a\nb */</span>x')).toEqual([[['hljs-comment', '/* a']], [['hljs-comment', 'b */'], ['', 'x']]]);
    });
});

describe('checkers', () => {
    const problems = (kind: string, src: string) => validate(kind, src).issues.length;
    it('accepts good files', () => {
        expect(problems('json', '{"a":[1,2,{"b":null}]}')).toBe(0);
        expect(problems('jsonc', '{/*c*/"a":[1,],}')).toBe(0);
        expect(problems('yaml', 'a: 1\nb:\n  - x: 1\n    y: 2\nc: [1, 2]\nd: |\n  k: v\n')).toBe(0);
        expect(problems('toml', 'a = 1\n[t]\nb = "x"\nc = [1,\n2]\nd = { x = 1 }\n')).toBe(0);
        expect(problems('xml', '<?xml version="1.0"?><a x="1"><b/>t &amp; <![CDATA[<>]]></a>')).toBe(0);
        expect(problems('ini', '[s]\nk=v\n')).toBe(0);
    });
    it('reports bad files with a line', () => {
        expect(validate('json', '{"a":1,}').issues[0].message).toMatch(/trailing comma/);
        expect(validate('json', '{"a":01}').issues[0].line).toBe(1);
        expect(problems('yaml', 'a:\n\tb: 1\n')).toBe(1);
        expect(problems('yaml', 'a: 1\na: 2\n')).toBe(1);
        expect(problems('toml', 'a = 1\na = 2\n')).toBe(1);
        expect(problems('toml', 'a = foo\n')).toBe(1);
        expect(validate('xml', '<a><b></a>').issues[0].message).toMatch(/Expected <\/b>/);
        expect(problems('ini', '[s\n')).toBe(1);
    });
    it('survives hostile input', () => {
        expect(problems('json', '['.repeat(5000))).toBe(1);
        expect(problems('xml', '<a>'.repeat(5000))).toBe(1);
        expect(problems('toml', 'a = ' + '['.repeat(5000))).toBeGreaterThan(0);
        expect(validate('json', 'x'.repeat(Lines.MAX_LINE_CHARS)).issues.length).toBe(1);
        expect(validate('json', '"'.repeat(4000001)).skipped).toBe(true);
        expect(problems('yaml', '[{[{'.repeat(1000))).toBeGreaterThan(0);
    });
});
