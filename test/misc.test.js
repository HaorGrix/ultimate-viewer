import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const __dirname = import.meta.dirname;
const B = require('../src/webview/engines/misc/miscBytes.js');
const Store = require('../src/webview/engines/misc/miscStore.js');
const Font = require('../src/webview/engines/misc/miscFont.js');
const Media = require('../src/webview/engines/misc/miscMedia.js');
const fixture = (name) => new Uint8Array(readFileSync(join(__dirname, 'fixtures', 'misc', name)));
const enc = (s) => new TextEncoder().encode(s);
const cat = (...parts) => Uint8Array.from(parts.flatMap((p) => Array.from(p)));
const u32le = (n) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
const u16le = (n) => [n & 255, (n >> 8) & 255];
const u32be = (n) => u32le(n).reverse();
const value = (m, label) => (m.rows.find((r) => r[0] === label) || [])[1];

describe('shared helpers', () => {
    it('computes SHA-1 like node for several lengths', () => {
        for (const n of [0, 1, 55, 56, 63, 64, 65, 200]) {
            const data = Uint8Array.from({ length: n }, (_, i) => (i * 7) & 255);
            expect(B.sha1(data, 0, n)).toBe(createHash('sha1').update(data).digest('hex'));
        }
    });
    it('decodes base64 and refuses other text', () => {
        expect(Array.from(B.base64('aGk='))).toEqual([104, 105]);
        expect(B.base64('not base64!')).toBeNull();
    });
    it('turns a FILETIME into a date and leaves zero blank', () => {
        expect(B.fileTime(0, 0)).toBe('');
        expect(B.fileTime(0xd53e8000, 0x019db1de)).toBe('1970-01-01T00:00:00.000Z');
    });
    it('caps long rows and says so', () => {
        const m = B.model('x');
        B.addTable(m, 't', ['a'], Array.from({ length: B.MAX_ROWS + 5 }, (_, i) => [String(i)]), B.MAX_ROWS + 5);
        expect(m.tables[0].rows.length).toBe(B.MAX_ROWS);
        expect(m.tables[0].note).toContain('Showing the first');
    });
});

/** A LevelDB table: one data block (entries with shared prefixes), an index block, an empty metaindex and the footer. */
function block(entries, compress) {
    const out = [];
    let prev = '';
    entries.forEach(([key, val]) => {
        let shared = 0;
        while (shared < prev.length && shared < key.length && prev[shared] === key[shared]) shared++;
        out.push(shared, key.length - shared, val.length, ...enc(key.slice(shared)), ...val);
        prev = key;
    });
    out.push(...u32le(0), ...u32le(1));
    let body = Uint8Array.from(out);
    let type = 0;
    if (compress) { body = Uint8Array.from([...varintBytes(body.length), ...literal(body)]); type = 1; }
    return cat(body, [type], [0, 0, 0, 0]);
}
const varintBytes = (n) => { const o = []; while (n >= 128) { o.push((n & 127) | 128); n >>>= 7; } o.push(n); return o; };
const literal = (body) => (body.length - 1 < 60 ? [(body.length - 1) << 2, ...body] : [60 << 2, body.length - 1, ...body]);
function internal(key, seq, type) { return key + String.fromCharCode(...u32le(((seq << 8) | type) >>> 0), ...u32le(0)); }
function table(compress) {
    const keys = [['apple', 1], ['apricot', 2], ['banana', 3]];
    const data = block(keys.map(([k, s]) => [internal(k, s, 1), enc('v' + s)]), compress);
    const handle = (off, size) => [...varintBytes(off), ...varintBytes(size)];
    const index = block([[internal('banana', 3, 1), Uint8Array.from(handle(0, data.length - 5))]], false);
    const meta = block([], false);
    const footerHandles = [...handle(data.length + index.length, meta.length - 5), ...handle(data.length, index.length - 5)];
    const footer = cat(footerHandles, new Array(40 - footerHandles.length).fill(0), [0x57, 0xfb, 0x80, 0x8b, 0x24, 0x75, 0x47, 0xdb]);
    return cat(data, index, meta, footer);
}

describe('LevelDB table', () => {
    for (const compress of [false, true]) {
        it('lists entries from a ' + (compress ? 'Snappy' : 'stored') + ' block', () => {
            const m = Store.parseSst(table(compress));
            expect(value(m, 'Entries')).toBe('3');
            expect(value(m, 'Smallest key')).toBe('apple');
            expect(value(m, 'Largest key')).toBe('banana');
            expect(m.tables[0].rows[1]).toEqual(['2', 'apricot', 'put', '2', '2']);
            expect(value(m, 'Block compression')).toBe(compress ? '0 stored, 1 Snappy' : '1 stored, 0 Snappy');
        });
    }
    it('rejects a footer without the signature and reports RocksDB honestly', () => {
        expect(() => Store.parseSst(new Uint8Array(100))).toThrow(/signature/);
        const rocks = new Uint8Array(100); rocks.set([0xf7, 0xcf, 0xf4, 0x85, 0xb7, 0x41, 0xe2, 0x88], 92);
        expect(Store.parseSst(rocks).notes[0]).toContain('RocksDB');
    });
    it('survives every truncation and a damaged Snappy block', () => {
        const good = table(true);
        for (let n = 0; n < good.length; n++) { try { Store.parseSst(good.slice(0, n)); } catch (error) { expect(error).toBeInstanceOf(Error); } }
        expect(() => Store.snappy(Uint8Array.from([5, 0x0d, 1, 2]), 100)).toThrow();
        expect(() => Store.snappy(Uint8Array.from([0xff, 0xff, 0xff, 0xff, 0x0f]), 100)).toThrow(/claims more/);
    });
});

describe('SQLite write-ahead log and shared memory', () => {
    it('verifies every frame of a real log', () => {
        const m = Store.parseWal(fixture('sample.db-wal'));
        expect(value(m, 'Page size')).toBe('512 bytes');
        expect(value(m, 'Header checksum')).toBe('matches');
        expect(value(m, 'Frames in the file')).toBe('5');
        expect(value(m, 'Valid frames')).toMatch(/^5 /);
        expect(value(m, 'Commits')).toBe('4');
        expect(m.tables[0].rows.every((r) => r[3] === 'matches' && r[4] === 'matches')).toBe(true);
    });
    it('stops at a frame that fails its checksum', () => {
        const bad = fixture('sample.db-wal').slice();
        bad[32 + 24 + 536 + 24 + 10] ^= 0xff;
        const m = Store.parseWal(bad);
        expect(value(m, 'Valid frames')).toMatch(/^1 /);
        expect(m.tables[0].rows[1][4]).toBe('differs');
    });
    it('treats an empty log as empty and rejects other headers', () => {
        expect(Store.parseWal(new Uint8Array(0)).notes[0]).toContain('empty');
        expect(() => Store.parseWal(new Uint8Array(40))).toThrow(/signature/);
        const odd = fixture('sample.db-wal').slice(0, 32); odd.set(u32be(1000), 8);
        expect(() => Store.parseWal(odd)).toThrow(/page size/);
    });
    it('reads a real index file', () => {
        const m = Store.parseShm(fixture('sample.db-shm'));
        expect(value(m, 'Version')).toBe('3007000');
        expect(value(m, 'Last valid frame')).toBe('5');
        expect(value(m, 'The two header copies')).toBe('agree');
        expect(() => Store.parseShm(new Uint8Array(200))).toThrow(/3007000/);
    });
});

/** Type 1 eexec encryption for the test font. */
function eexec(plain) {
    let r = 55665;
    return Uint8Array.from([0, 0, 0, 0, ...plain].map((p) => { const c = p ^ (r >> 8); r = ((c + r) * 52845 + 22719) & 0xffff; return c; }));
}
function pfb() {
    const clear = enc('%!PS-AdobeFont-1.0: Test 001.000\n/FontName /TestFont def\n/FullName (Test Font Regular) def\n/FontBBox {-10 -20 900 800} readonly def\ncurrentfile eexec\n');
    const priv = enc('dup /Private 8 dict dup begin\n/CharStrings 3 dict dup begin\n/.notdef 3 RD abc ND\n/A 2 RD de ND\n/space 1 -| f ND\nend end\n');
    const secret = eexec(priv);
    const seg = (type, data) => [0x80, type, ...u32le(data.length), ...data];
    return cat(seg(1, clear), seg(2, secret), seg(1, enc('0000\ncleartomark\n')), [0x80, 3]);
}

describe('fonts', () => {
    it('reads a Type 1 font and its glyph names', () => {
        const m = Font.parsePfb(pfb());
        expect(value(m, 'Font name')).toBe('TestFont');
        expect(value(m, 'Full name')).toBe('Test Font Regular');
        expect(value(m, 'Font bounding box')).toBe('{-10 -20 900 800}');
        expect(value(m, 'Glyphs')).toBe('3');
        expect(m.tables[0].rows.map((r) => r[1])).toEqual(['.notdef', 'A', 'space']);
    });
    it('names a bare CFF file saved as pfb and rejects other data', () => {
        const name = enc('Mini');
        const cff = cat([1, 0, 4, 1], [0, 1, 1, 1, name.length + 1], name);
        expect(value(Font.parsePfb(cff), 'Font name')).toBe('Mini');
        expect(() => Font.parsePfb(enc('hello world'))).toThrow(/segment header/);
        const damaged = pfb().slice(0, 40);
        expect(() => Font.parsePfb(damaged)).toThrow();
    });
    it('reads font metrics', () => {
        const afm = 'StartFontMetrics 4.1\nFontName Test-Roman\nFullName Test Roman\nFamilyName Test\nWeight Medium\nFontBBox -10 -20 900 800\nCapHeight 700\nStartCharMetrics 2\nC 32 ; WX 250 ; N space ; B 0 0 0 0 ;\nC 65 ; WX 722 ; N A ; B 10 0 700 700 ;\nEndCharMetrics\nStartKernPairs 1\nKPX A V -80\nEndKernPairs\nEndFontMetrics\n';
        const m = Font.parseAfm(enc(afm));
        expect(value(m, 'Font name')).toBe('Test-Roman');
        expect(m.tables[0].rows[1]).toEqual(['65', 'A', '722', '10 0 700 700']);
        expect(() => Font.parseAfm(enc('nothing'))).toThrow(/StartFontMetrics/);
    });
    function eot(flags, data) {
        const names = ['Fam', 'Reg', 'v1', 'Fam Reg'];
        const nameBytes = names.flatMap((n) => [...u16le(n.length * 2), ...Array.from(enc(n)).flatMap((c) => [c, 0]), 0, 0]);
        const header = new Uint8Array(82);
        const dv = new DataView(header.buffer);
        dv.setUint32(8, 0x00020001, true); dv.setUint32(12, flags, true); dv.setUint16(34, 0x504c, true); dv.setUint32(28, 400, true);
        const body = cat(header, nameBytes.slice(0, -2), [0, 0, 0, 0], data);
        const out = body.slice(); const odv = new DataView(out.buffer);
        odv.setUint32(0, out.length, true); odv.setUint32(4, data.length, true);
        return out;
    }
    const sfnt = cat(enc('OTTO'), new Array(40).fill(0));
    it('extracts uncompressed and XOR-encrypted font data from an EOT file', () => {
        const plain = Font.parseEot(eot(0, sfnt));
        expect(plain.font).not.toBeNull();
        expect(Array.from(plain.font)).toEqual(Array.from(sfnt));
        expect(value(plain, 'Family name')).toBe('Fam');
        expect(value(plain, 'Full name')).toBe('Fam Reg');
        const xor = Font.parseEot(eot(0x10000000, sfnt.map((b) => b ^ 0x50)));
        expect(Array.from(xor.font)).toEqual(Array.from(sfnt));
    });
    it('does not claim a compressed or non-font payload', () => {
        const compressed = Font.parseEot(eot(0x4, sfnt));
        expect(compressed.font).toBeNull();
        expect(compressed.notes.join(' ')).toContain('MicroType');
        expect(Font.parseEot(eot(0, new Uint8Array(30))).font).toBeNull();
        expect(() => Font.parseEot(new Uint8Array(100))).toThrow(/signature/);
    });
});

describe('ICC, CMap, diagnostics and cursors', () => {
    function icc() {
        const out = new Uint8Array(132 + 12 * 2 + 40 + 32);
        const dv = new DataView(out.buffer);
        dv.setUint32(0, out.length); out.set(enc('ADBE'), 4); out[8] = 4; out[9] = 0x20; out.set(enc('mntr'), 12); out.set(enc('RGB '), 16); out.set(enc('XYZ '), 20);
        dv.setUint16(24, 2024); dv.setUint16(26, 5); dv.setUint16(28, 6); out.set(enc('acsp'), 36); dv.setUint32(64, 1);
        dv.setUint32(128, 2);
        const descAt = 132 + 24; const wtAt = descAt + 40;
        out.set(enc('desc'), 132); dv.setUint32(136, descAt); dv.setUint32(140, 25);
        out.set(enc('wtpt'), 144); dv.setUint32(148, wtAt); dv.setUint32(152, 20);
        out.set(enc('desc'), descAt); dv.setUint32(descAt + 8, 5); out.set(enc('sRGB\0'), descAt + 12);
        out.set(enc('XYZ '), wtAt); dv.setInt32(wtAt + 8, 0xf6d6); dv.setInt32(wtAt + 12, 0x10000); dv.setInt32(wtAt + 16, 0xd32d);
        return out;
    }
    it('reads an ICC header and tags', () => {
        const m = Media.parseIcc(icc());
        expect(value(m, 'Description')).toBe('sRGB');
        expect(value(m, 'Version')).toBe('4.2.0');
        expect(value(m, 'Profile class')).toContain('Display');
        expect(value(m, 'Rendering intent')).toContain('Media-relative');
        expect(m.tables[0].rows.find((r) => r[0] === 'wtpt')[5]).toBe('0.9642 1.0000 0.8249');
        expect(() => Media.parseIcc(new Uint8Array(200))).toThrow(/acsp/);
    });
    it('keeps a tag table that lies about its size under control', () => {
        const big = icc(); new DataView(big.buffer).setUint32(128, 4000000000);
        const m = Media.parseIcc(big);
        expect(m.notes.join(' ')).toContain('cut off');
    });
    it('decodes real binary CMaps', () => {
        const dir = join(__dirname, '..', 'src/webview/libs/pdfjs/cmaps');
        const uni = Media.parseBcmap(new Uint8Array(readFileSync(join(dir, 'UniJIS-UCS2-H.bcmap'))));
        expect(value(uni, 'Code space ranges')).toBe('2');
        expect(value(uni, 'CID ranges')).toBe('823');
        expect(uni.tables[0].rows.find((r) => r[0] === 'CID range')).toEqual(['CID range', '0020', '005B', '1']);
        const bf = Media.parseBcmap(new Uint8Array(readFileSync(join(dir, 'Adobe-Japan1-UCS2.bcmap'))));
        expect(bf.tables[0].rows.find((r) => r[1] === '003D')[3]).toBe('U+00A5');
        const vertical = Media.parseBcmap(new Uint8Array(readFileSync(join(dir, 'UniJIS-UCS2-HW-V.bcmap'))));
        expect(value(vertical, 'Writing mode')).toBe('vertical');
        expect(value(vertical, 'Uses CMap')).toBe('UniJIS-UCS2-H');
    });
    it('survives every truncation of a CMap', () => {
        const data = new Uint8Array(readFileSync(join(__dirname, '..', 'src/webview/libs/pdfjs/cmaps/CNS2-V.bcmap')));
        for (let n = 0; n < data.length; n++) { try { Media.parseBcmap(data.slice(0, n)); } catch (error) { expect(error).toBeInstanceOf(Error); } }
    });

    /** A minimal LLVM bitstream: a meta block with the version, then a diagnostics block with one file name and one error. */
    function diaFile() {
        const bits = [];
        const put = (v, width) => { for (let i = 0; i < width; i++) bits.push(Math.floor(v / Math.pow(2, i)) % 2); };
        const vbr = (v, width) => { const hi = Math.pow(2, width - 1); let rest = v; while (rest >= hi) { put((rest % hi) + hi, width); rest = Math.floor(rest / hi); } put(rest, width); };
        const align = () => { while (bits.length % 32) bits.push(0); };
        const blob = (data) => { vbr(data.length, 6); align(); data.forEach((b) => put(b, 8)); align(); };
        const define = (ops) => { put(2, 4); vbr(ops.length, 5); ops.forEach(([kind, v]) => { if (kind === 'lit') { put(1, 1); vbr(v, 8); } else { put(0, 1); put({ fixed: 1, vbr: 2, blob: 5 }[kind], 3); if (kind !== 'blob') vbr(v, 5); } }); };
        put(1, 2); vbr(8, 8); vbr(3, 4); align(); put(0, 32);
        put(3, 3); vbr(1, 6); vbr(1, 6); vbr(2, 6); put(0, 3); align();
        put(1, 2); vbr(9, 8); vbr(4, 4); align(); put(0, 32);
        define([['lit', 2], ['fixed', 3], ['vbr', 10], ['vbr', 32], ['vbr', 32], ['vbr', 32], ['vbr', 10], ['vbr', 10], ['blob']]);
        define([['lit', 6], ['vbr', 10], ['vbr', 10], ['vbr', 10], ['vbr', 10], ['blob']]);
        put(5, 4); vbr(1, 10); vbr(0, 10); vbr(0, 10); vbr(3, 10); blob(Array.from(enc('a.c')));
        put(4, 4); put(3, 3); vbr(1, 10); vbr(12, 32); vbr(5, 32); vbr(0, 32); vbr(0, 10); vbr(0, 10); blob(Array.from(enc('unused variable')));
        put(0, 4); align();
        const bytes = new Uint8Array(bits.length / 8);
        bits.forEach((bit, i) => { bytes[i >> 3] |= bit << (i & 7); });
        return cat(enc('DIAG'), bytes);
    }
    it('reads diagnostics from a bitstream and refuses other files', () => {
        const m = Media.parseDia(diaFile());
        expect(value(m, 'Format version')).toBe('2');
        expect(value(m, 'Diagnostics')).toBe('1');
        expect(value(m, 'Errors')).toBe('1');
        expect(m.tables[0].rows[0]).toEqual(['1', 'Error', 'a.c', '12', '5', '', 'unused variable']);
        expect(() => Media.parseDia(enc('NOPE1234'))).toThrow(/DIAG/);
    });
    it('survives every truncation of a diagnostics file', () => {
        const data = diaFile();
        for (let n = 0; n < data.length; n++) { try { Media.parseDia(data.slice(0, n)); } catch (error) { expect(error).toBeInstanceOf(Error); } }
    });
    function ani() {
        const icon = cat(u16le(0), u16le(2), u16le(1), [32, 32, 0, 0], u16le(3), u16le(4), u32le(0), u32le(22));
        const chunk = (id, data) => cat(enc(id), u32le(data.length), data, data.length & 1 ? [0] : []);
        const anih = chunk('anih', cat(u32le(36), u32le(2), u32le(3), u32le(0), u32le(0), u32le(0), u32le(0), u32le(6), u32le(3)));
        const rate = chunk('rate', cat(u32le(6), u32le(12), u32le(6)));
        const seq = chunk('seq ', cat(u32le(0), u32le(1), u32le(0)));
        const fram = chunk('LIST', cat(enc('fram'), chunk('icon', icon), chunk('icon', icon)));
        const body = cat(enc('ACON'), anih, rate, seq, fram);
        return cat(enc('RIFF'), u32le(body.length), body);
    }
    it('reads frames, steps and rates of an animated cursor', () => {
        const m = Media.parseAni(ani());
        expect(value(m, 'Frames')).toBe('2 declared, 2 found');
        expect(value(m, 'One loop lasts')).toBe('400 ms');
        expect(m.tables[0].rows[0]).toEqual(['0', 'cursor', '32 x 32', '3, 4', '22']);
        expect(m.tables[1].rows.map((r) => r[1])).toEqual(['0', '1', '0']);
        expect(() => Media.parseAni(enc('RIFF0000WAVEfmt '))).toThrow(/ACON/);
    });
    it('survives every truncation of a cursor', () => {
        const data = ani();
        for (let n = 0; n < data.length; n++) { try { Media.parseAni(data.slice(0, n)); } catch (error) { expect(error).toBeInstanceOf(Error); } }
    });
});
