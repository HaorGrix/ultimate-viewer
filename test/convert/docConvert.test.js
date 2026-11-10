import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const C = require('../../src/webview/engines/convert/docConvert.js');
const JSZip = require('../../src/webview/libs/jszip.min.js');
const enc = (s) => new TextEncoder().encode(s);
const dec = (b) => new TextDecoder().decode(b);
const conv = async (ext, format, input) => C.convert(ext, format, typeof input === 'string' ? enc(input) : input);
const text = async (ext, format, input) => { const r = await conv(ext, format, input); if (!r.ok) throw new Error(r.error.message); return dec(r.data); };

async function zipOf(files) {
    const z = new JSZip();
    for (const [name, body] of Object.entries(files)) z.file(name, body);
    return z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

const MD = '# Title\n\nHello **bold** and *it* and `code` [link](https://example.com).\n\n- a\n  - b\n- c\n\n1. one\n2. two\n\n| h1 | h2 |\n|---|---|\n| 1 | 2 |\n\n```js\nlet x = 1;\n```\n\n> quote\n';

describe('what is offered', () => {
    it('lists targets per extension and nothing for others', () => {
        expect(C.targetsFor('md').map((t) => t.format)).toEqual(['html', 'docx', 'txt', 'rtf']);
        expect(C.targetsFor('DOCX').map((t) => t.format)).toEqual(['html', 'txt']);
        expect(C.targetsFor('ics').map((t) => t.format)).toEqual(['csv', 'json']);
        expect(C.targetsFor('json').map((t) => t.format)).toEqual(['md-table', 'html-table']);
        expect(C.targetsFor('exe')).toEqual([]);
    });

    it('refuses an unknown type, a wrong target and an empty file without throwing', async () => {
        expect((await conv('exe', 'txt', 'x')).ok).toBe(false);
        expect((await conv('md', 'csv', 'x')).ok).toBe(false);
        expect((await conv('md', 'txt', new Uint8Array(0))).error.message).toMatch(/empty/);
    });
});

describe('Markdown', () => {
    it('writes a standalone page with a no-script policy and the right structure', async () => {
        const html = await text('md', 'html', MD);
        expect(html).toMatch(/^<!DOCTYPE html>/);
        expect(html).toContain("default-src 'none'");
        expect(html).toContain('<h1>Title</h1>');
        expect(html).toContain('<strong>bold</strong>');
        expect(html).toContain('<a href="https://example.com" rel="noopener noreferrer">link</a>');
        expect(html).toContain('<ul>\n<li>a\n<ul>\n<li>b');
        expect(html).toContain('<ol>');
        expect(html).toContain('<th>h1</th>');
        expect(html).toContain('<pre><code>let x = 1;');
    });

    it('keeps script and event handler text inert and drops unsafe links', async () => {
        const hostile = '<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n[x](javascript:alert(1)) [y](data:text/html,hi) ![i](x "t")';
        const r = await conv('md', 'html', hostile);
        const html = dec(r.data);
        expect(html).not.toMatch(/<script|<img|href="javascript|href="data/i);
        expect(html).toContain('&lt;script&gt;');
        expect(r.warnings.join(' ')).toMatch(/unsafe address/);
        expect(r.warnings.join(' ')).toMatch(/Raw HTML/);
    });

    it('round trips Markdown to HTML to Markdown closely', async () => {
        const back = await text('html', 'md', await text('md', 'html', MD));
        for (const piece of ['# Title', '**bold**', '*it*', '`code`', '[link](https://example.com)', '- a', '   - b', '1. one', '2. two', '| h1 | h2 |', '| 1 | 2 |', 'let x = 1;', '> quote']) expect(back).toContain(piece);
    });

    it('writes plain text and RTF that reads back, including non-Latin text and astral characters', async () => {
        const txt = await text('md', 'txt', MD);
        expect(txt).toContain('link (https://example.com)');
        expect(txt).not.toContain('**');
        const src = '# Café বাংলা\n\n- 😀 smile\n\nBack\\slash {braces}\n';
        const rtf = await text('md', 'rtf', src);
        expect(rtf).toMatch(/^\{\\rtf1/);
        const back = await text('rtf', 'md', rtf);
        expect(back).toContain('Café বাংলা');
        expect(back).toContain('😀 smile');
        expect(back).toMatch(/^# /m);
        expect(back).toContain('{braces}');
    });

    it('writes a Word file that the Word reader reads back', async () => {
        const r = await conv('md', 'docx', MD);
        expect(r.ok).toBe(true);
        const zip = await JSZip.loadAsync(r.data);
        expect(Object.keys(zip.files)).toEqual(expect.arrayContaining(['word/document.xml', 'word/styles.xml', 'word/numbering.xml', '[Content_Types].xml']));
        const html = await text('docx', 'html', r.data);
        expect(html).toContain('<h1>Title</h1>');
        expect(html).toContain('<strong>bold</strong>');
        expect(html).toContain('href="https://example.com"');
        expect(html).toContain('<ol>');
        expect(html).toContain('<th><strong>h1</strong></th>');
        const txt = await text('docx', 'txt', r.data);
        expect(txt).toContain('1. one');
        expect(txt).toContain('let x = 1;');
    });

    it('strips characters that are invalid in XML when writing Word', async () => {
        const r = await conv('md', 'docx', 'a\u0001b 😀');
        const doc = await (await JSZip.loadAsync(r.data)).file('word/document.xml').async('string');
        // eslint-disable-next-line no-control-regex -- the test checks that control characters are removed
        expect(doc).not.toMatch(/\u0001/);
        expect(doc).toContain('😀');
    });
});

describe('HTML', () => {
    it('removes scripts, styles, handlers, frames and unsafe links', async () => {
        const html = '<html><head><title>t</title><style>b{}</style></head><body onload="x()"><h2 onclick="x()">Hi</h2><script>alert(1)</script><iframe src="//e.com"></iframe>'
            + '<p>a <a href="jav&#x61;script:alert(1)">bad</a> <a href="https://ok.com/x">good</a><img src=x alt="pic"></p><svg><script>1</script></svg><form><input value=x></form></body></html>';
        const r = await conv('html', 'md', html);
        const md = dec(r.data);
        expect(md).not.toMatch(/alert|script|onclick|onload|iframe/i);
        expect(md).toContain('## Hi');
        expect(md).toContain('[good](https://ok.com/x)');
        expect(md).toContain('bad');
        expect(md).toContain('pic');
        expect(r.warnings.join(' ')).toMatch(/Scripts, frames/);
        expect(r.warnings.join(' ')).toMatch(/Style sheets/);
        expect(r.warnings.join(' ')).toMatch(/Images are not kept/);
    });

    it('reads tables, preformatted text, lists and entities', async () => {
        const md = await text('html', 'md', '<table><tr><th>A</th><th>B &amp; C</th></tr><tr><td>1</td><td>2</td></tr></table><pre>x &lt; y\n  z</pre><ul><li>one<ul><li>two</li></ul></li></ul>');
        expect(md).toContain('| A | B & C |'.replace('&', '&'));
        expect(md).toContain('x < y');
        expect(md).toContain('- one');
        expect(md).toContain('   - two');
    });

    it('survives an unclosed script and very deep nesting', async () => {
        expect((await text('html', 'txt', '<p>before</p><script>never closed')).trim()).toBe('before');
        const deep = '<div>'.repeat(50000) + 'deep' + '</div>'.repeat(50000);
        const r = await conv('html', 'txt', deep);
        expect(r.ok === true ? dec(r.data).trim() : r.error.code).toMatch(/deep|too-deep/);
    });
});

describe('Word and zip safety', () => {
    it('refuses things that are not zips, truncated zips and missing parts', async () => {
        expect((await conv('docx', 'txt', 'plain text')).error.code).toBe('not-zip');
        const good = (await conv('md', 'docx', MD)).data;
        expect((await conv('docx', 'txt', good.subarray(0, good.length - 40))).ok).toBe(false);
        const other = await zipOf({ 'hello.txt': 'hi' });
        expect((await conv('docx', 'txt', other)).error.code).toBe('not-doc');
    });

    it('refuses a zip bomb before unpacking it', async () => {
        const bomb = await zipOf({ 'word/document.xml': new Uint8Array(40 * 1024 * 1024) });
        const r = await conv('docx', 'txt', bomb);
        expect(r.ok).toBe(false);
        expect(['bomb', 'too-large']).toContain(r.error.code);
    });

    it('stops a part that unpacks larger than its directory entry says', async () => {
        const bytes = await zipOf({ 'word/document.xml': new Uint8Array(6 * 1024 * 1024) });
        const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        let eocd = bytes.length - 22;
        while (dv.getUint32(eocd, true) !== 0x06054b50) eocd--;
        const cd = dv.getUint32(eocd + 16, true);
        dv.setUint32(cd + 24, 200, true);
        const r = await conv('docx', 'txt', bytes);
        expect(r.ok).toBe(false);
    });

    it('refuses XML that defines entities and XML nested too deeply', async () => {
        const xml = '<?xml version="1.0"?><!DOCTYPE d [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;&a;">]><w:document><w:body><w:p><w:r><w:t>&b;</w:t></w:r></w:p></w:body></w:document>';
        const r = await conv('docx', 'txt', await zipOf({ 'word/document.xml': xml }));
        expect(r.error.code).toBe('entity');
        const deep = '<w:document>' + '<w:x>'.repeat(400) + '</w:x>'.repeat(400) + '</w:document>';
        expect((await conv('docx', 'txt', await zipOf({ 'word/document.xml': deep }))).error.code).toBe('too-deep');
    });

    it('refuses an encrypted entry', async () => {
        const bytes = await zipOf({ 'word/document.xml': '<w:document/>' });
        const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        let eocd = bytes.length - 22;
        while (dv.getUint32(eocd, true) !== 0x06054b50) eocd--;
        const cd = dv.getUint32(eocd + 16, true);
        dv.setUint16(cd + 8, dv.getUint16(cd + 8, true) | 1, true);
        expect((await conv('docx', 'txt', bytes)).error.code).toBe('encrypted');
    });

    it('reads tracked changes, hyperlinks, nested lists and warns about what is dropped', async () => {
        const doc = '<w:document xmlns:w="w" xmlns:r="r"><w:body><w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>Head</w:t></w:r></w:p>'
            + '<w:p><w:r><w:t>keep </w:t></w:r><w:ins><w:r><w:t>added</w:t></w:r></w:ins><w:del><w:r><w:delText>gone</w:delText></w:r></w:del><w:r><w:drawing/></w:r></w:p></w:body></w:document>';
        const styles = '<w:styles><w:style w:styleId="Heading2"><w:name w:val="heading 2"/></w:style></w:styles>';
        const h = await conv('docx', 'html', await zipOf({ 'word/document.xml': doc, 'word/styles.xml': styles }));
        expect(dec(h.data)).toContain('<h2>Head</h2>');
        expect(dec(h.data)).toContain('keep added');
        expect(dec(h.data)).not.toContain('gone');
        expect(h.warnings.join(' ')).toMatch(/Tracked changes/);
        expect(h.warnings.join(' ')).toMatch(/Pictures/);
    });
});

describe('OpenDocument, EPUB and RTF', () => {
    const content = '<office:document-content xmlns:office="o" xmlns:text="t" xmlns:table="b" xmlns:style="s" xmlns:fo="f" xmlns:xlink="x"><office:automatic-styles>'
        + '<style:style style:name="B"><style:text-properties fo:font-weight="bold"/></style:style><style:style style:name="I"><style:text-properties fo:font-style="italic"/></style:style>'
        + '<text:list-style style:name="Num"><text:list-level-style-number/></text:list-style></office:automatic-styles><office:body><office:text>'
        + '<text:h text:outline-level="1">Heading</text:h><text:p>Plain <text:span text:style-name="B">bold</text:span> <text:span text:style-name="I">it</text:span> <text:a xlink:href="https://e.com">link</text:a><text:s text:c="2"/>end</text:p>'
        + '<text:list text:style-name="Num"><text:list-item><text:p>first</text:p></text:list-item><text:list-item><text:p>second</text:p></text:list-item></text:list>'
        + '<table:table><table:table-row><table:table-cell><text:p>H1</text:p></table:table-cell><table:table-cell><text:p>H2</text:p></table:table-cell></table:table-row><table:table-row><table:table-cell><text:p>a</text:p></table:table-cell><table:table-cell><text:p>b</text:p></table:table-cell></table:table-row></table:table>'
        + '<text:p>note<text:note><text:note-body><text:p>SECRET FOOT</text:p></text:note-body></text:note></text:p></office:text></office:body></office:document-content>';

    it('reads an ODT into text, HTML and Markdown', async () => {
        const odt = await zipOf({ mimetype: 'application/vnd.oasis.opendocument.text', 'content.xml': content });
        const md = await text('odt', 'md', odt);
        expect(md).toContain('# Heading');
        expect(md).toContain('**bold**');
        expect(md).toContain('*it*');
        expect(md).toContain('[link](https://e.com)');
        expect(md).toContain('1. first');
        expect(md).toContain('| H1 | H2 |');
        expect(md).not.toContain('SECRET FOOT');
        const r = await conv('odt', 'html', odt);
        expect(dec(r.data)).toContain('<ol>');
        expect(r.warnings.join(' ')).toMatch(/Footnotes/);
        expect((await text('odt', 'txt', odt))).toContain('second');
    });

    it('reads an EPUB in spine order and strips scripts', async () => {
        const epub = await zipOf({
            'META-INF/container.xml': '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>',
            'OEBPS/content.opf': '<package><metadata><dc:title>My Book</dc:title></metadata><manifest><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/><item id="b" href="b.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="b"/><itemref idref="a"/></spine></package>',
            'OEBPS/a.xhtml': '<?xml version="1.0"?><!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.1//EN" "x"><html><body><h2>Second</h2><script>alert(1)</script></body></html>',
            'OEBPS/b.xhtml': '<html><body><h2>First</h2><p>Hi &amp; bye</p></body></html>',
        });
        const md = await text('epub', 'md', epub);
        expect(md.indexOf('First')).toBeGreaterThan(md.indexOf('My Book'));
        expect(md.indexOf('Second')).toBeGreaterThan(md.indexOf('First'));
        expect(md).toContain('Hi & bye');
        expect(md).not.toContain('alert');
    });

    it('reads RTF control words, escapes and hyperlinks, and refuses non-RTF and deep nesting', async () => {
        const rtf = '{\\rtf1\\ansi\\ansicpg1252\\deff0{\\fonttbl{\\f0 Arial;}}{\\colortbl;\\red0\\green0\\blue0;}\\f0 Caf\\\'e9 \\u8364? {\\b bold} and {\\i it}\\par {\\field{\\*\\fldinst{HYPERLINK "https://e.com"}}{\\fldrslt site}}\\par {\\pict\\wmetafile8 0102}{\\*\\generator Hidden;}end\\par}';
        const r = await conv('rtf', 'md', rtf);
        const md = dec(r.data);
        expect(md).toContain('Café € **bold** and *it*');
        expect(md).toContain('[site](https://e.com)');
        expect(md).toContain('end');
        expect(md).not.toMatch(/Hidden|0102|Arial/);
        expect(r.warnings.join(' ')).toMatch(/Pictures/);
        expect((await conv('rtf', 'txt', 'not rtf')).error.code).toBe('not-doc');
        expect((await conv('rtf', 'txt', '{\\rtf1' + '{'.repeat(1000) + 'x' + '}'.repeat(1000) + '}')).error.code).toBe('too-deep');
    });
});

describe('notebooks', () => {
    const nb = JSON.stringify({
        metadata: { kernelspec: { language: 'python' } },
        cells: [
            { cell_type: 'markdown', source: ['# Notes\n', 'Some **text**'] },
            { cell_type: 'code', source: ['%matplotlib inline\n', 'print(1)'], outputs: [{ output_type: 'stream', text: ['1\n'] }, { output_type: 'display_data', data: { 'image/png': 'AAAA', 'text/plain': '<Figure>' } }] },
        ],
    });

    it('writes Markdown, a Python script and HTML', async () => {
        const md = await text('ipynb', 'md', nb);
        expect(md).toContain('# Notes');
        expect(md).toContain('```python');
        expect(md).toContain('print(1)');
        expect(md).toContain('<Figure>');
        const r = await conv('ipynb', 'py', nb);
        const py = dec(r.data);
        expect(py).toContain('# %%\n# %matplotlib inline\nprint(1)');
        expect(py).toContain('# %% [markdown]\n# # Notes');
        expect(r.warnings.join(' ')).toMatch(/% or !/);
        expect(dec((await conv('ipynb', 'html', nb)).data)).toContain('<h1>Notes</h1>');
    });

    it('refuses damaged JSON and JSON that is not a notebook', async () => {
        expect((await conv('ipynb', 'md', '{"cells": [')).ok).toBe(false);
        expect((await conv('ipynb', 'md', '{"a":1}')).error.code).toBe('not-doc');
    });
});

describe('mail, calendar and contacts', () => {
    const eml = 'From: =?UTF-8?B?Sm9zw6k=?= <jose@example.com>\r\nTo: you@example.com\r\nSubject: =?UTF-8?Q?Caf=C3=A9_menu?=\r\nDate: Tue, 10 Nov 2026 09:00:00 +0000\r\nMessage-ID: <1@x>\r\nMIME-Version: 1.0\r\n'
        + 'Content-Type: multipart/mixed; boundary="BB"\r\n\r\n--BB\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\nCaf=C3=A9 time\r\n--BB\r\nContent-Type: application/pdf; name="a.pdf"\r\nContent-Disposition: attachment; filename="a.pdf"\r\nContent-Transfer-Encoding: base64\r\n\r\nAAAA\r\n--BB--\r\n';

    it('converts a message to text, Markdown and HTML, listing attachments', async () => {
        const txt = await text('eml', 'txt', eml);
        expect(txt).toContain('Subject\tCafé menu');
        expect(txt).toContain('José <jose@example.com>');
        expect(txt).toContain('Café time');
        expect(txt).toContain('Attachments (not extracted): a.pdf (application/pdf)');
        expect(await text('eml', 'html', eml)).toContain('<th>Header</th>');
        expect(await text('eml', 'md', eml)).toContain('| Subject | Café menu |');
    });

    it('summarises a mailbox as CSV and JSON and guards against spreadsheet formulas', async () => {
        const mbox = 'From a@b Tue Nov 10 09:00:00 2026\nSubject: =cmd|calc\nFrom: a@b\n\nbody one\n\nFrom c@d Tue Nov 10 10:00:00 2026\nSubject: Second\nFrom: c@d\n\nbody two\n';
        const csv = await conv('mbox', 'csv', mbox);
        const lines = dec(csv.data).trim().split('\n');
        expect(lines[0]).toBe('index,date,from,to,cc,subject,message_id,attachments,body_chars');
        expect(lines).toHaveLength(3);
        expect(lines[1]).toContain("'=cmd|calc");
        expect(csv.warnings.join(' ')).toMatch(/apostrophe/);
        const json = JSON.parse(await text('mbox', 'json', mbox));
        expect(json.map((m) => m.subject)).toEqual(['=cmd|calc', 'Second']);
    });

    it('reads calendar and contact fields with folding and escapes', async () => {
        const ics = 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:Team\\, sync\r\nDTSTART:20261110T090000Z\r\nDESCRIPTION:line one\\nline\r\n  two\r\nLOCATION:Room 1\r\nEND:VEVENT\r\nBEGIN:VTODO\r\nSUMMARY:Task\r\nEND:VTODO\r\nEND:VCALENDAR\r\n';
        const ev = JSON.parse(await text('ics', 'json', ics));
        expect(ev[0]).toMatchObject({ type: 'EVENT', summary: 'Team, sync', start: '20261110T090000Z', location: 'Room 1' });
        expect(ev[0].description).toBe('line one\nline two');
        expect(ev[1].type).toBe('TODO');
        const vcf = 'BEGIN:VCARD\nVERSION:3.0\nFN:Ada Lovelace\nORG:Analytical;Engines\nEMAIL;TYPE=work:ada@example.com\nTEL:+1 555\nEND:VCARD\n';
        const csv = dec((await conv('vcf', 'csv', vcf)).data);
        expect(csv).toContain('Ada Lovelace,Analytical Engines');
        expect(csv).toContain('ada@example.com');
        expect((await conv('vcf', 'csv', 'nothing')).error.code).toBe('empty');
    });

    it('stops runaway MIME nesting', async () => {
        let body = 'x';
        for (let i = 0; i < 30; i++) body = 'Content-Type: multipart/mixed; boundary="b' + i + '"\r\n\r\n--b' + i + '\r\n' + body + '\r\n--b' + i + '--\r\n';
        const r = await conv('eml', 'txt', body);
        expect(r.ok).toBe(true);
        expect(r.warnings.join(' ')).toMatch(/nested too deeply/);
    });
});

describe('tables', () => {
    it('writes Markdown and HTML tables from CSV, TSV and JSON with escaping', async () => {
        const md = await text('csv', 'md-table', 'name,note\n"Smith, J","a|b\nline"\n');
        expect(md).toContain('| name | note |');
        expect(md).toContain('Smith, J');
        expect(md).toContain('a\\|b line');
        expect(await text('tsv', 'md-table', 'a\tb\n1\t2\n')).toContain('| 1 | 2 |');
        const html = await text('json', 'html-table', '[{"a":"<script>x</script>","b":{"n":1}},{"a":2,"c":true}]');
        expect(html).toContain('<th>a</th><th>b</th><th>c</th>');
        expect(html).toContain('&lt;script&gt;');
        expect(html).not.toContain('<script>');
        expect(html).toContain('{&quot;n&quot;:1}');
    });

    it('caps rows and says so; rejects scalar JSON', async () => {
        const big = 'a,b\n' + '1,2\n'.repeat(12000);
        const r = await conv('csv', 'md-table', big);
        expect(r.ok).toBe(true);
        expect(dec(r.data).trim().split('\n')).toHaveLength(10001 + 1);
        expect(r.warnings.join(' ')).toMatch(/first 10000 rows/);
        expect((await conv('json', 'md-table', '42')).ok).toBe(false);
        expect((await conv('json', 'md-table', '{bad')).ok).toBe(false);
    });
});

describe('size limits', () => {
    it('refuses input past the limit without reading it', async () => {
        const r = await C.convert('md', 'html', new Uint8Array(33 * 1024 * 1024));
        expect(r.error.code).toBe('too-large');
    });

    it('converts a large Markdown file in reasonable time', async () => {
        const big = ('Paragraph with **bold** and a [link](https://e.com).\n\n').repeat(20000);
        const t0 = Date.now();
        const r = await conv('md', 'html', big);
        expect(r.ok).toBe(true);
        expect(Date.now() - t0).toBeLessThan(15000);
    });
});
