/* Mesh conversion between STL, OBJ, PLY and glTF/GLB. Pure logic, no DOM, no three.js.
 *
 * Every reader builds one list of triangles, a Float64Array of 9 numbers per triangle (x1 y1 z1 x2 y2 z2 x3 y3 z3), and a set of
 * plain sentences about what the file held that a triangle list cannot keep (colours, materials, normals, texture coordinates).
 * The writers turn that list into STL (binary or ASCII), OBJ or PLY (ASCII). The files are hostile input: byte, triangle, vertex
 * and node limits apply, indexes are bounds checked, nothing is fetched (a glTF that points at an outside file is refused) and no
 * code runs. A conversion either succeeds with a list of warnings or fails with one plain sentence.
 *
 * Classic script (window.UVMeshConvert) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVMeshConvert = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const LIMITS = Object.freeze({ MAX_BYTES: 96 * 1024 * 1024, MAX_TRIANGLES: 1000000, MAX_ASCII_TRIANGLES: 400000, MAX_VERTICES: 3000000, MAX_NODES: 20000, MAX_DEPTH: 64 });

    class MeshError extends Error { constructor(code, message) { super(message); this.name = 'MeshError'; this.code = code; } }
    const fail = (message, code) => { throw new MeshError(code || 'invalid', message); };

    const SOURCES = Object.freeze(['stl', 'obj', 'ply', 'gltf', 'glb']);
    const TARGETS = Object.freeze({
        'stl-binary': { label: 'Binary STL (.stl)', ext: 'stl' },
        'stl-ascii': { label: 'ASCII STL (.stl)', ext: 'stl' },
        obj: { label: 'OBJ (.obj)', ext: 'obj' },
        ply: { label: 'ASCII PLY (.ply)', ext: 'ply' },
    });

    const latin1 = (bytes, from, to) => { let s = ''; for (let i = from; i < to; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(to, i + 8192))); return s; };
    const num = (s) => { const v = Number(s); return Number.isFinite(v) ? v : null; };

    /** True when the bytes are a binary STL: the length matches 84 + 50 bytes per triangle. */
    function isBinaryStl(bytes) {
        if (bytes.length < 84) return false;
        const n = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(80, true);
        return 84 + n * 50 === bytes.length;
    }

    // ================================================================ readers

    function readStl(bytes, notes) {
        if (isBinaryStl(bytes)) {
            const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
            const n = dv.getUint32(80, true);
            if (n === 0) fail('The STL file holds no triangles.');
            if (n > LIMITS.MAX_TRIANGLES) fail('The model has more than ' + LIMITS.MAX_TRIANGLES + ' triangles, which is over the conversion limit.', 'too-large');
            const tris = new Float64Array(n * 9);
            for (let t = 0; t < n; t++) {
                const base = 84 + t * 50 + 12;
                for (let k = 0; k < 9; k++) {
                    const v = dv.getFloat32(base + k * 4, true);
                    if (!Number.isFinite(v)) fail('Triangle ' + (t + 1) + ' has a coordinate that is not a number.');
                    tris[t * 9 + k] = v;
                }
                if (dv.getUint16(base + 36, true) !== 0) notes.add('The per-triangle attribute bytes of the STL file (used by some tools for colour) are dropped.');
            }
            return tris;
        }
        const text = latin1(bytes, 0, bytes.length);
        if (!/^\s*solid\b/i.test(text)) fail('This is not an STL file: it is neither binary STL nor text that starts with "solid".');
        const out = [];
        const re = /\bvertex\s+(\S+)\s+(\S+)\s+(\S+)/gi;
        let m;
        while ((m = re.exec(text)) !== null) {
            const x = num(m[1]); const y = num(m[2]); const z = num(m[3]);
            if (x === null || y === null || z === null) fail('A vertex line holds a value that is not a number.');
            out.push(x, y, z);
            if (out.length / 9 > LIMITS.MAX_TRIANGLES) fail('The model has more than ' + LIMITS.MAX_TRIANGLES + ' triangles, which is over the conversion limit.', 'too-large');
        }
        if (out.length === 0) fail('The STL file holds no triangles.');
        if (out.length % 9 !== 0) fail('The STL file is cut short: a triangle has fewer than three vertices.');
        return Float64Array.from(out);
    }

    function readObj(bytes, notes) {
        const text = new TextDecoder('utf-8').decode(bytes);
        const verts = [];
        const out = [];
        let polygons = false;
        const seen = new Set();
        let lineNo = 0;
        for (const raw of text.split(/\r\n|\n|\r/)) {
            lineNo++;
            const line = raw.trim();
            if (line === '' || line[0] === '#') continue;
            const parts = line.split(/\s+/);
            const key = parts[0];
            if (key === 'v') {
                if (parts.length < 4) fail('Line ' + lineNo + ': a vertex needs three numbers.');
                const x = num(parts[1]); const y = num(parts[2]); const z = num(parts[3]);
                if (x === null || y === null || z === null) fail('Line ' + lineNo + ': a vertex holds a value that is not a number.');
                if (verts.length / 3 >= LIMITS.MAX_VERTICES) fail('The model has more than ' + LIMITS.MAX_VERTICES + ' vertices, which is over the conversion limit.', 'too-large');
                verts.push(x, y, z);
                if (parts.length >= 7) seen.add('vertex colours');
            } else if (key === 'f') {
                if (parts.length < 4) fail('Line ' + lineNo + ': a face needs at least three corners.');
                const count = verts.length / 3;
                const idx = parts.slice(1).map((p) => {
                    const first = p.split('/')[0];
                    const i = Number(first);
                    if (!Number.isInteger(i) || i === 0) fail('Line ' + lineNo + ': a face index is not a valid number.');
                    const at = i > 0 ? i - 1 : count + i;
                    if (at < 0 || at >= count) fail('Line ' + lineNo + ': a face points at vertex ' + i + ', which does not exist.');
                    return at;
                });
                if (idx.length > 3) polygons = true;
                for (let k = 1; k + 1 < idx.length; k++) {
                    for (const at of [idx[0], idx[k], idx[k + 1]]) out.push(verts[at * 3], verts[at * 3 + 1], verts[at * 3 + 2]);
                }
                if (out.length / 9 > LIMITS.MAX_TRIANGLES) fail('The model has more than ' + LIMITS.MAX_TRIANGLES + ' triangles, which is over the conversion limit.', 'too-large');
            } else if (key === 'vn') seen.add('normals');
            else if (key === 'vt') seen.add('texture coordinates');
            else if (key === 'mtllib' || key === 'usemtl') seen.add('materials');
            else if (key === 'o' || key === 'g' || key === 's') seen.add('object and group names');
            else if (key === 'l' || key === 'p') seen.add('lines and points');
        }
        if (out.length === 0) fail('The OBJ file holds no faces.');
        if (polygons) notes.add('Faces with more than three corners are split into triangles.');
        if (seen.size) notes.add('Dropped from the OBJ file: ' + Array.from(seen).join(', ') + '.');
        return Float64Array.from(out);
    }

    const PLY_SIZES = { char: 1, int8: 1, uchar: 1, uint8: 1, short: 2, int16: 2, ushort: 2, uint16: 2, int: 4, int32: 4, uint: 4, uint32: 4, float: 4, float32: 4, double: 8, float64: 8 };

    function readPly(bytes, notes) {
        const marker = 'end_header';
        const head = latin1(bytes, 0, Math.min(bytes.length, 65536));
        const at = head.indexOf(marker);
        if (!head.startsWith('ply') || at < 0) fail('This is not a PLY file: the header is missing or too long.');
        let bodyStart = at + marker.length;
        if (bytes[bodyStart] === 13) bodyStart++;
        if (bytes[bodyStart] === 10) bodyStart++;
        const lines = head.slice(0, at).split(/\r\n|\n|\r/).map((l) => l.trim()).filter(Boolean);
        let format = '';
        const elements = [];
        for (const line of lines) {
            const p = line.split(/\s+/);
            if (p[0] === 'format') format = p[1];
            else if (p[0] === 'element') {
                const count = Number(p[2]);
                if (!Number.isInteger(count) || count < 0) fail('The PLY header has an invalid element count.');
                elements.push({ name: p[1], count, props: [] });
            } else if (p[0] === 'property' && elements.length) {
                const el = elements[elements.length - 1];
                if (p[1] === 'list') {
                    if (!(p[2] in PLY_SIZES) || !(p[3] in PLY_SIZES)) fail('The PLY header uses a property type that is not known.');
                    el.props.push({ name: p[4], list: true, countType: p[2], type: p[3] });
                } else {
                    if (!(p[1] in PLY_SIZES)) fail('The PLY header uses a property type that is not known.');
                    el.props.push({ name: p[2], list: false, type: p[1] });
                }
            }
        }
        if (!['ascii', 'binary_little_endian', 'binary_big_endian'].includes(format)) fail('The PLY format "' + format + '" is not supported.');
        const vertexEl = elements.find((e) => e.name === 'vertex');
        const faceEl = elements.find((e) => e.name === 'face');
        if (!vertexEl || !faceEl) fail('The PLY file has no faces. Point clouds cannot be converted to a triangle mesh.');
        if (vertexEl.count > LIMITS.MAX_VERTICES) fail('The model has more than ' + LIMITS.MAX_VERTICES + ' vertices, which is over the conversion limit.', 'too-large');
        if (faceEl.count > LIMITS.MAX_TRIANGLES) fail('The model has more than ' + LIMITS.MAX_TRIANGLES + ' faces, which is over the conversion limit.', 'too-large');
        const ix = vertexEl.props.findIndex((p) => p.name === 'x'); const iy = vertexEl.props.findIndex((p) => p.name === 'y'); const iz = vertexEl.props.findIndex((p) => p.name === 'z');
        if (ix < 0 || iy < 0 || iz < 0) fail('The PLY vertices have no x, y and z properties.');
        if (vertexEl.props.length > 3) notes.add('Dropped from the PLY file: vertex colours, normals and other vertex properties.');
        const faceList = faceEl.props.findIndex((p) => p.list && (p.name === 'vertex_indices' || p.name === 'vertex_index'));
        if (faceList < 0) fail('The PLY faces have no vertex_indices list.');
        if (faceEl.props.length > 1) notes.add('Dropped from the PLY file: face colours and other face properties.');

        const verts = new Float64Array(vertexEl.count * 3);
        const out = [];
        let polygons = false;
        let readFace = 0;
        const ascii = format === 'ascii';
        let tokens = null; let ti = 0;
        const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const little = format === 'binary_little_endian';
        let pos = bodyStart;
        if (ascii) tokens = latin1(bytes, bodyStart, bytes.length).split(/\s+/).filter(Boolean);
        const read = (type) => {
            if (ascii) {
                if (ti >= tokens.length) fail('The PLY file is cut short.');
                const v = Number(tokens[ti++]);
                if (!Number.isFinite(v)) fail('The PLY file holds a value that is not a number.');
                return v;
            }
            const size = PLY_SIZES[type];
            if (pos + size > bytes.length) fail('The PLY file is cut short.');
            let v;
            switch (type) {
                case 'char': case 'int8': v = dv.getInt8(pos); break;
                case 'uchar': case 'uint8': v = dv.getUint8(pos); break;
                case 'short': case 'int16': v = dv.getInt16(pos, little); break;
                case 'ushort': case 'uint16': v = dv.getUint16(pos, little); break;
                case 'int': case 'int32': v = dv.getInt32(pos, little); break;
                case 'uint': case 'uint32': v = dv.getUint32(pos, little); break;
                case 'float': case 'float32': v = dv.getFloat32(pos, little); break;
                default: v = dv.getFloat64(pos, little);
            }
            pos += size;
            return v;
        };
        for (const el of elements) {
            for (let r = 0; r < el.count; r++) {
                const row = [];
                for (let p = 0; p < el.props.length; p++) {
                    const prop = el.props[p];
                    if (!prop.list) { const v = read(prop.type); row.push(v); continue; }
                    const n = read(prop.countType);
                    if (!Number.isInteger(n) || n < 0 || n > 1024) fail('The PLY file has a list with an invalid length.');
                    const items = [];
                    for (let k = 0; k < n; k++) items.push(read(prop.type));
                    row.push(items);
                }
                if (el === vertexEl) {
                    const x = row[ix]; const y = row[iy]; const z = row[iz];
                    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) fail('A PLY vertex holds a value that is not a number.');
                    verts[r * 3] = x; verts[r * 3 + 1] = y; verts[r * 3 + 2] = z;
                } else if (el === faceEl) {
                    const idx = row[faceList];
                    if (idx.length < 3) fail('A PLY face has fewer than three corners.');
                    for (const i of idx) if (!Number.isInteger(i) || i < 0 || i >= vertexEl.count) fail('A PLY face points at vertex ' + i + ', which does not exist.');
                    if (idx.length > 3) polygons = true;
                    for (let k = 1; k + 1 < idx.length; k++) {
                        for (const i of [idx[0], idx[k], idx[k + 1]]) out.push(verts[i * 3], verts[i * 3 + 1], verts[i * 3 + 2]);
                    }
                    readFace++;
                    if (out.length / 9 > LIMITS.MAX_TRIANGLES) fail('The model has more than ' + LIMITS.MAX_TRIANGLES + ' triangles, which is over the conversion limit.', 'too-large');
                }
            }
            if (el === faceEl) break;
        }
        if (readFace === 0) fail('The PLY file holds no faces.');
        if (polygons) notes.add('Faces with more than three corners are split into triangles.');
        return Float64Array.from(out);
    }

    // ---- glTF / GLB

    const COMPONENT = { 5120: [1, 'getInt8'], 5121: [1, 'getUint8'], 5122: [2, 'getInt16'], 5123: [2, 'getUint16'], 5125: [4, 'getUint32'], 5126: [4, 'getFloat32'] };
    const TYPE_SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };

    function base64Bytes(b64) {
        const clean = b64.replace(/\s+/g, '');
        if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) fail('A glTF buffer is not valid base64.');
        if (typeof atob === 'function') { const s = atob(clean); const out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out; }
        return new Uint8Array(Buffer.from(clean, 'base64'));
    }

    const mul = (a, b) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
    const IDENT = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    function localMatrix(n) {
        if (Array.isArray(n.matrix) && n.matrix.length === 16 && n.matrix.every(Number.isFinite)) return n.matrix;
        const t = Array.isArray(n.translation) && n.translation.length === 3 ? n.translation : [0, 0, 0];
        const q = Array.isArray(n.rotation) && n.rotation.length === 4 ? n.rotation : [0, 0, 0, 1];
        const s = Array.isArray(n.scale) && n.scale.length === 3 ? n.scale : [1, 1, 1];
        if (![...t, ...q, ...s].every(Number.isFinite)) fail('A glTF node has a transform value that is not a number.');
        const [x, y, z, w] = q;
        return [
            (1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + z * w) * s[0], 2 * (x * z - y * w) * s[0], 0,
            2 * (x * y - z * w) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + x * w) * s[1], 0,
            2 * (x * z + y * w) * s[2], 2 * (y * z - x * w) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0,
            t[0], t[1], t[2], 1,
        ];
    }

    function readGltf(bytes, notes, isGlb) {
        let json; let bin = null;
        if (isGlb) {
            if (bytes.length < 20) fail('The GLB file is too short.');
            const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
            if (dv.getUint32(0, true) !== 0x46546c67) fail('This is not a GLB file: the "glTF" marker is missing.');
            let pos = 12; let jsonText = null;
            while (pos + 8 <= bytes.length) {
                const len = dv.getUint32(pos, true); const type = dv.getUint32(pos + 4, true);
                if (pos + 8 + len > bytes.length) fail('The GLB file is cut short.');
                if (type === 0x4e4f534a && jsonText === null) jsonText = new TextDecoder('utf-8').decode(bytes.subarray(pos + 8, pos + 8 + len));
                else if (type === 0x004e4942 && bin === null) bin = bytes.subarray(pos + 8, pos + 8 + len);
                pos += 8 + len + ((4 - (len % 4)) % 4);
            }
            if (jsonText === null) fail('The GLB file has no JSON part.');
            try { json = JSON.parse(jsonText); } catch { fail('The GLB JSON part is not valid JSON.'); }
        } else {
            try { json = JSON.parse(new TextDecoder('utf-8').decode(bytes)); } catch { fail('This is not valid glTF: the JSON cannot be read.'); }
        }
        if (!json || typeof json !== 'object' || !json.asset) fail('This is not a glTF file: the "asset" entry is missing.');
        const used = Array.isArray(json.extensionsUsed) ? json.extensionsUsed : [];
        const required = Array.isArray(json.extensionsRequired) ? json.extensionsRequired : [];
        for (const ext of required) if (/draco|meshopt|quantiz/i.test(String(ext))) fail('This glTF uses ' + String(ext).slice(0, 60) + ' compression, which is not decoded here.', 'unsupported');
        const buffers = (json.buffers || []).map((b, i) => {
            if (!b || typeof b !== 'object') fail('Buffer ' + i + ' is invalid.');
            if (typeof b.uri === 'string') {
                const m = /^data:[^,]*;base64,(.*)$/s.exec(b.uri);
                if (!m) fail('Buffer ' + i + ' points at an outside file. Only buffers stored inside the file can be read here.', 'unsupported');
                return base64Bytes(m[1]);
            }
            if (i === 0 && bin) return bin;
            return fail('Buffer ' + i + ' has no data.');
        });
        const views = json.bufferViews || [];
        const accessors = json.accessors || [];
        function accessor(index, wantType) {
            const a = accessors[index];
            if (!a || typeof a !== 'object') fail('An accessor index points at nothing.');
            if (a.sparse) fail('Sparse accessors are not supported.', 'unsupported');
            const comp = COMPONENT[a.componentType];
            const width = TYPE_SIZE[a.type];
            if (!comp || !width) fail('An accessor has an unknown type.');
            if (wantType && a.type !== wantType) fail('An accessor has the wrong type.');
            const view = views[a.bufferView];
            if (!view) fail('An accessor has no buffer view.');
            const buf = buffers[view.buffer];
            if (!buf) fail('A buffer view points at a buffer that does not exist.');
            const stride = view.byteStride || comp[0] * width;
            const start = (view.byteOffset || 0) + (a.byteOffset || 0);
            const count = a.count;
            if (!Number.isInteger(count) || count < 0 || count > LIMITS.MAX_VERTICES * 3) fail('An accessor has an invalid count.');
            if (count > 0 && start + stride * (count - 1) + comp[0] * width > buf.length) fail('An accessor reads past the end of its buffer.');
            const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
            const out = new Float64Array(count * width);
            for (let i = 0; i < count; i++) for (let c = 0; c < width; c++) out[i * width + c] = dv[comp[1]](start + i * stride + c * comp[0], true);
            return { data: out, count, width, componentType: a.componentType };
        }
        const out = [];
        let nonTriangle = false;
        function emitMesh(mesh, matrix) {
            for (const prim of mesh.primitives || []) {
                const mode = prim.mode === undefined ? 4 : prim.mode;
                if (mode !== 4) { nonTriangle = true; continue; }
                if (!prim.attributes || prim.attributes.POSITION === undefined) continue;
                const pos = accessor(prim.attributes.POSITION, 'VEC3');
                if (pos.componentType !== 5126) fail('Vertex positions that are not 32-bit floats are not supported.', 'unsupported');
                const index = prim.indices !== undefined ? accessor(prim.indices, 'SCALAR').data : null;
                const n = index ? index.length : pos.count;
                if (n % 3 !== 0) fail('A mesh has an index count that is not a multiple of three.');
                const point = (i) => {
                    if (i >= pos.count || i < 0) fail('A mesh index points at vertex ' + i + ', which does not exist.');
                    const x = pos.data[i * 3]; const y = pos.data[i * 3 + 1]; const z = pos.data[i * 3 + 2];
                    return [matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12], matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13], matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14]];
                };
                for (let k = 0; k < n; k++) { out.push(...point(index ? index[k] : k)); }
                if (out.length / 9 > LIMITS.MAX_TRIANGLES) fail('The model has more than ' + LIMITS.MAX_TRIANGLES + ' triangles, which is over the conversion limit.', 'too-large');
            }
        }
        const nodes = json.nodes || [];
        const meshes = json.meshes || [];
        let visited = 0;
        function walk(i, parent, depth, trail) {
            if (depth > LIMITS.MAX_DEPTH) fail('The glTF scene is nested too deeply.', 'too-deep');
            if (!Number.isInteger(i) || !nodes[i]) fail('A scene points at a node that does not exist.');
            if (trail.has(i)) fail('The glTF nodes contain a loop.');
            if (++visited > LIMITS.MAX_NODES) fail('The glTF has too many nodes.', 'too-large');
            const node = nodes[i];
            const m = mul(parent, localMatrix(node));
            if (node.mesh !== undefined) { if (!meshes[node.mesh]) fail('A node points at a mesh that does not exist.'); emitMesh(meshes[node.mesh], m); }
            trail.add(i);
            for (const c of node.children || []) walk(c, m, depth + 1, trail);
            trail.delete(i);
        }
        const scene = (json.scenes || [])[json.scene || 0];
        if (scene && Array.isArray(scene.nodes)) for (const n of scene.nodes) walk(n, IDENT, 0, new Set());
        else if (meshes.length) for (const mesh of meshes) emitMesh(mesh, IDENT);
        if (out.length === 0) fail('The glTF holds no triangles. Only triangle meshes can be converted.');
        notes.add('Colours, materials, textures, normals and animations are dropped. Only the triangle geometry is kept.');
        if (used.length) notes.add('Extensions used by the file are ignored.');
        if (nonTriangle) notes.add('Meshes drawn as lines, points or strips are skipped.');
        return Float64Array.from(out);
    }

    function readMesh(ext, bytes, notes) {
        switch (ext) {
            case 'stl': return readStl(bytes, notes);
            case 'obj': return readObj(bytes, notes);
            case 'ply': return readPly(bytes, notes);
            case 'gltf': return readGltf(bytes, notes, false);
            case 'glb': return readGltf(bytes, notes, true);
            default: return fail('Files of this type cannot be converted here.', 'unsupported');
        }
    }

    // ================================================================ writers

    const f = (v) => { const s = String(Number(v.toPrecision(9))); return s === '-0' ? '0' : s; };
    const utf8 = (s) => new TextEncoder().encode(s);

    function normal(t, o) {
        const ux = t[o + 3] - t[o]; const uy = t[o + 4] - t[o + 1]; const uz = t[o + 5] - t[o + 2];
        const vx = t[o + 6] - t[o]; const vy = t[o + 7] - t[o + 1]; const vz = t[o + 8] - t[o + 2];
        const nx = uy * vz - uz * vy; const ny = uz * vx - ux * vz; const nz = ux * vy - uy * vx;
        const len = Math.hypot(nx, ny, nz);
        return len > 0 ? [nx / len, ny / len, nz / len] : [0, 0, 0];
    }

    function writeStlBinary(tris) {
        const n = tris.length / 9;
        const out = new Uint8Array(84 + n * 50);
        const dv = new DataView(out.buffer);
        out.set(utf8('Binary STL written by FileGrix'), 0);
        dv.setUint32(80, n, true);
        for (let t = 0; t < n; t++) {
            const base = 84 + t * 50;
            const nm = normal(tris, t * 9);
            for (let k = 0; k < 3; k++) dv.setFloat32(base + k * 4, nm[k], true);
            for (let k = 0; k < 9; k++) dv.setFloat32(base + 12 + k * 4, tris[t * 9 + k], true);
        }
        return out;
    }

    function writeStlAscii(tris) {
        const n = tris.length / 9;
        const lines = ['solid model'];
        for (let t = 0; t < n; t++) {
            const o = t * 9; const nm = normal(tris, o);
            lines.push('  facet normal ' + nm.map(f).join(' '), '    outer loop');
            for (let k = 0; k < 3; k++) lines.push('      vertex ' + f(tris[o + k * 3]) + ' ' + f(tris[o + k * 3 + 1]) + ' ' + f(tris[o + k * 3 + 2]));
            lines.push('    endloop', '  endfacet');
        }
        lines.push('endsolid model');
        return utf8(lines.join('\n') + '\n');
    }

    /** Shares identical corners between triangles. Returns { verts, faces } where faces holds 3 indexes per triangle. */
    function indexed(tris) {
        const map = new Map(); const verts = []; const faces = [];
        for (let i = 0; i < tris.length; i += 3) {
            const key = f(tris[i]) + ' ' + f(tris[i + 1]) + ' ' + f(tris[i + 2]);
            let at = map.get(key);
            if (at === undefined) { at = verts.length; verts.push(key); map.set(key, at); }
            faces.push(at);
        }
        return { verts, faces };
    }

    function writeObj(tris) {
        const { verts, faces } = indexed(tris);
        const lines = ['# OBJ written by FileGrix'];
        for (const v of verts) lines.push('v ' + v);
        for (let i = 0; i < faces.length; i += 3) lines.push('f ' + (faces[i] + 1) + ' ' + (faces[i + 1] + 1) + ' ' + (faces[i + 2] + 1));
        return utf8(lines.join('\n') + '\n');
    }

    function writePly(tris) {
        const { verts, faces } = indexed(tris);
        const lines = ['ply', 'format ascii 1.0', 'comment written by FileGrix', 'element vertex ' + verts.length, 'property float x', 'property float y', 'property float z', 'element face ' + faces.length / 3, 'property list uchar int vertex_indices', 'end_header'];
        for (const v of verts) lines.push(v);
        for (let i = 0; i < faces.length; i += 3) lines.push('3 ' + faces[i] + ' ' + faces[i + 1] + ' ' + faces[i + 2]);
        return utf8(lines.join('\n') + '\n');
    }

    // ================================================================ public API

    /** The targets a source extension can become, as [{ format, label, ext }]. Empty for other extensions. */
    function targetsFor(ext) {
        const from = String(ext || '').toLowerCase();
        if (!SOURCES.includes(from)) return [];
        return Object.keys(TARGETS)
            .filter((k) => !(from === 'obj' && k === 'obj') && !(from === 'ply' && k === 'ply') && !((from === 'gltf' || from === 'glb') && k === 'ply'))
            .map((k) => ({ format: k, label: TARGETS[k].label, ext: TARGETS[k].ext }));
    }

    /** Converts mesh bytes. Returns { ok: true, data, ext, warnings, triangles } or { ok: false, error: { code, message } }. Never throws. */
    function convert(ext, target, bytes) {
        try {
            const from = String(ext || '').toLowerCase();
            if (!SOURCES.includes(from)) fail('Files of this type cannot be converted here.', 'unsupported');
            if (!TARGETS[target]) fail('Choose a different target format.', 'unsupported');
            if (!(bytes instanceof Uint8Array)) fail('The file has no data to convert.');
            if (bytes.length > LIMITS.MAX_BYTES) fail('The file is larger than the ' + Math.round(LIMITS.MAX_BYTES / 1048576) + ' MB conversion limit.', 'too-large');
            const notes = new Set();
            const tris = readMesh(from, bytes, notes);
            const count = tris.length / 9;
            if (target !== 'stl-binary' && count > LIMITS.MAX_ASCII_TRIANGLES) fail('This model has ' + count + ' triangles, too many for a text format. Choose binary STL.', 'too-large');
            if (target === 'stl-binary') notes.add('Binary STL stores 32-bit numbers, so very precise coordinates are rounded.');
            if (target === 'stl-ascii' || target === 'stl-binary') notes.add('STL keeps triangles only: shared corners, names and colours are not stored.');
            if (target === 'obj' || target === 'ply') notes.add('Corners are shared between triangles and written with up to 9 significant digits.');
            const data = target === 'stl-binary' ? writeStlBinary(tris) : target === 'stl-ascii' ? writeStlAscii(tris) : target === 'obj' ? writeObj(tris) : writePly(tris);
            return { ok: true, data, ext: TARGETS[target].ext, warnings: Array.from(notes), triangles: count };
        } catch (e) {
            if (e instanceof MeshError) return { ok: false, error: { code: e.code, message: e.message } };
            if (e instanceof RangeError) return { ok: false, error: { code: 'too-large', message: 'The model is too large to convert here.' } };
            return { ok: false, error: { code: 'internal', message: 'The conversion failed unexpectedly.' } };
        }
    }

    return { LIMITS, SOURCES, targetsFor, convert, readMesh, isBinaryStl };
});
