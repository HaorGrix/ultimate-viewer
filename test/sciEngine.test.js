import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import zlib from 'node:zlib';

const require = createRequire(import.meta.url);
const B = require('../src/webview/engines/sci/sciBytes.js');
const Core = require('../src/webview/engines/sci/sciCore.js');
const H5 = require('../src/webview/engines/sci/sciHdf5.js');
const NC = require('../src/webview/engines/sci/sciNetcdf.js');
const Fits = require('../src/webview/engines/sci/sciFits.js');
const { buildOldStyle, buildNewStyle } = require('./helpers/sciHdf5Builder.js');

const fx = (name) => new Uint8Array(readFileSync(join(__dirname, 'fixtures', 'sci', name)));
const u8 = (b) => new Uint8Array(b);
const deps = { inflate: B.inflatePrefix };
const find = (node, path) => (node.path === path ? node : node.children.map((c) => find(c, path)).find(Boolean) || null);
const all = (node) => [node, ...node.children.flatMap(all)];

/** Runs `fn` and accepts either a result or a SciError; any other error is a crash on hostile input. */
async function safe(fn) {
    try { return await fn(); } catch (error) {
        if (error instanceof B.SciError) return null;
        throw error;
    }
}

describe('byte helpers', () => {
    it('reads integers in both byte orders and refuses to go past the end', () => {
        const b = u8([1, 2, 3, 4]);
        expect(B.u32(b, 0, true)).toBe(0x04030201);
        expect(B.u32(b, 0, false)).toBe(0x01020304);
        expect(() => B.u32(b, 2, true)).toThrow(B.SciError);
        expect(() => B.uint(u8([255, 255, 255, 255, 255, 255, 255, 127]), 0, 8, true)).toThrow(B.SciError);
    });
    it('treats all ones as an undefined address', () => {
        expect(B.addr(u8(new Array(8).fill(255)), 0, 8)).toBeNull();
        expect(B.addr(u8([5, 0, 0, 0]), 0, 4)).toBe(5);
    });
    it('cleans control characters and caps length', () => {
        expect(B.cleanText(String.fromCharCode(97, 0, 98, 0x202e, 99))).toBe('a\u00b7b\u00b7c');
        expect(B.cleanText('x'.repeat(500), 10)).toBe('x'.repeat(10) + '\u2026');
    });
    it('decodes numbers, including exact 64-bit integers and half floats', () => {
        const buf = Buffer.alloc(8);
        buf.writeBigInt64LE(-9007199254740993n);
        expect(B.decodeNumbers(u8(buf), 0, 1, 'int', 8, true)).toEqual(['-9007199254740993']);
        expect(B.decodeNumbers(u8([0x00, 0x3c]), 0, 1, 'float', 2, true)).toEqual(['1']);
        expect(() => B.decodeNumbers(u8([1, 2]), 0, 1, 'int', 4, true)).toThrow(B.SciError);
    });
    it('stops unpacking a compressed bomb at the limit', async () => {
        const bomb = zlib.deflateSync(Buffer.alloc(20 * 1024 * 1024));
        const out = await B.inflatePrefix(u8(bomb), 100000);
        expect(out.complete).toBe(false);
        expect(out.bytes.length).toBeLessThanOrEqual(100000);
    });
});

describe('HDF5', () => {
    it('reads an old-style file: groups, datasets, attributes, previews and a hard-link loop', async () => {
        const m = await Core.parse(u8(buildOldStyle()), 'h5', deps);
        expect(m.format).toBe('HDF5');
        expect(m.root.attrs).toEqual([expect.objectContaining({ name: 'title', value: 'hello' })]);
        const ints = find(m.root, '/ints');
        expect(ints.kind).toBe('dataset');
        expect(ints.dtype).toBe('int32');
        expect(ints.dims).toEqual([2, 3]);
        expect(ints.preview.values).toEqual(['-1', '2', '3', '4', '5', '6']);
        expect(ints.attrs[0]).toEqual(expect.objectContaining({ name: 'units', value: 'm/s' }));
        expect(find(m.root, '/g/f64').preview.values).toEqual(['1.5', '-2.25', '10000000000']);
        const chunked = find(m.root, '/g/chunked');
        expect(chunked.preview).toBeNull();
        expect(chunked.rows).toContainEqual(['Filters', 'deflate (compressed)']);
        expect(chunked.notes.join(' ')).toMatch(/not decoded/);
        expect(find(m.root, '/g/loop').kind).toBe('link');
        expect(m.notes.join(' ')).toMatch(/chunked/i);
    });
    it('reads a new-style file with link messages, version 2 headers and a soft link', async () => {
        const m = await Core.parse(u8(buildNewStyle()), 'hdf5', deps);
        expect(m.summary).toContainEqual(['Superblock version', '2']);
        expect(find(m.root, '/grid').preview.values).toEqual(['0.5', '4']);
        expect(find(m.root, '/sub/n').preview.values).toEqual(['7']);
        expect(find(m.root, '/soft').rows[0][1]).toMatch(/Soft link to \/grid/);
    });
    it('finds the superblock after a user block', async () => {
        const m = await Core.parse(u8(Buffer.concat([Buffer.alloc(512), buildOldStyle()])), 'h5', deps);
        expect(find(m.root, '/ints')).not.toBeNull();
        expect(m.summary).toContainEqual(['User block', '512 bytes']);
    });
    it('labels NetCDF-4 by extension', async () => {
        expect((await Core.parse(u8(buildOldStyle()), 'nc', deps)).format).toBe('NetCDF-4 (HDF5)');
    });
    it('reports a header-only file instead of failing', async () => {
        const bytes = Buffer.alloc(1024);
        Buffer.from(H5.SIGNATURE).copy(bytes);
        const m = await Core.parse(u8(bytes), 'h5', deps);
        expect(m.notes[0]).toMatch(/superblock cannot be read/);
    });
    it('never crashes on truncated files', async () => {
        const full = buildOldStyle();
        for (let len = 0; len < full.length; len += 7) await safe(() => Core.parse(u8(full.subarray(0, len)), 'h5', deps));
        const nw = buildNewStyle();
        for (let len = 0; len < nw.length; len++) await safe(() => Core.parse(u8(nw.subarray(0, len)), 'h5', deps));
    });
    it('never crashes on corrupted files', async () => {
        let seed = 12345;
        const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed; };
        for (const base of [buildOldStyle(), buildNewStyle()]) {
            for (let round = 0; round < 300; round++) {
                const copy = Buffer.from(base);
                for (let k = 0; k < 4; k++) copy[rnd() % copy.length] = rnd() & 0xff;
                const m = await safe(() => Core.parse(u8(copy), 'h5', deps));
                if (m) expect(all(m.root).length).toBeLessThanOrEqual(B.LIMITS.maxNodes + 1);
            }
        }
    });
});

describe('NetCDF classic', () => {
    it.each([['classic-v1.nc', 'NetCDF classic (CDF-1)'], ['classic-v2.nc', 'NetCDF 64-bit offset (CDF-2)']])('parses %s fully', async (file, label) => {
        const m = await Core.parse(fx(file), 'nc', deps);
        expect(m.format).toBe(label);
        expect(m.root.attrs).toEqual([expect.objectContaining({ name: 'title', value: 'Test file' })]);
        expect(m.root.rows[0][1]).toBe('time = unlimited (2 now), x = 4');
        const temp = find(m.root, '/temp');
        expect(temp.dtype).toBe('float');
        expect(temp.dims).toEqual([2, 4]);
        expect(temp.preview.values).toEqual(['0.5', '1.5', '2.5', '3.5']);
        expect(temp.attrs.map((a) => a.name)).toEqual(['units', 'scale']);
        expect(find(m.root, '/xs').preview.values).toEqual(['10', '20', '30', '40']);
    });
    it('never crashes on truncated or corrupted files', async () => {
        const full = fx('classic-v2.nc');
        for (let len = 0; len < full.length; len++) await safe(() => Core.parse(full.subarray(0, len), 'nc', deps));
        let seed = 7;
        for (let round = 0; round < 400; round++) {
            const copy = Uint8Array.from(full);
            for (let k = 0; k < 3; k++) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; copy[seed % copy.length] = seed >> 8; }
            await safe(() => Core.parse(copy, 'nc', deps));
        }
    });
    it('refuses a header list with an absurd count', async () => {
        const bad = Buffer.concat([Buffer.from('CDF\u0001'), Buffer.alloc(4), Buffer.from([0, 0, 0, 10, 0x7f, 0xff, 0xff, 0xff]), Buffer.alloc(16)]);
        expect(() => NC.parseNetcdf(u8(bad))).toThrow(B.SciError);
    });
});

describe('MATLAB', () => {
    for (const file of ['v5-plain.mat', 'v5-zlib.mat']) {
        it(`reads ${file}: names, classes, dimensions, struct fields, cells and previews`, async () => {
            const m = await Core.parse(fx(file), 'mat', deps);
            expect(m.format).toBe('MATLAB Level 5');
            expect(m.root.children.map((c) => c.name)).toEqual(['a', 's', 'st', 'c', 'n']);
            const a = find(m.root, '/a');
            expect([a.dtype, a.dims]).toEqual(['double', [2, 3]]);
            expect(a.preview.values).toEqual(['0', '3', '1', '4', '2', '5']);
            expect(find(m.root, '/s').preview.values).toEqual(['hello']);
            expect(find(m.root, '/st/y').dtype).toBe('int16');
            expect(find(m.root, '/c/{2}').preview.values).toEqual(['two']);
            const n = find(m.root, '/n');
            expect(n.preview.values).toHaveLength(16);
            expect(n.preview.total).toBe(20);
        });
    }
    it('reads a Level 4 file', async () => {
        const m = await Core.parse(fx('v4.mat'), 'mat', deps);
        expect(m.format).toBe('MATLAB Level 4');
        expect(find(m.root, '/m').dims).toEqual([2, 2]);
    });
    it('says so when compressed variables cannot be unpacked', async () => {
        const m = await Core.parse(fx('v5-zlib.mat'), 'mat', {});
        expect(m.notes.join(' ')).toMatch(/cannot be unpacked/);
    });
    it('never crashes on truncated or corrupted files', async () => {
        for (const file of ['v5-plain.mat', 'v5-zlib.mat', 'v4.mat']) {
            const full = fx(file);
            for (let len = 0; len < full.length; len += 3) await safe(() => Core.parse(full.subarray(0, len), 'mat', deps));
            let seed = 99;
            for (let round = 0; round < 200; round++) {
                const copy = Uint8Array.from(full);
                for (let k = 0; k < 3; k++) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; copy[128 + (seed % (copy.length - 128))] = seed >> 8; }
                await safe(() => Core.parse(copy, 'mat', deps));
            }
        }
    });
});

function card(text) { return Buffer.from(text.padEnd(80, ' ')); }
function header(cards) {
    const all = Buffer.concat([...cards.map(card), card('END')]);
    return Buffer.concat([all, Buffer.alloc((2880 - (all.length % 2880)) % 2880, 0x20)]);
}
function fitsFile() {
    const img = Buffer.alloc(8);
    [1, -2, 3, 4].forEach((v, i) => img.writeInt16BE(v, i * 2));
    const prim = Buffer.concat([header(['SIMPLE  =                    T', 'BITPIX  =                   16', 'NAXIS   =                    2', 'NAXIS1  =                    2', 'NAXIS2  =                    2', "OBJECT  = 'M31     '           / target", 'BZERO   =                32768']), img, Buffer.alloc(2880 - 8)]);
    const table = Buffer.concat([header(["XTENSION= 'BINTABLE'", 'BITPIX  =                    8', 'NAXIS   =                    2', 'NAXIS1  =                   12', 'NAXIS2  =                    2', 'PCOUNT  =                    0', 'GCOUNT  =                    1', 'TFIELDS =                    2', "TTYPE1  = 'ra      '", "TFORM1  = '1D      '", "TUNIT1  = 'deg     '", "TTYPE2  = 'id      '", "TFORM2  = '1J      '", "EXTNAME = 'CATALOG '"]), Buffer.alloc(2880)]);
    return Buffer.concat([prim, table]);
}

describe('FITS', () => {
    it('lists the HDUs, header cards, image preview and table columns', async () => {
        const m = await Core.parse(u8(fitsFile()), 'fits', deps);
        expect(m.root.children.map((c) => c.dtype)).toEqual(['Primary image', 'Binary table']);
        const img = m.root.children[0];
        expect(img.dims).toEqual([2, 2]);
        expect(img.preview.values).toEqual(['1', '-2', '3', '4']);
        expect(img.attrs).toContainEqual(expect.objectContaining({ name: 'OBJECT', value: 'M31  / target' }));
        expect(img.notes.join(' ')).toMatch(/BSCALE and BZERO/);
        const tab = m.root.children[1];
        expect(tab.name).toBe('HDU 1: CATALOG');
        expect(tab.children.map((c) => [c.name, c.dtype])).toEqual([['ra', '1D'], ['id', '1J']]);
        expect(tab.children[0].rows).toContainEqual(['Unit', 'deg']);
    });
    it('parses cards: strings with quotes, logicals, numbers and comments', () => {
        const mk = (s) => Fits.parseCard(u8(card(s)), 0);
        expect(mk("KEY     = 'it''s'  / note").value).toBe("it's");
        expect(mk('FLAG    =                    T').value).toBe(true);
        expect(mk('NUM     =              1.5E+02 / c').value).toBe(150);
        expect(mk('COMMENT some text').value).toBeNull();
    });
    it('rejects bad headers and never crashes on truncation or corruption', async () => {
        const bad = fitsFile();
        Buffer.from('BITPIX  =                   99').copy(bad, 80);
        const m = await Core.parse(u8(bad), 'fits', deps);
        expect(m.notes.join(' ')).toMatch(/invalid BITPIX/);
        const full = fitsFile();
        for (let len = 30; len < full.length; len += 97) await safe(() => Core.parse(u8(full.subarray(0, len)), 'fits', deps));
        let seed = 5;
        for (let round = 0; round < 300; round++) {
            const copy = Buffer.from(full);
            for (let k = 0; k < 4; k++) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; copy[seed % 700] = seed >> 8; }
            await safe(() => Core.parse(u8(copy), 'fits', deps));
        }
    });
    it('stops at an impossible data size', async () => {
        const bad = header(['SIMPLE  =                    T', 'BITPIX  =                  -64', 'NAXIS   =                    3', 'NAXIS1  =           1000000000', 'NAXIS2  =           1000000000', 'NAXIS3  =           1000000000']);
        const m = await Core.parse(u8(bad), 'fits', deps);
        expect(m.root.children).toHaveLength(0);
        expect(m.notes.join(' ')).toMatch(/impossible data size/);
    });
});

describe('detection', () => {
    it('goes by content, not name', () => {
        expect(Core.detect(fx('classic-v1.nc'), 'bin')).toBe('netcdf');
        expect(Core.detect(fx('v5-zlib.mat'), 'bin')).toBe('mat5');
        expect(Core.detect(fx('v4.mat'), 'mat')).toBe('mat4');
        expect(Core.detect(fx('v4.mat'), 'txt')).toBeNull();
        const card = (text) => text.padEnd(80, ' ');
        const asciiFits = new TextEncoder().encode([card('SIMPLE  =                    T'), card('BITPIX  =                    8'), card('NAXIS   =                    0'), card('END')].join('').padEnd(2880, ' '));
        // A header-only FITS file is pure ASCII, which the viewer sniffs as text: it must still be recognised.
        expect(Core.detect(asciiFits, 'fits')).toBe('fits');
        expect(Core.detect(u8(buildOldStyle()), 'nc')).toBe('netcdf4');
        expect(Core.detect(u8(buildOldStyle()), 'h5')).toBe('hdf5');
        expect(Core.detect(u8(fitsFile()), 'fits')).toBe('fits');
        expect(Core.detect(u8(Buffer.from('hello world, plain text')), 'h5')).toBeNull();
        expect(Core.detect(u8([0x0e, 0x03, 0x13, 0x01, 0, 0]), 'hdf')).toBe('hdf4');
    });
    it('rejects an unknown file with a plain message', async () => {
        await expect(Core.parse(u8(Buffer.from('not scientific data at all')), 'h5', deps)).rejects.toThrow(/does not look like/);
    });
    it('lists the extensions the package registers', () => {
        const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8'));
        const registered = pkg.contributes.customEditors.find((e) => e.viewType === 'ultimateViewer.preview').selector.map((s) => s.filenamePattern.replace('*.', ''));
        for (const ext of Core.EXTENSIONS) expect(registered).toContain(ext);
    });
});
