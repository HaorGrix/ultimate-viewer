import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { Blob } from 'node:buffer';
import { JSDOM } from 'jsdom';
import { Marked } from 'marked';
import createDOMPurify from 'dompurify';
import hljs from 'highlight.js/lib/common';
import katex from 'katex';
import JSZip from 'jszip';

const require = createRequire(import.meta.url);
const UVMarkdown = require('../src/webview/md.js');
const X = require('../src/webview/mdExport.js');

const dom = new JSDOM('<!DOCTYPE html><body></body>');
const { window } = dom;
const purifier = createDOMPurify(window);
const rich = UVMarkdown.createRichRenderer({ marked: { Marked }, DOMPurify: purifier, hljs, katex, mermaid: null });

// The vendored Word writer is a browser build; run it in a sandbox the way the webview does (no network, no Node globals).
const sandbox = { TextEncoder, TextDecoder, Uint8Array, ArrayBuffer, Blob, setTimeout, console };
vm.createContext(sandbox);
vm.runInContext(readFileSync(join(__dirname, '..', 'src', 'webview', 'libs', 'docx.iife.js'), 'utf8') + '\nthis.docx = docx;', sandbox);
const docxLib = sandbox.docx;

// 1x1 PNG
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

function mount(markdown) {
    const host = window.document.createElement('div');
    host.innerHTML = rich.render(markdown).html;
    return host;
}

const LONG = [
    '# Report title', '', 'A paragraph with **bold**, *italic*, ~~gone~~, `code` and a [link](https://example.com/a).', '',
    '## Lists', '', '- one', '  - nested a', '  - nested b', '- two', '', '1. first', '2. second', '',
    '## Table', '', '| Name | Qty |', '| :--- | ---: |', '| Apple | 3 |', '| Pear | 5 |', '',
    '```js', 'const a = 1;', 'console.log(a);', '```', '', '> quoted text', '', '---', '', '![tiny](' + PNG + ')', '',
    'Inline math $x^2$ done.', '', '$$', 'E = mc^2', '$$', '',
].join('\n');

async function docxParts(markdown, options) {
    const model = await X.htmlToModel(mount(markdown));
    const bytes = await X.buildDocx(docxLib, model, options);
    const zip = await JSZip.loadAsync(bytes);
    return { zip, bytes, xml: await zip.file('word/document.xml').async('string'), numbering: zip.file('word/numbering.xml') ? await zip.file('word/numbering.xml').async('string') : '' };
}

describe('file names', () => {
    it('never carry a folder or reserved character', () => {
        expect(X.safeFileName('../../etc/notes.md', 'docx')).toBe('.._.._etc_notes.docx'.replace(/^\.+/, ''));
        expect(X.safeFileName('a:b*c?.markdown', 'html')).toBe('a_b_c_.html');
        expect(X.safeFileName('', 'pdf')).toBe('document.pdf');
        expect(X.safeFileName('.hidden.md', 'pdf')).toBe('hidden.pdf');
    });
});

describe('image helpers', () => {
    it('reads PNG, GIF and JPEG sizes', () => {
        expect(X.imageInfo(X.decodeDataUri(PNG).bytes)).toEqual({ type: 'png', width: 1, height: 1 });
        const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 5, 0, 7, 0, 0, 0, 0]);
        expect(X.imageInfo(gif)).toEqual({ type: 'gif', width: 5, height: 7 });
        const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 20, 0, 30, 3, 1, 0x22, 0, 2, 0x11, 0]);
        expect(X.imageInfo(jpg)).toEqual({ type: 'jpg', width: 30, height: 20 });
        expect(X.imageInfo(new Uint8Array([1, 2, 3]))).toBeNull();
    });
    it('decodes base64 and percent-encoded data URIs and rejects other schemes', () => {
        expect(Array.from(X.decodeDataUri('data:text/plain;base64,aGk=').bytes)).toEqual([104, 105]);
        expect(Array.from(X.decodeDataUri('data:image/svg+xml;utf8,%3Csvg%3E').bytes)).toEqual(Array.from(new TextEncoder().encode('<svg>')));
        expect(X.decodeDataUri('https://example.com/a.png')).toBeNull();
    });
    it('sizes SVG from width, height or viewBox and adds the namespace', () => {
        expect(X.svgDimensions('<svg viewBox="0 0 320 160" width="100%">')).toEqual({ width: 320, height: 160 });
        expect(X.svgDimensions('<svg>')).toEqual({ width: 600, height: 400 });
        expect(X.normalizeSvg('<svg viewBox="0 0 10 5" width="100%"><g/></svg>')).toBe('<svg viewBox="0 0 10 5" xmlns="http://www.w3.org/2000/svg" width="10" height="5"><g/></svg>');
    });
    it('fits wide images to the page width and keeps the ratio', () => {
        expect(X.fitImage(1200, 600)).toEqual({ width: 600, height: 300 });
        expect(X.fitImage(100, 50)).toEqual({ width: 100, height: 50 });
    });
});

describe('HTML export', () => {
    const build = (md) => X.buildHtmlDocument(mount(md), { purifier, title: 'My <doc>', lang: 'bn' });

    it('is a complete document with a restrictive policy, no scripts and the title escaped', () => {
        const html = build(LONG);
        expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
        expect(html).toContain('lang="bn"');
        expect(html).toContain('<title>My &lt;doc&gt;</title>');
        expect(html).toContain("default-src 'none'");
        expect(html).toContain("img-src data:");
        expect(html).not.toMatch(/<script/i);
        expect(html).not.toMatch(/https?:\/\/(?!example\.com|www\.w3\.org)/);
    });
    it('keeps images inline as data URIs and the content structure', () => {
        const html = build(LONG);
        expect(html).toContain('<img src="' + PNG);
        expect(html).toContain('<table>');
        expect(html).toContain('<h2 id="user-content-lists">');
        expect(html).toContain('language-js');
    });
    it('does not double-prefix ids and points in-page links at the real ids', () => {
        const html = build('# Intro\n\nSee [the intro](#intro).\n');
        expect(html).toContain('id="user-content-intro"');
        expect(html).not.toContain('user-content-user-content');
        expect(html).toContain('href="#user-content-intro"');
    });
    it('stays inert for hostile input', () => {
        const hostile = '# H\n\n<script>alert(1)</script>\n\n<img src=x onerror="alert(1)">\n\n[a](javascript:alert(1))\n\n<iframe src="https://example.com"></iframe>\n\n<a href="https://example.com" onclick="x()">ok</a>\n\n<svg onload="alert(1)"><a xlink:href="javascript:alert(1)"><text>t</text></a></svg>\n\n<style>@import url(https://evil.example/x.css)</style>\n\n<form action="https://evil.example"><input></form>\n';
        const html = build(hostile);
        expect(html).not.toMatch(/<script|<iframe|<form|<input|onerror|onload|onclick|javascript:|@import|evil\.example/i);
        expect(html).toContain('href="https://example.com"');
    });
    it('sanitises even content that bypassed the renderer', () => {
        const host = window.document.createElement('div');
        host.innerHTML = '<p>x</p>';
        host.querySelector('p').setAttribute('onclick', 'alert(1)');
        host.appendChild(Object.assign(window.document.createElement('img'), { src: 'https://evil.example/p.png' }));
        const html = X.buildHtmlDocument(host, { purifier, title: 't' });
        expect(html).not.toMatch(/onclick|evil\.example/);
    });
    it('shows maths through MathML and drops the visual layer styles that need KaTeX CSS', () => {
        const html = build('$x^2$');
        expect(html).toContain('<math');
        expect(html).toContain('.katex-html{display:none;}');
    });
});

describe('PDF rules', () => {
    it('keeps a heading with the block after it', () => {
        const host = mount('# A\n\ntext\n\n## B\n\n- x\n');
        X.keepHeadingsWithNext(host);
        const groups = host.querySelectorAll('.uv-keep');
        expect(groups.length).toBe(2);
        expect(groups[0].children[0].tagName).toBe('H1');
        expect(groups[0].children[1].tagName).toBe('P');
    });
});

describe('Bengali font in HTML export', () => {
    it('embeds the given font face in the file and in nothing else', () => {
        const withFont = X.buildHtmlDocument(mount('আমি'), { purifier, title: 't', fontFace: '@font-face{font-family:"UV Noto Serif Bengali";src:url("data:font/woff2;base64,AAAA")}' });
        expect(withFont).toContain('src:url("data:font/woff2;base64,AAAA")');
        expect(withFont).toContain("font-src data:");
        expect(X.buildHtmlDocument(mount('plain'), { purifier, title: 't' })).not.toContain('@font-face');
    });
});

describe('PDF styles and front matter in HTML', () => {
    it('leaves the front matter out of the HTML body and uses its title and author as plain text', () => {
        const doc = rich.render('---\ntitle: A < B & "C"\nauthor: Ann\n---\n\n# Body\n').html;
        const host = window.document.createElement('div');
        host.innerHTML = doc;
        expect(host.querySelector('.uv-frontmatter')).not.toBeNull();
        const out = X.buildHtmlDocument(host, { purifier, title: 'A < B & "C"', author: 'Ann "x"', lang: 'en' });
        expect(out).not.toContain('<details');
        expect(out).not.toContain('Front matter');
        expect(out).toContain('<title>A &lt; B &amp; &quot;C&quot;</title>');
        expect(out).toContain('<meta name="author" content="Ann &quot;x&quot;">');
    });
    it('uses a fixed light palette for the page when asked', () => {
        expect(X.exportCss('.p', true)).not.toContain('prefers-color-scheme');
        expect(X.exportCss('.p')).toContain('prefers-color-scheme: dark');
    });
});

describe('Markdown to model', () => {
    it('maps every block kind', async () => {
        const model = await X.htmlToModel(mount(LONG));
        const kinds = model.blocks.map((b) => b.type);
        expect(kinds).toEqual(['heading', 'paragraph', 'heading', 'list', 'list', 'heading', 'table', 'code', 'quote', 'hr', 'image', 'paragraph', 'math']);
        const list = model.blocks[3];
        expect(list.ordered).toBe(false);
        expect(list.items[0].blocks.map((b) => b.type)).toEqual(['paragraph', 'list']);
        expect(list.items[0].blocks[1].items.length).toBe(2);
        expect(model.blocks[6].rows.length).toBe(3);
        expect(model.blocks[6].rows[0].header).toBe(true);
        expect(model.blocks[6].rows[1].cells[1].align).toBe('right');
        const para = model.blocks[1].inlines;
        expect(para.find((i) => i.text === 'bold').bold).toBe(true);
        expect(para.find((i) => i.text === 'italic').italic).toBe(true);
        expect(para.find((i) => i.text === 'gone').strike).toBe(true);
        expect(para.find((i) => i.text === 'code').code).toBe(true);
        expect(para.find((i) => i.text === 'link').href).toBe('https://example.com/a');
        expect(model.blocks[7]).toMatchObject({ lang: 'js', text: 'const a = 1;\nconsole.log(a);' });
        expect(model.blocks[12].tex.trim()).toBe('E = mc^2');
    });
    it('drops unsafe link targets and hidden helper text', async () => {
        const model = await X.htmlToModel(mount('[ext](https://example.com) and [bad](javascript:alert(1))'));
        const texts = model.blocks[0].inlines;
        expect(texts.map((i) => i.text).join('')).toBe('ext and bad');
        expect(texts.some((i) => i.href && !/^https/.test(i.href))).toBe(false);
    });
    it('refuses documents over the element budget and reports progress', async () => {
        const host = { querySelectorAll: () => ({ length: X.LIMITS.maxElements + 1 }) };
        await expect(X.htmlToModel(host)).rejects.toMatchObject({ code: 'too-large' });
        const seen = [];
        await X.htmlToModel(mount('# a\n\ntext'), { onProgress: (f) => seen.push(f) });
        expect(seen[seen.length - 1]).toBe(1);
    });
});

describe('Word output', () => {
    let parts;
    beforeAll(async () => { parts = await docxParts(LONG, { title: 'Report' }); });

    it('is a valid package with the required parts', () => {
        expect(parts.zip.file('[Content_Types].xml')).toBeTruthy();
        expect(parts.zip.file('word/document.xml')).toBeTruthy();
        expect(parts.zip.file('word/numbering.xml')).toBeTruthy();
        expect(Object.keys(parts.zip.files).some((f) => /^word\/media\/.+\.png$/.test(f))).toBe(true);
    });
    it('uses real Word structures', () => {
        const { xml } = parts;
        expect(xml).toMatch(/<w:pStyle w:val="Heading1"\/>/);
        expect(xml).toMatch(/<w:pStyle w:val="Heading2"\/>/);
        expect(xml).toContain('Report title');
        expect(xml).toContain('<w:tbl>');
        expect(xml).toContain('<w:tblHeader');
        expect(xml).toMatch(/<w:numPr><w:ilvl w:val="1"\/>/);
        expect(xml).toMatch(/<w:b\/>[\s\S]*bold/);
        expect(xml).toMatch(/<w:i\/>[\s\S]*italic/);
        expect(xml).toContain('<w:strike');
        expect(xml).toContain('<w:hyperlink');
        expect(xml).toContain('Consolas');
        expect(xml).toContain('const a = 1;');
        expect(xml).toMatch(/<w:pBdr><w:left /);
        expect(xml).toMatch(/<w:pBdr><w:bottom /);
        expect(xml).toContain('<w:drawing>');
        expect(xml).toContain('<w:jc w:val="right"/>');
    });
    it('keeps ordered lists in their own numbering and bullets separate', () => {
        expect(parts.numbering).toContain('w:numFmt w:val="decimal"');
        expect(parts.numbering).toContain('w:numFmt w:val="bullet"');
    });
    it('stores the link target as an external relationship', async () => {
        const rels = await parts.zip.file('word/_rels/document.xml.rels').async('string');
        expect(rels).toContain('Target="https://example.com/a"');
        expect(rels).toContain('TargetMode="External"');
    });
    it('writes Bengali text and escapes markup characters', async () => {
        const { xml } = await docxParts('# শিরোনাম\n\nবাংলা অনুচ্ছেদ & <b>tag</b> "q"\n');
        expect(xml).toContain('শিরোনাম');
        expect(xml).toContain('বাংলা অনুচ্ছেদ &amp;');
    });
    it('replaces an image Word cannot embed with its description', async () => {
        const { xml } = await docxParts('![A webp picture](data:image/webp;base64,AAAA)');
        expect(xml).toContain('[A webp picture]');
        expect(xml).not.toContain('<w:drawing>');
    });
    it('draws diagrams through the supplied rasteriser, or names them when there is none', async () => {
        const host = window.document.createElement('div');
        host.innerHTML = '<div class="uv-mermaid"><div class="uv-mermaid-figure" role="img" aria-label="Diagram"><svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg></div></div>';
        const model = await X.htmlToModel(host);
        expect(model.blocks[0].type).toBe('diagram');
        const png = X.decodeDataUri(PNG).bytes;
        const drawn = await JSZip.loadAsync(await X.buildDocx(docxLib, model, { rasterize: async () => ({ data: png, width: 10, height: 10 }) }));
        expect(await drawn.file('word/document.xml').async('string')).toContain('<w:drawing>');
        const named = await JSZip.loadAsync(await X.buildDocx(docxLib, model, {}));
        expect(await named.file('word/document.xml').async('string')).toContain('[Diagram]');
    });
    it('refuses images over the byte budget', async () => {
        const big = 'data:image/png;base64,' + Buffer.from(new Uint8Array(X.LIMITS.maxImageBytes + 1)).toString('base64');
        const model = { blocks: [{ type: 'image', src: big, alt: 'x' }] };
        await expect(X.buildDocx(docxLib, model, {})).rejects.toMatchObject({ code: 'images-too-large' });
    });
    it('builds a 2000-block document without stalling', async () => {
        const md = Array.from({ length: 2000 }, (_, i) => `Paragraph ${i} with **bold**.`).join('\n\n');
        const started = Date.now();
        const { xml } = await docxParts(md);
        expect(xml).toContain('Paragraph 1999');
        expect(Date.now() - started).toBeLessThan(15000);
    }, 30000);
});
