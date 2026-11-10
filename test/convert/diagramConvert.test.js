import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

const req = createRequire(import.meta.url);
const X = req('../../src/webview/engines/convert/excalidrawSvg.js');
const D = req('../../src/webview/engines/convert/diagramConvert.js');
const { JSDOM } = req('jsdom');
const createDOMPurify = req('dompurify');
const enc = (s) => new TextEncoder().encode(s);
const dec = (b) => new TextDecoder().decode(b);

const win = new JSDOM('').window;
const purify = createDOMPurify(win);

const scene = (elements, appState) => JSON.stringify({ type: 'excalidraw', version: 2, elements, appState });
const rect = { type: 'rectangle', x: 10, y: 20, width: 100, height: 50, strokeColor: '#1e1e1e', backgroundColor: '#ffc9c9' };

describe('targets', () => {
    it('lists SVG and three PNG scales for every diagram type', () => {
        for (const ext of ['mmd', 'mermaid', 'drawio', 'dio', 'excalidraw']) {
            expect(D.targetsFor(ext).map((t) => t.format)).toEqual(['svg', 'png', 'png:2', 'png:3']);
        }
    });
    it('offers nothing for Graphviz, PlantUML and other types', () => {
        for (const ext of ['gv', 'dot', 'puml', 'plantuml', 'png', 'json']) expect(D.targetsFor(ext)).toEqual([]);
    });
    it('treats .xml as a diagram only when it holds a draw.io document', () => {
        expect(D.targetsFor('xml', enc('<mxfile><diagram/></mxfile>')).length).toBe(4);
        expect(D.targetsFor('xml', enc('<root/>'))).toEqual([]);
        expect(D.targetsFor('xml', null)).toEqual([]);
    });
});

describe('SVG safety', () => {
    it('refuses scripts, handlers, external links, imports and entities', () => {
        const wrap = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">${inner}</svg>`;
        for (const inner of [
            '<script>alert(1)</script>', '<rect onclick="x()"/>', '<a href="https://evil.example"><rect/></a>', '<image href="http://x/y.png"/>',
            '<rect style="fill:url(http://x/y)"/>', '<style>@import "x.css";</style>', '<foreignObject><div/></foreignObject>', '<a href="javascript:alert(1)"/>',
        ]) expect(() => D.assertSafeSvg(wrap(inner)), inner).toThrow();
    });
    it('accepts inside references and embedded pictures, and ignores the namespace URL', () => {
        const ok = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 10 10"><defs><linearGradient id="g"/></defs><rect fill="url(#g)"/><use xlink:href="#g"/><image href="data:image/png;base64,AAAA"/></svg>';
        expect(D.assertSafeSvg(ok)).toBe(ok);
    });
    it('finishSvg sanitises with the purifier, then checks, and adds the XML declaration', () => {
        const dirty = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20" width="100%"><script>alert(1)</script><rect width="40" height="20" onload="x()"/></svg>';
        const out = D.finishSvg(dirty, purify, { USE_PROFILES: { svg: true } });
        expect(out.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<svg')).toBe(true);
        expect(out).not.toMatch(/<script|onload/);
        expect(out).toMatch(/width="40" height="20">/);
    });
    it('finishSvg fails when the output would still hold script (no purifier)', () => {
        expect(() => D.finishSvg('<svg viewBox="0 0 1 1"><script/></svg>')).toThrow(/active content/);
    });
    it('normaliseRoot replaces a percent width and a max-width style with the viewBox size', () => {
        const out = D.normaliseRoot('<svg id="m" width="100%" style="max-width: 300px;" viewBox="0 0 300 150" xmlns="http://www.w3.org/2000/svg"><g/></svg>');
        expect(out).toBe('<svg xmlns="http://www.w3.org/2000/svg" id="m" viewBox="0 0 300 150" width="300" height="150"><g/></svg>');
    });
    it('keeps a namespace prefix declaration such as xmlns:xlink', () => {
        expect(D.normaliseRoot('<svg xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 4 4"/>')).toContain('xmlns:xlink=');
    });
});

describe('size math and caps', () => {
    const svg = (w, h) => `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"/>`;
    it('scales by 1x, 2x and 3x', () => {
        expect(D.pngSize(svg(100, 50), 1)).toEqual({ width: 100, height: 50 });
        expect(D.pngSize(svg(100, 50), 2)).toEqual({ width: 200, height: 100 });
        expect(D.pngSize(svg(101, 51), 3)).toEqual({ width: 303, height: 153 });
    });
    it('refuses other scales, over 50 megapixels and over 16384 pixels on a side', () => {
        expect(() => D.pngSize(svg(10, 10), 4)).toThrow(/1x, 2x or 3x/);
        expect(() => D.pngSize(svg(5000, 4000), 1)).toThrow(/megapixels/);
        expect(() => D.pngSize(svg(3000, 2000), 3)).toThrow(/megapixels/);
        expect(() => D.pngSize(svg(20000, 10), 1)).toThrow(/longest side/);
    });
});

describe('Excalidraw renderer', () => {
    it('draws every supported element type', () => {
        const out = X.render(scene([
            rect,
            { type: 'ellipse', x: 0, y: 0, width: 40, height: 30 },
            { type: 'diamond', x: 0, y: 0, width: 40, height: 40, strokeStyle: 'dashed' },
            { type: 'line', x: 5, y: 5, width: 50, height: 0, points: [[0, 0], [50, 0]] },
            { type: 'arrow', x: 5, y: 60, width: 50, height: 0, points: [[0, 0], [50, 0]], endArrowhead: 'triangle', startArrowhead: 'dot' },
            { type: 'text', x: 20, y: 30, width: 80, height: 25, text: 'Hello\nWorld', fontSize: 20, textAlign: 'center', fontFamily: 3 },
        ]));
        for (const tag of ['<rect ', '<ellipse', '<polygon', '<polyline', '<circle', '<text ']) expect(out.svg).toContain(tag);
        expect(out.svg).toContain('stroke-dasharray');
        expect(out.svg).toContain('>Hello<');
        expect(out.svg).toContain('>World<');
        expect(out.warnings.size).toBe(0);
        expect(D.assertSafeSvg(out.svg)).toBe(out.svg);
    });
    it('computes the bounds with padding and skips deleted elements', () => {
        const out = X.render(scene([rect, { ...rect, x: 5000, isDeleted: true }]));
        expect(out.width).toBe(100 + 40);
        expect(out.height).toBe(50 + 40);
        expect(out.svg).toContain('viewBox="-10 0 140 90"');
    });
    it('escapes text and rejects unsafe colours and fonts', () => {
        const out = X.render(scene([
            { type: 'text', x: 0, y: 0, width: 50, height: 25, text: '<script>alert(1)</script> & "q"', strokeColor: 'red;"/><script>x</script>', fontFamily: 99 },
            { ...rect, backgroundColor: 'url(http://x/y)' },
        ]));
        expect(out.svg).not.toContain('<script');
        expect(out.svg).toContain('&lt;script&gt;');
        expect(out.svg).toContain('fill="#1e1e1e"');
        expect(out.svg).not.toContain('url(');
    });
    it('reports what it does not draw', () => {
        const out = X.render(scene([rect, { type: 'freedraw', x: 0, y: 0, points: [[0, 0], [1, 1]] }, { type: 'image', x: 0, y: 0, width: 1, height: 1 }, { type: 'frame', x: 0, y: 0, width: 1, height: 1 }]));
        expect(Array.from(out.warnings)).toEqual(expect.arrayContaining(['Freehand strokes are not drawn.', 'Embedded images are not drawn.', 'Frames are not drawn.']));
    });
    it('rotates a shape and expands the bounds', () => {
        const out = X.render(scene([{ ...rect, x: 0, y: 0, width: 100, height: 10, angle: Math.PI / 2 }]));
        expect(out.svg).toContain('rotate(90 50 5)');
        expect(out.height).toBeGreaterThan(100);
    });
    it('rejects malformed, truncated, empty and oversized scenes with a plain message', () => {
        expect(() => X.render('{"elements": [')).toThrow(/not valid JSON/);
        expect(() => X.render('[]')).toThrow(/not an Excalidraw scene/);
        expect(() => X.render(scene([]))).toThrow(/nothing this converter can draw/);
        expect(() => X.render(scene(new Array(X.MAX_ELEMENTS + 1).fill(rect)))).toThrow(/At most/);
    });
    it('skips lines with bad points and non-finite or huge coordinates', () => {
        const out = X.render(scene([rect, { type: 'line', x: 0, y: 0, points: [[0, 0], ['a', 1]] }, { type: 'rectangle', x: 1e30, y: 0, width: 1e30, height: 5 }]));
        expect(Array.from(out.warnings)).toContain('A line or arrow with unusable points was skipped.');
        expect(out.width).toBeLessThan(1e6);
    });
});

describe('convert()', () => {
    it('turns an Excalidraw file into a safe SVG file', async () => {
        const r = await D.convert('excalidraw', 'svg', enc(scene([rect])));
        expect(r.ok).toBe(true);
        expect(r.ext).toBe('svg');
        const text = dec(r.data);
        expect(text.startsWith('<?xml')).toBe(true);
        expect(text).toContain('<svg');
        expect(text).not.toContain('<script');
        expect(r.warnings.join(' ')).toMatch(/hand-drawn/);
    });
    it('turns a draw.io file into SVG with the viewer renderer', async () => {
        globalThis.__x = null;
        const xml = '<mxfile><diagram name="P"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="2" value="Box" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="10" y="10" width="80" height="40" as="geometry"/></mxCell></root></mxGraphModel></diagram></mxfile>';
        const r = await withBrowserGlobals(() => D.convert('drawio', 'svg', enc(xml)));
        expect(r.ok, JSON.stringify(r)).toBe(true);
        expect(dec(r.data)).toMatch(/^<\?xml[^>]*>\n<svg/);
        expect(dec(r.data)).toContain('Box');
    });
    it('returns an error object, never throws, for bad input', async () => {
        expect((await D.convert('excalidraw', 'svg', enc('nope'))).ok).toBe(false);
        expect((await D.convert('excalidraw', 'svg', new Uint8Array())).ok).toBe(false);
        expect((await D.convert('gv', 'svg', enc('digraph{}'))).ok).toBe(false);
        expect((await D.convert('excalidraw', 'gif', enc(scene([rect])))).ok).toBe(false);
        expect((await D.convert('excalidraw', 'svg', new Uint8Array(17 * 1024 * 1024))).error.message).toMatch(/16 MB/);
    });
    it('says plainly when the Mermaid library or the canvas is not in the page', async () => {
        expect((await D.convert('mmd', 'svg', enc('graph TD; A-->B'))).error.message).toMatch(/Mermaid library is not loaded/);
        expect((await D.convert('excalidraw', 'png', enc(scene([rect])))).error.message).toMatch(/cannot draw pictures/);
    });
});

// The draw.io renderer needs the DOM parser and a purifier, which the page provides.
async function withBrowserGlobals(fn) {
    const saved = ['DOMParser', 'DOMPurify', 'UVDrawioCore'].map((k) => [k, globalThis[k]]);
    globalThis.DOMParser = win.DOMParser;
    globalThis.DOMPurify = purify;
    globalThis.UVDrawioCore = req('../../src/webview/drawioCore.js');
    try { return await fn(); } finally { for (const [k, v] of saved) { if (v === undefined) delete globalThis[k]; else globalThis[k] = v; } }
}
