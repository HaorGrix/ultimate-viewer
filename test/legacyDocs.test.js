import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const Cfb = require('../src/webview/engines/legacy/cfb.js');
const Word = require('../src/webview/engines/legacy/wordBinary.js');
const Ppt = require('../src/webview/engines/legacy/pptBinary.js');
const Msg = require('../src/webview/engines/legacy/msgReader.js');
const Ebook = require('../src/webview/engines/legacy/ebook.js');
const Mail = require('../src/webview/engines/legacy/mailCards.js');
const Zip = require('../src/webview/engines/legacy/zipDocs.js');
const Legacy = require('../src/webview/engines/legacy/readers.js');
const Formats = require('../src/webview/formats.js');
const JSZip = require('jszip');
const B = require('./helpers/legacyBuilders.js');

const fixture = (name) => new Uint8Array(readFileSync(join(__dirname, 'fixtures', 'legacy', name)));
const decode = (b) => new TextDecoder().decode(b);

describe('compound file reader', () => {
    const stream = new Uint8Array(1500).map((_, i) => i % 251);
    const file = B.buildCfb([{ name: 'Data', data: stream }, { name: 'Dir', children: [{ name: 'Inner', data: B.ascii('inside') }] }]);

    it('reads streams and nested storages', () => {
        const cfb = Cfb.open(file);
        expect(Array.from(cfb.readByName('Data'))).toEqual(Array.from(stream));
        const dir = cfb.find('Dir');
        expect(decode(cfb.readByName('Inner', dir))).toBe('inside');
        expect(cfb.readByName('Missing')).toBeNull();
    });

    it('refuses a wrong signature, a short file and a file over the sector cap', () => {
        expect(() => Cfb.open(new Uint8Array(600))).toThrow(/not a compound file/);
        expect(() => Cfb.open(file.subarray(0, 100))).toThrow();
        expect(() => Cfb.open(file, { maxSectors: 2 })).toThrow(/too many sectors/);
    });

    it('stops on a looping FAT chain instead of hanging', () => {
        const bad = file.slice();
        const dv = new DataView(bad.buffer);
        // The Data stream starts after the directory (sector 2); point its first sector back at itself.
        dv.setUint32(512 + 2 * 4, 2, true);
        expect(() => Cfb.open(bad).readByName('Data')).toThrow(/looping|longer/);
    });

    it('stops on a looping DIFAT chain', () => {
        const bad = file.slice();
        const dv = new DataView(bad.buffer);
        dv.setUint32(44, 200, true);
        dv.setUint32(68, 1, true);
        dv.setUint32(72, 1, true);
        expect(() => Cfb.open(bad)).toThrow();
    });

    it('does not read a truncated stream past the end', () => {
        expect(() => Cfb.open(file.subarray(0, 512 * 4)).readByName('Data')).toThrow();
    });
});

describe('Word 97 reader', () => {
    it('reads text, a table and properties from a real .doc fixture', () => {
        const r = Word.read(fixture('sample.doc'));
        expect(r.blocks[0]).toEqual({ type: 'p', text: 'FileGrix sample document' });
        expect(r.blocks.find((b) => b.type === 'table').rows).toEqual([['Name', 'Value'], ['Alpha', '1']]);
        expect(r.notes[0]).toMatch(/not decoded/);
    });

    it('reports a compound file that is not a Word document', () => {
        expect(() => Word.read(B.buildCfb([{ name: 'Other', data: B.ascii('x') }]))).toThrow(/WordDocument/);
    });

    it('reports an encrypted document instead of reading it', () => {
        const doc = fixture('sample.doc');
        const cfb = Cfb.open(doc);
        const word = cfb.readByName('WordDocument');
        expect(word.length).toBeGreaterThan(0);
        const flagged = B.buildCfb([{ name: 'WordDocument', data: Uint8Array.from(word, (b, i) => (i === 0x0b ? b | 0x01 : b)) }, { name: '1Table', data: B.ascii('x') }]);
        expect(Word.read(flagged).notes[0]).toMatch(/password protected/);
    });

    it('never hangs or throws a non-Error on cut or damaged files', () => {
        const doc = fixture('sample.doc');
        for (let cut = 0; cut < doc.length; cut += 700) {
            try { Word.read(doc.subarray(0, cut)); } catch (e) { expect(e).toBeInstanceOf(Error); }
        }
        const damaged = doc.slice();
        for (let i = 512; i < damaged.length; i += 37) damaged[i] ^= 0xff;
        try { Word.read(damaged); } catch (e) { expect(e).toBeInstanceOf(Error); }
    });

    it('drops field instructions and turns control marks into text', () => {
        const blocks = Word.toParagraphs('See \u0013 HYPERLINK x\u0014the link\u0015 now\rA\u0007B\u0007\u0007\rLast');
        expect(blocks[0].text).toBe('See the link now');
        expect(blocks[1].type).toBe('table');
        expect(blocks[2].text).toBe('Last');
    });
});

describe('PowerPoint 97 reader', () => {
    const stream = B.pptStream(
        [[[0, 'First title'], [1, 'Body one', true]], [[0, 'Second title'], [1, 'Body two']]],
        [[[2, 'Speaker note']]],
    );
    const file = B.buildCfb([{ name: 'PowerPoint Document', data: stream }]);

    it('lists slide titles, text and notes', () => {
        const r = Ppt.read(file);
        expect(r.slideCount).toBe(2);
        expect(r.slides[0]).toMatchObject({ title: 'First title', paragraphs: ['Body one'] });
        expect(r.slides[1].title).toBe('Second title');
        expect(r.speakerNotes).toEqual(['Speaker note']);
    });

    it('refuses a file without the presentation stream and survives nesting bombs', () => {
        expect(() => Ppt.read(B.buildCfb([{ name: 'X', data: B.ascii('x') }]))).toThrow(/PowerPoint Document/);
        let nest = B.record(0x0f9f, 0, 0, new Uint8Array(4));
        for (let i = 0; i < 60; i++) nest = B.record(0x03e8, 0, 0xf, nest);
        expect(() => Ppt.read(B.buildCfb([{ name: 'PowerPoint Document', data: nest }]))).toThrow(/nested too deeply/);
    });

    it('ignores a record whose length runs past the stream', () => {
        const cut = stream.subarray(0, stream.length - 3);
        expect(() => Ppt.read(B.buildCfb([{ name: 'PowerPoint Document', data: cut }]))).not.toThrow();
    });
});

describe('Outlook message reader', () => {
    const file = B.buildMsg({ '0037': 'Quarterly plan', '0C1A': 'Sam', '0C1F': 'sam@example.invalid', '0E04': 'Rita', 1000: 'Hello Rita.\r\n\r\nSee attached.' }, [{ name: 'plan.xlsx', data: new Uint8Array(2048) }]);

    it('reads headers, body and the attachment list', () => {
        const r = Msg.read(file);
        expect(r.title).toBe('Quarterly plan');
        expect(r.meta).toContainEqual(['From', 'Sam <sam@example.invalid>']);
        expect(r.body).toContain('See attached.');
        expect(r.attachments).toEqual([{ name: 'plan.xlsx', size: 2048 }]);
    });

    it('refuses a compound file that is not a message', () => {
        expect(() => Msg.read(B.buildCfb([{ name: 'WordDocument', data: B.ascii('x') }]))).toThrow(/not an Outlook message/);
    });
});

describe('e-book readers', () => {
    const html = '<html><body><h1>One</h1><p>First &amp; text.</p><mbp:pagebreak/><h2>Two</h2><p>Second text.</p></body></html>';

    it('reads an uncompressed MOBI book with its author', () => {
        const r = Ebook.readMobi(B.buildMobi(html, 1));
        expect(r.meta).toContainEqual(['Author', 'Ada Writer']);
        expect(r.meta).toContainEqual(['Title', 'Name']);
        expect(r.chapters.map((c) => c.title)).toEqual(['One', 'Two']);
        expect(r.chapters[0].paragraphs).toEqual(['First & text.']);
    });

    it('reads PalmDOC literal and back-reference compression', () => {
        expect(r2('abc')).toBe('abc');
        const out = [];
        Ebook.palmDocDecompress(Uint8Array.from([0x61, 0x62, 0x63, 0x80, 0x18]), out, 100);
        expect(String.fromCharCode(...out)).toBe('abcabc');
        const bad = [];
        Ebook.palmDocDecompress(Uint8Array.from([0x61, 0x80, 0x18]), bad, 100);
        expect(bad.length).toBe(1);
        function r2(s) { const o = []; Ebook.palmDocDecompress(Uint8Array.from(s, (c) => c.charCodeAt(0)), o, 100); return String.fromCharCode(...o); }
    });

    it('reports DRM and unsupported compression instead of reading', () => {
        expect(Ebook.readMobi(B.buildMobi(html, 1, { encrypted: true })).notes.join(' ')).toMatch(/DRM/);
        expect(Ebook.readMobi(B.buildMobi(html, 17480)).notes.join(' ')).toMatch(/Huffman/);
    });

    it('rejects a damaged record list', () => {
        const book = B.buildMobi(html, 1);
        expect(() => Ebook.readMobi(book.subarray(0, 90))).toThrow();
        expect(() => Ebook.readMobi(book.subarray(0, 40))).toThrow();
    });

    it('reads FictionBook metadata and sections', () => {
        const r = Ebook.readFb2(fixture('sample.fb2'));
        expect(r.meta).toContainEqual(['Author', 'Jane Doe']);
        expect(r.chapters[0].paragraphs).toEqual(['Hello.']);
    });

    it('refuses other XML and over-deep nesting', () => {
        expect(() => Ebook.readFb2(B.ascii('<root/>'))).toThrow(/not a FictionBook/);
        expect(() => Ebook.readFb2(B.ascii('<FictionBook>' + '<section>'.repeat(200)))).toThrow(/nested too deeply/);
    });
});

describe('mailbox, calendar and contacts', () => {
    it('lists mbox messages with headers and bodies', () => {
        const r = Mail.readMbox(fixture('sample.mbox'), Formats.parseEml);
        expect(r.items.length).toBe(5);
        expect(r.items[0].title).toBe('NetworkX');
        expect(r.items[0].fields).toContainEqual(['From', 'Alice <alice@edu>']);
        expect(r.items[0].body).toContain('Bob, check out');
    });

    it('splits only at From lines that start a line', () => {
        const text = 'From a@b Thu Jan 1 00:00:00 2026\nSubject: A\n\nbody\nnot From here\nFrom c@d Thu Jan 1 00:00:00 2026\nSubject: B\n\nsecond\n';
        expect(Mail.splitMbox(B.ascii(text)).messages.length).toBe(2);
    });

    it('counts a message it cannot parse instead of failing the list', () => {
        const r = Mail.readMbox(B.ascii('From a@b x\nSubject: A\n\nbody\n'), () => { throw new Error('bad'); });
        expect(r.items.length).toBe(0);
        expect(r.notes.join(' ')).toMatch(/could not be read/);
    });

    it('reads events with unfolded, unescaped text and formatted dates', () => {
        const ics = 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:Planning\\, part\r\n  one\r\nDTSTART:20260102T090000Z\r\nDTEND;TZID=Asia/Dhaka:20260102T100000\r\nLOCATION:Room 4\\; floor 2\r\nDESCRIPTION:Line one\\nLine two\r\nATTENDEE;CN=Ana:mailto:ana@example.invalid\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n';
        const r = Mail.readIcs(ics);
        expect(r.items[0].title).toBe('Planning, part one');
        expect(r.items[0].fields).toContainEqual(['Starts', '2026-01-02 09:00 UTC']);
        expect(r.items[0].fields).toContainEqual(['Ends', '2026-01-02 10:00 (Asia/Dhaka)']);
        expect(r.items[0].fields).toContainEqual(['Where', 'Room 4; floor 2']);
        expect(r.items[0].body).toBe('Line one\nLine two');
        expect(r.items[0].fields).toContainEqual(['Attendees', 'Ana <ana@example.invalid>']);
        expect(Mail.readIcs(decode(fixture('sample.ics'))).items[0].title).toBe('Sample meeting');
        expect(Mail.readIcs('nothing here').notes[0]).toMatch(/No events/);
    });

    it('reads contacts and notes that photos are not shown', () => {
        const vcf = 'BEGIN:VCARD\nVERSION:3.0\nFN:Jane Sample\nORG:Acme;Sales\nTEL;TYPE=CELL:+880 1\nEMAIL;TYPE=work:jane@example.invalid\nPHOTO;ENCODING=b:AAAA\nEND:VCARD\n';
        const r = Mail.readVcf(vcf);
        expect(r.items[0].title).toBe('Jane Sample');
        expect(r.items[0].fields).toContainEqual(['Phone (cell)', '+880 1']);
        expect(r.notes[0]).toMatch(/photos are not shown/);
        expect(Mail.readVcf(decode(fixture('sample.vcf'))).items.length).toBe(1);
    });
});

describe('Visio and iWork readers', () => {
    it('reads Visio page names, shape text and images', async () => {
        const zip = new JSZip();
        zip.file('visio/pages/pages.xml', '<Pages><Page ID="0" Name="Network &amp; plan"><Rel r:id="rId1"/></Page></Pages>');
        zip.file('visio/pages/_rels/pages.xml.rels', '<Relationships><Relationship Id="rId1" Target="page1.xml"/></Relationships>');
        zip.file('visio/pages/page1.xml', '<PageContents><Shapes><Shape ID="1"><Text>Router <cp IX="0"/>A</Text></Shape><Shape ID="2"/></Shapes></PageContents>');
        zip.file('visio/media/image1.png', Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0]));
        const r = await Zip.readVsdx(JSZip, await zip.generateAsync({ type: 'uint8array' }));
        expect(r.sections).toEqual([{ title: 'Network & plan', paragraphs: ['Router A'] }]);
        expect(r.images[0]).toMatchObject({ name: 'image1.png', mime: 'image/png' });
    });

    it('refuses a zip that is not a Visio drawing', async () => {
        const zip = new JSZip();
        zip.file('a.txt', 'x');
        await expect(Zip.readVsdx(JSZip, await zip.generateAsync({ type: 'uint8array' }))).rejects.toThrow(/not a Visio/);
    });

    it('decompresses Snappy and rejects damaged blocks', () => {
        const plain = B.ascii('The quick brown fox jumps over the lazy dog');
        expect(decode(Zip.snappy(B.snappyLiteral(plain), 1000))).toBe(decode(plain));
        // literal "abcd" then a copy of 4 bytes from 4 back: "abcdabcd"
        expect(decode(Zip.snappy(Uint8Array.from([8, 3 << 2, 0x61, 0x62, 0x63, 0x64, 0x01, 4]), 100))).toBe('abcdabcd');
        expect(Zip.snappy(Uint8Array.from([10, 0x04, 0x61]), 100)).toBeNull();
        expect(Zip.snappy(B.snappyLiteral(plain), 5)).toBeNull();
    });

    it('picks text out of a new-format bundle and the preview image', async () => {
        const plain = B.concat(Uint8Array.from([0x0a, 0x04, 0x00, 0x01, 0x02]), B.ascii('This paragraph came from the document body.'), Uint8Array.from([0, 1, 2]));
        const block = B.snappyLiteral(plain);
        const iwa = B.concat(Uint8Array.from([0, block.length & 255, (block.length >> 8) & 255, 0]), block);
        const zip = new JSZip();
        zip.file('Index/Document.iwa', iwa);
        zip.file('preview.jpg', Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]));
        const r = await Zip.readIwork(JSZip, await zip.generateAsync({ type: 'uint8array' }), 'Pages');
        expect(r.sections[0].paragraphs).toContain('This paragraph came from the document body.');
        expect(r.images[0].mime).toBe('image/jpeg');
        expect(r.notes.join(' ')).toMatch(/best-effort/);
    });

    it('reads text from an old XML bundle', async () => {
        const zip = new JSZip();
        zip.file('index.xml', '<sf:text-storage><sf:p>Old <sf:span>format</sf:span> text</sf:p></sf:text-storage>');
        const r = await Zip.readIwork(JSZip, await zip.generateAsync({ type: 'uint8array' }), 'Pages');
        expect(r.sections[0].paragraphs).toEqual(['Old format text']);
    });
});

describe('dispatcher', () => {
    it('maps extensions to viewer kinds', () => {
        expect(Legacy.kindFor('doc', 'ole')).toBe('legacy');
        expect(Legacy.kindFor('dot', 'text')).toBeNull();
        expect(Legacy.kindFor('xlsb', 'zip')).toBe('xls');
        expect(Legacy.kindFor('key', 'zip')).toBe('legacy');
        expect(Legacy.kindFor('key', 'text')).toBeNull();
        expect(Legacy.kindFor('key', 'binary')).toBeNull();
        expect(Legacy.kindFor('ott', 'zip')).toBe('odt');
        expect(Legacy.kindFor('mbox', 'text')).toBe('legacy');
        expect(Legacy.kindFor('pdf', 'pdf')).toBeNull();
    });

    it('builds one display model for every family', async () => {
        const deps = { JSZip, parseEml: Formats.parseEml };
        const doc = await Legacy.read('doc', fixture('sample.doc'), deps);
        expect(doc.sections[0].blocks.length).toBeGreaterThan(1);
        const ics = await Legacy.read('ics', fixture('sample.ics'), deps);
        expect(ics.items.length).toBe(1);
        expect(ics.raw).toContain('BEGIN:VCALENDAR');
        await expect(Legacy.read('xyz', new Uint8Array(1), deps)).rejects.toThrow(/No reader/);
    });
});
