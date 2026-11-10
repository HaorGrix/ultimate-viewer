/* Geo editor logic for .kml and .gpx: a table of placemarks, waypoints, routes and tracks. Rename, edit the coordinates of a
 * point (latitude -90..90, longitude -180..180), delete, reorder, simplify a track by a tolerance in metres, and remove time
 * stamps. Every change is a splice of the original XML text, so the rest of the file stays byte for byte. No DOM.
 * view(text, ext) describes the form; apply(text, ext, op) returns { ok, text, warnings } or { ok: false, error }. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./tgKit.js'), require('./tgXml.js'));
    else root.UVTgGeo = factory(root.UVTgKit, root.UVTgXml);
})(typeof self !== 'undefined' ? self : this, function (Kit, X) {
    'use strict';

    const { fail, ok, guard, field, splice } = Kit;
    const EXTENSIONS = ['kml', 'gpx'];
    const DECIMAL = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;
    const MAX_SIMPLIFY = 200000;

    function checkCoord(value, label, limit) {
        const v = Kit.lineValue(value, label).trim();
        if (!DECIMAL.test(v) || !Number.isFinite(Number(v))) fail(label + ' must be a plain decimal number.');
        if (Math.abs(Number(v)) > limit) fail(label + ' must be between -' + limit + ' and ' + limit + '.');
        return v;
    }

    /** Reads a KML coordinates text into tuples { lon, lat, rest } with range checks; throws on bad data. */
    function readTuples(textValue) {
        const parts = textValue.trim().split(/\s+/).filter(Boolean);
        if (parts.length > Kit.LIMITS.maxPoints) fail('This line has too many points to edit.');
        return parts.map((p) => {
            const c = p.split(',');
            const lon = Number(c[0]); const lat = Number(c[1]);
            if (c.length < 2 || !Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lat) > 90 || Math.abs(lon) > 180) fail('A point has coordinates out of range.');
            return { lon, lat, raw: p };
        });
    }

    function items(text, ext) {
        const rootEl = X.parse(text);
        const rootName = X.local(rootEl.name);
        if (ext === 'gpx' && rootName !== 'gpx') fail('This is not a GPX file.');
        if (ext === 'kml' && rootName !== 'kml') fail('This is not a KML file.');
        const list = [];
        if (ext === 'gpx') {
            for (const el of X.kids(rootEl)) {
                const n = X.local(el.name);
                if (n === 'wpt') list.push({ el, kind: 'point' });
                else if (n === 'rte') list.push({ el, kind: 'route' });
                else if (n === 'trk') list.push({ el, kind: 'track' });
            }
        } else {
            for (const el of X.descendants(rootEl, 'Placemark')) {
                const kind = X.descendants(el, 'Point', 1).length ? 'point' : X.descendants(el, 'LineString', 1).length ? 'track' : 'other';
                list.push({ el, kind });
            }
        }
        return list;
    }

    /** The point elements of a gpx route or track, or the KML line coordinates element. */
    function pointsOf(text, ext, item) {
        if (ext === 'gpx') {
            const els = item.kind === 'route' ? X.descendants(item.el, 'rtept', Kit.LIMITS.maxPoints + 1) : X.descendants(item.el, 'trkpt', Kit.LIMITS.maxPoints + 1);
            if (els.length > Kit.LIMITS.maxPoints) fail('This track has too many points to edit.');
            return els.map((el) => {
                const lat = Number(X.attrOf(text, el, 'lat')); const lon = Number(X.attrOf(text, el, 'lon'));
                if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) fail('A point has coordinates out of range.');
                return { el, lat, lon };
            });
        }
        const coords = X.descendants(item.el, 'LineString', 1).map((l) => X.child(l, 'coordinates'))[0];
        if (!coords) return [];
        return readTuples(X.textOf(text, coords) || '').map((t) => Object.assign(t, { coords }));
    }

    function pointCoords(text, ext, item) {
        if (ext === 'gpx') return { lat: X.attrOf(text, item.el, 'lat') || '', lon: X.attrOf(text, item.el, 'lon') || '' };
        const c = X.child(X.descendants(item.el, 'Point', 1)[0], 'coordinates');
        const p = ((c && X.textOf(text, c)) || '').trim().split(',');
        return { lon: (p[0] || '').trim(), lat: (p[1] || '').trim() };
    }

    function view(text, ext) {
        return guard(() => {
            const list = items(text, ext);
            const timed = ext === 'gpx' ? 'Remove all time stamps' : 'Remove all time stamps';
            return {
                ok: true, kind: 'form', canAdd: false, canDelete: true, canMove: true, global: [],
                actions: [{ id: 'remove-times-all', label: timed }],
                notes: ['The rest of the file is kept as it is. Tracks are simplified by distance in metres.'],
                total: list.length, truncated: list.length > Kit.LIMITS.maxItems,
                items: list.slice(0, Kit.LIMITS.maxItems).map((item, i) => {
                    const nameEl = X.child(item.el, 'name');
                    const f = [field('name', 'Name', (nameEl && X.textOf(text, nameEl)) || '')];
                    const actions = [{ id: 'remove-times', label: 'Remove time stamps' }];
                    if (item.kind === 'point') {
                        const c = pointCoords(text, ext, item);
                        f.push(field('lat', 'Latitude', c.lat, { hint: '-90 to 90' }), field('lon', 'Longitude', c.lon, { hint: '-180 to 180' }));
                    } else if (item.kind === 'track' || item.kind === 'route') {
                        let count = 'not read';
                        try { count = String(pointsOf(text, ext, item).length); } catch (e) { if (!(e instanceof Kit.EditError)) throw e; count = e.message; }
                        f.push(field('points', 'Points', count, { readOnly: true }));
                        actions.push({ id: 'simplify', label: 'Simplify', arg: { key: 'tolerance', label: 'Tolerance (metres)', value: '10' } });
                    } else f.push(field('shape', 'Shape', 'Area or other shape: name only', { readOnly: true }));
                    return { title: (item.kind === 'point' ? 'Point ' : item.kind === 'other' ? 'Shape ' : item.kind === 'route' ? 'Route ' : 'Track ') + (i + 1), fields: f, actions };
                }),
            };
        });
    }

    /** Douglas-Peucker without recursion, in metres on a local flat plane. Returns a keep flag per point. */
    function simplifyKeep(pts, tolerance) {
        const n = pts.length;
        const keep = new Uint8Array(n);
        if (n <= 2) return keep.fill(1);
        const lat0 = pts[0].lat * Math.PI / 180;
        const kx = Math.cos(lat0) * 111320;
        const ky = 110540;
        const xs = pts.map((p) => p.lon * kx);
        const ys = pts.map((p) => p.lat * ky);
        keep[0] = 1; keep[n - 1] = 1;
        const stack = [[0, n - 1]];
        while (stack.length) {
            const [a, b] = stack.pop();
            let max = -1; let at = -1;
            const dx = xs[b] - xs[a]; const dy = ys[b] - ys[a];
            const len2 = dx * dx + dy * dy;
            for (let i = a + 1; i < b; i++) {
                let t = len2 === 0 ? 0 : ((xs[i] - xs[a]) * dx + (ys[i] - ys[a]) * dy) / len2;
                t = Math.max(0, Math.min(1, t));
                const d = Math.hypot(xs[i] - (xs[a] + t * dx), ys[i] - (ys[a] + t * dy));
                if (d > max) { max = d; at = i; }
            }
            if (max > tolerance && at > 0) { keep[at] = 1; stack.push([a, at], [at, b]); }
        }
        return keep;
    }

    function simplify(text, ext, item, tolerance) {
        const tol = Number(String(tolerance).trim());
        if (!DECIMAL.test(String(tolerance).trim()) || !Number.isFinite(tol) || tol < 0 || tol > 1000000) fail('The tolerance must be a number of metres from 0 to 1000000.');
        const pts = pointsOf(text, ext, item);
        if (pts.length > MAX_SIMPLIFY) fail('This track has too many points to simplify here.');
        const keep = simplifyKeep(pts, tol);
        const dropped = keep.reduce((n, k) => n + (k ? 0 : 1), 0);
        if (!dropped) return { text, warnings: ['No point was removed at this tolerance.'] };
        if (ext === 'gpx') {
            let out = text;
            for (let i = pts.length - 1; i >= 0; i--) if (!keep[i]) out = X.removeEl(out, pts[i].el);
            return { text: out, warnings: [dropped + ' of ' + pts.length + ' points removed.'] };
        }
        const coords = pts[0].coords;
        const kept = pts.filter((p, i) => keep[i]).map((p) => p.raw);
        const raw = X.textOf(text, coords) || '';
        const sep = /\n/.test(raw) ? '\n' + (/\n([ \t]*)\S/.exec(raw) || [0, ''])[1] : ' ';
        return { text: X.setText(text, coords, (sep === ' ' ? '' : sep) + kept.join(sep) + (sep === ' ' ? '' : '\n')), warnings: [dropped + ' of ' + pts.length + ' points removed.'] };
    }

    function removeTimes(text, ext, targets) {
        const spans = [];
        let skipped = 0;
        for (const item of targets) {
            const names = ext === 'gpx' ? ['time'] : ['TimeStamp', 'TimeSpan'];
            for (const n of names) {
                if (ext === 'gpx' && n === 'time') {
                    for (const el of X.kids(item.el).filter((k) => X.local(k.name) === 'time')) spans.push(el);
                    for (const p of X.descendants(item.el, 'trkpt', Kit.LIMITS.maxPoints).concat(X.descendants(item.el, 'rtept', Kit.LIMITS.maxPoints))) for (const el of X.childrenNamed(p, 'time')) spans.push(el);
                } else for (const el of X.descendants(item.el, n)) spans.push(el);
            }
            if (ext === 'kml' && X.descendants(item.el, 'when', 1).length) skipped++;
        }
        const unique = Array.from(new Set(spans)).sort((a, b) => b.start - a.start);
        let out = text;
        for (const el of unique) out = X.removeEl(out, el);
        const warnings = [unique.length + ' time stamps removed.'];
        if (skipped) warnings.push('Time stamps inside gx:Track elements were kept, because they must match the coordinates.');
        return { text: out, warnings };
    }

    function apply(text, ext, op) {
        return guard(() => {
            if (!EXTENSIONS.includes(ext)) fail('This file type is not supported here.');
            const list = items(text, ext);
            const pick = () => { if (!Number.isInteger(op.item) || !list[op.item]) fail('That entry does not exist.'); return list[op.item]; };
            let result;
            switch (op.type) {
                case 'set': {
                    const item = pick();
                    if (op.key === 'name') {
                        const name = Kit.lineValue(op.value, 'The name');
                        const el = X.child(item.el, 'name');
                        result = { text: el ? X.setText(text, el, name) : name === '' ? text : X.addChild(text, item.el, 'name', name), warnings: [] };
                    } else if ((op.key === 'lat' || op.key === 'lon') && item.kind === 'point') {
                        const value = checkCoord(op.value, op.key === 'lat' ? 'Latitude' : 'Longitude', op.key === 'lat' ? 90 : 180);
                        if (ext === 'gpx') result = { text: X.setAttr(text, item.el, op.key, value), warnings: [] };
                        else {
                            const c = X.child(X.descendants(item.el, 'Point', 1)[0], 'coordinates');
                            if (!c) fail('This placemark has no coordinates.');
                            const parts = (X.textOf(text, c) || '').trim().split(',');
                            parts[op.key === 'lon' ? 0 : 1] = value;
                            if (parts.length < 2) fail('The coordinates are not in lon,lat form.');
                            result = { text: X.setText(text, c, parts.join(',')), warnings: [] };
                        }
                    } else fail('That field cannot be edited.');
                    break;
                }
                case 'delete': result = { text: X.removeEl(text, pick().el), warnings: [] }; break;
                case 'move': {
                    const i = (pick(), op.item);
                    const j = i + (op.dir < 0 ? -1 : 1);
                    if (!list[j]) fail('The entry cannot move further.');
                    if (list[i].el.parent !== list[j].el.parent) fail('Entries can only move inside the same folder.');
                    result = { text: X.swap(text, list[i].el, list[j].el), warnings: [] };
                    break;
                }
                case 'action':
                    if (op.id === 'simplify') {
                        const item = pick();
                        if (item.kind !== 'track' && item.kind !== 'route') fail('Only tracks and routes can be simplified.');
                        result = simplify(text, ext, item, op.args && op.args.tolerance);
                    } else if (op.id === 'remove-times') result = removeTimes(text, ext, [pick()]);
                    else if (op.id === 'remove-times-all') result = removeTimes(text, ext, list);
                    else fail('Unknown action.');
                    break;
                default: fail('Unknown change.');
            }
            X.parse(result.text);
            return ok(result.text, result.warnings);
        });
    }

    return { EXTENSIONS, view, apply, simplifyKeep };
});
