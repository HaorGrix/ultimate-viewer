import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const require = createRequire(import.meta.url);
const Med = require('../src/webview/engines/med3d/medCore.js');
const Dicom = require('../src/webview/engines/med3d/dicomCore.js');
const Nifti = require('../src/webview/engines/med3d/niftiCore.js');
const Scene = require('../src/webview/engines/med3d/sceneCore.js');
const fflate = require('../src/webview/libs/fflate.min.js');

const dir = path.join(__dirname, 'fixtures', 'med3d');
const fixture = (name) => new Uint8Array(fs.readFileSync(path.join(dir, name)));
const text = (name) => fs.readFileSync(path.join(dir, name), 'utf8');

describe('windowing', () => {
    it('maps the window to black and white', () => {
        const g = Med.windowToRgba([0, 50, 100], 50, 100, false);
        expect([g[0], g[4], g[8]]).toEqual([0, 128, 255]);
        const inv = Med.windowToRgba([0, 100], 50, 100, true);
        expect([inv[0], inv[4]]).toEqual([255, 0]);
    });
    it('survives a zero width and non-finite values', () => {
        const g = Med.windowToRgba([NaN, 5], 5, 0, false);
        expect(g[0]).toBe(0);
        expect(g[3]).toBe(255);
    });
    it('finds a percentile range and never a flat one', () => {
        const r = Med.percentileRange(Float32Array.from({ length: 1000 }, (_, i) => i), 0.02, 0.98);
        expect(r.min).toBeGreaterThan(10);
        expect(r.max).toBeLessThan(990);
        const flat = Med.percentileRange([4, 4, 4], 0, 1);
        expect(flat.max).toBeGreaterThan(flat.min);
    });
});

describe('gunzipCapped', () => {
    it('inflates a gzip stream', () => {
        const out = Med.gunzipCapped(fflate, new Uint8Array(zlib.gzipSync(Buffer.from('hello world'))), 100);
        expect(Buffer.from(out).toString()).toBe('hello world');
    });
    it('refuses a gzip bomb before it grows', () => {
        const bomb = new Uint8Array(zlib.gzipSync(Buffer.alloc(8 * 1024 * 1024)));
        expect(bomb.length).toBeLessThan(20000);
        expect(() => Med.gunzipCapped(fflate, bomb, 1024 * 1024)).toThrow(/expands to more than/);
    });
    it('reports damaged data in plain words', () => {
        const good = new Uint8Array(zlib.gzipSync(Buffer.alloc(5000, 7)));
        const bad = good.slice(0, good.length - 20);
        bad[12] = 0xff;
        expect(() => Med.gunzipCapped(fflate, bad, 100000)).toThrow();
    });
});

describe('DICOM', () => {
    const file = fixture('sample.dcm');

    it('reads the header, the transfer syntax and the picture size', () => {
        const r = Dicom.parseDicom(file);
        expect(r.ok).toBe(true);
        expect(r.syntax.name).toBe('Explicit VR Little Endian');
        expect(r.image).toMatchObject({ rows: 16, columns: 16, bitsAllocated: 16, bitsStored: 12, frames: 2, photometric: 'MONOCHROME2' });
        expect(r.tags.find((t) => t.name === 'Modality').value).toBe('MR');
    });

    it('marks identifying tags', () => {
        const r = Dicom.parseDicom(file);
        const ids = r.tags.filter((t) => t.identifying).map((t) => t.name).sort();
        expect(ids).toEqual(['Patient Birth Date', 'Patient ID', 'Patient Name']);
        expect(r.tags.find((t) => t.name === 'Patient Name').value).toBe('Test Synthetic');
    });

    it('draws both frames from the pixel data', () => {
        const r = Dicom.parseDicom(file);
        const lay = Dicom.frameLayout(r.image, r.pixel);
        expect(lay).toMatchObject({ ok: true, frames: 2, kind: 'mono' });
        const f0 = Dicom.monoValues(file, r.image, r.pixel, lay, 0, r.little);
        const f1 = Dicom.monoValues(file, r.image, r.pixel, lay, 1, r.little);
        expect(f0[0]).toBe(0);
        expect(f1[0]).toBeGreaterThan(f0[0]);
        expect(f0.length).toBe(256);
    });

    it('rejects text that is not DICOM', () => {
        expect(Dicom.parseDicom(new TextEncoder().encode('plain text, nothing here at all')).ok).toBe(false);
    });

    it('reports a truncated file without throwing', () => {
        for (const cut of [140, 200, 300, 600, 1000]) {
            const r = Dicom.parseDicom(file.slice(0, cut));
            expect(typeof r.ok).toBe('boolean');
        }
        const cutPixels = Dicom.parseDicom(file.slice(0, file.length - 300));
        expect(cutPixels.ok).toBe(true);
        expect(cutPixels.notes.join(' ')).toMatch(/cut off/);
        expect(Dicom.frameLayout(cutPixels.image, cutPixels.pixel).frames).toBe(1);
    });

    it('refuses a picture whose dimensions do not fit the data', () => {
        const r = Dicom.parseDicom(file);
        const big = { ...r.image, rows: 60000, columns: 60000 };
        expect(Dicom.frameLayout(big, r.pixel).ok).toBe(false);
        const more = { ...r.image, rows: 100, columns: 100 };
        expect(Dicom.frameLayout(more, r.pixel)).toMatchObject({ ok: false });
    });

    it('says compressed syntaxes are not decoded', () => {
        const patched = Buffer.from(file);
        const at = patched.indexOf('1.2.840.10008.1.2.1');
        patched.write('1.2.840.10008.1.2.5', at, 'latin1');
        const r = Dicom.parseDicom(new Uint8Array(patched));
        expect(r.syntax.compressed).toBe('RLE');
        expect(Dicom.frameLayout(r.image, r.pixel).reason).toMatch(/not decoded/);
    });

    it('survives sequences of undefined length nested too deep', () => {
        const parts = [Buffer.alloc(128), Buffer.from('DICM')];
        const seq = (inner) => Buffer.concat([Buffer.from([0x08, 0, 0x40, 0x11, 0x53, 0x51, 0, 0, 0xff, 0xff, 0xff, 0xff]), Buffer.from([0xfe, 0xff, 0x00, 0xe0, 0xff, 0xff, 0xff, 0xff]), inner]);
        let inner = Buffer.alloc(0);
        for (let i = 0; i < 40; i++) inner = seq(inner);
        const r = Dicom.parseDicom(new Uint8Array(Buffer.concat([...parts, Buffer.from([0x02, 0, 0x10, 0, 0x55, 0x49, 0x14, 0]), Buffer.from('1.2.840.10008.1.2.1\0'), inner])));
        expect(r.ok).toBe(false);
        expect(r.error).toMatch(/nested|ends|sequence/);
    });

    it('reads big endian data sets', () => {
        const be = (g, e, vr, v) => { const h = Buffer.alloc(8); h.writeUInt16BE(g, 0); h.writeUInt16BE(e, 2); h.write(vr, 4, 'latin1'); h.writeUInt16BE(v.length, 6); return Buffer.concat([h, v]); };
        const u2 = (n) => { const b = Buffer.alloc(2); b.writeUInt16BE(n); return b; };
        const leEl = (g, e, vr, v) => { const h = Buffer.alloc(8); h.writeUInt16LE(g, 0); h.writeUInt16LE(e, 2); h.write(vr, 4, 'latin1'); h.writeUInt16LE(v.length, 6); return Buffer.concat([h, v]); };
        const uid = Buffer.from('1.2.840.10008.1.2.2\0');
        const px = Buffer.alloc(8);
        px.writeUInt16BE(1000, 2);
        const body = Buffer.concat([
            be(0x28, 2, 'US', u2(1)), be(0x28, 4, 'CS', Buffer.from('MONOCHROME2')), be(0x28, 0x10, 'US', u2(2)), be(0x28, 0x11, 'US', u2(2)), be(0x28, 0x100, 'US', u2(16)), be(0x28, 0x101, 'US', u2(16)), be(0x28, 0x103, 'US', u2(0)),
        ]);
        const ow = Buffer.alloc(12); ow.writeUInt16BE(0x7fe0, 0); ow.writeUInt16BE(0x10, 2); ow.write('OW', 4, 'latin1'); ow.writeUInt32BE(8, 8);
        const data = new Uint8Array(Buffer.concat([Buffer.alloc(128), Buffer.from('DICM'), leEl(2, 0x10, 'UI', uid), body, ow, px]));
        const r = Dicom.parseDicom(data);
        expect(r.ok).toBe(true);
        expect(r.little).toBe(false);
        const lay = Dicom.frameLayout(r.image, r.pixel);
        expect(Dicom.monoValues(data, r.image, r.pixel, lay, 0, r.little)[1]).toBe(1000);
    });
});

describe('NIfTI', () => {
    const file = fixture('sample.nii');

    it('reads the header', () => {
        const r = Nifti.parseNifti(file);
        expect(r.ok).toBe(true);
        expect(r.header).toMatchObject({ version: 1, datatype: 4, shape: [12, 10, 6], description: 'Synthetic phantom' });
        expect(r.header.pixdim.slice(1, 4)).toEqual([2, 2, 3]);
    });

    it('cuts a slice in each plane with the right size and aspect', () => {
        const { header } = Nifti.parseNifti(file);
        const lay = Nifti.volumeLayout(header, file.length);
        expect(lay).toMatchObject({ ok: true, nx: 12, ny: 10, nz: 6 });
        const ax = Nifti.getSlice(header, file, lay, 'axial', 3, 0);
        const co = Nifti.getSlice(header, file, lay, 'coronal', 4, 0);
        const sa = Nifti.getSlice(header, file, lay, 'sagittal', 5, 0);
        expect([ax.width, ax.height]).toEqual([12, 10]);
        expect([co.width, co.height]).toEqual([12, 6]);
        expect([sa.width, sa.height]).toEqual([10, 6]);
        expect(co.aspect).toBeCloseTo((12 * 2) / (6 * 3));
        expect(Math.max(...ax.values)).toBeGreaterThan(800);
        expect(Math.min(...ax.values)).toBe(100);
    });

    it('rejects a header whose dimensions need more data than the file holds', () => {
        const bad = Buffer.from(file);
        bad.writeInt16LE(30000, 42);
        const { header } = Nifti.parseNifti(new Uint8Array(bad));
        expect(Nifti.volumeLayout(header, bad.length).ok).toBe(false);
    });

    it('rejects absurd dimensions without allocating', () => {
        const bad = Buffer.from(file);
        bad.writeInt16LE(32000, 42);
        bad.writeInt16LE(32000, 44);
        bad.writeInt16LE(32000, 46);
        const { header } = Nifti.parseNifti(new Uint8Array(bad));
        const lay = Nifti.volumeLayout(header, bad.length);
        expect(lay.ok).toBe(false);
        expect(lay.reason).toMatch(/more voxels|longer/);
    });

    it('rejects a damaged magic string and a bad dimension count', () => {
        const badMagic = Buffer.from(file);
        badMagic.write('xxxx', 344, 'latin1');
        expect(Nifti.parseNifti(new Uint8Array(badMagic)).ok).toBe(false);
        const badDim = Buffer.from(file);
        badDim.writeInt16LE(9, 40);
        expect(Nifti.parseNifti(new Uint8Array(badDim)).ok).toBe(false);
        const zero = Buffer.from(file);
        zero.writeInt16LE(0, 42);
        expect(Nifti.parseNifti(new Uint8Array(zero)).ok).toBe(false);
    });

    it('does not throw on truncated headers', () => {
        for (const cut of [0, 10, 100, 347, 348, 351]) expect(typeof Nifti.parseNifti(file.slice(0, cut)).ok).toBe('boolean');
    });

    it('reads a gzipped file through the capped reader', () => {
        const gz = fixture('sample.nii.gz');
        expect(Med.isGzip(gz)).toBe(true);
        const raw = Med.gunzipCapped(fflate, gz, 1 << 20);
        expect(Nifti.parseNifti(raw).ok).toBe(true);
    });

    it('reads a NIfTI-2 header', () => {
        const h = Buffer.alloc(544);
        h.writeInt32LE(540, 0); h.write('n+2\0\r\n\x1a\n', 4, 'latin1');
        h.writeInt16LE(2, 12); h.writeInt16LE(8, 14);
        [3, 2, 2, 2, 1, 1, 1, 1].forEach((d, i) => h.writeBigInt64LE(BigInt(d), 16 + i * 8));
        [1, 1, 1, 1, 1, 1, 1, 1].forEach((d, i) => h.writeDoubleLE(d, 104 + i * 8));
        h.writeBigInt64LE(544n, 168);
        const data = Buffer.concat([h, Buffer.from([1, 2, 3, 4, 5, 6, 7, 8])]);
        const r = Nifti.parseNifti(new Uint8Array(data));
        expect(r.ok).toBe(true);
        expect(r.header.version).toBe(2);
        const lay = Nifti.volumeLayout(r.header, data.length);
        expect(Nifti.getSlice(r.header, new Uint8Array(data), lay, 'axial', 1, 0).values.length).toBe(4);
    });
});

describe('tck', () => {
    it('counts streamlines and points and bounds them', () => {
        const r = Scene.parseTck(fixture('sample.tck'));
        expect(r.ok).toBe(true);
        expect(r.streamlines).toBe(40);
        expect(r.points).toBe(1200);
        expect(r.bounds.max[2]).toBeGreaterThan(50);
        expect(r.drawn).toBe(1200);
    });
    it('thins the drawing to the point cap', () => {
        const r = Scene.parseTck(fixture('sample.tck'), 100);
        expect(r.drawn).toBeLessThanOrEqual(100);
        expect(r.step).toBeGreaterThan(1);
    });
    it('rejects a missing END, a wrong first line and an offset outside the file', () => {
        expect(Scene.parseTck(new TextEncoder().encode('mrtrix tracks\ncount: 1\n')).ok).toBe(false);
        expect(Scene.parseTck(new TextEncoder().encode('nope\nEND\n')).ok).toBe(false);
        const head = 'mrtrix tracks\ncount: 1\ndatatype: Float32LE\nfile: . 99999\nEND\n';
        expect(Scene.parseTck(new TextEncoder().encode(head)).error).toMatch(/offset/);
    });
    it('stops at a truncated tail', () => {
        const f = fixture('sample.tck');
        const r = Scene.parseTck(f.slice(0, f.length - 400));
        expect(r.ok).toBe(true);
        expect(r.truncated).toBe(true);
    });
});

describe('splat', () => {
    it('reads 32 byte records', () => {
        const r = Scene.parseSplat(fixture('sample.splat'));
        expect(r).toMatchObject({ ok: true, count: 1000, drawn: 1000, trailing: 0 });
        expect(r.bounds.max[1]).toBeLessThanOrEqual(1.0001);
    });
    it('caps the drawn points and skips non-finite centres', () => {
        const f = Buffer.from(fixture('sample.splat'));
        f.writeFloatLE(NaN, 0);
        const r = Scene.parseSplat(new Uint8Array(f), 100);
        expect(r.drawn).toBeLessThanOrEqual(100);
        expect(r.invalid).toBe(1);
    });
    it('reports a file shorter than one record and a ragged tail', () => {
        expect(Scene.parseSplat(new Uint8Array(10)).ok).toBe(false);
        expect(Scene.parseSplat(fixture('sample.splat').slice(0, 32 * 5 + 7))).toMatchObject({ ok: true, count: 5, trailing: 7 });
    });
});

describe('babylon', () => {
    it('counts the scene and merges the meshes', () => {
        const r = Scene.parseBabylon(text('sample.babylon'));
        expect(r.ok).toBe(true);
        expect(Object.fromEntries(r.counts)).toMatchObject({ Meshes: 2, Materials: 2, Cameras: 1, Lights: 1 });
        expect(r.drawnTriangles).toBe(24);
        expect(r.positions.length).toBe(48);
        expect(r.indices.length).toBe(72);
        expect(r.meshes[0][0]).toBe('box1');
    });
    it('skips a mesh whose indices point outside its vertices', () => {
        const scene = JSON.parse(text('sample.babylon'));
        scene.meshes[0].indices[0] = 99;
        const r = Scene.parseBabylon(JSON.stringify(scene));
        expect(r.skipped).toBe(1);
        expect(r.drawnTriangles).toBe(12);
    });
    it('rejects JSON that is not a scene and text that is not JSON', () => {
        expect(Scene.parseBabylon('{"a":1}').ok).toBe(false);
        expect(Scene.parseBabylon('[1,2]').ok).toBe(false);
        expect(Scene.parseBabylon('{"meshes": [').ok).toBe(false);
    });
    it('refuses JSON over the size cap', () => {
        expect(Scene.parseBabylon('{"meshes":[],"x":"' + 'a'.repeat(33 * 1024 * 1024) + '"}').ok).toBe(false);
    });
});

describe('bbmodel', () => {
    it('lists elements, textures and animations', () => {
        const r = Scene.parseBbmodel(text('sample.bbmodel'));
        expect(r.ok).toBe(true);
        expect(r.cubes.length).toBe(3);
        expect(r.elements[0]).toEqual(['body', 'cube', '-4, 0, -2', '8 x 12 x 4']);
        expect(r.textures[0][2]).toBe('embedded');
        expect(r.animations[0]).toEqual(['idle', 2, 'loop', 2]);
    });
    it('ignores cubes with invalid numbers', () => {
        const r = Scene.parseBbmodel(JSON.stringify({ meta: {}, elements: [{ name: 'x', type: 'cube', from: [0, 'a', 0], to: [1, 1, 1] }, { name: 'y', type: 'mesh' }] }));
        expect(r.cubes.length).toBe(0);
        expect(r.otherTotal).toBe(2);
    });
    it('rejects other JSON', () => {
        expect(Scene.parseBbmodel('{"name":"x"}').ok).toBe(false);
        expect(Scene.parseBbmodel('not json').ok).toBe(false);
    });
});
