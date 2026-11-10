import { describe, expect, it, beforeAll } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const C = require('../../src/webview/engines/convert/codeConvert.js');
const Json = require('../../src/webview/engines/convert/codeJson.js');
const Render = require('../../src/webview/engines/convert/codeRender.js');
const enc = (s) => new TextEncoder().encode(s);
const dec = (b) => new TextDecoder().decode(b);
const text = async (ext, format, input) => { const r = await C.convert(ext, format, enc(input)); if (!r.ok) throw new Error(r.error.message); return dec(r.data); };
const formats = (ext, bytes) => C.targetsFor(ext, bytes).map((t) => t.format);

beforeAll(() => { globalThis.hljs = require('../../src/webview/libs/highlight.min.js'); });

describe('what is offered', () => {
    it('offers listings for code types and nothing for types owned by other groups', () => {
        expect(formats('go')).toContain('html');
        expect(formats('go')).toContain('md-code');
        expect(formats('go')).toContain('text-utf16le-crlf');
        expect(formats('json')).toEqual(['json-pretty', 'json-min']);
        for (const ext of ['yaml', 'xml', 'md', 'txt', 'csv', 'exe']) expect(formats(ext)).toEqual([]);
    });
    it('does not repeat the encoding items the pack converter already offers', () => {
        expect(formats('py').some((f) => f.startsWith('text-'))).toBe(false);
        expect(formats('ts').some((f) => f.startsWith('text-'))).toBe(false);
        expect(formats('rs').some((f) => f.startsWith('text-'))).toBe(true);
    });
    it('offers the other OpenAPI format by content', () => {
        expect(formats('openapi', enc('{"openapi":"3.0.0"}'))).toContain('yaml');
        expect(formats('openapi', enc('{"openapi":"3.0.0"}'))).not.toContain('json');
        expect(formats('swagger', enc('swagger: "2.0"'))).toContain('json');
    });
    it('refuses wrong targets, empty and binary files without throwing', async () => {
        expect((await C.convert('go', 'csv', enc('x'))).ok).toBe(false);
        expect((await C.convert('go', 'html', new Uint8Array(0))).error.message).toMatch(/empty/);
        expect((await C.convert('go', 'html', new Uint8Array([0, 1, 2, 0, 0, 255]))).ok).toBe(false);
    });
});

describe('HTML listing', () => {
    it('is a standalone page with colours and a no-script policy', async () => {
        const html = await text('go', 'html', 'package main\n// note\nfunc main() {}\n');
        expect(html).toMatch(/^<!DOCTYPE html>/);
        expect(html).toContain("default-src 'none'");
        expect(html).toContain('prefers-color-scheme:dark');
        expect(html).toContain('hljs-keyword');
        expect(html).not.toMatch(/<script/i);
    });
    it('keeps hostile source inert', async () => {
        for (const ext of ['go', 'html'.replace('html', 'hbs'), 'erb']) {
            const html = await text(ext, 'html', '</code></pre><script>alert(1)</script><img src=x onerror=alert(1)>{{x}}');
            expect(html).not.toMatch(/<script/i);
            expect(html).not.toMatch(/<img/i);
            expect(html).toContain('&lt;');
        }
    });
    it('shows plain code, with a note, above 2 MB or without the colour library', async () => {
        const big = 'a'.repeat(2 * 1024 * 1024 + 10);
        const r = await C.convert('go', 'html', enc(big));
        expect(r.ok).toBe(true);
        expect(r.warnings.join(' ')).toMatch(/over 2 MB/);
        const saved = globalThis.hljs;
        globalThis.hljs = undefined;
        const r2 = await C.convert('go', 'html', enc('func x() {}'));
        globalThis.hljs = saved;
        expect(r2.warnings.join(' ')).toMatch(/not available/);
    });
});

describe('Markdown listing', () => {
    it('uses a fence longer than any backtick run in the source', async () => {
        const src = 'x = ```` y ```\n';
        const md = await text('rb', 'md-code', src);
        expect(md.startsWith('`````ruby\n')).toBe(true);
        expect(md.trimEnd().endsWith('\n`````')).toBe(true);
        expect(md).toContain(src);
    });
    it('writes plain fences for plain text types', async () => {
        expect(await text('lock', 'md-code', 'a\n')).toBe('```\na\n```\n');
    });
});

describe('text encodings', () => {
    it('re-encodes a type the pack converter does not cover', async () => {
        const r = await C.convert('rs', 'text-utf16le-crlf', enc('a\nb\n'));
        expect(r.ok).toBe(true);
        expect(Array.from(r.data.subarray(0, 2))).toEqual([0xff, 0xfe]);
        expect(r.ext).toBe('txt');
    });
});

describe('JSON family', () => {
    it('turns JSON5 into strict JSON and names the lost comments', async () => {
        const r = await C.convert('json5', 'json-pretty', enc("// first\n{a: 1, 'b': [0x10, .5, +2,], /* mid */ c: 'it\\'s',}"));
        expect(r.ok).toBe(true);
        expect(JSON.parse(dec(r.data))).toEqual({ a: 1, b: [16, 0.5, 2], c: "it's" });
        expect(r.warnings.join(' ')).toMatch(/2 comment.*line 1 "\/\/ first".*line 2 "\/\* mid \*\/"/);
    });
    it('reads JSONC and minifies, keeping long numbers exactly', async () => {
        const out = await text('jsonc', 'json-min', '{ // c\n "n": 12345678901234567890.50, "a": [1, 2,], }');
        expect(out).toBe('{"n":12345678901234567890.50,"a":[1,2]}');
    });
    it('round-trips JSON through pretty and minified output', async () => {
        const src = '{"a":[1,2,{"b":null}],"c":"\\u00e9\\n","d":{}}';
        const pretty = await text('json', 'json-pretty', src);
        expect(JSON.parse(pretty)).toEqual(JSON.parse(src));
        expect(await text('json', 'json-min', pretty)).toBe(src.replace('\\u00e9', 'é'));
    });
    it('keeps a __proto__ key as data', async () => {
        const out = await text('json', 'json-min', '{"__proto__":{"x":1}}');
        expect(out).toBe('{"__proto__":{"x":1}}');
        expect({}.x).toBeUndefined();
    });
    it('refuses malformed input with a line number, and Infinity', async () => {
        for (const bad of ['{"a":', '{"a" 1}', '[1,2', '{"a":1} x', '"abc', '{"a":01}']) {
            const r = await C.convert('json', 'json-min', enc(bad));
            expect(r.ok, bad).toBe(false);
            expect(r.error.message).toMatch(/line \d+|ends before/);
        }
        const r = await C.convert('json5', 'json-min', enc('{a: Infinity}'));
        expect(r.error.message).toMatch(/Infinity/);
    });
    it('caps nesting depth', async () => {
        const r = await C.convert('json', 'json-min', enc('['.repeat(5000) + ']'.repeat(5000)));
        expect(r.ok).toBe(false);
        expect(r.error.code).toBe('too-deep');
    });
    it('strict JSON parser accepts what JSON.parse accepts and rejects trailing commas', () => {
        expect(() => Json.parse('[1,]', 'json')).toThrow();
        expect(Json.stringify(Json.parse('[1,]', 'jsonc').value, false)).toBe('[1]');
    });
});

describe('OpenAPI', () => {
    it('converts YAML to JSON and back', async () => {
        const yaml = 'openapi: 3.0.0\ninfo:\n  title: T\n  version: "1"\npaths: {}\n';
        const json = await text('openapi', 'json', yaml);
        expect(JSON.parse(json).info.title).toBe('T');
        const back = await text('openapi', 'yaml', json);
        expect(back).toContain('title: T');
    });
    it('warns when the file is not an OpenAPI document and refuses broken YAML', async () => {
        const r = await C.convert('swagger', 'json', enc('a: 1\n'));
        expect(r.warnings.join(' ')).toMatch(/no "openapi" or "swagger"/);
        expect((await C.convert('swagger', 'json', enc('a: [1, 2\n  b: }'))).ok).toBe(false);
    });
});

describe('XML summaries', () => {
    it('lists OPML outlines with their depth and parent', async () => {
        const out = await text('opml', 'csv', '<opml><body><outline text="A"><outline text="B" xmlUrl="http://u"/></outline></body></opml>');
        expect(out).toBe('index,depth,parent,text,type,xml_url,html_url\n1,0,,A,,,\n2,1,A,B,,http://u,\n');
    });
    it('lists RSS and Atom items and neutralises formulas', async () => {
        const rss = await text('rss', 'json', '<rss><channel><title>skip</title><item><title>=1+1</title><link>http://x</link><category>a</category><category>b</category></item></channel></rss>');
        expect(JSON.parse(rss)[0]).toMatchObject({ title: '=1+1', link: 'http://x', categories: 'a; b' });
        const atom = await text('atom', 'csv', '<feed><entry><title>=cmd</title><link href="http://y"/><author><name>N</name></author><updated>2020</updated></entry></feed>');
        expect(atom).toContain("'=cmd,http://y");
        expect(atom).toContain(',N,');
    });
    it('lists XLIFF 1.2 and 2.0 units', async () => {
        const a = JSON.parse(await text('xliff', 'json', '<xliff><file original="f"><body><trans-unit id="1"><source>Hi <g>x</g></source><target state="final">Salaam</target><note>n</note></trans-unit></body></file></xliff>'));
        expect(a[0]).toMatchObject({ file: 'f', id: '1', source: 'Hi x', target: 'Salaam', state: 'final', notes: 'n' });
        const b = JSON.parse(await text('xliff', 'json', '<xliff version="2.0"><file id="f"><unit id="u"><segment state="initial"><source>S</source><target>T</target></segment></unit></file></xliff>'));
        expect(b[0]).toMatchObject({ id: 'u', source: 'S', target: 'T', state: 'initial' });
    });
    it('lists RESX entries and hides binary data', async () => {
        const out = JSON.parse(await text('resx', 'json', '<root><data name="A"><value>v</value><comment>c</comment></data><data name="B" mimetype="application/x-x"><value>' + 'Z'.repeat(300) + '</value></data></root>'));
        expect(out[0]).toMatchObject({ name: 'A', value: 'v', comment: 'c' });
        expect(out[1].value).toMatch(/binary data/);
    });
    it('lists XSD declarations', async () => {
        const out = await text('xsd', 'csv', '<xs:schema xmlns:xs="x"><xs:element name="a" type="xs:string" maxOccurs="2"/><xs:complexType name="T"><xs:attribute name="id"/></xs:complexType></xs:schema>');
        expect(out).toContain('1,element,a,xs:string,,2,');
        expect(out).toContain('3,attribute,id,,,,T');
    });
    it('writes Markdown lists with escaped values', async () => {
        const md = await text('opml', 'md-list', '<opml><body><outline text="*b* [x](javascript:alert(1)) <img src=x>"/></body></opml>');
        expect(md).not.toMatch(/[^\\]\[x\]/);
        expect(md).not.toMatch(/(^|[^\\])<img/);
        expect(md).toContain('\\*b\\*');
    });
    it('refuses entity definitions, damaged XML and no records', async () => {
        expect((await C.convert('opml', 'csv', enc('<!DOCTYPE x [<!ENTITY a "b">]><opml><body><outline text="&a;"/></body></opml>'))).error.code).toBe('entity');
        expect((await C.convert('opml', 'csv', enc('<opml><body><outline text="a'))).ok).toBe(false);
        expect((await C.convert('opml', 'csv', enc('<opml><body/></opml>'))).error.code).toBe('empty');
    });
});

describe('PO, strings, properties and BibTeX', () => {
    const PO = 'msgid ""\nmsgstr "Language: bn\\n"\n\n# translator\n#. extracted\n#: a.c:1\n#, fuzzy\nmsgctxt "menu"\nmsgid "Open"\nmsgstr ""\n"Kholo\\n"\n\nmsgid "File"\nmsgid_plural "Files"\nmsgstr[0] "Ek"\nmsgstr[1] "Onek"\n\n#~ msgid "Old"\n#~ msgstr "Purano"\n';
    it('reads PO messages including context, plurals, comments and obsolete ones', async () => {
        const rows = JSON.parse(await text('po', 'json', PO));
        expect(rows).toHaveLength(3);
        expect(rows[0]).toMatchObject({ context: 'menu', msgid: 'Open', msgstr: 'Kholo\n', flags: 'fuzzy', references: 'a.c:1', comments: 'translator | extracted' });
        expect(rows[1]).toMatchObject({ msgid_plural: 'Files', msgstr: 'Ek | Onek' });
        expect(rows[2]).toMatchObject({ msgid: 'Old', obsolete: 'yes' });
        expect(await text('pot', 'csv', PO)).toMatch(/^index,context,msgid/);
    });
    it('refuses broken PO', async () => {
        expect((await C.convert('po', 'json', enc('msgid "a\nmsgstr "b"'))).ok).toBe(false);
        expect((await C.convert('po', 'json', enc('"orphan"'))).ok).toBe(false);
    });
    it('reads Apple strings files', async () => {
        const rows = JSON.parse(await text('strings', 'json', '/* Greeting */\n"hello" = "Hi \\"you\\"\\n";\n// bye\n"bye" = "Bye";\n'));
        expect(rows).toEqual([{ index: '1', key: 'hello', value: 'Hi "you"\n', comment: 'Greeting' }, { index: '2', key: 'bye', value: 'Bye', comment: 'bye' }]);
        expect((await C.convert('strings', 'json', enc('"a" = "b"'))).ok).toBe(false);
        expect((await C.convert('strings', 'csv', enc('"a" = "unterminated;'))).ok).toBe(false);
    });
    it('reads properties files', async () => {
        const out = JSON.parse(await text('properties', 'json', '# c\na=1\nb : two\\u0021\nc \\\n  long\nd\n'));
        expect(out).toEqual({ a: '1', b: 'two!', c: 'long', d: '' });
        const dup = await C.convert('properties', 'json', enc('a=1\na=2\n'));
        expect(JSON.parse(dec(dup.data))).toEqual({ a: '2' });
        expect(dup.warnings.join(' ')).toMatch(/repeated key/);
    });
    it('reads BibTeX entries with macros and concatenation', async () => {
        const src = '@string{acm = "ACM"}\n@comment{skip}\n@article{k1,\n  title = {A {B} title},\n  publisher = acm # " Press",\n  year = 2020\n}\n@book(k2, title="Q")\n';
        const json = JSON.parse(await text('bib', 'json', src));
        expect(json).toEqual([
            { type: 'article', key: 'k1', fields: { title: 'A {B} title', publisher: 'ACM Press', year: '2020' } },
            { type: 'book', key: 'k2', fields: { title: 'Q' } },
        ]);
        expect(await text('bib', 'csv', src)).toBe('type,key,title,publisher,year\narticle,k1,A {B} title,ACM Press,2020\nbook,k2,Q,,\n');
        expect((await C.convert('bib', 'csv', enc('@article{k, title={open'))).ok).toBe(false);
    });
    it('stops at the record limit', async () => {
        const lines = [];
        for (let i = 0; i < 200100; i++) lines.push('"k' + i + '"="v";');
        const r = await C.convert('strings', 'csv', enc(lines.join('\n')));
        expect(r.ok).toBe(false);
        expect(r.error.code).toBe('too-large');
    });
});

describe('Render helper', () => {
    it('never lets a fence be closed by the source', () => {
        const md = Render.toMarkdown('```\n```js\n', 'plaintext');
        expect(md.split('\n')[0]).toBe('````');
    });
});
