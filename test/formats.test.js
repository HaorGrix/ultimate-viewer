import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import zlib from 'node:zlib';

const require = createRequire(import.meta.url);
const F = require('../src/webview/formats.js');
const JSZip = require('jszip');

const enc = (s) => new TextEncoder().encode(s);
const bytesOf = (...parts) => Uint8Array.from(parts.flat());
const pad = (arr, n) => Uint8Array.from({ length: n }, (_, i) => arr[i] || 0);
const sniff = async (bytes, name) => (await F.sniff(bytes, name, JSZip)).kind;

async function makeZip(files) {
    const zip = new JSZip();
    for (const [name, content] of Object.entries(files)) zip.file(name, content);
    return zip.generateAsync({ type: 'uint8array' });
}

function tarHeader({ name, size = 0, type = '0', mtime = 1700000000, prefix = '' }) {
    const h = new Uint8Array(512);
    const put = (str, at) => h.set(enc(str), at);
    put(name, 0);
    put('0000644\0', 100);
    put('0000000\0', 108);
    put('0000000\0', 116);
    put(size.toString(8).padStart(11, '0') + '\0', 124);
    put(mtime.toString(8).padStart(11, '0') + '\0', 136);
    put('        ', 148);
    put(type, 156);
    put('ustar\x0000', 257);
    put(prefix, 345);
    const sum = h.reduce((a, b) => a + b, 0);
    put(sum.toString(8).padStart(6, '0') + '\0 ', 148);
    return h;
}

function tarBlock(data) {
    return pad(data, Math.ceil(data.length / 512) * 512);
}

function buildTar(entries) {
    const parts = [];
    for (const e of entries) {
        parts.push(tarHeader(e));
        if (e.data) parts.push(tarBlock(e.data));
    }
    parts.push(new Uint8Array(1024));
    return bytesOf(...parts.map((p) => Array.from(p)));
}

describe('sniff: magic bytes', () => {
    const cases = [
        ['pdf', enc('%PDF-1.7\n1 0 obj')],
        ['ole', bytesOf([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1], new Array(20).fill(0))],
        ['rtf', enc('{\\rtf1\\ansi hello}')],
        ['gzip', zlib.gzipSync(enc('hello'))],
        ['png', bytesOf([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], new Array(16).fill(0))],
        ['jpeg', bytesOf([0xff, 0xd8, 0xff, 0xe0], new Array(16).fill(0))],
        ['gif', enc('GIF89a\x01\x00\x01\x00')],
        ['webp', bytesOf(Array.from(enc('RIFF')), [1, 0, 0, 0], Array.from(enc('WEBPVP8 ')))],
        ['wav', bytesOf(Array.from(enc('RIFF')), [1, 0, 0, 0], Array.from(enc('WAVEfmt ')))],
        ['ico', bytesOf([0, 0, 1, 0, 1, 0], new Array(20).fill(0))],
        ['avif', bytesOf([0, 0, 0, 24], Array.from(enc('ftypavif')), new Array(12).fill(0))],
        ['mp4', bytesOf([0, 0, 0, 24], Array.from(enc('ftypisom')), new Array(12).fill(0))],
        ['mov', bytesOf([0, 0, 0, 20], Array.from(enc('ftypqt  ')), new Array(12).fill(0))],
        ['m4a', bytesOf([0, 0, 0, 24], Array.from(enc('ftypM4A ')), new Array(12).fill(0))],
        ['webm', bytesOf([0x1a, 0x45, 0xdf, 0xa3], new Array(20).fill(0x81))],
        ['mp3', enc('ID3\x03\x00\x00\x00\x00\x00\x00')],
        ['mp3', bytesOf([0xff, 0xfb, 0x90, 0x00], new Array(20).fill(1))],
    ];
    for (const [kind, bytes] of cases) {
        it('detects ' + kind, async () => {
            const result = await F.sniff(bytes, 'file.bin', JSZip);
            expect(result.kind).toBe(kind);
            expect(result.confidence).toBeGreaterThan(0.8);
        });
    }

    it('detects bmp only with a plausible header', async () => {
        const bmp = new Uint8Array(40);
        bmp.set(enc('BM'), 0);
        bmp[14] = 40;
        expect(await sniff(bmp, 'a.bmp')).toBe('bmp');
        expect(await sniff(enc('BMW is a car maker. Nothing else here.'), 'a.txt')).toBe('text');
    });

    it('detects tar by ustar at offset 257', async () => {
        const tar = buildTar([{ name: 'a.txt', size: 2, data: enc('hi') }]);
        expect(await sniff(tar, 'x.dat')).toBe('tar');
    });

    it('finds a PDF header after a short preamble', async () => {
        expect(await sniff(enc('\n\n%PDF-1.4\nstuff'), 'a.pdf')).toBe('pdf');
    });

    it('reports heic as binary (not previewable)', async () => {
        const heic = bytesOf([0, 0, 0, 24], Array.from(enc('ftypheic')), new Array(12).fill(0));
        expect(await sniff(heic, 'a.heic')).toBe('binary');
    });
});

describe('sniff: zip family', () => {
    it('distinguishes docx, xlsx, pptx, epub, odt/ods/odp and plain zip', async () => {
        expect(await sniff(await makeZip({ 'word/document.xml': '<w/>' }), 'a.zip')).toBe('docx');
        expect(await sniff(await makeZip({ 'xl/workbook.xml': '<w/>' }), 'a.zip')).toBe('xlsx');
        expect(await sniff(await makeZip({ 'ppt/presentation.xml': '<w/>' }), 'a.zip')).toBe('pptx');
        expect(await sniff(await makeZip({ mimetype: 'application/epub+zip' }), 'a.zip')).toBe('epub');
        expect(await sniff(await makeZip({ 'META-INF/container.xml': '<c/>' }), 'a.zip')).toBe('epub');
        expect(await sniff(await makeZip({ mimetype: 'application/vnd.oasis.opendocument.text' }), 'a.zip')).toBe('odt');
        expect(await sniff(await makeZip({ mimetype: 'application/vnd.oasis.opendocument.spreadsheet' }), 'a.zip')).toBe('ods');
        expect(await sniff(await makeZip({ mimetype: 'application/vnd.oasis.opendocument.presentation' }), 'a.zip')).toBe('odp');
        expect(await sniff(await makeZip({ 'readme.txt': 'hi' }), 'a.zip')).toBe('zip');
    });

    it('does not trust the extension: a .docx without word/document.xml is a zip', async () => {
        expect(await sniff(await makeZip({ 'readme.txt': 'hi' }), 'report.docx')).toBe('zip');
    });

    it('falls back to zip when JSZip is not supplied or the zip is damaged', async () => {
        const zip = await makeZip({ 'word/document.xml': '<w/>' });
        expect((await F.sniff(zip, 'a.docx')).kind).toBe('zip');
        const damaged = zip.slice(0, 40);
        const result = await F.sniff(damaged, 'a.docx', JSZip);
        expect(result.kind).toBe('zip');
        expect(result.confidence).toBeLessThan(0.5);
    });
});

describe('sniff: text, binary and renamed files', () => {
    it('detects a PDF renamed to .txt by content', async () => {
        expect(await sniff(enc('%PDF-1.4\n%%EOF'), 'notes.txt')).toBe('pdf');
    });

    it('detects a PNG renamed to .json', async () => {
        const png = bytesOf([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], new Array(8).fill(0));
        expect(await sniff(png, 'data.json')).toBe('png');
    });

    it('treats plain UTF-8 as text, including multi-byte characters cut at the sample edge', async () => {
        expect(await sniff(enc('hello world\nsecond line\n'), 'a.log')).toBe('text');
        expect(await sniff(enc('café 中文 \u{1F600}'), 'a.txt')).toBe('text');
        const big = enc('é'.repeat(40000));
        expect(await sniff(big, 'a.txt')).toBe('text');
    });

    it('treats UTF-16 with a BOM as text', async () => {
        const le = bytesOf([0xff, 0xfe], ...Array.from('hello there').map((c) => [c.charCodeAt(0), 0]));
        const be = bytesOf([0xfe, 0xff], ...Array.from('hello there').map((c) => [0, c.charCodeAt(0)]));
        expect(await sniff(le, 'a.txt')).toBe('text');
        expect(await sniff(be, 'a.txt')).toBe('text');
    });

    it('treats NUL bytes, invalid UTF-8 and control-heavy data as binary', async () => {
        expect(await sniff(bytesOf(Array.from(enc('abc')), [0], Array.from(enc('def'))), 'a.txt')).toBe('binary');
        expect(await sniff(bytesOf([0xc3, 0x28, 0xa0, 0xa1, 0x41, 0x42]), 'a.txt')).toBe('binary');
        expect(await sniff(Uint8Array.from({ length: 200 }, (_, i) => (i % 2 ? 0x41 : 0x01)), 'a.txt')).toBe('binary');
    });

    it('treats an empty file as text', async () => {
        expect(await sniff(new Uint8Array(0), 'a.bin')).toBe('text');
    });

    it('uses the extension only to break ties between text formats', async () => {
        const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>';
        expect(await sniff(enc(svg), 'a.txt')).toBe('svg');
        expect(await sniff(enc('<?xml version="1.0"?>\n' + svg), 'a.svg')).toBe('svg');
        expect(await sniff(enc('<!DOCTYPE html><html><body>x</body></html>'), 'a.txt')).toBe('html');
        expect(await sniff(enc('<p>fragment</p>'), 'a.html')).toBe('html');
        expect(await sniff(enc('<p>fragment</p>'), 'a.txt')).toBe('text');
        expect(await sniff(enc('{"a":1}'), 'a.json')).toBe('json');
        expect(await sniff(enc('{"a":1}'), 'a.txt')).toBe('text');
        expect(await sniff(enc('From: a@b.c\nSubject: hi\n\nbody'), 'a.eml')).toBe('eml');
        expect(await sniff(enc('Received: x\nFrom: a@b.c\nSubject: hi\nDate: now\n\nbody'), 'mail.txt')).toBe('eml');
        expect(await sniff(enc('just words'), 'a.eml')).toBe('text');
    });

    it('refuses inputs over 200 MB and non-byte input', async () => {
        await expect(F.sniff('text')).rejects.toThrow(/bytes/);
        const big = new Uint8Array(201 * 1024 * 1024);
        await expect(F.sniff(big, 'a.bin')).rejects.toThrow(/200 MB/);
    });
});

describe('describe', () => {
    it('gives labels and preview flags', () => {
        expect(F.describe('pdf')).toEqual({ label: 'PDF document', canPreview: true });
        expect(F.describe('ole').canPreview).toBe(false);
        expect(F.describe('binary').canPreview).toBe(false);
        expect(F.describe('nonsense')).toEqual({ label: 'Unknown file', canPreview: false });
        expect(F.describe('__proto__').canPreview).toBe(false);
    });
});

describe('parseRtf', () => {
    it('extracts paragraphs, escapes and unicode', () => {
        const rtf =
            "{\\rtf1\\ansi\\ansicpg1252\\deff0{\\fonttbl{\\f0 Arial;}}{\\colortbl;\\red0\\green0\\blue0;}" +
            "{\\stylesheet{\\s1 Heading;}}{\\info{\\title Secret}}{\\*\\generator Word;}" +
            "\\pard Hello \\b World\\b0\\par caf\\'e9 and \\u8364? sign\\par {\\pict\\wmetafile8 deadbeef}last \\\\ \\{ \\} line\\par}";
        const out = F.parseRtf(enc(rtf));
        expect(out.paragraphs).toEqual(['Hello World', 'café and € sign', 'last \\ { } line']);
    });

    it('handles negative unicode values and the \\uc skip count', () => {
        const out = F.parseRtf(enc('{\\rtf1\\uc2 a\\u-3913 xxb}'));
        expect(out.paragraphs).toEqual(['ab']);
    });

    it('rejects non-RTF input', () => {
        expect(() => F.parseRtf(enc('plain text'))).toThrow(/Rich Text/);
    });

    it('survives truncated and unbalanced input', () => {
        expect(F.parseRtf(enc('{\\rtf1 abc {\\b def')).paragraphs).toEqual(['abc def']);
        expect(F.parseRtf(enc('{\\rtf1 abc }}}} def\\')).paragraphs).toEqual(['abc  def']);
        expect(F.parseRtf(enc('{\\rtf1 \\u')).paragraphs).toEqual([]);
    });

    it('stops at absurd group nesting without throwing', () => {
        const out = F.parseRtf(enc('{\\rtf1 start' + '{'.repeat(100000) + 'hidden'));
        expect(out.paragraphs[0]).toBe('start');
    });
});

describe('parseEml', () => {
    const lines = (arr) => arr.join('\r\n');
    const mail = lines([
        'From: =?UTF-8?B?SsO8cmdlbiBNw7xsbGVy?= <j@example.com>',
        'To: a@example.com, b@example.com',
        'Cc: c@example.com',
        'Subject: =?UTF-8?Q?Caf=C3=A9_menu?= =?UTF-8?Q?_for_today?=',
        'Date: Tue, 3 Nov 2026 10:00:00 +0000',
        'MIME-Version: 1.0',
        'Content-Type: multipart/mixed; boundary="outer"',
        '',
        'preamble ignored',
        '--outer',
        'Content-Type: multipart/alternative; boundary=inner',
        '',
        '--inner',
        'Content-Type: text/plain; charset=utf-8',
        'Content-Transfer-Encoding: quoted-printable',
        '',
        'Caf=C3=A9 is =',
        'great=21',
        '--inner',
        'Content-Type: text/html; charset=iso-8859-1',
        'Content-Transfer-Encoding: quoted-printable',
        '',
        '<p>Caf=E9</p>',
        '--inner--',
        '--outer',
        'Content-Type: application/pdf; name="=?UTF-8?Q?r=C3=A9sum=C3=A9.pdf?="',
        'Content-Disposition: attachment; filename="report.pdf"',
        'Content-Transfer-Encoding: base64',
        '',
        'SGVsbG8gd29ybGQ=',
        '--outer--',
        '',
    ]);

    it('parses headers, alternative bodies and attachments', () => {
        const out = F.parseEml(enc(mail));
        expect(out.headers.from).toBe('Jürgen Müller <j@example.com>');
        expect(out.headers.to).toBe('a@example.com, b@example.com');
        expect(out.headers.cc).toBe('c@example.com');
        expect(out.headers.subject).toBe('Café menu for today');
        expect(out.headers.date).toBe('Tue, 3 Nov 2026 10:00:00 +0000');
        expect(out.bodyText).toBe('Café is great!');
        expect(out.bodyHtml).toBe('<p>Café</p>');
        expect(out.attachments).toEqual([{ name: 'report.pdf', type: 'application/pdf', size: 11 }]);
    });

    it('reads a simple single-part message with folded headers and LF line endings', () => {
        const out = F.parseEml(enc('Subject: one\n two\nFrom: a@b.c\n\nBody line\n'));
        expect(out.headers.subject).toBe('one two');
        expect(out.bodyText).toBe('Body line\n');
        expect(out.bodyHtml).toBeNull();
        expect(out.attachments).toEqual([]);
    });

    it('derives text from an html-only message and drops script and style', () => {
        const out = F.parseEml(enc('Content-Type: text/html\n\n<style>p{}</style><p>Hi &amp; bye</p><script>x()</script>'));
        expect(out.bodyHtml).toContain('<p>');
        expect(out.bodyText).toBe('Hi & bye');
    });

    it('decodes latin1 and 8-bit headers', () => {
        const raw = bytesOf(Array.from(enc('Subject: ')), [0xc3, 0xa9], Array.from(enc('\n\nbody')));
        expect(F.parseEml(raw).headers.subject).toBe('é');
        const latin = bytesOf(Array.from(enc('Content-Type: text/plain; charset=iso-8859-1\n\n')), [0xe9]);
        expect(F.parseEml(latin).bodyText).toBe('é');
    });

    it('does not throw on garbage, truncation or missing boundaries', () => {
        expect(F.parseEml(new Uint8Array(0))).toEqual({
            headers: { from: '', to: '', cc: '', subject: '', date: '' },
            bodyText: '',
            bodyHtml: null,
            attachments: [],
        });
        const garbage = F.parseEml(bytesOf(Array.from({ length: 3000 }, (_, i) => (i * 37) % 256)));
        expect(garbage.attachments).toBeInstanceOf(Array);
        const truncated = F.parseEml(enc(mail.slice(0, mail.indexOf('SGVsbG8') + 4)));
        expect(truncated.attachments).toHaveLength(1);
        const noBoundary = F.parseEml(enc('Content-Type: multipart/mixed\n\n--x\n\nhi'));
        expect(noBoundary.bodyText).toBe('');
        const badBase64 = F.parseEml(enc('Content-Type: application/zip; name=a.zip\nContent-Transfer-Encoding: base64\n\n!!!@@@ not base64 ###'));
        expect(badBase64.attachments[0].name).toBe('a.zip');
    });

    it('survives very long header lines in bounded time', () => {
        const long = 'x'.repeat(5 * 1024 * 1024);
        const start = Date.now();
        const out = F.parseEml(enc('Subject: ' + long + '\nTo: ' + '=?'.repeat(500000) + '\n\nbody'));
        expect(out.headers.subject.length).toBeLessThanOrEqual(20000);
        expect(out.bodyText).toBe('body');
        expect(Date.now() - start).toBeLessThan(5000);
    });

    it('ignores multipart nesting beyond the limit', () => {
        let body = 'Content-Type: text/plain\n\ndeep text';
        for (let i = 0; i < 100; i++) {
            body = 'Content-Type: multipart/mixed; boundary=b' + i + '\n\n--b' + i + '\n' + body + '\n--b' + i + '--\n';
        }
        const out = F.parseEml(enc(body));
        expect(out.bodyText).toBe('');
        let shallow = 'Content-Type: text/plain\n\nshallow text';
        for (let i = 0; i < 3; i++) {
            shallow = 'Content-Type: multipart/mixed; boundary=b' + i + '\n\n--b' + i + '\n' + shallow + '\n--b' + i + '--\n';
        }
        expect(F.parseEml(enc(shallow)).bodyText).toBe('shallow text');
    });

    it('caps the number of parts', () => {
        const parts = Array.from({ length: 6000 }, (_, i) => '--b\nContent-Type: application/x-a; name=f' + i + '\n\nx').join('\n');
        const out = F.parseEml(enc('Content-Type: multipart/mixed; boundary=b\n\n' + parts + '\n--b--\n'));
        expect(out.attachments.length).toBeLessThanOrEqual(5000);
        expect(out.attachments.length).toBeGreaterThan(4000);
    });
});

describe('parseOpenDocument', () => {
    const NS =
        'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" ' +
        'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" ' +
        'xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" ' +
        'xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" ' +
        'xmlns:presentation="urn:oasis:names:tc:opendocument:xmlns:presentation:1.0"';
    const doc = (body) => '<?xml version="1.0"?><office:document-content ' + NS + '><office:body>' + body + '</office:body></office:document-content>';

    it('reads an odt', async () => {
        const content = doc(
            '<office:text><text:h>Title &amp; more</text:h><text:p>Hello<text:s text:c="2"/>world<text:tab/>x<text:line-break/>y</text:p>' +
                '<text:p>Second <text:span>bold</text:span></text:p><text:tracked-changes><text:p>deleted</text:p></text:tracked-changes></office:text>'
        );
        const zip = await makeZip({ mimetype: 'application/vnd.oasis.opendocument.text', 'content.xml': content });
        const out = await F.parseOpenDocument(JSZip, zip);
        expect(out.kind).toBe('odt');
        expect(out.paragraphs).toEqual(['Title & more', 'Hello  world\tx\ny', 'Second bold']);
        expect(out.sheets).toEqual([]);
        expect(out.slides).toEqual([]);
    });

    it('reads an ods with repeated cells and trailing blank rows', async () => {
        const content = doc(
            '<office:spreadsheet><table:table table:name="Data">' +
                '<table:table-row><table:table-cell><text:p>Name</text:p></table:table-cell><table:table-cell><text:p>Qty</text:p></table:table-cell></table:table-row>' +
                '<table:table-row table:number-rows-repeated="2"><table:table-cell><text:p>x</text:p></table:table-cell><table:table-cell table:number-columns-repeated="2"><text:p>7</text:p></table:table-cell><table:table-cell table:number-columns-repeated="1000000"/></table:table-row>' +
                '<table:table-row table:number-rows-repeated="1048000"><table:table-cell table:number-columns-repeated="1024"/></table:table-row>' +
                '</table:table><table:table table:name="Empty"/></office:spreadsheet>'
        );
        const zip = await makeZip({ mimetype: 'application/vnd.oasis.opendocument.spreadsheet', 'content.xml': content });
        const out = await F.parseOpenDocument(JSZip, zip);
        expect(out.kind).toBe('ods');
        expect(out.sheets.map((s) => s.name)).toEqual(['Data', 'Empty']);
        expect(out.sheets[0].rows).toEqual([['Name', 'Qty'], ['x', '7', '7'], ['x', '7', '7']]);
        expect(out.sheets[1].rows).toEqual([]);
    });

    it('reads an odp and ignores speaker notes', async () => {
        const content = doc(
            '<office:presentation>' +
                '<draw:page draw:name="page1"><draw:frame presentation:class="title"><draw:text-box><text:p>Intro</text:p></draw:text-box></draw:frame>' +
                '<draw:frame><draw:text-box><text:p>Point one</text:p><text:p>Point two</text:p></draw:text-box></draw:frame>' +
                '<presentation:notes><draw:frame><draw:text-box><text:p>private note</text:p></draw:text-box></draw:frame></presentation:notes></draw:page>' +
                '<draw:page draw:name="page2"/></office:presentation>'
        );
        const zip = await makeZip({ mimetype: 'application/vnd.oasis.opendocument.presentation', 'content.xml': content });
        const out = await F.parseOpenDocument(JSZip, zip);
        expect(out.kind).toBe('odp');
        expect(out.slides).toEqual([
            { title: 'Intro', paragraphs: ['Point one', 'Point two'] },
            { title: 'page2', paragraphs: [] },
        ]);
    });

    it('infers the kind from the body when mimetype is missing', async () => {
        const zip = await makeZip({ 'content.xml': doc('<office:spreadsheet><table:table table:name="A"/></office:spreadsheet>') });
        expect((await F.parseOpenDocument(JSZip, zip)).kind).toBe('ods');
    });

    it('rejects damaged or contentless files with a plain message', async () => {
        await expect(F.parseOpenDocument(JSZip, enc('not a zip at all'))).rejects.toThrow(/damaged|valid zip/);
        await expect(F.parseOpenDocument(JSZip, await makeZip({ mimetype: 'x' }))).rejects.toThrow(/content\.xml/);
        await expect(F.parseOpenDocument(null, enc('x'))).rejects.toThrow(/not available/);
    });

    it('returns best-effort results for broken XML and deep nesting', async () => {
        const broken = await makeZip({ 'content.xml': doc('<office:text><text:p>kept</text:p><text:p>cut off') });
        expect((await F.parseOpenDocument(JSZip, broken)).paragraphs).toEqual(['kept', 'cut off']);
        const deep = await makeZip({ 'content.xml': doc('<office:text>' + '<text:section>'.repeat(50000) + '<text:p>deep</text:p>') });
        const out = await F.parseOpenDocument(JSZip, deep);
        expect(out.paragraphs).toEqual([]);
        const noBody = await makeZip({ 'content.xml': '<a>text</a>' });
        expect((await F.parseOpenDocument(JSZip, noBody)).paragraphs).toEqual([]);
    });
});

describe('parseEpub', () => {
    const container =
        '<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>';
    const opf = (spine) =>
        '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>My Book</dc:title><dc:creator>Ann Author</dc:creator></metadata>' +
        '<manifest><item id="c1" href="text/one.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="text/two%20b.xhtml" media-type="application/xhtml+xml"/><item id="c3" href="../outside.xhtml"/><item id="gone" href="missing.xhtml"/></manifest>' +
        '<spine>' + spine + '</spine></package>';
    const page = (h, p) => '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>t</title></head><body class="x"><h1>' + h + '</h1><p>' + p + '</p></body></html>';

    it('returns chapters in spine order with resolved paths', async () => {
        const zip = await makeZip({
            mimetype: 'application/epub+zip',
            'META-INF/container.xml': container,
            'OEBPS/content.opf': opf('<itemref idref="c2"/><itemref idref="gone"/><itemref idref="c1"/><itemref idref="nope"/>'),
            'OEBPS/text/one.xhtml': page('One', 'first <script>x()</script>'),
            'OEBPS/text/two b.xhtml': page('Two <em>b</em>', 'second'),
        });
        const out = await F.parseEpub(JSZip, zip);
        expect(out.title).toBe('My Book');
        expect(out.author).toBe('Ann Author');
        expect(out.chapters.map((c) => c.title)).toEqual(['Two b', 'One']);
        expect(out.chapters[1].html).toContain('<script>x()</script>');
        expect(out.chapters[0].html).not.toContain('<body');
        expect(out.chapters[0].html).toContain('<p>second</p>');
    });

    it('clamps ../ at the archive root', async () => {
        const zip = await makeZip({
            'META-INF/container.xml': container,
            'OEBPS/content.opf': opf('<itemref idref="c3"/>'),
            'outside.xhtml': page('Out', 'x'),
        });
        const out = await F.parseEpub(JSZip, zip);
        expect(out.chapters).toHaveLength(1);
    });

    it('finds the opf without container.xml and numbers untitled chapters', async () => {
        const zip = await makeZip({
            'book.opf': '<package><manifest><item id="a" href="a.html"/></manifest><spine><itemref idref="a"/></spine></package>',
            'a.html': '<p>no heading</p>',
        });
        const out = await F.parseEpub(JSZip, zip);
        expect(out.chapters).toEqual([{ title: 'Chapter 1', html: '<p>no heading</p>' }]);
        expect(out.title).toBe('');
    });

    it('rejects damaged archives and books without chapters', async () => {
        await expect(F.parseEpub(JSZip, enc('nope'))).rejects.toThrow(/damaged|valid zip/);
        await expect(F.parseEpub(JSZip, await makeZip({ 'x.txt': 'x' }))).rejects.toThrow(/package file/);
        const empty = await makeZip({ 'META-INF/container.xml': container, 'OEBPS/content.opf': opf('<itemref idref="gone"/>') });
        await expect(F.parseEpub(JSZip, empty)).rejects.toThrow(/no readable chapters/);
    });
});

describe('tar', () => {
    it('lists files, directories and sizes and reads entries', () => {
        const tar = buildTar([
            { name: 'dir/', type: '5' },
            { name: 'dir/a.txt', size: 5, data: enc('hello'), mtime: 1700000000 },
            { name: 'b.bin', size: 600, data: new Uint8Array(600).fill(7) },
        ]);
        const list = F.listTar(tar);
        expect(list).toEqual([
            { name: 'dir/', size: 0, isDir: true, mtime: 1700000000000 },
            { name: 'dir/a.txt', size: 5, isDir: false, mtime: 1700000000000 },
            { name: 'b.bin', size: 600, isDir: false, mtime: 1700000000000 },
        ]);
        expect(new TextDecoder().decode(F.readTarEntry(tar, 'dir/a.txt'))).toBe('hello');
        expect(F.readTarEntry(tar, 'b.bin')).toHaveLength(600);
        expect(F.readTarEntry(tar, 'missing')).toBeNull();
        expect(F.readTarEntry(tar, 'dir/')).toBeNull();
    });

    it('joins the ustar prefix and supports GNU long names and pax paths', () => {
        const longName = 'very/' + 'long/'.repeat(30) + 'file.txt';
        const record = (len) => len + ' path=pax/' + 'p'.repeat(100) + '.txt\n';
        let paxRecord = record(0);
        for (let i = 0; i < 5; i++) paxRecord = record(paxRecord.length);
        const tar = buildTar([
            { name: 'name.txt', prefix: 'some/prefix', size: 1, data: enc('a') },
            { name: '././@LongLink', type: 'L', size: longName.length + 1, data: enc(longName + '\0') },
            { name: 'short', size: 1, data: enc('b') },
            { name: 'PaxHeader', type: 'x', size: paxRecord.length, data: enc(paxRecord) },
            { name: 'ignored', size: 1, data: enc('c') },
        ]);
        const names = F.listTar(tar).map((e) => e.name);
        expect(names).toEqual(['some/prefix/name.txt', longName, 'pax/' + 'p'.repeat(100) + '.txt']);
        expect(new TextDecoder().decode(F.readTarEntry(tar, longName))).toBe('b');
    });

    it('returns ../ and absolute names verbatim', () => {
        const tar = buildTar([
            { name: '../../etc/passwd', size: 1, data: enc('x') },
            { name: '/abs/path', size: 1, data: enc('y') },
        ]);
        expect(F.listTar(tar).map((e) => e.name)).toEqual(['../../etc/passwd', '/abs/path']);
        expect(new TextDecoder().decode(F.readTarEntry(tar, '../../etc/passwd'))).toBe('x');
    });

    it('honours maxEntries and the 5000 cap', () => {
        const entries = Array.from({ length: 6000 }, (_, i) => ({ name: 'f' + i, size: 0 }));
        const tar = buildTar(entries);
        expect(F.listTar(tar, { maxEntries: 10 })).toHaveLength(10);
        expect(F.listTar(tar)).toHaveLength(5000);
        expect(F.listTar(tar, { maxEntries: 999999 })).toHaveLength(5000);
    });

    it('keeps the entries that survive truncation and rejects non-tar data', () => {
        const tar = buildTar([
            { name: 'a.txt', size: 5, data: enc('hello') },
            { name: 'b.txt', size: 2000, data: new Uint8Array(2000).fill(1) },
        ]);
        const cut = tar.slice(0, 512 * 3 + 700);
        const list = F.listTar(cut);
        expect(list.map((e) => e.name)).toEqual(['a.txt', 'b.txt']);
        expect(list[1].size).toBe(700);
        expect(F.readTarEntry(cut, 'b.txt')).toHaveLength(list[1].size);
        const corruptSecond = tar.slice();
        corruptSecond[1024 + 10] ^= 0xff;
        expect(F.listTar(corruptSecond).map((e) => e.name)).toEqual(['a.txt']);
        expect(() => F.listTar(enc('x'.repeat(2048)))).toThrow(/not a valid tar/);
        expect(F.listTar(new Uint8Array(0))).toEqual([]);
        expect(F.listTar(new Uint8Array(1024))).toEqual([]);
    });
});

describe('gunzip', () => {
    it('inflates gzip data', async () => {
        const out = await F.gunzip(zlib.gzipSync(enc('hello gzip world')));
        expect(new TextDecoder().decode(out)).toBe('hello gzip world');
    });

    it('rejects corrupt and truncated data with a plain message', async () => {
        await expect(F.gunzip(enc('definitely not gzip'))).rejects.toThrow(/damaged or incomplete/);
        const good = zlib.gzipSync(Buffer.alloc(100000, 'abc'));
        await expect(F.gunzip(good.subarray(0, 30))).rejects.toThrow(/damaged or incomplete/);
        await expect(F.gunzip(new Uint8Array(0))).rejects.toThrow(/damaged or incomplete/);
    });

    it('caps a gzip bomb at 100 MB', async () => {
        const bomb = zlib.gzipSync(Buffer.alloc(120 * 1024 * 1024));
        expect(bomb.length).toBeLessThan(1024 * 1024);
        await expect(F.gunzip(bomb)).rejects.toThrow(/larger than 100 MB/);
    }, 30000);

    it('reports a clear error when DecompressionStream is missing', async () => {
        const saved = globalThis.DecompressionStream;
        globalThis.DecompressionStream = undefined;
        try {
            await expect(F.gunzip(zlib.gzipSync(enc('x')))).rejects.toThrow('Gzip decompression is not available in this editor');
        } finally {
            globalThis.DecompressionStream = saved;
        }
    });
});

describe('hexDump', () => {
    it('formats offset, hex and ASCII gutter', () => {
        const data = enc('Hello, hexdump!\n0123456789');
        const lines = F.hexDump(data).split('\n');
        expect(lines[0]).toBe('00000000  48 65 6c 6c 6f 2c 20 68  65 78 64 75 6d 70 21 0a  |Hello, hexdump!.|');
        expect(lines[1]).toBe('00000010  30 31 32 33 34 35 36 37  38 39                    |0123456789|');
        expect(lines).toHaveLength(2);
    });

    it('honours offset and length and clamps bad values', () => {
        const data = Uint8Array.from({ length: 100 }, (_, i) => i);
        const out = F.hexDump(data, { offset: 32, length: 20 });
        expect(out.split('\n')).toHaveLength(2);
        expect(out.startsWith('00000020  20 21 22')).toBe(true);
        expect(F.hexDump(data, { offset: 1000 })).toBe('');
        expect(F.hexDump(data, { length: -5 })).toBe('');
        expect(F.hexDump(data, { offset: -4, length: 16 }).startsWith('00000000  00 01')).toBe(true);
        expect(F.hexDump(new Uint8Array(0))).toBe('');
        expect(F.hexDump(new Uint8Array(5000)).split('\n')).toHaveLength(32);
        expect(F.hexDump(new Uint8Array(5000), { length: 1e9 }).split('\n')).toHaveLength(Math.ceil(5000 / 16));
    });
});

describe('input caps', () => {
    it('refuses oversized input in every parser', async () => {
        const big = new Uint8Array(200 * 1024 * 1024 + 1);
        expect(() => F.parseRtf(big)).toThrow(/200 MB/);
        expect(() => F.parseEml(big)).toThrow(/200 MB/);
        expect(() => F.listTar(big)).toThrow(/200 MB/);
        expect(() => F.hexDump(big)).toThrow(/200 MB/);
        await expect(F.gunzip(big)).rejects.toThrow(/200 MB/);
        await expect(F.parseOpenDocument(JSZip, big)).rejects.toThrow(/200 MB/);
        await expect(F.parseEpub(JSZip, big)).rejects.toThrow(/200 MB/);
    });
});

describe('assertZipBudget', () => {
    it('accepts a small archive', async () => {
        const zip = await makeZip({ 'a.txt': 'hello', 'b/c.txt': 'world' });
        await expect(F.assertZipBudget(JSZip, zip, 1024)).resolves.toBeUndefined();
    });

    it('rejects an archive that inflates past the budget before anything is kept', async () => {
        const zip = new JSZip();
        zip.file('bomb.bin', new Uint8Array(4 * 1024 * 1024), { compression: 'DEFLATE' });
        const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
        expect(bytes.length).toBeLessThan(100 * 1024);
        await expect(F.assertZipBudget(JSZip, bytes, 1024 * 1024)).rejects.toThrow(/expands to more than/);
    });

    it('rejects bytes that are not a zip', async () => {
        await expect(F.assertZipBudget(JSZip, enc('not a zip'), 1024)).rejects.toThrow(/damaged|not a valid/);
    });
});

describe('PDF detection does not claim ordinary text', () => {
    it('text that mentions %PDF- is not a PDF', async () => {
        expect(await sniff(enc('# Notes\nThe header looks like %PDF-1.7 here.\n'), 'notes.md')).not.toBe('pdf');
        expect(await sniff(enc('id,header\n1,%PDF-1.4\n'), 'data.csv')).not.toBe('pdf');
        expect(await sniff(enc('Meeting\nA valid file begins with %PDF- on the first line.'), 'notes.txt')).not.toBe('pdf');
    });

    it('a real PDF is still found after blank lines or a little binary junk', async () => {
        expect(await sniff(enc('\r\n  \n%PDF-1.4\nstuff'), 'a.pdf')).toBe('pdf');
        expect(await sniff(bytesOf([0x00, 0xff, 0xfe, 0x01], [...enc('%PDF-1.5\n')]), 'a.bin')).toBe('pdf');
        expect(await sniff(enc('%PDF-1.7\n1 0 obj'), 'renamed.txt')).toBe('pdf');
    });
});

describe('text files keep their encoding and line endings', () => {
    const roundTrip = (bytes) => F.encodeTextFile(F.decodeTextFile(bytes).text, F.decodeTextFile(bytes));

    it('reads and writes UTF-8 with and without a byte order mark', () => {
        const plain = enc('a,é\n');
        const withBom = bytesOf([0xef, 0xbb, 0xbf], [...enc('a,é\n')]);
        expect(F.decodeTextFile(plain)).toMatchObject({ text: 'a,é\n', bom: 'none', eol: '\n' });
        expect(F.decodeTextFile(withBom)).toMatchObject({ text: 'a,é\n', bom: 'utf-8' });
        expect([...roundTrip(plain)]).toEqual([...plain]);
        expect([...roundTrip(withBom)]).toEqual([...withBom]);
    });

    it('reads and writes UTF-16 in both byte orders', () => {
        const le = Uint8Array.from([0xff, 0xfe, ...[...'a,অ\r\n'].flatMap((c) => [c.charCodeAt(0) & 0xff, c.charCodeAt(0) >> 8])]);
        const be = Uint8Array.from([0xfe, 0xff, ...[...'a,অ\r\n'].flatMap((c) => [c.charCodeAt(0) >> 8, c.charCodeAt(0) & 0xff])]);
        expect(F.decodeTextFile(le)).toMatchObject({ text: 'a,অ\r\n', bom: 'utf-16le', eol: '\r\n' });
        expect(F.decodeTextFile(be)).toMatchObject({ text: 'a,অ\r\n', bom: 'utf-16be', eol: '\r\n' });
        expect([...roundTrip(le)]).toEqual([...le]);
        expect([...roundTrip(be)]).toEqual([...be]);
    });

    it('keeps the dominant line ending', () => {
        expect(F.decodeTextFile(enc('a\r\nb\r\nc\n')).eol).toBe('\r\n');
        expect(F.decodeTextFile(enc('a\nb\nc\r\n')).eol).toBe('\n');
        expect(new TextDecoder().decode(F.encodeTextFile('a\nb\r\nc', { eol: '\r\n' }))).toBe('a\r\nb\r\nc');
        expect(new TextDecoder().decode(F.encodeTextFile('a\r\nb', { eol: '\n' }))).toBe('a\nb');
    });

    it('falls back to Windows-1252 for bytes that are not UTF-8', () => {
        expect(F.decodeTextFile(Uint8Array.from([0x63, 0x61, 0x66, 0xe9])).text).toBe('café');
    });
});

describe('zip previews read a bounded amount', () => {
    it('stops reading a huge entry at the limit', async () => {
        const zip = new JSZip();
        zip.file('huge.txt', new Uint8Array(20 * 1024 * 1024).fill(0x61), { compression: 'DEFLATE' });
        const loaded = await JSZip.loadAsync(await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }));
        const started = Date.now();
        const preview = await F.readZipPrefix(loaded.file('huge.txt'), 64 * 1024);
        expect(preview.bytes.length).toBe(64 * 1024);
        expect(preview.truncated).toBe(true);
        expect(Date.now() - started).toBeLessThan(5000);
    });

    it('returns a small entry whole and says it was not cut', async () => {
        const zip = new JSZip();
        zip.file('small.txt', 'hello');
        const loaded = await JSZip.loadAsync(await zip.generateAsync({ type: 'uint8array' }));
        const preview = await F.readZipPrefix(loaded.file('small.txt'), 1024);
        expect(new TextDecoder().decode(preview.bytes)).toBe('hello');
        expect(preview.truncated).toBe(false);
    });
});
