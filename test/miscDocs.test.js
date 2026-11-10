import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const __dirname = import.meta.dirname;
const Docs = require('../src/webview/engines/misc/miscDocs.js');
const Text = require('../src/webview/engines/misc/miscText.js');
const View = require('../src/webview/engines/misc/miscView.js');
const Registry = require('../src/webview/registry.js');
const enc = (s) => new TextEncoder().encode(s);
const cat = (...parts) => Uint8Array.from(parts.flatMap((p) => Array.from(p)));
const u16le = (n) => [n & 255, (n >> 8) & 255];
const value = (m, label) => (m.rows.find((r) => r[0] === label) || [])[1];
const bstr = (s) => cat(enc(String(s.length)), enc(':'), enc(s));

describe('torrent', () => {
    const info = cat(enc('d'), bstr('length'), enc('i11e'), bstr('name'), bstr('sample.txt'), bstr('piece length'), enc('i16384e'), bstr('pieces'), enc('20:'), new Uint8Array(20), enc('e'));
    const torrent = cat(enc('d'), bstr('announce'), bstr('http://tracker.example/announce'), bstr('created by'), bstr('test'), bstr('creation date'), enc('i1700000000e'), bstr('info'), info, enc('e'));
    it('reads the info dictionary and hashes the exact info bytes', () => {
        const m = Docs.parseTorrent(torrent);
        expect(value(m, 'Name')).toBe('sample.txt');
        expect(value(m, 'Total size')).toContain('11 bytes');
        expect(value(m, 'Info hash (SHA-1)')).toBe(createHash('sha1').update(info).digest('hex'));
        expect(value(m, 'Magnet link (text only)')).toMatch(/^magnet:\?xt=urn:btih:[0-9a-f]{40}&dn=sample\.txt$/);
        expect(value(m, 'Trackers (not contacted)')).toBe('http://tracker.example/announce');
        expect(value(m, 'Created')).toBe('2023-11-14T22:13:20.000Z');
    });
    it('lists the files of a multi-file torrent', () => {
        const files = cat(enc('l'), enc('d'), bstr('length'), enc('i5e'), bstr('path'), enc('l'), bstr('a'), bstr('b.txt'), enc('ee'), enc('e'));
        const multi = cat(enc('d4:infod5:files'), files, bstr('name'), bstr('dir'), bstr('piece length'), enc('i16384e'), bstr('pieces'), enc('0:'), enc('ee'));
        const m = Docs.parseTorrent(multi);
        expect(m.tables[0].rows[0]).toEqual(['a/b.txt', '5 B', '5']);
    });
    it('refuses non-torrents, deep nesting and every truncation', () => {
        expect(() => Docs.parseTorrent(enc('hello'))).toThrow(/bencode/);
        expect(() => Docs.parseTorrent(enc('d1:ai1ee'))).toThrow(/info/);
        expect(() => Docs.parseTorrent(enc('l'.repeat(200) + 'e'.repeat(200)))).toThrow(/deeper/);
        for (let n = 0; n < torrent.length; n++) { try { Docs.parseTorrent(torrent.slice(0, n)); } catch (error) { expect(error).toBeInstanceOf(Error); } }
    });
});

describe('Windows shortcut', () => {
    function lnk(unicode) {
        const header = new Uint8Array(76);
        const dv = new DataView(header.buffer);
        dv.setUint32(0, 0x4c, true);
        header.set([0x01, 0x14, 0x02, 0x00, 0x00, 0x00, 0x00, 0x00, 0xc0, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x46], 4);
        dv.setUint32(20, 0x2 | 0x4 | 0x20 | 0x40 | (unicode ? 0x80 : 0), true);
        dv.setUint32(24, 32, true); dv.setUint32(28, 0xd53e8000, true); dv.setUint32(32, 0x019db1de, true);
        dv.setUint32(52, 1234, true); dv.setInt32(56, 3, true); dv.setUint32(60, 7, true);
        const path = enc('C:\\Tools\\app.exe\0');
        const linkInfo = new Uint8Array(28 + path.length + 1);
        const ldv = new DataView(linkInfo.buffer);
        ldv.setUint32(0, linkInfo.length, true); ldv.setUint32(4, 28, true); ldv.setUint32(8, 1, true); ldv.setUint32(16, 28, true); ldv.setUint32(24, 28 + path.length, true);
        linkInfo.set(path, 28);
        const str = (s) => (unicode ? cat(u16le(s.length), ...Array.from(s).map((c) => [c.charCodeAt(0), 0])) : cat(u16le(s.length), enc(s)));
        return cat(header, linkInfo, str('Run the app'), str('--flag value'), str('C:\\icons\\a.ico'));
    }
    for (const unicode of [false, true]) {
        it('reads the target, arguments and times (' + (unicode ? 'Unicode' : 'ANSI') + ' strings)', () => {
            const m = Docs.parseLnk(lnk(unicode));
            expect(value(m, 'Target')).toBe('C:\\Tools\\app.exe');
            expect(value(m, 'Description')).toBe('Run the app');
            expect(value(m, 'Arguments')).toBe('--flag value');
            expect(value(m, 'Icon')).toBe('C:\\icons\\a.ico, index 3');
            expect(value(m, 'Window')).toBe('Minimised');
            expect(value(m, 'Target created')).toBe('1970-01-01T00:00:00.000Z');
            expect(m.notes.join(' ')).toContain('never launched');
        });
    }
    it('refuses other files and survives every truncation', () => {
        expect(() => Docs.parseLnk(new Uint8Array(100))).toThrow(/signature/);
        const data = lnk(true);
        for (let n = 0; n < data.length; n++) { try { Docs.parseLnk(data.slice(0, n)); } catch (error) { expect(error).toBeInstanceOf(Error); } }
    });
});

describe('Internet shortcut', () => {
    it('lists the fields and does not follow the address', () => {
        const m = Docs.parseUrlFile(enc('[InternetShortcut]\r\nURL=https://example.com/a\r\nIconIndex=0\r\n'));
        expect(value(m, 'Address (text only)')).toBe('https://example.com/a');
        expect(m.tables[0].rows).toHaveLength(2);
        expect(m.notes.join(' ')).not.toContain('can run code');
    });
    it('warns about a script scheme and rejects other text', () => {
        const m = Docs.parseUrlFile(enc('[InternetShortcut]\nURL=javascript:alert(1)\n'));
        expect(m.notes.join(' ')).toContain('can run code');
        expect(() => Docs.parseUrlFile(enc('just words'))).toThrow(/not an Internet shortcut/);
    });
});

describe('news feeds', () => {
    const atom = '<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>News</title><updated>2026-01-01T00:00:00Z</updated><link rel="self" href="https://x/feed"/><link href="https://x/"/><entry><title>One</title><link href="https://x/1"/><updated>2026-01-02T00:00:00Z</updated><author><name>Ann</name></author></entry><entry><title>Two &amp; more</title><link href="https://x/2"/></entry></feed>';
    const rss = '<rss version="2.0"><channel><title>Blog</title><link>https://b/</link><description>d</description><item><title>Post</title><link>https://b/p</link><pubDate>Mon, 01 Jan 2026 00:00:00 GMT</pubDate><author>a@b</author></item></channel></rss>';
    it('reads Atom entries with dates, authors and links', () => {
        const m = Docs.parseFeed(enc(atom));
        expect(value(m, 'Kind')).toBe('Atom');
        expect(value(m, 'Site link (text only)')).toBe('https://x/');
        expect(m.tables[0].rows[0]).toEqual(['1', 'One', '2026-01-02T00:00:00Z', 'Ann', 'https://x/1']);
        expect(m.tables[0].rows[1][1]).toBe('Two & more');
    });
    it('reads RSS items', () => {
        const m = Docs.parseFeed(enc(rss));
        expect(value(m, 'Kind')).toBe('RSS 2.0');
        expect(m.tables[0].rows[0]).toEqual(['1', 'Post', 'Mon, 01 Jan 2026 00:00:00 GMT', 'a@b', 'https://b/p']);
    });
    it('rejects other XML and survives truncation', () => {
        expect(() => Docs.parseFeed(enc('<html><body>x</body></html>'))).toThrow(/not a news feed/);
        for (let n = 0; n < atom.length; n += 7) { try { Docs.parseFeed(enc(atom.slice(0, n))); } catch (error) { expect(error).toBeInstanceOf(Error); } }
    });
});

describe('tiktoken and G-code', () => {
    const b64 = (s) => Buffer.from(s).toString('base64');
    it('summarises a rank table', () => {
        const m = Text.parseTiktoken(enc([b64('a') + ' 0', b64('ab') + ' 1', b64(Buffer.from([0xe2, 0x82])) + ' 2', 'broken line'].join('\n')));
        expect(value(m, 'Tokens')).toBe('3');
        expect(value(m, 'Rank range')).toBe('0 to 2');
        expect(value(m, 'Lines that are not a token')).toBe('1');
        expect(m.tables[0].rows[1]).toEqual(['1', 'ab', '61 62', '2']);
        expect(() => Text.parseTiktoken(enc('nothing here'))).toThrow(/rank table/);
    });
    const cura = ';FLAVOR:Marlin\n;TIME:3725\n;Generated with Cura_SteamEngine 5.0\n;Filament used: 1.2m\nM140 S60\nM104 S200\nG90\nM83\nG1 X0 Y0 Z0.2\n;LAYER:0\nG1 X10 Y0 E1.0\nG1 X10 Y10 E1.0\nG0 X0 Y0\n;LAYER:1\nG1 Z0.4\nG1 X10 Y0 E1.0\n';
    it('counts layers, moves and reads the time from comments', () => {
        const m = Text.parseGcode(enc(cura));
        expect(value(m, 'Print time in the file comments')).toContain('1 h 2 min 5 s');
        expect(value(m, 'Made by')).toContain('Cura_SteamEngine');
        expect(value(m, 'Moves')).toBe('6 (3 printing, 2 travel, 0 arcs)');
        expect(value(m, 'Layers')).toBe('2 by height, 2 marked by the slicer');
        expect(value(m, 'Filament pushed (E axis)')).toBe('3.0 mm');
        expect(value(m, 'Temperatures set')).toBe('bed 60 C, hotend 200 C');
    });
    it('does not invent a print time', () => {
        expect(value(Text.parseGcode(enc('G1 X1 Y1 E1\n')), 'Print time')).toContain('not stated');
    });
});

describe('registration', () => {
    const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8'));
    const preview = pkg.contributes.customEditors.find((e) => e.viewType === 'ultimateViewer.preview');
    const owned = new Set(preview.selector.map((s) => s.filenamePattern.replace('*.', '')));
    it('registers one viewer per format and claims by extension only', () => {
        const registry = Registry.createRegistry();
        View.registerWith(registry, () => ({}));
        expect(registry.all()).toHaveLength(View.FORMATS.length);
        for (const format of View.FORMATS) {
            expect(owned.has(format.id), format.id).toBe(true);
            const entry = registry.forKind(format.id);
            expect(entry.id).toBe('misc-' + format.id);
            expect(entry.detect({ fileData: { ext: format.id } })).toBe(format.id);
            expect(entry.detectText({ fileData: { ext: 'txt' } })).toBeNull();
        }
        expect(owned.has('jfif')).toBe(true);
    });
});
