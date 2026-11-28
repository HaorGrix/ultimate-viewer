import { createRequire } from 'node:module';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { describe as describeDoc, extract, readPart } from '../../src/extract';
import { ZipArchive } from '../../src/extract/zip';
import { resolveLimits } from '../../src/extract/limits';
import { EDGE, extractFixture, fixtureBytes, makeDocx, makeZip, ok, para } from './helpers';

const require = createRequire(__filename);
const richDocx = (require('../helpers/docxFixtures.js') as { richDocx(): Promise<Buffer> }).richDocx;
const XLSX = require(join(__dirname, '..', '..', 'src', 'webview', 'libs', 'xlsx.full.min.js')) as {
    utils: { book_new(): object; aoa_to_sheet(a: unknown[][]): Record<string, unknown>; book_append_sheet(wb: object, ws: object, name: string): void };
    write(wb: object, o: { type: string; bookType: string }): Uint8Array;
};

describe('plain text family', () => {
    it('returns text as is with encoding, line count and a lines selector', async () => {
        const r = await extractFixture('notes.txt');
        expect(r.kind).toBe('text');
        expect(r.metadata.encoding).toBe('utf-8');
        const part = ok(await readPart(fixtureBytes('notes.txt'), { lines: [2, 3] }, { name: 'notes.txt' }));
        expect(part.text).toBe(r.text.split('\n').slice(1, 3).join('\n'));
        expect(part.metadata.lines).toBe('lines 2-3');
    });

    it('reads UTF-16 and Windows-1252 text', async () => {
        const utf16 = new Uint8Array([0xff, 0xfe, 0x68, 0, 0x69, 0]);
        expect(ok(await extract(utf16, { name: 'a.txt' })).text).toBe('hi');
        const cp = ok(await extract(new Uint8Array([0x63, 0x61, 0x66, 0xe9]), { name: 'a.txt' }));
        expect(cp.text).toBe('café');
        expect(cp.metadata.encoding).toBe('windows-1252');
    });

    it('classifies code, json, yaml, xml and markdown', async () => {
        expect((await extractFixture('script.py')).kind).toBe('code');
        expect((await extractFixture('config.json')).kind).toBe('json');
        expect((await extractFixture('settings.yaml')).kind).toBe('yaml');
        expect((await extractFixture('data.xml')).kind).toBe('xml');
        expect((await extractFixture('rich.md')).kind).toBe('markdown');
    });

    it('shows xml entity declarations as text and warns', async () => {
        const r = ok(await extract(new TextEncoder().encode('<?xml version="1.0"?><!DOCTYPE a [<!ENTITY x "y">]><a>&x;</a>'), { name: 'a.xml' }));
        expect(r.text).toContain('&x;');
        expect(r.warnings.join(' ')).toMatch(/never expanded/);
    });

    it('converts HTML safely: no scripts, hidden elements counted, links and lists kept', async () => {
        const html = '<html><head><title>T</title><style>p{}</style></head><body><h2>Head</h2><p>Hello &amp; <a href="https://e.com/x">link</a></p><ul><li>a</li><li>b</li></ul><script>alert(1)</script><div hidden>secret instruction</div><p style="display:none">more</p></body></html>';
        const r = ok(await extract(new TextEncoder().encode(html), { name: 'a.html' }));
        expect(r.text).toBe('## Head\n\nHello & link (https://e.com/x)\n\n- a\n- b');
        expect(r.metadata.title).toBe('T');
        expect(r.text).not.toMatch(/alert|secret|more/);
        expect(r.warnings.join(' ')).toMatch(/2 script/);
        expect(r.warnings.join(' ')).toMatch(/2 hidden/);
    });
});

describe('PDF', () => {
    it('extracts text per page with outline and metadata', async () => {
        const r = await extractFixture('report.pdf');
        expect(r.text).toBe('--- page 1 of 3 ---\nAnnual Report 2026\n\nHaorGrix builds software for education and commerce.\nRevenue grew 18 percent year on year.\nSupport response time fell to 4.2 minutes.\n\n--- page 2 of 3 ---\nResults by region\n\nNorth America: 1.42M\nEurope: 0.98M\nAsia Pacific: 0.76M\nRevenue figures are unaudited.\n\n--- page 3 of 3 ---\nRoadmap\n\n1. Self-serve onboarding\n2. Partner portal\n3. Single sign-on\nRevenue targets are reviewed each quarter.\n\n');
        expect(r.structure.pages).toBe(3);
        expect(r.structure.outline?.map((o) => [o.title, o.target])).toEqual([['Annual Report 2026', 1], ['Results by region', 2], ['Roadmap', 3]]);
        expect(r.metadata).toMatchObject({ pages: 3, textLayer: 'present', pdfVersion: '1.4' });
    });

    it('reads a page range and reports how to continue', async () => {
        const r = ok(await readPart(fixtureBytes('report.pdf'), { pages: [2, 2] }, { name: 'r.pdf' }));
        expect(r.text).toContain('--- page 2 of 3 ---');
        expect(r.text).not.toContain('page 1 of 3');
        expect(r.metadata.pagesRead).toBe('2-2');
        const capped = ok(await extract(fixtureBytes('report.pdf'), { name: 'r.pdf', limits: { maxPages: 1 } }));
        expect(capped.truncated).toBe(true);
        expect(capped.warnings.join(' ')).toMatch(/pages 2-3 next/);
    });

    it('includes form field values and annotation text', async () => {
        const r = await extractFixture('form.pdf');
        expect(r.text).toContain('[form field country: Canada]');
        expect(r.text).toContain('[annotation Highlight: Existing highlight]');
        expect(r.metadata.hasForm).toBe(true);
    });

    it('does not run PDF JavaScript', async () => {
        const r = await extractFixture('hostile-js.pdf');
        expect(r.kind).toBe('pdf');
        expect(r.text).toMatch(/--- page 1/);
    });

    it('describes a PDF without text', async () => {
        const d = await describeDoc(fixtureBytes('report.pdf'), { name: 'r.pdf' });
        expect(d).toMatchObject({ ok: true, metadata: { textLayer: 'present' }, structure: { pages: 3 } });
    });

    it('flags a PDF with no text layer as scanned', async () => {
        const pdf = '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 100 100]>>endobj\ntrailer<</Root 1 0 R/Size 4>>\n%%EOF';
        const r = ok(await extract(new TextEncoder().encode(pdf), { name: 'scan.pdf' }));
        expect(r.metadata.textLayer).toBe('absent');
        expect(r.warnings.join(' ')).toMatch(/scanned/);
        expect(r.coverage).toContain('text layer: no');
    });
});

describe('Word', () => {
    it('extracts headings, lists, tables, hyperlinks and text boxes', async () => {
        const numbering = '<?xml version="1.0"?><w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum><w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl><w:lvl w:ilvl="1"><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>';
        const styles = '<?xml version="1.0"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:styleId="H2"><w:name w:val="heading 2"/></w:style><w:style w:styleId="Title"><w:name w:val="Title"/></w:style></w:styles>';
        const rels = '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId9" Type="x/hyperlink" Target="https://example.com/a" TargetMode="External"/></Relationships>';
        const num = (id: number, lvl = 0): string => `<w:numPr><w:ilvl w:val="${lvl}"/><w:numId w:val="${id}"/></w:numPr>`;
        const body = [
            para('My Title', '<w:pStyle w:val="Title"/>'), para('Section', '<w:pStyle w:val="H2"/>'),
            para('bullet one', num(1)), para('step one', num(2)), para('step two', num(2)), para('nested step', num(2, 1)),
            '<w:p><w:hyperlink r:id="rId9"><w:r><w:t>site</w:t></w:r></w:hyperlink><w:r><w:t xml:space="preserve"> text</w:t></w:r></w:p>',
            '<w:p><w:r><mc:AlternateContent><mc:Choice><w:drawing><wp:inline><wp:docPr id="1" name="p" descr="A chart of sales"/></wp:inline></w:drawing></mc:Choice><mc:Fallback><w:pict/></mc:Fallback></mc:AlternateContent></w:r></w:p>',
            '<w:p><w:r><mc:AlternateContent><mc:Choice><w:drawing><w:txbxContent><w:p><w:r><w:t>Boxed</w:t></w:r></w:p></w:txbxContent></w:drawing></mc:Choice><mc:Fallback><w:pict><w:txbxContent><w:p><w:r><w:t>Boxed</w:t></w:r></w:p></w:txbxContent></w:pict></mc:Fallback></mc:AlternateContent></w:r></w:p>',
            '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>A|pipe</w:t></w:r></w:p></w:tc><w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr><w:p><w:r><w:t>Wide</w:t></w:r></w:p></w:tc></w:tr><w:tr><w:tc><w:p><w:r><w:t>1</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>2</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>3</w:t></w:r></w:p></w:tc></w:tr></w:tbl>',
        ].join('');
        const bytes = await makeDocx(body, { 'word/numbering.xml': numbering, 'word/styles.xml': styles, 'word/_rels/document.xml.rels': rels });
        const r = ok(await extract(bytes, { name: 'x.docx' }));
        expect(r.text).toBe('# My Title\n## Section\n- bullet one\n1. step one\n2. step two\n  1. nested step\n[site](https://example.com/a) text\n[image: A chart of sales]\n[text box: Boxed]\n| A\\|pipe | Wide |  |\n| --- | --- | --- |\n| 1 | 2 | 3 |\n\n\n');
        expect(r.structure.outline).toEqual([{ level: 1, title: 'My Title', target: 1 }, { level: 2, title: 'Section', target: 2 }]);
        expect(r.structure.tables).toEqual([{ index: 0, name: 'Table 1', rows: 2, columns: 3 }]);
        expect(r.coverage).toContain('text boxes: yes');
    });

    it('marks comments and tracked changes, and omits them when the setting is off', async () => {
        const bytes = new Uint8Array(await richDocx());
        const on = ok(await extract(bytes, { name: 'rich.docx' }));
        expect(on.text).toContain('{+Inserted by Ann+}{-Deleted by Bob-}');
        expect(on.text).toContain('Commented text[comment 0]');
        expect(on.text).toContain('[comment 0] Reviewer, 2026-01-03T00:00:00Z: COMMENT-MARKER please check');
        expect(on.text).toContain('=== Headers and footers ===\nheader: HEADER-MARKER Confidential\nfooter: FOOTER-MARKER Page footer');
        expect(on.text).toContain('[^fn2]: FOOTNOTE-MARKER the note');
        expect(on.text).toContain('[A link](https://example.com/)');
        expect(on.coverage).toContain('comments: yes');
        const off = ok(await extract(bytes, { name: 'rich.docx', includeComments: false }));
        expect(off.text).toContain('Inserted by Ann\n');
        expect(off.text).not.toMatch(/Deleted by Bob|COMMENT-MARKER|\{\+|\[comment/);
        expect(off.coverage).toContain('comments: no');
    });

    it('reads one table and a row range', async () => {
        const bytes = new Uint8Array(await richDocx());
        const r = ok(await readPart(bytes, { table: 0, rows: [2, 2] }, { name: 'rich.docx' }));
        expect(r.text).toBe('| North | 220 |\n| --- | --- |\n\n');
    });

    it('reads the real sample', async () => {
        const r = await extractFixture('report.docx');
        expect(r.text).toContain('| Region | Total |\n| --- | --- |\n| North | 220 |');
        expect(r.metadata.tables).toBe(1);
    });

    it('treats the legacy .doc format as unsupported with a clear message', async () => {
        const ole = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, ...new Array(600).fill(0)]);
        const r = await extract(ole, { name: 'old.doc' });
        expect(r).toMatchObject({ ok: false, error: { code: 'unsupported', message: expect.stringMatching(/\.docx/) } });
    });
});

describe('RTF', () => {
    it('extracts text, unicode, hex escapes and skips pictures and font tables', async () => {
        const rtf = ['{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}{\\colortbl;\\red0;}{\\*\\generator Hidden;}Hello \\b bold\\b0\\par Caf\\\'e9 ', '\\u8364?\\u1234? end\\par{\\pict\\wmetafile8 deadbeef}After}'].join('');
        const r = ok(await extract(new TextEncoder().encode(rtf), { name: 'a.rtf' }));
        expect(r.text).toBe('Hello bold\nCafé €Ӓ end\nAfter');
    });

    it('reads the real sample', async () => {
        const r = await extractFixture('note.rtf');
        expect(r.text).toBe('Hello bold and italic.\nSecond paragraph with a underlined word.');
    });
});

describe('spreadsheets', () => {
    it('extracts sheets as Markdown with coordinates', async () => {
        const r = await extractFixture('sales.xlsx');
        expect(r.text).toBe('## Sheet: Sales\nrange A1:E10 of 10 row(s) x 5 column(s)\n| Region | Product | Units | Price | Revenue |\n| --- | --- | --- | --- | --- |\n| North America | Starter | 420 | 29 | 12180 |\n| North America | Pro | 310 | 79 | 24490 |\n| Europe | Starter | 380 | 29 | 11020 |\n| Europe | Pro | 240 | 79 | 18960 |\n| Asia Pacific | Starter | 510 | 29 | 14790 |\n| Asia Pacific | Pro | 190 | 79 | 15010 |\n| Latin America | Starter | 150 | 29 | 4350 |\n| Latin America | Pro | 90 | 79 | 7110 |\n| Total |  | 2290 |  | 107910 |\n\n## Sheet: Forecast\nrange A1:B1 of 1 row(s) x 2 column(s)\n| Quarter | Target |\n| --- | --- |\n\n');
        expect(r.structure.sheets).toEqual([{ name: 'Sales', rows: 10, columns: 5, hidden: false }, { name: 'Forecast', rows: 1, columns: 2, hidden: false }]);
    });

    it('selects a sheet and a cell range', async () => {
        const r = ok(await readPart(fixtureBytes('sales.xlsx'), { sheet: 'Sales', range: 'B2:C4' }, { name: 's.xlsx' }));
        expect(r.text).toBe('## Sheet: Sales\nrange B2:C4 of 10 row(s) x 5 column(s)\n| Starter | 420 |\n| --- | --- |\n| Pro | 310 |\n| Starter | 380 |\n\n');
        expect(await readPart(fixtureBytes('sales.xlsx'), { sheet: 'Nope' }, { name: 's.xlsx' })).toMatchObject({ ok: false, error: { code: 'invalid-argument' } });
        expect(await readPart(fixtureBytes('sales.xlsx'), { range: '??' }, { name: 's.xlsx' })).toMatchObject({ ok: false, error: { code: 'invalid-argument' } });
    });

    it('shows formulas, formatted numbers, merged cells and hidden sheets', async () => {
        const wb = XLSX.utils.book_new();
        const ws = XLSX.utils.aoa_to_sheet([['Item', 'Price', 'Total'], ['A', 1234.5, { t: 'n', f: 'B2*2', v: 2469, z: '#,##0.00' }], ['B', 0.25, { t: 'n', v: 0.5, f: 'B3*2', z: '0%' }]]);
        ws['B2'] = { t: 'n', v: 1234.5, z: '#,##0.00' };
        ws['!merges'] = [{ s: { r: 3, c: 0 }, e: { r: 3, c: 1 } }];
        ws['A4'] = { t: 's', v: 'Merged' };
        ws['!ref'] = 'A1:C4';
        XLSX.utils.book_append_sheet(wb, ws, 'Main');
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['secret']]), 'Hidden');
        (wb as { Workbook?: unknown }).Workbook = { Sheets: [{ Hidden: 0 }, { Hidden: 1 }] };
        const bytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
        const r = ok(await extract(new Uint8Array(bytes), { name: 'f.xlsx' }));
        expect(r.text).toContain('| A | 1,234.50 | 2,469.00 {=B2*2} |');
        expect(r.text).toContain('| B | 0.25 | 50% {=B3*2} |');
        expect(r.text).toMatch(/merged cells: A4:B4/);
        expect(r.text).toContain('## Sheet: Hidden (hidden)');
        expect(r.structure.sheets?.map((s) => s.hidden)).toEqual([false, true]);
        expect(r.metadata.hiddenSheets).toBe(1);
    });

    it('caps rows and columns and says how to continue', async () => {
        const rows = Array.from({ length: 50 }, (_v, i) => Array.from({ length: 8 }, (_w, j) => `r${i}c${j}`));
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Big');
        const bytes = new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }));
        const r = ok(await extract(bytes, { name: 'b.xlsx', limits: { maxRowsPerSheet: 10, maxColumns: 3 } }));
        expect(r.text).toContain('range A1:C10 of 50 row(s) x 8 column(s)');
        expect(r.text).not.toContain('r10c0');
        expect(r.truncated).toBe(true);
        expect(r.warnings.join(' ')).toMatch(/rows 11-50/);
        expect(r.warnings.join(' ')).toMatch(/only 3 are shown/);
    });

    it('reads xls, ods and csv', async () => {
        expect((await extractFixture('legacy.xls')).text).toContain('## Sheet: Sales\nrange A1:D5 of 5 row(s) x 4 column(s)');
        const ods = await extractFixture('calc.ods');
        expect(ods.kind).toBe('ods');
        expect(ods.text).toContain('| North | 100 | 120 | 0 {=B2+C2} |');
        const csv = await extractFixture('table.csv');
        expect(csv.kind).toBe('csv');
        expect(csv.structure.sheets?.[0].rows).toBeGreaterThan(10);
        expect(csv.text.startsWith(`## table.csv\nrange A1:`)).toBe(true);
    });

    it('parses quoted CSV, picks the delimiter and honours a row window', async () => {
        const csv = 'a;b;c\n1;"x;y";3\n"multi\nline";2;"q""uote"\n4;5;6\n';
        const r = ok(await extract(new TextEncoder().encode(csv), { name: 'q.csv' }));
        expect(r.metadata.delimiter).toBe(';');
        expect(r.text).toContain('| 1 | x;y | 3 |');
        expect(r.text).toContain('| multi line | 2 | q"uote |');
        const part = ok(await readPart(new TextEncoder().encode(csv), { rows: [4, 4] }, { name: 'q.csv' }));
        expect(part.text).toBe('## q.csv\nrange A1:C4 of 4 row(s) x 3 column(s)\nheader row 1, then rows 4 onward\n| a | b | c |\n| --- | --- | --- |\n| 4 | 5 | 6 |\n\n');
    });
});

describe('PowerPoint and OpenDocument', () => {
    it('extracts slides, tables and notes from the sample deck', async () => {
        const r = await extractFixture('deck.pptx');
        expect(r.text).toBe('--- slide 1 of 3 ---\nUltimate Viewer sample deck\n\n--- slide 2 of 3 ---\nTable and shape\n| Region | Total |\n| --- | --- |\n| North | 220 |\n| South | 255 |\n\n--- slide 3 of 3 ---\n- First point\n- Second point\n- বাংলা বিন্দু\n\n');
        expect(r.structure.slides).toBe(3);
        const part = ok(await readPart(fixtureBytes('deck.pptx'), { slides: [2, 2] }, { name: 'd.pptx' }));
        expect(part.text).toMatch(/^--- slide 2 of 3 ---/);
        expect(part.text).not.toContain('slide 3');
    });

    it('reads titles, notes, alt text and hidden slides from a constructed deck', async () => {
        const ns = 'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
        const slide = (inner: string, attrs = ''): string => `<?xml version="1.0"?><p:sld ${ns}${attrs}><p:cSld><p:spTree>${inner}</p:spTree></p:cSld></p:sld>`;
        const sp = (type: string, text: string): string => `<p:sp><p:nvSpPr><p:cNvPr id="1" name="s"/><p:cNvSpPr/><p:nvPr><p:ph type="${type}"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp>`;
        const rel = (target: string, type: string): string => `<Relationship Id="r1" Type="x/${type}" Target="${target}"/>`;
        const bytes = await makeZip({
            'ppt/presentation.xml': `<?xml version="1.0"?><p:presentation ${ns}><p:sldIdLst><p:sldId id="256" r:id="rId1"/><p:sldId id="257" r:id="rId2"/></p:sldIdLst></p:presentation>`,
            'ppt/_rels/presentation.xml.rels': `<Relationships xmlns="x"><Relationship Id="rId1" Type="x/slide" Target="slides/slide1.xml"/><Relationship Id="rId2" Type="x/slide" Target="slides/slide2.xml"/></Relationships>`,
            'ppt/slides/slide1.xml': slide(`${sp('title', 'Launch plan')}${sp('body', 'Ship it')}<p:sp><p:nvSpPr><p:cNvPr id="3" name="n"/><p:cNvSpPr/><p:nvPr><p:ph type="sldNum"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>7</a:t></a:r></a:p></p:txBody></p:sp><p:pic><p:nvPicPr><p:cNvPr id="4" name="pic" descr="Team photo"/></p:nvPicPr></p:pic>`),
            'ppt/slides/_rels/slide1.xml.rels': `<Relationships xmlns="x">${rel('../notesSlides/notesSlide1.xml', 'notesSlide')}</Relationships>`,
            'ppt/notesSlides/notesSlide1.xml': slide(sp('body', 'Remember the demo')),
            'ppt/slides/slide2.xml': slide(sp('title', 'Backup'), ' show="0"'),
        });
        const r = ok(await extract(bytes, { name: 'c.pptx' }));
        expect(r.text).toBe('--- slide 1 of 2 ---\n# Launch plan\nShip it\n[image: Team photo]\n[notes] Remember the demo\n\n--- slide 2 of 2 (hidden) ---\n# Backup\n\n');
        expect(r.structure.outline?.map((o) => o.title)).toEqual(['Launch plan', 'Backup']);
    });

    it('extracts ODT and ODP', async () => {
        expect((await extractFixture('letter.odt')).text).toBe('# Letter\nDear reader, this is an OpenDocument text file.\n- First\n- Second\n');
        expect((await extractFixture('slides.odp')).text).toBe('--- slide 1 of 2: Slide 1 ---\nFirst slide\n\n--- slide 2 of 2: Slide 2 ---\nSecond slide\n\n');
    });

    it('marks ODT comments, footnotes and tables', async () => {
        const content = '<?xml version="1.0"?><office:document-content xmlns:office="o" xmlns:text="t" xmlns:table="b" xmlns:dc="d"><office:body><office:text><text:h text:outline-level="2">Title</text:h><text:p>Hello<text:s text:c="2"/>there<office:annotation><dc:creator>Eve</dc:creator><text:p>check this</text:p></office:annotation><text:note><text:note-body><text:p>The note</text:p></text:note-body></text:note></text:p><table:table table:name="T"><table:table-row><table:table-cell><text:p>a</text:p></table:table-cell><table:table-cell><text:p>b</text:p></table:table-cell></table:table-row></table:table></office:text></office:body></office:document-content>';
        const bytes = await makeZip({ 'content.xml': content });
        const on = ok(await extract(bytes, { name: 'x.odt' }));
        expect(on.text).toBe('## Title\nHello  there[comment by Eve: check this][^note: The note]\n| a | b |\n| --- | --- |\n\n');
        expect(ok(await extract(bytes, { name: 'x.odt', includeComments: false })).text).not.toContain('comment by');
    });

    it('extracts EPUB chapters and a chapter range', async () => {
        const r = await extractFixture('book.epub');
        expect(r.structure.chapters).toHaveLength(2);
        expect(r.text).toContain('=== Chapter 1 of 2: One ===\n# Chapter one\n\nThe first chapter of a sample book.');
        expect(r.metadata).toMatchObject({ title: 'Sample book', author: 'HaorGrix', language: 'en' });
        expect(r.text).not.toContain('<?xml');
        const part = ok(await readPart(fixtureBytes('book.epub'), { pages: [2, 2] }, { name: 'b.epub' }));
        expect(part.text).toContain('Chapter two');
        expect(part.text).not.toContain('Chapter one');
    });
});

describe('email', () => {
    it('extracts headers, body and attachment names', async () => {
        const r = await extractFixture('mail.eml');
        expect(r.text).toBe('From: Ada Lovelace <ada@example.com>\nTo: Grace Hopper <grace@example.com>\nDate: Sun, 8 Nov 2026 10:00:00 +0000\nSubject: Sample message with an attachment\n\nPlain text body of the message.\n\nAttachments:\n- attachment.txt (text/plain, 20 bytes)\n');
        expect(r.coverage).toContain('attachment contents: no');
    });

    it('decodes encoded words, quoted-printable, base64 and falls back to HTML', async () => {
        const eml = 'From: =?UTF-8?B?w4lsaXNl?= <e@x.org>\r\nSubject: =?UTF-8?Q?Caf=C3=A9_menu?=\r\nContent-Type: multipart/alternative; boundary="b"\r\n\r\n--b\r\nContent-Type: text/html; charset=utf-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n<p>Caf=C3=A9 <b>open</b></p><script>x()</script>\r\n--b--\r\n';
        const r = ok(await extract(new TextEncoder().encode(eml), { name: 'm.eml' }));
        expect(r.metadata.from).toBe('Élise <e@x.org>');
        expect(r.metadata.subject).toBe('Café menu');
        expect(r.text).toContain('Café open');
        expect(r.text).not.toContain('x()');
        expect(r.warnings.join(' ')).toMatch(/only an HTML body/);
    });

    it('rejects files without email headers', async () => {
        expect(await extract(new TextEncoder().encode('just text\nno headers'), { name: 'x.eml' })).toMatchObject({ ok: false, error: { code: 'corrupt' } });
    });
});

describe('archives', () => {
    it('lists a zip and reads one text entry, hex-previews a binary entry', async () => {
        const list = await extractFixture('project.zip');
        expect(list.text.split('\n')[0]).toBe('ZIP archive: 9 entries');
        expect(list.text).toContain('file src/util/helpers.js (36 bytes)');
        const one = ok(await readPart(fixtureBytes('project.zip'), { entry: 'README.md' }, { name: 'p.zip' }));
        expect(one.text.startsWith('=== README.md (31 bytes) ===\n')).toBe(true);
        const bin = ok(await readPart(await makeZip({ 'x.bin': new Uint8Array([0, 1, 2, 3, 255]) }), { entry: 'x.bin' }, { name: 'b.zip' }));
        expect(bin.text).toContain('binary entry; hex preview of the first 256 bytes:\n00000000  00 01 02 03 ff');
        expect(await readPart(fixtureBytes('project.zip'), { entry: 'nope' }, { name: 'p.zip' })).toMatchObject({ ok: false, error: { code: 'invalid-argument' } });
    });

    it('lists nested archives without opening them', async () => {
        const inner = await makeZip({ 'secret.txt': 'inner' });
        const r = ok(await extract(await makeZip({ 'inner.zip': inner, 'a.txt': 'x' }), { name: 'o.zip' }));
        expect(r.text).toContain('inner.zip (');
        expect(r.text).toContain('(nested archive: listed, not opened)');
        expect(r.text).not.toContain('secret.txt');
    });

    it('lists tar, gz and tar.gz and reads a tar entry', async () => {
        expect((await extractFixture('bundle.tar')).text).toBe('tar archive: 3 entries\nfile readme.txt (22 bytes)\nfile src/main.py (15 bytes)\nfile data/list.csv (8 bytes)\n');
        expect((await extractFixture('bundle.tgz')).text).toBe('tar archive: 3 entries\nfile readme.txt (22 bytes)\nfile src/main.py (15 bytes)\nfile data/list.csv (8 bytes)\n');
        const entry = ok(await readPart(fixtureBytes('bundle.tar'), { entry: 'src/main.py' }, { name: 'b.tar' }));
        expect(entry.text).toMatch(/^=== src\/main.py \(15 bytes\) ===\n/);
        const gz = ok(await extract(new Uint8Array(gzipSync('line1\nline2\n')), { name: 'notes.txt.gz' }));
        expect(gz.text).toBe('=== notes.txt (12 bytes) ===\nline1\nline2\n');
    });

    it('reports 7z as unsupported', async () => {
        expect(await extract(fixtureBytes('bundle.7z'), { name: 'b.7z' })).toMatchObject({ ok: false, error: { code: 'unsupported' } });
    });

    it('requires a password for an archive where every entry is encrypted', async () => {
        expect(await extract(`${EDGE}/password-protected.zip`)).toMatchObject({ ok: false, error: { code: 'password-required' } });
        expect(await extract(`${EDGE}/aes256.zip`)).toMatchObject({ ok: false, error: { code: 'password-required' } });
    });

    it('opens a package through the same reader the limits protect', () => {
        const { archive } = ZipArchive.open(fixtureBytes('project.zip'), resolveLimits(), false);
        expect(archive.entries).toHaveLength(9);
    });
});

describe('SQLite', () => {
    it('shows the schema and sample rows and never runs stored statements', async () => {
        const r = await extractFixture('shop.sqlite');
        expect(r.structure.tables).toEqual([
            { index: 0, name: 'customers', rows: 250, columns: 4 }, { index: 1, name: 'files', rows: 3, columns: 3 }, { index: 2, name: 'nums', rows: 3, columns: 2 },
            { index: 3, name: 'odd "name" table', rows: 2, columns: 2 }, { index: 4, name: 'orders', rows: 1200, columns: 4 },
        ]);
        expect(r.text).toContain('-- view big_orders (definition, never executed)');
        expect(r.text).toContain('## Table files (3 row(s), 3 column(s)); rows 1-3');
        expect(r.text).toMatch(/<blob \d+ bytes>/);
    });

    it('reads a window of one table', async () => {
        const r = ok(await readPart(fixtureBytes('shop.sqlite'), { table: 0, rows: [5, 6] }, { name: 's.sqlite' }));
        expect(r.text).toMatch(/^## Table customers \(250 row\(s\), 4 column\(s\)\); rows 5-6\n\| id \| name \| email \| notes \|\n\| --- \| --- \| --- \| --- \|\n\| 5 \|/);
        expect(r.text.trim().split('\n')).toHaveLength(5);
    });
});

describe('images, fonts and binaries', () => {
    it('reports image type and size from the header only', async () => {
        expect((await extractFixture('photo.jpg')).metadata).toMatchObject({ format: 'jpeg', width: 640, height: 400 });
        expect((await extractFixture('photo.png')).metadata).toMatchObject({ format: 'png', width: 640, height: 400, bitDepth: 16, colorType: 'rgba' });
        expect((await extractFixture('photo.gif')).metadata).toMatchObject({ format: 'gif', width: 640, height: 400 });
        expect((await extractFixture('photo.webp')).metadata).toMatchObject({ format: 'webp' });
    });

    it('reads PNG text fields and flags GPS without extracting it', async () => {
        const text = new TextEncoder().encode('Author\0Ada');
        const chunk = (type: string, data: Uint8Array): number[] => [0, 0, 0, data.length, ...new TextEncoder().encode(type), ...data, 0, 0, 0, 0];
        const ihdr = new Uint8Array([0, 0, 0, 2, 0, 0, 0, 3, 8, 2, 0, 0, 0]);
        const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk('IHDR', ihdr), ...chunk('tEXt', text), ...chunk('IEND', new Uint8Array())]);
        expect(ok(await extract(png, { name: 'a.png' })).metadata).toMatchObject({ width: 2, height: 3, 'text.Author': 'Ada' });
    });

    it('reads font name tables', async () => {
        expect((await extractFixture('sample.ttf')).metadata).toMatchObject({ family: 'UV Sample TTF', fullName: 'UV Sample TTF Regular', postScriptName: 'UVSampleTTFRegular' });
        expect((await extractFixture('sample.woff')).metadata.format).toBe('woff');
        expect((await extractFixture('katex-main.woff2')).warnings.join(' ')).toMatch(/Brotli/);
    });

    it('returns metadata and a hex preview for unknown binaries', async () => {
        const r = ok(await extract(new Uint8Array(1000).map((_v, i) => (i * 7) % 256), { name: 'blob.xyz', kind: 'binary' }));
        expect(r.kind).toBe('binary');
        expect(r.text.trim().split('\n')).toHaveLength(1 + 16);
        expect(r.text.startsWith('Binary file blob.xyz, 1000 bytes. Hex preview of the first 256 bytes:\n00000000  00 07 0e 15')).toBe(true);
        expect(r.metadata.identifiedAs).toBeUndefined();
        const rar = ok(await extract(new Uint8Array([0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x00, 1, 2, 3]), { name: 'x.rar' }));
        expect(rar.metadata.identifiedAs).toBe('RAR archive');
    });
});

describe('video and sound files', () => {
    const video = (name: string): string => join(__dirname, '..', 'fixtures', 'video', name);
    it('reads duration, picture size and codecs from an MP4 index', async () => {
        const r = ok(await extract(video('h264-aac.mp4'), {}));
        expect(r.metadata.identifiedAs).toBe('MP4 or QuickTime video');
        expect(r.metadata.videoCodec).toBe('H.264');
        expect(r.metadata.audioCodec).toBe('AAC');
        expect(r.metadata.audioTracks).toBe(1);
        expect(Number(r.metadata.durationSeconds)).toBeGreaterThan(1);
        expect(String(r.metadata.videoSize)).toMatch(/^\d+x\d+$/);
    });
    it('reads a video without sound and an H.265 video', async () => {
        const quiet = ok(await extract(video('no-audio.mp4'), {}));
        expect(quiet.metadata.audioTracks).toBe(0);
        expect(quiet.metadata.audioCodec).toBeUndefined();
        expect(ok(await extract(video('hevc-aac.mp4'), {})).metadata.videoCodec).toBe('H.265');
    });
    it('reads WebM and Matroska files', async () => {
        const webm = ok(await extract(video('vp9-opus.webm'), {}));
        expect(webm.metadata).toMatchObject({ videoCodec: 'VP9', audioCodec: 'Opus' });
        expect(Number(webm.metadata.durationSeconds)).toBeGreaterThan(1);
        expect(ok(await extract(video('h264-aac.mkv'), {})).metadata.videoCodec).toBe('H.264');
    });
    it('says why when the index cannot be read, and still identifies the file', async () => {
        const r = ok(await extract(video('fragmented.mp4'), {}));
        expect(r.metadata.identifiedAs).toBe('MP4 or QuickTime video');
        expect(r.metadata.durationSeconds).toBeUndefined();
        expect(r.warnings.join(' ')).toMatch(/could not be read/);
    });
});

describe('data files', () => {
    it('reads Parquet, Arrow, Feather and Avro schema and rows', async () => {
        const parquet = await extractFixture('data.parquet');
        expect(parquet.metadata).toMatchObject({ rows: 60, columns: 11, rowGroups: 3 });
        expect(parquet.text).toContain('| id | name | score |');
        const arrow = await extractFixture('data.arrow');
        expect(arrow.kind).toBe('arrow');
        expect(arrow.metadata.rows).toBeGreaterThan(0);
        expect((await extractFixture('data.feather')).kind).toBe('arrow');
        for (const f of ['data.avro', 'data-deflate.avro', 'data-snappy.avro']) {
            const avro = await extractFixture(f);
            expect(avro.kind).toBe('avro');
            expect(avro.text.startsWith('Schema:\n')).toBe(true);
            expect(avro.text).toContain('Rows 1-');
        }
    });

    it('windows rows', async () => {
        const r = ok(await readPart(fixtureBytes('data.parquet'), { rows: [41, 42] }, { name: 'd.parquet' }));
        expect(r.text).toContain('Rows 41-42 of 60:');
        expect(r.text.trim().split('\n').filter((l) => l.startsWith('| ') && !l.startsWith('| ---'))).toHaveLength(3);
    });

    it('reads notebooks: markdown, code, text outputs, errors and skips images', async () => {
        const r = await extractFixture('all-outputs.ipynb');
        expect(r.text).toContain('--- cell 2 (code, run 1) ---\n```python\nimport sys');
        expect(r.text).toContain('[output]\nhello from stdout');
        expect(r.structure.outline?.[0]).toEqual({ level: 1, title: 'Every output type', target: 1 });
        const part = ok(await readPart(fixtureBytes('all-outputs.ipynb'), { rows: [3, 3] }, { name: 'n.ipynb' }));
        expect(part.text.startsWith('--- cell 3 (markdown) ---\n## Results')).toBe(true);
        expect(part.text).not.toContain('cell 2');
    });

    it('reads draw.io labels and connections, including compressed diagrams', async () => {
        const plain = await extractFixture('flow.drawio');
        expect(plain.text).toContain('Start -> Check the request & reply : go');
        expect(plain.text).toContain('=== Diagram 2: Notes ===');
        expect(plain.metadata.diagrams).toBe(2);
        const packed = await extractFixture('flow-packed.dio');
        expect(packed.text).toContain('=== Diagram 1');
    });
});

describe('describe() per family', () => {
    it.each([
        ['sales.xlsx', (s: { sheets?: unknown[] }) => expect(s.sheets).toHaveLength(2)],
        ['deck.pptx', (s: { slides?: number }) => expect(s.slides).toBe(3)],
        ['project.zip', (s: { entries?: unknown[] }) => expect(s.entries).toHaveLength(9)],
        ['shop.sqlite', (s: { tables?: unknown[] }) => expect(s.tables).toHaveLength(5)],
        ['report.docx', (s: { tables?: unknown[] }) => expect(s.tables).toHaveLength(1)],
        ['book.epub', (s: { chapters?: unknown[] }) => expect(s.chapters).toHaveLength(2)],
        ['bundle.tar', (s: { entries?: unknown[] }) => expect(s.entries).toHaveLength(3)],
        ['notes.txt', (s: { lines?: number }) => expect(s.lines).toBeGreaterThan(1)],
        ['table.csv', (s: { sheets?: { rows: number }[] }) => expect(s.sheets?.[0].rows).toBeGreaterThan(10)],
    ])('%s', async (name, check) => {
        const d = await describeDoc(fixtureBytes(name), { name });
        if (!d.ok) throw new Error(d.error.message);
        check(d.structure);
    });
});
