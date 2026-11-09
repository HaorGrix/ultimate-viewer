import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const PDFLib = require('../src/webview/libs/pdf-lib.min.js');
const core = require('../src/webview/pdfPagesCore.js');

/** A document whose page n is (100 + n) points wide, so a page can be told apart after any operation. */
async function sample(pageCount, options = {}) {
    const doc = await PDFLib.PDFDocument.create();
    for (let n = 1; n <= pageCount; n++) doc.addPage([100 + n, 200]);
    if (options.rotate) doc.getPage(0).setRotation(PDFLib.degrees(90));
    return doc.save({ useObjectStreams: options.objectStreams !== false });
}
const widths = async (bytes) => (await PDFLib.PDFDocument.load(bytes)).getPages().map((p) => p.getWidth());
const failure = async (promise) => promise.then(() => null, (error) => error);

describe('parsePageList', () => {
    it('reads numbers, ranges and open ranges, ascending and without repeats', () => {
        expect(core.parsePageList('1-3, 5, 8-', 10)).toEqual({ ok: true, pages: [1, 2, 3, 5, 8, 9, 10] });
        expect(core.parsePageList('-2 4;4', 6)).toEqual({ ok: true, pages: [1, 2, 4] });
        expect(core.parsePageList('7', 7)).toEqual({ ok: true, pages: [7] });
    });
    it('reports what is wrong', () => {
        expect(core.parsePageList('', 5)).toEqual({ ok: false, error: 'empty' });
        expect(core.parsePageList('  ', 5)).toEqual({ ok: false, error: 'empty' });
        for (const bad of ['a', '1-b', '--', '-', '1,,x', '2 3 -', '1.5', '1-2-3']) expect(core.parsePageList(bad, 5), bad).toEqual({ ok: false, error: 'syntax' });
        for (const bad of ['0', '6', '3-2', '1-6', '99999999999999999999']) expect(core.parsePageList(bad, 5), bad).toEqual({ ok: false, error: 'range' });
    });
    it('describes a list with runs collapsed', () => {
        expect(core.describePages([1, 2, 3, 5, 7, 8])).toBe('1-3, 5, 7-8');
        expect(core.describePages([4])).toBe('4');
    });
});

describe('isPermutation', () => {
    it('accepts only a full reordering', () => {
        expect(core.isPermutation([3, 1, 2], 3)).toBe(true);
        expect(core.isPermutation([1, 1, 2], 3)).toBe(false);
        expect(core.isPermutation([1, 2], 3)).toBe(false);
        expect(core.isPermutation([1, 2, 4], 3)).toBe(false);
        expect(core.isPermutation([1, 2, 1.5], 3)).toBe(false);
        expect(core.isPermutation(null, 3)).toBe(false);
    });
});

describe('suggestName', () => {
    it('adds the label before the extension and strips unsafe characters', () => {
        expect(core.suggestName('report.pdf', 'merged')).toBe('report-merged.pdf');
        expect(core.suggestName('a/b:c.PDF', 'pages-2-5')).toBe('a_b_c-pages-2-5.pdf');
        expect(core.suggestName('.hidden.pdf', 'x')).toBe('hidden-x.pdf');
        expect(core.suggestName('', 'x')).toBe('document-x.pdf');
        expect(core.suggestName('x'.repeat(500) + '.pdf', 'y').length).toBeLessThanOrEqual(130);
    });
});

describe('deletePages', () => {
    it('removes exactly the listed pages and leaves the others in order', async () => {
        const out = await core.deletePages(PDFLib, await sample(5), [2, 4]);
        expect(out.pageCount).toBe(3);
        expect(await widths(out.bytes)).toEqual([101, 103, 105]);
    });
    it('works on a file saved without object streams too', async () => {
        const out = await core.deletePages(PDFLib, await sample(3, { objectStreams: false }), [1]);
        expect(await widths(out.bytes)).toEqual([102, 103]);
    });
    it('refuses to remove every page, and an empty or out-of-range selection', async () => {
        const bytes = await sample(2);
        expect((await failure(core.deletePages(PDFLib, bytes, [1, 2]))).code).toBe('all-pages');
        expect((await failure(core.deletePages(PDFLib, bytes, []))).code).toBe('empty-selection');
        expect((await failure(core.deletePages(PDFLib, bytes, [3]))).code).toBe('empty-selection');
    });
    it('does not change the input bytes', async () => {
        const bytes = await sample(3);
        const copy = bytes.slice();
        await core.deletePages(PDFLib, bytes, [2]);
        expect(Buffer.from(bytes).equals(Buffer.from(copy))).toBe(true);
    });
});

describe('rotatePages', () => {
    it('adds to the page rotation and wraps at 360', async () => {
        const out = await core.rotatePages(PDFLib, await sample(3, { rotate: true }), [1, 3], 270);
        const doc = await PDFLib.PDFDocument.load(out.bytes);
        expect(doc.getPages().map((p) => p.getRotation().angle)).toEqual([0, 0, 270]);
    });
    it('keeps the page count and widths', async () => {
        const out = await core.rotatePages(PDFLib, await sample(3), [2], 90);
        expect(await widths(out.bytes)).toEqual([101, 102, 103]);
    });
    it('refuses a rotation that is not 90, 180 or 270', async () => {
        expect((await failure(core.rotatePages(PDFLib, await sample(1), [1], 45))).code).toBe('invalid');
    });
});

describe('extractPages', () => {
    it('copies the listed pages into a new document, in the order given', async () => {
        const out = await core.extractPages(PDFLib, await sample(6), [5, 2, 3]);
        expect(out.pageCount).toBe(3);
        expect(await widths(out.bytes)).toEqual([105, 102, 103]);
    });
    it('does not stamp its own producer or modification date', async () => {
        const out = await core.extractPages(PDFLib, await sample(2), [1]);
        const doc = await PDFLib.PDFDocument.load(out.bytes, { updateMetadata: false });
        expect(doc.getModificationDate()).toBeUndefined();
    });
});

describe('mergeDocuments', () => {
    it('joins documents end to end', async () => {
        const out = await core.mergeDocuments(PDFLib, [{ name: 'a.pdf', bytes: await sample(2) }, { name: 'b.pdf', bytes: await sample(3, { objectStreams: false }) }]);
        expect(out.pageCount).toBe(5);
        expect(await widths(out.bytes)).toEqual([101, 102, 101, 102, 103]);
    });
    it('needs at least two documents and no more than the limit', async () => {
        const one = { name: 'a.pdf', bytes: await sample(1) };
        expect((await failure(core.mergeDocuments(PDFLib, [one]))).code).toBe('invalid');
        const many = Array.from({ length: core.MAX_MERGE_DOCUMENTS + 1 }, () => one);
        expect((await failure(core.mergeDocuments(PDFLib, many))).code).toBe('too-many-files');
    });
    it('names the file that is not a PDF', async () => {
        const error = await failure(core.mergeDocuments(PDFLib, [{ name: 'a.pdf', bytes: await sample(1) }, { name: 'notes.txt', bytes: new TextEncoder().encode('hello') }]));
        expect(error.code).toBe('invalid');
        expect(error.detail).toBe('notes.txt');
    });
    it('refuses inputs whose sizes together pass the limit', async () => {
        const fake = { name: 'big.pdf', bytes: { byteLength: core.MAX_TOTAL_BYTES } };
        const error = await failure(core.mergeDocuments(PDFLib, [fake, { name: 'b.pdf', bytes: await sample(1) }]));
        expect(error.code).toBe('too-large');
    });
});

describe('reorderPages', () => {
    it('puts the pages in the requested order', async () => {
        const out = await core.reorderPages(PDFLib, await sample(4), [4, 1, 3, 2]);
        expect(await widths(out.bytes)).toEqual([104, 101, 103, 102]);
    });
    it('keeps the same page objects, so annotations on a page move with it', async () => {
        const doc = await PDFLib.PDFDocument.create();
        doc.addPage([101, 200]);
        const second = doc.addPage([102, 200]);
        second.node.set(PDFLib.PDFName.of('UVMarker'), PDFLib.PDFString.of('second'));
        const out = await core.reorderPages(PDFLib, await doc.save(), [2, 1]);
        const reread = await PDFLib.PDFDocument.load(out.bytes);
        expect(reread.getPage(0).node.get(PDFLib.PDFName.of('UVMarker')).decodeText()).toBe('second');
    });
    it('refuses anything that is not a full reordering', async () => {
        const bytes = await sample(3);
        for (const order of [[1, 2], [1, 1, 2], [1, 2, 4], 'abc']) expect((await failure(core.reorderPages(PDFLib, bytes, order))).code, JSON.stringify(order)).toBe('bad-order');
    });
});

describe('hostile and protected input', () => {
    it('refuses a password-protected PDF instead of writing a copy without the protection', async () => {
        const doc = await PDFLib.PDFDocument.create();
        doc.addPage([100, 100]);
        const encrypt = doc.context.obj({ Filter: 'Standard', V: 1, R: 2, O: PDFLib.PDFString.of('x'.repeat(32)), U: PDFLib.PDFString.of('y'.repeat(32)), P: -4 });
        doc.context.trailerInfo.Encrypt = doc.context.register(encrypt);
        const bytes = await doc.save({ useObjectStreams: false });
        for (const run of [() => core.deletePages(PDFLib, bytes, [1]), () => core.extractPages(PDFLib, bytes, [1]), () => core.rotatePages(PDFLib, bytes, [1], 90), () => core.reorderPages(PDFLib, bytes, [1])]) {
            expect((await failure(run())).code).toBe('encrypted');
        }
    });
    it('refuses bytes that are not a PDF, empty input and oversize input', async () => {
        expect((await failure(core.extractPages(PDFLib, new TextEncoder().encode('not a pdf at all'), [1]))).code).toBe('invalid');
        expect((await failure(core.extractPages(PDFLib, new Uint8Array(0), [1]))).code).toBe('invalid');
        expect((await failure(core.extractPages(PDFLib, { byteLength: 1 }, [1]))).code).toBe('invalid');
        const huge = new Uint8Array(1);
        Object.defineProperty(huge, 'byteLength', { value: core.MAX_SOURCE_BYTES + 1 });
        expect((await failure(core.extractPages(PDFLib, huge, [1]))).code).toBe('too-large');
    });
});

/** Every indirect object of a saved document as text, to look for content that should not be there. */
async function allObjectText(bytes) {
    const doc = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false });
    return doc.context.enumerateIndirectObjects().map(([, object]) => String(object)).join('\n');
}

/** Two pages. Page 1 carries a secret marker. Page 2 has a link to page 1, a form-field widget and a highlight that names page 1 as its parent. */
async function linkedSample() {
    const doc = await PDFLib.PDFDocument.create();
    const first = doc.addPage([100, 100]);
    first.node.set(PDFLib.PDFName.of('UVSecret'), PDFLib.PDFString.of('page-one-secret'));
    const second = doc.addPage([200, 100]);
    const ctx = doc.context;
    const link = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 10, 10], Dest: [first.ref, 'Fit'], P: first.ref }));
    const web = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [10, 0, 20, 10], A: { S: 'URI', URI: PDFLib.PDFString.of('https://example.com/') } }));
    const script = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [20, 0, 30, 10], A: { S: 'JavaScript', JS: PDFLib.PDFString.of('app.alert(1)') } }));
    const field = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Widget', FT: 'Tx', T: PDFLib.PDFString.of('name'), Rect: [0, 20, 50, 40], P: first.ref }));
    const mark = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Highlight', Rect: [0, 50, 10, 60], P: first.ref }));
    second.node.set(PDFLib.PDFName.of('Annots'), ctx.obj([link, web, script, field, mark]));
    return doc.save();
}

describe('pages that are left out are really gone', () => {
    it('delete leaves no trace of the deleted page in the file', async () => {
        const out = await core.deletePages(PDFLib, await linkedSample(), [1]);
        expect(await allObjectText(out.bytes)).not.toContain('page-one-secret');
        expect(out.pageCount).toBe(1);
    });
    it('extract does not pull in other pages through links, widgets or annotation parents', async () => {
        const out = await core.extractPages(PDFLib, await linkedSample(), [2]);
        const text = await allObjectText(out.bytes);
        expect(text).not.toContain('page-one-secret');
        expect((text.match(/\/Type \/Page\b/g) || []).length).toBe(1);
    });
    it('keeps the web link and the highlight, and reports the form field, the page link and the script action it dropped', async () => {
        const out = await core.extractPages(PDFLib, await linkedSample(), [2]);
        expect(out.dropped).toEqual({ fields: 1, links: 2 });
        const text = await allObjectText(out.bytes);
        expect(text).toContain('https://example.com/');
        expect(text).toContain('/Highlight');
        expect(text).not.toContain('app.alert');
        expect(text).not.toContain('/Widget');
    });
    it('merge applies the same rules to every document it joins', async () => {
        const out = await core.mergeDocuments(PDFLib, [{ name: 'a.pdf', bytes: await linkedSample() }, { name: 'b.pdf', bytes: await sample(1) }]);
        expect(out.pageCount).toBe(3);
        expect(out.dropped.fields).toBe(1);
    });
    it('delete and extract keep the document title and author', async () => {
        const doc = await PDFLib.PDFDocument.create();
        doc.addPage([100, 100]);
        doc.addPage([100, 100]);
        doc.setTitle('Annual report');
        doc.setAuthor('Finance');
        const out = await core.extractPages(PDFLib, await doc.save(), [2]);
        const reread = await PDFLib.PDFDocument.load(out.bytes, { updateMetadata: false });
        expect([reread.getTitle(), reread.getAuthor()]).toEqual(['Annual report', 'Finance']);
    });
    it('rotate and reorder drop nothing', async () => {
        expect((await core.rotatePages(PDFLib, await linkedSample(), [1], 90)).dropped).toEqual({ fields: 0, links: 0 });
        expect((await core.reorderPages(PDFLib, await linkedSample(), [2, 1])).dropped).toEqual({ fields: 0, links: 0 });
    });
});
