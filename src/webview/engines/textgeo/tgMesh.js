/* Mesh tools for .stl, .ply, .obj, .glb and .gltf: scale (uniform or per axis), rotate in 90 degree steps, translate, centre on
 * the origin, flip normals, and weld duplicate vertices (the number of duplicates is shown). The model is read into a triangle list
 * by the converter (meshConvert.js) and written as a new file: STL, OBJ, PLY, GLB or glTF. Colours, materials and texture
 * coordinates are not kept. No DOM.
 * Exposes load(ext, bytes), the operations (each returns a new model), stats(model) and write(model, format). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('../convert/meshConvert.js'), require('./tgKit.js'));
    else root.UVTgMesh = factory(root.UVMeshConvert, root.UVTgKit);
})(typeof self !== 'undefined' ? self : this, function (Convert, Kit) {
    'use strict';

    const { fail, EditError } = Kit;
    const EXTENSIONS = ['stl', 'ply', 'obj', 'glb', 'gltf'];
    const FORMATS = [
        { format: 'stl', label: 'Binary STL (.stl)', ext: 'stl' }, { format: 'stl-ascii', label: 'ASCII STL (.stl)', ext: 'stl' },
        { format: 'obj', label: 'OBJ (.obj)', ext: 'obj' }, { format: 'ply', label: 'ASCII PLY (.ply)', ext: 'ply' },
        { format: 'glb', label: 'GLB (.glb)', ext: 'glb' }, { format: 'gltf', label: 'glTF (.gltf)', ext: 'gltf' },
    ];

    /** Reads mesh bytes. Returns { tris: Float64Array, notes: string[] }; throws EditError. */
    function load(ext, bytes) {
        if (!EXTENSIONS.includes(ext)) fail('This file type is not supported here.');
        if (!(bytes instanceof Uint8Array)) fail('The file has no data.');
        const notes = new Set();
        try {
            const tris = Convert.readMesh(ext, bytes, notes);
            if (!tris.length) fail('The model has no triangles.');
            return { tris, notes: Array.from(notes) };
        } catch (error) {
            if (error instanceof EditError) throw error;
            if (error && error.name === 'MeshError') fail(error.message);
            if (error instanceof RangeError) fail('The model is too large to edit here.');
            throw error;
        }
    }

    const num = (v, label) => {
        const n = typeof v === 'number' ? v : Number(String(v).trim());
        if (String(v).trim() === '' || !Number.isFinite(n)) fail(label + ' must be a number.');
        if (Math.abs(n) > 1e12) fail(label + ' is too large.');
        return n;
    };

    function bounds(tris) {
        const lo = [Infinity, Infinity, Infinity];
        const hi = [-Infinity, -Infinity, -Infinity];
        for (let i = 0; i < tris.length; i += 3) for (let a = 0; a < 3; a++) { const v = tris[i + a]; if (v < lo[a]) lo[a] = v; if (v > hi[a]) hi[a] = v; }
        return { lo, hi };
    }

    function keyOf(tris, i) { return Math.fround(tris[i]) + ',' + Math.fround(tris[i + 1]) + ',' + Math.fround(tris[i + 2]); }

    /** Counts: triangles, vertices written per triangle, distinct vertices, size of the bounding box. */
    function stats(tris) {
        const seen = new Set();
        for (let i = 0; i < tris.length; i += 3) seen.add(keyOf(tris, i));
        const { lo, hi } = bounds(tris);
        const total = tris.length / 3;
        return { triangles: tris.length / 9, vertices: total, distinct: seen.size, duplicates: total - seen.size, size: [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]], min: lo, max: hi };
    }

    function flip(tris) {
        const out = Float64Array.from(tris);
        for (let t = 0; t < out.length; t += 9) for (let a = 0; a < 3; a++) { const x = out[t + 3 + a]; out[t + 3 + a] = out[t + 6 + a]; out[t + 6 + a] = x; }
        return out;
    }

    /** Applies one operation: scale {x,y,z}, rotate {axis, steps}, translate {x,y,z}, center, flip, weld {tolerance}. Returns { tris, warnings }. */
    function apply(tris, op) {
        const warnings = [];
        let out;
        switch (op.type) {
            case 'scale': {
                const s = [num(op.x, 'Scale X'), num(op.y, 'Scale Y'), num(op.z, 'Scale Z')];
                if (s.some((v) => v === 0)) fail('A scale of 0 would flatten the model.');
                out = Float64Array.from(tris, (v, i) => v * s[i % 3]);
                if (s[0] * s[1] * s[2] < 0) { out = flip(out); warnings.push('A negative scale mirrors the model; the triangle order was flipped to keep the faces pointing outward.'); }
                break;
            }
            case 'rotate': {
                const axis = ['x', 'y', 'z'].indexOf(op.axis);
                if (axis < 0 || !Number.isInteger(op.steps)) fail('Choose an axis and a number of 90 degree steps.');
                const k = ((op.steps % 4) + 4) % 4;
                const [a, b] = [(axis + 1) % 3, (axis + 2) % 3];
                out = Float64Array.from(tris);
                for (let i = 0; i < out.length; i += 3) {
                    let p = out[i + a]; let q = out[i + b];
                    for (let n = 0; n < k; n++) { const t = p; p = -q; q = t; }
                    out[i + a] = p === 0 ? 0 : p; out[i + b] = q === 0 ? 0 : q;
                }
                break;
            }
            case 'translate': {
                const d = [num(op.x, 'Move X'), num(op.y, 'Move Y'), num(op.z, 'Move Z')];
                out = Float64Array.from(tris, (v, i) => v + d[i % 3]);
                break;
            }
            case 'center': {
                const { lo, hi } = bounds(tris);
                const c = lo.map((v, i) => (v + hi[i]) / 2);
                out = Float64Array.from(tris, (v, i) => v - c[i % 3]);
                break;
            }
            case 'flip': out = flip(tris); break;
            case 'weld': {
                const tol = num(op.tolerance, 'Tolerance');
                if (tol < 0) fail('Tolerance cannot be negative.');
                const snap = (v) => (tol === 0 ? v : Math.round(v / tol) * tol);
                const snapped = Float64Array.from(tris, snap);
                const keep = [];
                for (let t = 0; t < snapped.length; t += 9) {
                    const A = keyOf(snapped, t); const B = keyOf(snapped, t + 3); const C = keyOf(snapped, t + 6);
                    if (A !== B && B !== C && A !== C) for (let i = 0; i < 9; i++) keep.push(snapped[t + i]);
                }
                if (!keep.length) fail('Welding at this tolerance would remove every triangle.');
                out = Float64Array.from(keep);
                const removed = (snapped.length - keep.length) / 9;
                if (removed) warnings.push(removed + ' degenerate triangles were removed.');
                break;
            }
            default: fail('Unknown change.');
        }
        return { tris: out, warnings };
    }

    // ---- writers (STL binary is built here; ASCII STL, OBJ and PLY come from the converter) ---------------

    function stlBinary(tris) {
        const n = tris.length / 9;
        const buf = new ArrayBuffer(84 + n * 50);
        const dv = new DataView(buf);
        dv.setUint32(80, n, true);
        for (let t = 0; t < n; t++) {
            const o = 84 + t * 50; const p = t * 9;
            const ux = tris[p + 3] - tris[p]; const uy = tris[p + 4] - tris[p + 1]; const uz = tris[p + 5] - tris[p + 2];
            const vx = tris[p + 6] - tris[p]; const vy = tris[p + 7] - tris[p + 1]; const vz = tris[p + 8] - tris[p + 2];
            let nx = uy * vz - uz * vy; let ny = uz * vx - ux * vz; let nz = ux * vy - uy * vx;
            const len = Math.hypot(nx, ny, nz) || 1;
            nx /= len; ny /= len; nz /= len;
            [nx, ny, nz].forEach((v, i) => dv.setFloat32(o + i * 4, v, true));
            for (let i = 0; i < 9; i++) dv.setFloat32(o + 12 + i * 4, tris[p + i], true);
        }
        return new Uint8Array(buf);
    }

    function indexedMesh(tris) {
        const map = new Map();
        const positions = [];
        const indices = [];
        for (let i = 0; i < tris.length; i += 3) {
            const k = keyOf(tris, i);
            let id = map.get(k);
            if (id === undefined) { id = map.size; map.set(k, id); positions.push(Math.fround(tris[i]), Math.fround(tris[i + 1]), Math.fround(tris[i + 2])); }
            indices.push(id);
        }
        return { positions: Float32Array.from(positions), indices: Uint32Array.from(indices), count: map.size };
    }

    function gltfParts(tris) {
        const { positions, indices, count } = indexedMesh(tris);
        const lo = [Infinity, Infinity, Infinity]; const hi = [-Infinity, -Infinity, -Infinity];
        for (let i = 0; i < positions.length; i++) { const a = i % 3; if (positions[i] < lo[a]) lo[a] = positions[i]; if (positions[i] > hi[a]) hi[a] = positions[i]; }
        const bin = new Uint8Array(positions.byteLength + indices.byteLength);
        bin.set(new Uint8Array(positions.buffer), 0);
        bin.set(new Uint8Array(indices.buffer), positions.byteLength);
        const json = {
            asset: { version: '2.0', generator: 'FileGrix' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
            meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, mode: 4 }] }],
            accessors: [{ bufferView: 0, componentType: 5126, count, type: 'VEC3', min: lo, max: hi }, { bufferView: 1, componentType: 5125, count: indices.length, type: 'SCALAR' }],
            bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: positions.byteLength, target: 34962 }, { buffer: 0, byteOffset: positions.byteLength, byteLength: indices.byteLength, target: 34963 }],
            buffers: [{ byteLength: bin.length }],
        };
        return { json, bin };
    }

    function glb(tris) {
        const { json, bin } = gltfParts(tris);
        const enc = new TextEncoder().encode(JSON.stringify(json));
        const jsonLen = (enc.length + 3) & ~3;
        const binLen = (bin.length + 3) & ~3;
        const out = new Uint8Array(12 + 8 + jsonLen + 8 + binLen);
        const dv = new DataView(out.buffer);
        dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true);
        dv.setUint32(12, jsonLen, true); dv.setUint32(16, 0x4e4f534a, true);
        out.fill(0x20, 20, 20 + jsonLen); out.set(enc, 20);
        const b = 20 + jsonLen;
        dv.setUint32(b, binLen, true); dv.setUint32(b + 4, 0x004e4942, true);
        out.set(bin, b + 8);
        return out;
    }

    function gltfEmbedded(tris) {
        const { json, bin } = gltfParts(tris);
        let s = '';
        for (let i = 0; i < bin.length; i += 8192) s += String.fromCharCode.apply(null, bin.subarray(i, Math.min(bin.length, i + 8192)));
        json.buffers[0].uri = 'data:application/octet-stream;base64,' + btoa(s);
        return new TextEncoder().encode(JSON.stringify(json));
    }

    /** Writes the model. Returns { data, ext, warnings }; throws EditError. */
    function write(tris, format) {
        const target = FORMATS.find((f) => f.format === format);
        if (!target) fail('Choose a different file format.');
        if (format === 'glb') return { data: glb(tris), ext: 'glb', warnings: ['Colours, materials and texture coordinates are not kept.'] };
        if (format === 'gltf') return { data: gltfEmbedded(tris), ext: 'gltf', warnings: ['Colours, materials and texture coordinates are not kept. The data is stored inside the file.'] };
        const stl = stlBinary(tris);
        if (format === 'stl') return { data: stl, ext: 'stl', warnings: ['STL keeps triangles only, with 32-bit numbers.'] };
        const r = Convert.convert('stl', format, stl);
        if (!r.ok) fail(r.error.message);
        return { data: r.data, ext: r.ext, warnings: r.warnings };
    }

    return { EXTENSIONS, FORMATS, load, apply, stats, write };
});
