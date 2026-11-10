import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const S = require('../src/webview/engines/3d/structCore.js');
const enc = (s) => new TextEncoder().encode(s);

describe('STEP', () => {
    const step = "ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION(('A part'),'2;1');\nFILE_NAME('part.step','2026-01-01',('Ann'),('Org'),'Pre','CAD','');\nFILE_SCHEMA(('AP214'));\nENDSEC;\nDATA;\n#1=CARTESIAN_POINT('',(0.,0.,0.));\n#2=CARTESIAN_POINT('',(1.,0.,0.));\n#3=POLY_LOOP('',(#1,#2));\nENDSEC;\nEND-ISO-10303-21;";
    it('reads the header and counts entities', () => {
        const r = S.parseStep(step);
        expect(r.header.name).toBe('part.step');
        expect(r.header.author).toBe('Ann');
        expect(r.header.schema).toBe('AP214');
        expect(r.entityTotal).toBe(3);
        expect(r.top[0]).toEqual({ name: 'CARTESIAN_POINT', count: 2 });
    });
    it('rejects other text and survives a truncated file', () => {
        expect(() => S.parseStep('hello')).toThrow(/STEP/);
        expect(S.parseStep(step.slice(0, 60)).entityTotal).toBe(0);
    });
});

describe('IGES', () => {
    const line = (body, sec, n) => body.padEnd(72) + sec + String(n).padStart(7);
    const iges = [line('Test file', 'S', 1), line('1H,,1H;,4Hid01,8Hfile.igs,5HMyCAD,3H1.0,32,38,6,308,15,4Hid01,1.0,2,2HMM,1,0.01,15H20260101.000000,', 'G', 1),
        line('1E-08,100.,6Hauthor,3Horg,11,0;', 'G', 2), line('     110       1', 'D', 1), line('     110       0', 'D', 2), line('110,0.,0.,0.,1.,1.,1.;', 'P', 1), line('S      1G      2D      2P      1', 'T', 1)].join('\n');
    it('reads sections and entity types', () => {
        const r = S.parseIges(iges);
        expect(r.start).toBe('Test file');
        expect(r.header.fileName).toBe('file.igs');
        expect(r.header.units).toBe('MM');
        expect(r.top[0].name).toBe('110 Line');
    });
    it('rejects foreign text', () => { expect(() => S.parseIges('just text\nmore')).toThrow(/IGES/); });
});

describe('DWG and Blender headers', () => {
    it('names the release', () => {
        const b = new Uint8Array(40); b.set(enc('AC1032'));
        expect(S.parseDwg(b).release).toBe('AutoCAD 2018 and later');
        expect(() => S.parseDwg(enc('hello world'))).toThrow(/DWG/);
        expect(() => S.parseDwg(new Uint8Array(3))).toThrow(/short/);
    });
    it('reads the legacy and the modern header', () => {
        expect(S.parseBlend(enc('BLENDER-v300REND')).version).toBe('3.00');
        expect(S.parseBlend(enc('BLENDER_V279REND')).byteOrder).toBe('big');
        expect(S.parseBlend(enc('BLENDER17-01v0500')).version).toBe('5.00');
        expect(S.parseBlend(Uint8Array.of(0x1f, 0x8b, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)).compressed).toBe('gzip');
        expect(() => S.parseBlend(enc('NOTBLENDERFILE'))).toThrow(/Blender/);
    });
});

describe('LAS', () => {
    function las(points, format = 0) {
        const rec = format === 2 ? 26 : 20;
        const b = new Uint8Array(227 + points.length * rec); const dv = new DataView(b.buffer);
        b.set(enc('LASF')); b[24] = 1; b[25] = 2; dv.setUint16(94, 227, true); dv.setUint32(96, 227, true); b[104] = format; dv.setUint16(105, rec, true); dv.setUint32(107, points.length, true);
        [0.01, 0.01, 0.01].forEach((v, i) => dv.setFloat64(131 + i * 8, v, true));
        const xs = points.map((p) => p[0] * 0.01); const ys = points.map((p) => p[1] * 0.01); const zs = points.map((p) => p[2] * 0.01);
        dv.setFloat64(179, Math.max(...xs), true); dv.setFloat64(187, Math.min(...xs), true); dv.setFloat64(195, Math.max(...ys), true); dv.setFloat64(203, Math.min(...ys), true); dv.setFloat64(211, Math.max(...zs), true); dv.setFloat64(219, Math.min(...zs), true);
        points.forEach((p, i) => { const o = 227 + i * rec; dv.setInt32(o, p[0], true); dv.setInt32(o + 4, p[1], true); dv.setInt32(o + 8, p[2], true); if (format === 2) { dv.setUint16(o + 20, 65535, true); dv.setUint16(o + 22, 0, true); dv.setUint16(o + 24, 0, true); } });
        return b;
    }
    it('decodes scaled, centred points and colours', () => {
        const r = S.parseLas(las([[0, 0, 0], [200, 100, 20]], 2));
        expect(r.shown).toBe(2);
        expect(Array.from(r.positions.slice(0, 3)).map((v) => Math.round(v * 100) / 100)).toEqual([-1, -0.5, -0.1]);
        expect(Array.from(r.colours.slice(0, 3))).toEqual([1, 0, 0]);
        expect(r.header.hasColour).toBe(true);
    });
    it('subsamples above the cap', () => {
        const pts = Array.from({ length: 100 }, (_, i) => [i, i, i]);
        const r = S.parseLas(las(pts), 10);
        expect(r.shown).toBeLessThanOrEqual(10);
        expect(r.stride).toBe(10);
    });
    it('flags damaged and compressed files', () => {
        const b = las([[0, 0, 0], [1, 1, 1], [2, 2, 2]]);
        expect(S.parseLas(b.subarray(0, 227 + 25)).damaged).toBe(true);
        const z = b.slice(); z[104] = 0x80;
        expect(S.parseLas(z).note).toMatch(/LAZ/);
        expect(() => S.parseLas(enc('LASF'))).toThrow(/short/);
        const bad = b.slice(); bad[0] = 0x58;
        expect(() => S.parseLas(bad)).toThrow(/LASF/);
    });
});

describe('USD', () => {
    it('counts prims in text USD', () => {
        const r = S.parseUsda('#usda 1.0\n(\n  defaultPrim = "World"\n  upAxis = "Z"\n  metersPerUnit = 0.01\n)\ndef Xform "World"\n{\n  def Mesh "m1"\n  {\n  }\n  def Mesh "m2"\n  {\n  }\n}\n');
        expect(r.upAxis).toBe('Z');
        expect(r.defaultPrim).toBe('World');
        expect(r.top[0]).toEqual({ name: 'Mesh', count: 2 });
        expect(() => S.parseUsda('PXR-USDC')).toThrow(/usda/);
    });
    it('lists usdz entries', () => {
        const zip = { files: { 'a.usdc': { dir: false, _data: { uncompressedSize: 10 } }, 'tex/b.png': { dir: false }, 'tex/': { dir: true } } };
        const r = S.listUsdz(zip);
        expect(r.usd).toHaveLength(1);
        expect(r.textures[0].name).toBe('tex/b.png');
        expect(r.entries).toHaveLength(2);
    });
});

describe('DXF', () => {
    const pairs = (...p) => p.join('\n') + '\n';
    const dxf = pairs('0', 'SECTION', '2', 'ENTITIES', '0', 'LINE', '8', 'L1', '10', '0', '20', '0', '11', '10', '21', '5', '0', 'CIRCLE', '8', 'L1', '10', '5', '20', '5', '40', '2',
        '0', 'LWPOLYLINE', '8', 'L2', '70', '1', '10', '0', '20', '0', '10', '4', '20', '0', '10', '4', '20', '4', '0', 'ARC', '10', '0', '20', '0', '40', '3', '50', '0', '51', '90', '0', 'ENDSEC', '0', 'EOF');
    it('reads entities, layers and bounds', () => {
        const m = S.parseDxf(dxf);
        expect(m.total).toBe(4);
        expect(m.counts.LINE).toBe(1);
        expect(m.layers.find((l) => l.name === 'L1').count).toBe(2);
        expect(m.shapes).toHaveLength(4);
        expect(m.shapes[2].closed).toBe(true);
        expect(m.bounds.maxX).toBeGreaterThanOrEqual(10);
    });
    it('draws only numbers into the SVG', () => {
        const svg = S.dxfToSvg(S.parseDxf(dxf), { width: 400, height: 300, stroke: '"><script>' });
        expect(svg.startsWith('<svg')).toBe(true);
        expect(svg).not.toContain('script');
        expect(svg).toContain('<polygon');
        expect(svg).toContain('<path');
    });
    it('rejects binary and non-DXF text and truncated pairs', () => {
        expect(() => S.parseDxf('AutoCAD Binary DXF\r\n')).toThrow(/binary/);
        expect(() => S.parseDxf('hello\nworld\n')).toThrow(/group code/);
        expect(S.parseDxf(dxf.slice(0, 100)).shapes.length).toBeLessThanOrEqual(4);
        expect(S.dxfToSvg(S.parseDxf(pairs('0', 'EOF')), {})).toBeNull();
    });
    it('joins old-style POLYLINE vertices', () => {
        const m = S.parseDxf(pairs('0', 'SECTION', '2', 'ENTITIES', '0', 'POLYLINE', '70', '0', '0', 'VERTEX', '10', '0', '20', '0', '0', 'VERTEX', '10', '3', '20', '4', '0', 'SEQEND', '0', 'ENDSEC'));
        expect(m.shapes).toHaveLength(1);
        expect(m.shapes[0].pts).toEqual([[0, 0], [3, 4]]);
    });
});

describe('statistics', () => {
    it('counts vertices, faces and bounds', () => {
        const r = S.modelStats([{ kind: 'mesh', positions: [0, 0, 0, 1, 0, 0, 0, 2, 0], indexCount: null }, { kind: 'points', positions: [5, 5, 5], indexCount: null }]);
        expect(r.vertices).toBe(3); expect(r.faces).toBe(1); expect(r.points).toBe(1);
        expect(r.bounds.size).toEqual([5, 5, 5]);
        expect(S.modelStats([]).bounds).toBeNull();
    });
    it('tells binary from ASCII STL by length', () => {
        const b = new Uint8Array(84 + 50); new DataView(b.buffer).setUint32(80, 1, true);
        expect(S.stlKind(b)).toEqual({ kind: 'binary', triangles: 1 });
        expect(S.stlKind(enc('solid x\nendsolid')).kind).toBe('ascii');
    });
});
