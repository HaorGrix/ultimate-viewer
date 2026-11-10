import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const F = require('../src/webview/engines/text/treeEditFormats.js');
const Parse = require('../src/webview/engines/text/treeParse.js');

const str = (value) => ({ type: 'string', value });
const num = (value) => ({ type: 'number', value });
const ok = (r) => { expect(r.error).toBeUndefined(); expect(r.ok).toBe(true); return r.text; };

const SAMPLES = {
    yaml: '# top\nname: demo   # trailing\nports:\n  - 80\n  - 443   # tls\ndb:\n  host: "localhost"\n  user: admin\n  note: |\n    hello\n    world\nitems:\n  - a: 1\n    b: two\n  - a: 3\n    b: four\nflag: true\n',
    toml: '# cfg\ntitle = "demo"   # t\n\n[server]\nhost = \'localhost\'\nport = 8080 # p\n\n[server.tls]\non = true\nciphers = ["a", "b"]\n\n[[job]]\nname = "a"\nlevel = 1\n\n[[job]]\nname = "b"\nlevel = 2\n',
    xml: '<?xml version="1.0"?>\n<!-- keep -->\n<root a="1" b=\'x\'>\n  <item id="1">one</item>\n  <item id="2">two</item>\n  <group>\n    <x>t &amp; u</x>\n    <y>v</y>\n  </group>\n</root>\n',
    plist: '<?xml version="1.0"?>\n<plist version="1.0">\n<dict>\n\t<key>Name</key>\n\t<string>App</string>\n\t<key>On</key>\n\t<true/>\n\t<key>List</key>\n\t<array>\n\t\t<string>a</string>\n\t\t<integer>2</integer>\n\t</array>\n\t<key>Cfg</key>\n\t<dict>\n\t\t<key>k</key>\n\t\t<string>v</string>\n\t\t<key>j</key>\n\t\t<real>1.5</real>\n\t</dict>\n</dict>\n</plist>\n',
    ini: '; top\ngname = x\n\n[a]\nk = 1\nj: "q"\n\n[b]\nz=2\ny = 3\n',
    env: '# env\nA=1\nB="x y" # c\nexport C=\'z\'\nD=plain\nE=5\n',
    properties: '# p\na=1\nb : two words\nc=long \\\n   value\nd=4\ne=5\n',
};

/** Scalar rows of a tree as [pathKey, value]. */
function leaves(kind, text) {
    const tree = Parse.parseTree(text, { kind, special: '' });
    expect(tree.problem).toBeNull();
    const out = [];
    const walk = (node) => {
        const children = node.c || [];
        if (children.length) children.forEach(walk);
        else if (node.t !== 'object' && node.t !== 'array') out.push([JSON.stringify(F.pathOf(kind, node)), node.v, node]);
    };
    walk(tree.root);
    return out;
}

describe('tree edit formats: every scalar row of a sample can be changed and deleted', () => {
    for (const [kind, text] of Object.entries(SAMPLES)) {
        it(kind + ': set each row to a marker, the tree shows it there and nothing else moves', () => {
            const before = leaves(kind, text);
            expect(before.length).toBeGreaterThan(4);
            for (const [key, , node] of before) {
                const info = F.rowInfo(kind, node);
                if (info.setTypes.length === 0) continue;
                const result = F.setValue(text, kind, JSON.parse(key), str('ZZZ'));
                if (!result.ok && /inline/.test(result.error)) continue;
                const after = leaves(kind, ok(result));
                expect(after.length).toBe(before.length);
                for (let k = 0; k < before.length; k++) {
                    expect(after[k][0]).toBe(before[k][0]);
                    expect(after[k][1]).toBe(before[k][0] === key ? 'ZZZ' : before[k][1]);
                }
            }
        });
        it(kind + ': delete each row, only that row goes', () => {
            const before = leaves(kind, text);
            for (const [key, value, node] of before) {
                if (!F.rowInfo(kind, node).canDelete) continue;
                const result = F.deleteEntry(text, kind, JSON.parse(key));
                if (!result.ok && /inline/.test(result.error)) continue;
                const after = leaves(kind, ok(result)).map((l) => l[1]);
                const expected = before.map((l) => l[1]);
                expected.splice(expected.indexOf(value), 1);
                expect(after.sort()).toEqual(expected.sort());
            }
        });
    }
});

describe('tree edit formats: layout, comments and order are kept', () => {
    it('yaml: only the value changes', () => {
        expect(ok(F.setValue(SAMPLES.yaml, 'yaml', ['name'], str('new name')))).toBe(SAMPLES.yaml.replace('name: demo ', 'name: new name '));
        expect(ok(F.setValue(SAMPLES.yaml, 'yaml', ['ports', 1], num('8443')))).toBe(SAMPLES.yaml.replace('- 443 ', '- 8443 '));
        expect(ok(F.setValue(SAMPLES.yaml, 'yaml', ['db', 'host'], str('h"x')))).toBe(SAMPLES.yaml.replace('"localhost"', '"h\\"x"'));
    });
    it('yaml: add and delete keep neighbours', () => {
        const added = ok(F.addEntry(SAMPLES.yaml, 'yaml', ['db'], 'port', num('5432')));
        expect(added).toBe(SAMPLES.yaml.replace('    world\n', '    world\n  port: 5432\n'));
        expect(ok(F.addEntry(SAMPLES.yaml, 'yaml', ['ports'], '', num('1')))).toBe(SAMPLES.yaml.replace('- 443   # tls\n', '- 443   # tls\n  - 1\n'));
        expect(ok(F.deleteEntry(SAMPLES.yaml, 'yaml', ['ports', 0]))).toBe(SAMPLES.yaml.replace('  - 80\n', ''));
        expect(ok(F.deleteEntry(SAMPLES.yaml, 'yaml', ['items', 0, 'a']))).toContain('  - b: two\n    a: 3'.replace('    a: 3', '  - a: 3'));
    });
    it('yaml: tells what is lost', () => {
        const block = F.setValue(SAMPLES.yaml, 'yaml', ['db', 'note'], str('one'));
        expect(block.warnings.join(' ')).toMatch(/block text/);
        const anchored = F.setValue('a: &x 1\nb: *x\n', 'yaml', ['a'], num('2'));
        expect(anchored.warnings.join(' ')).toMatch(/anchor &x/);
        expect(F.setValue('a: &x 1\nb: *x\n', 'yaml', ['b'], num('2')).ok).toBe(false);
        const emptied = F.deleteEntry('a:\n  b: 1\nc: 2\n', 'yaml', ['a', 'b']);
        expect(ok(emptied)).toBe('a: {}\nc: 2\n');
        expect(emptied.warnings.join(' ')).toMatch(/now empty/);
    });
    it('yaml: opens an empty inline collection and refuses a full one', () => {
        expect(ok(F.addEntry('a: {}\nb: 1\n', 'yaml', ['a'], 'k', str('v')))).toBe('a:\n  k: v\nb: 1\n');
        expect(ok(F.addEntry('a: []\n', 'yaml', ['a'], '', num('1')))).toBe('a:\n  - 1\n');
        expect(F.addEntry('a: {x: 1}\n', 'yaml', ['a'], 'k', str('v')).ok).toBe(false);
        expect(F.setValue('a: {x: 1}\n', 'yaml', ['a', 'x'], num('2')).ok).toBe(false);
    });
    it('yaml: documents with several parts are refused', () => {
        const r = F.setValue('a: 1\n---\nb: 2\n', 'yaml', [0, 'a'], num('3'));
        expect(r.ok).toBe(false);
    });
    it('toml: values, tables, arrays of tables and inline items', () => {
        const T = SAMPLES.toml;
        expect(ok(F.setValue(T, 'toml', ['title'], str('new')))).toBe(T.replace('"demo"', '"new"'));
        expect(ok(F.setValue(T, 'toml', ['server', 'host'], str('h')))).toBe(T.replace("'localhost'", "'h'"));
        expect(ok(F.setValue(T, 'toml', ['job', 1, 'level'], num('9')))).toBe(T.replace('level = 2', 'level = 9'));
        expect(ok(F.addEntry(T, 'toml', ['server'], 'k', { type: 'boolean', value: 'true' }))).toBe(T.replace('port = 8080 # p\n', 'port = 8080 # p\nk = true\n'));
        expect(ok(F.addEntry(T, 'toml', ['server', 'tls'], 'ciphers2', { type: 'array' }))).toContain('ciphers2 = []');
        expect(ok(F.addEntry(T, 'toml', ['server', 'tls', 'ciphers'], '', str('c')))).toContain('ciphers = ["a", "b", "c"]');
        expect(ok(F.addEntry(T, 'toml', ['server'], 'sub', { type: 'object' }))).toContain('[server.sub]');
        expect(ok(F.addEntry(T, 'toml', ['job'], '', { type: 'object' }))).toMatch(/level = 2\n\n\[\[job\]\]\n$/);
        expect(ok(F.deleteEntry(T, 'toml', ['job', 0]))).not.toContain('name = "a"');
        expect(ok(F.deleteEntry(T, 'toml', ['server']))).not.toContain('tls');
    });
    it('xml: only the edited node changes, everything else is byte for byte', () => {
        const X = SAMPLES.xml;
        expect(ok(F.setValue(X, 'xml', [0], str('9 "q" <')))).toBe(X.replace('a="1"', 'a="9 &quot;q&quot; &lt;"'));
        expect(ok(F.setValue(X, 'xml', [1], str("it's")))).toBe(X.replace("b='x'", "b='it&apos;s'"));
        expect(ok(F.setValue(X, 'xml', [4, 0], str('N & M')))).toBe(X.replace('<x>t &amp; u</x>', '<x>N &amp; M</x>'));
        expect(ok(F.addEntry(X, 'xml', [], 'c', { type: 'attribute', value: 'v' }))).toBe(X.replace("b='x'>", 'b=\'x\' c="v">'));
        expect(ok(F.addEntry(X, 'xml', [4], 'z', { type: 'element', value: 'q' }))).toBe(X.replace('<y>v</y>\n', '<y>v</y>\n    <z>q</z>\n'));
        expect(ok(F.deleteEntry(X, 'xml', [0]))).toBe(X.replace(' a="1"', ''));
        expect(ok(F.deleteEntry(X, 'xml', [2]))).toBe(X.replace('  <item id="1">one</item>\n', ''));
    });
    it('xml: elements with the same name are told apart by position', () => {
        const X = '<r><i>a</i><i>b</i><i>c</i></r>';
        expect(ok(F.setValue(X, 'xml', [1], str('B')))).toBe('<r><i>a</i><i>B</i><i>c</i></r>');
        expect(ok(F.deleteEntry(X, 'xml', [0]))).toBe('<r><i>b</i><i>c</i></r>');
    });
    it('xml: cdata, self closing and empty elements', () => {
        expect(ok(F.setValue('<r><![CDATA[raw]]></r>', 'xml', [], str('new')))).toBe('<r><![CDATA[new]]></r>');
        expect(F.setValue('<r><![CDATA[raw]]></r>', 'xml', [], str('a]]>b')).ok).toBe(false);
        expect(ok(F.addEntry('<r/>', 'xml', [], 'k', { type: 'element', value: '' }))).toBe('<r><k/></r>');
        expect(ok(F.addEntry('<r />', 'xml', [], 'k', { type: 'text', value: 'hi' }))).toBe('<r>hi</r>');
        expect(ok(F.setValue('<r><e></e></r>', 'xml', [0], str('v')))).toBe('<r><e>v</e></r>');
    });
    it('xml: refuses bad names and characters', () => {
        expect(F.addEntry('<r/>', 'xml', [], '1bad', { type: 'element', value: '' }).ok).toBe(false);
        expect(F.addEntry('<r a="1"/>', 'xml', [], 'a', { type: 'attribute', value: 'x' }).ok).toBe(false);
        expect(F.setValue('<r a="1"/>', 'xml', [0], str('bad\u0001')).ok).toBe(false);
        expect(F.deleteEntry('<r/>', 'xml', []).ok).toBe(false);
    });
    it('plist: typed values, dictionaries and arrays', () => {
        const P = SAMPLES.plist;
        expect(ok(F.setValue(P, 'plist', ['Name'], str('N&M')))).toBe(P.replace('<string>App</string>', '<string>N&amp;M</string>'));
        expect(ok(F.setValue(P, 'plist', ['On'], { type: 'boolean', value: 'false' }))).toBe(P.replace('<true/>', '<false/>'));
        expect(ok(F.setValue(P, 'plist', ['List', 1], num('2.5')))).toBe(P.replace('<integer>2</integer>', '<real>2.5</real>'));
        expect(ok(F.addEntry(P, 'plist', ['Cfg'], 'n', num('7')))).toContain('\t\t<key>n</key>\n\t\t<integer>7</integer>\n\t</dict>');
        expect(ok(F.addEntry(P, 'plist', ['List'], '', str('z')))).toContain('\t\t<string>z</string>\n\t</array>');
        expect(ok(F.deleteEntry(P, 'plist', ['On']))).not.toContain('<key>On</key>');
        expect(F.setValue(P.replace('<string>App</string>', '<data>AAEC</data>'), 'plist', ['Name'], str('x')).ok).toBe(false);
    });
    it('plist that is not a property list is edited as xml', () => {
        const text = '<root><a>1</a></root>';
        expect(F.effectiveKind('plist', text)).toBe('xml');
        expect(F.effectiveKind('plist', SAMPLES.plist)).toBe('plist');
    });
    it('ini: values, quotes, sections', () => {
        const I = SAMPLES.ini;
        expect(ok(F.setValue(I, 'ini', ['a', 'k'], str('9')))).toBe(I.replace('k = 1', 'k = 9'));
        expect(ok(F.setValue(I, 'ini', ['a', 'j'], str('w')))).toBe(I.replace('"q"', '"w"'));
        expect(ok(F.setValue(I, 'ini', ['gname'], str('y')))).toBe(I.replace('gname = x', 'gname = y'));
        expect(ok(F.addEntry(I, 'ini', ['b'], 'n', str('v')))).toBe(I.replace('y = 3\n', 'y = 3\nn = v\n'));
        expect(ok(F.addEntry(I, 'ini', [], 'sec', { type: 'object' }))).toBe(I + '\n[sec]\n');
        expect(ok(F.deleteEntry(I, 'ini', ['a', 'k']))).toBe(I.replace('k = 1\n', ''));
        const gone = F.deleteEntry(I, 'ini', ['a']);
        expect(ok(gone)).toBe('; top\ngname = x\n\n[b]\nz=2\ny = 3\n');
        expect(gone.warnings.join(' ')).toMatch(/section is removed/);
    });
    it('env: quotes and comments stay', () => {
        const E = SAMPLES.env;
        expect(ok(F.setValue(E, 'env', ['B'], str('q"r')))).toBe(E.replace('"x y"', '"q\\"r"'));
        expect(ok(F.setValue(E, 'env', ['D'], str('has space')))).toBe(E.replace('D=plain', 'D="has space"'));
        const single = F.setValue(E, 'env', ['C'], str("it's"));
        expect(ok(single)).toBe(E.replace("'z'", '"it\'s"'));
        expect(single.warnings.join(' ')).toMatch(/single quote/);
        expect(ok(F.addEntry(E, 'env', [], 'NEW_KEY', str('v')))).toBe(E + 'NEW_KEY=v\n');
        expect(ok(F.deleteEntry(E, 'env', ['A']))).toBe(E.replace('A=1\n', ''));
        expect(F.addEntry(E, 'env', [], '1bad', str('v')).ok).toBe(false);
    });
    it('properties: continuation lines, escapes', () => {
        const P = SAMPLES.properties;
        expect(ok(F.setValue(P, 'properties', ['c'], str('short')))).toBe(P.replace('long \\\n   value', 'short'));
        expect(ok(F.setValue(P, 'properties', ['a'], str('x\ny')))).toBe(P.replace('a=1', 'a=x\\ny'));
        expect(ok(F.deleteEntry(P, 'properties', ['c']))).toBe(P.replace('c=long \\\n   value\n', ''));
        expect(ok(F.addEntry(P, 'properties', [], 'e.f', str('v')))).toBe(P + 'e.f=v\n');
        expect(F.addEntry(P, 'properties', [], 'bad key', str('v')).ok).toBe(false);
        expect(F.setValue(P, 'properties', ['a'], str('\u00e9')).warnings.join(' ')).toMatch(/ASCII/);
    });
    it('json files still go through the json editor', () => {
        expect(ok(F.setValue('{\n  // c\n  "a": 1\n}\n', 'jsonc', ['a'], num('2')))).toBe('{\n  // c\n  "a": 2\n}\n');
    });
});

describe('tree edit formats: hostile input', () => {
    it('refuses a file that already has a problem', () => {
        for (const [kind, text] of [['yaml', 'a: [1\n'], ['toml', 'a = \n'], ['xml', '<a><b></a>'], ['ini', '[unclosed\n'], ['plist', '<plist><dict><key>a</key></dict></plist>']]) {
            const r = F.setValue(text, kind, ['a'], str('x'));
            expect(r.ok, kind).toBe(false);
            expect(r.error).toMatch(/problem|invalid/);
        }
    });
    it('keys named like object internals are only text', () => {
        const before = Object.getOwnPropertyNames(Object.prototype).join();
        for (const key of ['__proto__', 'constructor', 'prototype', 'toString']) {
            expect(ok(F.addEntry('a: 1\n', 'yaml', [], key, num('2')))).toContain(key + ': 2');
            expect(ok(F.setValue(key + ': 1\nz: 1\n', 'yaml', [key], num('5')))).toBe(key + ': 5\nz: 1\n');
            expect(ok(F.addEntry('a = 1\n', 'toml', [], key, num('2')))).toContain(key + ' = 2');
            expect(ok(F.deleteEntry(key + ' = 1\nz = 2\n', 'toml', [key]))).toBe('z = 2\n');
            expect(ok(F.addEntry('<r/>', 'xml', [], key, { type: 'element', value: 'v' }))).toBe('<r><' + key + '>v</' + key + '></r>');
            expect(ok(F.addEntry('A=1\n', 'env', [], key, str('v')))).toContain(key + '=v');
            expect(ok(F.addEntry('[s]\na=1\n', 'ini', [], key, { type: 'object' }))).toContain('[' + key + ']');
            expect(ok(F.addEntry('<plist><dict><key>a</key><string>b</string></dict></plist>', 'plist', [], key, str('v')))).toContain('<key>' + key + '</key>');
        }
        expect(Object.getOwnPropertyNames(Object.prototype).join()).toBe(before);
        expect({}.polluted).toBeUndefined();
    });
    it('duplicate keys are refused instead of guessing', () => {
        expect(F.setValue('a: 1\na: 2\n', 'yaml', ['a'], num('3')).ok).toBe(false);
        expect(F.setValue('A=1\nA=2\n', 'env', ['A'], str('3')).ok).toBe(false);
        expect(F.setValue('[s]\nk=1\nk=2\n', 'ini', ['s', 'k'], str('3')).ok).toBe(false);
        expect(F.addEntry('a: 1\n', 'yaml', [], 'a', num('2')).ok).toBe(false);
        expect(F.addEntry('<r a="1"/>', 'xml', [], 'a', { type: 'attribute', value: '2' }).ok).toBe(false);
    });
    it('deep nesting is refused or handled without a crash', () => {
        let yaml = '';
        for (let k = 0; k < 400; k++) yaml += ' '.repeat(k) + 'k' + k + ':\n';
        yaml += ' '.repeat(400) + 'leaf: 1\n';
        const r = F.setValue(yaml, 'yaml', ['k0'], str('x'));
        expect(typeof r.ok).toBe('boolean');
        const xml = '<a>'.repeat(5000) + 'x' + '</a>'.repeat(5000);
        const rx = F.setValue(xml, 'xml', [0], str('y'));
        expect(typeof rx.ok).toBe('boolean');
    });
    it('a huge file is refused, a large one is edited quickly', () => {
        expect(F.setValue('a=' + 'x'.repeat(3100000) + '\n', 'env', ['a'], str('y')).error).toMatch(/too large/);
        let env = '';
        for (let k = 0; k < 60000; k++) env += 'KEY_' + k + '=value_' + k + '\n';
        const started = Date.now();
        const r = F.setValue(env, 'env', ['KEY_59999'], str('z'));
        expect(r.ok).toBe(true);
        expect(r.text.endsWith('KEY_59999=z\n')).toBe(true);
        expect(Date.now() - started).toBeLessThan(5000);
    });
    it('truncated and malformed text never throws', () => {
        const cuts = [];
        for (const [kind, text] of Object.entries(SAMPLES)) for (let n = 0; n < text.length; n += 7) cuts.push([kind, text.slice(0, n)]);
        for (const [kind, text] of cuts) {
            expect(() => F.setValue(text, kind, ['a'], str('x'))).not.toThrow();
            expect(() => F.addEntry(text, kind, [], 'k', str('x'))).not.toThrow();
            expect(() => F.deleteEntry(text, kind, ['a'])).not.toThrow();
        }
    });
    it('bad paths and values are refused with a message', () => {
        for (const path of [null, 'a', [{}], [-1], [1.5], new Array(100).fill('a')]) {
            for (const kind of ['yaml', 'toml', 'xml', 'plist', 'ini', 'env', 'properties']) {
                const r = F.setValue(SAMPLES[kind], kind, path, str('x'));
                expect(r.ok, kind + JSON.stringify(path)).toBe(false);
                expect(typeof r.error).toBe('string');
            }
        }
        expect(F.setValue(SAMPLES.yaml, 'yaml', ['ports', 0], num('abc')).ok).toBe(false);
        expect(F.setValue(SAMPLES.toml, 'toml', ['title'], { type: 'datetime', value: 'tomorrow' }).ok).toBe(false);
    });
});

describe('tree readers for .env and .properties, and which files get a tree', () => {
    const read = (kind, text) => Parse.parseTree(text, { kind, special: '' });
    const flat = (tree) => Object.fromEntries(tree.root.c.map((n) => [n.k, n.v]));
    it('reads .env quotes, escapes and comments', () => {
        const tree = read('env', '# c\nA=1\nexport B="x\\ny" # note\nC=\'a b\'\nD=hello world # trailing\nE="two\nlines"\n');
        expect(tree.problem).toBeNull();
        expect(flat(tree)).toEqual({ A: '1', B: 'x\ny', C: 'a b', D: 'hello world', E: 'two\nlines' });
    });
    it('reports an unclosed .env quote', () => {
        const tree = read('env', 'A=1\nB="never closed\n');
        expect(tree.problem.message).toMatch(/quote/);
    });
    it('reads .properties separators, escapes and continuation lines', () => {
        const tree = read('properties', '# c\n! c\na=1\nb : two words\nc value\nd=long \\\n   text\ne=tab\\there\\u0041\n');
        expect(flat(tree)).toEqual({ a: '1', b: 'two words', c: 'value', d: 'long text', e: 'tab\thereA' });
    });
    it('gives the XML based and data types a tree', () => {
        for (const ext of ['xsd', 'xsl', 'xslt', 'rdf', 'owl', 'xliff', 'resx', 'opml', 'wsdl', 'bpmn']) expect(Parse.kindFor('a.' + ext, ext), ext).toEqual({ kind: 'xml', special: '' });
        expect(Parse.kindFor('.env', 'env')).toEqual({ kind: 'env', special: '' });
        expect(Parse.kindFor('a.properties', 'properties')).toEqual({ kind: 'properties', special: '' });
        expect(Parse.kindFor('a.har', 'har')).toEqual({ kind: 'json', special: '' });
        for (const kind of ['yaml', 'toml', 'xml', 'plist', 'ini', 'env', 'properties']) expect(F.supports(kind)).toBe(true);
        expect(F.supports('jsonl')).toBe(false);
    });
});
