import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const G = require('../src/webview/engines/3d/geoCore.js');

/** A minimal shapefile with one polygon (two rings) and one point record. */
function shapefile() {
    const poly = 44 + 2 * 4 + 8 * 16;
    const total = 100 + (8 + 4 + poly - 4) + (8 + 20);
    const buf = new ArrayBuffer(total);
    const dv = new DataView(buf);
    dv.setInt32(0, 9994, false); dv.setInt32(24, total / 2, false); dv.setInt32(28, 1000, true); dv.setInt32(32, 5, true);
    let o = 100;
    dv.setInt32(o, 1, false); dv.setInt32(o + 4, (poly) / 2, false); o += 8;
    dv.setInt32(o, 5, true); o += 4;
    [0, 0, 10, 10].forEach((v, i) => dv.setFloat64(o + i * 8, v, true)); o += 32;
    dv.setInt32(o, 2, true); dv.setInt32(o + 4, 8, true); dv.setInt32(o + 8, 0, true); dv.setInt32(o + 12, 4, true); o += 16;
    [[0, 0], [0, 10], [10, 10], [0, 0], [2, 2], [2, 4], [4, 4], [2, 2]].forEach(([x, y]) => { dv.setFloat64(o, x, true); dv.setFloat64(o + 8, y, true); o += 16; });
    dv.setInt32(o, 2, false); dv.setInt32(o + 4, 10, false); o += 8;
    dv.setInt32(o, 1, true); dv.setFloat64(o + 4, 5, true); dv.setFloat64(o + 12, 6, true);
    return new Uint8Array(buf);
}

describe('GeoJSON', () => {
    it('reads features, properties and every geometry type', () => {
        const doc = { type: 'FeatureCollection', features: [
            { type: 'Feature', properties: { name: 'A', n: 3 }, geometry: { type: 'Point', coordinates: [1, 2] } },
            { type: 'Feature', properties: null, geometry: { type: 'MultiPolygon', coordinates: [[[[0, 0], [1, 0], [1, 1], [0, 0]]]] } },
            { type: 'Feature', properties: {}, geometry: { type: 'GeometryCollection', geometries: [{ type: 'LineString', coordinates: [[0, 0], [2, 2]] }] } },
        ] };
        const r = G.parseGeoJSON(JSON.stringify(doc));
        expect(r.features).toHaveLength(3);
        expect(r.features[0].name).toBe('A');
        expect(r.features[0].props.n).toBe('3');
        expect(r.features[1].parts[0].kind).toBe('polygon');
        expect(r.features[2].parts[0].kind).toBe('line');
        expect(G.summaryOf(r.features).kinds).toEqual({ point: 1, line: 1, polygon: 1 });
    });
    it('refuses text that is not GeoJSON', () => {
        expect(() => G.parseGeoJSON('{not json')).toThrow(/valid JSON/);
        expect(() => G.parseGeoJSON('{"a":1}')).toThrow(/No GeoJSON/);
    });
    it('ignores bad coordinates and deeply nested collections', () => {
        let g = { type: 'Point', coordinates: [1, 2] };
        for (let i = 0; i < 50; i++) g = { type: 'GeometryCollection', geometries: [g] };
        expect(G.parseGeoJSON(JSON.stringify({ type: 'Feature', geometry: g, properties: {} })).features[0].parts).toHaveLength(0);
        const bad = G.parseGeoJSON('{"type":"LineString","coordinates":[[1,2],["x",3],[null,1],[4,5]]}');
        expect(bad.features[0].parts[0].rings[0]).toEqual([[1, 2], [4, 5]]);
    });
});

describe('KML', () => {
    const kml = '<?xml version="1.0"?><kml><Document><Placemark><name>Hq &amp; Co</name><Point><coordinates>90.4,23.8,0</coordinates></Point></Placemark>'
        + '<Placemark><name><![CDATA[Route]]></name><LineString><coordinates>1,2 3,4 5,6</coordinates></LineString></Placemark>'
        + '<Placemark><Polygon><outerBoundaryIs><LinearRing><coordinates>0,0 4,0 4,4 0,0</coordinates></LinearRing></outerBoundaryIs><innerBoundaryIs><LinearRing><coordinates>1,1 2,1 2,2 1,1</coordinates></LinearRing></innerBoundaryIs></Polygon></Placemark></Document></kml>';
    it('reads points, lines and polygons with holes', () => {
        const r = G.parseKML(kml);
        expect(r.features.map((f) => f.name)).toEqual(['Hq & Co', 'Route', 'Placemark 3']);
        expect(r.features[0].parts[0].rings[0][0]).toEqual([90.4, 23.8]);
        expect(r.features[1].parts[0].rings[0]).toHaveLength(3);
        expect(r.features[2].parts[0].rings).toHaveLength(2);
    });
    it('survives truncated and foreign text', () => {
        expect(G.parseKML(kml.slice(0, 120)).features.length).toBeLessThanOrEqual(1);
        expect(() => G.parseKML('hello')).toThrow(/KML/);
        expect(G.parseKML('<kml><Placemark><Point><coordinates>a,b</coordinates></Point></Placemark></kml>').features[0].parts).toHaveLength(0);
    });
});

describe('GPX', () => {
    const gpx = '<gpx><wpt lat="23.7" lon="90.4"><name>Start</name><ele>12</ele></wpt><trk><name>Run</name><trkseg><trkpt lat="1" lon="2"/><trkpt lat="3" lon="4"></trkpt></trkseg></trk><rte><name>R</name><rtept lat="5" lon="6"/><rtept lat="7" lon="8"/></rte></gpx>';
    it('reads waypoints, tracks and routes', () => {
        const r = G.parseGPX(gpx);
        expect(r.features.map((f) => f.name)).toEqual(['Start', 'Run', 'R']);
        expect(r.features[0].props.elevation).toBe('12');
        expect(r.features[1].parts[0].rings[0]).toEqual([[2, 1], [4, 3]]);
        expect(r.features[2].parts[0].rings[0]).toHaveLength(2);
    });
    it('rejects other XML and skips points without coordinates', () => {
        expect(() => G.parseGPX('<kml/>')).toThrow(/GPX/);
        expect(G.parseGPX('<gpx><wpt lat="x" lon="1"/></gpx>').features).toHaveLength(0);
    });
});

describe('Shapefile and dBASE', () => {
    it('reads polygon rings and points', () => {
        const r = G.parseShp(shapefile());
        expect(r.header.typeName).toBe('Polygon');
        expect(r.features).toHaveLength(2);
        expect(r.features[0].parts[0].kind).toBe('polygon');
        expect(r.features[0].parts[0].rings).toHaveLength(2);
        expect(r.features[1].parts[0].kind).toBe('point');
        expect(r.features[1].parts[0].rings[0][0]).toEqual([5, 6]);
    });
    it('stops safely on truncated and foreign input', () => {
        const full = shapefile();
        expect(G.parseShp(full.subarray(0, 180)).truncated).toBe(true);
        expect(() => G.parseShp(new Uint8Array(50))).toThrow(/too short/);
        expect(() => G.parseShp(new Uint8Array(120))).toThrow(/9994/);
        const lie = full.slice(); new DataView(lie.buffer).setInt32(100 + 8 + 4 + 32 + 4, 2000000000, true);
        expect(G.parseShp(lie).features[0].parts).toHaveLength(0);
    });
    it('reads the table', () => {
        const head = 32 + 64 + 1; const rec = 1 + 5 + 3;
        const b = new Uint8Array(head + rec * 2 + 1);
        const dv = new DataView(b.buffer);
        b[0] = 3; dv.setUint32(4, 2, true); dv.setUint16(8, head, true); dv.setUint16(10, rec, true);
        [...'NAME'].forEach((c, i) => { b[32 + i] = c.charCodeAt(0); }); b[32 + 11] = 67; b[32 + 16] = 5;
        [...'POP'].forEach((c, i) => { b[64 + i] = c.charCodeAt(0); }); b[64 + 11] = 78; b[64 + 16] = 3; b[96] = 0x0d;
        const rows = [' ', 'Dhaka', ' 12', '*', 'Gone ', ' 99'];
        [...rows.slice(0, 3).join('')].forEach((c, i) => { b[head + i] = c.charCodeAt(0); });
        [...rows.slice(3).join('')].forEach((c, i) => { b[head + rec + i] = c.charCodeAt(0); });
        const t = G.parseDbf(b);
        expect(t.fields.map((f) => f.name)).toEqual(['NAME', 'POP']);
        expect(t.rows).toEqual([['Dhaka', '12']]);
        expect(G.parseDbf(b.subarray(0, head + 4)).damaged).toBe(true);
        expect(() => G.parseDbf(new Uint8Array(10))).toThrow(/too short/);
    });
});

describe('MBTiles and projection', () => {
    it('summarises metadata and tile counts', () => {
        const s = G.summarizeMbtiles([['name', 'World'], ['bounds', '-10,-5,10,5'], ['format', 'png']], [[2, 16], [0, 1], [1, 4]]);
        expect(s.total).toBe(21);
        expect(s.zooms.map((z) => z.zoom)).toEqual([0, 1, 2]);
        expect(s.bounds).toEqual([-10, -5, 10, 5]);
        expect(G.summarizeMbtiles(null, null).total).toBe(0);
    });
    it('projects into the box with latitude correction', () => {
        const b = { minX: 0, minY: 0, maxX: 10, maxY: 10 };
        const p = G.makeProjection(b, 200, 100, 10);
        const [x0, y0] = p(0, 0); const [x1, y1] = p(10, 10);
        expect(y0).toBeGreaterThan(y1);
        expect(x0).toBeGreaterThanOrEqual(10); expect(x1).toBeLessThanOrEqual(190);
        expect(y0).toBeLessThanOrEqual(90);
    });
});
