import { describe, expect, it } from 'vitest';
import { extract } from '../../src/extract';
import { isConvertibleDocument, lossNotes, markdownToPlain, outputName, renderOutput } from '../../src/convert/documents';
import { fixturePath, ok } from '../extract/helpers';

describe('document conversion rules', () => {
    it('knows the convertible extensions', () => {
        for (const e of ['pdf', 'docx', 'xlsx', 'xls', 'ods', 'csv', 'tsv', 'pptx', 'epub', 'html', 'eml', 'PDF']) expect(isConvertibleDocument(e)).toBe(true);
        for (const e of ['png', 'json', 'zip', 'constructor', '']) expect(isConvertibleDocument(e)).toBe(false);
    });
    it('lists losses honestly and adds flattening for text', () => {
        expect(lossNotes('pdf', 'md').join(' ')).toMatch(/Images/);
        expect(lossNotes('pdf', 'txt').length).toBe(lossNotes('pdf', 'md').length + 1);
        expect(lossNotes('png', 'md')).toEqual([]);
    });
    it('flattens markdown to plain text', () => {
        const md = '# Title\n\n**bold** and *it* and [site](https://a.b)\n\n| A | B |\n| --- | --- |\n| 1 | x\\|y |\n';
        expect(markdownToPlain(md)).toBe('Title\n\nbold and it and site (https://a.b)\n\nA\tB\n1\tx|y\n');
    });
    it('names outputs safely', () => {
        expect(outputName('report.final.pdf', 'md')).toBe('report.final.md');
        expect(outputName('..\\x:y.docx', 'txt')).toBe('_x_y.txt');
        expect(outputName('.pdf', 'md')).toBe('document.md');
        expect(renderOutput('a\n\n\n', 'md')).toBe('a\n');
    });
    it.each(['document.pdf', 'colours.xlsx', 'calc.ods', 'legacy.xls', 'deck.pptx', 'book.epub', 'page.html', 'mail.eml'])('extracts %s into non-empty output', async (name) => {
        const r = ok(await extract(fixturePath(name)));
        expect(renderOutput(r.text, 'md').trim().length).toBeGreaterThan(0);
        expect(renderOutput(r.text, 'txt')).not.toMatch(/^#{1,6} /m);
    });
});
