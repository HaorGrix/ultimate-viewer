import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const E = require('../src/webview/engines/text/treeEdit.js');

const str = (value) => ({ type: 'string', value });
const ok = (r) => { expect(r.error).toBeUndefined(); expect(r.ok).toBe(true); return r.text; };

describe('tree edit: set a value', () => {
    it('changes only the value and keeps the layout and comments', () => {
        const text = '{\n  // port\n  "port": 80, /* keep */\n  "name": "a"\n}\n';
        expect(ok(E.setValue(text, 'jsonc', ['port'], { type: 'number', value: '8080' }))).toBe('{\n  // port\n  "port": 8080, /* keep */\n  "name": "a"\n}\n');
    });
    it('changes the type and escapes strings', () => {
        expect(ok(E.setValue('{"a":1}', 'json', ['a'], str('x"y\n')))).toBe('{"a":"x\\"y\\n"}');
        expect(ok(E.setValue('[true,null]', 'json', [0], { type: 'null' }))).toBe('[null,null]');
        expect(ok(E.setValue("{a:'x'}", 'json5', ['a'], { type: 'boolean', value: 'false' }))).toBe('{a:false}');
    });
    it('rejects invalid numbers and booleans', () => {
        for (const value of ['', 'abc', '1e', '0x10', 'NaN', 'Infinity', '01', '1,5', '--1', '1e999']) {
            const r = E.setValue('{"a":1}', 'json', ['a'], { type: 'number', value });
            expect(r.ok, value).toBe(false);
        }
        expect(E.setValue('{"a":1}', 'json', ['a'], { type: 'boolean', value: 'yes' }).ok).toBe(false);
        expect(E.setValue('{"a":1}', 'json', ['a'], { type: 'wat' }).ok).toBe(false);
        expect(E.setValue('{"a":1}', 'json', ['a'], undefined).ok).toBe(false);
    });
    it('refuses to replace containers', () => {
        expect(E.setValue('{"a":{"b":1}}', 'json', ['a'], str('x')).ok).toBe(false);
        expect(E.setValue('{"a":1}', 'json', ['a'], { type: 'object' }).ok).toBe(false);
    });
    it('keeps big numbers exactly as typed', () => {
        expect(ok(E.setValue('{"a":1}', 'json', ['a'], { type: 'number', value: '12345678901234567890' }))).toBe('{"a":12345678901234567890}');
    });
});

describe('tree edit: add', () => {
    it('adds a key after the last one with the same spacing', () => {
        expect(ok(E.addEntry('{\n  "a": 1\n}', 'json', [], 'b', str('x')))).toBe('{\n  "a": 1,\n  "b": "x"\n}');
        expect(ok(E.addEntry('{"a":1}', 'json', [], 'b', { type: 'null' }))).toBe('{"a":1,"b": null}');
        expect(ok(E.addEntry('{ "a": 1 }', 'json', [], 'b', { type: 'number', value: '2' }))).toBe('{ "a": 1, "b": 2 }');
    });
    it('adds into empty containers, inline and over several lines', () => {
        expect(ok(E.addEntry('{}', 'json', [], 'k', str('v')))).toBe('{"k": "v"}');
        expect(ok(E.addEntry('[]', 'json', [], '', { type: 'number', value: '1' }))).toBe('[1]');
        expect(ok(E.addEntry('{\n  "a": {\n  }\n}', 'json', ['a'], 'k', { type: 'array' }))).toBe('{\n  "a": {\n    "k": []\n  }\n}');
    });
    it('adds array items and keeps a trailing comma valid', () => {
        expect(ok(E.addEntry('[1, 2]', 'json', [], '', { type: 'number', value: '3' }))).toBe('[1, 2, 3]');
        expect(ok(E.addEntry('[\n  1,\n  2,\n]', 'jsonc', [], '', { type: 'number', value: '3' }))).toBe('[\n  1,\n  2,\n  3,\n]');
    });
    it('refuses a duplicate or empty key and scalars as targets', () => {
        expect(E.addEntry('{"a":1}', 'json', [], 'a', str('x')).ok).toBe(false);
        expect(E.addEntry('{"a":1}', 'json', [], '', str('x')).ok).toBe(false);
        expect(E.addEntry('{"a":1}', 'json', ['a'], 'b', str('x')).ok).toBe(false);
    });
    it('writes hostile keys as quoted text only', () => {
        for (const key of ['__proto__', 'constructor', '"},"x":{"', 'a\nb', '\u0000', '$.a[0]', '"; drop']) {
            const text = ok(E.addEntry('{"a":1}', 'json', [], key, str('v')));
            const parsed = JSON.parse(text);
            expect(Object.getOwnPropertyNames(parsed)).toContain(key);
            expect(Object.keys(parsed).length).toBe(2);
            expect({}.polluted).toBeUndefined();
        }
    });
});

describe('tree edit: delete', () => {
    it('removes a middle, last and only member with one comma', () => {
        expect(ok(E.deleteEntry('{"a":1,"b":2,"c":3}', 'json', ['b']))).toBe('{"a":1,"c":3}');
        expect(ok(E.deleteEntry('{"a":1,"b":2,"c":3}', 'json', ['c']))).toBe('{"a":1,"b":2}');
        expect(ok(E.deleteEntry('{"a":1}', 'json', ['a']))).toBe('{}');
        expect(ok(E.deleteEntry('[1,2,3]', 'json', [0]))).toBe('[2,3]');
        expect(ok(E.deleteEntry('[1,2,3]', 'json', [2]))).toBe('[1,2]');
        expect(ok(E.deleteEntry('[1]', 'json', [0]))).toBe('[]');
    });
    it('keeps the lines around it in a multi-line file', () => {
        expect(ok(E.deleteEntry('{\n  "a": 1,\n  "b": 2,\n  "c": 3\n}', 'json', ['b']))).toBe('{\n  "a": 1,\n  "c": 3\n}');
    });
    it('handles a trailing comma in JSON with comments', () => {
        expect(ok(E.deleteEntry('{\n  "a": 1,\n  "b": 2,\n}', 'jsonc', ['b']))).toBe('{\n  "a": 1,\n}');
        expect(ok(E.deleteEntry('{"a":1,}', 'jsonc', ['a']))).toBe('{}');
    });
    it('refuses the root and missing places', () => {
        expect(E.deleteEntry('{"a":1}', 'json', []).ok).toBe(false);
        expect(E.deleteEntry('{"a":1}', 'json', ['b']).ok).toBe(false);
        expect(E.deleteEntry('[1]', 'json', [5]).ok).toBe(false);
    });
});

describe('tree edit: hostile paths and text', () => {
    const text = '{"a":[1,2],"__proto__":3}';
    it('rejects bad path elements and shapes', () => {
        const bad = [[-1], [1.5], [NaN], [Infinity], [null], [{}], [['a']], [true], ['a', 'x'], ['a', 9], [0], 'a', null, undefined, new Array(70).fill('a')];
        for (const path of bad) expect(E.setValue(text, 'json', path, str('x')).ok, JSON.stringify(path)).toBe(false);
    });
    it('treats prototype names as ordinary keys', () => {
        expect(ok(E.setValue(text, 'json', ['__proto__'], { type: 'number', value: '9' }))).toBe('{"a":[1,2],"__proto__":9}');
        expect(E.setValue(text, 'json', ['constructor'], str('x')).ok).toBe(false);
        expect(E.setValue(text, 'json', ['toString'], str('x')).ok).toBe(false);
    });
    it('refuses ambiguous duplicate keys', () => {
        expect(E.setValue('{"a":1,"a":2}', 'json', ['a'], str('x')).ok).toBe(false);
    });
    it('refuses invalid, deep and huge documents without throwing', () => {
        expect(E.setValue('{"a":', 'json', ['a'], str('x')).ok).toBe(false);
        expect(E.setValue('{"a":1} x', 'json', ['a'], str('x')).ok).toBe(false);
        expect(E.setValue('// c\n{"a":1}', 'json', ['a'], str('x')).ok).toBe(false);
        expect(E.setValue('['.repeat(200) + ']'.repeat(200), 'json', [0], str('x')).ok).toBe(false);
        expect(E.setValue('"' + 'x'.repeat(E.LIMITS.maxChars) + '"', 'json', [], str('x')).ok).toBe(false);
        expect(E.setValue('{}', 'yaml', [], str('x')).ok).toBe(false);
    });
    it('does not let a long string value escape its quotes', () => {
        const value = '"}, "injected": {"x": "';
        const parsed = JSON.parse(ok(E.setValue('{"a":1}', 'json', ['a'], str(value))));
        expect(parsed).toEqual({ a: value });
    });
});

describe('tree edit: json5 and paths', () => {
    it('edits JSON5 with bare keys, single quotes and hex numbers around the change', () => {
        const text = "{\n  // c\n  a: 0x10,\n  'b': 'x',\n  c: +1,\n}";
        expect(ok(E.setValue(text, 'json5', ['b'], str('y')))).toBe("{\n  // c\n  a: 0x10,\n  'b': \"y\",\n  c: +1,\n}");
        expect(ok(E.deleteEntry(text, 'json5', ['a']))).toBe("{\n  // c\n  'b': 'x',\n  c: +1,\n}");
    });
    it('builds paths from tree nodes', () => {
        const root = { k: null, p: null };
        const a = { k: 'a', p: root };
        const i = { k: 2, p: a };
        expect(E.pathKeys(root)).toEqual([]);
        expect(E.pathKeys(i)).toEqual(['a', 2]);
        expect(E.pathKeys({ k: {}, p: root })).toBeNull();
        expect(E.describePath(['a', 2, 'b c'])).toBe('$.a[2]["b c"]');
    });
});

describe('tree edit: diff', () => {
    it('lists the removed and added lines with context', () => {
        const d = E.lineDiff('1\n2\n3\n4\n5\n6', '1\n2\nX\n4\n5\n6', { context: 1 });
        expect(d.lines.map((l) => l.kind + l.text)).toEqual([' 2', '-3', '+X', ' 4']);
        expect(d.removed).toBe(1);
        expect(d.added).toBe(1);
    });
    it('caps a very large diff', () => {
        const big = Array.from({ length: 1000 }, (_, k) => 'a' + k).join('\n');
        const d = E.lineDiff(big, 'b', { max: 10 });
        expect(d.truncated).toBe(true);
        expect(d.lines.length).toBeLessThanOrEqual(10);
    });
});
