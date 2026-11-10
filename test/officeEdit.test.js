import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';

const require = createRequire(import.meta.url);
const dir = join(import.meta.dirname, '..', 'src', 'webview', 'engines', 'editorsOffice');
const X = require(join(dir, 'officeXml.js'));
const P = require(join(dir, 'pptxEditCore.js'));
const W = require(join(dir, 'wordEditCore.js'));
const D = require(join(dir, 'docxWriteCore.js'));
const S = require(join(dir, 'sheetCopyCore.js'));
const JSZip = require(join(import.meta.dirname, '..', 'src', 'webview', 'libs', 'jszip.min.js'));

const text = async (zip, path) => zip.file(path).async('string');
const rejectsWith = async (promise, code) => {
    const error = await promise.then(() => null, (e) => e);
    expect(error, 'expected an error').not.toBeNull();
    expect(error.code).toBe(code);
};

const NS_P = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const shape = (id, name, paras) => '<p:sp><p:nvSpPr><p:cNvPr id="' + id + '" name="' + name + '"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>' + paras + '</p:txBody></p:sp>';
const para = (t) => '<a:p><a:pPr algn="l"/><a:r><a:rPr lang="en-US" b="1"/><a:t>' + t + '</a:t></a:r><a:endParaRPr lang="en-US"/></a:p>';
const slideXml = (shapes) => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld ' + NS_P + '><p:cSld><p:spTree>' + shapes + '</p:spTree></p:cSld></p:sld>';
const REL = (id, type, target) => '<Relationship Id="' + id + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/' + type + '" Target="' + target + '"/>';

async function makeDeck(options = {}) {
    const zip = new JSZip();
    const mainType = options.mainType || 'application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml';
    zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>'
        + (options.macro ? '<Default Extension="bin" ContentType="application/vnd.ms-office.vbaProject"/>' : '')
        + '<Override PartName="/ppt/presentation.xml" ContentType="' + mainType + '"/>'
        + [1, 2, 3].map((n) => '<Override PartName="/ppt/slides/slide' + n + '.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>').join('')
        + '<Override PartName="/ppt/notesSlides/notesSlide2.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/></Types>');
    zip.file('_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + REL('rId1', 'officeDocument', 'ppt/presentation.xml') + '</Relationships>');
    zip.file('ppt/presentation.xml', '<?xml version="1.0"?><p:presentation ' + NS_P + '><p:sldIdLst><p:sldId id="256" r:id="rId2"/><p:sldId id="257" r:id="rId3"/><p:sldId id="258" r:id="rId4"/></p:sldIdLst>'
        + '<p:extLst><p:ext uri="{521415D9-36F7-43E2-AB2F-B90AF26B5E84}"><p14:sectionLst xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main"><p14:section name="A"><p14:sldIdLst><p14:sldId id="256"/></p14:sldIdLst></p14:section></p14:sectionLst></p:ext></p:extLst></p:presentation>');
    zip.file('ppt/_rels/presentation.xml.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        + REL('rId2', 'slide', 'slides/slide1.xml') + REL('rId3', 'slide', 'slides/slide2.xml') + REL('rId4', 'slide', 'slides/slide3.xml')
        + (options.macro ? REL('rId9', 'vbaProject', 'vbaProject.bin') : '') + '</Relationships>');
    zip.file('ppt/slides/slide1.xml', slideXml(shape(2, 'Title 1', para('Hello &amp; welcome')) + shape(3, 'Body', para('First') + '<a:p><a:r><a:rPr/><a:t>Mixed </a:t></a:r><a:r><a:rPr b="1"/><a:t>runs</a:t></a:r></a:p>')));
    zip.file('ppt/slides/slide2.xml', slideXml(shape(2, 'Title 1', para('Second slide')) + shape(3, 'Empty', '<a:p/>')));
    zip.file('ppt/slides/slide3.xml', slideXml(shape(2, 'Title 1', para('Third'))));
    zip.file('ppt/slides/_rels/slide1.xml.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + REL('rId1', 'image', '../media/image1.png') + (options.linkTo ? REL('rId5', 'slide', options.linkTo) : '') + '</Relationships>');
    zip.file('ppt/slides/_rels/slide2.xml.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + REL('rId1', 'notesSlide', '../notesSlides/notesSlide2.xml') + '</Relationships>');
    zip.file('ppt/notesSlides/notesSlide2.xml', '<p:notes ' + NS_P + '/>');
    zip.file('ppt/notesSlides/_rels/notesSlide2.xml.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>');
    zip.file('ppt/media/image1.png', new Uint8Array([137, 80, 78, 71, 1, 2, 3, 4]));
    if (options.macro) zip.file('ppt/vbaProject.bin', new Uint8Array([1, 2, 3]));
    return zip.generateAsync({ type: 'uint8array' });
}

describe('officeXml', () => {
    it('rejects entity declarations and oversized parts', () => {
        expect(() => X.assertSafeXml('<!DOCTYPE x [<!ENTITY a "b">]><x/>', 'part')).toThrow(/entity/);
        expect(() => X.assertSafeXml('x'.repeat(X.MAX_XML_CHARS + 1), 'part')).toThrow(/larger/);
    });
    it('escapes markup and strips characters XML cannot hold', () => {
        expect(X.escapeText('a<b>&c\u0000\u0001\ud800d')).toBe('a&lt;b&gt;&amp;cd');
        expect(X.decode('&lt;&amp;&#65;&#x42;&bogus;&#99999999;')).toBe('<&AB&bogus;');
    });
    it('finds nested same-name elements and does not match longer names', () => {
        const xml = '<a:p><a:pPr/><a:p>inner</a:p></a:p><a:p/>';
        const found = X.elements(xml, 'a:p', 0, undefined, 10);
        expect(found).toHaveLength(2);
        expect(xml.slice(found[0].start, found[0].end)).toBe('<a:p><a:pPr/><a:p>inner</a:p></a:p>');
        expect(() => X.elements('<a:p><a:p>', 'a:p', 0, undefined, 10)).toThrow(/not closed/);
    });
    it('reads a bomb safely', async () => {
        const zip = new JSZip();
        zip.file('big.xml', 'a'.repeat(300000));
        const loaded = await JSZip.loadAsync(await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }));
        await rejectsWith(X.readXml(loaded, 'big.xml', 1000), 'part-size');
    });
});

describe('pptx editor', () => {
    it('reads slides, shapes and paragraph text', async () => {
        const deck = await P.loadDeck(JSZip, await makeDeck(), 'pptx');
        expect(deck.slides.map((s) => s.path)).toEqual(['ppt/slides/slide1.xml', 'ppt/slides/slide2.xml', 'ppt/slides/slide3.xml']);
        expect(deck.slides[0].shapes[0]).toMatchObject({ name: 'Title 1', paragraphs: ['Hello & welcome'] });
        expect(deck.slides[0].shapes[1].paragraphs).toEqual(['First', 'Mixed runs']);
        expect(deck.slides[1].shapes[1].paragraphs).toEqual(['']);
    });
    it('changes only the edited paragraph and copies other parts byte for byte', async () => {
        const original = await makeDeck();
        const deck = await P.loadDeck(JSZip, original, 'pptx');
        const result = await P.buildDeck(JSZip, deck, { order: deck.slides.map((s) => s.path), texts: { 'ppt/slides/slide1.xml': { 0: ['Tom & <Jerry>'], 1: ['First', 'Mixed runs'] } } });
        expect(result.changes).toEqual(['Slide 1, Title 1, paragraph 1 changed']);
        const out = await JSZip.loadAsync(result.bytes);
        const xml = await text(out, 'ppt/slides/slide1.xml');
        expect(xml).toContain('<a:t>Tom &amp; &lt;Jerry&gt;</a:t>');
        expect(xml).toContain('<a:rPr lang="en-US" b="1"/>');
        expect(xml).toContain('<a:endParaRPr lang="en-US"/>');
        expect(xml).toContain('<a:t>Mixed </a:t></a:r><a:r><a:rPr b="1"/><a:t>runs</a:t>');
        const source = await JSZip.loadAsync(original);
        for (const name of ['ppt/media/image1.png', 'ppt/slides/slide2.xml', 'ppt/slides/slide3.xml', 'ppt/presentation.xml']) {
            expect(Array.from(await out.file(name).async('uint8array'))).toEqual(Array.from(await source.file(name).async('uint8array')));
        }
        const reread = await P.loadDeck(JSZip, result.bytes, 'pptx');
        expect(reread.slides[0].shapes[0].paragraphs).toEqual(['Tom & <Jerry>']);
    });
    it('merges mixed runs into one and fills an empty paragraph', async () => {
        const deck = await P.loadDeck(JSZip, await makeDeck(), 'pptx');
        const result = await P.buildDeck(JSZip, deck, { order: deck.slides.map((s) => s.path), texts: { 'ppt/slides/slide1.xml': { 1: ['First', 'One line\nonly'] }, 'ppt/slides/slide2.xml': { 1: ['Filled'] } } });
        const reread = await P.loadDeck(JSZip, result.bytes, 'pptx');
        expect(reread.slides[0].shapes[1].paragraphs).toEqual(['First', 'One line only']);
        expect(reread.slides[1].shapes[1].paragraphs).toEqual(['Filled']);
    });
    it('empties a paragraph and refuses a text list of the wrong length', async () => {
        const deck = await P.loadDeck(JSZip, await makeDeck(), 'pptx');
        const result = await P.buildDeck(JSZip, deck, { order: deck.slides.map((s) => s.path), texts: { 'ppt/slides/slide3.xml': { 0: [''] } } });
        expect((await P.loadDeck(JSZip, result.bytes, 'pptx')).slides[2].shapes[0].paragraphs).toEqual(['']);
        await rejectsWith(P.buildDeck(JSZip, deck, { order: deck.slides.map((s) => s.path), texts: { 'ppt/slides/slide3.xml': { 0: ['a', 'b'] } } }), 'shape');
    });
    it('reorders and deletes slides and cleans the package', async () => {
        const deck = await P.loadDeck(JSZip, await makeDeck(), 'pptx');
        const result = await P.buildDeck(JSZip, deck, { order: ['ppt/slides/slide3.xml', 'ppt/slides/slide1.xml'], texts: {} });
        expect(result.changes).toEqual(['Delete slide 2', 'New slide order: 3, 1']);
        const out = await JSZip.loadAsync(result.bytes);
        expect(out.file('ppt/slides/slide2.xml')).toBeNull();
        expect(out.file('ppt/notesSlides/notesSlide2.xml')).toBeNull();
        expect(await text(out, '[Content_Types].xml')).not.toContain('slide2.xml');
        expect(await text(out, '[Content_Types].xml')).not.toContain('notesSlide2');
        expect(await text(out, 'ppt/_rels/presentation.xml.rels')).not.toContain('rId3');
        const presentation = await text(out, 'ppt/presentation.xml');
        expect(presentation).toContain('<p:sldIdLst><p:sldId id="258" r:id="rId4"/><p:sldId id="256" r:id="rId2"/></p:sldIdLst>');
        expect(presentation).not.toContain('sectionLst');
        const reread = await P.loadDeck(JSZip, result.bytes, 'pptx');
        expect(reread.slides.map((s) => s.shapes[0].paragraphs[0])).toEqual(['Third', 'Hello & welcome']);
        expect(Array.from(await out.file('ppt/media/image1.png').async('uint8array'))).toEqual([137, 80, 78, 71, 1, 2, 3, 4]);
    });
    it('refuses empty, unknown and duplicate plans and links to a deleted slide', async () => {
        const deck = await P.loadDeck(JSZip, await makeDeck(), 'pptx');
        await rejectsWith(P.buildDeck(JSZip, deck, { order: [], texts: {} }), 'empty');
        await rejectsWith(P.buildDeck(JSZip, deck, { order: ['ppt/slides/nope.xml'], texts: {} }), 'unknown-slide');
        await rejectsWith(P.buildDeck(JSZip, deck, { order: ['ppt/slides/slide1.xml', 'ppt/slides/slide1.xml'], texts: {} }), 'duplicate');
        const linked = await P.loadDeck(JSZip, await makeDeck({ linkTo: 'slide3.xml' }), 'pptx');
        await rejectsWith(P.buildDeck(JSZip, linked, { order: ['ppt/slides/slide1.xml', 'ppt/slides/slide2.xml'], texts: {} }), 'linked');
    });
    it('drops macros and fixes the content type for pptm, ppsx and potx', async () => {
        const deck = await P.loadDeck(JSZip, await makeDeck({ macro: true, mainType: 'application/vnd.ms-powerpoint.presentation.macroEnabled.main+xml' }), 'pptm');
        const result = await P.buildDeck(JSZip, deck, { order: deck.slides.map((s) => s.path), texts: {} });
        const out = await JSZip.loadAsync(result.bytes);
        expect(out.file('ppt/vbaProject.bin')).toBeNull();
        expect(await text(out, 'ppt/_rels/presentation.xml.rels')).not.toContain('vbaProject');
        const types = await text(out, '[Content_Types].xml');
        expect(types).not.toContain('vbaProject');
        expect(types).toContain('presentationml.presentation.main+xml');
        expect(types).not.toContain('macroEnabled');
        expect(result.notes.join(' ')).toMatch(/Macros are dropped/);
        expect(P.lossNotes('ppsx').join(' ')).toMatch(/slide show/);
        expect(P.lossNotes('potx').join(' ')).toMatch(/template/);
    });
    it('rejects malformed and hostile packages', async () => {
        await rejectsWith(P.loadDeck(JSZip, new Uint8Array([1, 2, 3, 4]), 'pptx'), 'zip');
        const good = await makeDeck();
        await rejectsWith(P.loadDeck(JSZip, good.subarray(0, Math.floor(good.length / 2)), 'pptx'), 'zip');
        const noPres = new JSZip();
        noPres.file('x.txt', 'x');
        await rejectsWith(P.loadDeck(JSZip, await noPres.generateAsync({ type: 'uint8array' }), 'pptx'), 'not-pptx');
        const hostile = await JSZip.loadAsync(good);
        hostile.file('ppt/slides/slide1.xml', '<!DOCTYPE s [<!ENTITY x "y">]><p:sld/>');
        await rejectsWith(P.loadDeck(JSZip, await hostile.generateAsync({ type: 'uint8array' }), 'pptx'), 'xml-hostile');
        const escape = await JSZip.loadAsync(good);
        escape.file('ppt/_rels/presentation.xml.rels', '<Relationships xmlns="x">' + REL('rId2', 'slide', '../../etc/passwd') + '</Relationships>');
        await rejectsWith(P.loadDeck(JSZip, await escape.generateAsync({ type: 'uint8array' }), 'pptx'), 'bad-slide');
        const broken = await JSZip.loadAsync(good);
        broken.file('ppt/slides/slide1.xml', '<p:sld><p:sp><p:txBody><a:p>');
        await rejectsWith(P.loadDeck(JSZip, await broken.generateAsync({ type: 'uint8array' }), 'pptx'), 'xml-broken');
    });
    it('resolves targets only inside the package', () => {
        expect(P.resolveTarget('ppt/', 'slides/slide1.xml')).toBe('ppt/slides/slide1.xml');
        expect(P.resolveTarget('ppt/slides/', '../media/a.png')).toBe('ppt/media/a.png');
        expect(P.resolveTarget('ppt/', '../../x')).toBeNull();
        expect(P.resolveTarget('ppt/', 'http://evil/x')).toBeNull();
        expect(P.resolveTarget('ppt/', 'a\\b')).toBeNull();
    });
    it('names the copy', () => {
        expect(P.copyName('deck.pptm')).toBe('deck-edited.pptx');
        expect(P.copyName('')).toBe('presentation-edited.pptx');
    });
});

describe('docx writer and Word-family reader', () => {
    const blocks = [
        { type: 'heading', level: 1, text: 'Title & <more>' },
        { type: 'para', text: 'Plain paragraph' },
        { type: 'para', text: 'Bold line', bold: true },
        { type: 'para', text: 'Italic line', italic: true },
        { type: 'list', ordered: false, text: 'Bullet one' },
        { type: 'list', ordered: true, text: 'Number one' },
        { type: 'table', rows: [['a', 'b'], ['c', 'd\nsecond']] },
        { type: 'heading', level: 3, text: 'Small head' },
    ];
    it('round-trips headings, paragraphs, lists and tables', async () => {
        const bytes = await D.buildDocx(JSZip, blocks, { title: 'T' });
        const back = await W.fromDocx(JSZip, bytes);
        expect(back[0]).toEqual({ type: 'heading', level: 1, text: 'Title & <more>' });
        expect(back[1]).toMatchObject({ type: 'para', text: 'Plain paragraph' });
        expect(back[2]).toMatchObject({ type: 'para', text: 'Bold line', bold: true });
        expect(back[3]).toMatchObject({ type: 'para', text: 'Italic line', italic: true });
        expect(back[4]).toMatchObject({ type: 'list', text: 'Bullet one' });
        expect(back[6]).toEqual({ type: 'table', rows: [['a', 'b'], ['c', 'd\nsecond']] });
        expect(back[7]).toEqual({ type: 'heading', level: 3, text: 'Small head' });
        const zip = await JSZip.loadAsync(bytes);
        expect(Object.keys(zip.files).sort()).toEqual(['[Content_Types].xml', '_rels/', '_rels/.rels', 'docProps/', 'docProps/core.xml', 'word/', 'word/_rels/', 'word/_rels/document.xml.rels', 'word/document.xml', 'word/numbering.xml', 'word/styles.xml']);
        expect(await zip.file('word/document.xml').async('string')).toContain('<w:numId w:val="2"/>');
    });
    it('cannot be made to add markup through text', async () => {
        const evil = '</w:t></w:r></w:p><w:p><w:r><w:t>INJECTED<!--&';
        const bytes = await D.buildDocx(JSZip, [{ type: 'para', text: evil }, { type: 'table', rows: [[evil]] }], { title: evil });
        const back = await W.fromDocx(JSZip, bytes);
        expect(back).toEqual([{ type: 'para', text: evil }, { type: 'table', rows: [[evil]] }]);
    });
    it('removes characters XML cannot hold and handles tabs', async () => {
        const bytes = await D.buildDocx(JSZip, [{ type: 'para', text: 'a\u0000b\u000bc\ud800d\te' }]);
        const back = await W.fromDocx(JSZip, bytes);
        expect(back[0].text).toBe('abcd\te');
    });
    it('writes an empty document that still opens, and two adjacent tables apart', async () => {
        expect(await W.fromDocx(JSZip, await D.buildDocx(JSZip, []))).toEqual([]);
        const back = await W.fromDocx(JSZip, await D.buildDocx(JSZip, [{ type: 'table', rows: [['1']] }, { type: 'table', rows: [['2']] }]));
        expect(back.map((b) => b.type)).toEqual(['table', 'table']);
    });
    it('refuses malformed blocks and limits', async () => {
        await rejectsWith(D.buildDocx(JSZip, [{ type: 'nope' }]), 'blocks');
        await rejectsWith(D.buildDocx(JSZip, 'x'), 'blocks');
        await rejectsWith(D.buildDocx(JSZip, [null]), 'blocks');
        await rejectsWith(D.buildDocx(JSZip, [{ type: 'table', rows: [] }]), 'table');
        await rejectsWith(D.buildDocx(JSZip, [{ type: 'table', rows: [new Array(201).fill('x')] }]), 'table');
        await rejectsWith(D.buildDocx(JSZip, [{ type: 'para', text: 'x'.repeat(D.LIMITS.maxTextChars + 1) }]), 'too-long');
        await rejectsWith(D.buildDocx(JSZip, new Array(D.LIMITS.maxBlocks + 1).fill({ type: 'para', text: 'x' })), 'too-many');
    });
    it('reads a Word file by style and ignores text boxes and deleted text', async () => {
        const ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
        const zip = new JSZip();
        zip.file('word/document.xml', '<w:document ' + ns + '><w:body>'
            + '<w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>Head</w:t></w:r></w:p>'
            + '<w:p><w:r><w:t>Outer</w:t></w:r><w:r><w:pict><w:txbxContent><w:p><w:r><w:t>BOXED</w:t></w:r></w:p></w:txbxContent></w:pict></w:r><w:del><w:r><w:delText>gone</w:delText></w:r></w:del></w:p>'
            + '<w:sdt><w:sdtContent><w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:rPr><w:b w:val="0"/></w:rPr><w:t>In control</w:t></w:r></w:p></w:sdtContent></w:sdt>'
            + '<w:p/></w:body></w:document>');
        const back = await W.fromDocx(JSZip, await zip.generateAsync({ type: 'uint8array' }));
        expect(back).toEqual([{ type: 'heading', level: 2, text: 'Head' }, { type: 'para', text: 'Outer' }, { type: 'list', ordered: false, text: 'In control' }]);
    });
    it('rejects hostile and broken Word packages', async () => {
        await rejectsWith(W.fromDocx(JSZip, new Uint8Array([9, 9, 9])), 'zip');
        const empty = new JSZip();
        empty.file('a.txt', 'a');
        await rejectsWith(W.fromDocx(JSZip, await empty.generateAsync({ type: 'uint8array' })), 'missing');
        const hostile = new JSZip();
        hostile.file('word/document.xml', '<!DOCTYPE d [<!ENTITY a "aaaa">]><w:document><w:body><w:p><w:r><w:t>&a;</w:t></w:r></w:p></w:body></w:document>');
        await rejectsWith(W.fromDocx(JSZip, await hostile.generateAsync({ type: 'uint8array' })), 'xml-hostile');
        const open = new JSZip();
        open.file('word/document.xml', '<w:document><w:body><w:p><w:r><w:t>never closed');
        await rejectsWith(W.fromDocx(JSZip, await open.generateAsync({ type: 'uint8array' })), 'xml-broken');
        const nobody = new JSZip();
        nobody.file('word/document.xml', '<w:document/>');
        await rejectsWith(W.fromDocx(JSZip, await nobody.generateAsync({ type: 'uint8array' })), 'no-body');
    });
    it('builds blocks from paragraphs, the legacy model and epub chapters', () => {
        expect(W.fromParagraphs(['a', '  ', 'b', 5])).toEqual([{ type: 'para', text: 'a' }, { type: 'para', text: 'b' }]);
        expect(W.fromParagraphs(null)).toEqual([]);
        const legacy = W.fromLegacy({ title: 'T', sections: [{ title: 'S', blocks: [{ type: 'p', text: 'x' }, { type: 'break' }, { type: 'table', rows: [['1', 2]] }] }] });
        expect(legacy).toEqual([{ type: 'heading', level: 1, text: 'T' }, { type: 'heading', level: 2, text: 'S' }, { type: 'para', text: 'x' }, { type: 'table', rows: [['1', '2']] }]);
        const parse = (html) => new JSDOM(html).window.document;
        const epub = W.fromEpub({ title: 'Book', author: 'Me', chapters: [{ title: 'One', html: '<h2>Sub</h2><p>Hello   <b>there</b></p><ul><li>x</li></ul><script>alert(1)</script><table><tr><td>1</td><td>2</td></tr></table>' }] }, parse);
        expect(epub.map((b) => b.type)).toEqual(['heading', 'para', 'heading', 'heading', 'para', 'list', 'table']);
        expect(epub[4].text).toBe('Hello there');
        expect(JSON.stringify(epub)).not.toContain('alert');
    });
    it('edits the list', () => {
        const list = [{ type: 'para', text: 'a' }, { type: 'para', text: 'b' }, { type: 'table', rows: [['x']] }];
        expect(W.move(list, 0, 1).map((b) => b.text)).toEqual(['b', 'a', undefined]);
        expect(W.move(list, 0, -1)).toBe(list);
        expect(W.remove(list, 1)).toHaveLength(2);
        expect(W.insertAfter(list, 0)[1]).toEqual({ type: 'para', text: '' });
        expect(W.setKind(list[0], 'h2')).toEqual({ type: 'heading', level: 2, text: 'a' });
        expect(W.setKind(list[0], 'ordered')).toEqual({ type: 'list', ordered: true, text: 'a' });
        expect(() => W.setKind(list[0], 'h9')).toThrow(/Unknown/);
        expect(W.kindOf({ type: 'heading', level: 3, text: '' })).toBe('h3');
        expect(W.describeChanges(list, W.clone(list))).toEqual([]);
        expect(W.describeChanges(list, W.remove(list, 0))[0]).toMatch(/1 block removed/);
        expect(W.describeChanges(list, W.move(list, 0, 1))[0]).toBe('Blocks were reordered');
    });
    it('states the losses per extension', () => {
        expect(W.lossNotes('docm').join(' ')).toMatch(/Macros are removed/);
        expect(W.lossNotes('epub').join(' ')).toMatch(/Chapters/);
        expect(W.copyName('Book.epub')).toBe('Book-edited.docx');
    });
});

describe('spreadsheet copy rules', () => {
    it('recognises the formats and names the copy', () => {
        for (const ext of ['xlsm', 'xltx', 'xltm', 'xls', 'xlsb', 'ods']) expect(S.isCopySheet(ext)).toBe(true);
        for (const ext of ['xlsx', 'csv', '', undefined]) expect(S.isCopySheet(ext)).toBe(false);
        expect(S.copyName('Budget.xlsm')).toBe('Budget-edited.xlsx');
    });
    it('says what each format loses', () => {
        expect(S.lossNotes('xlsm').join(' ')).toMatch(/Macros are dropped/);
        expect(S.lossNotes('xlsm').join(' ')).toMatch(/Formulas keep their text/);
        expect(S.lossNotes('xls').join(' ')).toMatch(/last calculated values/);
        expect(S.lossNotes('xltx').join(' ')).toMatch(/template/);
    });
});
