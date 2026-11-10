import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const S = require('../src/webview/structConvert.js');
const C = require('../src/webview/convert.js');

const ok = (ext, target, text) => { const r = S.convert(ext, target, text); if (!r.ok) throw new Error(r.error.message); return r; };
const bad = (ext, target, text) => { const r = S.convert(ext, target, text); expect(r.ok).toBe(false); return r.error; };

describe('exact values', () => {
    it('keeps key order, integer-like keys and huge numbers through YAML and back', () => {
        const src = '{"b":1,"10":12345678901234567890123,"2":1.50,"a":1e400}';
        const yaml = ok('json', 'yaml', src).text;
        expect(yaml).toBe('b: 1\n"10": 12345678901234567890123\n"2": 1.50\na: 1e400\n');
        expect(ok('yaml', 'json', yaml).text).toBe('{\n  "b": 1,\n  "10": 12345678901234567890123,\n  "2": 1.50,\n  "a": 1e400\n}\n');
    });
    it('warns about duplicate JSON keys and keeps the last', () => {
        const r = ok('json', 'yaml', '{"a":1,"a":2}');
        expect(r.text).toBe('a: 2\n');
        expect(r.warnings.join(' ')).toMatch(/Duplicate key "a"/);
    });
});

describe('JSON and JSONL', () => {
    it('round trips records', () => {
        const jsonl = '{"id":1,"n":"a"}\n{"id":2,"n":"b"}\n';
        const json = ok('jsonl', 'json', jsonl).text;
        expect(JSON.parse(json)).toEqual([{ id: 1, n: 'a' }, { id: 2, n: 'b' }]);
        expect(ok('json', 'jsonl', json).text).toBe(jsonl);
    });
    it('names the bad line, skips blank lines and refuses a single object', () => {
        expect(bad('jsonl', 'json', '{"a":1}\n\n{"a":').message).toMatch(/^Line 3 is not valid JSON/);
        expect(bad('json', 'jsonl', '{"a":1}').code).toBe('shape');
    });
    it('rejects trailing commas, NaN, single quotes and trailing text with a line number', () => {
        for (const s of ['[1,]', '{"a":NaN}', "{'a':1}", '[1] x', '{"a":1', '"\\q"', '[01]']) expect(bad('json', 'yaml', s).code).toBe('syntax');
        expect(bad('json', 'yaml', '[\n1,\n}').message).toMatch(/line 3/);
    });
    it('escapes line separators and control characters on output', () => {
        const r = ok('yaml', 'json', 'a: "x\\u2028y\\u0001"');
        expect(r.text).toContain('\\u2028');
        expect(r.text).toContain('\\u0001');
    });
});

describe('CSV and TSV', () => {
    it('reads quotes, doubled quotes, embedded newlines and a BOM', () => {
        const csv = '\uFEFFname,note\r\n"Ann","said ""hi""\nthere"\r\nBob,\r\n';
        const rows = JSON.parse(ok('csv', 'json', csv).text);
        expect(rows).toEqual([{ name: 'Ann', note: 'said "hi"\nthere' }, { name: 'Bob', note: '' }]);
    });
    it('warns that values stay text and the first row is the header', () => {
        const w = ok('csv', 'json', 'a\n1\n').warnings.join(' ');
        expect(w).toMatch(/stays text|stay text/);
        expect(w).toMatch(/first row/);
    });
    it('writes JSON to CSV with the union of keys and warns about types and null', () => {
        const r = ok('json', 'csv', '[{"a":1,"b":null},{"a":"x,y","c":true}]');
        expect(r.text).toBe('a,b,c\n1,,\n"x,y",,true\n');
        expect(r.warnings.join(' ')).toMatch(/Types are lost/);
        expect(r.warnings.join(' ')).toMatch(/null becomes an empty cell/);
    });
    it('refuses nested values and non-record shapes with a clear sentence', () => {
        expect(bad('json', 'csv', '[{"a":{"b":1}}]').message).toMatch(/nested/);
        expect(bad('json', 'csv', '{"a":1}').message).toMatch(/list of records/);
    });
    it('rejects ragged rows, duplicate and empty headers', () => {
        expect(bad('csv', 'json', 'a,b\n1\n').message).toMatch(/Row 2 has 1 fields/);
        expect(bad('csv', 'json', 'a,a\n1,2\n').code).toBe('shape');
        expect(bad('csv', 'json', 'a,\n1,2\n').code).toBe('shape');
        expect(bad('csv', 'json', 'a\n"x\n').code).toBe('syntax');
    });
    it('warns about spreadsheet formulas and flattens tabs for TSV', () => {
        expect(ok('json', 'csv', '[{"a":"=SUM(A1)"}]').warnings.join(' ')).toMatch(/formulas/);
        const t = ok('json', 'tsv', '[{"a":"x\\ty"}]');
        expect(t.text).toBe('a\nx y\n');
        expect(t.warnings.join(' ')).toMatch(/Tabs/);
    });
    it('converts CSV and TSV into each other', () => {
        expect(ok('csv', 'tsv', 'a,b\n1,"x y"\n').text).toBe('a\tb\n1\tx y\n');
        expect(ok('tsv', 'csv', 'a\tb\n1\tx,y\n').text).toBe('a,b\n1,"x,y"\n');
    });
});

describe('YAML', () => {
    const doc = [
        'name: demo # comment', 'version: 1.0', 'enabled: true', 'nothing: ~', 'text: "a\\nb"', "quoted: 'it''s'",
        'list:', '  - one', '  - 2', '  - key: v', '    other: w', 'nested:', '  deep:', '    - [1, 2, {a: b}]', 'flow: {x: 1, y: [a, b]}',
        'block: |', '  line1', '  line2', 'folded: >-', '  a', '  b', 'empty: []', '',
    ].join('\n');
    it('parses the practical subset', () => {
        const v = JSON.parse(ok('yaml', 'json', doc).text);
        expect(v).toEqual({
            name: 'demo', version: 1, enabled: true, nothing: null, text: 'a\nb', quoted: "it's",
            list: ['one', 2, { key: 'v', other: 'w' }], nested: { deep: [[1, 2, { a: 'b' }]] }, flow: { x: 1, y: ['a', 'b'] },
            block: 'line1\nline2\n', folded: 'a b', empty: [],
        });
    });
    it('keeps the number text (1.0 stays 1.0) and warns that comments are dropped', () => {
        const r = ok('yaml', 'json', doc);
        expect(r.text).toContain('"version": 1.0');
        expect(r.warnings.join(' ')).toMatch(/Comments are not kept/);
    });
    it('refuses anchors, aliases, tags, merge keys, several documents and tabs', () => {
        for (const s of ['a: &x 1\nb: *x', 'a: !!str 1', 'a: 1\n<<: {b: 2}', 'a: 1\n---\nb: 2', '\ta: 1', 'a: &x\n  b: 1']) expect(bad('yaml', 'json', s).code).toMatch(/unsupported|syntax/);
    });
    it('rejects duplicate keys, bad indentation and unclosed quotes', () => {
        expect(bad('yaml', 'json', 'a: 1\na: 2').message).toMatch(/twice/);
        expect(bad('yaml', 'json', 'a: 1\n  b: 2').code).toBe('syntax');
        expect(bad('yaml', 'json', 'a: "open').code).toBe('syntax');
    });
    it('quotes strings that would change type when written', () => {
        const y = ok('json', 'yaml', '{"a":"true","b":"123","c":"","d":"a: b","e":"# x","f":"null","g":"- x","h":" pad"}').text;
        expect(y).toBe('a: "true"\nb: "123"\nc: ""\nd: "a: b"\ne: "# x"\nf: "null"\ng: "- x"\nh: " pad"\n');
        expect(JSON.parse(ok('yaml', 'json', y).text)).toEqual({ a: 'true', b: '123', c: '', d: 'a: b', e: '# x', f: 'null', g: '- x', h: ' pad' });
    });
    it('round trips nested lists of lists and empty containers', () => {
        const j = '{"m":[[1,2],[3,[4]]],"e":{},"l":[],"o":[{"a":1,"b":[true]}]}';
        const y = ok('json', 'yaml', j).text;
        expect(JSON.parse(ok('yaml', 'json', y).text)).toEqual(JSON.parse(j));
    });
});

describe('TOML', () => {
    const doc = [
        '# top', 'title = "T"', 'big = 1_000', 'pi = 3.14', 'on = true', 'when = 2024-01-02T03:04:05Z', 'hex = 0xFF',
        'list = [1, 2,', '  3]', 'inline = { a = 1, b = "x" }', 'multi = """\nhello\nworld"""', "lit = 'C:\\path'",
        '[server]', 'host = "h"', 'ports = [80, 443]', '[server.tls]', 'on = false', '[[products]]', 'name = "a"', '[[products]]', 'name = "b"', '',
    ].join('\n');
    it('parses tables, arrays of tables, inline tables, strings and numbers', () => {
        const v = JSON.parse(ok('toml', 'json', doc).text);
        expect(v).toEqual({
            title: 'T', big: 1000, pi: 3.14, on: true, when: '2024-01-02T03:04:05Z', hex: 255, list: [1, 2, 3], inline: { a: 1, b: 'x' },
            multi: 'hello\nworld', lit: 'C:\\path', server: { host: 'h', ports: [80, 443], tls: { on: false } }, products: [{ name: 'a' }, { name: 'b' }],
        });
    });
    it('warns about comments, dates and radix numbers', () => {
        const w = ok('toml', 'json', doc).warnings.join(' ');
        expect(w).toMatch(/Comments/);
        expect(w).toMatch(/Dates and times become text/);
        expect(w).toMatch(/decimal/);
    });
    it('writes tables and arrays of tables and refuses what TOML cannot hold', () => {
        const t = ok('json', 'toml', '{"a":1,"s":{"x":"y","t":{"z":true}},"p":[{"n":1},{"n":2}],"l":[1,"two"]}').text;
        expect(t).toBe('a = 1\nl = [1, "two"]\n\n[s]\nx = "y"\n\n[s.t]\nz = true\n\n[[p]]\nn = 1\n\n[[p]]\nn = 2\n');
        expect(JSON.parse(ok('toml', 'json', t).text)).toEqual({ a: 1, s: { x: 'y', t: { z: true } }, p: [{ n: 1 }, { n: 2 }], l: [1, 'two'] });
        expect(bad('json', 'toml', '[1,2]').message).toMatch(/object at the top/);
        expect(bad('json', 'toml', '{"a":[null]}').message).toMatch(/no null/);
        expect(bad('json', 'toml', '{"a":9223372036854775808}').message).toMatch(/too large/);
        const withNull = ok('json', 'toml', '{"a":null,"b":1}');
        expect(withNull.text).toBe('b = 1\n');
        expect(withNull.warnings.join(' ')).toMatch(/null/);
    });
    it('rejects duplicates, redefinition and malformed input', () => {
        for (const s of ['a = 1\na = 2', '[t]\n[t]', 'a = ', 'a = 1 b = 2', '[a\nx=1', 'a = "open', 'a = [1, 2', 'a = {b = 1}\n[a]\nc = 2']) expect(bad('toml', 'json', s).code).toBe('syntax');
    });
});

describe('XML', () => {
    const xml = '<?xml version="1.0"?>\n<!-- c --><root id="1"><item n="a">x &amp; y</item><item n="b">2</item><empty/><t><![CDATA[<raw>]]></t></root>';
    it('maps attributes, repeated elements, CDATA and entities', () => {
        const r = ok('xml', 'json', xml);
        expect(JSON.parse(r.text)).toEqual({ root: { '@id': '1', item: [{ '@n': 'a', '#text': 'x & y' }, { '@n': 'b', '#text': '2' }], empty: '', t: '<raw>' } });
        expect(r.warnings.join(' ')).toMatch(/Comments/);
        expect(r.warnings.join(' ')).toMatch(/stays text|stay text/);
    });
    it('writes XML back with escaping, attributes and a wrapper when needed', () => {
        const x = ok('json', 'xml', '{"root":{"@id":"1","name":"a<b","tag":["x","y"],"n":null}}');
        expect(x.text).toBe('<?xml version="1.0" encoding="UTF-8"?>\n<root id="1">\n  <name>a&lt;b</name>\n  <tag>x</tag>\n  <tag>y</tag>\n  <n/>\n</root>\n');
        const wrapped = ok('json', 'xml', '[1,2]');
        expect(wrapped.text).toContain('<root>');
        expect(wrapped.warnings.join(' ')).toMatch(/wrapped in <root>/);
        expect(bad('json', 'xml', '{"1a":1}').message).toMatch(/cannot be an XML element name/);
        expect(bad('json', 'xml', '{"a":"\\u0001"}').code).toBe('shape');
    });
    it('refuses entities, mismatched tags, unknown references and trailing content', () => {
        expect(bad('xml', 'json', '<!DOCTYPE a [<!ENTITY x SYSTEM "file:///etc/passwd">]><a>&x;</a>').code).toBe('unsupported');
        for (const s of ['<a><b></a>', '<a>&nope;</a>', '<a/><b/>', '<a b=1/>', '<a', 'plain', '<a b="1" b="2"/>']) expect(bad('xml', 'json', s).code).toBe('syntax');
    });
    it('warns when text is mixed with elements and when order across names changes', () => {
        const w = ok('xml', 'json', '<a>t<b/><c/><b/></a>').warnings.join(' ');
        expect(w).toMatch(/#text/);
        expect(w).toMatch(/order/);
    });
});

describe('limits and hostile input', () => {
    it('refuses text over the size limit and trees over the depth limit without throwing', () => {
        expect(S.convert('json', 'yaml', '[1]', { MAX_CHARS: 2 })).toEqual({ ok: false, error: { code: 'too-large', message: expect.stringMatching(/conversion limit/) } });
        expect(bad('json', 'yaml', '['.repeat(500) + ']'.repeat(500)).code).toBe('too-deep');
        expect(bad('yaml', 'json', Array.from({ length: 300 }, (_, i) => ' '.repeat(i * 2) + 'a:').join('\n')).code).toBe('too-deep');
        expect(bad('xml', 'json', '<a>'.repeat(500) + '</a>'.repeat(500)).code).toBe('too-deep');
    });
    it('refuses too many values', () => {
        expect(S.convert('json', 'yaml', '[1,2,3,4]', { MAX_NODES: 3 }).error.code).toBe('too-large');
    });
    it('survives random garbage without throwing', () => {
        const junk = ['{{{{', '\u0000\u0001', '---\n- - - -', '[[[[a]]', '<<<>>>', '"\\', 'a: [', "'''", '\uD800'];
        for (const ext of ['json', 'jsonl', 'yaml', 'toml', 'xml', 'csv', 'tsv']) for (const t of junk) expect(() => S.convert(ext, ext === 'json' ? 'yaml' : 'json', t)).not.toThrow();
    });
    it('does not pollute prototypes through keys', () => {
        const r = ok('json', 'yaml', '{"__proto__":{"x":1},"constructor":1}');
        expect(r.text).toContain('__proto__');
        expect({}.x).toBeUndefined();
    });
});

describe('the facade the text viewer calls', () => {
    it('lists targets for each structured extension and none for others', () => {
        expect(C.options('csv').map((o) => o.format)).toEqual(['json', 'jsonl', 'yaml', 'toml', 'xml', 'tsv']);
        expect(C.options('YML').map((o) => o.format)).toContain('json');
        expect(C.options('png')).toEqual([]);
        expect(C.options('exe')).toEqual([]);
    });
    it('runs and reports through the same answer shape', () => {
        expect(C.run('json', 'yaml', '{"a":1}')).toEqual({ ok: true, text: 'a: 1\n', ext: 'yaml', warnings: [] });
        expect(C.run('json', 'json', '{}').ok).toBe(false);
        expect(C.run('png', 'json', 'x').ok).toBe(false);
        expect(C.run('json', 'yaml', 5).ok).toBe(false);
    });
});

describe('property lists and the wider Convert menu', () => {
    const PLIST = '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict><key>Name</key><string>App &amp; Co</string><key>Count</key><integer>12345678901234567890</integer><key>Ratio</key><real>1.50</real><key>On</key><true/><key>When</key><date>2024-01-02T03:04:05Z</date><key>Items</key><array><string>a</string><string>b</string></array><key>Zed</key><dict><key>k</key><false/></dict><key>After</key><string>x</string></dict></plist>';

    it('plist converts to JSON with exact numbers and states the type loss', () => {
        const r = S.convert('plist', 'json', PLIST);
        expect(r.ok).toBe(true);
        expect(r.text).toContain('"Count": 12345678901234567890');
        expect(r.text).toContain('"Ratio": 1.50');
        expect(r.text).toContain('"Name": "App & Co"');
        expect(r.warnings.join(' ')).toMatch(/dates and data become text/);
        expect(JSON.parse(S.convert('plist', 'json', PLIST).text.replace('12345678901234567890', '1')).Items).toEqual(['a', 'b']);
    });

    it('plist has targets but is never a target', () => {
        expect(S.targetsFor('plist').map((t) => t.format)).toContain('yaml');
        expect(S.targetsFor('json').map((t) => t.format)).not.toContain('plist');
    });

    it('rejects broken, hostile and non-plist input', () => {
        expect(S.convert('plist', 'json', '<plist><dict><key>a</key></dict></plist>').ok).toBe(false);
        expect(S.convert('plist', 'json', '<plist><dict><string>a</string><string>b</string></dict></plist>').ok).toBe(false);
        expect(S.convert('plist', 'json', '<plist><integer>abc</integer></plist>').error.message).toMatch(/not a number/);
        expect(S.convert('plist', 'json', '<plist><real>nan</real></plist>').ok).toBe(false);
        expect(S.convert('plist', 'json', '<html><body/></html>').error.message).toMatch(/not a property list/);
        expect(S.convert('plist', 'json', '<!DOCTYPE plist [<!ENTITY x "y">]><plist><string>&x;</string></plist>').ok).toBe(false);
        expect(S.convert('plist', 'json', '<plist>' + '<array>'.repeat(150) + '</array>'.repeat(150) + '</plist>').ok).toBe(false);
        expect(S.convert('plist', 'json', '').ok).toBe(false);
    });

    it('json to yaml to toml to json round trips an object and says what TOML reorders', () => {
        const src = '{"title":"t","server":{"host":"h","port":80},"debug":true}';
        const yaml = S.convert('json', 'yaml', src);
        expect(yaml.ok).toBe(true);
        const toml = S.convert('yaml', 'toml', yaml.text);
        expect(toml.ok).toBe(true);
        expect(toml.warnings.join(' ')).toMatch(/order of some keys changes/);
        const back = S.convert('toml', 'json', toml.text);
        expect(JSON.parse(back.text)).toEqual(JSON.parse(src));
    });

    it('states comment loss for YAML and TOML', () => {
        expect(S.convert('yaml', 'json', '# top\na: 1 # side\n').warnings).toContain('Comments are not kept.');
        expect(S.convert('toml', 'json', '# top\na = 1\n').warnings).toContain('Comments are not kept.');
    });

    it('the menu offers conversion for the tree and text types', () => {
        for (const ext of ['json', 'yaml', 'yml', 'toml', 'xml', 'plist']) expect(C.DATA_MENU_EXTENSIONS).toContain(ext);
    });
});
