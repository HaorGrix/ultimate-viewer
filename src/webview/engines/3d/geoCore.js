/* Pure geometry readers for the map viewer: GeoJSON, KML, GPX, Shapefile (.shp), dBASE (.dbf) and MBTiles metadata.
 * Every reader treats the file as hostile: byte, feature, point and row caps, no recursion beyond a fixed depth, no code
 * from the file. All readers return the same shape list, { features: [{ name, props, parts: [{ kind, rings }] }] }, where
 * kind is 'point', 'line' or 'polygon' and each ring is an array of [x, y] pairs.
 * Loaded as a classic script (window.UVGeoCore) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVGeoCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const LIMITS = { maxBytes: 64 * 1024 * 1024, maxFeatures: 20000, maxPoints: 600000, maxRows: 5000, maxDepth: 8, maxProps: 40, maxText: 300 };

    const clip = (s) => { const v = String(s); return v.length > LIMITS.maxText ? v.slice(0, LIMITS.maxText) + '...' : v; };
    const isNum = (n) => typeof n === 'number' && Number.isFinite(n);

    /** Counts points while a reader runs and stops it at the cap. */
    function budget() {
        const state = { features: 0, points: 0, truncated: false };
        state.addFeature = () => { if (state.features >= LIMITS.maxFeatures) { state.truncated = true; return false; } state.features++; return true; };
        state.addPoints = (n) => { if (state.points + n > LIMITS.maxPoints) { state.truncated = true; return false; } state.points += n; return true; };
        return state;
    }

    // ---- GeoJSON ----------------------------------------------------------------------------------------------------
    function pointOf(c) { return Array.isArray(c) && isNum(c[0]) && isNum(c[1]) ? [c[0], c[1]] : null; }
    function ringOf(list, b) {
        if (!Array.isArray(list) || !b.addPoints(list.length)) return null;
        const ring = [];
        for (const c of list) { const p = pointOf(c); if (p) ring.push(p); }
        return ring;
    }

    function geoJsonParts(g, b, depth, out) {
        if (!g || typeof g !== 'object' || depth > LIMITS.maxDepth) return;
        const c = g.coordinates;
        switch (g.type) {
            case 'Point': { const p = pointOf(c); if (p && b.addPoints(1)) out.push({ kind: 'point', rings: [[p]] }); break; }
            case 'MultiPoint': { const r = ringOf(c, b); if (r) r.forEach((p) => out.push({ kind: 'point', rings: [[p]] })); break; }
            case 'LineString': { const r = ringOf(c, b); if (r && r.length) out.push({ kind: 'line', rings: [r] }); break; }
            case 'MultiLineString': if (Array.isArray(c)) for (const l of c) { const r = ringOf(l, b); if (r && r.length) out.push({ kind: 'line', rings: [r] }); } break;
            case 'Polygon': if (Array.isArray(c)) { const rings = c.map((r) => ringOf(r, b)).filter((r) => r && r.length); if (rings.length) out.push({ kind: 'polygon', rings }); } break;
            case 'MultiPolygon': if (Array.isArray(c)) for (const poly of c) { if (!Array.isArray(poly)) continue; const rings = poly.map((r) => ringOf(r, b)).filter((r) => r && r.length); if (rings.length) out.push({ kind: 'polygon', rings }); } break;
            case 'GeometryCollection': if (Array.isArray(g.geometries)) for (const sub of g.geometries) geoJsonParts(sub, b, depth + 1, out); break;
            default: break;
        }
    }

    function plainProps(p) {
        const props = {};
        if (!p || typeof p !== 'object' || Array.isArray(p)) return props;
        let n = 0;
        for (const key of Object.keys(p)) {
            if (n++ >= LIMITS.maxProps) break;
            const v = p[key];
            props[clip(key)] = v !== null && typeof v === 'object' ? clip(JSON.stringify(v)) : clip(v === null ? '' : v);
        }
        return props;
    }

    function nameOf(props, fallback) {
        for (const k of ['name', 'Name', 'NAME', 'title', 'label', 'id']) if (props[k]) return props[k];
        return fallback;
    }

    function parseGeoJSON(text) {
        if (typeof text !== 'string') throw new Error('GeoJSON text expected');
        if (text.length > LIMITS.maxBytes) throw new Error('This GeoJSON file is too large to draw.');
        let doc;
        try { doc = JSON.parse(text); } catch (e) { throw new Error('This is not valid JSON: ' + e.message, { cause: e }); }
        const b = budget();
        const features = [];
        const add = (geometry, properties, fallback) => {
            if (!b.addFeature()) return;
            const parts = [];
            geoJsonParts(geometry, b, 0, parts);
            const props = plainProps(properties);
            features.push({ name: clip(nameOf(props, fallback)), props, parts });
        };
        if (doc && doc.type === 'FeatureCollection' && Array.isArray(doc.features)) doc.features.forEach((f, i) => { if (f && typeof f === 'object') add(f.geometry, f.properties, 'Feature ' + (i + 1)); });
        else if (doc && doc.type === 'Feature') add(doc.geometry, doc.properties, 'Feature 1');
        else if (doc && typeof doc.type === 'string') add(doc, null, 'Geometry');
        else throw new Error('No GeoJSON features were found in this file.');
        return { features, truncated: b.truncated, format: 'GeoJSON' };
    }

    // ---- XML helpers for KML and GPX (a small scanner: no DOM, no entity expansion beyond the five standard ones) -------
    function decodeXml(s) {
        return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&(lt|gt|amp|quot|apos);/g, (m, k) => ({ lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }[k]));
    }

    /** The text between <tag ...> and </tag> for each occurrence, up to max. Returns [{ attrs, inner }]. */
    function blocks(text, tag, max) {
        const out = [];
        const open = '<' + tag;
        const close = '</' + tag + '>';
        let at = 0;
        while (out.length < max) {
            const s = text.indexOf(open, at);
            if (s < 0) break;
            const after = text.charAt(s + open.length);
            if (!(after === '>' || after === ' ' || after === '/' || after === '\n' || after === '\r' || after === '\t')) { at = s + open.length; continue; }
            const gt = text.indexOf('>', s);
            if (gt < 0) break;
            const attrs = text.slice(s + open.length, gt);
            if (text.charAt(gt - 1) === '/') { out.push({ attrs, inner: '' }); at = gt + 1; continue; }
            const e = text.indexOf(close, gt);
            if (e < 0) break;
            out.push({ attrs, inner: text.slice(gt + 1, e) });
            at = e + close.length;
        }
        return out;
    }

    const firstText = (inner, tag) => { const b = blocks(inner, tag, 1)[0]; return b ? clip(decodeXml(b.inner).trim()) : ''; };
    const attrOf = (attrs, name) => { const m = new RegExp('\\b' + name + '\\s*=\\s*"([^"]*)"').exec(attrs) || new RegExp('\\b' + name + "\\s*=\\s*'([^']*)'").exec(attrs); return m ? m[1] : null; };

    function kmlCoords(inner, b) {
        const blk = blocks(inner, 'coordinates', 1)[0];
        const raw = blk ? decodeXml(blk.inner) : '';
        const tokens = raw.trim().split(/\s+/).filter(Boolean);
        if (!b.addPoints(tokens.length)) return [];
        const ring = [];
        for (const tok of tokens) {
            const parts = tok.split(',');
            const x = Number(parts[0]);
            const y = Number(parts[1]);
            if (parts.length >= 2 && parts[0] !== '' && parts[1] !== '' && isNum(x) && isNum(y)) ring.push([x, y]);
        }
        return ring;
    }

    function kmlParts(inner, b) {
        const parts = [];
        for (const blk of blocks(inner, 'Point', LIMITS.maxFeatures)) { const r = kmlCoords(blk.inner, b); if (r.length) parts.push({ kind: 'point', rings: [[r[0]]] }); }
        for (const blk of blocks(inner, 'LineString', LIMITS.maxFeatures)) { const r = kmlCoords(blk.inner, b); if (r.length) parts.push({ kind: 'line', rings: [r] }); }
        for (const poly of blocks(inner, 'Polygon', LIMITS.maxFeatures)) {
            const rings = [];
            for (const lr of blocks(poly.inner, 'LinearRing', 64)) { const r = kmlCoords(lr.inner, b); if (r.length) rings.push(r); }
            if (rings.length) parts.push({ kind: 'polygon', rings });
        }
        return parts;
    }

    function parseKML(text) {
        if (typeof text !== 'string') throw new Error('KML text expected');
        if (text.length > LIMITS.maxBytes) throw new Error('This KML file is too large to draw.');
        if (text.indexOf('<kml') < 0 && text.indexOf('<Placemark') < 0) throw new Error('This does not look like a KML file.');
        const b = budget();
        const features = [];
        const marks = blocks(text, 'Placemark', LIMITS.maxFeatures + 1);
        for (let i = 0; i < marks.length; i++) {
            if (!b.addFeature()) break;
            const inner = marks[i].inner;
            const props = {};
            const description = firstText(inner, 'description');
            if (description) props.description = description;
            for (const tag of ['Data', 'SimpleData']) {
                for (const d of blocks(inner, tag, LIMITS.maxProps)) {
                    const key = attrOf(d.attrs, 'name');
                    if (key && Object.keys(props).length < LIMITS.maxProps) props[clip(key)] = tag === 'Data' ? firstText(d.inner, 'value') : clip(decodeXml(d.inner).trim());
                }
            }
            features.push({ name: firstText(inner, 'name') || 'Placemark ' + (i + 1), props, parts: kmlParts(inner, b) });
        }
        return { features, truncated: b.truncated || marks.length > LIMITS.maxFeatures, format: 'KML' };
    }

    function parseGPX(text) {
        if (typeof text !== 'string') throw new Error('GPX text expected');
        if (text.length > LIMITS.maxBytes) throw new Error('This GPX file is too large to draw.');
        if (text.indexOf('<gpx') < 0) throw new Error('This does not look like a GPX file.');
        const b = budget();
        const features = [];
        const latLon = (attrs) => { const lat = Number(attrOf(attrs, 'lat')); const lon = Number(attrOf(attrs, 'lon')); return attrOf(attrs, 'lat') !== null && attrOf(attrs, 'lon') !== null && isNum(lat) && isNum(lon) ? [lon, lat] : null; };
        const line = (inner, tag) => { const pts = blocks(inner, tag, LIMITS.maxPoints); if (!b.addPoints(pts.length)) return []; return pts.map((p) => latLon(p.attrs)).filter(Boolean); };
        blocks(text, 'wpt', LIMITS.maxFeatures).forEach((w, i) => {
            const p = latLon(w.attrs);
            if (!p || !b.addFeature() || !b.addPoints(1)) return;
            const props = {};
            const ele = firstText(w.inner, 'ele'); if (ele) props.elevation = ele;
            features.push({ name: firstText(w.inner, 'name') || 'Waypoint ' + (i + 1), props, parts: [{ kind: 'point', rings: [[p]] }] });
        });
        blocks(text, 'trk', LIMITS.maxFeatures).forEach((trk, i) => {
            if (!b.addFeature()) return;
            const segs = blocks(trk.inner, 'trkseg', 1000).map((s) => line(s.inner, 'trkpt')).filter((r) => r.length);
            features.push({ name: firstText(trk.inner, 'name') || 'Track ' + (i + 1), props: { segments: String(segs.length) }, parts: segs.map((r) => ({ kind: 'line', rings: [r] })) });
        });
        blocks(text, 'rte', LIMITS.maxFeatures).forEach((rte, i) => {
            if (!b.addFeature()) return;
            const r = line(rte.inner, 'rtept');
            features.push({ name: firstText(rte.inner, 'name') || 'Route ' + (i + 1), props: {}, parts: r.length ? [{ kind: 'line', rings: [r] }] : [] });
        });
        return { features, truncated: b.truncated, format: 'GPX' };
    }

    // ---- Shapefile ---------------------------------------------------------------------------------------------------
    const SHAPE_NAMES = { 0: 'Null', 1: 'Point', 3: 'PolyLine', 5: 'Polygon', 8: 'MultiPoint', 11: 'PointZ', 13: 'PolyLineZ', 15: 'PolygonZ', 18: 'MultiPointZ', 21: 'PointM', 23: 'PolyLineM', 25: 'PolygonM', 28: 'MultiPointM', 31: 'MultiPatch' };

    function parseShp(bytes) {
        if (!(bytes instanceof Uint8Array)) throw new Error('Bytes expected');
        if (bytes.length < 100) throw new Error('This file is too short to be a shapefile.');
        const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        if (dv.getInt32(0, false) !== 9994) throw new Error('This is not a shapefile (the file code 9994 is missing).');
        const shapeType = dv.getInt32(32, true);
        const header = { shapeType, typeName: SHAPE_NAMES[shapeType] || 'Unknown (' + shapeType + ')', bbox: [dv.getFloat64(36, true), dv.getFloat64(44, true), dv.getFloat64(52, true), dv.getFloat64(60, true)] };
        const b = budget();
        const features = [];
        let off = 100;
        while (off + 8 <= bytes.length) {
            const contentBytes = dv.getInt32(off + 4, false) * 2;
            const start = off + 8;
            const end = start + contentBytes;
            if (contentBytes < 4 || end > bytes.length) { b.truncated = true; break; }
            if (!b.addFeature()) break;
            const type = dv.getInt32(start, true);
            const parts = readShape(dv, start, end, type, b);
            features.push({ name: 'Record ' + dv.getInt32(off, false), props: { type: SHAPE_NAMES[type] || String(type) }, parts });
            off = end;
        }
        return { features, truncated: b.truncated, format: 'Shapefile', header };
    }

    function readShape(dv, start, end, type, b) {
        const base = type % 10;
        if (type === 0) return [];
        if (base === 1) { // point types: x, y at +4
            if (start + 20 > end) return [];
            const x = dv.getFloat64(start + 4, true); const y = dv.getFloat64(start + 12, true);
            return isNum(x) && isNum(y) && b.addPoints(1) ? [{ kind: 'point', rings: [[[x, y]]] }] : [];
        }
        if (base === 8) { // multipoint: box(32), numPoints
            if (start + 40 > end) return [];
            const n = dv.getInt32(start + 36, true);
            if (n < 0 || start + 40 + n * 16 > end || !b.addPoints(n)) return [];
            const parts = [];
            for (let i = 0; i < n; i++) parts.push({ kind: 'point', rings: [[[dv.getFloat64(start + 40 + i * 16, true), dv.getFloat64(start + 48 + i * 16, true)]]] });
            return parts;
        }
        if (base === 3 || base === 5) { // polyline and polygon: box(32), numParts, numPoints, parts[], points[]
            if (start + 44 > end) return [];
            const numParts = dv.getInt32(start + 36, true);
            const numPoints = dv.getInt32(start + 40, true);
            const partsAt = start + 44;
            const pointsAt = partsAt + numParts * 4;
            if (numParts < 0 || numPoints < 0 || numParts > 100000 || pointsAt + numPoints * 16 > end || !b.addPoints(numPoints)) return [];
            const rings = [];
            for (let p = 0; p < numParts; p++) {
                const from = dv.getInt32(partsAt + p * 4, true);
                const to = p + 1 < numParts ? dv.getInt32(partsAt + (p + 1) * 4, true) : numPoints;
                if (from < 0 || to > numPoints || from >= to) continue;
                const ring = [];
                for (let i = from; i < to; i++) ring.push([dv.getFloat64(pointsAt + i * 16, true), dv.getFloat64(pointsAt + i * 16 + 8, true)]);
                rings.push(ring);
            }
            if (!rings.length) return [];
            return base === 5 ? [{ kind: 'polygon', rings }] : rings.map((r) => ({ kind: 'line', rings: [r] }));
        }
        return [];
    }

    // ---- dBASE (.dbf) -------------------------------------------------------------------------------------------------
    function parseDbf(bytes) {
        if (!(bytes instanceof Uint8Array)) throw new Error('Bytes expected');
        if (bytes.length < 33) throw new Error('This file is too short to be a dBASE table.');
        const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const records = dv.getUint32(4, true);
        const headerLen = dv.getUint16(8, true);
        const recLen = dv.getUint16(10, true);
        if (headerLen < 33 || headerLen > bytes.length || recLen < 1) throw new Error('The dBASE header is damaged.');
        const text = (from, len) => { let s = ''; for (let i = from; i < from + len && i < bytes.length && bytes[i] !== 0; i++) s += String.fromCharCode(bytes[i]); return s.trim(); };
        const fields = [];
        for (let o = 32; o + 32 <= headerLen && bytes[o] !== 0x0d && fields.length < 255; o += 32) fields.push({ name: clip(text(o, 11)), type: String.fromCharCode(bytes[o + 11]), length: bytes[o + 16] });
        const rows = [];
        const available = Math.floor((bytes.length - headerLen) / recLen);
        const count = Math.min(records, available);
        for (let r = 0; r < count && rows.length < LIMITS.maxRows; r++) {
            const base = headerLen + r * recLen;
            if (bytes[base] === 0x2a) continue; // deleted record
            let at = base + 1;
            rows.push(fields.map((f) => { const v = clip(text(at, f.length)); at += f.length; return v; }));
        }
        return { fields, rows, recordCount: records, truncated: count > rows.length && rows.length >= LIMITS.maxRows, damaged: records > available };
    }

    // ---- MBTiles ----------------------------------------------------------------------------------------------------
    /** Summary from the rows of `SELECT name, value FROM metadata` and `SELECT zoom_level, COUNT(*) FROM tiles GROUP BY zoom_level`. */
    function summarizeMbtiles(metaRows, zoomRows) {
        const meta = {};
        for (const r of (metaRows || []).slice(0, 200)) if (Array.isArray(r) && r.length >= 2) meta[clip(r[0])] = clip(r[1] === null ? '' : r[1]);
        const zooms = (zoomRows || []).slice(0, 40).map((r) => ({ zoom: Number(r[0]), tiles: Number(r[1]) })).filter((z) => isNum(z.zoom) && isNum(z.tiles)).sort((a, b) => a.zoom - b.zoom);
        const total = zooms.reduce((s, z) => s + z.tiles, 0);
        let bounds = null;
        if (meta.bounds) { const p = meta.bounds.split(',').map(Number); if (p.length === 4 && p.every(isNum)) bounds = p; }
        return { meta, zooms, total, bounds };
    }

    // ---- drawing support ---------------------------------------------------------------------------------------------
    function boundsOf(features) {
        let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity; let count = 0;
        for (const f of features) for (const p of f.parts) for (const ring of p.rings) for (const pt of ring) {
            if (pt[0] < minX) minX = pt[0]; if (pt[0] > maxX) maxX = pt[0];
            if (pt[1] < minY) minY = pt[1]; if (pt[1] > maxY) maxY = pt[1];
            count++;
        }
        return count ? { minX, minY, maxX, maxY, count } : null;
    }

    /** Maps data coordinates to pixels: longitude and latitude get a cosine correction, other coordinates are scaled evenly. */
    function makeProjection(bounds, width, height, pad) {
        const geographic = bounds.minX >= -180 && bounds.maxX <= 180 && bounds.minY >= -90 && bounds.maxY <= 90;
        const kx = geographic ? Math.cos(((bounds.minY + bounds.maxY) / 2) * Math.PI / 180) || 1 : 1;
        const w = Math.max((bounds.maxX - bounds.minX) * kx, 1e-9);
        const h = Math.max(bounds.maxY - bounds.minY, 1e-9);
        const scale = Math.min((width - 2 * pad) / w, (height - 2 * pad) / h);
        const ox = pad + ((width - 2 * pad) - w * scale) / 2;
        const oy = pad + ((height - 2 * pad) - h * scale) / 2;
        return (x, y) => [ox + (x - bounds.minX) * kx * scale, height - (oy + (y - bounds.minY) * scale)];
    }

    function summaryOf(features) {
        const kinds = { point: 0, line: 0, polygon: 0 };
        let vertices = 0;
        for (const f of features) for (const p of f.parts) { kinds[p.kind]++; for (const r of p.rings) vertices += r.length; }
        return { features: features.length, vertices, kinds, bounds: boundsOf(features) };
    }

    return { LIMITS, SHAPE_NAMES, parseGeoJSON, parseKML, parseGPX, parseShp, parseDbf, summarizeMbtiles, boundsOf, makeProjection, summaryOf };
});
