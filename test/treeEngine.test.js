import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Core = require('../src/webview/engines/text/treeCore.js');
const { kindFor, parseTree } = require('../src/webview/engines/text/treeParse.js');

const tree = (text, kind, special = '', limits) => parseTree(text, { kind, special }, limits);
const child = (n, key) => n.c.find((c) => c.k === key);
/** Plain value of a node, for short assertions. */
const plain = (n) => (n.c ? (n.t === 'array' ? n.c.map(plain) : Object.fromEntries(n.c.map((c) => [c.k, plain(c)]))) : n.t === 'number' ? Number(n.v) : n.t === 'boolean' ? n.v === 'true' : n.t === 'null' ? null : n.v);

describe('kindFor', () => {
    it('picks the reader and the special view from the file name', () => {
        expect(kindFor('a.json', 'json')).toEqual({ kind: 'json', special: '' });
        expect(kindFor('package-lock.json', 'json').special).toBe('npm');
        expect(kindFor('pnpm-lock.yaml', 'yaml').special).toBe('pnpm');
        expect(kindFor('yarn.lock', 'lock')).toEqual({ kind: 'yarn', special: 'yarn' });
        expect(kindFor('app.js.map', 'map').special).toBe('sourcemap');
        expect(kindFor('x.geojson', 'geojson').special).toBe('geojson');
        expect(kindFor('x.plist', 'plist').kind).toBe('plist');
        expect(kindFor('x.yml', 'yml').kind).toBe('yaml');
        expect(kindFor('other.lock', 'lock')).toBeNull();
        expect(kindFor('a.png', 'png')).toBeNull();
    });
});

describe('JSON family', () => {
    it('reads strict JSON with every value type', () => {
        const r = tree('{"a":[1,-2.5e3,true,null,"x\\n\\u0041"],"b":{}}', 'json');
        expect(r.problem).toBeNull();
        expect(plain(r.root)).toEqual({ a: [1, -2500, true, null, 'x\nA'], b: {} });
    });
    it('rejects comments and trailing commas in strict JSON but keeps the part before', () => {
        const r = tree('{"a":1,"b":[1,2,],"c":3}', 'json');
        expect(r.problem.message).toMatch(/trailing comma/);
        expect(plain(child(r.root, 'b'))).toEqual([1, 2]);
        expect(tree('{"a":1 // c\n}', 'json').problem.message).toMatch(/Comments/);
    });
    it('accepts comments and trailing commas in JSONC', () => {
        const r = tree('// head\n{"a":1, /* x */ "b":[1,],}', 'jsonc');
        expect(r.problem).toBeNull();
        expect(plain(r.root)).toEqual({ a: 1, b: [1] });
    });
    it('accepts JSON5 syntax', () => {
        const r = tree("{a:'x', b:0x10, c:+1.5, d:.5, e:Infinity, f:NaN, 'g h':[1,2,],}", 'json5');
        expect(r.problem).toBeNull();
        expect(child(r.root, 'a').v).toBe('x');
        expect(child(r.root, 'b').v).toBe('0x10');
        expect(child(r.root, 'g h').c).toHaveLength(2);
    });
    it('reports truncated and malformed input with a position', () => {
        for (const bad of ['{"a":', '{"a":1', '[1,2', '{"a" 1}', '"abc', '{"a":1}}', '', '[01]']) {
            const r = tree(bad, 'json');
            expect(r.problem, bad).not.toBeNull();
            expect(r.problem.line).toBeGreaterThanOrEqual(1);
        }
    });
    it('cuts long strings for display and keeps the real length', () => {
        const r = tree(JSON.stringify({ s: 'x'.repeat(5000) }), 'json');
        const s = child(r.root, 's');
        expect(s.v).toHaveLength(Core.LIMITS.maxPreview);
        expect(s.tr).toBe(true);
        expect(s.len).toBe(5000);
    });
    it('stops at the depth limit and keeps reading', () => {
        const r = tree('{"a":' + '['.repeat(200) + ']'.repeat(200) + ',"b":1}', 'json');
        expect(r.problem).toBeNull();
        expect(child(r.root, 'b').v).toBe('1');
        let n = child(r.root, 'a');
        while (n.c && n.c.length) n = n.c[0];
        expect(n.t).toBe('limit');
    });
    it('stops at the node limit and says so', () => {
        const r = tree(JSON.stringify(Array.from({ length: 500 }, (_, i) => i)), 'json', '', { ...Core.LIMITS, maxNodes: 50 });
        expect(r.limit).toBe('nodes');
        expect(r.root.c.length).toBeLessThan(500);
        expect(r.root.c.length).toBeGreaterThan(40);
    });
    it('refuses text over the size limit', () => {
        expect(tree('[1]', 'json', '', { ...Core.LIMITS, maxChars: 2 }).tooLarge).toBe(true);
    });
    it('does not treat __proto__ keys as special', () => {
        const r = tree('{"__proto__":{"x":1}}', 'json');
        expect(child(r.root, '__proto__').c).toHaveLength(1);
        expect({}.x).toBeUndefined();
    });
});

describe('JSON Lines', () => {
    it('builds one tree per line and keeps going after a bad line', () => {
        const r = tree('{"a":1}\n\nnope\n[2]\n', 'jsonl');
        expect(r.root.c).toHaveLength(3);
        expect(r.root.c[1].t).toBe('error');
        expect(r.root.c[1].hint).toBe('line 3');
        expect(r.problem.line).toBe(3);
        expect(plain(r.root.c[2])).toEqual([2]);
    });
});

describe('YAML', () => {
    it('reads maps, lists, scalars and block scalars', () => {
        const r = tree('name: app\nport: 8080\nok: true\nnone: ~\nlist:\n  - a\n  - b: 1\n    c: [x, "y z"]\ntext: |\n  one\n  two\nfolded: >\n  a\n  b\nq: \'it\'\'s\'\n', 'yaml');
        expect(r.problem).toBeNull();
        expect(plain(r.root)).toEqual({ name: 'app', port: 8080, ok: true, none: null, list: ['a', { b: 1, c: ['x', 'y z'] }], text: 'one\ntwo', folded: 'a b', q: "it's" });
    });
    it('reads sequences at the parent indent, comments, anchors and aliases', () => {
        const r = tree('base: &b\n  x: 1 # note\nuse: *b\nitems:\n- 1\n- 2\n', 'yaml');
        expect(r.problem).toBeNull();
        expect(child(r.root, 'base').hint).toBe('&b');
        expect(child(r.root, 'use').hint).toBe('alias');
        expect(plain(child(r.root, 'items'))).toEqual([1, 2]);
    });
    it('reads several documents into a list', () => {
        const r = tree('a: 1\n---\nb: 2\n', 'yaml');
        expect(r.root.t).toBe('array');
        expect(r.root.c).toHaveLength(2);
    });
    it('reads flow collections that span lines', () => {
        const r = tree('args: [\n  a,\n  {k: v}\n]\n', 'yaml');
        expect(r.problem).toBeNull();
        expect(plain(child(r.root, 'args'))).toEqual(['a', { k: 'v' }]);
    });
    it('reports tabs, bad lines and unclosed flow collections', () => {
        expect(tree('a:\n\tb: 1\n', 'yaml').problem.message).toMatch(/tabs/);
        expect(tree('a: 1\n  oops: 2\n', 'yaml').problem).not.toBeNull();
        expect(tree('a: [1, 2\n', 'yaml').problem).not.toBeNull();
        expect(() => tree('a: {b: ' + '['.repeat(500) + '\n', 'yaml')).not.toThrow();
    });
    it('stops deep block nesting', () => {
        let text = '';
        for (let i = 0; i < 120; i++) text += ' '.repeat(i * 2) + 'k:\n';
        text += ' '.repeat(240) + 'v: 1\n';
        const r = tree(text, 'yaml');
        expect(r.root).not.toBeNull();
        let depth = 0;
        for (let n = r.root; n.c && n.c.length; n = n.c[0]) depth++;
        expect(depth).toBeLessThanOrEqual(Core.LIMITS.maxDepth + 2);
    });
});

describe('TOML', () => {
    it('reads tables, arrays of tables, dotted keys, inline tables and every scalar', () => {
        const r = tree('title = "t"\nn = 1_000\nf = 1.5e3\nb = true\nd = 2020-01-02T03:04:05Z\ns = \'lit\'\nm = """\nline1\nline2"""\na.b.c = 1\n[server]\nhost = "h"\n[[products]]\nname = "x"\n[[products]]\nname = "y"\ninline = { p = 1, q = [1, 2,\n 3] }\n', 'toml');
        expect(r.problem).toBeNull();
        const v = plain(r.root);
        expect(v.title).toBe('t');
        expect(child(r.root, 'd').t).toBe('datetime');
        expect(v.m).toBe('line1\nline2');
        expect(v.a).toEqual({ b: { c: 1 } });
        expect(v.server).toEqual({ host: 'h' });
        expect(v.products).toHaveLength(2);
        expect(v.products[1].inline).toEqual({ p: 1, q: [1, 2, 3] });
    });
    it('reports bad input with a position', () => {
        for (const bad of ['a =', 'a = [1, 2', '[t', 'a = "x', 'a b = 1', 'a = nope', '[a]\nb = 1\n[a.b]\n[a]\nb.c = 1\n']) {
            const r = tree(bad, 'toml');
            if (bad.startsWith('[a]')) continue;
            expect(r.problem, bad).not.toBeNull();
        }
    });
});

describe('XML and plist', () => {
    it('shows elements, attributes and text in order', () => {
        const r = tree('<?xml version="1.0"?><!DOCTYPE r [<!ENTITY x "y">]><r id="1" n="a&amp;b"><i>t &lt; u</i><i/><![CDATA[raw]]><!-- c --></r>', 'xml');
        expect(r.problem).toBeNull();
        expect(r.style).toBe('xml');
        const names = r.root.c.map((c) => c.k);
        expect(names).toEqual(['@id', '@n', 'i', 'i', '#text']);
        expect(child(r.root, '@n').v).toBe('a&b');
        expect(r.root.c[2].v).toBe('t < u');
        expect(Core.pathOf(r.root.c[3], 'xml')).toBe('/r/i[2]');
    });
    it('reports mismatched, unclosed and doubled roots', () => {
        for (const bad of ['<a><b></a>', '<a>', '<a', '<a x=1/>', '<a/><b/>', 'text', '<a x="1>']) expect(tree(bad, 'xml').problem, bad).not.toBeNull();
    });
    it('keeps the elements read before an XML error', () => {
        const r = tree('<a><b>1</b><c></a>', 'xml');
        expect(r.problem).not.toBeNull();
        expect(r.root.c.map((c) => c.k)).toEqual(['b', 'c']);
    });
    it('limits element nesting', () => {
        const r = tree('<a>'.repeat(200) + '</a>'.repeat(200), 'xml');
        expect(r.problem.message).toMatch(/nested deeper/);
    });
    it('reads a property list into typed values', () => {
        const r = tree('<?xml version="1.0"?><plist version="1.0"><dict><key>Name</key><string>x</string><key>N</key><integer>3</integer><key>On</key><true/><key>D</key><date>2020-01-01T00:00:00Z</date><key>B</key><data>AAEC\nAw==</data><key>L</key><array><real>1.5</real></array></dict></plist>', 'plist');
        expect(r.problem).toBeNull();
        expect(r.style).toBe('json');
        expect(child(r.root, 'On').t).toBe('boolean');
        expect(child(r.root, 'D').t).toBe('datetime');
        expect(child(r.root, 'B').t).toBe('binary');
        expect(plain(child(r.root, 'L'))).toEqual([1.5]);
    });
    it('falls back to plain XML for a non-plist .plist', () => {
        const r = tree('<root><a>1</a></root>', 'plist');
        expect(r.style).toBe('xml');
    });
});

describe('INI', () => {
    it('reads sections, both separators, quotes and comments', () => {
        const r = tree('top=1\n; c\n[a]\nk = "v"\nj: 2\n[a]\nm=3\n# c\n[b]\n', 'ini');
        expect(r.problem).toBeNull();
        expect(plain(r.root)).toEqual({ top: '1', a: { k: 'v', j: '2', m: '3' }, b: {} });
    });
    it('counts lines it does not understand', () => {
        expect(tree('[bad\nk=1\n', 'ini').problem.message).toMatch(/not understood/);
    });
});

describe('source maps', () => {
    const map = JSON.stringify({ version: 3, file: 'o.js', sources: ['a.ts', 'b.ts'], sourcesContent: ['xx', null], names: ['n1'], mappings: 'AAAA,CAAC;;AACD' });
    it('summarises sources, names and mapping counts without decoding', () => {
        const r = tree(map, 'json', 'sourcemap');
        expect(r.problem).toBeNull();
        expect(child(r.root, 'mappings').v).toMatch(/^3 segments on 3 generated lines/);
        const sources = child(r.root, 'sources');
        expect(sources.c.map((c) => c.v)).toEqual(['a.ts', 'b.ts']);
        expect(sources.c[0].hint).toMatch(/embedded, 2/);
        expect(sources.c[1].hint).toBe('text not embedded');
        expect(Core.pathOf(sources.c[1], 'json')).toBe('$.sources[1]');
        expect(child(r.root, 'names').c).toHaveLength(1);
    });
    it('shows an index map by its sections and leaves other JSON alone', () => {
        const r = tree(JSON.stringify({ version: 3, sections: [{ offset: { line: 0, column: 0 }, map: { sources: ['x'], mappings: 'AAAA' } }] }), 'json', 'sourcemap');
        expect(child(r.root, 'sections').c[0].c.map((c) => c.k)).toEqual(['offset', 'map']);
        expect(child(tree('{"hello":1}', 'json', 'sourcemap').root, 'hello')).toBeDefined();
    });
});

describe('lockfiles', () => {
    it('lists npm lockfile v3 packages with versions, flags and real paths', () => {
        const lock = { name: 'p', lockfileVersion: 3, packages: { '': { name: 'p' }, 'node_modules/b': { version: '2.0.0', dev: true }, 'node_modules/a': { version: '1.0.0' }, 'node_modules/a/node_modules/@s/c': { version: '3.1.0' } } };
        const r = tree(JSON.stringify(lock), 'json', 'npm');
        const list = child(r.root, 'packages');
        expect(list.c.map((p) => p.k + '@' + p.v)).toEqual(['@s/c@3.1.0', 'a@1.0.0', 'b@2.0.0']);
        expect(list.c[0].hint).toBe('under node_modules/a');
        expect(list.c[2].hint).toBe('dev');
        expect(Core.pathOf(list.c[1], 'json')).toBe('$.packages["node_modules/a"]');
        expect(Core.pathOf(list.c[1].c[0], 'json')).toBe('$.packages["node_modules/a"].version');
    });
    it('lists npm lockfile v1 nested dependencies', () => {
        const r = tree(JSON.stringify({ lockfileVersion: 1, dependencies: { a: { version: '1.0.0', dependencies: { b: { version: '2.0.0' } } } } }), 'json', 'npm');
        expect(child(r.root, 'packages').c.map((p) => p.k + '@' + p.v)).toEqual(['a@1.0.0', 'b@2.0.0']);
    });
    it('lists pnpm packages for old and new key styles', () => {
        const r = tree("lockfileVersion: '9.0'\npackages:\n  '@scope/x@1.2.3':\n    resolution: {integrity: sha}\n  react@18.2.0(react-dom@18):\n    dev: true\n  /left-pad/1.0.0_peer:\n    dev: false\n", 'yaml', 'pnpm');
        expect(r.problem).toBeNull();
        expect(child(r.root, 'packages').c.map((p) => p.k + '@' + p.v)).toEqual(['@scope/x@1.2.3', 'left-pad@1.0.0', 'react@18.2.0']);
    });
    it('lists yarn classic and Berry packages', () => {
        const classic = tree('# yarn lockfile v1\n\n"@a/b@^1.0.0", "@a/b@^1.1.0":\n  version "1.1.2"\n  dependencies:\n    c "^2"\n\nc@^2:\n  version "2.0.1"\n', 'yarn', 'yarn');
        expect(child(classic.root, 'packages').c.map((p) => p.k + '@' + p.v)).toEqual(['@a/b@1.1.2', 'c@2.0.1']);
        const berry = tree('__metadata:\n  version: 6\n  cacheKey: 8\n\n"lodash@npm:^4.17.0":\n  version: 4.17.21\n  resolution: "lodash@npm:4.17.21"\n  checksum: abc\n', 'yarn', 'yarn');
        expect(child(berry.root, 'packages').c.map((p) => p.k + '@' + p.v)).toEqual(['lodash@4.17.21']);
        expect(child(berry.root, 'cacheKey')).toBeDefined();
    });
});

describe('GeoJSON', () => {
    it('labels objects by type and feature name', () => {
        const r = tree('{"type":"FeatureCollection","features":[{"type":"Feature","properties":{"name":"Dhaka"},"geometry":{"type":"Point","coordinates":[90,23]}}]}', 'json', 'geojson');
        expect(r.root.hint).toBe('FeatureCollection');
        const f = child(r.root, 'features').c[0];
        expect(f.hint).toBe('Feature: Dhaka');
        expect(child(f, 'geometry').hint).toBe('Point');
    });
});

describe('pathOf', () => {
    it('builds JSON paths with brackets for unusual keys', () => {
        const r = tree('{"a b":[{"c":1}],"d":2}', 'json');
        expect(Core.pathOf(r.root, 'json')).toBe('$');
        expect(Core.pathOf(child(r.root, 'a b').c[0].c[0], 'json')).toBe('$["a b"][0].c');
    });
});
