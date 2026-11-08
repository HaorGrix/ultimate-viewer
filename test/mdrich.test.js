import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';
import { Marked } from 'marked';
import createDOMPurify from 'dompurify';
import hljs from 'highlight.js/lib/common';
import katex from 'katex';

const require = createRequire(import.meta.url);
const UVMarkdown = require('../src/webview/md.js');
const { parseFrontMatter, createToc } = require('../src/webview/mdToc.js');

const dom = new JSDOM('<!DOCTYPE html><body><div id="c"></div></body>', { pretendToBeVisual: true });
const { window } = dom;
const purifier = createDOMPurify(window);
const clicks = [];
const failingMermaid = {
    initialize() {},
    render: async () => { throw new Error('Parse error on line 2: unexpected token'); },
};
const drawingMermaid = {
    initialize(config) { this.config = config; },
    render: async (id) => ({ svg: `<svg id="${id}" xmlns="http://www.w3.org/2000/svg"><text>drawn</text><script>alert(1)</script></svg>` }),
};

function make(mermaid) {
    return UVMarkdown.createRichRenderer({ marked: { Marked }, DOMPurify: purifier, hljs, katex, mermaid }, { openLink: (url) => clicks.push(url) });
}

const rich = make(failingMermaid);
const html = (markdown) => rich.render(markdown).html;

function mount(markdown, renderer = rich) {
    const container = window.document.getElementById('c');
    container.innerHTML = renderer.render(markdown).html;
    return container;
}

describe('rich renderer shape', () => {
    it('keeps the plain renderer working', () => {
        expect(UVMarkdown.createRenderer({ Marked }, purifier)('# A')).toContain('<h1 id="user-content-a">');
    });
    it('returns html, headings, front matter and a diagram flag', () => {
        const result = rich.render('---\ntitle: T\n---\n# One\n\n## Two\n\n```mermaid\ngraph TD; A-->B\n```\n');
        expect(Object.keys(result).sort()).toEqual(['frontMatter', 'hasMermaid', 'headings', 'html']);
        expect(result.headings).toEqual([{ id: 'one', text: 'One', depth: 1 }, { id: 'two', text: 'Two', depth: 2 }]);
        expect(result.frontMatter).toEqual({ title: 'T' });
        expect(result.hasMermaid).toBe(true);
        expect(rich.render('# Plain').hasMermaid).toBe(false);
        expect(rich.render('# Plain').frontMatter).toBeNull();
    });
    it('uses plain text for formatted headings and duplicates', () => {
        const { headings } = rich.render('## **Bold** `code`\n\n## Same\n\n## Same');
        expect(headings.map((h) => h.text)).toEqual(['Bold code', 'Same', 'Same']);
        expect(headings.map((h) => h.id)).toEqual(['bold-code', 'same', 'same-1']);
    });
});

describe('front matter', () => {
    it('parses flat keys, quoted values and lists', () => {
        const { data, body } = parseFrontMatter('---\ntitle: "Hello: world"\ndraft: true\ntags: [a, \'b c\']\nauthors:\n  - Ann\n  - Bo\n---\nBody');
        expect(data).toEqual({ title: 'Hello: world', draft: 'true', tags: ['a', 'b c'], authors: ['Ann', 'Bo'] });
        expect(body).toBe('Body');
    });
    it('leaves a leading horizontal rule alone', () => {
        const source = '---\njust some text\n---\nmore';
        expect(parseFrontMatter(source)).toEqual({ data: null, body: source });
    });
    it('ignores prototype keys', () => {
        expect(parseFrontMatter('---\n__proto__: x\n---\nb').data).toBeNull();
    });
    it('is shown as a collapsed table with escaped values', () => {
        const output = html('---\ntitle: <b>x</b>\ntags: [a]\n---\n# H');
        expect(output).toContain('<details class="uv-frontmatter"><summary>Front matter</summary>');
        expect(output).not.toContain('<details class="uv-frontmatter" open');
        expect(output).toContain('&lt;b&gt;x&lt;/b&gt;');
        expect(output).toContain('<li>a</li>');
    });
});

describe('highlighting', () => {
    it('wraps tokens of a known language', () => {
        const output = html('```js\nconst a = "x"; // note\n```');
        expect(output).toContain('class="hljs language-js"');
        expect(output).toContain('hljs-keyword');
        expect(output).toContain('hljs-string');
        expect(output).toContain('hljs-comment');
    });
    it('leaves unknown languages as plain escaped code', () => {
        const output = html('```nonsense\n<b>&</b>\n```');
        expect(output).toContain('&lt;b&gt;&amp;&lt;/b&gt;');
        expect(output).not.toContain('hljs-');
    });
});

describe('maths', () => {
    it('renders inline, display and fenced maths with MathML', () => {
        const output = html('Inline $x^2$ here.\n\n$$\n\\frac{a}{b}\n$$\n\n```math\n\\sqrt{2}\n```');
        expect(output).toContain('class="katex"');
        expect(output).toContain('<math');
        expect(output).toContain('katex-display');
        expect(output.match(/class="katex-html"/g)).toHaveLength(3);
        expect(output).toContain('<annotation encoding="application/x-tex">x^2</annotation>');
    });
    it('does not treat currency as maths', () => {
        const output = html('It costs $5 and $10 today.');
        expect(output).not.toContain('katex');
    });
    it('keeps formula spacing styles but nothing else', () => {
        const output = html('$\\frac{a}{b}$ <span style="color:red">x</span>');
        expect(output).toMatch(/class="katex-strut" style="height:[\d.]+em;?/);
        expect(output).not.toContain('color:red');
    });
    it('keeps stretchy SVG parts', () => {
        expect(html('$\\widehat{abc}$')).toContain('<svg');
    });
    it('shows an error span for invalid maths instead of throwing', () => {
        let output;
        expect(() => { output = html('Bad $\\frac{1$ and $$\\notacommand$$'); }).not.toThrow();
        expect(output).toContain('katex-error');
        expect(output).toContain('\\notacommand');
    });
    it('does not render maths inside code', () => {
        const output = html('`$x$`\n\n```\n$$y$$\n```');
        expect(output).not.toContain('katex');
    });
});

describe('images and links', () => {
    it('replaces relative images with a labelled placeholder', () => {
        const output = html('![Diagram of "flow"](img/flow.png)');
        expect(output).not.toContain('<img');
        expect(output).toContain('uv-image-placeholder');
        expect(output).toContain('Diagram of "flow"');
        expect(output).toContain('img/flow.png');
    });
    it('replaces remote images too and keeps data images', () => {
        expect(html('![x](https://example.com/a.png)')).toContain('uv-image-placeholder');
        expect(html('<img src="rel.png" alt="raw">')).toContain('uv-image-placeholder');
        expect(html('![dot](data:image/png;base64,AAAA)')).toContain('<img');
    });
    it('marks external links and adds rel', () => {
        const output = html('[docs](https://example.com/x)\n\n<a href="http://raw.example/">raw</a>\n\n[local](#a)');
        expect(output.match(/rel="noopener noreferrer"/g)).toHaveLength(2);
        expect(output.match(/uv-external/g)).toHaveLength(2);
        expect(output).toContain('Opens in your browser');
        expect(output).toContain('<a href="#a">local</a>');
    });
    it('routes a click on an external link to openLink and does not navigate', async () => {
        const container = mount('[docs](https://example.com/x) [rel](./other.md)');
        await rich.enhance(container);
        const external = container.querySelector('a.uv-external');
        const event = new window.MouseEvent('click', { bubbles: true, cancelable: true });
        external.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(true);
        expect(clicks).toEqual(['https://example.com/x']);
        const relative = new window.MouseEvent('click', { bubbles: true, cancelable: true });
        container.querySelector('a[href="./other.md"]').dispatchEvent(relative);
        expect(relative.defaultPrevented).toBe(true);
        expect(clicks).toHaveLength(1);
    });
    it('does nothing without openLink', async () => {
        const bare = UVMarkdown.createRichRenderer({ marked: { Marked }, DOMPurify: purifier });
        const container = mount('[docs](https://example.com/x)', bare);
        await bare.enhance(container);
        const event = new window.MouseEvent('click', { bubbles: true, cancelable: true });
        expect(() => container.querySelector('a').dispatchEvent(event)).not.toThrow();
        expect(event.defaultPrevented).toBe(true);
    });
});

describe('diagrams', () => {
    const source = '```mermaid\nflowchart LR\n  A --> B\n```';
    it('shows the source and the parse error when a diagram fails, without throwing', async () => {
        const container = mount(source);
        await expect(rich.enhance(container)).resolves.toBeUndefined();
        expect(container.querySelector('pre code').textContent).toContain('flowchart LR');
        expect(container.querySelector('.uv-mermaid-error').textContent).toContain('Parse error on line 2');
        expect(container.textContent).not.toMatch(/Failed to load/i);
    });
    it('configures Mermaid strictly with theme variables from the page tokens', async () => {
        const renderer = make(drawingMermaid);
        const container = mount(source, renderer);
        await renderer.enhance(container);
        expect(drawingMermaid.config).toMatchObject({ startOnLoad: false, securityLevel: 'strict', theme: 'base' });
        expect(drawingMermaid.config.themeVariables).toHaveProperty('primaryTextColor');
        expect(container.querySelector('.uv-mermaid-figure svg text').textContent).toBe('drawn');
    });
    it('sanitises the diagram SVG', async () => {
        const renderer = make(drawingMermaid);
        const container = mount(source, renderer);
        await renderer.enhance(container);
        expect(container.querySelector('script')).toBeNull();
    });
    it('draws again from the stored source on rerenderDiagrams', async () => {
        let calls = 0;
        const counting = { initialize() {}, render: async () => { calls += 1; return { svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>n</text></svg>' }; } };
        const renderer = make(counting);
        const container = mount(source, renderer);
        await renderer.enhance(container);
        await renderer.rerenderDiagrams(container);
        expect(calls).toBe(2);
        expect(container.querySelector('svg text')).not.toBeNull();
    });
});

describe('hostile input', () => {
    /** Everything in `output` that could run or fetch: dangerous elements, event handlers, links and sources. */
    function executableParts(output) {
        const host = window.document.createElement('div');
        host.innerHTML = output;
        const found = [];
        host.querySelectorAll('*').forEach((el) => {
            if (/^(script|iframe|object|embed|form|input|a|img|style|use|foreignobject)$/i.test(el.tagName)) found.push(el.tagName);
            for (const attr of Array.from(el.attributes)) {
                if (/^on/i.test(attr.name) || /^(href|src|action|xlink:href|formaction)$/i.test(attr.name)) found.push(attr.name);
                if (/javascript:/i.test(attr.value)) found.push(attr.name + '=' + attr.value);
            }
        });
        return found;
    }
    const hostileMaths = [
        '$$\\href{javascript:alert(1)}{x}$$',
        '$\\href{https://evil.example}{x}$',
        '$$\\includegraphics{https://evil.example/a.png}$$',
        '$$\\htmlClass{pwn}{x}$$',
        '$$\\htmlId{pwn}{x}$$',
        '$$\\htmlStyle{color:red}{x}$$',
        '$$\\htmlData{a=b}{x}$$',
        '$$\\url{javascript:alert(1)}$$',
        '$$\\text{<img src=x onerror=alert(1)>}$$',
    ];
    for (const markdown of hostileMaths) {
        it(`neutralises ${markdown}`, () => {
            const output = html(markdown);
            expect(executableParts(output)).toEqual([]);
            expect(output).not.toContain('class="pwn"');
            expect(output).not.toContain('id="pwn"');
            expect(output).not.toContain('user-content-pwn');
            expect(output).not.toMatch(/data-a/);
            expect(output).not.toMatch(/style="[^"]*(red|url)/);
        });
    }
    it('removes everything executable from code fences', () => {
        const output = html('```html\n<script>alert(1)</script><img src=x onerror=alert(1)>\n```\n\n```\n</code></pre><script>alert(2)</script>\n```');
        expect(output).not.toMatch(/<script|<img|\sonerror=/i);
        expect(output).toContain('&lt;script&gt;');
    });
    it('keeps hostile diagram source as text and never as markup', async () => {
        const hostile = '```mermaid\nflowchart LR\n  A["<script>alert(1)</script>"] --> B\n  click A call alert()\n  click B href "javascript:alert(1)"\n```';
        const container = mount(hostile);
        await rich.enhance(container);
        expect(container.querySelector('script')).toBeNull();
        expect(container.innerHTML).not.toMatch(/<script/i);
        expect(container.querySelector('pre code').textContent).toContain('<script>alert(1)</script>');
    });
    it('strips hostile attributes and elements from drawn SVG', async () => {
        const hostileSvg = {
            initialize() {},
            render: async () => ({
                svg: '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><style>@import url(https://evil.example/x.css);</style>' +
                    '<a href="javascript:alert(1)"><text onclick="alert(1)" style="fill:url(https://evil.example/p)">x</text></a>' +
                    '<foreignObject><div>html</div></foreignObject><script>alert(1)</script>' +
                    '<rect id="title" style="fill:#fff" /></svg>',
            }),
        };
        const renderer = make(hostileSvg);
        const container = mount('```mermaid\ngraph TD; A-->B\n```', renderer);
        await renderer.enhance(container);
        const drawn = container.querySelector('.uv-mermaid-figure').innerHTML;
        expect(drawn).not.toMatch(/onload|onclick|javascript:|<script|evil\.example|@import|foreignObject/i);
        expect(drawn).toContain('id="user-content-title"');
        expect(drawn).toContain('fill:#fff');
    });
    it('still strips the base hazards', () => {
        const output = html('<form><input name=x></form><iframe src="https://x"></iframe><object data="x"></object><embed src="x"><img src=x onerror=1><a href="javascript:alert(1)">x</a>');
        expect(output).not.toMatch(/<form|<input|<iframe|<object|<embed|onerror|javascript:/i);
    });
});

describe('table of contents', () => {
    const headings = [
        { id: 'a', text: 'A', depth: 1 }, { id: 'b', text: 'B', depth: 2 }, { id: 'c', text: 'C', depth: 3 },
        { id: 'd', text: 'D', depth: 2 }, { id: 'e', text: 'E', depth: 1 },
    ];
    let toc;
    let container;
    beforeAll(() => {
        container = window.document.getElementById('c');
        container.innerHTML = rich.render(headings.map((h) => '#'.repeat(h.depth) + ' ' + h.text).join('\n\n')).html;
        toc = createToc(window.document, headings, { container });
    });
    it('nests by heading depth inside a labelled nav inside a details element', () => {
        expect(toc.element.tagName).toBe('DETAILS');
        expect(toc.element.querySelector('nav').getAttribute('aria-label')).toBe('Table of contents');
        const top = toc.element.querySelectorAll('nav > ul > li');
        expect(top).toHaveLength(2);
        expect(top[0].querySelectorAll(':scope > ul > li')).toHaveLength(2);
        expect(top[0].querySelectorAll(':scope > ul > li > ul > li')).toHaveLength(1);
    });
    it('uses real links so the keyboard works, and moves focus to the heading on activation', () => {
        const link = toc.element.querySelector('a[href="#c"]');
        window.HTMLElement.prototype.scrollIntoView = function () {};
        link.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
        expect(window.document.activeElement.id).toBe('user-content-c');
    });
    it('opens when no media query support is present', () => {
        expect(toc.element.open).toBe(true);
        toc.destroy();
    });
});

describe('rich renderer heading ids', () => {
    it('slugs the rendered text of headings with links and inline markup', () => {
        const result = rich.render('# [Foo](https://x.test/a) *bar*\n\n## `code` and $x$\n');
        expect(result.headings.map((h) => h.id)).toEqual(['foo-bar', 'code-and-x']);
    });
});

describe('mermaid render calls', () => {
    it('never overlap, even when a theme change arrives while a draw is running', async () => {
        let active = 0;
        let peak = 0;
        let calls = 0;
        const slow = {
            initialize() {},
            render: async (id) => {
                active += 1;
                calls += 1;
                peak = Math.max(peak, active);
                await new Promise((resolve) => setTimeout(resolve, 5));
                active -= 1;
                return { svg: `<svg id="${id}" xmlns="http://www.w3.org/2000/svg"><text>x</text></svg>` };
            },
        };
        const renderer = make(slow);
        const container = window.document.getElementById('c');
        container.innerHTML = renderer.render('```mermaid\ngraph TD; A-->B\n```\n\n```mermaid\ngraph TD; C-->D\n```\n').html;
        await Promise.all([renderer.enhance(container), renderer.rerenderDiagrams(container), renderer.rerenderDiagrams(container)]);
        expect(calls).toBe(6);
        expect(peak).toBe(1);
    });
});

describe('Graphviz and PlantUML blocks', () => {
    const graphviz = require('../src/webview/mdGraphviz.js');
    const svgFor = (dot) => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 10 10"><g class="graph"><title>${dot.length}</title><a xlink:href="javascript:alert(1)"><text fill="#000000">node</text></a><a xlink:href="#ok"><text>local</text></a><script>alert(1)</script><foreignObject><div>x</div></foreignObject><image href="https://evil.example/x.png"/></g></svg>`;
    const engine = { render: async (dot) => svgFor(dot) };
    const withDot = (override) => UVMarkdown.createRichRenderer({ marked: { Marked }, DOMPurify: purifier, hljs, katex, mermaid: null, graphviz: override || engine });

    it('recognises the dot, graphviz and gv languages only', () => {
        expect(['dot', 'graphviz', 'gv', 'DOT', 'dot title'].every(graphviz.isGraphvizLanguage)).toBe(true);
        expect(['mermaid', 'dotnet', '', undefined].some(graphviz.isGraphvizLanguage)).toBe(false);
    });
    it('turns a fenced block into a diagram box when an engine exists, and plain code when not', () => {
        expect(withDot().render('```dot\ndigraph { a -> b }\n```').html).toContain('class="uv-graphviz"');
        expect(rich.render('```dot\ndigraph { a -> b }\n```').html).not.toContain('uv-graphviz');
    });
    it('draws a sanitised, labelled figure and keeps only in-figure links', async () => {
        const r = withDot();
        const container = mount('```graphviz\ndigraph { a -> b }\n```', r);
        await r.enhance(container);
        const figure = container.querySelector('.uv-graphviz-figure');
        expect(figure.getAttribute('role')).toBe('img');
        expect(figure.querySelector('svg')).not.toBeNull();
        expect(figure.querySelector('script, foreignObject, image')).toBeNull();
        const hrefs = Array.from(figure.querySelectorAll('a')).map((a) => a.getAttribute('xlink:href') || a.getAttribute('href'));
        expect(hrefs.filter(Boolean)).toEqual(['#ok']);
        expect(figure.innerHTML).not.toMatch(/javascript:|evil\.example|<script/i);
    });
    it('shows the source and a message when the engine fails or the source is too big', async () => {
        const failing = withDot({ render: async () => { throw new Error('syntax error in line 1'); } });
        const container = mount('```dot\ndigraph {\n```', failing);
        await failing.enhance(container);
        expect(container.querySelector('.uv-mermaid-error').textContent).toContain('syntax error in line 1');
        expect(container.querySelector('pre code').textContent).toContain('digraph {');
        const limited = graphviz.createGraphviz({ moduleUrl: 'x', loadModule: async () => ({ Graphviz: { load: async () => ({ dot: () => '<svg/>' }) } }) });
        await expect(limited.render('a'.repeat(graphviz.MAX_DOT_BYTES + 1))).rejects.toThrow(/limit/);
        await expect(limited.render('digraph{}')).resolves.toBe('<svg/>');
    });
    it('loads the engine once, and again after a failed load', async () => {
        let loads = 0;
        const flaky = graphviz.createGraphviz({ moduleUrl: 'x', loadModule: async () => { loads += 1; if (loads === 1) throw new Error('offline'); return { Graphviz: { load: async () => ({ dot: () => '<svg/>' }) } }; } });
        await expect(flaky.render('digraph{}')).rejects.toThrow('offline');
        await flaky.render('digraph{}');
        await flaky.render('digraph{}');
        expect(loads).toBe(2);
    });
    it('explains that PlantUML is not drawn and still shows the source, as text', () => {
        const out = html('```plantuml\n@startuml\nAlice -> Bob: <b>hi</b>\n@enduml\n```');
        expect(out).toContain('uv-plantuml');
        expect(out).toContain('PlantUML diagrams are not drawn');
        expect(out).toContain('Alice -&gt; Bob: &lt;b&gt;hi&lt;/b&gt;');
        expect(out).not.toContain('<b>hi</b>');
        expect(html('```puml\n@startuml\n@enduml\n```')).toContain('uv-plantuml');
    });
});
