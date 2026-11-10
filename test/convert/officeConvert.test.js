import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const C = require('../../src/webview/engines/convert/officeConvert.js');
const JSZip = require('../../src/webview/libs/jszip.min.js');
const XLSX = require('../../src/webview/libs/xlsx.full.min.js');
const B = require('../helpers/legacyBuilders.js');

const dec = (b) => new TextDecoder().decode(b);
const fixture = (name) => new Uint8Array(readFileSync(join(__dirname, '..', 'fixtures', 'legacy', name)));
const zipOf = async (files) => { const z = new JSZip(); for (const [n, b] of Object.entries(files)) z.file(n, b); return z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }); };
const text = async (ext, format, bytes) => { const r = await C.convert(ext, format, bytes); if (!r.ok) throw new Error(r.error.message); return dec(r.data); };

const slideXml = (title, body) => '<p:sld xmlns:p="p" xmlns:a="a"><p:cSld><p:spTree>'
    + '<p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>' + title + '</a:t></a:r></a:p></p:txBody></p:sp>'
    + '<p:sp><p:nvSpPr><p:nvPr><p:ph type="sldNum"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>7</a:t></a:r></a:p></p:txBody></p:sp>'
    + '<p:sp><p:txBody><a:p><a:r><a:t>' + body + '</a:t></a:r><a:br/><a:r><a:t>second line</a:t></a:r></a:p></p:txBody></p:sp>'
    + '</p:spTree></p:cSld></p:sld>';
const rels = (items) => '<Relationships>' + items.map(([id, type, target]) => '<Relationship Id="' + id + '" Type="http://x/' + type + '" Target="' + target + '"/>').join('') + '</Relationships>';

async function pptx() {
    return zipOf({
        'ppt/presentation.xml': '<p:presentation xmlns:p="p" xmlns:r="r"><p:sldIdLst><p:sldId id="1" r:id="rId2"/><p:sldId id="2" r:id="rId1"/></p:sldIdLst></p:presentation>',
        'ppt/_rels/presentation.xml.rels': rels([['rId1', 'slide', 'slides/slide1.xml'], ['rId2', 'slide', 'slides/slide2.xml']]),
        'ppt/slides/slide1.xml': slideXml('Alpha', 'a &amp; b'),
        'ppt/slides/slide2.xml': slideXml('Beta', 'beta body'),
        'ppt/slides/_rels/slide2.xml.rels': rels([['rId1', 'notesSlide', '../notesSlides/notesSlide2.xml']]),
        'ppt/notesSlides/notesSlide2.xml': '<p:notes xmlns:p="p" xmlns:a="a"><p:sp><p:nvSpPr><p:nvPr><p:ph type="body"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Say hello</a:t></a:r></a:p></p:txBody></p:sp></p:notes>',
    });
}

describe('what is offered', () => {
    it('lists targets per type and none for others', () => {
        expect(C.targetsFor('pptx').map((t) => t.format)).toEqual(['txt', 'md', 'html', 'csv', 'json']);
        expect(C.targetsFor('xlsb').map((t) => t.format)).toEqual(['csv-zip', 'json']);
        expect(C.targetsFor('msg').map((t) => t.format)).toEqual(['txt', 'md', 'html', 'eml']);
        expect(C.targetsFor('docx')).toEqual([]);
    });

    it('refuses unknown, wrong-target and empty input without throwing', async () => {
        expect((await C.convert('exe', 'txt', new Uint8Array(3))).ok).toBe(false);
        expect((await C.convert('pptx', 'csv-zip', new Uint8Array(3))).ok).toBe(false);
        expect((await C.convert('pptx', 'txt', new Uint8Array(0))).error.message).toMatch(/empty/);
    });
});

describe('PowerPoint (OOXML)', () => {
    it('follows slide order, takes titles, text and notes, skips slide numbers', async () => {
        const r = JSON.parse(await text('pptx', 'json', await pptx()));
        expect(r.slides.map((s) => s.title)).toEqual(['Beta', 'Alpha']);
        expect(r.slides[0].text).toEqual(['beta body\nsecond line']);
        expect(r.slides[0].notes).toEqual(['Say hello']);
        expect(r.slides[1].text).toEqual(['a & b\nsecond line']);
    });

    it('writes CSV with slide, title, text and notes, and Markdown with headings', async () => {
        const csv = await text('ppsx', 'csv', await pptx());
        expect(csv).toContain('slide,title,text,notes');
        expect(csv).toContain('1,Beta,"beta body\nsecond line",Say hello');
        expect(await text('pptm', 'md', await pptx())).toContain('## Slide 1: Beta');
        expect(await text('potx', 'html', await pptx())).toMatch(/^<!DOCTYPE html>/);
    });

    it('lists what is lost', async () => {
        const r = await C.convert('pptx', 'txt', await pptx());
        expect(r.warnings.join(' ')).toMatch(/animations/);
    });

    it('guards CSV cells that start like formulas', async () => {
        const z = await zipOf({
            'ppt/presentation.xml': '<p:presentation xmlns:p="p" xmlns:r="r"><p:sldIdLst><p:sldId r:id="rId1"/></p:sldIdLst></p:presentation>',
            'ppt/_rels/presentation.xml.rels': rels([['rId1', 'slide', 'slides/slide1.xml']]),
            'ppt/slides/slide1.xml': slideXml('=HYPERLINK(1)', 'x'),
        });
        expect(await text('pptx', 'csv', z)).toContain("'=HYPERLINK(1)");
    });

    it('rejects a zip that is not a presentation, a truncated file and an entity bomb', async () => {
        expect((await C.convert('pptx', 'txt', await zipOf({ 'a.txt': 'x' }))).error.code).toBe('not-doc');
        const good = await pptx();
        expect((await C.convert('pptx', 'txt', good.subarray(0, good.length - 40))).ok).toBe(false);
        const bomb = await zipOf({
            'ppt/presentation.xml': '<!DOCTYPE x [<!ENTITY a "aaaa">]><p:presentation xmlns:p="p"/>',
            'ppt/slides/slide1.xml': slideXml('t', 'b'),
        });
        expect((await C.convert('pptx', 'txt', bomb)).error.code).toBe('entity');
    });
});

describe('OpenDocument presentation', () => {
    it('reads titles, text and notes per page', async () => {
        const z = await zipOf({
            'content.xml': '<office:document-content><draw:page draw:name="p1"><draw:frame presentation:class="title"><text:p>Intro</text:p></draw:frame>'
                + '<draw:frame presentation:class="outline"><text:p>Point <text:span>one</text:span><text:line-break/>next</text:p></draw:frame>'
                + '<presentation:notes><draw:frame presentation:class="notes"><text:p>Remember</text:p></draw:frame></presentation:notes></draw:page></office:document-content>',
        });
        const r = JSON.parse(await text('odp', 'json', z));
        expect(r.slides).toEqual([{ slide: 1, title: 'Intro', text: ['Point one\nnext'], notes: ['Remember'] }]);
    });
});

describe('PowerPoint 97, Word 97, Outlook and e-books (legacy readers)', () => {
    it('converts ppt with slides and unmatched notes', async () => {
        const stream = B.pptStream([[[0, 'First title'], [1, 'Body one', true]]], [[[2, 'Speaker note']]]);
        const file = B.buildCfb([{ name: 'PowerPoint Document', data: stream }]);
        const md = await text('ppt', 'md', file);
        expect(md).toContain('Slide 1: First title');
        expect(md).toContain('Body one');
        expect(md).toContain('Speaker note');
        const r = await C.convert('pps', 'csv', file);
        expect(r.warnings.join(' ')).toMatch(/not matched/);
    });

    it('converts the sample doc and the sample fb2', async () => {
        expect((await text('doc', 'txt', fixture('sample.doc'))).length).toBeGreaterThan(5);
        expect((await text('fb2', 'html', fixture('sample.fb2'))).length).toBeGreaterThan(50);
    });

    it('converts a MOBI book', async () => {
        const html = '<html><body><h1>One</h1><p>First text.</p><mbp:pagebreak/><h2>Two</h2><p>Second text.</p></body></html>';
        const t = await text('mobi', 'txt', B.buildMobi(html, 1));
        expect(t).toContain('First text.');
        expect(t).toContain('Second text.');
    });

    it('converts an Outlook message to text, Markdown and mail-style text', async () => {
        const msg = B.buildMsg({ '0037': 'Quarterly plan', '0C1A': 'Sam', '0C1F': 'sam@example.invalid', '0E04': 'Rita', 1000: 'Hello Rita.\r\n\r\nSee attached.' }, [{ name: 'plan.xlsx', data: new Uint8Array(2048) }]);
        const t = await text('msg', 'txt', msg);
        expect(t).toContain('Subject: Quarterly plan');
        expect(t).toContain('Attachments:\n- plan.xlsx (2048 bytes)');
        const eml = await text('msg', 'eml', msg);
        expect(eml).toContain('From: Sam <sam@example.invalid>\r\n');
        expect(eml).toContain('MIME-Version: 1.0\r\n');
        expect(await text('msg', 'md', msg)).toContain('# Quarterly plan');
        expect((await C.convert('msg', 'eml', msg)).ext).toBe('txt');
    });

    it('fails cleanly on truncated and wrong files', async () => {
        const stream = B.pptStream([[[0, 'T']]], []);
        const file = B.buildCfb([{ name: 'PowerPoint Document', data: stream }]);
        expect((await C.convert('ppt', 'txt', file.subarray(0, 100))).ok).toBe(false);
        expect((await C.convert('doc', 'txt', new Uint8Array(900).fill(7))).ok).toBe(false);
        expect((await C.convert('msg', 'txt', B.ascii('not a message at all'))).ok).toBe(false);
    });
});

describe('Visio and iWork', () => {
    it('converts Visio shape text per page to CSV', async () => {
        const z = await zipOf({
            'visio/pages/pages.xml': '<Pages><Page ID="0" Name="Plan"><Rel r:id="rId1"/></Page></Pages>',
            'visio/pages/_rels/pages.xml.rels': '<Relationships><Relationship Id="rId1" Target="page1.xml"/></Relationships>',
            'visio/pages/page1.xml': '<PageContents><Shapes><Shape ID="1"><Text>Router</Text></Shape></Shapes></PageContents>',
        });
        expect(await text('vsdx', 'csv', z)).toContain('Plan,Router');
    });

    it('converts an old-format Pages bundle and says nothing is decoded for an empty Keynote', async () => {
        const z = await zipOf({ 'index.xml': '<sf:text-storage><sf:p>Old <sf:span>format</sf:span> text</sf:p></sf:text-storage>' });
        expect(await text('pages', 'txt', z)).toContain('Old format text');
        const empty = await C.convert('key', 'txt', await zipOf({ 'Index/Metadata.plist': 'x' }));
        expect(empty.ok).toBe(false);
        expect(empty.error.message).toMatch(/not decoded/);
    });
});

describe('xlsb, xltx and xltm', () => {
    function workbook() {
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['a', 'b'], [1, 'x,"y"'], ['=evil', 2]]), 'Data');
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['k'], [true]]), '.Q1 data');
        return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }));
    }

    it('writes a zip with one CSV per sheet and safe names', async () => {
        const r = await C.convert('xltx', 'csv-zip', workbook());
        expect(r.ok).toBe(true);
        expect(r.ext).toBe('zip');
        const z = await JSZip.loadAsync(r.data);
        expect(Object.keys(z.files)).toEqual(['01-Data.csv', '02-Q1 data.csv']);
        const csv = await z.file('01-Data.csv').async('string');
        expect(csv).toContain('1,"x,""y"""');
        expect(csv).toContain("'=evil");
    });

    it('writes JSON and refuses damaged workbooks', async () => {
        const j = JSON.parse(await text('xltm', 'json', workbook()));
        expect(j.sheets.map((s) => s.name)).toEqual(['Data', '.Q1 data']);
        const wb = workbook();
        expect((await C.convert('xlsb', 'json', wb.subarray(0, 60))).ok).toBe(false);
        expect((await C.convert('xlsb', 'json', B.ascii('plain text, not a workbook'))).ok).toBe(false);
    });
});
