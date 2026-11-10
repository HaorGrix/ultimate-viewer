import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

const M = createRequire(import.meta.url)('../../src/webview/engines/convert/meshConvert.js');
const enc = (s) => new TextEncoder().encode(s);
const dec = (b) => new TextDecoder().decode(b);

const CUBE_OBJ = 'v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nvt 0 0\nvn 0 0 1\nusemtl m\nf 1/1/1 2/1/1 3/1/1 4/1/1\n';
const TRI_ASCII = 'solid t\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid t\n';

function glb(json, bin) {
    const j = enc(JSON.stringify(json)); const jp = new Uint8Array(Math.ceil(j.length / 4) * 4).fill(32); jp.set(j);
    const bp = new Uint8Array(Math.ceil(bin.length / 4) * 4); bp.set(bin);
    const out = new Uint8Array(12 + 8 + jp.length + 8 + bp.length); const dv = new DataView(out.buffer);
    dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true);
    dv.setUint32(12, jp.length, true); dv.setUint32(16, 0x4e4f534a, true); out.set(jp, 20);
    dv.setUint32(20 + jp.length, bp.length, true); dv.setUint32(24 + jp.length, 0x004e4942, true); out.set(bp, 28 + jp.length);
    return out;
}
function triGlb(translation) {
    const bin = new Uint8Array(36); const dv = new DataView(bin.buffer);
    [0, 0, 0, 1, 0, 0, 0, 1, 0].forEach((v, i) => dv.setFloat32(i * 4, v, true));
    return glb({ asset: { version: '2.0' }, buffers: [{ byteLength: 36 }], bufferViews: [{ buffer: 0, byteLength: 36 }], accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }], meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }], nodes: [{ mesh: 0, translation }], scenes: [{ nodes: [0] }] }, bin);
}

describe('mesh conversion', () => {
    it('offers targets per source', () => {
        expect(M.targetsFor('obj').map((t) => t.format)).toEqual(['stl-binary', 'stl-ascii', 'ply']);
        expect(M.targetsFor('glb').map((t) => t.format)).toEqual(['stl-binary', 'stl-ascii', 'obj']);
        expect(M.targetsFor('txt')).toEqual([]);
    });

    it('obj to binary stl and back keeps geometry, splits quads, names the loss', () => {
        const r = M.convert('obj', 'stl-binary', enc(CUBE_OBJ));
        expect(r.ok).toBe(true);
        expect(r.triangles).toBe(2);
        expect(r.data.length).toBe(84 + 100);
        expect(r.warnings.join(' ')).toMatch(/split into triangles/);
        expect(r.warnings.join(' ')).toMatch(/texture coordinates, normals, materials/);
        const back = M.convert('stl', 'obj', r.data);
        expect(back.ok).toBe(true);
        expect(dec(back.data).split('\n').filter((l) => l.startsWith('v ')).length).toBe(4);
        expect(dec(back.data).split('\n').filter((l) => l.startsWith('f ')).length).toBe(2);
    });

    it('writes one-based OBJ indexes and shares corners', () => {
        const r = M.convert('stl', 'obj', enc(TRI_ASCII + TRI_ASCII.replace('solid t', 'solid u')));
        expect(dec(r.data)).toMatch(/^f 1 2 3\nf 1 2 3$/m);
        expect(dec(r.data).match(/^v /gm)).toHaveLength(3);
    });

    it('ascii stl round trips through ply', () => {
        const ply = M.convert('stl', 'ply', enc(TRI_ASCII));
        expect(dec(ply.data)).toContain('element face 1');
        const stl = M.convert('ply', 'stl-ascii', ply.data);
        expect(stl.ok).toBe(true);
        expect(dec(stl.data)).toContain('vertex 1 0 0');
        expect(dec(stl.data)).toContain('facet normal 0 0 1');
    });

    it('reads binary little endian ply', () => {
        const head = enc('ply\nformat binary_little_endian 1.0\nelement vertex 3\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nelement face 1\nproperty list uchar int vertex_indices\nend_header\n');
        const body = new Uint8Array(3 * 13 + 13); const dv = new DataView(body.buffer);
        [[0, 0, 0], [1, 0, 0], [0, 1, 0]].forEach((p, i) => p.forEach((v, k) => dv.setFloat32(i * 13 + k * 4, v, true)));
        dv.setUint8(39, 3); dv.setInt32(40, 0, true); dv.setInt32(44, 1, true); dv.setInt32(48, 2, true);
        const all = new Uint8Array(head.length + 52); all.set(head); all.set(body.subarray(0, 52), head.length);
        const r = M.convert('ply', 'stl-binary', all);
        expect(r.ok).toBe(true);
        expect(r.warnings.join(' ')).toMatch(/vertex colours/);
    });

    it('glb to stl applies the node transform and says materials are dropped', () => {
        const r = M.convert('glb', 'stl-ascii', triGlb([10, 0, 0]));
        expect(r.ok).toBe(true);
        expect(dec(r.data)).toContain('vertex 11 0 0');
        expect(r.warnings.join(' ')).toMatch(/materials/);
    });

    it('refuses an outside buffer, compressed glTF and non-triangle data', () => {
        const ext = enc(JSON.stringify({ asset: { version: '2.0' }, buffers: [{ uri: 'x.bin', byteLength: 4 }] }));
        expect(M.convert('gltf', 'obj', ext).error.message).toMatch(/outside file/);
        const draco = enc(JSON.stringify({ asset: { version: '2.0' }, extensionsRequired: ['KHR_draco_mesh_compression'] }));
        expect(M.convert('gltf', 'obj', draco).error.code).toBe('unsupported');
    });

    it('rejects hostile and malformed input without throwing', () => {
        expect(M.convert('obj', 'ply', enc('f 1 2 3\n')).ok).toBe(false);
        expect(M.convert('obj', 'ply', enc('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 9\n')).error.message).toMatch(/does not exist/);
        expect(M.convert('obj', 'ply', enc('v 0 0 NaN\n')).ok).toBe(false);
        expect(M.convert('stl', 'obj', enc('hello')).ok).toBe(false);
        expect(M.convert('stl', 'obj', enc('solid x\nvertex 0 0 0\nvertex 1 0 0\n')).error.message).toMatch(/cut short/);
        const lying = new Uint8Array(84); new DataView(lying.buffer).setUint32(80, 0xffffffff, true);
        expect(M.convert('stl', 'obj', lying).ok).toBe(false);
        expect(M.convert('ply', 'obj', enc('ply\nformat ascii 1.0\nelement vertex 3\nproperty float x\nproperty float y\nproperty float z\nelement face 1\nproperty list uchar int vertex_indices\nend_header\n0 0 0\n')).error.message).toMatch(/cut short/);
        expect(M.convert('glb', 'obj', new Uint8Array(30)).ok).toBe(false);
        expect(M.convert('gltf', 'obj', enc('{"asset":1,"nodes":[{"children":[0]}],"scenes":[{"nodes":[0]}]}')).error.message).toMatch(/loop/);
        expect(M.convert('stl', 'zzz', enc(TRI_ASCII)).ok).toBe(false);
        expect(M.convert('stl', 'obj', new Uint8Array(0)).ok).toBe(false);
    });
});
