import { describe, expect, it, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { gzipSync, deflateSync, deflateRawSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPublicKey, generateKeyPairSync } from 'node:crypto';

const require_ = createRequire(import.meta.url);
const JSZip = require_('../../src/webview/libs/jszip.min.js');
const fflate = require_('../../src/webview/libs/fflate.min.js');
const fzstd = require_('../../src/webview/libs/fzstd.js');
globalThis.JSZip = JSZip;
const Archive = require_('../../src/webview/engines/convert/packArchive.js');
const Tar = require_('../../src/webview/engines/convert/packTar.js');
const Text = require_('../../src/webview/engines/convert/packText.js');
const Logs = require_('../../src/webview/engines/convert/packLogs.js');
const P = require_('../../src/webview/engines/convert/packConvert.js');

const enc = (s) => new TextEncoder().encode(s);
const dec = (b) => new TextDecoder().decode(b);
const tmp = () => mkdtempSync(join(tmpdir(), 'uvpack-'));
const fixture = (name) => new Uint8Array(readFileSync(join(__dirname, '../fixtures/archives', name)));

beforeAll(() => { Archive.configure({ JSZip, fflate, fzstd }); });

async function zipOf(files) {
    const zip = new JSZip();
    for (const [name, data] of Object.entries(files)) zip.file(name, data, { createFolders: false });
    return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
async function namesIn(bytes) {
    const zip = await JSZip.loadAsync(bytes);
    return Object.keys(zip.files).sort();
}

describe('what is offered', () => {
    it('offers repack targets that skip the source format', () => {
        expect(P.targetsFor('zip').map((t) => t.format)).toEqual(expect.arrayContaining(['tar', 'tgz', 'base64', 'hexdump']));
        expect(P.targetsFor('zip').map((t) => t.format)).not.toContain('zip');
        expect(P.targetsFor('tgz').map((t) => t.format)).not.toContain('tgz');
        expect(P.targetsFor('xz').map((t) => t.format)).toEqual(expect.arrayContaining(['decompress', 'zip']));
        expect(P.targetsFor('lzma').map((t) => t.format)).toContain('decompress');
        expect(P.targetsFor('txt').length).toBeGreaterThan(14);
        expect(P.targetsFor('hex').map((t) => t.format)).toContain('hex-binary');
        expect(P.targetsFor('bin').map((t) => t.format)).toEqual(expect.arrayContaining(['to-ihex', 'gz']));
        expect(P.targetsFor('har').map((t) => t.format)).toEqual(expect.arrayContaining(['har-csv', 'har-json', 'base64']));
    });
    it('never offers the byte encodings for secret key files', () => {
        for (const ext of ['key', 'p12', 'pfx', 'ppk']) expect(P.targetsFor(ext).map((t) => t.format)).not.toContain('base64');
    });
    it('rejects a format that is not offered', async () => {
        const r = await P.convert('png', 'tgz', enc('x'));
        expect(r.ok).toBe(false);
    });
});

describe('archive repack', () => {
    it('zip to tar to zip keeps names and bytes', async () => {
        const src = await zipOf({ 'a.txt': 'alpha', 'dir/b.bin': Uint8Array.from([0, 1, 2, 255]), 'dir/sub/c.txt': 'gamma' });
        const tar = await P.convert('zip', 'tar', src);
        expect(tar.ok).toBe(true);
        expect(tar.ext).toBe('tar');
        const back = await P.convert('tar', 'zip', tar.data);
        expect(back.ok).toBe(true);
        const zip = await JSZip.loadAsync(back.data);
        expect(await zip.file('a.txt').async('string')).toBe('alpha');
        expect(Array.from(await zip.file('dir/b.bin').async('uint8array'))).toEqual([0, 1, 2, 255]);
        expect(await zip.file('dir/sub/c.txt').async('string')).toBe('gamma');
    });

    it('the tar and tgz output is read by the system tar', async () => {
        const long = 'deep/' + 'x'.repeat(120) + '/file-é.txt';
        const src = await zipOf({ 'a.txt': 'alpha', [long]: 'long' });
        const dir = tmp();
        const tar = await P.convert('zip', 'tar', src);
        writeFileSync(join(dir, 'o.tar'), tar.data);
        const listing = execFileSync('tar', ['-tf', join(dir, 'o.tar')]).toString().trim().split(/\r?\n/);
        expect(listing).toContain('a.txt');
        // The Windows console code page garbles non-ASCII names in the listing, so only check the accented name elsewhere.
        if (process.platform !== 'win32') expect(listing.map((l) => l.normalize('NFC'))).toContain(long.normalize('NFC'));
        const tgz = await P.convert('zip', 'tgz', src);
        expect(tgz.ext).toBe('tgz');
        writeFileSync(join(dir, 'o.tgz'), tgz.data);
        expect(execFileSync('tar', ['-tzf', join(dir, 'o.tgz')]).toString()).toContain('a.txt');
        const out = join(dir, 'x');
        mkdirSync(out);
        execFileSync('tar', ['-xzf', join(dir, 'o.tgz'), '-C', out]);
        expect(readFileSync(join(out, 'a.txt'), 'utf8')).toBe('alpha');
    });

    it('reads a tar made by the system tar and drops its symlink with a warning', async () => {
        const dir = tmp();
        mkdirSync(join(dir, 'src', 'sub'), { recursive: true });
        writeFileSync(join(dir, 'src', 'sub', 'f.txt'), 'file');
        symlinkSync('/etc/passwd', join(dir, 'src', 'link'));
        execFileSync('tar', ['-cf', join(dir, 's.tar'), '-C', join(dir, 'src'), '.']);
        const r = await P.convert('tar', 'zip', new Uint8Array(readFileSync(join(dir, 's.tar'))));
        expect(r.ok).toBe(true);
        expect(await namesIn(r.data)).toContain('sub/f.txt');
        expect(await namesIn(r.data)).not.toContain('link');
        expect(r.warnings.join(' ')).toMatch(/link/);
    });

    it('drops zip-slip, absolute, drive letter and control character names', async () => {
        const entries = [
            { name: '../evil.txt', data: enc('x') }, { name: 'a/../../evil2.txt', data: enc('x') }, { name: '/abs.txt', data: enc('x') },
            { name: 'C:\\win.txt', data: enc('x') }, { name: 'bad\u0001name.txt', data: enc('x') }, { name: 'bad\u202ename.txt', data: enc('x') },
            { name: 'ok/./fine.txt', data: enc('fine') }, { name: 'ok/fine.txt', data: enc('dup') },
        ];
        const hostile = Tar.write(entries);
        const hostileTgz = new Uint8Array(gzipSync(Buffer.from(hostile)));
        for (const [ext, target] of [['tar', 'zip'], ['tar', 'tgz'], ['tgz', 'tar']]) {
            const r = await P.convert(ext, target, ext === 'tar' ? hostile : hostileTgz);
            expect(r.ok, ext + target).toBe(true);
            const list = target === 'zip' ? await namesIn(r.data) : Tar.read(target === 'tar' ? r.data : await Archive.gunzip(r.data, 1e7), { maxEntries: 100, maxTotalBytes: 1e7 }).entries.map((e) => e.name);
            expect(list, target).toEqual(['ok/fine.txt']);
            const text = r.warnings.join(' ');
            expect(text).toMatch(/\.\./);
            expect(text).toMatch(/absolute/);
            expect(text).toMatch(/control characters/);
            expect(text).toMatch(/repeated an earlier name/);
        }
    });

    it('cleanName covers the rules directly', () => {
        expect(Archive.cleanName('./a//b/', 1024).name).toBe('a/b/');
        expect(Archive.cleanName('a\\b.txt', 1024).name).toBe('a/b.txt');
        expect(Archive.cleanName('..', 1024).name).toBeNull();
        expect(Archive.cleanName('x/..', 1024).name).toBeNull();
        expect(Archive.cleanName('a'.repeat(30), 10).name).toBeNull();
        expect(Archive.cleanName('', 10).name).toBeNull();
    });

    it('refuses an archive that expands past the cap and one with too many entries', async () => {
        const big = await zipOf({ 'zeros.bin': new Uint8Array(3 * 1024 * 1024) });
        expect(big.length).toBeLessThan(20000);
        const r = await P.convert('zip', 'tar', big, { limits: { maxTotalBytes: 1024 * 1024 } });
        expect(r.ok).toBe(false);
        expect(r.error.message).toMatch(/too big|expands/);
        const many = await zipOf({ a: '1', b: '2', c: '3', d: '4', e: '5' });
        const r2 = await P.convert('zip', 'tar', many, { limits: { maxEntries: 3 } });
        expect(r2.ok).toBe(false);
        expect(r2.error.message).toMatch(/more than 3 entries/);
    });

    it('refuses a tar bomb and a gzip bomb by size, not by trusting headers', async () => {
        const bombTar = Tar.write([{ name: 'z.bin', data: new Uint8Array(3 * 1024 * 1024) }]);
        const r = await P.convert('tar', 'zip', bombTar, { limits: { maxTotalBytes: 1024 * 1024 } });
        expect(r.ok).toBe(false);
        const gz = new Uint8Array(gzipSync(Buffer.alloc(8 * 1024 * 1024)));
        const r2 = await P.convert('gz', 'decompress', gz, { limits: { maxTotalBytes: 1024 * 1024 } });
        expect(r2.ok).toBe(false);
        expect(r2.error.message).toMatch(/expands to more than 1 MB/);
    });

    it('refuses the zstd bomb fixture at a small cap', async () => {
        const r = await P.convert('zst', 'decompress', fixture('bomb.zst'), { limits: { maxTotalBytes: 1024 * 1024 } });
        expect(r.ok).toBe(false);
        expect(r.error.message).toMatch(/more than 1 MB/);
    });

    it('survives truncated, garbage, empty and wrong-type input', async () => {
        const src = await zipOf({ 'a.txt': 'alpha'.repeat(100) });
        const tar = Tar.write([{ name: 'a.txt', data: enc('alpha'.repeat(100)) }]);
        const gz = new Uint8Array(gzipSync(Buffer.from(tar)));
        const cases = [
            ['zip', src.subarray(0, 30)], ['tar', tar.subarray(0, 700)], ['gz', gz.subarray(0, gz.length - 20)],
            ['zip', enc('this is not an archive at all')], ['tar', new Uint8Array(0)], ['zip', Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 1, 2, 3])],
            ['tar', (() => { const t = tar.slice(); t[10] ^= 0x55; return t; })()],
        ];
        for (const [ext, bytes] of cases) {
            const r = await P.convert(ext, ext === 'gz' ? 'zip' : 'tar', bytes);
            expect(r.ok, ext + bytes.length).toBe(false);
            expect(typeof r.error.message).toBe('string');
        }
    });

    it('reads tgz and a gzip of a tar, and says plainly when a gzip holds one file', async () => {
        const tar = Tar.write([{ name: 'a.txt', data: enc('alpha') }, { name: 'd/', dir: true }]);
        const tgz = new Uint8Array(gzipSync(Buffer.from(tar)));
        const r = await P.convert('tgz', 'zip', tgz);
        expect(r.ok).toBe(true);
        expect(await namesIn(r.data)).toEqual(['a.txt', 'd/']);
        const one = new Uint8Array(gzipSync(Buffer.from('hello')));
        const r2 = await P.convert('gz', 'zip', one);
        expect(r2.ok).toBe(false);
        expect(r2.error.message).toMatch(/single compressed file/);
    });
});

describe('single-file compressors', () => {
    it('gz, zlib and raw deflate decompress; gz compress round trips', async () => {
        const text = enc('The quick brown fox. '.repeat(50));
        const d1 = await P.convert('gz', 'decompress', new Uint8Array(gzipSync(Buffer.from(text))));
        expect(dec(d1.data)).toBe(dec(text));
        expect(d1.ext).toBe('bin');
        const d2 = await P.convert('deflate', 'decompress', new Uint8Array(deflateSync(Buffer.from(text))));
        expect(dec(d2.data)).toBe(dec(text));
        const d3 = await P.convert('deflate', 'decompress', new Uint8Array(deflateRawSync(Buffer.from(text))));
        expect(dec(d3.data)).toBe(dec(text));
        const packed = await P.convert('bin', 'gz', text);
        expect(packed.ext).toBe('gz');
        expect(dec(new Uint8Array(require_('node:zlib').gunzipSync(Buffer.from(packed.data))))).toBe(dec(text));
        const again = await P.convert('gz', 'decompress', packed.data);
        expect(dec(again.data)).toBe(dec(text));
    });

    it('decompresses a zstd file', async () => {
        const r = await P.convert('zst', 'decompress', fixture('single.txt.zst'));
        expect(r.ok).toBe(true);
        expect(dec(r.data).length).toBeGreaterThan(0);
    });

    it('rejects damaged compressed data', async () => {
        const gz = new Uint8Array(gzipSync(Buffer.from('hello world hello world')));
        gz[gz.length - 9] ^= 0xff;
        gz[12] ^= 0xff;
        const r = await P.convert('gz', 'decompress', gz.subarray(0, 14));
        expect(r.ok).toBe(false);
        const r2 = await P.convert('deflate', 'decompress', enc('not deflate data!!'));
        expect(r2.ok).toBe(false);
    });
});

describe('archives read through the backend (7z, rar, cab, xz, bzip2)', () => {
    const makeBackend = (raw, files, flags) => () => ({
        async open() { return { entries: raw, encrypted: !!(flags && flags.encrypted) }; },
        async read(path) { return files[path]; },
        close() { if (flags) flags.closed = true; },
    });
    const sevenZ = Uint8Array.from([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c, 0, 4, 0, 0, 0, 0]);

    it('repacks, drops links, devices and unsafe names, and closes the backend', async () => {
        const flags = {};
        Archive.configure({ openBackend: makeBackend([
            { path: 'ok/a.txt', type: 'FILE', size: 3 }, { path: 'ok', type: 'DIR', size: 0 }, { path: 'lnk', type: 'SYMBOLIC_LINK', size: 0 },
            { path: 'dev', type: 'CHARACTER_DEVICE', size: 0 }, { path: '../up.txt', type: 'FILE', size: 1 },
        ], { 'ok/a.txt': enc('abc'), '../up.txt': enc('x') }, flags) });
        const r = await P.convert('7z', 'zip', sevenZ);
        expect(r.ok).toBe(true);
        expect(await namesIn(r.data)).toEqual(['ok/', 'ok/a.txt']);
        expect(r.warnings.join(' ')).toMatch(/link/);
        expect(r.warnings.join(' ')).toMatch(/device/);
        expect(flags.closed).toBe(true);
    });

    it('refuses encrypted archives and oversized lists, and treats a lone "data" item as a single file', async () => {
        Archive.configure({ openBackend: makeBackend([{ path: 'a', type: 'FILE', size: 1 }], { a: enc('x') }, { encrypted: true }) });
        const r = await P.convert('7z', 'tar', sevenZ);
        expect(r.error.message).toMatch(/encrypted/);
        Archive.configure({ openBackend: makeBackend([{ path: 'a', type: 'FILE', size: 1e9 }], {}) });
        const r2 = await P.convert('7z', 'tar', sevenZ);
        expect(r2.error.message).toMatch(/too big/);
        const xz = Uint8Array.from([0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00, 0, 0]);
        Archive.configure({ openBackend: makeBackend([{ path: 'data', type: 'FILE', size: 5 }], { data: enc('hello') }) });
        const r3 = await P.convert('xz', 'decompress', xz);
        expect(dec(r3.data)).toBe('hello');
        Archive.configure({ openBackend: () => { throw new Archive.PackError('7-Zip, RAR, CAB, xz and bzip2 files cannot be read in this editor.', 'unsupported'); } });
        const r4 = await P.convert('xz', 'decompress', xz);
        expect(r4.ok).toBe(false);
        Archive.configure({ openBackend: undefined });
    });
});

describe('text encodings and line endings', () => {
    it('converts between encodings with LF or CRLF and keeps the text', () => {
        const src = enc('héllo\r\nwörld\nthird\r');
        const utf16 = Text.convertText(src, { encoding: 'utf16le', eol: 'crlf' });
        expect(Array.from(utf16.data.subarray(0, 2))).toEqual([0xff, 0xfe]);
        const back = Text.convertText(utf16.data, { encoding: 'utf8', eol: 'lf' });
        expect(dec(back.data)).toBe('héllo\nwörld\nthird\n');
        const be = Text.convertText(src, { encoding: 'utf16be', eol: 'lf' });
        expect(Array.from(be.data.subarray(0, 2))).toEqual([0xfe, 0xff]);
        const withBom = Text.convertText(be.data, { encoding: 'utf8bom', eol: 'crlf' }).data;
        expect(Array.from(withBom.subarray(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
        expect(dec(withBom)).toBe('héllo\r\nwörld\r\nthird\r\n');
    });
    it('counts lossy characters for Latin-1 and Windows-1252', () => {
        const src = enc('café € 日本 😀');
        const latin = Text.convertText(src, { encoding: 'latin1', eol: 'lf' });
        expect(latin.warnings.join(' ')).toMatch(/4 character\(s\) cannot be stored/);
        expect(dec(latin.data.map((b) => (b > 127 ? 0x78 : b)))).toBe('cafx ? ?? ?');
        const win = Text.convertText(src, { encoding: 'cp1252', eol: 'lf' });
        expect(win.warnings.join(' ')).toMatch(/3 character\(s\)/);
        expect(win.data[5]).toBe(0x80);
        const clean = Text.convertText(enc('plain'), { encoding: 'latin1', eol: 'lf' });
        expect(clean.warnings.join(' ')).not.toMatch(/cannot be stored/);
    });
    it('detects Windows-1252 sources and refuses binary', () => {
        const r = Text.convertText(Uint8Array.from([0x63, 0x61, 0x66, 0xe9]), { encoding: 'utf8', eol: 'lf' });
        expect(dec(r.data)).toBe('café');
        expect(r.warnings.join(' ')).toMatch(/not valid UTF-8/);
        expect(() => Text.convertText(Uint8Array.from([0, 1, 2, 3, 0, 0, 0, 1, 2, 0, 0, 0, 5, 6, 0, 0]), { encoding: 'utf8', eol: 'lf' })).toThrow(/binary/);
        expect(() => Text.convertText(new Uint8Array(0), { encoding: 'utf8', eol: 'lf' })).toThrow(/empty/);
    });
    it('keeps a known extension and says when it falls back to .txt', async () => {
        const csvOut = await P.convert('csv', 'text-utf8bom-crlf', enc('a,b\n1,2\n'));
        expect(csvOut.ext).toBe('csv');
        const pyOut = await P.convert('py', 'text-utf8-lf', enc('print(1)\r\n'));
        expect(pyOut.ext).toBe('txt');
        expect(pyOut.warnings.join(' ')).toMatch(/rename the result to \.py/);
    });
});

describe('base64, hex dump, Intel HEX and S-record', () => {
    const sample = Uint8Array.from({ length: 1000 }, (_, i) => (i * 37 + 11) & 0xff);
    it('base64 round trips with and without wrapping', () => {
        for (const wrap of [0, 76, 64]) {
            const text = dec(Text.toBase64(sample, wrap).data);
            expect(text.endsWith('\n')).toBe(true);
            if (wrap) expect(text.trim().split('\n').every((l) => l.length <= wrap)).toBe(true);
            expect(Array.from(Text.fromBase64(enc(text)).data)).toEqual(Array.from(sample));
        }
        expect(dec(Text.toBase64(enc('Man'), 0).data).trim()).toBe(Buffer.from('Man').toString('base64'));
        for (const n of [1, 2, 3, 4, 5]) expect(dec(Text.toBase64(sample.subarray(0, n), 0).data).trim()).toBe(Buffer.from(sample.subarray(0, n)).toString('base64'));
    });
    it('base64 decoding accepts data URIs, URL-safe text and missing padding and refuses junk', () => {
        const std = Buffer.from(Uint8Array.from([0xfb, 0xff, 0xfe, 1])).toString('base64');
        expect(Array.from(Text.fromBase64(enc('data:application/octet-stream;base64,' + std)).data)).toEqual([0xfb, 0xff, 0xfe, 1]);
        expect(Array.from(Text.fromBase64(enc('-__-' + 'AQ')).data.subarray(0, 3))).toEqual([0xfb, 0xff, 0xfe]);
        expect(dec(Text.fromBase64(enc('TWFu\nTWE')).data)).toBe('ManMa');
        expect(() => Text.fromBase64(enc('TW Fu$'))).toThrow(/not valid base64/);
        expect(() => Text.fromBase64(enc('TWFuT'))).toThrow(/cut short/);
        expect(() => Text.fromBase64(enc('TQ==TQ=='))).toThrow(/not valid base64/);
        expect(() => Text.fromBase64(enc('   \n'))).toThrow(/no base64/);
    });
    it('hex dump round trips, matches xxd and reads plain hex', () => {
        const dump = dec(Text.toHexDump(sample).data);
        expect(Array.from(Text.fromHexDump(enc(dump)).data)).toEqual(Array.from(sample));
        const dir = tmp();
        writeFileSync(join(dir, 'f.bin'), sample);
        expect(dump).toBe(execFileSync('xxd', [join(dir, 'f.bin')]).toString());
        expect(Array.from(Text.fromHexDump(enc('de ad be\nef')).data)).toEqual([0xde, 0xad, 0xbe, 0xef]);
        expect(Array.from(Text.fromHexDump(enc('00000004: ff\n')).data)).toEqual([0, 0, 0, 0, 0xff]);
        expect(() => Text.fromHexDump(enc('00000002: aa\n00000000: bb\n'))).toThrow(/backwards/);
        expect(() => Text.fromHexDump(enc('zz'))).toThrow(/hex digits/);
        expect(() => Text.fromHexDump(enc('00ffffffff: aa'))).toThrow(/limit/);
    });
    it('Intel HEX round trips across a 64 KB boundary and rejects bad records', () => {
        const big = Uint8Array.from({ length: 70000 }, (_, i) => (i * 7) & 0xff);
        const hex = Text.binaryToIntelHex(big);
        const text = dec(hex.data);
        expect(text).toMatch(/:020000040001F9/);
        expect(text.trimEnd().endsWith(':00000001FF')).toBe(true);
        expect(Array.from(Text.intelHexToBinary(hex.data).data)).toEqual(Array.from(big));
        const lines = text.split('\r\n');
        lines[2] = lines[2].slice(0, -2) + (lines[2].endsWith('00') ? '01' : '00');
        expect(() => Text.intelHexToBinary(enc(lines.join('\r\n')))).toThrow(/wrong checksum/);
        expect(() => Text.intelHexToBinary(enc('hello'))).toThrow(/colon/);
        expect(() => Text.intelHexToBinary(enc(':10000000'))).toThrow(/not a valid/);
        const far = ':02000004FFFF' + ((256 - ((2 + 4 + 0xff + 0xff) & 0xff)) & 0xff).toString(16).toUpperCase().padStart(2, '0');
        const farData = ':01FFFF00AA' + ((256 - ((1 + 0xff + 0xff + 0 + 0xaa) & 0xff)) & 0xff).toString(16).toUpperCase().padStart(2, '0');
        const lowData = ':0100000011EE';
        expect(() => Text.intelHexToBinary(enc([lowData, far, farData, ':00000001FF'].join('\n')))).toThrow(/limit/);
    });
    it('S-record is read, with gaps filled and checksums verified', () => {
        const rec = (type, address, data, width) => {
            const body = [width + data.length + 1];
            for (let i = width - 1; i >= 0; i--) body.push((address >> (i * 8)) & 0xff);
            body.push(...data);
            const sum = body.reduce((a, v) => (a + v) & 0xff, 0);
            body.push((~sum) & 0xff);
            return 'S' + type + body.map((v) => v.toString(16).toUpperCase().padStart(2, '0')).join('');
        };
        const text = [rec(0, 0, [0x68, 0x69], 2), rec(1, 0x100, [1, 2, 3], 2), rec(2, 0x108, [9, 9], 3), rec(3, 0x10a, [7], 4), rec(9, 0, [], 2)].join('\r\n');
        const r = Text.srecToBinary(enc(text));
        expect(Array.from(r.data)).toEqual([1, 2, 3, 255, 255, 255, 255, 255, 9, 9, 7]);
        expect(r.warnings.join(' ')).toMatch(/Gaps/);
        expect(r.warnings.join(' ')).toMatch(/starts at address 0x100/);
        const broken = text.replace(/^(S106010001020)3../m, '$1300');
        expect(() => Text.srecToBinary(enc(broken))).toThrow();
        expect(() => Text.srecToBinary(enc('S2xx'))).toThrow();
    });
    it('the hex extension routes Intel HEX and xxd text to bytes', async () => {
        const ihex = Text.binaryToIntelHex(enc('firmware!')).data;
        expect(dec((await P.convert('hex', 'hex-binary', ihex)).data)).toBe('firmware!');
        expect(dec((await P.convert('hex', 'hex-binary', Text.toHexDump(enc('plain dump')).data)).data)).toBe('plain dump');
        expect((await P.convert('bin', 'to-ihex', enc('abc'))).ext).toBe('hex');
    });
    it('refuses to copy a private key into base64 or hex text', async () => {
        const pem = enc('-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----\n');
        for (const f of ['base64', 'base64-wrapped', 'hexdump']) {
            const r = await P.convert('bin', f, pem);
            expect(r.ok).toBe(false);
            expect(r.error.message).toMatch(/private key/);
        }
        expect((await P.convert('bin', 'base64', enc('public data'))).ok).toBe(true);
    });
});

describe('keys, bundles and tokens', () => {
    it('OpenSSH public keys convert to PEM exactly as ssh-keygen does, and back', async () => {
        const dir = tmp();
        for (const [type, extra] of [['rsa', ['-b', '2048']], ['ed25519', []], ['ecdsa', ['-b', '256']], ['ecdsa', ['-b', '384']]]) {
            const base = join(dir, type + (extra[1] || ''));
            execFileSync('ssh-keygen', ['-q', '-t', type, ...extra, '-N', '', '-C', 'me@host', '-f', base]);
            const pub = new Uint8Array(readFileSync(base + '.pub'));
            const r = await P.convert('pub', 'ssh-to-pem', pub);
            expect(r.ok, type).toBe(true);
            if (type === 'rsa') expect(dec(r.data), type).toBe(execFileSync('ssh-keygen', ['-e', '-m', 'PKCS8', '-f', base + '.pub']).toString().replace(/\r\n/g, '\n'));
            const node = createPublicKey(dec(r.data));
            expect(node.asymmetricKeyType, type).toBe(type === 'ecdsa' ? 'ec' : type);
            if (type === 'ecdsa') expect(node.asymmetricKeyDetails.namedCurve).toBe(extra[1] === '256' ? 'prime256v1' : 'secp384r1');
            expect(r.warnings.join(' ')).toMatch(/comment/);
            const back = await P.convert('pem', 'pem-to-ssh', r.data);
            expect(back.ok, type).toBe(true);
            expect(dec(back.data).trim(), type).toBe(dec(pub).trim().split(' ').slice(0, 2).join(' '));
        }
    });
    it('a PEM public key from Node converts to OpenSSH and Node accepts the PEM', async () => {
        const { publicKey } = generateKeyPairSync('ed25519');
        const pem = publicKey.export({ type: 'spki', format: 'pem' });
        const ssh = await P.convert('pem', 'pem-to-ssh', enc(pem));
        expect(dec(ssh.data)).toMatch(/^ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI/);
        const again = await P.convert('pub', 'ssh-to-pem', ssh.data);
        expect(createPublicKey(dec(again.data)).asymmetricKeyType).toBe('ed25519');
    });
    it('rejects bad OpenSSH keys and refuses private keys', async () => {
        for (const bad of ['', 'hello world', 'ssh-rsa AAAA', 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIA', 'ssh-rsa AAAA\nssh-rsa AAAA']) {
            const r = await P.convert('pub', 'ssh-to-pem', enc(bad));
            expect(r.ok, bad).toBe(false);
        }
        const priv = '-----BEGIN OPENSSH PRIVATE KEY-----\nAAAA\n-----END OPENSSH PRIVATE KEY-----\n';
        expect((await P.convert('pub', 'ssh-to-pem', enc(priv))).error.message).toMatch(/private key/);
        expect((await P.convert('pem', 'split-certs', enc(priv))).error.message).toMatch(/private key/);
    });
    it('splits a certificate bundle into one PEM per certificate and refuses a bundle with a private key', async () => {
        const dir = tmp();
        const certs = [];
        for (const n of ['one', 'two']) {
            execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-keyout', join(dir, n + '.key'), '-out', join(dir, n + '.pem'), '-subj', '/CN=' + n, '-days', '5'], { stdio: 'ignore' });
            certs.push(readFileSync(join(dir, n + '.pem'), 'utf8').replace(/\r\n/g, '\n'));
        }
        const bundle = enc('# comment\n' + certs[0] + '\n' + '-----BEGIN PUBLIC KEY-----\nAAAA\n-----END PUBLIC KEY-----\n' + certs[1]);
        const r = await P.convert('pem', 'split-certs', bundle);
        expect(r.ok).toBe(true);
        expect(r.ext).toBe('zip');
        const zip = await JSZip.loadAsync(r.data);
        expect(Object.keys(zip.files).sort()).toEqual(['certificate-01.pem', 'certificate-02.pem']);
        expect(await zip.file('certificate-01.pem').async('string')).toBe(certs[0]);
        expect(await zip.file('certificate-02.pem').async('string')).toBe(certs[1]);
        expect(r.warnings.join(' ')).toMatch(/1 block/);
        const withKey = enc(certs[0] + readFileSync(join(dir, 'one.key'), 'utf8').replace(/\r\n/g, '\n'));
        expect((await P.convert('pem', 'split-certs', withKey)).error.message).toMatch(/private key/);
        expect((await P.convert('pem', 'split-certs', enc('-----BEGIN CERTIFICATE-----\n!!!\n-----END CERTIFICATE-----'))).ok).toBe(false);
    });
    it('decodes a JWT without verifying it', async () => {
        const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
        const token = b64u({ alg: 'HS256', typ: 'JWT' }) + '.' + b64u({ sub: '42', exp: 1893456000, name: 'Ünï' }) + '.c2lnbmF0dXJl';
        const r = await P.convert('jwt', 'jwt-json', enc('Bearer ' + token + '\n'));
        expect(r.ok).toBe(true);
        const json = JSON.parse(dec(r.data));
        expect(json.header.alg).toBe('HS256');
        expect(json.payload.name).toBe('Ünï');
        expect(json.times.exp).toBe('2030-01-01T00:00:00.000Z');
        expect(json.signature).toBe('c2lnbmF0dXJl');
        expect(r.warnings.join(' ')).toMatch(/NOT verified/);
        const none = await P.convert('jwt', 'jwt-json', enc(b64u({ alg: 'none' }) + '.' + b64u({ a: 1 }) + '.'));
        expect(none.warnings.join(' ')).toMatch(/no signature/);
    });
    it('rejects malformed JWTs', async () => {
        const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
        for (const bad of ['', 'a.b', 'a.b.c.d', 'a.b.c.d.e', '###.###.###', b64u({ a: 1 }) + '.' + Buffer.from('not json').toString('base64url') + '.x', b64u([1]) + '.' + b64u({}) + '.x']) {
            expect((await P.convert('jwt', 'jwt-json', enc(bad))).ok, bad).toBe(false);
        }
        expect((await P.convert('jwt', 'jwt-json', new Uint8Array(70000).fill(97))).error.message).toMatch(/larger/);
    });
});

describe('logs, HAR and packet captures', () => {
    it('converts a log to CSV with timestamp, level and joined stack lines', async () => {
        const log = [
            '2026-11-10 10:00:01,123 INFO Server started', '2026-11-10T10:00:02Z ERROR Failed: "quoted", comma', '    at com.example.Main(Main.java:10)',
            'Caused by: oops', 'plain line without time', '2026-11-10 10:00:03 =cmd|calc',
        ].join('\n');
        const r = await P.convert('log', 'log-csv', enc(log));
        expect(r.ok).toBe(true);
        const rows = dec(r.data).split('\r\n');
        expect(rows[0]).toBe('line,timestamp,level,message');
        expect(rows[1]).toBe('1,"2026-11-10 10:00:01,123",info,INFO Server started');
        expect(rows[2]).toMatch(/^2,2026-11-10T10:00:02Z,error,/);
        expect(dec(r.data)).toContain('"ERROR Failed: ""quoted"", comma\n    at com.example.Main(Main.java:10)\nCaused by: oops"');
        expect(dec(r.data)).toContain("'=cmd|calc");
        expect(r.warnings.join(' ')).toMatch(/apostrophe/);
        expect((await P.convert('log', 'log-csv', new Uint8Array(0))).ok).toBe(false);
    });
    const har = (entries) => enc(JSON.stringify({ log: { version: '1.2', entries } }));
    const entry = (url, method, status, time, body, content, at) => ({ startedDateTime: at, time, request: { method, url }, response: { status, bodySize: body, content: { size: content } } });
    it('converts a HAR file to CSV and to a JSON summary', async () => {
        const bytes = har([entry('https://a.test/', 'GET', 200, 12.345, 100, 300, '2026-11-10T10:00:00Z'), entry('https://a.test/x', 'POST', 404, 800, -1, 50, '2026-11-10T10:00:05Z'), { bogus: true }]);
        const csv = await P.convert('har', 'har-csv', bytes);
        expect(csv.ok).toBe(true);
        const rows = dec(csv.data).trimEnd().split('\r\n');
        expect(rows[0]).toBe('url,method,status,time_ms,size_bytes,started_at');
        expect(rows[1]).toBe('https://a.test/,GET,200,12.35,100,2026-11-10T10:00:00Z');
        expect(rows[2]).toBe('https://a.test/x,POST,404,800,50,2026-11-10T10:00:05Z');
        expect(rows[3]).toBe(',,,,,');
        const summary = JSON.parse(dec((await P.convert('har', 'har-json', bytes)).data));
        expect(summary.requests).toBe(3);
        expect(summary.byStatus).toEqual({ 200: 1, 404: 1, unknown: 1 });
        expect(summary.byMethod.GET).toBe(1);
        expect(summary.totalBytes).toBe(150);
        expect(summary.slowest[0].url).toBe('https://a.test/x');
        expect(summary.firstStarted).toBe('2026-11-10T10:00:00Z');
    });
    it('rejects HAR files that are not HAR', async () => {
        for (const bad of [enc('not json'), enc('{"a":1}'), enc('{"log":{"entries":[]}}'), enc('{"log":{"entries":"x"}}')]) expect((await P.convert('har', 'har-csv', bad)).ok).toBe(false);
    });
    function pcap() {
        const frame = new Uint8Array(14 + 20 + 8 + 4);
        frame.set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 0x08, 0x00], 0);
        frame.set([0x45, 0, 0, 32, 0, 0, 0, 0, 64, 17, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2], 14);
        frame.set([0x30, 0x39, 0x00, 0x35, 0, 12, 0, 0], 34);
        const head = new Uint8Array(24);
        const hv = new DataView(head.buffer);
        hv.setUint32(0, 0xa1b2c3d4, true); hv.setUint16(4, 2, true); hv.setUint16(6, 4, true); hv.setUint32(16, 65535, true); hv.setUint32(20, 1, true);
        const rec = new Uint8Array(16 + frame.length);
        const rv = new DataView(rec.buffer);
        rv.setUint32(0, 1700000000, true); rv.setUint32(4, 500, true); rv.setUint32(8, frame.length, true); rv.setUint32(12, frame.length, true);
        rec.set(frame, 16);
        const out = new Uint8Array(head.length + rec.length * 2);
        out.set(head, 0); out.set(rec, 24); out.set(rec, 24 + rec.length);
        return out;
    }
    it('converts a pcap to a CSV packet summary and refuses damaged captures', async () => {
        const r = await P.convert('pcap', 'pcap-csv', pcap());
        expect(r.ok).toBe(true);
        const rows = dec(r.data).trimEnd().split('\r\n');
        expect(rows[0]).toBe('No.,Time (UTC),Length,Protocol,Source,Destination,Info');
        expect(rows).toHaveLength(3);
        expect(rows[1]).toMatch(/^1,.*,46,UDP,10\.0\.0\.1:12345,10\.0\.0\.2:53,/);
        for (const bad of [enc('not a capture at all'), pcap().subarray(0, 8), new Uint8Array(0)]) expect((await P.convert('pcap', 'pcap-csv', bad)).ok).toBe(false);
        const cut = await P.convert('pcap', 'pcap-csv', pcap().subarray(0, 24 + 16 + 20));
        expect(typeof cut.ok).toBe('boolean');
    });
});

describe('csv writer', () => {
    it('quotes and guards cells', () => {
        const out = Logs.csv([['a', 'b,c', 'q"r', '=1+1', '-5', '@x', '+y', 'line\nbreak']]);
        expect(out.text).toBe('a,"b,c","q""r",\'=1+1,-5,\'@x,\'+y,"line\nbreak"\r\n');
        expect(out.warnings.join(' ')).toMatch(/3 cell/);
    });
});
