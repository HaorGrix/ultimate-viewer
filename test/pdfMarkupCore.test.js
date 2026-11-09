import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { formPdf, annotatedPdf } from '../scripts/pdf-samples.mjs';

const require = createRequire(import.meta.url);
const PDFLib = require('../src/webview/libs/pdf-lib.min.js');
const core = require('../src/webview/pdfMarkupCore.js');

const QUAD = [72, 700, 172, 700, 72, 688, 172, 688];
const mark = (page, kind = 'underline', quads = [QUAD]) => ({ page, kind, quads });

async function sample(pageCount, { objectStreams = true, annots = null } = {}) {
    const doc = await PDFLib.PDFDocument.create();
    for (let n = 0; n < pageCount; n++) doc.addPage([300, 800]);
    if (annots === 'inline') doc.getPage(0).node.set(PDFLib.PDFName.of('Annots'), doc.context.obj([]));
    if (annots === 'indirect') doc.getPage(0).node.set(PDFLib.PDFName.of('Annots'), doc.context.register(doc.context.obj([])));
    return doc.save({ useObjectStreams: objectStreams });
}

/** The annotations each page lists, as { subtype, quads } read back through pdf-lib. */
async function annotationsOf(bytes) {
    const doc = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false });
    const { PDFName, PDFArray, PDFDict, PDFNumber } = PDFLib;
    return core.pageRefs(PDFLib, doc).map((ref) => {
        const list = doc.context.lookupMaybe(doc.context.lookup(ref, PDFDict).get(PDFName.of('Annots')), PDFArray);
        if (!list) return [];
        return list.asArray().map((a) => {
            const d = doc.context.lookup(a, PDFDict);
            return { subtype: String(d.get(PDFName.of('Subtype'))), quads: (doc.context.lookupMaybe(d.get(PDFName.of('QuadPoints')), PDFArray)?.asArray() ?? []).map((n) => (n instanceof PDFNumber ? n.asNumber() : NaN)), ap: d.get(PDFName.of('AP')) !== undefined };
        });
    });
}

describe('quadsFromRects', () => {
    const toPdf = (x, y) => [x, 800 - y];
    it('maps boxes to quads in top-left, top-right, bottom-left, bottom-right order', () => {
        expect(core.quadsFromRects([{ left: 10, top: 20, right: 60, bottom: 32 }], toPdf)).toEqual([[10, 780, 60, 780, 10, 768, 60, 768]]);
    });
    it('drops empty boxes and the outer wrapper of a box that holds another', () => {
        const quads = core.quadsFromRects([{ left: 0, top: 0, right: 200, bottom: 50 }, { left: 10, top: 10, right: 60, bottom: 22 }, { left: 5, top: 5, right: 5, bottom: 30 }], toPdf);
        expect(quads).toHaveLength(1);
        expect(quads[0][0]).toBe(10);
    });
    it('caps the number of boxes', () => {
        const rects = Array.from({ length: 800 }, (_, i) => ({ left: 0, top: i * 20, right: 40, bottom: i * 20 + 10 }));
        expect(core.quadsFromRects(rects, toPdf)).toHaveLength(core.MAX_QUADS);
    });
});

describe('appendMarkups', () => {
    for (const [label, objectStreams] of [['a cross-reference stream', true], ['a cross-reference table', false]]) {
        it(`keeps every original byte and adds an underline to a file with ${label}`, async () => {
            const original = await sample(3, { objectStreams });
            const saved = await core.appendMarkups(PDFLib, original, [mark(2)]);
            expect(Buffer.from(saved.subarray(0, original.length)).equals(Buffer.from(original))).toBe(true);
            expect(saved.length).toBeGreaterThan(original.length);
            expect(Buffer.from(saved.subarray(saved.length - 8)).toString('latin1')).toMatch(/%%EOF\s*$/);
            const found = await annotationsOf(saved);
            expect(found.map((p) => p.length)).toEqual([0, 1, 0]);
            expect(found[1][0]).toMatchObject({ subtype: '/Underline', ap: true });
            expect(found[1][0].quads).toEqual(QUAD);
        });
    }

    it('writes a strikethrough with its own subtype, and several markups on one page', async () => {
        const saved = await core.appendMarkups(PDFLib, await sample(1), [mark(1, 'strikeout'), mark(1, 'underline')]);
        expect((await annotationsOf(saved))[0].map((a) => a.subtype)).toEqual(['/StrikeOut', '/Underline']);
    });

    it('adds to an annotation list that is inline or an indirect object', async () => {
        for (const annots of ['inline', 'indirect']) {
            const saved = await core.appendMarkups(PDFLib, await sample(1, { annots }), [mark(1)]);
            expect((await annotationsOf(saved))[0], annots).toHaveLength(1);
        }
    });

    it('can be applied twice, the second update building on the first', async () => {
        const first = await core.appendMarkups(PDFLib, await sample(2), [mark(1)]);
        const second = await core.appendMarkups(PDFLib, first, [mark(1, 'strikeout'), mark(2)]);
        expect(Buffer.from(second.subarray(0, first.length)).equals(Buffer.from(first))).toBe(true);
        expect((await annotationsOf(second)).map((p) => p.length)).toEqual([2, 1]);
    });

    it('works on files from other producers and keeps their form fields and annotations', async () => {
        for (const original of [new Uint8Array(formPdf()), new Uint8Array(annotatedPdf()), new Uint8Array(readFileSync(join(__dirname, 'e2e', 'samples', 'report.pdf')))]) {
            const before = await annotationsOf(original);
            const saved = await core.appendMarkups(PDFLib, original, [mark(1)]);
            expect(Buffer.from(saved.subarray(0, original.length)).equals(Buffer.from(original))).toBe(true);
            const after = await annotationsOf(saved);
            expect(after[0].length).toBe(before[0].length + 1);
            expect(after[0].slice(0, before[0].length)).toEqual(before[0]);
        }
    });

    it('returns the input untouched when there is nothing to add', async () => {
        const original = await sample(1);
        expect(await core.appendMarkups(PDFLib, original, [])).toBe(original);
    });

    it('refuses a missing page, an unknown kind, empty quads and a password-protected file', async () => {
        const original = await sample(1);
        const code = async (markups, bytes = original) => core.appendMarkups(PDFLib, bytes, markups).then(() => null, (e) => e.code);
        expect(await code([mark(2)])).toBe('no-page');
        expect(await code([{ page: 1, kind: 'wave', quads: [QUAD] }])).toBe('invalid');
        expect(await code([{ page: 1, kind: 'underline', quads: [] }])).toBe('invalid');
        expect(await code([mark(1)], new TextEncoder().encode('%PDF-1.4 nothing here'))).toBe('invalid');
        const doc = await PDFLib.PDFDocument.create();
        doc.addPage([100, 100]);
        doc.context.trailerInfo.Encrypt = doc.context.register(doc.context.obj({ Filter: 'Standard', V: 1, R: 2, O: PDFLib.PDFString.of('x'.repeat(32)), U: PDFLib.PDFString.of('y'.repeat(32)), P: -4 }));
        expect(await code([mark(1)], await doc.save({ useObjectStreams: false }))).toBe('encrypted');
    });
});
