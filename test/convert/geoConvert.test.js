import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const G = require('../../src/webview/engines/convert/geoConvert.js');
const Geo = require('../../src/webview/engines/3d/geoCore.js');
const enc = (s) => new TextEncoder().encode(s);
const dec = (b) => new TextDecoder().decode(b);

const GEOJSON = JSON.stringify({
    type: 'FeatureCollection',
    features: [
        { type: 'Feature', properties: { name: 'Cafe <1> & "bar"', rating: 5 }, geometry: { type: 'Point', coordinates: [90.4, 23.8] } },
        { type: 'Feature', properties: { name: 'Road' }, geometry: { type: 'LineString', coordinates: [[90, 23], [91, 24], [92, 24]] } },
        { type: 'Feature', properties: { name: 'Park' }, geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] } },
    ],
});

const shapes = (parsed) => parsed.features.map((f) => f.parts.map((p) => p.kind + ':' + JSON.stringify(p.rings)).join('|'));

describe('map conversion', () => {
    it('offers targets per source', () => {
        expect(G.targetsFor('shp').map((t) => t.format)).toEqual(['geojson']);
        expect(G.targetsFor('kml').map((t) => t.format)).toEqual(['geojson', 'gpx']);
        expect(G.targetsFor('png')).toEqual([]);
    });

    it('geojson to kml and back keeps names, attributes and shapes', () => {
        const kml = G.convert('geojson', 'kml', enc(GEOJSON));
        expect(kml.ok).toBe(true);
        expect(dec(kml.data)).toContain('Cafe &lt;1&gt; &amp; &quot;bar&quot;');
        const back = Geo.parseKML(dec(kml.data));
        expect(back.features.map((f) => f.name)).toEqual(['Cafe <1> & "bar"', 'Road', 'Park']);
        expect(shapes(back)).toEqual(shapes(Geo.parseGeoJSON(GEOJSON)));
        const json = G.convert('kml', 'geojson', kml.data);
        expect(json.ok).toBe(true);
        expect(JSON.parse(dec(json.data)).features[0].properties.rating).toBe('5');
    });

    it('geojson to gpx says polygons and attributes are lost; gpx round trips points and lines', () => {
        const gpx = G.convert('geojson', 'gpx', enc(GEOJSON));
        expect(gpx.ok).toBe(true);
        expect(gpx.warnings.join(' ')).toMatch(/no polygons/);
        expect(gpx.warnings.join(' ')).toMatch(/other attributes are dropped/);
        const back = Geo.parseGPX(dec(gpx.data));
        expect(back.features.some((f) => f.name === 'Cafe <1> & "bar"' && f.parts[0].kind === 'point')).toBe(true);
        expect(back.features.find((f) => f.name === 'Road').parts[0].rings[0]).toEqual([[90, 23], [91, 24], [92, 24]]);
    });

    it('shp to geojson converts geometry only and names the loss', () => {
        const shp = new Uint8Array(100 + 8 + 20); const dv = new DataView(shp.buffer);
        dv.setInt32(0, 9994, false); dv.setInt32(24, shp.length / 2, false); dv.setInt32(28, 1000, true); dv.setInt32(32, 1, true);
        dv.setInt32(100, 1, false); dv.setInt32(104, 10, false); dv.setInt32(108, 1, true); dv.setFloat64(112, 10.5, true); dv.setFloat64(120, 20.5, true);
        const r = G.convert('shp', 'geojson', shp);
        expect(r.ok).toBe(true);
        expect(JSON.parse(dec(r.data)).features[0].geometry).toEqual({ type: 'Point', coordinates: [10.5, 20.5] });
        expect(r.warnings.join(' ')).toMatch(/\.dbf/);
    });

    it('refuses projected coordinates for kml and warns for geojson', () => {
        const projected = enc(JSON.stringify({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [500000, 4000000] } }));
        expect(G.convert('geojson', 'kml', projected).error.message).toMatch(/projected/);
        const shp = new Uint8Array(128); const dv = new DataView(shp.buffer);
        dv.setInt32(0, 9994, false); dv.setInt32(32, 1, true); dv.setInt32(100, 1, false); dv.setInt32(104, 10, false); dv.setInt32(108, 1, true); dv.setFloat64(112, 500000, true); dv.setFloat64(120, 4000000, true);
        expect(G.convert('shp', 'geojson', shp).warnings.join(' ')).toMatch(/projected/);
    });

    it('rejects hostile and malformed input without throwing', () => {
        expect(G.convert('geojson', 'kml', enc('not json')).ok).toBe(false);
        expect(G.convert('geojson', 'kml', enc('{"type":"FeatureCollection","features":[]}')).error.message).toMatch(/no features/);
        expect(G.convert('geojson', 'kml', enc('{"type":"Feature","geometry":{"type":"Point","coordinates":["a",1]},"properties":{}}')).ok).toBe(false);
        expect(G.convert('kml', 'gpx', enc('<html></html>')).ok).toBe(false);
        expect(G.convert('kml', 'gpx', new Uint8Array([0xff, 0xfe, 0xfd])).error.message).toMatch(/UTF-8/);
        expect(G.convert('shp', 'geojson', new Uint8Array(10)).ok).toBe(false);
        expect(G.convert('geojson', 'geojson', enc(GEOJSON)).ok).toBe(false);
        expect(G.convert('geojson', 'shp', enc(GEOJSON)).ok).toBe(false);
        const deep = '{"type":"GeometryCollection","geometries":[' .repeat(50) + ']}'.repeat(50);
        expect(G.convert('geojson', 'kml', enc(deep)).ok).toBe(false);
    });
});
