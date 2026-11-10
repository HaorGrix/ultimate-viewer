import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { gzipSync, deflateSync } from 'node:zlib';

const require = createRequire(import.meta.url);
const Core = require('../src/webview/engines/packages/pkgCore.js');
const Msi = require('../src/webview/engines/packages/pkgMsi.js');

const enc = (s) => Uint8Array.from(Buffer.from(s, 'latin1'));
const cat = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; parts.forEach((p) => { out.set(p, at); at += p.length; }); return out; };
const be32 = (v) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v, false); return b; };
const be16 = (v) => { const b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, v, false); return b; };
const be64 = (v) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, BigInt(v), false); return b; };
const le32 = (v) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v, true); return b; };
const le16 = (v) => { const b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, v, true); return b; };
const le64 = (v) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, BigInt(v), true); return b; };
const pad = (bytes, n) => cat(bytes, new Uint8Array((n - (bytes.length % n)) % n));
const put = (buf, at, bytes) => { buf.set(bytes, at); };
const ok = async (ext, bytes) => { const r = await Core.open(ext, bytes); if (!r.ok) throw new Error(r.message); return r.result; };
const table = (res, title) => res.sections.find((s) => s.title === title);
const info = (res, label) => (res.info.find((i) => i[0] === label) || [])[1];

function isoRecord(name, lba, size, dir) {
    const n = enc(name);
    const len = 33 + n.length + (n.length % 2 === 0 ? 1 : 0);
    const rec = new Uint8Array(len);
    rec[0] = len;
    put(rec, 2, le32(lba)); put(rec, 10, le32(size));
    rec[18] = 124; rec[19] = 5; rec[20] = 17; rec[25] = dir ? 2 : 0; rec[32] = n.length;
    put(rec, 33, n);
    return rec;
}

function buildIso() {
    const img = new Uint8Array(2048 * 21);
    const pvd = 16 * 2048;
    img[pvd] = 1; put(img, pvd + 1, enc('CD001')); img[pvd + 6] = 1;
    put(img, pvd + 8, enc('TESTSYS'.padEnd(32)));
    put(img, pvd + 40, enc('MYDISC'.padEnd(32)));
    put(img, pvd + 80, le32(21)); put(img, pvd + 128, le16(2048));
    put(img, pvd + 813, enc('2024010203040500'));
    put(img, pvd + 156, isoRecord('\u0000', 18, 2048, true));
    img[17 * 2048] = 255; put(img, 17 * 2048 + 1, enc('CD001'));
    put(img, 18 * 2048, cat(isoRecord('\u0000', 18, 2048, true), isoRecord('\u0001', 18, 2048, true), isoRecord('HELLO.TXT;1', 20, 1500, false), isoRecord('DOCS', 19, 2048, true)));
    put(img, 19 * 2048, cat(isoRecord('\u0000', 19, 2048, true), isoRecord('\u0001', 18, 2048, true), isoRecord('A.TXT;1', 20, 10, false)));
    return img;
}

describe('iso and img', () => {
    it('reads volume info and the directory tree', async () => {
        const res = await ok('iso', buildIso());
        expect(info(res, 'Volume name')).toBe('MYDISC');
        expect(info(res, 'Created')).toBe('2024-01-02 03:04:05');
        const paths = table(res, 'Files and folders').rows.map((r) => r[0]);
        expect(paths).toEqual(['DOCS/', 'DOCS/A.TXT', 'HELLO.TXT']);
    });
    it('survives a directory loop and a truncated image', async () => {
        const looped = buildIso();
        put(looped, 19 * 2048, cat(isoRecord('SELF', 19, 2048, true)));
        expect((await ok('iso', looped)).sections[0].rows.length).toBeGreaterThan(0);
        const cut = buildIso().subarray(0, 18 * 2048 + 10);
        const r = await Core.open('iso', cut);
        expect(r.ok === false || r.result.notes.some((n) => /outside|cut|ends/.test(n))).toBe(true);
        expect((await Core.open('iso', new Uint8Array(100))).ok).toBe(false);
    });
    it('reads a FAT16 boot sector with a root directory and an MBR table', async () => {
        const img = new Uint8Array(512 * 40);
        put(img, 3, enc('MSDOS5.0')); put(img, 11, le16(512)); img[13] = 4; put(img, 14, le16(1)); img[16] = 2; put(img, 17, le16(16)); put(img, 19, le16(40)); put(img, 22, le16(2));
        put(img, 43, enc('MYVOLUME   ')); put(img, 54, enc('FAT16   ')); img[510] = 0x55; img[511] = 0xaa;
        put(img, 446 + 16 * 0 + 4, new Uint8Array([0x0e])); put(img, 446 + 8, le32(1)); put(img, 446 + 12, le32(39));
        const root = (1 + 2 * 2) * 512;
        put(img, root, enc('README  TXT')); img[root + 11] = 0x20; put(img, root + 28, le32(1234));
        const res = await ok('img', img);
        expect(info(res, 'Filesystem')).toBe('FAT16');
        expect(table(res, 'Root directory (short names)').rows[0]).toEqual(['README.TXT', 'File', '1.2 KB']);
        expect(table(res, 'MBR partitions').rows[0][2]).toContain('FAT16 (LBA)');
        expect((await Core.open('img', new Uint8Array(512))).ok).toBe(false);
    });
});

function rpmHeader(tags) {
    let data = new Uint8Array(0);
    const index = [];
    for (const t of tags) {
        index.push(cat(be32(t.tag), be32(t.type), be32(data.length), be32(t.count)));
        data = cat(data, t.data);
    }
    return cat(new Uint8Array([0x8e, 0xad, 0xe8, 1, 0, 0, 0, 0]), be32(tags.length), be32(data.length), ...index, data);
}
const strTag = (tag, s) => ({ tag, type: 6, count: 1, data: enc(s + '\0') });
const arrTag = (tag, list) => ({ tag, type: 8, count: list.length, data: enc(list.map((s) => s + '\0').join('')) });
const intTag = (tag, type, list, width) => ({ tag, type, count: list.length, data: cat(...list.map((v) => (width === 4 ? be32(v) : be16(v)))) });

describe('rpm', () => {
    const lead = new Uint8Array(96); lead.set([0xed, 0xab, 0xee, 0xdb, 3, 0]);
    const sig = pad(rpmHeader([strTag(1004, 'x')]), 8);
    const main = rpmHeader([strTag(1000, 'widget'), strTag(1001, '1.2'), strTag(1002, '3'), strTag(1022, 'x86_64'), strTag(1004, 'A widget'),
        arrTag(1118, ['/usr/bin/', '/etc/']), arrTag(1117, ['widget', 'widget.conf']), intTag(1116, 4, [0, 1], 4), intTag(1028, 4, [2048, 10], 4), intTag(1030, 3, [0o100755, 0o100644], 2),
        arrTag(1049, ['libc.so.6', 'bash']), arrTag(1050, ['', '4.0']), intTag(1048, 4, [0, 0x0c], 4), arrTag(1047, ['widget'])]);
    const file = cat(lead, sig, main);
    it('reads identity, files and dependencies', async () => {
        const res = await ok('rpm', file);
        expect(info(res, 'Name')).toBe('widget');
        expect(info(res, 'Version')).toBe('1.2-3');
        expect(table(res, 'Files').rows[0]).toEqual(['/usr/bin/widget', '2.0 KB', '0755']);
        expect(table(res, 'Requires').rows[1]).toEqual(['bash', '>= 4.0']);
    });
    it('rejects truncated and implausible headers', async () => {
        expect((await Core.open('rpm', file.subarray(0, 200))).ok).toBe(false);
        const bad = file.slice(); put(bad, 96 + 8, be32(0xffffff));
        expect((await Core.open('rpm', bad)).ok).toBe(false);
        expect((await Core.open('rpm', new Uint8Array(300))).ok).toBe(false);
    });
});

function tar(entries) {
    return cat(...entries.map(([name, data]) => {
        const head = new Uint8Array(512);
        put(head, 0, enc(name)); put(head, 124, enc(data.length.toString(8).padStart(11, '0') + '\0'));
        return cat(head, pad(data, 512));
    }), new Uint8Array(1024));
}

describe('gem', () => {
    const yaml = '--- !ruby/object:Gem::Specification\nname: rake\nversion: !ruby/object:Gem::Version\n  version: 13.0.6\nplatform: ruby\nauthors:\n- Hiroshi\n- Jim\nsummary: Make-like tool\nlicenses:\n- MIT\nexecutables:\n- rake\nfiles:\n- lib/rake.rb\n- README.md\ndependencies:\n- !ruby/object:Gem::Dependency\n  name: minitest\n  type: :development\n';
    const file = tar([['metadata.gz', gzipSync(Buffer.from(yaml))], ['data.tar.gz', new Uint8Array(20)]]);
    it('reads gemspec fields', async () => {
        const res = await ok('gem', file);
        expect(info(res, 'Name')).toBe('rake');
        expect(info(res, 'Version')).toBe('13.0.6');
        expect(info(res, 'Authors')).toBe('Hiroshi, Jim');
        expect(table(res, 'Files (from the gemspec)').rows.length).toBe(2);
        expect(table(res, 'Dependencies').rows[0]).toEqual(['minitest', 'development']);
    });
    it('rejects non tar data and bad gzip', async () => {
        expect((await Core.open('gem', new Uint8Array(2000).fill(65))).ok).toBe(false);
        expect((await Core.open('gem', tar([['metadata.gz', enc('not gzip at all')]]))).ok).toBe(false);
    });
});

function buildMsi(opts) {
    const o = opts || {};
    const strs = ['Property', 'ProductName', 'ProductVersion', 'Widget Setup', '1.2.3', 'Value'];
    const pool = cat(le32(1252), ...strs.map((s) => cat(le16(s.length), le16(1))));
    const dataBytes = enc(strs.join(''));
    const u16s = (list) => cat(...list.map(le16));
    const streams = [['䡀_StringPool', pool], ['䡀_StringData', dataBytes], ['䡀_Tables', u16s([1])],
        ['䡀_Columns', cat(u16s([1, 1]), u16s([0x8001, 0x8002]), u16s([1, 6]), u16s([0x2d02, 0x2d02]))], ['䡀Property', cat(u16s([2, 3]), u16s([4, 5]))]];
    if (o.noPool) streams.shift();
    const sectors = [];
    const dirEntries = [];
    const dirEntry = (name, type, start, size) => {
        const e = new Uint8Array(128);
        for (let i = 0; i < name.length; i++) { e[i * 2] = name.charCodeAt(i) & 255; e[i * 2 + 1] = name.charCodeAt(i) >> 8; }
        put(e, 64, le16(name.length * 2 + 2)); e[66] = type; put(e, 116, le32(start)); put(e, 120, le32(size));
        return e;
    };
    dirEntries.push(dirEntry('Root Entry', 5, 0xfffffffe, 0));
    const fat = [0xfffffffd, 2, 0xfffffffe];
    let next = 3;
    for (const [name, data] of streams) {
        const n = Math.max(1, Math.ceil(data.length / 512));
        dirEntries.push(dirEntry(name, 2, next, data.length));
        for (let i = 0; i < n; i++) fat.push(i === n - 1 ? 0xfffffffe : next + i + 1);
        sectors.push(pad(data, 512));
        next += n;
    }
    const header = new Uint8Array(512);
    put(header, 0, new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));
    put(header, 30, le16(9)); put(header, 32, le16(6)); put(header, 44, le32(1)); put(header, 48, le32(1)); put(header, 56, le32(0)); put(header, 60, le32(0xfffffffe)); put(header, 68, le32(0xfffffffe));
    header.fill(0xff, 76, 512); put(header, 76, le32(0));
    const fatSector = new Uint8Array(512).fill(0xff); fat.forEach((v, i) => put(fatSector, i * 4, le32(v)));
    return cat(header, fatSector, pad(cat(...dirEntries), 512), ...sectors);
}

describe('msi', () => {
    it('decodes the packed stream names', () => {
        expect(Msi.decodeName('䡀Property')).toBe('!Property');
    });
    it('reads the Property table and table list', async () => {
        const res = await ok('msi', buildMsi());
        expect(info(res, 'ProductName')).toBe('Widget Setup');
        expect(info(res, 'ProductVersion')).toBe('1.2.3');
        expect(table(res, 'Tables').rows[0]).toEqual(['Property', 'Property, Value']);
    });
    it('says so when the installer tables are missing and rejects other files', async () => {
        const res = await ok('msi', buildMsi({ noPool: true }));
        expect(res.notes[0]).toMatch(/no Windows Installer string pool/);
        expect((await Core.open('msi', new Uint8Array(600))).ok).toBe(false);
        expect(typeof (await Core.open('msi', buildMsi().subarray(0, 700))).ok).toBe('boolean');
    });
});

describe('dmg and snap', () => {
    it('reads the UDIF trailer and the partition list', async () => {
        const mish = cat(enc('mish'), new Uint8Array(4), be64(0), be64(2048), new Uint8Array(200));
        const b64 = Buffer.from(mish).toString('base64');
        const xml = '<plist><dict><key>resource-fork</key><dict><key>blkx</key><array><dict><key>Attributes</key><string>0x0050</string><key>Data</key><data>' + b64 + '</data><key>ID</key><string>0</string><key>Name</key><string>Apple_HFS (Apple_HFS : 3)</string></dict></array></dict></dict></plist>';
        const body = new Uint8Array(1000);
        const xmlBytes = enc(xml);
        const trailer = new Uint8Array(512);
        put(trailer, 0, enc('koly')); put(trailer, 4, be32(4)); put(trailer, 8, be32(512)); put(trailer, 24, be64(0)); put(trailer, 32, be64(1000));
        put(trailer, 216, be64(1000)); put(trailer, 224, be64(xmlBytes.length)); put(trailer, 492, be64(2048));
        const res = await ok('dmg', cat(body, xmlBytes, trailer.slice()));
        const bytes = cat(body, xmlBytes, trailer);
        expect(info((await ok('dmg', bytes)), 'Format')).toBe('UDIF version 4');
        expect(table(res, 'Partitions').rows[0]).toEqual(['0', 'Apple_HFS (Apple_HFS : 3)', '2048', '1.0 MB']);
        expect(res.notes.join(' ')).toMatch(/not listed/);
    });
    it('rejects files without a trailer', async () => {
        expect((await Core.open('dmg', new Uint8Array(4096))).ok).toBe(false);
    });
    it('reads the SquashFS superblock', async () => {
        const sb = new Uint8Array(96);
        put(sb, 0, enc('hsqs')); put(sb, 4, le32(42)); put(sb, 12, le32(131072)); put(sb, 20, le16(4)); put(sb, 28, le16(4)); put(sb, 40, le64(5000)); put(sb, 56, le64(0xffffffffffffffffn));
        const res = await ok('snap', sb);
        expect(info(res, 'Compression')).toBe('xz');
        expect(info(res, 'Inodes')).toBe('42');
        expect((await Core.open('snap', sb.subarray(0, 50))).ok).toBe(false);
    });
});

function asar(tree, content) {
    const json = enc(JSON.stringify(tree));
    const payload = cat(le32(json.length), json);
    const pickle = pad(cat(le32(payload.length), payload), 4);
    return cat(le32(4), le32(pickle.length), pickle, content);
}

describe('asar, pak and rdb', () => {
    it('lists asar entries and previews text', async () => {
        const text = '{"name":"app","version":"9.9.9"}';
        const file = asar({ files: { 'package.json': { size: text.length, offset: '0' }, src: { files: { 'a.bin': { size: 4, offset: String(text.length), unpacked: true } } } } }, enc(text));
        const res = await ok('asar', file);
        expect(table(res, 'Files').rows.map((r) => r[0])).toEqual(['package.json', 'src/a.bin']);
        expect(info(res, 'package.json version')).toBe('9.9.9');
        expect(res.previews[0].text).toBe(text);
        expect((await Core.open('asar', file.subarray(0, 30))).ok).toBe(false);
        expect((await Core.open('asar', cat(le32(4), le32(900000000), new Uint8Array(40)))).ok).toBe(false);
    });
    it('reads pak v5 and v4 tables and refuses a bad table', async () => {
        const v5 = cat(le32(5), new Uint8Array([1, 0, 0, 0]), le16(2), le16(0), le16(100), le32(30), le16(101), le32(36), le16(0), le32(43), enc('<html>'), enc('abcd'), enc('xyz'), enc('q'));
        const res = await ok('pak', v5);
        expect(table(res, 'Resources').rows).toEqual([['100', '30', '6 B', 'Markup or text'], ['101', '36', '7 B', 'Data']]);
        const v4 = cat(le32(4), le32(1), new Uint8Array([1]), le16(7), le32(21), le16(0), le32(24), enc('abc'));
        expect(table(await ok('pak', v4), 'Resources').rows[0][0]).toBe('7');
        expect((await Core.open('pak', cat(le32(5), new Uint8Array([1, 0, 0, 0]), le16(60000), le16(0)))).ok).toBe(false);
        expect((await Core.open('pak', cat(le32(9), new Uint8Array(20)))).ok).toBe(false);
    });
    const rdb = (...parts) => cat(enc('REDIS0009'), ...parts, new Uint8Array([0xff]), new Uint8Array(8));
    const s = (text) => cat(new Uint8Array([text.length]), enc(text));
    it('counts keys and types per database', async () => {
        const file = rdb(new Uint8Array([0xfa]), s('redis-ver'), s('7.2.0'), new Uint8Array([0xfe, 0]), new Uint8Array([0xfb, 3, 1]),
            new Uint8Array([0]), s('k1'), s('v1'), new Uint8Array([1]), s('lst'), new Uint8Array([2]), s('a'), s('b'), new Uint8Array([0xfc]), new Uint8Array(8), new Uint8Array([4]), s('h'), new Uint8Array([1]), s('f'), new Uint8Array([0xc0, 5]));
        const res = await ok('rdb', file);
        expect(info(res, 'redis-ver')).toBe('7.2.0');
        expect(info(res, 'Keys read')).toBe('3');
        expect(table(res, 'Databases').rows[0]).toEqual(['0', '3', '1']);
        expect(table(res, 'Key types').rows.map((r) => r[1]).sort()).toEqual(['hash', 'list', 'string']);
    });
    it('reports truncation and unsupported values honestly', async () => {
        const cut = enc('REDIS0009').length ? cat(enc('REDIS0009'), new Uint8Array([0, 5]), enc('ab')) : null;
        const res = await ok('rdb', cut);
        expect(res.notes[0]).toMatch(/Reading stopped/);
        const stream = await ok('rdb', cat(enc('REDIS0009'), new Uint8Array([15]), s('st'), new Uint8Array(4)));
        expect(stream.notes[0]).toMatch(/streams and modules are not decoded/);
        expect((await Core.open('rdb', enc('NOTREDIS00'))).ok).toBe(false);
    });
});

function bplist(root) {
    const objs = [];
    const add = (v) => {
        const idx = objs.length; objs.push(null);
        if (typeof v === 'string') objs[idx] = v.length < 15 ? cat(new Uint8Array([0x50 | v.length]), enc(v)) : cat(new Uint8Array([0x5f, 0x10, v.length]), enc(v));
        else if (v && v.uid !== undefined) objs[idx] = new Uint8Array([0x80, v.uid]);
        else if (Array.isArray(v)) { const refs = v.map(add); objs[idx] = cat(new Uint8Array([0xa0 | v.length]), new Uint8Array(refs)); } else {
            const keys = Object.keys(v).map(add); const vals = Object.keys(v).map((k) => add(v[k]));
            objs[idx] = cat(new Uint8Array([0xd0 | keys.length]), new Uint8Array(keys), new Uint8Array(vals));
        }
        return idx;
    };
    add(root);
    let at = 8; const offsets = [];
    objs.forEach((o) => { offsets.push(at); at += o.length; });
    const trailer = new Uint8Array(32); trailer[6] = 1; trailer[7] = 1; put(trailer, 8, be64(objs.length)); put(trailer, 16, be64(0)); put(trailer, 24, be64(at));
    return cat(enc('bplist00'), ...objs, new Uint8Array(offsets), trailer);
}

describe('pkg, nib and scpt', () => {
    it('lists the xar table of contents', async () => {
        const xml = '<?xml version="1.0"?><xar><toc><creation-time>2024-05-01T00:00:00</creation-time><file id="1"><name>Payload</name><type>file</type><data><size>2048</size></data></file><file id="2"><name>Scripts</name><type>directory</type><file id="3"><name>run.sh</name><type>file</type><data><size>12</size></data></file></file></toc></xar>';
        const toc = deflateSync(Buffer.from(xml));
        const head = cat(enc('xar!'), be16(28), be16(1), be64(toc.length), be64(xml.length), be32(1));
        const res = await ok('pkg', cat(head, toc));
        expect(table(res, 'Contents').rows).toEqual([['Payload', 'file', '2.0 KB'], ['Scripts', 'Folder', ''], ['Scripts/run.sh', 'file', '12 B']]);
        expect(info(res, 'Checksum')).toBe('SHA-1');
        expect((await Core.open('pkg', cat(head, toc.subarray(0, 5)))).ok).toBe(false);
        expect((await Core.open('pkg', new Uint8Array(30))).ok).toBe(false);
    });
    it('summarises an NSKeyedArchiver nib', async () => {
        const file = bplist({ $archiver: 'NSKeyedArchiver', $objects: ['$null', { $class: { uid: 3 } }, 'Hello label', { $classname: 'UILabel' }] });
        const res = await ok('nib', file);
        expect(table(res, 'Object classes').rows).toEqual([['UILabel', '1']]);
        expect(table(res, 'Strings').rows.map((r) => r[0])).toContain('Hello label');
        const broken = file.slice(); broken[broken.length - 8] = 255;
        expect((await Core.open('nib', broken)).ok).toBe(false);
        expect((await Core.open('nib', enc('plain text, not a nib'))).ok).toBe(false);
    });
    it('reads a NIBArchive header and recovers script strings', async () => {
        const nib = cat(enc('NIBArchive'), le32(1), le32(9), le32(5), le32(50), le32(2), le32(60), le32(3), le32(70), le32(1), le32(80), enc('UIButton'));
        expect(info(await ok('nib', nib), 'Objects')).toBe('5');
        const scpt = cat(enc('FasdUAS 1.101.10'), new Uint8Array([0, 1, 2]), Uint8Array.from(Buffer.from('Hello world', 'utf16le').reverse().reverse()), enc('\0\0display dialog'));
        const res = await ok('scpt', scpt);
        expect(info(res, 'Type')).toMatch(/Compiled AppleScript/);
        const texts = table(res, 'Recoverable strings').rows.map((r) => r[0]);
        expect(texts.some((t) => t.includes('Hello world'))).toBe(true);
        expect(texts.some((t) => t.includes('display dialog'))).toBe(true);
    });
    it('refuses files over the size limit', async () => {
        const fake = { length: 600 * 1024 * 1024 };
        expect((await Core.open('iso', fake)).ok).toBe(false);
        expect((await Core.open('xyz', new Uint8Array(4))).ok).toBe(false);
    });
});

describe('package viewer registration', () => {
    it('claims .msi files that sniff as an OLE compound file', () => {
        const View = require('../src/webview/engines/packages/pkgView.js');
        const entries = [];
        View.registerWith({ register: (entry) => entries.push(entry) }, () => ({ UVPkgCore: Core }));
        expect(entries).toHaveLength(1);
        expect(entries[0].claims).toEqual({ extensions: ['msi'], overKinds: ['ole'] });
    });
});
