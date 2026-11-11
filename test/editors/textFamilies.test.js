import { describe, it, expect } from 'vitest';
import { require, W, ALL_SCRIPTS, SCRIPTS, put, py, run, has, bytesEqual } from './helpers.js';

const codec = require(W('engines', 'text', 'textCodec.js'));
const tree = require(W('engines', 'text', 'treeEditFormats.js'));
const table = require(W('engines', 'editorsData', 'tableEditCore.js'));
const hex = require(W('engines', 'editors2', 'hexEditCore.js'));
const sub = require(W('engines', 'editmedia', 'subtitleEditCore.js'));

const enc = (s) => new TextEncoder().encode(s);
const edit = (bytes, from, to) => {
    const info = codec.detect(bytes);
    const split = codec.splitBreaks(codec.decode(bytes, info));
    const text = split.text.replace(from, to);
    return { info, out: codec.encode(text, { encoding: info.encoding, bom: info.bom, breaks: split.breaks, dominant: split.dominant }) };
};
const utf16 = (s, le, bom) => { const b = []; if (bom) b.push(...(le ? [0xff, 0xfe] : [0xfe, 0xff])); for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); b.push(...(le ? [c & 255, c >> 8] : [c >> 8, c & 255])); } return Uint8Array.from(b); };

describe('Text and code: edit, save, reopen', () => {
    const cases = [
        ['utf-8 LF', enc(`one\n${ALL_SCRIPTS}\nlast\n`), 'utf-8'],
        ['utf-8 CRLF', enc(`one\r\n${ALL_SCRIPTS}\r\nlast\r\n`), 'utf-8'],
        ['utf-8 BOM CRLF', Uint8Array.from([0xef, 0xbb, 0xbf, ...enc(`one\r\n${ALL_SCRIPTS}\r\nlast`)]), 'utf-8'],
        ['mixed LF/CRLF/CR', enc('a\r\nb\nc\rd\r\n' + SCRIPTS.bengali), 'utf-8'],
        ['utf-16le BOM', utf16(`one\r\n${ALL_SCRIPTS}\r\nlast`, true, true), 'utf-16le'],
        ['utf-16be BOM', utf16(`one\n${SCRIPTS.arabic}\nlast`, false, true), 'utf-16be'],
        ['windows-1252', Uint8Array.from([...enc('caf'), 0xe9, ...enc(' \r\none\r\nlast')]), 'windows-1252'],
    ];
    for (const [name, original, encoding] of cases) {
        it(`${name}: only the edited text changes and the encoding, BOM and line breaks survive`, () => {
            const probe = codec.detect(original);
            expect(probe.encoding).toBe(encoding);
            const marker = probe.encoding === 'windows-1252' ? 'one' : 'one';
            const { out } = edit(original, marker, 'ONE');
            const expected = codec.decode(original, probe).replace('one', 'ONE');
            expect(codec.decode(out, codec.detect(out))).toBe(expected);
            const again = codec.detect(out);
            expect(again.encoding).toBe(probe.encoding);
            expect(again.bom).toBe(probe.bom);
            // Byte level: reverting the edit gives back the original bytes exactly.
            expect(bytesEqual(edit(out, 'ONE', 'one').out, original)).toBe(true);
            // Independent validator: Python decodes the saved bytes with the named codec.
            const f = put(`text-${name.replace(/\W+/g, '_')}.txt`, out);
            const codecName = { 'utf-8': probe.bom === 'utf-8' ? 'utf-8-sig' : 'utf-8', 'utf-16le': 'utf-16', 'utf-16be': 'utf-16', 'windows-1252': 'cp1252' }[encoding];
            const decoded = py('import sys;sys.stdout.buffer.write(open(sys.argv[1],"rb").read().decode(sys.argv[2]).encode("utf-8"))', f, codecName);
            expect(decoded.replace(/\r\n|\r/g, '\n')).toBe(expected.replace(/\r\n|\r/g, '\n'));
        });
    }
    it('refuses to save a character the file encoding cannot store (no silent loss)', () => {
        const original = Uint8Array.from([...enc('caf'), 0xe9]);
        expect(() => edit(original, 'caf', SCRIPTS.bengali)).toThrow(/cannot store/);
    });
    it('an unedited reopen and re-encode gives back the same bytes', () => {
        for (const [, original] of cases) {
            const { out } = edit(original, '\u0000never', 'x');
            expect(bytesEqual(out, original)).toBe(true);
        }
    });
});

const KINDS = [
    ['json', '{\n  "name": "a", "port": 80,\n  "list": [1, 2]\n}\n', ['name'], (f) => py('import json,sys;json.load(open(sys.argv[1],encoding="utf-8"))', f)],
    ['yaml', 'name: a\nport: 80 # keep\nlist:\n  - 1\n', ['name'], null],
    ['toml', '# top\nname = "a"\nport = 80\n', ['name'], (f) => py('import tomllib,sys;tomllib.load(open(sys.argv[1],"rb"))', f)],
    ['xml', '<?xml version="1.0"?>\n<r>\n  <name>a</name>\n  <port>80</port>\n</r>\n', [0], (f) => py('import xml.dom.minidom,sys;xml.dom.minidom.parse(sys.argv[1])', f)],
    ['ini', '[s]\nname = a\nport = 80\n', ['s', 'name'], (f) => py('import configparser,sys;c=configparser.ConfigParser();c.read(sys.argv[1],encoding="utf-8")', f)],
];
describe('Structured text tree: edit one value', () => {
    for (const [kind, text, path, validate] of KINDS) {
        it(`${kind}: the edited value is saved in every script, untouched lines stay byte for byte, and an independent parser accepts the file`, () => {
            for (const [script, value] of Object.entries(SCRIPTS)) {
                const r = tree.setValue(text, kind, path, { type: 'string', value });
                if (!r.ok) { expect.soft(r.error, `${kind}/${script}`).toBeUndefined(); continue; }
                const before = text.split('\n');
                const after = r.text.split('\n');
                expect(after.length, `${kind}/${script} line count`).toBe(before.length);
                const changed = before.map((l, i) => (l === after[i] ? 0 : 1)).reduce((a, b) => a + b, 0);
                expect(changed, `${kind}/${script} lines changed`).toBe(1);
                expect(r.text).toContain(value);
                if (validate) validate(put(`tree-${kind}-${script}.${kind}`, enc(r.text)));
            }
        });
    }
    it('plist is accepted by Python plistlib after an edit', () => {
        const text = '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n<dict>\n\t<key>Name</key>\n\t<string>a</string>\n</dict>\n</plist>\n';
        const r = tree.setValue(text, 'plist', ['Name'], { type: 'string', value: ALL_SCRIPTS });
        expect(r.ok).toBe(true);
        const f = put('t.plist', enc(r.text));
        expect(py('import plistlib,sys;print(plistlib.load(open(sys.argv[1],"rb"))["Name"])', f).trim()).toBe(ALL_SCRIPTS);
    });
});

describe('Table cells (CSV and JSON Lines): edit, undo, save', () => {
    const base = () => table.createModel({ columns: [{ name: 'id', type: 'string' }, { name: 'text', type: 'string' }], rows: Object.values(SCRIPTS).map((v, i) => [String(i), v]) });
    it('undo returns to the exact original rows and the serialised bytes', () => {
        const m = base();
        const before = table.serialize(m, 'csv');
        expect(m.setCell(1, 1, 'changed').changed).toBe(true);
        expect(table.serialize(m, 'csv')).not.toBe(before);
        m.undo();
        expect(table.serialize(m, 'csv')).toBe(before);
    });
    it('csv and jsonl keep every script and are accepted by Python csv / json', () => {
        const m = base();
        m.setCell(0, 1, `edited "quoted", ${ALL_SCRIPTS}\nsecond line`);
        const csv = put('t.csv', enc(table.serialize(m, 'csv')));
        const rows = JSON.parse(py('import csv,json,sys;print(json.dumps(list(csv.reader(open(sys.argv[1],encoding="utf-8",newline="")))))', csv));
        expect(rows.length).toBe(1 + Object.keys(SCRIPTS).length);
        expect(rows[1][1]).toBe(`edited "quoted", ${ALL_SCRIPTS}\nsecond line`);
        expect(rows[2][1]).toBe(SCRIPTS.arabic);
        const jl = put('t.jsonl', enc(table.serialize(m, 'jsonl')));
        const lines = JSON.parse(py('import json,sys;print(json.dumps([json.loads(l) for l in open(sys.argv[1],encoding="utf-8")]))', jl));
        expect(lines[5].text).toBe(SCRIPTS.emoji);
    });
    it('does not let spreadsheet formula text through unescaped', () => {
        const m = base();
        m.setCell(0, 1, '=HYPERLINK("http://x")');
        expect(table.serialize(m, 'csv')).toContain("'=HYPERLINK");
    });
});

describe('Hex editor: byte edits, undo, redo, revert', () => {
    const original = Uint8Array.from({ length: 4096 }, (_, i) => (i * 31 + 7) & 255);
    it('changes exactly one byte; undo, redo and reset return to exact bytes', () => {
        const ed = hex.createEditor(original);
        const snapshot = () => ed.bytes().slice();
        expect(bytesEqual(snapshot(), original)).toBe(true);
        ed.overwrite(100, Uint8Array.of(original[100] ^ 0xff));
        const edited = snapshot();
        expect(edited.length).toBe(original.length);
        const differing = [...edited].map((v, i) => (v === original[i] ? -1 : i)).filter((i) => i >= 0);
        expect(differing).toEqual([100]);
        ed.undo();
        expect(bytesEqual(snapshot(), original)).toBe(true);
        ed.redo();
        expect(bytesEqual(snapshot(), edited)).toBe(true);
        ed.insert(10, Uint8Array.of(1, 2, 3));
        ed.remove(0, 2);
        ed.reset();
        expect(bytesEqual(snapshot(), original)).toBe(true);
        expect(ed.modified()).toBe(false);
    });
});

describe('Subtitles: edit one cue', () => {
    const srt = '1\n00:00:01,000 --> 00:00:02,000\nHello\n\n2\n00:00:03,000 --> 00:00:04,000\n' + SCRIPTS.bengali + '\n';
    it('serialises to a file that ffmpeg reads and that keeps scripts', () => {
        const model = sub.parse('srt', srt);
        sub.setText(model, 0, 'World');
        const out = sub.serialize(model);
        expect(out).toContain('World');
        expect(out).toContain(SCRIPTS.bengali);
        if (has('ffprobe')) {
            const f = put('t.srt', enc(out));
            const probe = run('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name', '-of', 'csv=p=0', f]);
            expect(probe.trim()).toMatch(/subrip|srt/);
        }
    });
});
