/* Map file conversion between GeoJSON, KML and GPX (points, lines and polygons), and Shapefile geometry to GeoJSON. Pure logic,
 * no DOM. The readers are the map viewer's own (UVGeoCore), so a file converts only if the viewer can draw it; this file adds the
 * writers and the plain sentences about what each target cannot hold. The input is hostile: the readers cap bytes, features and
 * points, every name and value is escaped when written, and coordinates must be finite numbers.
 *
 * Classic script (window.UVGeoConvert) and CommonJS for the Node tests. Needs UVGeoCore. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('../3d/geoCore.js'));
    else root.UVGeoConvert = factory(root.UVGeoCore);
})(typeof self !== 'undefined' ? self : this, function (Geo) {
    'use strict';

    class GeoConvertError extends Error { constructor(code, message) { super(message); this.name = 'GeoConvertError'; this.code = code; } }
    const fail = (message, code) => { throw new GeoConvertError(code || 'invalid', message); };

    const FORMATS = Object.freeze({
        geojson: { label: 'GeoJSON (.geojson)', ext: 'geojson' },
        kml: { label: 'KML (.kml)', ext: 'kml' },
        gpx: { label: 'GPX (.gpx)', ext: 'gpx' },
    });
    const SOURCES = Object.freeze(['geojson', 'kml', 'gpx', 'shp']);
    const GENERIC_NAME = /^(Feature|Geometry|Placemark|Waypoint|Track|Route|Record) \d+$/;

    const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
        // eslint-disable-next-line no-control-regex -- control characters cannot appear in XML and are removed on purpose
        .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '');

    const closed = (ring) => (ring.length > 1 && (ring[0][0] !== ring[ring.length - 1][0] || ring[0][1] !== ring[ring.length - 1][1]) ? ring.concat([ring[0]]) : ring);
    const inRange = (p) => p[0] >= -180 && p[0] <= 180 && p[1] >= -90 && p[1] <= 90;
    const allPoints = (features) => features.flatMap((f) => f.parts.flatMap((p) => p.rings.flat()));

    // ---- writers

    function geometryOf(parts) {
        const geoms = [];
        const points = parts.filter((p) => p.kind === 'point');
        const lines = parts.filter((p) => p.kind === 'line');
        const polys = parts.filter((p) => p.kind === 'polygon');
        if (points.length === 1) geoms.push({ type: 'Point', coordinates: points[0].rings[0][0] });
        else if (points.length > 1) geoms.push({ type: 'MultiPoint', coordinates: points.map((p) => p.rings[0][0]) });
        if (lines.length === 1) geoms.push({ type: 'LineString', coordinates: lines[0].rings[0] });
        else if (lines.length > 1) geoms.push({ type: 'MultiLineString', coordinates: lines.map((p) => p.rings[0]) });
        if (polys.length === 1) geoms.push({ type: 'Polygon', coordinates: polys[0].rings.map(closed) });
        else if (polys.length > 1) geoms.push({ type: 'MultiPolygon', coordinates: polys.map((p) => p.rings.map(closed)) });
        if (geoms.length === 0) return null;
        return geoms.length === 1 ? geoms[0] : { type: 'GeometryCollection', geometries: geoms };
    }

    function writeGeoJson(features) {
        const out = features.map((f) => {
            const properties = Object.assign({}, f.props);
            if (f.name && !GENERIC_NAME.test(f.name) && !('name' in properties)) properties.name = f.name;
            return { type: 'Feature', geometry: geometryOf(f.parts), properties };
        });
        return JSON.stringify({ type: 'FeatureCollection', features: out }, null, 2) + '\n';
    }

    const coordText = (ring) => ring.map((p) => p[0] + ',' + p[1]).join(' ');

    function kmlGeometry(part) {
        if (part.kind === 'point') return '<Point><coordinates>' + coordText(part.rings[0].slice(0, 1)) + '</coordinates></Point>';
        if (part.kind === 'line') return '<LineString><coordinates>' + coordText(part.rings[0]) + '</coordinates></LineString>';
        const rings = part.rings.map(closed);
        const inner = rings.slice(1).map((r) => '<innerBoundaryIs><LinearRing><coordinates>' + coordText(r) + '</coordinates></LinearRing></innerBoundaryIs>').join('');
        return '<Polygon><outerBoundaryIs><LinearRing><coordinates>' + coordText(rings[0]) + '</coordinates></LinearRing></outerBoundaryIs>' + inner + '</Polygon>';
    }

    function writeKml(features) {
        const lines = ['<?xml version="1.0" encoding="UTF-8"?>', '<kml xmlns="http://www.opengis.net/kml/2.2">', '<Document>'];
        for (const f of features) {
            const props = Object.assign({}, f.props);
            const description = props.description === undefined ? null : props.description;
            delete props.description;
            let item = '<Placemark><name>' + esc(f.name) + '</name>';
            if (description !== null) item += '<description>' + esc(description) + '</description>';
            const keys = Object.keys(props);
            if (keys.length) item += '<ExtendedData>' + keys.map((k) => '<Data name="' + esc(k) + '"><value>' + esc(props[k]) + '</value></Data>').join('') + '</ExtendedData>';
            if (f.parts.length === 1) item += kmlGeometry(f.parts[0]);
            else if (f.parts.length > 1) item += '<MultiGeometry>' + f.parts.map(kmlGeometry).join('') + '</MultiGeometry>';
            lines.push(item + '</Placemark>');
        }
        lines.push('</Document>', '</kml>');
        return lines.join('\n') + '\n';
    }

    function writeGpx(features) {
        const lines = ['<?xml version="1.0" encoding="UTF-8"?>', '<gpx version="1.1" creator="FileGrix" xmlns="http://www.topografix.com/GPX/1/1">'];
        const pt = (tag, p, extra) => '<' + tag + ' lat="' + p[1] + '" lon="' + p[0] + '">' + (extra || '') + '</' + tag + '>';
        const track = (name, rings) => '<trk><name>' + esc(name) + '</name>' + rings.map((r) => '<trkseg>' + r.map((p) => pt('trkpt', p)).join('') + '</trkseg>').join('') + '</trk>';
        for (const f of features) {
            const ele = f.props.elevation !== undefined ? f.props.elevation : f.props.ele;
            const eleText = ele !== undefined && Number.isFinite(Number(ele)) && String(ele).trim() !== '' ? '<ele>' + Number(ele) + '</ele>' : '';
            const nameText = '<name>' + esc(f.name) + '</name>';
            const linesOf = f.parts.filter((p) => p.kind === 'line').map((p) => p.rings[0]);
            const polys = f.parts.filter((p) => p.kind === 'polygon').flatMap((p) => p.rings.map(closed));
            for (const part of f.parts) if (part.kind === 'point') lines.push(pt('wpt', part.rings[0][0], nameText + eleText));
            if (linesOf.length) lines.push(track(f.name, linesOf));
            if (polys.length) lines.push(track(f.name, polys));
        }
        lines.push('</gpx>');
        return lines.join('\n') + '\n';
    }

    // ---- reading and notes

    function read(ext, bytes) {
        if (ext === 'shp') return Geo.parseShp(bytes);
        let text;
        try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return fail('This file is not valid UTF-8 text.'); }
        if (ext === 'kml') return Geo.parseKML(text);
        if (ext === 'gpx') return Geo.parseGPX(text);
        return Geo.parseGeoJSON(text);
    }

    function notesFor(from, to, parsed) {
        const notes = new Set();
        notes.add('Only longitude and latitude are kept. Heights (a third coordinate) are dropped.');
        if (parsed.truncated) notes.add('The file is larger than the map limits, so only the first part of it is converted.');
        if (from === 'shp') {
            notes.add('Only the geometry is converted. The attribute table (.dbf) cannot be read from the page, so no attributes are written.');
            notes.add('The coordinate system (.prj) is not read. If the coordinates are not longitude and latitude, the result is not valid GeoJSON.');
        }
        const hasProps = parsed.features.some((f) => Object.keys(f.props).length > 0);
        if (to === 'gpx') {
            if (parsed.features.some((f) => f.parts.some((p) => p.kind === 'polygon'))) notes.add('GPX has no polygons. Each polygon ring is written as a track along its outline.');
            if (parsed.features.some((f) => Object.keys(f.props).some((k) => !['elevation', 'ele'].includes(k)))) notes.add('GPX holds only a name and a height, so the other attributes are dropped.');
            if (parsed.features.some((f) => f.parts.length > 1 && f.parts.some((p) => p.kind === 'point'))) notes.add('A feature with several parts becomes separate waypoints and tracks.');
        }
        if (to === 'kml' && hasProps) notes.add('Attributes are written as KML extended data, and all values become text.');
        if (to === 'geojson' && (from === 'kml' || from === 'gpx') && hasProps) notes.add('Attribute values are text, because the source file stores no types.');
        if ((from === 'kml' || from === 'gpx') && to !== from) notes.add('Styles, icons, timestamps and folders are not converted.');
        if (from === 'geojson' && to !== 'geojson') notes.add('Nested feature collections, ids and bounding boxes are not kept.');
        if (parsed.features.some((f) => f.parts.length === 0)) notes.add('Features without drawable geometry are written without a shape.');
        return notes;
    }

    // ---- public API

    /** The formats a map file extension can become, as [{ format, label, ext }]. Empty for other extensions. */
    function targetsFor(ext) {
        const from = String(ext || '').toLowerCase();
        if (!SOURCES.includes(from)) return [];
        return Object.keys(FORMATS).filter((k) => k !== from && !(from === 'shp' && k !== 'geojson')).map((k) => ({ format: k, label: FORMATS[k].label, ext: FORMATS[k].ext }));
    }

    /** Converts map file bytes. Returns { ok: true, data, ext, warnings } or { ok: false, error: { code, message } }. Never throws. */
    function convert(ext, target, bytes) {
        try {
            const from = String(ext || '').toLowerCase();
            if (!SOURCES.includes(from)) fail('Files of this type cannot be converted here.', 'unsupported');
            if (!targetsFor(from).some((t) => t.format === target)) fail('Choose a different target format.', 'unsupported');
            if (!(bytes instanceof Uint8Array)) fail('The file has no data to convert.');
            if (bytes.length > Geo.LIMITS.maxBytes) fail('The file is larger than the conversion limit.', 'too-large');
            const parsed = read(from, bytes);
            if (parsed.features.length === 0) fail('The file holds no features to convert.');
            const points = allPoints(parsed.features);
            if (points.length === 0) fail('The file holds no points, lines or polygons to convert.');
            const notes = notesFor(from, target, parsed);
            if ((target === 'kml' || target === 'gpx') && !points.every(inRange)) fail('Some coordinates are outside longitude -180 to 180 and latitude -90 to 90. The file may use a projected coordinate system, which ' + FORMATS[target].ext.toUpperCase() + ' cannot hold.', 'shape');
            if (target === 'geojson' && !points.every(inRange)) notes.add('Some coordinates are outside longitude and latitude ranges, so they are probably in a projected system. GeoJSON expects longitude and latitude.');
            const text = target === 'geojson' ? writeGeoJson(parsed.features) : target === 'kml' ? writeKml(parsed.features) : writeGpx(parsed.features);
            return { ok: true, data: new TextEncoder().encode(text), ext: FORMATS[target].ext, warnings: Array.from(notes) };
        } catch (e) {
            if (e instanceof GeoConvertError) return { ok: false, error: { code: e.code, message: e.message } };
            if (e instanceof Error && e.message) return { ok: false, error: { code: 'invalid', message: e.message } };
            return { ok: false, error: { code: 'internal', message: 'The conversion failed unexpectedly.' } };
        }
    }

    return { FORMATS, SOURCES, targetsFor, convert };
});
