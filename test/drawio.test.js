import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';
import { deflateRawSync } from 'node:zlib';
import * as S from '../scripts/format-samples.mjs';

const require = createRequire(import.meta.url);
const D = require('../src/webview/drawioCore.js');
const fflate = require('../src/webview/libs/fflate.min.js');
const { window } = new JSDOM('');
const parseXml = (text) => new window.DOMParser().parseFromString(text, 'application/xml');
const open = (text) => D.openDrawio(text, parseXml, fflate);
const modelOf = (page) => (page.model || page.decode());

describe('decoding', () => {
    it('reads a plain file with two pages', () => {
        const file = open(S.drawioPlain());
        expect(file.pages.map((p) => p.name)).toEqual(['Flow', 'Notes']);
        expect(modelOf(file.pages[0]).localName).toBe('mxGraphModel');
    });
    it('reads the compressed form (base64, raw deflate, URL encoding) and gets the same drawing', () => {
        const plain = open(S.drawioPlain());
        const packed = open(S.drawioCompressed());
        expect(packed.pages.map((p) => p.name)).toEqual(['Flow', 'Notes']);
        expect(D.renderPage(modelOf(packed.pages[0])).svg).toBe(D.renderPage(modelOf(plain.pages[0])).svg);
    });
    it('reads a bare mxGraphModel', () => {
        const file = open('<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel>');
        expect(file.pages).toHaveLength(1);
    });
    it('refuses DOCTYPE and ENTITY declarations before parsing', () => {
        expect(() => open(S.drawioEntities())).toThrow(/DTD or XML entities/);
        expect(D.dangerousXml('<!ENTITY a "b">')).toBeTruthy();
        expect(D.dangerousXml('<mxfile/>')).toBeNull();
    });
    it('stops inflating at the cap instead of building the stream', async () => {
        const bomb = await S.drawioInflateBomb(96);
        const file = open(bomb);
        const started = Date.now();
        expect(() => modelOf(file.pages[0])).toThrow(/expands to more than 32 MB/);
        expect(Date.now() - started).toBeLessThan(5000);
    }, 30000);
    it('refuses a compressed page that decodes to a DOCTYPE', () => {
        const xml = '<!DOCTYPE x [<!ENTITY a "b">]><mxGraphModel/>';
        const packed = deflateRawSync(Buffer.from(encodeURIComponent(xml))).toString('base64');
        const file = open(`<mxfile><diagram name="x">${packed}</diagram></mxfile>`);
        expect(() => modelOf(file.pages[0])).toThrow(/DTD/);
    });
    it('rejects bad base64, non-draw.io XML and broken XML with plain messages', () => {
        expect(() => modelOf(open('<mxfile><diagram name="x">@@@not base64@@@</diagram></mxfile>').pages[0])).toThrow(/base64/);
        expect(() => open('<html/>')).toThrow(/not a draw.io file/);
        expect(() => open('<mxfile><diagram')).toThrow(/not valid XML/);
        expect(() => open('<mxfile></mxfile>')).toThrow(/no diagram pages/);
    });
    it('caps the number of pages', () => {
        const pages = Array.from({ length: 150 }, (_, i) => `<diagram name="p${i}"><mxGraphModel/></diagram>`).join('');
        const file = open(`<mxfile>${pages}</mxfile>`);
        expect(file.pages).toHaveLength(100);
        expect(file.truncated).toBe(true);
    });
});

describe('styles and labels', () => {
    it('parses key=value styles and the leading shape name, without prototype keys', () => {
        const style = D.parseStyle('ellipse;whiteSpace=wrap;fillColor=#fff;__proto__=x');
        expect(style.__shape).toBe('ellipse');
        expect(style.fillColor).toBe('#fff');
        expect(Object.getPrototypeOf(style)).toBeNull();
    });
    it('turns HTML labels into text with line breaks and decoded entities, never markup', () => {
        expect(D.labelText('Line one<br>Line two', true)).toBe('Line one\nLine two');
        expect(D.labelText('<div>a</div><div>b &amp; c</div>', true)).toBe('a\nb & c');
        expect(D.labelText('<script>alert(1)</script>x &lt;b&gt;', true)).toBe('alert(1)x <b>');
        expect(D.labelText('plain <b> stays', false)).toBe('plain <b> stays');
        expect(D.labelText('x'.repeat(20000), false).length).toBe(5000);
        expect(D.labelText('&#x1F600; &#0; &#xD800;', true)).toBe('\u{1F600}');
    });
    it('wraps by estimated width, breaks long words and caps lines', () => {
        expect(D.wrapLines('aaa bbb ccc', 25, 10, false)).toEqual(['aaa', 'bbb', 'ccc']);
        expect(D.wrapLines('hello world', 1000, 10, false)).toEqual(['hello world']);
        expect(D.wrapLines('x'.repeat(50), 55, 10, false).every((l) => l.length <= 10)).toBe(true);
        expect(D.wrapLines('a\n'.repeat(1000), Infinity, 10, false).length).toBeLessThanOrEqual(200);
    });
});

describe('geometry', () => {
    const model = (xml) => D.buildModel(parseXml(`<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${xml}</root></mxGraphModel>`).documentElement);
    it('adds parent offsets to children (swimlanes and groups)', () => {
        const m = model('<mxCell id="p" vertex="1" parent="1"><mxGeometry x="100" y="50" width="200" height="100" as="geometry"/></mxCell><mxCell id="c" vertex="1" parent="p"><mxGeometry x="10" y="20" width="30" height="40" as="geometry"/></mxCell>');
        expect(D.absoluteBounds(m, m.cells.get('c'))).toEqual({ x: 110, y: 70, width: 30, height: 40 });
    });
    it('does not loop on a parent cycle', () => {
        const m = model('<mxCell id="a" vertex="1" parent="b"><mxGeometry width="1" height="1" as="geometry"/></mxCell><mxCell id="b" vertex="1" parent="a"><mxGeometry width="1" height="1" as="geometry"/></mxCell>');
        expect(() => D.absoluteBounds(m, m.cells.get('a'))).not.toThrow();
    });
    it('finds where a ray leaves a box, an ellipse and a diamond', () => {
        const b = { x: 0, y: 0, width: 100, height: 50 };
        expect(D.perimeterPoint(b, 'rect', { x: 300, y: 25 })).toEqual({ x: 100, y: 25 });
        expect(D.perimeterPoint(b, 'ellipse', { x: 300, y: 25 })).toEqual({ x: 100, y: 25 });
        expect(D.perimeterPoint(b, 'rhombus', { x: 50, y: -100 })).toEqual({ x: 50, y: 0 });
    });
    it('picks the shape from the style', () => {
        expect(D.shapeKind(D.parseStyle('ellipse;whiteSpace=wrap'), new Set())).toBe('ellipse');
        expect(D.shapeKind(D.parseStyle('shape=cylinder3'), new Set())).toBe('cylinder');
        expect(D.shapeKind(D.parseStyle('rounded=1'), new Set())).toBe('rect');
        const notes = new Set();
        expect(D.shapeKind(D.parseStyle('shape=mxgraph.aws4.lambda'), notes)).toBe('rect');
        expect(notes.size).toBe(1);
    });
});

describe('rendering', () => {
    const page = D.renderPage(modelOf(open(S.drawioPlain()).pages[0]));
    it('draws shapes, edges, arrowheads and labels', () => {
        expect(page.svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/);
        for (const id of ['start', 'step', 'decide', 'db', 'lane', 'child', 'cloud', 'e1', 'e3']) expect(page.svg).toContain(`data-cell="${id}"`);
        expect(page.svg).toContain('<ellipse');
        expect(page.svg).toContain('<polygon');
        expect(page.svg).toContain('Inside the lane');
        expect(page.svg).toContain('Check the request &amp;');
    });
    it('lists what it approximated', () => {
        expect(page.notes).toContain('Orthogonal and elbow edge routing is approximated.');
        expect(page.notes).toContain('Stencil shapes (mxgraph.*) are drawn as plain boxes.');
    });
    it('keeps label text for search', () => {
        expect(D.searchTexts(page.texts, 'database')).toEqual(['db']);
        expect(D.searchTexts(page.texts, '')).toEqual([]);
        expect(D.searchTexts(page.texts, 'zzz')).toEqual([]);
    });
    it('escapes hostile labels, drops bad colours and fonts, and keeps only data: images', () => {
        const hostile = parseXml('<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>' +
            '<mxCell id="x" value="&lt;/text&gt;&lt;script&gt;alert(1)&lt;/script&gt;" style="fillColor=red&quot; onload=&quot;x;fontFamily=a&quot;&gt;&lt;script;strokeColor=url(#x)" vertex="1" parent="1"><mxGeometry width="80" height="40" as="geometry"/></mxCell>' +
            '<mxCell id="i" style="shape=image;image=https://evil.example/a.png" vertex="1" parent="1"><mxGeometry x="100" width="40" height="40" as="geometry"/></mxCell>' +
            '</root></mxGraphModel>').documentElement;
        const out = D.renderPage(hostile);
        expect(out.svg).not.toContain('<script');
        expect(out.svg).not.toContain('onload');
        expect(out.svg).not.toContain('evil.example');
        expect(out.svg).not.toContain('url(#x)');
        expect(out.svg).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    });
    it('accepts embedded images only as data URLs', () => {
        expect(D.safeImage('data:image/png;base64,iVBOR')).toBeTruthy();
        expect(D.safeImage('https://x/y.png')).toBeNull();
        expect(D.safeImage('data:text/html;base64,PHNjcmlwdD4=')).toBeNull();
        expect(D.safeImage('javascript:alert(1)')).toBeNull();
    });
    it('is bounded for a page with far more cells than the cap', () => {
        const cells = Array.from({ length: D.MAX_CELLS + 500 }, (_, i) => `<mxCell id="c${i}" vertex="1" parent="1"><mxGeometry x="${i}" y="0" width="5" height="5" as="geometry"/></mxCell>`).join('');
        const out = D.renderPage(parseXml(`<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells}</root></mxGraphModel>`).documentElement);
        expect(out.notes.some((n) => /more than 20000 cells/.test(n))).toBe(true);
    }, 30000);
    it('renders an empty page as a small blank drawing', () => {
        const out = D.renderPage(parseXml('<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel>').documentElement);
        expect(out.width).toBeGreaterThan(0);
    });
});
