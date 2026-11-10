import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const dir = '../src/webview/engines/textgeo/';
const Kit = require(dir + 'tgKit.js');
const NB = require(dir + 'tgNotebook.js');
const Cal = require(dir + 'tgCal.js');
const Mail = require(dir + 'tgMail.js');
const Feed = require(dir + 'tgFeed.js');
const Geo = require(dir + 'tgGeo.js');
const Code = require(dir + 'tgCode.js');
const Mesh = require(dir + 'tgMesh.js');

const good = (r) => { expect(r.error).toBeUndefined(); expect(r.ok).toBe(true); return r.text; };
const bad = (r) => { expect(r.ok).toBe(false); return r.error; };

describe('kit', () => {
    it('folds at 75 octets without splitting a character', () => {
        const folded = Kit.foldLine('X:' + 'é'.repeat(100), '\r\n');
        for (const part of folded.split('\r\n')) expect(Kit.octets(part)).toBeLessThanOrEqual(75);
        expect(folded.replace(/\r\n /g, '')).toBe('X:' + 'é'.repeat(100));
    });
    it('accepts only http, https, mailto and file links', () => {
        for (const u of ['http://a', 'https://a', 'mailto:a@b.c', 'file:///x']) expect(Kit.safeUrl(u, 'U')).toBe(u);
        for (const u of ['javascript:alert(1)', 'JaVaScRiPt:1', 'data:text/html,x', 'vbscript:x', 'a b', '']) expect(() => Kit.safeUrl(u, 'U')).toThrow();
    });
    it('never expands entities', () => {
        expect(Kit.xmlUnescape('&amp;&lt;&#65;&#x42;&bomb;&#0;&#xD800;')).toBe('&<AB&bomb;&#0;&#xD800;');
    });
});

describe('notebook', () => {
    const nb = JSON.stringify({ cells: [{ cell_type: 'code', source: ['a=1\n', 'b'], outputs: [{ x: 1 }], execution_count: 3, metadata: {} }, { cell_type: 'markdown', source: 'hi', metadata: {} }], metadata: { kernelspec: { n: 1 } }, nbformat: 4, nbformat_minor: 5, extra: { k: [1] } }, null, 1) + '\n';
    it('keeps unknown keys, nbformat, indent and final newline', () => {
        const out = good(NB.apply(nb, 'ipynb', { type: 'set', item: 0, key: 'source', value: 'x = 2\ny' }));
        const parsed = JSON.parse(out);
        expect(parsed.extra).toEqual({ k: [1] });
        expect(parsed.nbformat_minor).toBe(5);
        expect(parsed.cells[0].source).toEqual(['x = 2\n', 'y']);
        expect(out.startsWith('{\n "cells"')).toBe(true);
        expect(out.endsWith('}\n')).toBe(true);
        expect(good(NB.apply(nb, 'ipynb', { type: 'set', item: 1, key: 'source', value: 'bye' }))).toContain('"source": "bye"');
    });
    it('changes type, inserts with an id, moves, deletes and clears outputs', () => {
        const toMd = NB.apply(nb, 'ipynb', { type: 'set', item: 0, key: 'cell_type', value: 'markdown' });
        expect(toMd.warnings.length).toBe(1);
        expect(JSON.parse(toMd.text).cells[0].outputs).toBeUndefined();
        const added = JSON.parse(good(NB.apply(nb, 'ipynb', { type: 'add', item: 0 })));
        expect(added.cells.length).toBe(3);
        expect(added.cells[1].id).toMatch(/^[0-9a-f]{8}$/);
        expect(JSON.parse(good(NB.apply(nb, 'ipynb', { type: 'move', item: 0, dir: 1 }))).cells[1].cell_type).toBe('code');
        expect(JSON.parse(good(NB.apply(nb, 'ipynb', { type: 'delete', item: 1 }))).cells.length).toBe(1);
        const cleared = JSON.parse(good(NB.apply(nb, 'ipynb', { type: 'action', id: 'clear-all' })));
        expect(cleared.cells[0].outputs).toEqual([]);
        expect(cleared.cells[0].execution_count).toBeNull();
    });
    it('edits the metadata title', () => {
        expect(JSON.parse(good(NB.apply(nb, 'ipynb', { type: 'set', item: null, key: 'title', value: 'T' }))).metadata.title).toBe('T');
    });
    it('refuses hostile and unsupported input', () => {
        expect(bad(NB.apply('{"nbformat":3,"cells":[]}', 'ipynb', { type: 'add' }))).toMatch(/format 4/);
        expect(bad(NB.apply('[1]', 'ipynb', { type: 'add' }))).toBeTruthy();
        expect(bad(NB.apply('{"cells":[1],"nbformat":4}', 'ipynb', { type: 'add' }))).toBeTruthy();
        expect(bad(NB.apply('{"cells":[', 'ipynb', { type: 'add' }))).toMatch(/not valid JSON/);
        expect(bad(NB.apply(nb, 'ipynb', { type: 'set', item: 99, key: 'source', value: 'x' }))).toMatch(/does not exist/);
        expect(bad(NB.apply(nb, 'ipynb', { type: 'set', item: 0, key: '__proto__', value: 'x' }))).toBeTruthy();
        expect(bad(NB.apply(nb, 'ipynb', { type: 'set', item: 0, key: 'source', value: 'a\u0000b' }))).toMatch(/control/);
    });
    it('keeps a prototype-named key in the file as plain data', () => {
        const text = '{"cells":[],"metadata":{},"nbformat":4,"__proto__":{"polluted":true}}';
        const out = good(NB.apply(text, 'ipynb', { type: 'add' }));
        expect(out).toContain('"__proto__"');
        expect({}.polluted).toBeUndefined();
    });
});

describe('calendar and contacts', () => {
    const ics = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:1\r\nX-FOO;A=b:keep\r\nSUMMARY:Hi\r\nDTSTART:20260101\r\nBEGIN:VALARM\r\nSUMMARY:alarm\r\nEND:VALARM\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n';
    it('edits one property and keeps every other line', () => {
        const out = good(Cal.apply(ics, 'ics', { type: 'set', item: 0, key: 'SUMMARY', value: 'Lunch, noon' }));
        expect(out).toBe(ics.replace('SUMMARY:Hi', 'SUMMARY:Lunch\\, noon'));
        expect(Cal.view(out, 'ics').items[0].fields[0].value).toBe('Lunch, noon');
        const semi = good(Cal.apply(ics, 'ics', { type: 'set', item: 0, key: 'LOCATION', value: 'a;b\\c' }));
        expect(semi).toContain('LOCATION:a\\;b\\\\c');
    });
    it('adds missing properties, folds long ones and cannot inject lines', () => {
        const out = good(Cal.apply(ics, 'ics', { type: 'set', item: 0, key: 'DESCRIPTION', value: 'é'.repeat(80) + '\nEND:VEVENT' }));
        for (const l of out.split('\r\n')) expect(Kit.octets(l)).toBeLessThanOrEqual(75);
        expect(Cal.view(out, 'ics').total).toBe(1);
        expect(out.match(/^END:VEVENT/gm).length).toBe(1);
        expect(bad(Cal.apply(ics, 'ics', { type: 'set', item: 0, key: 'SUMMARY', value: 'a\r\nEND:VEVENT' }))).toMatch(/line breaks/);
        expect(bad(Cal.apply(ics, 'ics', { type: 'set', item: 0, key: 'DTSTART', value: 'tomorrow' }))).toMatch(/20260131/);
    });
    it('adds and deletes events, and warns when the end is before the start', () => {
        expect(Cal.view(good(Cal.apply(ics, 'ics', { type: 'add' })), 'ics').total).toBe(2);
        expect(Cal.view(good(Cal.apply(ics, 'ics', { type: 'delete', item: 0 })), 'ics').total).toBe(0);
        const r = Cal.apply(ics, 'ics', { type: 'set', item: 0, key: 'DTEND', value: '20251231' });
        expect(r.warnings).toEqual(['The end is before the start.']);
    });
    it('edits contacts: several phones, removing extras', () => {
        const v = 'BEGIN:VCARD\nVERSION:3.0\nFN:A B\nTEL:1\nTEL:2\nEND:VCARD\n';
        expect(good(Cal.apply(v, 'vcf', { type: 'set', item: 0, key: 'TEL', value: '9\n8\n7' }))).toBe('BEGIN:VCARD\nVERSION:3.0\nFN:A B\nTEL:9\nTEL:8\nTEL:7\nEND:VCARD\n');
        expect(good(Cal.apply(v, 'vcf', { type: 'set', item: 0, key: 'TEL', value: '' }))).not.toContain('TEL');
        expect(Cal.view(good(Cal.apply(v, 'vcf', { type: 'add' })), 'vcf').total).toBe(2);
        const q = 'BEGIN:VCARD\nFN;ENCODING=QUOTED-PRINTABLE:=C3=A9\nEND:VCARD\n';
        expect(bad(Cal.apply(q, 'vcf', { type: 'set', item: 0, key: 'FN', value: 'x' }))).toMatch(/encoding/);
    });
    it('refuses unbalanced and over-nested files', () => {
        expect(bad(Cal.apply('BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nEND:VCALENDAR\r\n', 'ics', { type: 'add' }))).toBeTruthy();
        expect(bad(Cal.apply('BEGIN:A\n'.repeat(100), 'ics', { type: 'add' }))).toMatch(/nested/);
    });
});

describe('mail', () => {
    const eml = 'From: a@x.com\r\nTo: b@x.com\r\nSubject: Hi\r\nX-Keep: 1\r\n\r\nBody line\r\n';
    it('edits headers and the plain body and keeps the rest', () => {
        expect(good(Mail.apply(eml, 'eml', { type: 'set', item: 0, key: 'Subject', value: 'Bye' }))).toBe(eml.replace('Hi', 'Bye'));
        expect(good(Mail.apply(eml, 'eml', { type: 'set', item: 0, key: 'Subject', value: 'Héllo' }))).toContain('=?UTF-8?B?');
        expect(good(Mail.apply(eml, 'eml', { type: 'set', item: 0, key: 'body', value: 'new\nFrom x' }))).toBe(eml.replace('Body line\r\n', 'new\r\nFrom x\r\n'));
    });
    it('refuses header injection and bad values', () => {
        expect(bad(Mail.apply(eml, 'eml', { type: 'set', item: 0, key: 'Subject', value: 'a\r\nBcc: x@y.z' }))).toMatch(/line breaks/);
        expect(bad(Mail.apply(eml, 'eml', { type: 'set', item: 0, key: 'To', value: 'bad' }))).toMatch(/@/);
        expect(bad(Mail.apply(eml, 'eml', { type: 'set', item: 0, key: 'From', value: 'é@x.com' }))).toMatch(/ASCII/);
        expect(bad(Mail.apply(eml, 'eml', { type: 'set', item: 0, key: 'Date', value: 'soon' }))).toMatch(/Date/);
    });
    it('refuses to edit the body of multipart and encoded messages', () => {
        const mp = 'Subject: A\nContent-Type: multipart/mixed; boundary=zz\n\n--zz\nx\n--zz--\n';
        expect(bad(Mail.apply(mp, 'eml', { type: 'set', item: 0, key: 'body', value: 'x' }))).toMatch(/several parts/);
        expect(good(Mail.apply(mp, 'eml', { type: 'set', item: 0, key: 'Subject', value: 'B' }))).toContain('Subject: B');
        const qp = 'Subject: A\nContent-Transfer-Encoding: quoted-printable\n\nx=\n';
        expect(bad(Mail.apply(qp, 'eml', { type: 'set', item: 0, key: 'body', value: 'x' }))).toMatch(/encoded/);
    });
    it('splits a mailbox and escapes From lines in an edited body', () => {
        const mb = 'From a Mon\nSubject: A\n\nx\n\nFrom b Mon\nSubject: B\n\nhey\nFrom c d\n';
        expect(Mail.view(mb, 'mbox').total).toBe(2);
        expect(good(Mail.apply(mb, 'mbox', { type: 'set', item: 0, key: 'body', value: 'a\nFrom z' }))).toContain('>From z');
        expect(Mail.view(good(Mail.apply(mb, 'mbox', { type: 'set', item: 1, key: 'Subject', value: 'Z' })), 'mbox').items[1].fields[0].value).toBe('Z');
        expect(bad(Mail.apply('no from line\n', 'mbox', { type: 'set', item: 0, key: 'Subject', value: 'x' }))).toMatch(/No message/);
    });
});

describe('feeds and shortcuts', () => {
    const rss = '<?xml version="1.0"?>\n<rss version="2.0">\n  <channel>\n    <title>T</title>\n    <!-- keep -->\n    <item>\n      <title>One</title>\n      <link>http://a/</link>\n    </item>\n    <item><title>Two</title></item>\n  </channel>\n</rss>\n';
    it('edits item text and keeps comments', () => {
        const out = good(Feed.apply(rss, 'rss', { type: 'set', item: 0, key: 'title', value: 'A & <B>' }));
        expect(out).toBe(rss.replace('One', 'A &amp; &lt;B&gt;'));
        expect(Feed.view(out, 'rss').items[0].fields[0].value).toBe('A & <B>');
        expect(good(Feed.apply(rss, 'rss', { type: 'set', item: 1, key: 'summary', value: 'hi' }))).toContain('<description>hi</description>');
        expect(Feed.view(good(Feed.apply(rss, 'rss', { type: 'add' })), 'rss').total).toBe(3);
        expect(Feed.view(good(Feed.apply(rss, 'rss', { type: 'delete', item: 0 })), 'rss').total).toBe(1);
        expect(Feed.view(good(Feed.apply(rss, 'rss', { type: 'move', item: 0, dir: 1 })), 'rss').items[1].fields[0].value).toBe('One');
    });
    it('checks links and dates, handles atom, refuses entities', () => {
        expect(bad(Feed.apply(rss, 'rss', { type: 'set', item: 0, key: 'link', value: 'javascript:alert(1)' }))).toMatch(/refused/);
        expect(bad(Feed.apply(rss, 'rss', { type: 'set', item: 0, key: 'date', value: 'later' }))).toMatch(/date/);
        const atom = '<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>E</title><link href="http://a/x"/><updated>2026-01-01T00:00:00Z</updated></entry></feed>';
        expect(good(Feed.apply(atom, 'atom', { type: 'set', item: 0, key: 'link', value: 'https://b/?a=1&b=2' }))).toContain('href="https://b/?a=1&amp;b=2"');
        expect(bad(Feed.apply(atom, 'atom', { type: 'set', item: 0, key: 'date', value: 'x' }))).toMatch(/2026-11-03/);
        const bomb = '<!DOCTYPE r [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;&a;">]><rss><channel><item><title>&b;</title></item></channel></rss>';
        expect(bad(Feed.apply(bomb, 'rss', { type: 'add' }))).toMatch(/entities/);
        expect(bad(Feed.apply('<html/>', 'rss', { type: 'add' }))).toBeTruthy();
    });
    it('edits .url and .webloc links with the scheme check', () => {
        expect(good(Feed.apply('[InternetShortcut]\r\nURL=http://a\r\nIconIndex=0\r\n', 'url', { type: 'set', item: 0, key: 'URL', value: 'mailto:a@b.c' }))).toBe('[InternetShortcut]\r\nURL=mailto:a@b.c\r\nIconIndex=0\r\n');
        const w = '<plist version="1.0"><dict><key>URL</key><string>http://x.com</string></dict></plist>';
        expect(good(Feed.apply(w, 'webloc', { type: 'set', item: 0, key: 'URL', value: 'https://y.com/?a=1&b=2' }))).toContain('a=1&amp;b=2');
        for (const u of ['javascript:alert(1)', 'data:text/html,x', 'ftp://x']) expect(bad(Feed.apply(w, 'webloc', { type: 'set', item: 0, key: 'URL', value: u }))).toMatch(/must start/);
        expect(Feed.view('[InternetShortcut]\nURL=javascript:x\n', 'url').notes.length).toBe(1);
    });
});

describe('geo', () => {
    let pts = '';
    for (let i = 0; i < 50; i++) pts += '      <trkpt lat="' + (10 + i * 0.0001) + '" lon="20"><time>2026-01-01T00:00:00Z</time></trkpt>\n';
    const gpx = '<?xml version="1.0"?>\n<gpx version="1.1">\n  <!-- keep -->\n  <wpt lat="1" lon="2"><name>A</name></wpt>\n  <wpt lat="3" lon="4"><name>B</name></wpt>\n  <trk><name>T</name><trkseg>\n' + pts + '  </trkseg></trk>\n</gpx>\n';
    it('renames, edits coordinates with range checks, deletes and reorders', () => {
        expect(good(Geo.apply(gpx, 'gpx', { type: 'set', item: 0, key: 'name', value: 'Z' }))).toBe(gpx.replace('<name>A</name>', '<name>Z</name>'));
        expect(good(Geo.apply(gpx, 'gpx', { type: 'set', item: 0, key: 'lon', value: '-12.5' }))).toContain('lat="1" lon="-12.5"');
        for (const [key, value] of [['lat', '91'], ['lat', '-90.5'], ['lon', '181'], ['lat', 'NaN'], ['lon', 'Infinity'], ['lat', '1e3'], ['lat', '']]) expect(bad(Geo.apply(gpx, 'gpx', { type: 'set', item: 0, key, value }))).toBeTruthy();
        expect(Geo.view(good(Geo.apply(gpx, 'gpx', { type: 'delete', item: 0 })), 'gpx').total).toBe(2);
        expect(Geo.view(good(Geo.apply(gpx, 'gpx', { type: 'move', item: 0, dir: 1 })), 'gpx').items[0].fields[0].value).toBe('B');
    });
    it('simplifies a track by tolerance and removes time stamps', () => {
        const r = Geo.apply(gpx, 'gpx', { type: 'action', id: 'simplify', item: 2, args: { tolerance: '5' } });
        expect(good(r).split('<trkpt').length - 1).toBe(2);
        expect(bad(Geo.apply(gpx, 'gpx', { type: 'action', id: 'simplify', item: 2, args: { tolerance: '-1' } }))).toMatch(/tolerance/);
        expect(bad(Geo.apply(gpx, 'gpx', { type: 'action', id: 'simplify', item: 0, args: { tolerance: '5' } }))).toMatch(/Only tracks/);
        const out = good(Geo.apply(gpx, 'gpx', { type: 'action', id: 'remove-times-all' }));
        expect(out).not.toContain('<time>');
        expect(out).toContain('<!-- keep -->');
    });
    it('edits kml placemarks and simplifies a line', () => {
        const kml = '<kml xmlns="x"><Document><Placemark><name>P</name><Point><coordinates>1,2,3</coordinates></Point></Placemark><Placemark><name>L</name><LineString><coordinates>0,0 1,0.00001 2,0 </coordinates></LineString></Placemark></Document></kml>';
        expect(good(Geo.apply(kml, 'kml', { type: 'set', item: 0, key: 'lat', value: '45.5' }))).toContain('<coordinates>1,45.5,3</coordinates>');
        expect(good(Geo.apply(kml, 'kml', { type: 'action', id: 'simplify', item: 1, args: { tolerance: '0' } }))).toContain('0,0 1,0.00001 2,0');
        expect(good(Geo.apply(kml, 'kml', { type: 'action', id: 'simplify', item: 1, args: { tolerance: '10' } }))).toContain('<coordinates>0,0 2,0</coordinates>');
        expect(bad(Geo.apply('<kml><Placemark><LineString><coordinates>0,0 999,0</coordinates></LineString></Placemark></kml>', 'kml', { type: 'action', id: 'simplify', item: 0, args: { tolerance: '1' } }))).toMatch(/out of range/);
    });
    it('refuses entities and wrong roots', () => {
        expect(bad(Geo.apply('<!DOCTYPE g [<!ENTITY a "b">]><gpx/>', 'gpx', { type: 'delete', item: 0 }))).toMatch(/entities/);
        expect(bad(Geo.apply('<kml/>', 'gpx', { type: 'delete', item: 0 }))).toMatch(/not a GPX/);
    });
});

describe('code checks', () => {
    it('checks G-code words and never runs anything', () => {
        expect(Code.diagnose('G21\nG1 X10.5 Y-2 F300 ; hi\n(msg)\nN10 G0 Z5*71\n%\n', 'gcode')).toEqual([]);
        const d = Code.diagnose('QQ 5\nM3 S1000 (x\nG1 X Y\nG1000 X1\n', 'gcode');
        expect(d.map((x) => x.line)).toEqual([1, 2, 3, 4]);
    });
    it('checks the first line of a diagram and the structure of font metrics', () => {
        expect(Code.diagnose('%% c\nflowchart TD\n a-->b', 'mmd')).toEqual([]);
        expect(Code.diagnose('graphh TD', 'mermaid')[0].line).toBe(1);
        expect(Code.diagnose('', 'mmd')[0].message).toMatch(/empty/);
        const afm = 'StartFontMetrics 4.1\nFontName X\nStartCharMetrics 1\nC 32 ; WX 278 ; N space ;\nEndCharMetrics\nEndFontMetrics\n';
        expect(Code.diagnose(afm, 'afm')).toEqual([]);
        expect(Code.diagnose(afm.replace('StartCharMetrics 1', 'StartCharMetrics 5'), 'afm').length).toBe(1);
        expect(Code.diagnose('FontName X\n', 'afm').length).toBe(2);
    });
    it('caps the number of problems', () => {
        expect(Code.diagnose('QQ\n'.repeat(5000), 'gcode').length).toBe(200);
    });
    it('takes text and refuses control characters', () => {
        expect(good(Code.apply('a', 'gcode', { type: 'text', value: 'G1 X1\n' }))).toBe('G1 X1\n');
        expect(bad(Code.apply('a', 'gcode', { type: 'text', value: 'G1\u0000' }))).toMatch(/control/);
    });
});

describe('mesh', () => {
    const tris = Float64Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]);
    it('reports counts and duplicates', () => {
        const s = Mesh.stats(tris);
        expect([s.triangles, s.vertices, s.distinct, s.duplicates]).toEqual([2, 6, 4, 2]);
    });
    it('scales, rotates exactly, moves, centres and flips', () => {
        expect(Array.from(Mesh.apply(tris, { type: 'scale', x: 2, y: 2, z: 2 }).tris.slice(3, 6))).toEqual([2, 0, 0]);
        expect(Array.from(Mesh.apply(tris, { type: 'rotate', axis: 'z', steps: 1 }).tris.slice(3, 6))).toEqual([0, 1, 0]);
        expect(Array.from(Mesh.apply(tris, { type: 'rotate', axis: 'z', steps: 4 }).tris)).toEqual(Array.from(tris));
        expect(Array.from(Mesh.apply(tris, { type: 'translate', x: 1, y: 2, z: 3 }).tris.slice(0, 3))).toEqual([1, 2, 3]);
        const c = Mesh.stats(Mesh.apply(tris, { type: 'center' }).tris);
        expect(c.min[0] + c.max[0]).toBe(0);
        expect(Array.from(Mesh.apply(tris, { type: 'flip' }).tris.slice(3, 9))).toEqual([0, 1, 0, 1, 0, 0]);
        expect(Mesh.apply(tris, { type: 'scale', x: -1, y: 1, z: 1 }).warnings.length).toBe(1);
    });
    it('refuses NaN, zero, huge and unknown values', () => {
        for (const v of ['NaN', 'Infinity', '', 'abc', '1e300']) expect(() => Mesh.apply(tris, { type: 'translate', x: v, y: 0, z: 0 })).toThrow();
        expect(() => Mesh.apply(tris, { type: 'scale', x: 0, y: 1, z: 1 })).toThrow(/flatten/);
        expect(() => Mesh.apply(tris, { type: 'rotate', axis: 'w', steps: 1 })).toThrow();
        expect(() => Mesh.apply(tris, { type: '__proto__' })).toThrow();
    });
    it('welds to a tolerance and removes degenerate triangles', () => {
        const r = Mesh.apply(tris, { type: 'weld', tolerance: 0.6 });
        expect(r.tris.length).toBeGreaterThan(0);
        expect(() => Mesh.apply(Float64Array.from([0, 0, 0, 0.1, 0, 0, 0, 0.1, 0]), { type: 'weld', tolerance: 5 })).toThrow(/every triangle/);
    });
    it('round trips through every output format', () => {
        for (const f of Mesh.FORMATS) {
            const out = Mesh.write(tris, f.format);
            const back = Mesh.load(out.ext, out.data);
            expect(back.tris.length / 9).toBe(2);
            expect(Mesh.stats(back.tris).size).toEqual([1, 1, 0]);
        }
    });
    it('refuses hostile files', () => {
        expect(() => Mesh.load('stl', new Uint8Array(10))).toThrow();
        expect(() => Mesh.load('exe', new Uint8Array(100))).toThrow();
        const huge = new Uint8Array(84); new DataView(huge.buffer).setUint32(80, 0xffffffff, true);
        expect(() => Mesh.load('stl', huge)).toThrow();
    });
});
