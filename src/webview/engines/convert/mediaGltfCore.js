/* glTF packing: .gltf (JSON, buffers as data URIs) to .glb (one binary file) and back, and a plain triangle list (from the mesh
 * readers) to either. Pure logic, no DOM. Buffers that point at outside files are refused, since nothing is fetched. The input is
 * hostile: byte, buffer and triangle caps apply and every chunk length is bounds checked. Classic script (window.UVMediaGltfCore)
 * and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVMediaGltfCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const LIMITS = Object.freeze({ MAX_BYTES: 96 * 1024 * 1024, MAX_BUFFERS: 256, MAX_TRIANGLES: 1000000 });
    const MAGIC = 0x46546c67; const JSON_CHUNK = 0x4e4f534a; const BIN_CHUNK = 0x004e4942;

    class GltfError extends Error { constructor(code, message) { super(message); this.name = 'GltfError'; this.code = code; } }
    const fail = (message, code) => { throw new GltfError(code || 'invalid', message); };

    const utf8 = (s) => new TextEncoder().encode(s);
    const align4 = (n) => (n + 3) & ~3;

    function base64Decode(b64) {
        const clean = b64.replace(/\s+/g, '');
        if (clean.length > LIMITS.MAX_BYTES * 1.4) fail('A buffer is larger than the conversion limit.', 'too-large');
        let bin;
        try { bin = atob(clean); } catch { return fail('A buffer holds data that is not valid base64.'); }
        const out = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return out;
    }

    function base64Encode(bytes) {
        let s = '';
        for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(bytes.length, i + 8192)));
        return btoa(s);
    }

    /** Splits a GLB into { json, bin }. */
    function unpackGlb(bytes) {
        if (bytes.length < 20) fail('The GLB file is too short.');
        if (bytes.length > LIMITS.MAX_BYTES) fail('The file is larger than the ' + Math.round(LIMITS.MAX_BYTES / 1048576) + ' MB conversion limit.', 'too-large');
        const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        if (dv.getUint32(0, true) !== MAGIC) fail('This is not a GLB file: the "glTF" marker is missing.');
        if (dv.getUint32(4, true) !== 2) fail('Only GLB version 2 is supported.', 'unsupported');
        let pos = 12; let jsonText = null; let bin = null;
        while (pos + 8 <= bytes.length) {
            const len = dv.getUint32(pos, true); const type = dv.getUint32(pos + 4, true);
            if (pos + 8 + len > bytes.length) fail('The GLB file is cut short.');
            if (type === JSON_CHUNK && jsonText === null) jsonText = new TextDecoder('utf-8').decode(bytes.subarray(pos + 8, pos + 8 + len));
            else if (type === BIN_CHUNK && bin === null) bin = bytes.subarray(pos + 8, pos + 8 + len);
            pos += 8 + align4(len);
        }
        if (jsonText === null) fail('The GLB file has no JSON part.');
        let json;
        try { json = JSON.parse(jsonText); } catch { return fail('The GLB JSON part is not valid JSON.'); }
        if (!json || typeof json !== 'object' || !json.asset) fail('This is not a glTF file: the "asset" entry is missing.');
        return { json, bin };
    }

    function packGlb(json, bin) {
        const j = utf8(JSON.stringify(json));
        const jl = align4(j.length); const bl = bin ? align4(bin.length) : 0;
        const total = 12 + 8 + jl + (bin ? 8 + bl : 0);
        if (total > 0xffffffff) fail('The model is too large for a GLB file.', 'too-large');
        const out = new Uint8Array(total); const dv = new DataView(out.buffer);
        dv.setUint32(0, MAGIC, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
        dv.setUint32(12, jl, true); dv.setUint32(16, JSON_CHUNK, true); out.fill(0x20, 20, 20 + jl); out.set(j, 20);
        if (bin) { const at = 20 + jl; dv.setUint32(at, bl, true); dv.setUint32(at + 4, BIN_CHUNK, true); out.set(bin, at + 8); }
        return out;
    }

    function readJson(bytes) {
        if (bytes.length > LIMITS.MAX_BYTES) fail('The file is larger than the ' + Math.round(LIMITS.MAX_BYTES / 1048576) + ' MB conversion limit.', 'too-large');
        let json;
        try { json = JSON.parse(new TextDecoder('utf-8').decode(bytes)); } catch { return fail('This is not valid glTF: the JSON cannot be read.'); }
        if (!json || typeof json !== 'object' || !json.asset) fail('This is not a glTF file: the "asset" entry is missing.');
        return json;
    }

    /** .gltf bytes to .glb: all data-URI buffers are joined into the one binary part. Returns { data, notes }. */
    function gltfToGlb(bytes) {
        const json = readJson(bytes);
        const notes = [];
        const buffers = Array.isArray(json.buffers) ? json.buffers : [];
        if (buffers.length > LIMITS.MAX_BUFFERS) fail('The model has too many buffers.', 'too-large');
        const datas = buffers.map((b, i) => {
            if (!b || typeof b !== 'object') return fail('Buffer ' + i + ' is invalid.');
            if (typeof b.uri !== 'string') return fail('Buffer ' + i + ' has no data.');
            const m = /^data:[^,]*;base64,(.*)$/s.exec(b.uri);
            if (!m) return fail('Buffer ' + i + ' points at an outside file. Only buffers stored inside the file can be packed here.', 'unsupported');
            return base64Decode(m[1]);
        });
        const offsets = []; let total = 0;
        for (const d of datas) { offsets.push(total); total += align4(d.length); if (total > LIMITS.MAX_BYTES) fail('The buffers are larger than the conversion limit.', 'too-large'); }
        const bin = new Uint8Array(total);
        datas.forEach((d, i) => bin.set(d, offsets[i]));
        for (const v of Array.isArray(json.bufferViews) ? json.bufferViews : []) {
            if (!v || typeof v !== 'object' || !Number.isInteger(v.buffer) || v.buffer < 0 || v.buffer >= datas.length) fail('A buffer view points at a buffer that does not exist.');
            v.byteOffset = (v.byteOffset || 0) + offsets[v.buffer];
            v.buffer = 0;
        }
        if (datas.length) json.buffers = [{ byteLength: total }]; else delete json.buffers;
        if ((json.images || []).some((im) => im && typeof im.uri === 'string' && !im.uri.startsWith('data:'))) notes.push('Pictures stored in separate files are still named by file name and must stay next to the new file.');
        return { data: packGlb(json, datas.length ? bin : null), notes };
    }

    /** .glb bytes to .gltf with the binary part as a base64 data URI. Returns { data, notes }. */
    function glbToGltf(bytes) {
        const { json, bin } = unpackGlb(bytes);
        const notes = ['The binary data is stored as text inside the .gltf file, which makes the file about a third larger.'];
        if (bin) {
            if (!Array.isArray(json.buffers) || !json.buffers[0]) fail('The GLB has binary data but no buffer entry for it.');
            json.buffers[0] = Object.assign({}, json.buffers[0], { uri: 'data:application/octet-stream;base64,' + base64Encode(bin), byteLength: bin.length });
        }
        return { data: utf8(JSON.stringify(json, null, 2) + '\n'), notes };
    }

    /** A triangle list (9 numbers per triangle) as one glTF mesh with flat normals. Returns { data, notes }. */
    function trianglesToGltf(tris, binary) {
        const count = tris.length / 9;
        if (!Number.isInteger(count) || count < 1) fail('The model has no triangles to write.');
        if (count > LIMITS.MAX_TRIANGLES) fail('This model has ' + count + ' triangles, more than the ' + LIMITS.MAX_TRIANGLES + ' that are converted here.', 'too-large');
        const verts = count * 3;
        const pos = new Float32Array(verts * 3); const nor = new Float32Array(verts * 3);
        const min = [Infinity, Infinity, Infinity]; const max = [-Infinity, -Infinity, -Infinity];
        for (let t = 0; t < count; t++) {
            const o = t * 9;
            const ux = tris[o + 3] - tris[o]; const uy = tris[o + 4] - tris[o + 1]; const uz = tris[o + 5] - tris[o + 2];
            const vx = tris[o + 6] - tris[o]; const vy = tris[o + 7] - tris[o + 1]; const vz = tris[o + 8] - tris[o + 2];
            let nx = uy * vz - uz * vy; let ny = uz * vx - ux * vz; let nz = ux * vy - uy * vx;
            const len = Math.hypot(nx, ny, nz);
            if (len > 0 && Number.isFinite(len)) { nx /= len; ny /= len; nz /= len; } else { nx = 0; ny = 0; nz = 1; }
            for (let k = 0; k < 3; k++) {
                for (let c = 0; c < 3; c++) {
                    const v = Math.fround(tris[o + k * 3 + c]);
                    pos[(t * 3 + k) * 3 + c] = v;
                    if (v < min[c]) min[c] = v;
                    if (v > max[c]) max[c] = v;
                }
                nor[(t * 3 + k) * 3] = nx; nor[(t * 3 + k) * 3 + 1] = ny; nor[(t * 3 + k) * 3 + 2] = nz;
            }
        }
        const bin = new Uint8Array(pos.byteLength + nor.byteLength);
        bin.set(new Uint8Array(pos.buffer), 0); bin.set(new Uint8Array(nor.buffer), pos.byteLength);
        const json = {
            asset: { version: '2.0', generator: 'FileGrix' },
            scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
            meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, mode: 4 }] }],
            accessors: [
                { bufferView: 0, componentType: 5126, count: verts, type: 'VEC3', min, max },
                { bufferView: 1, componentType: 5126, count: verts, type: 'VEC3' },
            ],
            bufferViews: [
                { buffer: 0, byteOffset: 0, byteLength: pos.byteLength, target: 34962 },
                { buffer: 0, byteOffset: pos.byteLength, byteLength: nor.byteLength, target: 34962 },
            ],
            buffers: [{ byteLength: bin.length }],
        };
        const notes = ['Each triangle gets its own corners and a flat normal worked out from its shape; shared corners, colours, materials and texture coordinates are not written.'];
        if (!binary) {
            json.buffers[0].uri = 'data:application/octet-stream;base64,' + base64Encode(bin);
            notes.push('The binary data is stored as text inside the .gltf file, which makes the file about a third larger.');
            return { data: utf8(JSON.stringify(json, null, 2) + '\n'), notes };
        }
        return { data: packGlb(json, bin), notes };
    }

    return { LIMITS, GltfError, gltfToGlb, glbToGltf, trianglesToGltf, unpackGlb, packGlb };
});
