import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';
import { Marked } from 'marked';
import createDOMPurify from 'dompurify';

const require = createRequire(import.meta.url);
const { slugify, createSlugger, createRenderer, findAnchorTarget, anchorIndex } = require('../src/webview/md.js');

const purifier = createDOMPurify(new JSDOM('').window);
const render = createRenderer({ Marked }, purifier);

describe('slugify', () => {
    it('matches GitHub style', () => {
        expect(slugify('Hello, World!')).toBe('hello-world');
        expect(slugify('  Spaces   Here ')).toBe('spaces---here');
        expect(slugify('Café Menu')).toBe('café-menu');
        expect(slugify('A_b-c')).toBe('a_b-c');
    });
});

describe('createSlugger', () => {
    it('suffixes duplicates', () => {
        const s = createSlugger();
        expect([s('Intro'), s('Intro'), s('Intro')]).toEqual(['intro', 'intro-1', 'intro-2']);
    });
    it('does not collide with a heading literally named like a suffix', () => {
        const s = createSlugger();
        expect([s('A'), s('A'), s('A 1'), s('A')]).toEqual(['a', 'a-1', 'a-1-1', 'a-2']);
    });
});

describe('findAnchorTarget', () => {
    it('resolves fragments, including encoded and mixed-case ones', () => {
        const dom = new JSDOM(render('## Café Menu\n\n## Plain'));
        const root = dom.window.document.body;
        expect(findAnchorTarget(root, 'caf%C3%A9-menu')?.textContent).toBe('Café Menu');
        expect(findAnchorTarget(root, 'Plain')?.textContent).toBe('Plain');
        expect(findAnchorTarget(root, 'missing')).toBeNull();
    });
});

describe('anchorIndex', () => {
    it('gives the same answers as findAnchorTarget for every heading, with the first duplicate winning', () => {
        const dom = new JSDOM(render('## Café Menu\n\n## Plain\n\n## Plain\n\n## Last'));
        const root = dom.window.document.body;
        const find = anchorIndex(root);
        for (const fragment of ['caf%C3%A9-menu', 'Plain', 'plain', 'plain-1', 'last', 'missing', '%E0%A4%A']) expect(find(fragment), fragment).toBe(findAnchorTarget(root, fragment));
        expect(find('plain')?.textContent).toBe('Plain');
        expect(find('missing')).toBeNull();
    });
});

describe('render', () => {
    it('adds ids so in-page links have a target', () => {
        const html = render('# Title\n\n[go](#title)\n\n## Title');
        expect(html).toContain('<h1 id="user-content-title">');
        expect(html).toContain('<h2 id="user-content-title-1">');
        expect(html).toContain('href="#title"');
    });
    it('strips event handlers and scripts', () => {
        const html = render('<img src=x onerror="alert(1)">\n\n<script>alert(1)</script>\n\n[x](javascript:alert(1))');
        expect(html).not.toMatch(/onerror/i);
        expect(html).not.toMatch(/<script/i);
        expect(html).not.toMatch(/javascript:/i);
    });
    it('strips iframes, forms and inline styles', () => {
        const html = render('<iframe src="https://evil"></iframe><form><input></form><p style="x:y">t</p>');
        expect(html).not.toMatch(/iframe|<form|<input|style=/i);
    });
    it('keeps normal formatting', () => {
        const html = render('**b** `c`\n\n| a | b |\n|---|---|\n| 1 | 2 |');
        expect(html).toContain('<strong>b</strong>');
        expect(html).toContain('<table>');
    });
});

describe('heading ids from the rendered text, as GitHub does', () => {
    const idOf = (md) => /<h\d id="([^"]*)"/.exec(render(md))[1];
    it('ignores link syntax', () => {
        expect(idOf('# [Foo](https://x.test/a) bar')).toBe('user-content-foo-bar');
    });
    it('ignores emphasis, strike and code markers', () => {
        expect(idOf('# *a* **b** ~~c~~ `d`')).toBe('user-content-a-b-c-d');
    });
    it('decodes entities and drops inline html and images', () => {
        expect(idOf('# A &amp; B')).toBe('user-content-a--b');
        expect(idOf('# <b>x</b> ![alt](i.png) y')).toBe('user-content-x--y');
    });
    it('keeps escaped characters', () => {
        expect(idOf('# a\\_b')).toBe('user-content-a_b');
    });
});
