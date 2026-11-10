/* Pure readers for the 3D and CAD viewer: structure of STEP, IGES, DWG, Blender and USD text files, the LAS point cloud
 * reader, the DXF 2D reader (drawn as SVG), usdz entry lists and model statistics. Nothing here draws or loads code.
 * Every file is hostile input: byte, entity and point caps, bounds-checked reads, no recursion, no eval.
 * Loaded as a classic script (window.UVStructCore) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVStructCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const LIMITS = { maxTextBytes: 64 * 1024 * 1024, maxEntities: 200000, maxPoints: 200000, maxLayers: 500, maxTopNames: 30, maxShapePoints: 100000 };

    /** How each extension is opened: mesh (three.js loader), cloud (LAS or PCD points), dxf (SVG), or structure (header and counts). */
    const FAMILY = {
        stl: 'mesh', obj: 'mesh', ply: 'mesh', gltf: 'mesh', glb: 'mesh', '3mf': 'mesh', dae: 'mesh', fbx: 'mesh', usd: 'mesh', usda: 'mesh', usdz: 'mesh',
        pcd: 'mesh', las: 'cloud', dxf: 'dxf', step: 'structure', stp: 'structure', iges: 'structure', igs: 'structure', dwg: 'structure', blend: 'structure',
    };

    const clip = (s, n) => { const v = String(s); return v.length > (n || 200) ? v.slice(0, n || 200) + '...' : v; };
    const isNum = (n) => typeof n === 'number' && Number.isFinite(n);
    const asText = (bytes, max) => new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, Math.min(bytes.length, max || LIMITS.maxTextBytes)));
    const top = (counts, n) => Object.entries(counts).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, n || LIMITS.maxTopNames).map(([name, count]) => ({ name, count }));

    // ---- STEP --------------------------------------------------------------------------------------------------------
    function parseStep(text) {
        if (typeof text !== 'string' || text.indexOf('ISO-10303-21') < 0) throw new Error('This is not a STEP file (the ISO-10303-21 marker is missing).');
        const header = {};
        const hs = text.indexOf('HEADER;');
        const he = hs < 0 ? -1 : text.indexOf('ENDSEC;', hs);
        const head = hs < 0 ? '' : text.slice(hs, he < 0 ? hs + 20000 : he);
        const section = (name) => { const m = new RegExp(name + "\\s*\\(([\\s\\S]*?)\\)\\s*;").exec(head); return m ? m[1] : ''; };
        const strings = (s) => { const out = []; const re = /'((?:[^']|'')*)'/g; let m; while ((m = re.exec(s)) && out.length < 20) out.push(clip(m[1].replace(/''/g, "'"), 200)); return out; };
        const fn = strings(section('FILE_NAME'));
        header.name = fn[0] || ''; header.timestamp = fn[1] || ''; header.author = fn[2] || ''; header.organization = fn[3] || ''; header.preprocessor = fn[4] || ''; header.system = fn[5] || '';
        header.schema = strings(section('FILE_SCHEMA'))[0] || '';
        header.description = strings(section('FILE_DESCRIPTION'))[0] || '';
        const counts = {};
        let total = 0;
        const re = /#\d+\s*=\s*([A-Z][A-Z0-9_]*)\s*\(/g;
        const dataAt = text.indexOf('DATA;');
        re.lastIndex = dataAt < 0 ? 0 : dataAt;
        let m;
        while ((m = re.exec(text)) && total < LIMITS.maxEntities * 5) { counts[m[1]] = (counts[m[1]] || 0) + 1; total++; }
        return { format: 'STEP', header, entityTotal: total, entityTypes: Object.keys(counts).length, top: top(counts), capped: total >= LIMITS.maxEntities * 5 };
    }

    // ---- IGES --------------------------------------------------------------------------------------------------------
    const IGES_NAMES = {
        100: 'Circular arc', 102: 'Composite curve', 104: 'Conic arc', 106: 'Copious data', 108: 'Plane', 110: 'Line', 112: 'Parametric spline curve', 114: 'Parametric spline surface', 116: 'Point', 118: 'Ruled surface',
        120: 'Surface of revolution', 122: 'Tabulated cylinder', 124: 'Transformation matrix', 126: 'Rational B-spline curve', 128: 'Rational B-spline surface', 130: 'Offset curve', 140: 'Offset surface', 141: 'Boundary',
        142: 'Curve on a surface', 143: 'Bounded surface', 144: 'Trimmed surface', 186: 'Manifold solid B-rep object', 190: 'Plane surface', 192: 'Right circular cylindrical surface', 194: 'Right circular conical surface',
        196: 'Spherical surface', 198: 'Toroidal surface', 308: 'Subfigure definition', 314: 'Color definition', 402: 'Associativity instance', 406: 'Property', 408: 'Singular subfigure instance', 502: 'Vertex list',
        504: 'Edge list', 508: 'Loop', 510: 'Face', 514: 'Shell',
    };

    function parseIges(text) {
        if (typeof text !== 'string') throw new Error('IGES text expected');
        const lines = text.split(/\r?\n/, LIMITS.maxEntities * 2 + 1000);
        const sections = { S: [], G: [], D: [], P: 0, T: [] };
        for (const line of lines) {
            // A conforming line is 80 columns with the section letter in column 73; a looser writer is read from the end of the line.
            let s; let body;
            if (line.length === 80) { s = line.charAt(72); body = line.slice(0, 72); } else {
                const tail = /([SGDPT])\s*\d+\s*$/.exec(line);
                if (!tail) continue;
                s = tail[1]; body = line.slice(0, tail.index);
            }
            if (s === 'S' || s === 'G' || s === 'T') sections[s].push(body);
            else if (s === 'D') sections.D.push(body.padEnd(72));
            else if (s === 'P') sections.P++;
        }
        if (!sections.S.length || !sections.G.length) throw new Error('This is not an IGES file (the Start and Global sections are missing).');
        const g = sections.G.join('').trimEnd();
        const pd = (g.match(/^\s*(?:1H(.)|,)/) || [])[1] || ',';
        const fields = g.split(pd);
        const hollerith = (v) => { const m = /^\s*(\d+)H([\s\S]*)$/.exec(v || ''); return m ? clip(m[2].slice(0, Number(m[1])), 200) : clip((v || '').trim(), 200); };
        const counts = {};
        for (let i = 0; i + 1 < sections.D.length; i += 2) {
            const type = Number(sections.D[i].slice(0, 8));
            if (!Number.isInteger(type) || type <= 0) continue;
            const key = type + (IGES_NAMES[type] ? ' ' + IGES_NAMES[type] : '');
            counts[key] = (counts[key] || 0) + 1;
        }
        return {
            format: 'IGES', start: clip(sections.S.map((l) => l.trim()).join(' '), 300),
            header: { productId: hollerith(fields[3]), fileName: hollerith(fields[4]), system: hollerith(fields[5]), preprocessor: hollerith(fields[6]), units: hollerith(fields[15]) || hollerith(fields[14]), author: hollerith(fields[21]), organization: hollerith(fields[22]) },
            entityTotal: Math.floor(sections.D.length / 2), parameterLines: sections.P, entityTypes: Object.keys(counts).length, top: top(counts),
        };
    }

    // ---- DWG ---------------------------------------------------------------------------------------------------------
    const DWG_VERSIONS = {
        AC1006: 'AutoCAD R10', AC1009: 'AutoCAD R11 and R12', AC1012: 'AutoCAD R13', AC1014: 'AutoCAD R14', AC1015: 'AutoCAD 2000', AC1018: 'AutoCAD 2004', AC1021: 'AutoCAD 2007', AC1024: 'AutoCAD 2010',
        AC1027: 'AutoCAD 2013', AC1032: 'AutoCAD 2018 and later',
    };

    function parseDwg(bytes) {
        if (!(bytes instanceof Uint8Array) || bytes.length < 6) throw new Error('This file is too short to be a DWG drawing.');
        const tag = String.fromCharCode(...bytes.subarray(0, 6));
        if (!/^AC\d{4}$/.test(tag)) throw new Error('This is not a DWG drawing (the AC10xx version tag is missing).');
        const info = { format: 'DWG', versionTag: tag, release: DWG_VERSIONS[tag] || 'Unknown release', bytes: bytes.length };
        if (bytes.length >= 0x15 && tag >= 'AC1015') info.codePage = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint16(0x13, true);
        return info;
    }

    // ---- Blender -----------------------------------------------------------------------------------------------------
    function parseBlend(bytes) {
        if (!(bytes instanceof Uint8Array) || bytes.length < 12) throw new Error('This file is too short to be a Blender file.');
        const gz = bytes[0] === 0x1f && bytes[1] === 0x8b;
        const zst = bytes[0] === 0x28 && bytes[1] === 0xb5 && bytes[2] === 0x2f && bytes[3] === 0xfd;
        if (gz || zst) return { format: 'Blender', compressed: gz ? 'gzip' : 'Zstandard' };
        const magic = String.fromCharCode(...bytes.subarray(0, 7));
        if (magic !== 'BLENDER') throw new Error('This is not a Blender file (the BLENDER marker is missing).');
        const rest = String.fromCharCode(...bytes.subarray(7, 17));
        let pointer; let endian; let version;
        const modern = /^(\d{2})-(\d{2})v(\d{4})/.exec(rest);
        if (modern) { pointer = '8 bytes'; endian = 'little'; version = Number(modern[3].slice(0, 2)) + '.' + modern[3].slice(2); }
        else {
            const old = /^([_-])([vV])(\d{3})/.exec(rest);
            if (!old) throw new Error('The Blender header is damaged.');
            pointer = old[1] === '_' ? '4 bytes' : '8 bytes'; endian = old[2] === 'v' ? 'little' : 'big'; version = old[3].charAt(0) + '.' + old[3].slice(1);
        }
        return { format: 'Blender', version, pointerSize: pointer, byteOrder: endian, bytes: bytes.length };
    }

    // ---- LAS ---------------------------------------------------------------------------------------------------------
    const LAS_RGB_OFFSET = { 2: 20, 3: 28, 5: 28, 7: 30, 8: 30 };

    function parseLas(bytes, maxPoints) {
        if (!(bytes instanceof Uint8Array) || bytes.length < 227) throw new Error('This file is too short to be a LAS point cloud.');
        if (String.fromCharCode(...bytes.subarray(0, 4)) !== 'LASF') throw new Error('This is not a LAS file (the LASF marker is missing).');
        const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const major = bytes[24]; const minor = bytes[25];
        const headerSize = dv.getUint16(94, true);
        const dataOffset = dv.getUint32(96, true);
        const rawFormat = bytes[104];
        const format = rawFormat & 0x3f;
        const recLen = dv.getUint16(105, true);
        let count = dv.getUint32(107, true);
        if (major === 1 && minor >= 4 && bytes.length >= 255) { const big = dv.getBigUint64(247, true); if (big > 0n && big < 0x7fffffffn) count = Number(big); }
        const scale = [dv.getFloat64(131, true), dv.getFloat64(139, true), dv.getFloat64(147, true)];
        const offset = [dv.getFloat64(155, true), dv.getFloat64(163, true), dv.getFloat64(171, true)];
        const header = {
            format: 'LAS', version: major + '.' + minor, pointFormat: format, pointCount: count, recordLength: recLen, headerSize, dataOffset,
            min: [dv.getFloat64(187, true), dv.getFloat64(203, true), dv.getFloat64(219, true)], max: [dv.getFloat64(179, true), dv.getFloat64(195, true), dv.getFloat64(211, true)], scale, offset,
            hasColour: LAS_RGB_OFFSET[format] !== undefined, compressed: (rawFormat & 0x80) !== 0,
        };
        if (header.compressed) return { header, positions: new Float32Array(0), colours: null, shown: 0, note: 'This is a compressed LAZ file. The points are not decoded.' };
        if (format > 10 || recLen < 20 || dataOffset < headerSize || !scale.every((s) => isNum(s) && s !== 0) || !offset.every(isNum)) throw new Error('The LAS header is damaged or uses an unsupported point format.');
        const available = Math.floor((bytes.length - dataOffset) / recLen);
        const usable = Math.min(count, available);
        const cap = Math.max(1, Math.min(maxPoints || LIMITS.maxPoints, LIMITS.maxPoints));
        const stride = Math.max(1, Math.ceil(usable / cap));
        const shown = Math.ceil(usable / stride);
        const positions = new Float32Array(shown * 3);
        const rgbAt = LAS_RGB_OFFSET[format];
        const colours = rgbAt === undefined ? null : new Float32Array(shown * 3);
        const centre = header.min.map((lo, i) => (lo + header.max[i]) / 2);
        let n = 0; let maxChannel = 0;
        for (let i = 0; i < usable; i += stride) {
            const p = dataOffset + i * recLen;
            positions[n * 3] = dv.getInt32(p, true) * scale[0] + offset[0] - centre[0];
            positions[n * 3 + 1] = dv.getInt32(p + 4, true) * scale[1] + offset[1] - centre[1];
            positions[n * 3 + 2] = dv.getInt32(p + 8, true) * scale[2] + offset[2] - centre[2];
            if (colours) {
                for (let c = 0; c < 3; c++) { const v = dv.getUint16(p + rgbAt + c * 2, true); colours[n * 3 + c] = v; if (v > maxChannel) maxChannel = v; }
            }
            n++;
        }
        if (colours) { const div = maxChannel > 255 ? 65535 : 255; for (let i = 0; i < colours.length; i++) colours[i] = colours[i] / div; }
        return { header, positions, colours, shown: n, stride, damaged: count > available, centre };
    }

    // ---- USD text and usdz -------------------------------------------------------------------------------------------
    function parseUsda(text) {
        if (typeof text !== 'string' || text.indexOf('#usda') !== 0) throw new Error('This is not a text USD (usda) file; it does not start with #usda.');
        const counts = {};
        const re = /^\s*(?:def|over|class)\s+(?:([A-Za-z_][A-Za-z0-9_]*)\s+)?"([^"\n]*)"/gm;
        let m; let n = 0;
        while ((m = re.exec(text)) && n++ < LIMITS.maxEntities) { const t = m[1] || '(untyped)'; counts[t] = (counts[t] || 0) + 1; }
        const meta = (key) => { const r = new RegExp(key + '\\s*=\\s*("?[^\\n"]*"?)').exec(text.slice(0, 20000)); return r ? clip(r[1].replace(/"/g, '').trim(), 80) : ''; };
        return { format: 'USD (text)', upAxis: meta('upAxis'), metersPerUnit: meta('metersPerUnit'), defaultPrim: meta('defaultPrim'), primTotal: n, top: top(counts) };
    }

    /** Lists the entries of a usdz (a zip) from a JSZip-like object: { files: { name: { dir, _data?: { uncompressedSize } } } }. */
    function listUsdz(zip) {
        const entries = Object.keys(zip.files).slice(0, 5000).map((name) => {
            const f = zip.files[name];
            return { name: clip(name, 200), size: f && f._data && isNum(f._data.uncompressedSize) ? f._data.uncompressedSize : null, dir: !!(f && f.dir) };
        }).filter((e) => !e.dir);
        const ext = (n) => (n.lastIndexOf('.') < 0 ? '' : n.slice(n.lastIndexOf('.') + 1).toLowerCase());
        return { entries, usd: entries.filter((e) => ['usd', 'usda', 'usdc'].includes(ext(e.name))), textures: entries.filter((e) => ['png', 'jpg', 'jpeg', 'exr', 'tif', 'tiff', 'bmp', 'webp'].includes(ext(e.name))) };
    }

    // ---- DXF ---------------------------------------------------------------------------------------------------------
    function parseDxf(text) {
        if (typeof text !== 'string') throw new Error('DXF text expected');
        if (text.startsWith('AutoCAD Binary DXF')) throw new Error('This is a binary DXF file. Only text DXF files are drawn.');
        const lines = text.split(/\r?\n/, LIMITS.maxEntities * 40);
        const counts = {}; const layers = {}; const shapes = []; const texts = []; let curLayer = '0';
        let inEntities = false; let cur = null; let poly = null; let total = 0; let points = 0; let truncated = false;
        const pushShape = (s) => { if (!s.layer) s.layer = curLayer; if (points + (s.pts ? s.pts.length : 1) > LIMITS.maxShapePoints * 4) { truncated = true; return; } points += s.pts ? s.pts.length : 1; shapes.push(s); };
        const finish = () => {
            if (!cur) return;
            const e = cur; cur = null;
            if (e.type === 'VERTEX') { if (poly && isNum(e.x) && isNum(e.y)) poly.pts.push([e.x, e.y]); return; }
            if (e.type === 'SEQEND') { if (poly && poly.pts.length > 1) pushShape({ t: 'poly', pts: poly.pts, closed: poly.closed, layer: poly.layer }); poly = null; return; }
            if (e.type === 'POLYLINE') { poly = { pts: [], closed: (e.flags & 1) === 1, layer: e.layer || '0' }; }
            total++;
            counts[e.type] = (counts[e.type] || 0) + 1;
            const layer = e.layer || '0';
            curLayer = layer;
            if (Object.keys(layers).length < LIMITS.maxLayers || layers[layer]) layers[layer] = (layers[layer] || 0) + 1;
            if (total > LIMITS.maxEntities) { truncated = true; return; }
            switch (e.type) {
                case 'LINE': if ([e.x, e.y, e.x2, e.y2].every(isNum)) pushShape({ t: 'poly', pts: [[e.x, e.y], [e.x2, e.y2]], closed: false }); break;
                case 'CIRCLE': if ([e.x, e.y, e.r].every(isNum) && e.r > 0) pushShape({ t: 'arc', x: e.x, y: e.y, r: e.r, a0: 0, a1: 360 }); break;
                case 'ARC': if ([e.x, e.y, e.r, e.a0, e.a1].every(isNum) && e.r > 0) pushShape({ t: 'arc', x: e.x, y: e.y, r: e.r, a0: e.a0, a1: e.a1 }); break;
                case 'POINT': if (isNum(e.x) && isNum(e.y)) pushShape({ t: 'dot', x: e.x, y: e.y }); break;
                case 'LWPOLYLINE': case 'SPLINE': if (e.pts.length > 1) pushShape({ t: 'poly', pts: e.pts, closed: (e.flags & 1) === 1 && e.type === 'LWPOLYLINE' }); break;
                case 'ELLIPSE': if ([e.x, e.y, e.x2, e.y2, e.ratio].every(isNum)) {
                    const a = Math.hypot(e.x2, e.y2); const rot = Math.atan2(e.y2, e.x2); const s0 = isNum(e.a0) ? e.a0 : 0; const s1 = isNum(e.a1) ? e.a1 : Math.PI * 2; const pts = [];
                    for (let i = 0; i <= 64; i++) { const u = s0 + (s1 - s0) * i / 64; const px = a * Math.cos(u); const py = a * e.ratio * Math.sin(u); pts.push([e.x + px * Math.cos(rot) - py * Math.sin(rot), e.y + px * Math.sin(rot) + py * Math.cos(rot)]); }
                    pushShape({ t: 'poly', pts, closed: false });
                } break;
                case 'TEXT': case 'MTEXT': if ([e.x, e.y].every(isNum) && e.text && texts.length < 5000) texts.push({ x: e.x, y: e.y, h: isNum(e.r) && e.r > 0 ? e.r : 1, text: e.text, layer }); break;
                default: break;
            }
        };
        for (let i = 0; i + 1 < lines.length; i += 2) {
            const code = Number(lines[i].trim());
            const val = lines[i + 1].trim();
            if (!Number.isInteger(code)) throw new Error('This is not a text DXF file (a group code is not a number on line ' + (i + 1) + ').');
            if (code === 0) {
                finish();
                if (val === 'SECTION') continue;
                if (val === 'ENDSEC') { inEntities = false; continue; }
                if (inEntities || val === 'VERTEX' || val === 'SEQEND') cur = { type: val, pts: [], flags: 0 };
                continue;
            }
            if (code === 2 && !cur && val === 'ENTITIES') { inEntities = true; continue; }
            if (!cur) continue;
            const n = Number(val);
            switch (code) {
                case 1: if (cur.type === 'TEXT' || cur.type === 'MTEXT') cur.text = clip(val, 200); break;
                case 8: cur.layer = clip(val, 80); break;
                case 10: if (cur.type === 'LWPOLYLINE' || cur.type === 'SPLINE') cur.pts.push([n, NaN]); else cur.x = n; break;
                case 20: if (cur.type === 'LWPOLYLINE' || cur.type === 'SPLINE') { const last = cur.pts[cur.pts.length - 1]; if (last && Number.isNaN(last[1])) last[1] = n; } else cur.y = n; break;
                case 11: cur.x2 = n; break;
                case 21: cur.y2 = n; break;
                case 40: cur.r = n; break;
                case 41: cur.a1 = n; break;
                case 42: break;
                case 50: cur.a0 = n; break;
                case 51: cur.a1 = n; break;
                case 70: cur.flags = n; break;
                default: break;
            }
            if (cur.type === 'ELLIPSE') { if (code === 40) { cur.ratio = n; cur.r = undefined; } if (code === 41) cur.a0 = n; if (code === 42) cur.a1 = n; }
        }
        finish();
        for (const s of shapes) if (s.pts) s.pts = s.pts.filter((p) => isNum(p[0]) && isNum(p[1]));
        return { format: 'DXF', total, counts, entityTypes: top(counts), layers: top(layers, 40), shapes, texts, truncated, bounds: dxfBounds(shapes) };
    }

    function dxfBounds(shapes) {
        let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
        const add = (x, y) => { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; };
        for (const s of shapes) {
            if (s.pts) s.pts.forEach((p) => add(p[0], p[1]));
            else if (s.t === 'arc') { add(s.x - s.r, s.y - s.r); add(s.x + s.r, s.y + s.r); } else add(s.x, s.y);
        }
        return minX <= maxX ? { minX, minY, maxX, maxY } : null;
    }

    /** SVG text for a parsed DXF. Only numbers and fixed words go into the markup, so no file text reaches it. */
    function dxfToSvg(model, options) {
        const w = (options && options.width) || 800; const h = (options && options.height) || 600; const pad = 12;
        const stroke = /^#[0-9a-fA-F]{3,8}$|^rgb\([\d\s,.%]+\)$/.test((options && options.stroke) || '') ? options.stroke : '#888888';
        const b = model.bounds;
        if (!b) return null;
        const sw = Math.max(b.maxX - b.minX, 1e-9); const sh = Math.max(b.maxY - b.minY, 1e-9);
        const k = Math.min((w - 2 * pad) / sw, (h - 2 * pad) / sh);
        const X = (x) => (pad + (x - b.minX) * k).toFixed(2); const Y = (y) => (h - pad - (y - b.minY) * k).toFixed(2);
        const out = [];
        for (const s of model.shapes) {
            if (s.pts) out.push('<' + (s.closed ? 'polygon' : 'polyline') + ' points="' + s.pts.map((p) => X(p[0]) + ',' + Y(p[1])).join(' ') + '"/>');
            else if (s.t === 'arc') {
                const sweep = ((s.a1 - s.a0) % 360 + 360) % 360;
                if (sweep === 0 || sweep >= 359.999) out.push('<circle cx="' + X(s.x) + '" cy="' + Y(s.y) + '" r="' + (s.r * k).toFixed(2) + '"/>');
                else {
                    const pt = (a) => [X(s.x + s.r * Math.cos(a * Math.PI / 180)), Y(s.y + s.r * Math.sin(a * Math.PI / 180))];
                    const p0 = pt(s.a0); const p1 = pt(s.a0 + sweep);
                    out.push('<path d="M' + p0.join(' ') + ' A' + (s.r * k).toFixed(2) + ' ' + (s.r * k).toFixed(2) + ' 0 ' + (sweep > 180 ? 1 : 0) + ' 0 ' + p1.join(' ') + '"/>');
                }
            } else out.push('<circle cx="' + X(s.x) + '" cy="' + Y(s.y) + '" r="1.5"/>');
        }
        return '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '"><g fill="none" stroke="' + stroke + '" stroke-width="1">' + out.join('') + '</g></svg>';
    }

    // ---- model statistics --------------------------------------------------------------------------------------------
    /** Totals for a list of { positions: ArrayLike<number> (xyz triples), indexCount: number|null, kind: 'mesh'|'points' }. */
    function modelStats(parts) {
        let vertices = 0; let faces = 0; let points = 0;
        let min = [Infinity, Infinity, Infinity]; let max = [-Infinity, -Infinity, -Infinity];
        for (const part of parts) {
            const p = part.positions; const n = Math.floor(p.length / 3);
            if (part.kind === 'points') points += n; else { vertices += n; faces += Math.floor((part.indexCount !== null && part.indexCount !== undefined ? part.indexCount : n) / 3); }
            for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) { const v = p[i * 3 + a]; if (v < min[a]) min[a] = v; if (v > max[a]) max[a] = v; }
        }
        const has = vertices + points > 0;
        return { vertices, faces, points, bounds: has ? { min, max, size: max.map((m, i) => m - min[i]) } : null };
    }

    /** Binary STL has an 80 byte header, a count and 50 bytes per triangle; this says whether the length matches the count. */
    function stlKind(bytes) {
        if (bytes.length >= 84) { const n = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(80, true); if (84 + n * 50 === bytes.length) return { kind: 'binary', triangles: n }; }
        return { kind: 'ascii' };
    }

    return { LIMITS, FAMILY, parseStep, parseIges, parseDwg, parseBlend, parseLas, parseUsda, listUsdz, parseDxf, dxfToSvg, modelStats, stlKind, asText };
});
