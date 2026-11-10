/* Report converters, part 4: CAD and 3D files. DXF drawings to SVG (lines, polylines, circles, arcs, points and text, one group per
 * layer, scaled to the viewBox). 3MF and Collada (.dae) models to STL, OBJ and GLB (corner positions only; the unit is named in the
 * warnings). Reports (JSON and text) for STEP, IGES, DWG, FBX, USD and usdz files, and for the pages and artboards of Sketch, Adobe XD
 * and Figma files. The DXF and STEP/IGES/DWG/USD readers are the 3D viewer's own (UVStructCore); the design readers are UVImgMeta's.
 * Geometry for STEP, IGES, DWG, FBX and USD is not decoded, so those formats get reports only. The files are hostile input: size,
 * entity, triangle and depth caps apply, no code runs and nothing is fetched. Classic script (window.UVReportCad) and CommonJS. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        const paths = { UVStructCore: '../3d/structCore.js', UVMeshConvert: './meshConvert.js', UVMediaGltfCore: './mediaGltfCore.js', UVDocZip: './docZip.js', UVImgMeta: '../image/imgMeta.js', JSZip: '../../libs/jszip.min.js' };
        module.exports = factory(require('./reportCore.js'), (name) => require(paths[name]), root);
    } else {
        root.UVReportCad = factory(root.UVReportCore, (name) => root[name], root);
    }
})(typeof self !== 'undefined' ? self : this, function (C, get, root) {
    'use strict';

    const { fail } = C;
    const MAX_TRIANGLES = 1000000;
    const MAX_FLOATS = 12000000;
    const MAX_XML = 64 * 1024 * 1024;
    const need = (name) => {
        const m = get(name);
        if (!m) fail('FileGrix was updated and this window still has the old version. Reload the window and try again.', 'stale-window');
        return m;
    };

    const text = (bytes) => new TextDecoder('utf-8').decode(bytes);
    const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const attrs = (s) => { const o = {}; const re = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g; let m; let n = 0; while ((m = re.exec(s)) && n++ < 64) o[m[1]] = m[2] !== undefined ? m[2] : m[3]; return o; };

    // ------------------------------------------------------------------ DXF to SVG

    function dxfToSvg(bytes) {
        const S = need('UVStructCore');
        if (bytes.length > S.LIMITS.maxTextBytes) fail('The drawing is larger than the conversion limit.', 'too-large');
        let model;
        try { model = S.parseDxf(S.asText(bytes)); } catch (e) { fail(e instanceof Error ? e.message : 'The DXF file could not be read.'); }
        const texts = model.texts || [];
        let b = model.bounds ? Object.assign({}, model.bounds) : null;
        for (const t of texts) {
            if (!b) b = { minX: t.x, minY: t.y, maxX: t.x, maxY: t.y };
            b.minX = Math.min(b.minX, t.x); b.maxX = Math.max(b.maxX, t.x); b.minY = Math.min(b.minY, t.y); b.maxY = Math.max(b.maxY, t.y + t.h);
        }
        if (!b) fail('The drawing has no lines, curves or text this converter can draw.');
        const w = 1000; const h = 700; const pad = 12;
        const sw = Math.max(b.maxX - b.minX, 1e-9); const sh = Math.max(b.maxY - b.minY, 1e-9);
        const k = Math.min((w - 2 * pad) / sw, (h - 2 * pad) / sh);
        const X = (x) => (pad + (x - b.minX) * k).toFixed(2);
        const Y = (y) => (h - pad - (y - b.minY) * k).toFixed(2);
        const groups = new Map();
        const put = (layer, markup) => { const key = layer || '0'; if (!groups.has(key)) groups.set(key, []); groups.get(key).push(markup); };
        for (const s of model.shapes) {
            if (s.pts) put(s.layer, '<' + (s.closed ? 'polygon' : 'polyline') + ' points="' + s.pts.map((p) => X(p[0]) + ',' + Y(p[1])).join(' ') + '"/>');
            else if (s.t === 'arc') {
                const sweep = ((s.a1 - s.a0) % 360 + 360) % 360;
                if (sweep === 0 || sweep >= 359.999) put(s.layer, '<circle cx="' + X(s.x) + '" cy="' + Y(s.y) + '" r="' + (s.r * k).toFixed(2) + '"/>');
                else {
                    const pt = (a) => [X(s.x + s.r * Math.cos(a * Math.PI / 180)), Y(s.y + s.r * Math.sin(a * Math.PI / 180))];
                    put(s.layer, '<path d="M' + pt(s.a0).join(' ') + ' A' + (s.r * k).toFixed(2) + ' ' + (s.r * k).toFixed(2) + ' 0 ' + (sweep > 180 ? 1 : 0) + ' 0 ' + pt(s.a0 + sweep).join(' ') + '"/>');
                }
            } else put(s.layer, '<circle cx="' + X(s.x) + '" cy="' + Y(s.y) + '" r="1.5"/>');
        }
        const textGroups = new Map();
        for (const t of texts) {
            if (!textGroups.has(t.layer)) textGroups.set(t.layer, []);
            textGroups.get(t.layer).push('<text x="' + X(t.x) + '" y="' + Y(t.y) + '" font-size="' + Math.max(2, Math.min(200, t.h * k)).toFixed(2) + '">' + esc(C.safeText(t.text)) + '</text>');
        }
        const parts = [];
        let i = 0;
        for (const layer of new Set([...groups.keys(), ...textGroups.keys()])) {
            if (i++ >= 500) break;
            parts.push('<g id="layer-' + i + '" data-layer="' + esc(C.safeText(layer)) + '"><g fill="none" stroke="#222222" stroke-width="1">' + (groups.get(layer) || []).join('') + '</g><g fill="#222222" font-family="sans-serif">' + (textGroups.get(layer) || []).join('') + '</g></g>');
        }
        const svg = '<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '">' + parts.join('') + '</svg>\n';
        const warnings = ['The drawing is scaled to fit a 1000 x 700 viewBox, so real-world units are not kept.', 'Only lines, polylines, circles, arcs, ellipses, splines (as straight segments), points and text are drawn. Hatches, dimensions, blocks, images and colours are left out; every line is dark grey.'];
        if (model.truncated) warnings.push('The drawing was cut at the entity limit.');
        if (model.format && /binary/i.test(model.format)) warnings.push('Binary DXF is not drawn.');
        return { data: C.utf8(svg), ext: 'svg', warnings };
    }

    // ------------------------------------------------------------------ 3MF and Collada to triangles

    const UNITS = { micron: 1e-6, millimeter: 1e-3, centimeter: 1e-2, inch: 0.0254, foot: 0.3048, meter: 1 };

    function applyMatrix(m, v) {
        return [v[0] * m[0] + v[1] * m[3] + v[2] * m[6] + m[9], v[0] * m[1] + v[1] * m[4] + v[2] * m[7] + m[10], v[0] * m[2] + v[1] * m[5] + v[2] * m[8] + m[11]];
    }
    const matrixOf = (s) => { if (!s) return null; const m = s.trim().split(/\s+/).map(Number); return m.length === 12 && m.every(Number.isFinite) ? m : null; };

    async function read3mf(bytes) {
        const Zip = need('UVDocZip');
        let zip;
        try { zip = await Zip.open(bytes, { unpacked: 0 }); } catch (e) { fail(e instanceof Error ? e.message : 'This is not a valid 3MF file.'); }
        const name = zip.names.find((n) => /(^|\/)3d\/3dmodel\.model$/i.test(n)) || zip.names.find((n) => /\.model$/i.test(n));
        if (!name) fail('This 3MF file has no 3D model part.');
        let xml;
        try { xml = await zip.text(name, MAX_XML); } catch (e) { fail(e instanceof Error ? e.message : 'The model part could not be unpacked.'); }
        const head = attrs((/<model\b([^>]*)>/.exec(xml) || [])[1] || '');
        const unit = head.unit || 'millimeter';
        const objects = new Map();
        const re = /<object\b([^>]*)>([\s\S]*?)<\/object>/g;
        let om; let count = 0;
        while ((om = re.exec(xml)) && count++ < 5000) {
            const a = attrs(om[1]);
            const body = om[2];
            const o = { tris: null, comps: [] };
            const verts = [];
            const vre = /<vertex\b([^>]*?)\/?>/g; let vm;
            if (/<mesh\b/.test(body)) {
                while ((vm = vre.exec(body))) {
                    const v = attrs(vm[1]);
                    verts.push([Number(v.x), Number(v.y), Number(v.z)]);
                    if (verts.length > 3000000) fail('The model has too many vertices to convert.', 'too-large');
                }
                const tre = /<triangle\b([^>]*?)\/?>/g; let tm; const tris = [];
                while ((tm = tre.exec(body))) {
                    const t = attrs(tm[1]);
                    const idx = [Number(t.v1), Number(t.v2), Number(t.v3)];
                    if (!idx.every((n) => Number.isInteger(n) && n >= 0 && n < verts.length)) fail('A triangle points at a vertex that does not exist.');
                    tris.push(idx);
                    if (tris.length > MAX_TRIANGLES) fail('The model has more than ' + MAX_TRIANGLES + ' triangles, which is over the conversion limit.', 'too-large');
                }
                o.tris = tris; o.verts = verts;
            }
            const cre = /<component\b([^>]*?)\/?>/g; let cm;
            while ((cm = cre.exec(body)) && o.comps.length < 1000) { const c = attrs(cm[1]); o.comps.push({ id: c.objectid, m: matrixOf(c.transform) }); }
            objects.set(a.id, o);
        }
        const items = [];
        const ire = /<item\b([^>]*?)\/?>/g; let im;
        while ((im = ire.exec(xml)) && items.length < 5000) { const a = attrs(im[1]); items.push({ id: a.objectid, m: matrixOf(a.transform) }); }
        const list = items.length ? items : Array.from(objects.entries()).filter(([, o]) => o.tris).map(([id]) => ({ id, m: null }));
        const out = [];
        let n = 0;
        const emit = (id, m, depth) => {
            const o = objects.get(id);
            if (!o || depth > 8) return;
            if (o.tris) {
                for (const t of o.tris) {
                    for (const vi of t) {
                        const v = m ? applyMatrix(m, o.verts[vi]) : o.verts[vi];
                        out.push(v[0], v[1], v[2]);
                    }
                    if (++n > MAX_TRIANGLES) fail('The model has more than ' + MAX_TRIANGLES + ' triangles, which is over the conversion limit.', 'too-large');
                }
            }
            for (const c of o.comps) {
                const cm = m && c.m ? mul(c.m, m) : (c.m || m);
                emit(c.id, cm, depth + 1);
            }
        };
        for (const it of list) emit(it.id, it.m, 0);
        if (!out.length) fail('The 3MF file holds no triangles.');
        const tris = Float64Array.from(out);
        if (!tris.every(Number.isFinite)) fail('The model has a coordinate that is not a number.');
        return { tris, unit, warnings: ['3MF materials, colours, textures and slicer settings are left out; only corner positions are kept.'] };
    }
    function mul(a, b) {
        const A = [[a[0], a[1], a[2], 0], [a[3], a[4], a[5], 0], [a[6], a[7], a[8], 0], [a[9], a[10], a[11], 1]];
        const B = [[b[0], b[1], b[2], 0], [b[3], b[4], b[5], 0], [b[6], b[7], b[8], 0], [b[9], b[10], b[11], 1]];
        const r = [];
        for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) r.push(A[i][0] * B[0][j] + A[i][1] * B[1][j] + A[i][2] * B[2][j] + A[i][3] * B[3][j]);
        return r;
    }

    function floats(s, cap) {
        const parts = s.trim().split(/\s+/);
        if (parts.length > cap) fail('A data array in the model is larger than the conversion limit.', 'too-large');
        const out = new Float64Array(parts.length);
        for (let i = 0; i < parts.length; i++) { const v = Number(parts[i]); if (!Number.isFinite(v)) fail('A data array in the model holds a value that is not a number.'); out[i] = v; }
        return out;
    }

    function readDae(bytes) {
        if (bytes.length > MAX_XML) fail('The file is larger than the conversion limit.', 'too-large');
        const xml = text(bytes);
        if (!/<COLLADA\b/.test(xml)) fail('This is not a Collada file (the COLLADA element is missing).');
        const unitM = /<unit\b[^>]*\bmeter="([^"]+)"/.exec(xml);
        const unitName = /<unit\b[^>]*\bname="([^"]+)"/.exec(xml);
        const out = [];
        let n = 0; let geoms = 0;
        const gre = /<geometry\b[^>]*>([\s\S]*?)<\/geometry>/g; let gm;
        while ((gm = gre.exec(xml)) && geoms++ < 2000) {
            const mesh = /<mesh\b[^>]*>([\s\S]*?)<\/mesh>/.exec(gm[1]);
            if (!mesh) continue;
            const body = mesh[1];
            const sources = new Map();
            const sre = /<source\b([^>]*)>([\s\S]*?)<\/source>/g; let sm;
            while ((sm = sre.exec(body))) {
                const id = attrs(sm[1]).id;
                const fa = /<float_array\b[^>]*>([\s\S]*?)<\/float_array>/.exec(sm[2]);
                if (!id || !fa) continue;
                const stride = Number((/<accessor\b[^>]*\bstride="(\d+)"/.exec(sm[2]) || [])[1] || 3);
                sources.set(id, { data: floats(fa[1], MAX_FLOATS), stride });
            }
            const vertexSource = new Map();
            const vre = /<vertices\b([^>]*)>([\s\S]*?)<\/vertices>/g; let vm;
            while ((vm = vre.exec(body))) {
                const pos = /<input\b[^>]*semantic="POSITION"[^>]*>/.exec(vm[2]);
                if (pos) vertexSource.set(attrs(vm[1]).id, (attrs(pos[0]).source || '').replace(/^#/, ''));
            }
            const pre = /<(triangles|polylist|polygons)\b([^>]*)>([\s\S]*?)<\/\1>/g; let pm;
            while ((pm = pre.exec(body))) {
                const kind = pm[1];
                const inputs = []; const ire = /<input\b([^>]*?)\/?>/g; let im;
                while ((im = ire.exec(pm[3]))) inputs.push(attrs(im[1]));
                const vin = inputs.find((i) => i.semantic === 'VERTEX');
                if (!vin) continue;
                const src = sources.get(vertexSource.get((vin.source || '').replace(/^#/, '')));
                if (!src || src.stride < 3) continue;
                const step = Math.max(...inputs.map((i) => Number(i.offset || 0))) + 1;
                const off = Number(vin.offset || 0);
                const pTags = []; const ptre = /<p>([\s\S]*?)<\/p>/g; let pt;
                while ((pt = ptre.exec(pm[3]))) pTags.push(pt[1]);
                const vcount = kind === 'polylist' ? (/<vcount>([\s\S]*?)<\/vcount>/.exec(pm[3]) || [])[1] : null;
                const addPoly = (idx) => {
                    for (let k = 1; k + 1 < idx.length; k++) {
                        for (const vi of [idx[0], idx[k], idx[k + 1]]) {
                            if (vi < 0 || (vi + 1) * src.stride > src.data.length) fail('A face points at a vertex that does not exist.');
                            out.push(src.data[vi * src.stride], src.data[vi * src.stride + 1], src.data[vi * src.stride + 2]);
                        }
                        if (++n > MAX_TRIANGLES) fail('The model has more than ' + MAX_TRIANGLES + ' triangles, which is over the conversion limit.', 'too-large');
                    }
                };
                const indices = (s) => { const f = floats(s || '0', MAX_FLOATS); const r = []; for (let i = off; i < f.length; i += step) r.push(f[i]); return r; };
                if (kind === 'triangles') { const idx = indices(pTags[0]); for (let i = 0; i + 2 < idx.length; i += 3) addPoly(idx.slice(i, i + 3)); }
                else if (kind === 'polylist') { const idx = indices(pTags[0]); const counts = floats(vcount || '', MAX_FLOATS); let at = 0; for (const c of counts) { addPoly(idx.slice(at, at + c)); at += c; } }
                else for (const p of pTags) addPoly(indices(p));
            }
        }
        if (!out.length) fail('The Collada file holds no triangle geometry this converter can read.');
        const unit = unitName ? unitName[1] : unitM ? unitM[1] + ' meter' : 'meter';
        return { tris: Float64Array.from(out), unit, meter: unitM ? Number(unitM[1]) : 1, warnings: ['Collada materials, textures, animation and the scene transforms are left out; geometry is written as stored.'] };
    }

    async function convertMesh(ext, format, bytes) {
        const r = ext === '3mf' ? await read3mf(bytes) : readDae(bytes);
        const Mesh = need('UVMeshConvert');
        const warnings = r.warnings.slice();
        warnings.push('The model unit is ' + r.unit + '. STL, OBJ and GLB do not store a unit, so check the scale in the next program (glTF assumes metres).');
        warnings.push('Only corner positions are written: names, colours, normals and shared corners are not kept.');
        if (format === 'stl') return { data: Mesh.writeStlBinary(r.tris), ext: 'stl', warnings };
        if (format === 'obj') {
            if (r.tris.length / 9 > 400000) fail('This model has too many triangles for a text OBJ file. Choose STL or GLB.', 'too-large');
            return { data: Mesh.writeObj(r.tris), ext: 'obj', warnings };
        }
        const g = need('UVMediaGltfCore').trianglesToGltf(r.tris, true);
        return { data: g.data, ext: 'glb', warnings: warnings.concat(g.notes) };
    }

    // ------------------------------------------------------------------ reports

    async function cadReport(ext, bytes) {
        const S = need('UVStructCore');
        const e = ext;
        try {
            if (e === 'step' || e === 'stp') return C.fromObject('STEP file', S.parseStep(S.asText(bytes)));
            if (e === 'iges' || e === 'igs') return C.fromObject('IGES file', S.parseIges(S.asText(bytes)));
            if (e === 'dwg') return C.fromObject('DWG drawing', S.parseDwg(bytes));
            if (e === 'usda' || (e === 'usd' && bytes[0] === 0x23)) return C.fromObject('USD scene (text)', S.parseUsda(S.asText(bytes)));
            if (e === 'usdz') {
                const J = get('JSZip') || root.JSZip;
                if (!J) fail('The zip reader is not available in this window. Reload the window and try again.', 'unavailable');
                const zip = await J.loadAsync(bytes);
                return C.fromObject('usdz package', S.listUsdz(zip));
            }
            if (e === 'usd') {
                const r = C.newReport('USD scene (binary)', 'USD scene (binary)');
                r.summary.push(['File size', bytes.length + ' bytes'], ['Header', C.safeText(new TextDecoder('latin1').decode(bytes.subarray(0, 8)))]);
                r.notes.push('This is binary USD (crate). Its contents are not decoded.');
                return r;
            }
            if (e === 'fbx') return fbxReport(bytes);
            if (e === 'sketch' || e === 'xd' || e === 'fig') return await designReport(e, bytes);
        } catch (err) {
            if (err instanceof C.ReportError) throw err;
            fail(err instanceof Error && err.message ? err.message.slice(0, 300) : 'The file could not be read.');
        }
        return fail('Files of this type have no report.', 'unsupported');
    }

    function fbxReport(bytes) {
        const r = C.newReport('FBX model', 'FBX model');
        const binary = new TextDecoder('latin1').decode(bytes.subarray(0, 20)) === 'Kaydara FBX Binary ';
        r.summary.push(['File size', bytes.length + ' bytes'], ['Encoding', binary ? 'binary' : 'text']);
        if (binary && bytes.length >= 27) r.summary.push(['Version', String(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(23, true))]);
        if (!binary) {
            const t = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.length, 32 * 1024 * 1024)));
            if (!/FBXHeaderExtension|; FBX/.test(t.slice(0, 2000))) fail('This is not an FBX file.');
            const count = (re) => (t.match(re) || []).length;
            C.addSection(r, 'Entities', ['Kind', 'Count'], [['Geometry', count(/^\s*Geometry:/gm)], ['Model', count(/^\s*Model:/gm)], ['Material', count(/^\s*Material:/gm)], ['Texture', count(/^\s*Texture:/gm)]]);
        } else r.notes.push('The binary node tree is not decoded, so entity counts are not available.');
        r.notes.push('Geometry is not decoded; this report has the file header only.');
        return r;
    }

    async function designReport(kind, bytes) {
        const M = need('UVImgMeta');
        let res;
        if (kind === 'fig' && bytes.length > 8 && String.fromCharCode(...bytes.subarray(0, 8)) === 'fig-kiwi') {
            const k = M.scanFigKiwi(bytes);
            res = { ok: true, rows: k.rows, items: [] };
        } else if (kind === 'fig' && !(bytes[0] === 0x50 && bytes[1] === 0x4b)) fail('This is not a Figma file. It may be an older drawing format with the same extension.');
        else {
            const J = get('JSZip') || root.JSZip;
            if (!J) fail('The zip reader is not available in this window. Reload the window and try again.', 'unavailable');
            res = await M.readDesignZip(J, bytes, kind);
        }
        if (!res.ok) fail(res.error || 'The design file could not be read.');
        const r = C.newReport(kind === 'sketch' ? 'Sketch file' : kind === 'xd' ? 'Adobe XD file' : 'Figma file', kind);
        r.summary = res.rows.map((p) => [C.safeText(p[0]), C.safeText(p[1])]);
        if (res.items.length) C.addSection(r, 'Pages and artboards', ['Kind', 'Name', 'Detail'], res.items.map((i) => [i.group, i.name, i.detail]));
        r.notes.push('Layers and shapes are not exported; this report lists pages and artboards only.');
        return r;
    }

    const REPORT_EXTENSIONS = Object.freeze(['step', 'stp', 'iges', 'igs', 'dwg', 'fbx', 'usd', 'usda', 'usdz', 'sketch', 'xd', 'fig']);

    async function convertReport(ext, format, bytes) {
        if (!(bytes instanceof Uint8Array) || !bytes.length) fail('The file is empty.');
        if (bytes.length > C.LIMITS.MAX_BYTES) fail('The file is larger than the ' + Math.round(C.LIMITS.MAX_BYTES / 1048576) + ' MB report limit.', 'too-large');
        const r = await cadReport(ext, bytes);
        const warnings = ['This is a report, not a conversion: the geometry of ' + ext.toUpperCase() + ' files is not decoded, so no model is written.'];
        return format === 'report-text' ? { data: C.utf8(C.toText(r)), ext: 'txt', warnings } : { data: C.utf8(C.toJson(r)), ext: 'json', warnings };
    }

    async function convert(ext, format, bytes) {
        if (!(bytes instanceof Uint8Array) || !bytes.length) fail('The file is empty.');
        if (ext === 'dxf') return dxfToSvg(bytes);
        if (ext === '3mf' || ext === 'dae') return convertMesh(ext, format, bytes);
        return convertReport(ext, format, bytes);
    }

    return { REPORT_EXTENSIONS, MAX_TRIANGLES, convert, dxfToSvg, read3mf, readDae, cadReport };
});
