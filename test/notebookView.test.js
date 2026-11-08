import { describe, it, expect, afterEach } from 'vitest';
import { bootViewer, read, settle } from './bootViewer.js';
import { allOutputsNotebook, legacyNotebook, hostileNotebook } from '../scripts/notebook-samples.mjs';

const encode = (value) => new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value));
const libs = ['highlight.min.js', 'katex.min.js'];
let current;

/** Boots the real viewer with the libraries a notebook page loads and opens one notebook. */
async function open(notebook, name = 'sample.ipynb') {
    current = bootViewer({
        libs,
        beforeViewer: (window) => { window.eval(read('mdToc.js')); window.eval(read('mdRich.js')); },
    });
    current.init(name, encode(notebook));
    await rendered();
    return current;
}

/** Waits until the viewer reports that it finished drawing (or failed), however busy the machine is. */
async function rendered() {
    for (let i = 0; i < 400; i++) {
        if (current.sent.some((m) => m.type === 'rendered' || m.type === 'renderFailed')) return;
        await settle(50);
    }
}

const doc = () => current.window.document;
const pane = () => [...doc().querySelectorAll('.viewer-pane')].filter((p) => !p.classList.contains('hidden')).map((p) => p.id);

afterEach(() => { current = undefined; });

describe('the notebook viewer', () => {
    it('opens a notebook with every output type in the notebook pane', async () => {
        await open(allOutputsNotebook());
        expect(pane()).toEqual(['notebook-viewer']);
        expect(doc().querySelectorAll('#nb-cells .nb-cell')).toHaveLength(11);
        expect(current.sent.some((m) => m.type === 'rendered')).toBe(true);
        expect(doc().getElementById('nb-summary').textContent).toContain('11 cells, 6 code, python, nbformat 4');
    });

    it('draws Markdown cells and a heading outline with unique ids', async () => {
        await open(allOutputsNotebook());
        const first = doc().querySelector('#nb-cell-1 .nb-md');
        expect(first.querySelector('h1').textContent).toBe('Every output type');
        expect(first.querySelector('strong').textContent).toBe('bold');
        expect(first.querySelector('.katex')).not.toBeNull();
        const links = [...doc().querySelectorAll('#nb-outline .nb-outline-link')].map((b) => b.textContent);
        expect(links).toEqual(['Every output type', 'Streams and errors', 'Results', 'Not run', 'Long output']);
        const ids = [...doc().querySelectorAll('[id]')].map((e) => e.id);
        expect(new Set(ids).size).toBe(ids.length);
    });

    it('highlights code with the notebook language and labels each cell', async () => {
        await open(allOutputsNotebook());
        const code = doc().querySelector('#nb-cell-2 .nb-code code');
        expect(code.className).toContain('language-python');
        expect(code.querySelector('.hljs-keyword, .hljs-built_in, .hljs-string')).not.toBeNull();
        expect(doc().getElementById('nb-cell-2').getAttribute('aria-label')).toBe('Code cell 2');
        expect(doc().querySelector('#nb-cell-2 .nb-prompt').textContent).toBe('In [1]:');
    });

    it('draws streams, with stderr styled apart, and ANSI colour as text nodes', async () => {
        await open(allOutputsNotebook());
        expect(doc().querySelectorAll('.nb-stream.nb-stdout')).toHaveLength(2);
        expect(doc().querySelectorAll('.nb-stream.nb-stderr')).toHaveLength(1);
        const out = doc().querySelector('#nb-cell-2 .nb-stdout .nb-text');
        const spans = [...out.querySelectorAll('span.nb-a')];
        expect(spans.map((s) => s.textContent)).toEqual(['red', 'bold green', 'orange', 'truecolor', 'on blue']);
        expect(spans[0].style.color).not.toBe('');
        expect(spans[1].classList.contains('nb-a-bold')).toBe(true);
        expect(spans[4].style.backgroundColor).not.toBe('');
        expect(out.querySelector('script, img, a')).toBeNull();
    });

    it('draws results: sanitised HTML table, PNG and GIF as data URLs, SVG as an image', async () => {
        await open(allOutputsNotebook());
        expect(doc().querySelector('.nb-html table td:not([aria-hidden])').textContent).toBe('1');
        const images = [...doc().querySelectorAll('#nb-cells img.nb-img')].map((i) => i.getAttribute('src'));
        expect(images.some((s) => s.startsWith('data:image/png;base64,'))).toBe(true);
        expect(images.some((s) => s.startsWith('data:image/gif;base64,'))).toBe(true);
        expect(images.some((s) => s.startsWith('data:image/svg+xml'))).toBe(true);
        const svg = decodeURIComponent(images.find((s) => s.startsWith('data:image/svg+xml')).split(',')[1]);
        expect(svg).toContain('<svg');
        expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
        expect(doc().querySelector('#nb-cell-4 .nb-out-prompt').textContent).toBe('Out [2]:');
    });

    it('draws Markdown, LaTeX and JSON outputs', async () => {
        await open(allOutputsNotebook());
        const outputs = doc().querySelector('#nb-cell-5');
        expect(outputs.querySelector('.nb-md h3').textContent).toBe('Markdown output');
        expect(outputs.querySelectorAll('.nb-md .katex').length).toBeGreaterThan(0);
        const tree = outputs.querySelector('.nb-json');
        expect(tree.querySelector('summary').textContent).toBe('3 keys');
        expect(tree.querySelectorAll('details').length).toBeGreaterThan(1);
    });

    it('draws an error with its ANSI traceback', async () => {
        await open(allOutputsNotebook());
        const error = doc().querySelector('.nb-error');
        expect(error.querySelector('.nb-error-title').textContent).toBe('ZeroDivisionError: division by zero');
        expect(error.querySelectorAll('span.nb-a').length).toBeGreaterThan(2);
        expect(error.textContent).toContain('Traceback (most recent call last)');
        expect(error.textContent).not.toContain('\u001b');
    });

    it('does not run JavaScript or widgets and says so', async () => {
        await open(allOutputsNotebook());
        const notes = [...doc().querySelectorAll('#nb-cell-8 .nb-note')].map((n) => n.textContent);
        expect(notes.filter((n) => n.startsWith('Interactive output'))).toHaveLength(2);
        expect(doc().querySelector('#nb-cell-8').textContent).toContain('IntSlider(value=3)');
        expect(current.window.__ranScript).toBeUndefined();
    });

    it('truncates a long output and expands it on request', async () => {
        await open(allOutputsNotebook());
        const wrap = doc().querySelector('#nb-cell-10 .nb-textwrap');
        const before = wrap.querySelector('pre').textContent.length;
        expect(before).toBeLessThanOrEqual(20000);
        const more = wrap.querySelector('button.nb-more');
        expect(more.textContent).toMatch(/^Show all \(/);
        more.click();
        expect(wrap.querySelector('pre').textContent.length).toBeGreaterThan(before);
        expect(wrap.querySelector('pre').textContent).toContain('line 2999 of a long output');
        expect(wrap.querySelector('button.nb-more')).toBeNull();
    });

    it('collapses and expands outputs, one cell at a time and all at once', async () => {
        await open(allOutputsNotebook());
        const toggle = doc().querySelector('#nb-cell-2 .nb-toggle');
        const body = doc().getElementById(toggle.getAttribute('aria-controls'));
        expect(toggle.getAttribute('aria-expanded')).toBe('true');
        toggle.click();
        expect(toggle.getAttribute('aria-expanded')).toBe('false');
        expect(body.classList.contains('hidden')).toBe(true);
        expect(toggle.textContent).toBe('Show output');
        doc().getElementById('nb-expand-all').click();
        expect(body.classList.contains('hidden')).toBe(false);
        doc().getElementById('nb-collapse-all').click();
        expect([...doc().querySelectorAll('.nb-toggle')].every((t) => t.getAttribute('aria-expanded') === 'false')).toBe(true);
    });

    it('opens nbformat 3 notebooks', async () => {
        await open(legacyNotebook());
        expect(pane()).toEqual(['notebook-viewer']);
        expect(doc().querySelector('#nb-cell-1 h2').textContent).toBe('Legacy notebook');
        expect(doc().querySelector('.nb-error')).not.toBeNull();
        expect(doc().getElementById('nb-summary').textContent).toContain('nbformat 3');
    });

    it('translates its labels to Bengali', async () => {
        current = bootViewer({ libs, beforeViewer: (w) => { w.eval(read('mdToc.js')); w.eval(read('mdRich.js')); } });
        current.init('sample.ipynb', encode(allOutputsNotebook()), { language: 'bn' });
        await rendered();
        expect(doc().querySelector('#nb-cell-2').getAttribute('aria-label')).toBe('কোড সেল 2');
        expect(doc().querySelector('#nb-cell-2 .nb-toggle').textContent).toBe('আউটপুট লুকান');
        expect(doc().getElementById('nb-collapse-all').textContent).toBe('সব আউটপুট গুটান');
    });

    it('shows the preview page, with the reason, for a file that is not a notebook', async () => {
        await open('{"hello": "world"}', 'broken.ipynb');
        expect(pane()).toEqual(['fallback-viewer']);
        expect(doc().getElementById('fallback-message').textContent).toContain('does not look like a Jupyter notebook');
        await open('{not json', 'broken2.ipynb');
        expect(pane()).toEqual(['fallback-viewer']);
        expect(doc().getElementById('fallback-message').textContent).toContain('not valid JSON');
    });
});

describe('a hostile notebook', () => {
    const dangerous = '#notebook-viewer script, #notebook-viewer iframe, #notebook-viewer object, #notebook-viewer embed, #notebook-viewer form, #notebook-viewer input, #notebook-viewer style, #notebook-viewer link, #notebook-viewer foreignObject';

    it('leaves no script, frame, form, event handler or script link in the page', async () => {
        await open(hostileNotebook());
        expect(pane()).toEqual(['notebook-viewer']);
        const root = doc().getElementById('notebook-viewer');
        expect(root.querySelectorAll(dangerous)).toHaveLength(0);
        for (const node of root.querySelectorAll('*')) {
            for (const attr of node.getAttributeNames()) expect(attr.startsWith('on'), `${node.tagName} has ${attr}`).toBe(false);
        }
        for (const link of root.querySelectorAll('[href], [src], [srcset], [xlink\\:href], [action], [formaction]')) {
            const value = (link.getAttribute('href') || link.getAttribute('src') || '').trim().toLowerCase();
            expect(value.startsWith('javascript:'), value).toBe(false);
        }
        expect(current.window.__pwned).toBeUndefined();
    });

    it('loads no remote resource: every image is a data URL', async () => {
        await open(hostileNotebook());
        const sources = [...doc().querySelectorAll('#notebook-viewer img')].map((i) => i.getAttribute('src'));
        expect(sources.length).toBeGreaterThan(0);
        for (const src of sources) expect(src.startsWith('data:image/'), src).toBe(true);
        expect(doc().getElementById('notebook-viewer').innerHTML).not.toContain('evil.example/pixel');
    });

    it('keeps remote links as links that go through the host, and drops script links', async () => {
        await open(hostileNotebook());
        const links = [...doc().querySelectorAll('#nb-cell-1 a')];
        const remote = links.find((a) => a.getAttribute('href') === 'https://example.com');
        expect(remote).toBeTruthy();
        remote.click();
        expect(current.sent.find((m) => m.type === 'openLink')).toEqual({ type: 'openLink', url: 'https://example.com/' });
        expect(links.some((a) => /^javascript:/i.test(a.getAttribute('href') || ''))).toBe(false);
    });

    it('refuses the pixel bomb, the fake PNG and the bad base64 with a note each', async () => {
        await open(hostileNotebook());
        const text = doc().getElementById('nb-cell-2').textContent;
        expect(text).toContain('claims more pixels than the viewer will draw');
        expect(text.match(/Image not shown: its data is not a valid image/g)).toHaveLength(2);
    });

    it('shows markup in output as text, not as elements', async () => {
        await open(hostileNotebook());
        const stream = doc().querySelector('#nb-cell-2 .nb-stdout .nb-text');
        expect(stream.textContent).toContain('<b>not bold</b><img src=x onerror="window.__pwned=17">');
        expect(stream.querySelector('b, img, a')).toBeNull();
        expect(stream.textContent).not.toContain('\u001b');
        const error = doc().querySelector('.nb-error');
        expect(error.textContent).toContain('</pre><script>window.__pwned=20</script>');
        expect(error.querySelector('script, img')).toBeNull();
    });

    it('limits deeply nested JSON to the tree depth', async () => {
        await open(hostileNotebook());
        const depth = Math.max(...[...doc().querySelectorAll('.nb-json details')].map((d) => { let n = 0; for (let e = d; e; e = e.parentElement && e.parentElement.closest('details')) n++; return n; }));
        expect(depth).toBeLessThanOrEqual(13);
        expect(doc().querySelector('.nb-json').textContent).toContain('Nested too deeply');
    });

    it('draws an oversize image string as a refusal without holding the image', async () => {
        const bytes = encode(hostileNotebook({ oversize: true }));
        current = bootViewer({ libs, beforeViewer: (w) => { w.eval(read('mdToc.js')); w.eval(read('mdRich.js')); } });
        current.init('big.ipynb', bytes);
        await rendered();
        expect(doc().getElementById('nb-cell-2').textContent).toContain('Image not shown: it is larger than 10 MB.');
        expect(doc().querySelectorAll('#nb-cells img[src^="data:image/png;base64,AAAA"]')).toHaveLength(0);
    });
});
