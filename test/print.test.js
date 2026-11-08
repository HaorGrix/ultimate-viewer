import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const P = createRequire(import.meta.url)('../src/webview/printCore.js');

const rows = (count, height) => Array.from({ length: count }, () => ({ height }));

describe('paginate', () => {
    it('puts blocks that fit on one page and starts a new page when the next block does not fit', () => {
        const { pages, truncated } = P.paginate(rows(10, 100), 450);
        expect(truncated).toBe(false);
        expect(pages.map((p) => p.length)).toEqual([4, 4, 2]);
        expect(pages[1][0].block).toBe(4);
    });
    it('never splits a block that fits a page', () => {
        const { pages } = P.paginate([{ height: 300 }, { height: 300 }, { height: 300 }], 500);
        expect(pages.every((p) => p.every((e) => e.offset === 0 && e.height === 300))).toBe(true);
        expect(pages.length).toBe(3);
    });
    it('keeps a heading with the block after it when both fit a page', () => {
        const { pages } = P.paginate([{ height: 380 }, { height: 40, keepWithNext: true }, { height: 100 }], 500);
        expect(pages[0].map((e) => e.block)).toEqual([0]);
        expect(pages[1].map((e) => e.block)).toEqual([1, 2]);
    });
    it('cuts a block taller than a page into slices that add up to its height', () => {
        const { pages } = P.paginate([{ height: 2300 }], 1000);
        expect(pages.length).toBe(3);
        const slices = pages.flat();
        expect(slices.map((s) => s.offset)).toEqual([0, 1000, 2000]);
        expect(slices.reduce((sum, s) => sum + s.height, 0)).toBe(2300);
    });
    it('cuts a tall code block on line boundaries', () => {
        const { pages } = P.paginate([{ height: 1000 + 12, snap: 20, snapBase: 12 }], 450);
        const slices = pages.flat();
        slices.slice(0, -1).forEach((s) => expect((s.offset + s.height - 12) % 20).toBe(0));
        expect(slices.reduce((sum, s) => sum + s.height, 0)).toBe(1012);
    });
    it('makes room for a repeated table header when rows continue on a new page', () => {
        const blocks = [{ height: 130, firstRow: true, repeatHeader: 30 }, ...Array.from({ length: 9 }, () => ({ height: 100, repeatHeader: 30 }))];
        const { pages } = P.paginate(blocks, 400);
        expect(pages[0].map((e) => e.header)).toEqual([false, false, false]);
        expect(pages[1][0].header).toBe(true);
        pages.slice(1).forEach((page) => {
            const used = page.reduce((sum, e) => sum + e.height, 0) + 30;
            expect(used).toBeLessThanOrEqual(400);
        });
    });
    it('stops at the page budget and says so', () => {
        const { pages, truncated } = P.paginate(rows(100, 500), 500, { maxPages: 7 });
        expect(pages.length).toBe(7);
        expect(truncated).toBe(true);
    });
    it('returns no empty trailing page', () => {
        expect(P.paginate(rows(2, 500), 500).pages.length).toBe(2);
        expect(P.paginate([], 500).pages.length).toBe(1);
    });
});

describe('print file names', () => {
    it('keeps a bare name and replaces the extension with .pdf', () => {
        expect(P.printFileName('report.docx')).toBe('report.pdf');
        expect(P.printFileName('notes.final.md')).toBe('notes.final.pdf');
        expect(P.printFileName('বাংলা নোট.md')).toBe('বাংলা নোট.pdf');
    });
    it('removes folders, control characters and leading dots, and has a fallback', () => {
        expect(P.printFileName('../../etc/passwd.txt')).toBe('.._.._etc_passwd.pdf'.replace(/^\.+/, ''));
        expect(P.printFileName('.hidden.md')).toBe('hidden.pdf');
        expect(P.printFileName('a\u0000b:c?.md')).toBe('a_b_c_.pdf');
        expect(P.printFileName('')).toBe('document.pdf');
        expect(P.printFileName('x'.repeat(300) + '.md').length).toBe(124);
    });
});

describe('PDF writer', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    it('writes a PDF with the pages in order and a title', () => {
        const bytes = P.buildPdf([{ jpeg, width: 10, height: 10 }, { jpeg, width: 20, height: 10, orientation: 'landscape' }], { title: 'Hello' });
        expect(Buffer.from(bytes.subarray(0, 8)).toString('latin1')).toBe('%PDF-1.4');
        expect(P.looksLikePdf(bytes)).toBe(true);
        expect(P.countPages(bytes)).toBe(2);
        const text = Buffer.from(bytes).toString('latin1');
        expect(text).toContain('/Count 2');
        expect(text).toContain('/MediaBox [0 0 841.89 595.28]');
        expect(text).toContain('<FEFF00480065006C006C006F>');
        expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    });
    it('writes a cross-reference table whose offsets point at the objects', () => {
        const bytes = P.buildPdf([{ jpeg, width: 1, height: 1 }]);
        const text = Buffer.from(bytes).toString('latin1');
        const start = Number(/startxref\n(\d+)/.exec(text)[1]);
        expect(text.slice(start, start + 4)).toBe('xref');
        const entries = text.slice(start).split('\n').filter((line) => /^\d{10} 00000 n/.test(line));
        entries.forEach((entry, index) => {
            const at = Number(entry.slice(0, 10));
            expect(text.slice(at, at + String(index + 1).length + 6)).toBe(`${index + 1} 0 obj`);
        });
    });
    it('refuses an empty document', () => {
        expect(() => P.buildPdf([])).toThrow();
    });
    it('recognises a PDF header after leading bytes and refuses other data', () => {
        expect(P.looksLikePdf(new Uint8Array([...Buffer.from('junk\n%PDF-1.7\n....')]))).toBe(true);
        expect(P.looksLikePdf(new Uint8Array(Buffer.from('<html>not a pdf</html>')))).toBe(false);
        expect(P.looksLikePdf(new Uint8Array(0))).toBe(false);
    });
});

describe('printed colours', () => {
    const C = P.PALETTE;
    it('every text and background pair on a print page meets WCAG AA (4.5:1)', () => {
        const pairs = [['text', 'paper'], ['text', 'codeBg'], ['text', 'headBg'], ['muted', 'paper'], ['muted', 'codeBg'], ['link', 'paper'], ['link', 'codeBg'], ['error', 'paper']];
        pairs.forEach(([fg, bg]) => expect(P.contrastRatio(C[fg], C[bg]), fg + ' on ' + bg).toBeGreaterThanOrEqual(4.5));
    });
    it('the contrast formula matches known values', () => {
        expect(P.contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
        expect(P.contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.48, 1);
    });
    it('the print style sheet uses only palette colours', () => {
        const allowed = new Set(Object.values(C));
        const used = P.pageCss().match(/#[0-9a-fA-F]{6}\b/g) || [];
        expect(used.length).toBeGreaterThan(10);
        used.forEach((hex) => expect(allowed.has(hex.toLowerCase()), hex).toBe(true));
    });
    it('the Markdown export palette (light) meets AA for body, muted, links, code and every highlight token', () => {
        const X = createRequire(import.meta.url)('../src/webview/mdExport.js');
        const css = X.exportCss('.p', true);
        const vars = Object.fromEntries([...css.matchAll(/--([a-z]+):(#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]));
        ['fg', 'muted', 'link', 'quote'].forEach((name) => {
            expect(P.contrastRatio(vars[name], vars.bg), name + ' on paper').toBeGreaterThanOrEqual(4.5);
            expect(P.contrastRatio(vars[name], vars.code), name + ' on code').toBeGreaterThanOrEqual(4.5);
        });
        ['k', 'st', 'n', 'c', 't'].forEach((name) => expect(P.contrastRatio(vars[name], vars.code), 'token ' + name).toBeGreaterThanOrEqual(4.5));
    });
});

describe('page sharpness', () => {
    it('draws short documents at 288 dpi and lowers the scale as the page count grows', () => {
        expect(P.scaleFor(1)).toBe(3);
        expect(P.scaleFor(30)).toBe(3);
        expect(P.scaleFor(31)).toBe(2.5);
        expect(P.scaleFor(101)).toBe(2);
        expect(P.scaleFor(250)).toBeGreaterThanOrEqual(2);
    });
});
