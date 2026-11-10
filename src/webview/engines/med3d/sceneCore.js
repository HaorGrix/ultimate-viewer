/* Readers for 3D scene files that are not covered by the three.js loaders: MRtrix tractography (.tck), 3D Gaussian splatting (.splat, .gsplat),
 * Babylon.js scene JSON (.babylon) and Blockbench models (.bbmodel). Each returns plain numbers and strings (never code) with hard caps on
 * file offsets, point counts and mesh sizes. No DOM. Loaded as a classic script (window.UVSceneCore) and in Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVSceneCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** Points drawn from a tractogram or splat file. */
    const MAX_DRAWN_POINTS = 200000;
    const MAX_TCK_HEADER = 65536;
    const MAX_JSON_BYTES = 32 * 1024 * 1024;
    const MAX_TRIANGLES = 500000;
    const MAX_VERTICES = 1500000;
    const MAX_CUBES = 20000;
    const MAX_ROWS = 500;

    const clip = (v, n) => String(v === undefined || v === null ? '' : v).slice(0, n || 200);
    const finite3 = (a) => Array.isArray(a) && a.length >= 3 && a.slice(0, 3).every((n) => typeof n === 'number' && Number.isFinite(n));

    function newBounds() { return { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }; }
    function grow(b, x, y, z) {
        if (x < b.min[0]) b.min[0] = x; if (x > b.max[0]) b.max[0] = x;
        if (y < b.min[1]) b.min[1] = y; if (y > b.max[1]) b.max[1] = y;
        if (z < b.min[2]) b.min[2] = z; if (z > b.max[2]) b.max[2] = z;
    }
    const closeBounds = (b) => (b.min[0] === Infinity ? null : b);

    // ------------------------------------------------------------------ tck

    /** MRtrix track file: a text header ending in END, then float triplets; NaN triplets separate streamlines and an Inf triplet ends the data. */
    function parseTck(bytes, maxPoints) {
        try {
            const limit = Math.min(bytes.length, MAX_TCK_HEADER);
            let headerEnd = -1;
            for (let i = 0; i + 4 <= limit; i++) {
                if (bytes[i] === 10 && bytes[i + 1] === 69 && bytes[i + 2] === 78 && bytes[i + 3] === 68 && (bytes[i + 4] === 10 || i + 4 === bytes.length)) { headerEnd = i + 5; break; }
            }
            if (headerEnd < 0) return { ok: false, error: 'The MRtrix header is missing its END line.' };
            let text = '';
            for (let i = 0; i < headerEnd; i++) text += String.fromCharCode(bytes[i]);
            const lines = text.split('\n');
            if (!/^mrtrix tracks/.test(lines[0])) return { ok: false, error: 'This is not an MRtrix track file: the first line is not "mrtrix tracks".' };
            const fields = {};
            const rows = [];
            for (const line of lines.slice(1)) {
                if (line === 'END') break;
                const at = line.indexOf(':');
                if (at < 1) continue;
                const key = line.slice(0, at).trim().toLowerCase();
                const value = line.slice(at + 1).trim();
                if (rows.length < 100) rows.push([key, clip(value, 300)]);
                if (!(key in fields)) fields[key] = value;
            }
            const fileField = (fields.file || '').split(/\s+/);
            const offset = parseInt(fileField[1], 10);
            if (fileField[0] !== '.' || !Number.isFinite(offset)) return { ok: false, error: 'The "file" line must read ". offset"; tracks stored in a separate file are not read.' };
            if (offset < headerEnd || offset > bytes.length) return { ok: false, error: 'The data offset is outside the file.' };
            const kinds = { float32le: [4, true], float32be: [4, false], float64le: [8, true], float64be: [8, false] };
            const kind = kinds[String(fields.datatype || '').toLowerCase()];
            if (!kind) return { ok: false, error: 'The data type ' + clip(fields.datatype, 40) + ' is not supported. Float32 and Float64 are read.' };
            const [width, little] = kind;
            const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
            const get = width === 4 ? (p) => dv.getFloat32(p, little) : (p) => dv.getFloat64(p, little);
            const stride = width * 3;
            let streamlines = 0;
            let points = 0;
            let inLine = 0;
            const bounds = newBounds();
            let p = offset;
            for (; p + stride <= bytes.length; p += stride) {
                const x = get(p);
                if (x !== x) { if (inLine) streamlines++; inLine = 0; continue; }
                if (!Number.isFinite(x)) { if (inLine) streamlines++; inLine = 0; break; }
                const y = get(p + width);
                const z = get(p + 2 * width);
                if (!Number.isFinite(y) || !Number.isFinite(z)) continue;
                points++; inLine++;
                grow(bounds, x, y, z);
            }
            if (inLine) streamlines++;
            const cap = maxPoints || MAX_DRAWN_POINTS;
            const step = Math.max(1, Math.ceil(points / cap));
            const sampled = new Float32Array(Math.ceil(points / step) * 3);
            let seen = 0;
            let kept = 0;
            for (p = offset; p + stride <= bytes.length; p += stride) {
                const x = get(p);
                if (x !== x) continue;
                if (!Number.isFinite(x)) break;
                const y = get(p + width);
                const z = get(p + 2 * width);
                if (!Number.isFinite(y) || !Number.isFinite(z)) continue;
                if (seen++ % step === 0 && kept < sampled.length / 3) { sampled[kept * 3] = x; sampled[kept * 3 + 1] = y; sampled[kept * 3 + 2] = z; kept++; }
            }
            const declared = parseInt(fields.count, 10);
            return {
                ok: true, rows, streamlines, points, declared: Number.isFinite(declared) ? declared : null, bounds: closeBounds(bounds), positions: sampled.subarray(0, kept * 3), drawn: kept, step,
                truncated: Number.isFinite(declared) && declared > streamlines,
            };
        } catch (error) {
            return { ok: false, error: 'The track file could not be read: ' + (error && error.message ? error.message : String(error)) };
        }
    }

    // ------------------------------------------------------------------ splat

    /** 3D Gaussian splatting: 32 byte records of position, scale (3 floats each), colour (RGBA bytes) and rotation (4 bytes). Only centres and colours are drawn. */
    function parseSplat(bytes, maxPoints) {
        const count = Math.floor(bytes.length / 32);
        if (count < 1) return { ok: false, error: 'The file is shorter than one 32 byte splat record.' };
        const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const cap = maxPoints || MAX_DRAWN_POINTS;
        const step = Math.max(1, Math.ceil(count / cap));
        const bounds = newBounds();
        const positions = new Float32Array(Math.ceil(count / step) * 3);
        const colours = new Float32Array(positions.length);
        let kept = 0;
        let invalid = 0;
        for (let i = 0; i < count; i++) {
            const o = i * 32;
            const x = dv.getFloat32(o, true);
            const y = dv.getFloat32(o + 4, true);
            const z = dv.getFloat32(o + 8, true);
            if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) { invalid++; continue; }
            grow(bounds, x, y, z);
            if (i % step === 0 && kept < positions.length / 3) {
                positions[kept * 3] = x; positions[kept * 3 + 1] = y; positions[kept * 3 + 2] = z;
                colours[kept * 3] = bytes[o + 24] / 255; colours[kept * 3 + 1] = bytes[o + 25] / 255; colours[kept * 3 + 2] = bytes[o + 26] / 255;
                kept++;
            }
        }
        return { ok: true, count, drawn: kept, step, invalid, trailing: bytes.length % 32, bounds: closeBounds(bounds), positions: positions.subarray(0, kept * 3), colours: colours.subarray(0, kept * 3) };
    }

    // ------------------------------------------------------------------ JSON helpers

    function parseJson(text) {
        if (text.length > MAX_JSON_BYTES) return { error: 'The file is larger than the viewer reads as JSON (' + Math.round(MAX_JSON_BYTES / 1048576) + ' MB).' };
        try {
            const value = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
            if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'The file is JSON but not an object.' };
            return { value };
        } catch (error) {
            return { error: 'The file is not valid JSON: ' + (error && error.message ? error.message : String(error)) };
        }
    }
    const arr = (v) => (Array.isArray(v) ? v : []);

    // ------------------------------------------------------------------ babylon

    function rotate(v, rx, ry, rz) {
        let [x, y, z] = v;
        if (rz) { const c = Math.cos(rz); const s = Math.sin(rz); [x, y] = [x * c - y * s, x * s + y * c]; }
        if (rx) { const c = Math.cos(rx); const s = Math.sin(rx); [y, z] = [y * c - z * s, y * s + z * c]; }
        if (ry) { const c = Math.cos(ry); const s = Math.sin(ry); [x, z] = [x * c + z * s, -x * s + z * c]; }
        return [x, y, z];
    }

    function quatRotate(v, q) {
        const [x, y, z] = v;
        const [qx, qy, qz, qw] = q;
        const ix = qw * x + qy * z - qz * y;
        const iy = qw * y + qz * x - qx * z;
        const iz = qw * z + qx * y - qy * x;
        const iw = -qx * x - qy * y - qz * z;
        return [ix * qw + iw * -qx + iy * -qz - iz * -qy, iy * qw + iw * -qy + iz * -qx - ix * -qz, iz * qw + iw * -qz + ix * -qy - iy * -qx];
    }

    /** Babylon.js scene JSON: counts, a mesh table and, for meshes with positions and indices, merged triangles in the viewer's right handed space. */
    function parseBabylon(text) {
        const parsed = parseJson(text);
        if (parsed.error) return { ok: false, error: parsed.error };
        const o = parsed.value;
        if (!Array.isArray(o.meshes) && !Array.isArray(o.materials) && !Array.isArray(o.cameras)) return { ok: false, error: 'This JSON has no meshes, materials or cameras, so it is not a Babylon.js scene.' };
        const geometry = new Map();
        const vertexData = (o.geometries && typeof o.geometries === 'object') ? arr(o.geometries.vertexData) : [];
        vertexData.forEach((g) => { if (g && typeof g.id === 'string') geometry.set(g.id, g); });
        const materialName = new Map();
        const materialRows = [];
        arr(o.materials).forEach((m) => {
            if (!m || typeof m !== 'object') return;
            if (typeof m.id === 'string') materialName.set(m.id, clip(m.name || m.id));
            if (materialRows.length < MAX_ROWS) materialRows.push([clip(m.name || m.id), clip(m.customType || 'StandardMaterial', 60), Array.isArray(m.diffuse) ? m.diffuse.slice(0, 3).map((n) => (typeof n === 'number' ? Math.round(n * 100) / 100 : 0)).join(', ') : '']);
        });
        const tables = [];
        const positions = [];
        const indices = [];
        let vertexTotal = 0;
        let triangleTotal = 0;
        let skipped = 0;
        let capped = false;
        const bounds = newBounds();
        for (const m of arr(o.meshes)) {
            if (!m || typeof m !== 'object') continue;
            const source = typeof m.geometryId === 'string' && geometry.has(m.geometryId) ? geometry.get(m.geometryId) : m;
            const pos = Array.isArray(source.positions) ? source.positions : null;
            const idx = Array.isArray(source.indices) ? source.indices : null;
            const vertices = pos ? Math.floor(pos.length / 3) : 0;
            const triangles = idx ? Math.floor(idx.length / 3) : 0;
            if (tables.length < MAX_ROWS) tables.push([clip(m.name || m.id), vertices, triangles, clip(materialName.get(m.materialId) || m.materialId || '', 80)]);
            if (!pos || !idx || vertices < 1 || triangles < 1) { if (pos || idx) skipped++; continue; }
            if (vertexTotal + vertices > MAX_VERTICES || triangleTotal + triangles > MAX_TRIANGLES) { capped = true; continue; }
            let valid = true;
            for (let i = 0; i < triangles * 3; i++) { const v = idx[i]; if (!Number.isInteger(v) || v < 0 || v >= vertices) { valid = false; break; } }
            if (!valid) { skipped++; continue; }
            const scale = finite3(m.scaling) ? m.scaling : [1, 1, 1];
            const move = finite3(m.position) ? m.position : [0, 0, 0];
            const quat = Array.isArray(m.rotationQuaternion) && m.rotationQuaternion.length >= 4 && m.rotationQuaternion.slice(0, 4).every(Number.isFinite) ? m.rotationQuaternion : null;
            const euler = finite3(m.rotation) ? m.rotation : [0, 0, 0];
            const base = vertexTotal;
            let ok = true;
            for (let i = 0; i < vertices; i++) {
                let v = [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
                if (!v.every(Number.isFinite)) { ok = false; break; }
                v = [v[0] * scale[0], v[1] * scale[1], v[2] * scale[2]];
                v = quat ? quatRotate(v, quat) : rotate(v, euler[0], euler[1], euler[2]);
                // Babylon.js is left handed; negating z shows the scene the way its default camera would.
                const x = v[0] + move[0]; const y = v[1] + move[1]; const z = -(v[2] + move[2]);
                positions.push(x, y, z);
                grow(bounds, x, y, z);
            }
            if (!ok) { positions.length = base * 3; skipped++; continue; }
            for (let i = 0; i < triangles * 3; i += 3) indices.push(base + idx[i], base + idx[i + 2], base + idx[i + 1]);
            vertexTotal += vertices;
            triangleTotal += triangles;
        }
        const counts = [
            ['Meshes', arr(o.meshes).length], ['Materials', arr(o.materials).length], ['Multi materials', arr(o.multiMaterials).length], ['Cameras', arr(o.cameras).length], ['Lights', arr(o.lights).length],
            ['Textures', arr(o.textures).length], ['Transform nodes', arr(o.transformNodes).length], ['Skeletons', arr(o.skeletons).length], ['Animation groups', arr(o.animationGroups).length],
        ];
        return {
            ok: true, counts, meshes: tables, materials: materialRows, drawnVertices: vertexTotal, drawnTriangles: triangleTotal, skipped, capped, bounds: closeBounds(bounds),
            positions: Float32Array.from(positions), indices: Uint32Array.from(indices), rows: [['Producer', clip(o.producer && o.producer.name)], ['Version', clip(o.producer && o.producer.version)]],
        };
    }

    // ------------------------------------------------------------------ bbmodel

    /** Blockbench model: element, texture and animation tables, and cubes (from, to, origin, rotation in degrees) for a preview. */
    function parseBbmodel(text) {
        const parsed = parseJson(text);
        if (parsed.error) return { ok: false, error: parsed.error };
        const o = parsed.value;
        if (!Array.isArray(o.elements) && !Array.isArray(o.textures) && !o.meta) return { ok: false, error: 'This JSON has no meta block, elements or textures, so it is not a Blockbench model.' };
        const elements = [];
        const cubes = [];
        let cubeTotal = 0;
        let otherTotal = 0;
        arr(o.elements).forEach((e) => {
            if (!e || typeof e !== 'object') return;
            const type = clip(e.type || 'cube', 20);
            const isCube = type === 'cube' && finite3(e.from) && finite3(e.to);
            if (isCube) cubeTotal++; else otherTotal++;
            if (elements.length < MAX_ROWS) elements.push([clip(e.name), type, isCube ? e.from.slice(0, 3).join(', ') : '', isCube ? e.to.slice(0, 3).map((n, i) => Math.round((n - e.from[i]) * 1000) / 1000).join(' x ') : '']);
            if (isCube && cubes.length < MAX_CUBES) cubes.push({ from: e.from.slice(0, 3), to: e.to.slice(0, 3), origin: finite3(e.origin) ? e.origin.slice(0, 3) : [0, 0, 0], rotation: finite3(e.rotation) ? e.rotation.slice(0, 3) : [0, 0, 0] });
        });
        const textures = arr(o.textures).filter((x) => x && typeof x === 'object').slice(0, MAX_ROWS).map((x) => [clip(x.name), (x.width || x.uv_width || '') + (x.height || x.uv_height ? ' x ' + (x.height || x.uv_height) : ''), typeof x.source === 'string' && x.source.startsWith('data:') ? 'embedded' : clip(x.path ? 'external file' : 'none', 40)]);
        const animations = arr(o.animations).filter((x) => x && typeof x === 'object').slice(0, MAX_ROWS).map((x) => [clip(x.name), typeof x.length === 'number' ? x.length : '', clip(x.loop || ''), x.animators && typeof x.animators === 'object' ? Object.keys(x.animators).length : 0]);
        const bounds = newBounds();
        cubes.forEach((c) => { grow(bounds, c.from[0], c.from[1], c.from[2]); grow(bounds, c.to[0], c.to[1], c.to[2]); });
        const meta = o.meta && typeof o.meta === 'object' ? o.meta : {};
        const resolution = o.resolution && typeof o.resolution === 'object' ? o.resolution : {};
        return {
            ok: true, cubes, cubeTotal, otherTotal, elements, textures, animations, bounds: closeBounds(bounds), animationTotal: arr(o.animations).length, textureTotal: arr(o.textures).length,
            rows: [
                ['Name', clip(o.name)], ['Format version', clip(meta.format_version)], ['Model format', clip(meta.model_format)], ['Box UV', meta.box_uv === undefined ? '' : String(!!meta.box_uv)],
                ['Texture resolution', resolution.width && resolution.height ? clip(resolution.width, 10) + ' x ' + clip(resolution.height, 10) : ''],
            ],
        };
    }

    return { parseTck, parseSplat, parseBabylon, parseBbmodel, MAX_DRAWN_POINTS, MAX_TRIANGLES, MAX_CUBES };
});
