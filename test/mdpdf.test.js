import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const P = require('../src/webview/mdPdf.js');
const { JSDOM } = require('jsdom');
const UVMarkdownToc = require('../src/webview/mdToc.js');

const H = 1000;
const block = (height, extra = {}) => ({ height, ...extra });
/** A table-like block: `n` rows of `row` pixels with `head` pixels that repeat on every piece. */
const rows = (n, row, head) => block(head + n * row, { count: n, chunkHeight: (a, b) => head + (b - a) * row });
const pieceHeight = (blocks, piece) => {
    const b = blocks[piece.index];
    if (typeof piece.from === 'number') return b.chunkHeight(piece.from, piece.to);
    if (typeof piece.clipTop === 'number') return piece.clipHeight;
    return b.height;
};

describe('planPages', () => {
    it('packs blocks in order and starts a new page when the next one does not fit', () => {
        const blocks = [block(400), block(400), block(400), block(100)];
        const pages = P.planPages(blocks, H);
        expect(pages.map((p) => p.map((x) => x.index))).toEqual([[0, 1], [2, 3]]);
    });

    it('never puts more than a page height on a page, and covers every block exactly', () => {
        const blocks = Array.from({ length: 300 }, (_, i) => (i % 17 === 0 ? rows(70, 31, 40) : i % 5 === 0 ? block(2600) : block(60 + (i % 9) * 40, { keep: i % 7 === 0 })));
        const pages = P.planPages(blocks, H);
        for (const page of pages) expect(page.reduce((sum, piece) => sum + pieceHeight(blocks, piece), 0)).toBeLessThanOrEqual(H);
        blocks.forEach((b, i) => {
            const own = pages.flat().filter((piece) => piece.index === i);
            if (typeof own[0].from === 'number') {
                expect(own[0].from).toBe(0);
                own.forEach((piece, k) => k && expect(piece.from).toBe(own[k - 1].to));
                expect(own[own.length - 1].to).toBe(b.count);
            } else if (typeof own[0].clipTop === 'number') {
                expect(own.reduce((sum, piece) => sum + piece.clipHeight, 0)).toBe(b.height);
                expect(own[0].clipTop).toBe(0);
            } else {
                expect(own).toHaveLength(1);
            }
        });
    });

    it('keeps a heading with the start of the next block', () => {
        const blocks = [block(900), block(60, { keep: true }), block(300)];
        const pages = P.planPages(blocks, H);
        expect(pages.map((p) => p.map((x) => x.index))).toEqual([[0], [1, 2]]);
    });

    it('keeps a chain of headings together, and a heading with the first rows of a long table', () => {
        const chain = P.planPages([block(850), block(50, { keep: true }), block(50, { keep: true }), block(100)], H);
        expect(chain.map((p) => p.map((x) => x.index))).toEqual([[0], [1, 2, 3]]);
        const blocks = [block(900), block(60, { keep: true }), rows(100, 30, 40)];
        const pages = P.planPages(blocks, H);
        expect(pages[0].map((x) => x.index)).toEqual([0]);
        expect(pages[1].map((x) => x.index)).toEqual([1, 2]);
    });

    it('splits a long table between rows, repeating the header, with no row cut and no lone last row', () => {
        const blocks = [rows(100, 30, 40)];
        const pages = P.planPages(blocks, H);
        expect(pages.length).toBe(4);
        let next = 0;
        for (const page of pages) {
            expect(page).toHaveLength(1);
            expect(page[0].from).toBe(next);
            expect(Number.isInteger(page[0].to)).toBe(true);
            expect(pieceHeight(blocks, page[0])).toBeLessThanOrEqual(H);
            next = page[0].to;
        }
        expect(next).toBe(100);
        const last = pages[pages.length - 1][0];
        expect(last.to - last.from).toBeGreaterThanOrEqual(2);
    });

    it('starts a long table on the next page when fewer than two rows would fit', () => {
        const blocks = [block(960), rows(40, 30, 40)];
        const pages = P.planPages(blocks, H);
        expect(pages[0].map((x) => x.index)).toEqual([0]);
        expect(pages[1][0]).toMatchObject({ index: 1, from: 0 });
    });

    it('moves a block that fits a page whole to the next page instead of cutting it', () => {
        const pages = P.planPages([block(700), block(600)], H);
        expect(pages).toEqual([[{ index: 0 }], [{ index: 1 }]]);
    });

    it('cuts a tall block without units by height, in order, over whole pages', () => {
        const blocks = [block(300), block(2500)];
        const pages = P.planPages(blocks, H);
        const clips = pages.flat().filter((piece) => piece.index === 1);
        expect(clips.map((c) => [c.clipTop, c.clipHeight])).toEqual([[0, 700], [700, 1000], [1700, 800]]);
    });

    it('returns one empty page for an empty document and no trailing empty page', () => {
        expect(P.planPages([], H)).toEqual([[]]);
        const pages = P.planPages([block(1000)], H);
        expect(pages).toHaveLength(1);
    });

    it('stops at the page cap with a typed error', () => {
        const blocks = Array.from({ length: 50 }, () => block(900));
        expect(() => P.planPages(blocks, H, { maxPages: 10 })).toThrow(P.PdfPlanError);
        try { P.planPages(blocks, H, { maxPages: 10 }); } catch (error) { expect(error.code).toBe('too-many-pages'); }
        expect(P.planPages(blocks.slice(0, 10), H, { maxPages: 10 })).toHaveLength(10);
    });

    it('plans 2,000 pages in well under a second (the work cap is reachable)', () => {
        const blocks = Array.from({ length: 2000 }, () => block(900));
        const started = Date.now();
        expect(P.planPages(blocks, H)).toHaveLength(2000);
        expect(() => P.planPages([...blocks, block(900)], H)).toThrow(/more than 2000 pages/);
        expect(Date.now() - started).toBeLessThan(1000);
    });

    it('rejects a page too short to lay out', () => {
        expect(() => P.planPages([block(10)], 20)).toThrow(RangeError);
    });
});

describe('limits and geometry', () => {
    it('states the work cap', () => {
        expect(P.LIMITS.maxPages).toBe(2000);
        expect(P.LIMITS.maxOutputBytes).toBe(150 * 1024 * 1024);
    });
    it('refuses output past the byte cap and says so', () => {
        expect(P.addOutputBytes(1000, 500)).toBe(1500);
        expect(() => P.addOutputBytes(P.LIMITS.maxOutputBytes - 10, 11)).toThrow(P.PdfPlanError);
        try { P.addOutputBytes(P.LIMITS.maxOutputBytes, 1); } catch (error) { expect(error.code).toBe('too-big'); }
    });
    it('gives A4 and Letter page boxes with the same margins', () => {
        const a4 = P.pageGeometry('a4');
        const letter = P.pageGeometry('letter');
        expect([a4.pageWidthPx, a4.pageHeightPx]).toEqual([794, 1123]);
        expect([letter.pageWidthPx, letter.pageHeightPx]).toEqual([816, 1056]);
        expect(a4.contentWidthPx).toBe(794 - 2 * 45);
        expect(a4.sidePx).toBe(letter.sidePx);
        expect(a4.contentHeightPx).toBeLessThan(a4.pageHeightPx - a4.topPx - a4.bottomPx + 1);
        expect(P.pageGeometry('nonsense').paper).toBe('a4');
    });
    it('chooses Letter only for the regions that use it', () => {
        expect(P.paperForLanguage('en-US')).toBe('letter');
        expect(P.paperForLanguage('en-GB')).toBe('a4');
        expect(P.paperForLanguage('bn')).toBe('a4');
        expect(P.paperForLanguage(undefined)).toBe('a4');
    });
    it('lowers the raster scale and quality as a document grows so the output stays inside the cap', () => {
        expect(P.renderSettings(10)).toEqual({ scale: 3, quality: 0.92 });
        expect(P.renderSettings(40)).toEqual({ scale: 2.5, quality: 0.9 });
        expect(P.renderSettings(150).scale).toBe(2);
        expect(P.renderSettings(600).scale).toBe(1.5);
        expect(P.renderSettings(2000)).toEqual({ scale: 1.25, quality: 0.75 });
    });
});

describe('documentMeta', () => {
    it('uses the front matter title and author', () => {
        const { data } = UVMarkdownToc.parseFrontMatter('---\ntitle: My Report\nauthor: Ann Lee\n---\n\n# Body\n');
        expect(P.documentMeta(data, 'file')).toEqual({ title: 'My Report', author: 'Ann Lee' });
    });
    it('falls back to the file name without front matter, with an empty title, or with a malformed block', () => {
        expect(P.documentMeta(null, 'notes')).toEqual({ title: 'notes', author: '' });
        const empty = UVMarkdownToc.parseFrontMatter('---\ndraft: true\n---\n\ntext');
        expect(P.documentMeta(empty.data, 'notes').title).toBe('notes');
        const bad = UVMarkdownToc.parseFrontMatter('---\ntitle: One\nthis is { not yaml\n---\n\ntext');
        expect(bad.data).toBeNull();
        expect(P.documentMeta(bad.data, 'notes')).toEqual({ title: 'notes', author: '' });
        expect(P.documentMeta(null, '')).toEqual({ title: 'Document', author: '' });
    });
    it('keeps markup as text, strips control characters and cuts long values', () => {
        const hostile = '<img src=x onerror=alert(1)>\u0000\u202e\n<script>x</script>';
        const meta = P.documentMeta({ title: hostile, author: ['A', 'B'] }, 'f');
        expect(meta.title).toContain('<img src=x onerror=alert(1)>');
        // eslint-disable-next-line no-control-regex
        expect(meta.title).not.toMatch(/[\u0000-\u001f\u2028\u2029]/);
        expect(meta.author).toBe('A, B');
        expect(P.documentMeta({ title: 'x'.repeat(5000) }, 'f').title).toHaveLength(200);
    });
});

describe('measureBlocks (layout-free parts)', () => {
    it('is exported for the browser composer', () => {
        expect(typeof P.measureBlocks).toBe('function');
        const dom = new JSDOM('<body><div id="c"><h2>A</h2><p>b</p></div></body>');
        const blocks = P.measureBlocks(dom.window.document.getElementById('c'), 1000);
        expect(blocks.map((b) => b.keep)).toEqual([true, false]);
    });
});
