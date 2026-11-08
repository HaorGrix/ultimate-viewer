import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';

const require = createRequire(import.meta.url);
const S = require('../src/webview/mdSlides.js');
const t = (key, vars) => (vars ? key.replace(/\{(\w+)\}/g, (m, n) => String(vars[n])) : key);

describe('splitSlides', () => {
    it('splits at horizontal rules and level 1 and 2 headings, and drops empty slides', () => {
        const { slides } = S.splitSlides('# One\n\ntext\n\n---\n\n***\n\n## Two\n\nmore\n\n### Sub stays\n\n___\n\nlast');
        expect(slides.map((s) => s.source)).toEqual(['# One\n\ntext', '## Two\n\nmore\n\n### Sub stays', 'last']);
    });
    it('treats a dash line under text as a heading underline, not a separator', () => {
        const { slides } = S.splitSlides('Title\n---\n\nbody\n\n---\n\nnext');
        expect(slides.map((s) => s.source)).toEqual(['Title\n---\n\nbody', 'next']);
    });
    it('ignores separators and headings inside code fences and math', () => {
        const { slides } = S.splitSlides('# A\n\n```md\n---\n# not a slide\n```\n\n$$\n---\n$$\n\n~~~\n---\n~~~\n');
        expect(slides.length).toBe(1);
    });
    it('keeps a fence open until a matching close of at least the same length', () => {
        const { slides } = S.splitSlides('````\n```\n---\n````\n\n---\n\nb');
        expect(slides.map((s) => s.source)).toEqual(['````\n```\n---\n````', 'b']);
    });
    it('removes speaker notes from the slide and keeps them aside', () => {
        const { slides } = S.splitSlides('# A\n\nvisible\n\nNote: say hello\nand wait\n\nafter\n\n<!-- notes: remember the demo -->\n\n<!--\nnotes: multi\nline -->\n---\n# B');
        expect(slides[0].source).not.toMatch(/hello|demo|multi|Note/);
        expect(slides[0].source).toContain('visible');
        expect(slides[0].source).toContain('after');
        expect(slides[0].notes).toContain('say hello');
        expect(slides[0].notes).toContain('remember the demo');
        expect(slides[1].source).toBe('# B');
    });
    it('handles CRLF and caps the slide count', () => {
        expect(S.splitSlides('# a\r\n\r\n---\r\n# b').slides.length).toBe(2);
        const many = Array.from({ length: S.MAX_SLIDES + 5 }, (_, i) => `# s${i}`).join('\n\n');
        const result = S.splitSlides(many);
        expect(result.slides.length).toBe(S.MAX_SLIDES);
        expect(result.truncated).toBe(true);
    });
    it('returns no slides for an empty document', () => {
        expect(S.splitSlides('  \n\n').slides).toEqual([]);
    });
});

describe('keys', () => {
    const key = (k, extra = {}) => S.actionForKey(Object.assign({ key: k }, extra));
    it('maps the documented keys', () => {
        expect(['ArrowRight', 'ArrowDown', 'PageDown', ' '].map((k) => key(k))).toEqual(['next', 'next', 'next', 'next']);
        expect(['ArrowLeft', 'ArrowUp', 'PageUp'].map((k) => key(k))).toEqual(['previous', 'previous', 'previous']);
        expect([key('Home'), key('End'), key('f'), key('F'), key('Escape')]).toEqual(['first', 'last', 'fullscreen', 'fullscreen', 'close']);
        expect(key('x')).toBeNull();
    });
    it('leaves browser and editor shortcuts alone', () => {
        expect(key('ArrowRight', { ctrlKey: true })).toBeNull();
        expect(key('f', { metaKey: true })).toBeNull();
        expect(key('f', { altKey: true })).toBeNull();
    });
});

describe('openSlideshow', () => {
    function open(count = 3) {
        const dom = new JSDOM('<!DOCTYPE html><body><button id="opener">go</button></body>');
        const doc = dom.window.document;
        doc.getElementById('opener').focus();
        const closed = [];
        const show = S.openSlideshow(doc, { slides: Array.from({ length: count }, (_, i) => ({ html: `<h1>Slide ${i + 1}</h1>` })), t, onClose: () => closed.push(true) });
        const press = (k) => doc.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
        return { doc, show, press, closed };
    }
    it('shows one slide at a time with an accessible position and progress', () => {
        const { doc, show } = open();
        expect(doc.querySelectorAll('.uv-slide:not([hidden])').length).toBe(1);
        expect(doc.querySelector('[role=dialog]').getAttribute('aria-modal')).toBe('true');
        expect(doc.querySelector('.uv-slides-position').textContent).toBe('Slide 1 of 3');
        expect(doc.querySelector('[role=progressbar]').getAttribute('aria-valuenow')).toBe('1');
        expect(show.index()).toBe(0);
    });
    it('steps with the keyboard and stops at both ends', () => {
        const { doc, show, press } = open();
        press('ArrowRight'); press('ArrowRight'); press('ArrowRight');
        expect(show.index()).toBe(2);
        expect(doc.querySelector('.uv-slide:not([hidden])').textContent).toBe('Slide 3');
        expect(doc.querySelector('[aria-label="Next slide"]').disabled).toBe(true);
        press('Home'); expect(show.index()).toBe(0);
        press('End'); expect(show.index()).toBe(2);
        press('ArrowLeft'); expect(show.index()).toBe(1);
        expect(doc.querySelector('.uv-slides-progress-fill').style.width).toBe('50%');
    });
    it('closes on Escape, removes itself and gives focus back', () => {
        const { doc, press, closed } = open();
        press('Escape');
        expect(doc.querySelector('.uv-slides')).toBeNull();
        expect(closed).toEqual([true]);
        expect(doc.activeElement.id).toBe('opener');
        press('ArrowRight');
    });
    it('does not show speaker notes anywhere', () => {
        const { doc } = open();
        expect(doc.body.textContent).not.toMatch(/notes/i);
    });
});
