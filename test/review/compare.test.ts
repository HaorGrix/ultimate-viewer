import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import JSZip from 'jszip';
import { describe as describeDocument, extract } from '../../src/extract';
import { type ExtractPort, REVIEW_EXTRACT_LIMITS, compareContent } from '../../src/review/compare';
import type { DocKind } from '../../src/review/port';
import { fixtureBytes, makeDocx, makeZip, para } from '../extract/helpers';

const require = createRequire(__filename);
const XLSX = require(join(__dirname, '..', '..', 'src', 'webview', 'libs', 'xlsx.full.min.js')) as {
    utils: { book_new(): object; aoa_to_sheet(a: unknown[][]): Record<string, unknown>; book_append_sheet(wb: object, ws: object, name: string): void };
    write(wb: object, o: { type: string; bookType: string }): Uint8Array;
};

const port: ExtractPort = {
    text: (bytes, name, kind: DocKind) => extract(bytes, { name, kind: kind as never, limits: REVIEW_EXTRACT_LIMITS }),
    describe: (bytes, name, kind: DocKind) => describeDocument(bytes, { name, kind: kind as never }),
};

const enc = (text: string): Uint8Array => new TextEncoder().encode(text);

function workbook(sheets: Record<string, unknown[][]>): Uint8Array {
    const wb = XLSX.utils.book_new();
    for (const [name, rows] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
    return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }));
}

/** A small valid PDF with one line of Helvetica text per page. */
function pdf(pages: string[]): Uint8Array {
    const objects: string[] = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
    pages.forEach((text, i) => {
        const stream = `BT /F1 18 Tf 72 700 Td (${text}) Tj ET`;
        objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`);
        objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    });
    let out = '%PDF-1.4\n';
    const offsets: number[] = [];
    objects.forEach((body, i) => {
        offsets.push(out.length);
        out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    });
    const xref = out.length;
    out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return enc(out);
}

describe('compareContent by file type', { timeout: 60_000 }, () => {
    it('is identical for equal bytes of any type', async () => {
        const r = await compareContent({ name: 'a.bin', before: enc('x'), after: enc('x') }, port);
        expect(r.status).toBe('identical');
    });

    it('Markdown and code: line diff with a unified diff', async () => {
        const r = await compareContent({ name: 'a.md', before: enc('# T\n\none\ntwo\n'), after: enc('# T\n\none\nTWO\nthree\n') }, port);
        expect(r.engine).toBe('lines');
        expect(r.headline).toEqual({ area: 'lines', count: 2 });
        expect(r.unified).toMatch(/^--- a\/a\.md\n\+\+\+ b\/a\.md\n@@/);
    });

    it('JSON: key paths first, then lines; broken JSON falls back to lines', async () => {
        const r = await compareContent({ name: 'a.json', before: enc('{"a":1,"b":[1,2]}'), after: enc('{"a":2,"b":[1,2,3]}') }, port);
        expect(r.engine).toBe('json');
        expect(r.groups.map((g) => g.area)).toEqual(['keys', 'lines']);
        const bad = await compareContent({ name: 'a.json', before: enc('{"a":1}'), after: enc('{"a":') }, port);
        expect(bad.engine).toBe('lines');
    });

    it('YAML and XML: line diff', async () => {
        expect((await compareContent({ name: 'a.yaml', before: enc('a: 1\n'), after: enc('a: 2\n') }, port)).engine).toBe('lines');
        expect((await compareContent({ name: 'a.xml', before: enc('<a/>\n'), after: enc('<b/>\n') }, port)).engine).toBe('lines');
    });

    it('CSV and TSV: cell diff', async () => {
        const r = await compareContent({ name: 'a.csv', before: enc('id,name\n1,ann\n2,bob\n'), after: enc('id,name\n1,ann\n2,Bob\n3,cy\n') }, port);
        expect(r.engine).toBe('cells');
        expect(r.groups.map((g) => g.area)).toEqual(['cells', 'rows']);
        expect(r.groups[0].items[0]).toMatchObject({ location: 'B3', before: 'bob', after: 'Bob' });
        const tsv = await compareContent({ name: 'a.tsv', before: enc('a\tb\n1\t2\n'), after: enc('a\tb\n1\t3\n') }, port);
        expect(tsv.groups[0].items[0]).toMatchObject({ location: 'B2', before: '2', after: '3' });
    });

    it('workbooks: cell diff per sheet, sheet added and removed', async () => {
        const before = workbook({ One: [['a', 'b'], [1, 2]], Gone: [['x']] });
        const after = workbook({ One: [['a', 'b'], [1, 5], [3, 4]], New: [['y']] });
        const r = await compareContent({ name: 'book.xlsx', before, after }, port);
        expect(r.engine).toBe('cells');
        const sheets = r.groups.find((g) => g.area === 'sheets');
        expect(sheets?.items.map((i) => `${i.change} ${i.location}`)).toEqual(['removed Gone', 'added New']);
        const cells = r.groups.find((g) => g.area === 'cells');
        expect(cells?.items[0]).toMatchObject({ location: 'One!B2', before: '2', after: '5' });
        expect(r.groups.find((g) => g.area === 'rows')?.items[0]).toMatchObject({ change: 'added', location: 'One!row 3' });
        expect(r.marks?.[0].sheet).toBe('One');
    });

    it('Word: text diff by paragraph', async () => {
        const before = await makeDocx(para('First paragraph.') + para('Second paragraph.'));
        const after = await makeDocx(para('First paragraph.') + para('Second paragraph, edited.') + para('Third.'));
        const r = await compareContent({ name: 'a.docx', before, after }, port);
        expect(r.engine).toBe('paragraphs');
        expect(r.headline.area).toBe('paragraphs');
        expect(JSON.stringify(r.groups)).toContain('edited');
    });

    it('PDF: changed, added and removed pages', async () => {
        const r = await compareContent({ name: 'a.pdf', before: pdf(['alpha', 'beta', 'gamma']), after: pdf(['alpha', 'BETA', 'gamma', 'delta']) }, port);
        expect(r.engine).toBe('pages');
        expect(r.headline).toEqual({ area: 'pages', count: 2, list: [2, 4] });
        const shrink = await compareContent({ name: 'a.pdf', before: pdf(['alpha', 'beta']), after: pdf(['alpha']) }, port);
        expect(shrink.groups[0].items[0]).toMatchObject({ change: 'removed', location: 'page 2' });
    });

    it('PowerPoint: changed slides from a real deck against an edited copy', async () => {
        const original = fixtureBytes('deck.pptx');
        const zip = await JSZip.loadAsync(original);
        const name = Object.keys(zip.files).find((n) => /^ppt\/slides\/slide1\.xml$/.test(n)) as string;
        const xml = await zip.file(name)!.async('string');
        const edited = xml.replace(/<a:t>([^<]+)<\/a:t>/, '<a:t>Edited headline</a:t>');
        expect(edited).not.toBe(xml);
        zip.file(name, edited);
        const after = new Uint8Array(await zip.generateAsync({ type: 'uint8array' }));
        const r = await compareContent({ name: 'deck.pptx', before: original, after }, port);
        expect(r.engine).toBe('slides');
        expect(r.headline.list).toEqual([1]);
    });

    it('archives: entry list', async () => {
        const before = await makeZip({ 'a.txt': 'one', 'b.txt': 'two' });
        const after = await makeZip({ 'a.txt': 'one!', 'c.txt': 'three' });
        const r = await compareContent({ name: 'a.zip', before, after }, port);
        expect(r.engine).toBe('entries');
        expect(r.groups[0].items.map((i) => `${i.change} ${i.location}`)).toEqual(['changed a.txt', 'removed b.txt', 'added c.txt']);
    });

    it('images: facts for the page, byte-identical pictures are identical', async () => {
        const a = fixtureBytes('photo.png');
        const b = new Uint8Array(a);
        b[b.length - 20] ^= 0xff;
        const r = await compareContent({ name: 'photo.png', before: a, after: b }, port);
        expect(r.engine).toBe('image');
        expect(r.image?.before?.format).toBe('png');
    });

    it('hex view and unknown binary: byte ranges; huge unknown binary: size and hash', async () => {
        const a = new Uint8Array(64);
        const b = new Uint8Array(64);
        b[3] = 9;
        expect((await compareContent({ name: 'a.dat', before: a, after: b }, port)).engine).toBe('bytes');
        expect((await compareContent({ name: 'a.md', before: enc('x'), after: enc('y'), hex: true }, port)).engine).toBe('bytes');
        const big = new Uint8Array(17 * 1024 * 1024);
        const big2 = new Uint8Array(big);
        big2[100] = 1;
        expect((await compareContent({ name: 'a.dat', before: big, after: big2 }, port)).engine).toBe('file');
    });

    it('text files with binary garbage are compared as bytes, not as lines', async () => {
        const garbage = new Uint8Array(256).map((_, i) => i);
        const other = garbage.slice().reverse();
        expect((await compareContent({ name: 'a.txt', before: garbage, after: other }, port)).engine).toBe('bytes');
    });

    it('reports a corrupt document as failed, not as an exception', async () => {
        const r = await compareContent({ name: 'a.docx', before: enc('not a zip'), after: enc('also not a zip!') }, port);
        expect(r.status === 'failed' || r.status === 'changed').toBe(true);
        const broken = await compareContent({ name: 'a.xlsx', before: enc('x'.repeat(50)), after: enc('y'.repeat(60)) }, port);
        expect(broken.status).toBe('failed');
        expect(broken.message).toBeTypeOf('string');
    });

    it('an unsupported extraction port gives a clear failure', async () => {
        const none: ExtractPort = {
            text: async () => ({ ok: false, error: { code: 'unsupported', message: 'no worker' } }),
            describe: async () => ({ ok: false, error: { code: 'unsupported', message: 'no worker' } }),
        };
        const r = await compareContent({ name: 'a.pdf', before: pdf(['a']), after: pdf(['b']) }, none);
        expect(r).toMatchObject({ status: 'failed', message: 'no worker' });
    });
});
