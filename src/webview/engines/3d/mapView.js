/* Map viewer: KML, GPX, GeoJSON and Shapefile geometry drawn on a plain canvas (no map tiles, no network) with a feature
 * table, the attribute table of a dBASE (.dbf) file, and the tile count and metadata of an MBTiles database.
 * Keyboard on the canvas: arrow keys pan, plus and minus zoom, 0 resets. The table row buttons select a feature, which is
 * drawn in the strong colour. Colours come from theme tokens only. Reading logic lives in geoCore.js.
 * Loaded as a classic script (window.UVMapView). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else {
        root.UVMapView = factory();
        if (root.UVRegistry) root.UVMapView.registerWith(root.UVRegistry, () => root);
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const EXTENSIONS = ['kml', 'gpx', 'shp', 'dbf', 'mbtiles', 'geojson'];
    const MAX_BYTES = 96 * 1024 * 1024;
    const TABLE_ROWS = 500;
    const REQUIRED = ['UVGeoCore', 'UV3dKit'];

    function createMapView(ctx, win) {
        const G = win.UVGeoCore;
        const K = win.UV3dKit;
        const doc = win.document;
        const t = ctx.t;
        const dom = K.createDom(doc);
        const { el } = dom;
        const rootEl = () => doc.getElementById('map-root');
        let epoch = 0;
        let observer = null;
        let client = null;
        let redraw = null;

        function destroy() {
            epoch++;
            if (observer) observer.disconnect();
            observer = null;
            if (client) { client.cancel(); client = null; }
            dom.clear();
            redraw = null;
            const r = rootEl();
            if (r) r.textContent = '';
        }

        const cssVar = (name, fallback) => (win.getComputedStyle(doc.body).getPropertyValue(name).trim() || fallback);
        const decode = (bytes) => new win.TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, '');

        function featureTable(features, onSelect) {
            const keys = [];
            features.slice(0, 200).forEach((f) => Object.keys(f.props).forEach((k) => { if (keys.length < 6 && !keys.includes(k)) keys.push(k); }));
            const head = el('tr', {}, ...[t('Name'), t('Geometry'), t('Vertices')].concat(keys).map((c) => el('th', { scope: 'col', text: c })));
            const body = el('tbody');
            const rows = [];
            const kindOf = (f) => { const set = Array.from(new Set(f.parts.map((p) => p.kind))); return set.length ? set.join(', ') : t('none'); };
            features.forEach((f, i) => {
                if (i >= TABLE_ROWS) return;
                const verts = f.parts.reduce((s, p) => s + p.rings.reduce((a, r) => a + r.length, 0), 0);
                const nameBtn = el('button', { type: 'button', class: 'm3-link', text: f.name, 'aria-label': t('Select {name}', { name: f.name }) });
                dom.listen(nameBtn, 'click', () => onSelect(i));
                const tr = el('tr', {}, el('th', { scope: 'row' }, nameBtn), el('td', { text: kindOf(f) }), el('td', { text: K.fmt(verts) }), ...keys.map((k) => el('td', { text: f.props[k] === undefined ? '' : f.props[k] })));
                rows.push(tr);
                body.append(tr);
            });
            const table = el('table', { class: 'm3-table m3-features' }, el('caption', { text: t('Features') }), el('thead', {}, head), body);
            return { table, rows, shown: Math.min(features.length, TABLE_ROWS) };
        }

        function drawArea(features, summary, host) {
            const canvas = el('canvas', { class: 'm3-canvas', tabindex: '0', role: 'img', 'aria-label': t('Map preview of {n} features without map tiles. Arrow keys pan, plus and minus zoom, 0 resets.', { n: features.length }) });
            host.append(canvas);
            const view = { z: 1, dx: 0, dy: 0, selected: -1 };
            const ctx2 = canvas.getContext('2d');
            let size = { w: 300, h: 300 };
            let project = null;

            function paint() {
                if (!ctx2) return;
                const dpr = Math.min(win.devicePixelRatio || 1, 2);
                canvas.width = Math.round(size.w * dpr); canvas.height = Math.round(size.h * dpr);
                ctx2.setTransform(dpr, 0, 0, dpr, 0, 0);
                ctx2.fillStyle = cssVar('--uv-surface', '#ffffff'); ctx2.fillRect(0, 0, size.w, size.h);
                if (!summary.bounds) return;
                project = G.makeProjection(summary.bounds, size.w, size.h, 16);
                const accent = cssVar('--uv-accent', '#0066cc'); const strong = cssVar('--uv-fg', '#000000'); const muted = cssVar('--uv-fg-muted', '#666666');
                const at = (x, y) => { const p = project(x, y); return [(p[0] - size.w / 2) * view.z + size.w / 2 + view.dx, (p[1] - size.h / 2) * view.z + size.h / 2 + view.dy]; };
                const trace = (ring, close) => {
                    let lx = NaN; let ly = NaN; let first = true;
                    for (const pt of ring) {
                        const [x, y] = at(pt[0], pt[1]);
                        if (!first && Math.abs(x - lx) < 0.4 && Math.abs(y - ly) < 0.4) continue;
                        if (first) ctx2.moveTo(x, y); else ctx2.lineTo(x, y);
                        lx = x; ly = y; first = false;
                    }
                    if (close) ctx2.closePath();
                };
                const drawFeature = (f, selected) => {
                    const colour = selected ? strong : accent;
                    for (const part of f.parts) {
                        if (part.kind === 'point') {
                            const [x, y] = at(part.rings[0][0][0], part.rings[0][0][1]);
                            ctx2.beginPath(); ctx2.arc(x, y, selected ? 5 : 3, 0, Math.PI * 2); ctx2.fillStyle = colour; ctx2.fill();
                        } else if (part.kind === 'line') {
                            ctx2.beginPath(); trace(part.rings[0], false); ctx2.strokeStyle = colour; ctx2.lineWidth = selected ? 3 : 1.5; ctx2.stroke();
                        } else {
                            ctx2.beginPath(); part.rings.forEach((r) => trace(r, true));
                            ctx2.globalAlpha = selected ? 0.5 : 0.22; ctx2.fillStyle = colour; ctx2.fill('evenodd'); ctx2.globalAlpha = 1;
                            ctx2.strokeStyle = selected ? strong : muted; ctx2.lineWidth = selected ? 2.5 : 1; ctx2.stroke();
                        }
                    }
                };
                features.forEach((f, i) => { if (i !== view.selected) drawFeature(f, false); });
                if (view.selected >= 0 && features[view.selected]) drawFeature(features[view.selected], true);
            }
            const move = (dx, dy) => { view.dx += dx; view.dy += dy; paint(); };
            const zoom = (k) => { view.z = Math.min(Math.max(view.z * k, 0.2), 500); paint(); };
            const home = () => { view.z = 1; view.dx = 0; view.dy = 0; paint(); };
            dom.listen(canvas, 'keydown', (e) => {
                const step = 40;
                if (e.key === 'ArrowLeft') move(step, 0); else if (e.key === 'ArrowRight') move(-step, 0);
                else if (e.key === 'ArrowUp') move(0, step); else if (e.key === 'ArrowDown') move(0, -step);
                else if (e.key === '+' || e.key === '=') zoom(1.4); else if (e.key === '-' || e.key === '_') zoom(1 / 1.4); else if (e.key === '0') home();
                else return;
                e.preventDefault();
            });
            let drag = null;
            dom.listen(canvas, 'pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); canvas.focus(); });
            dom.listen(canvas, 'pointermove', (e) => { if (drag) { move(e.clientX - drag.x, e.clientY - drag.y); drag = { x: e.clientX, y: e.clientY }; } });
            dom.listen(canvas, 'pointerup', () => { drag = null; });
            dom.listen(canvas, 'wheel', (e) => { e.preventDefault(); zoom(e.deltaY < 0 ? 1.2 : 1 / 1.2); }, { passive: false });
            const resize = () => { size = { w: Math.max(host.clientWidth, 120), h: Math.max(host.clientHeight, 160) }; paint(); };
            if (win.ResizeObserver) { observer = new win.ResizeObserver(resize); observer.observe(host); }
            resize();
            redraw = paint;
            return { select: (i) => { view.selected = i; paint(); }, zoom, home, move };
        }

        async function readMbtiles(bytes) {
            const sv = win.UVSqliteView;
            if (!sv || !win.UVSqliteCore) throw new Error(t('The database engine is not available.'));
            if (!win.UVSqliteCore.isSqliteHeader(bytes)) throw new Error(t('This file does not start with the SQLite header, so it is not an MBTiles database.'));
            const scriptTag = Array.from(doc.scripts).find((s) => /sqliteView\.js(\?|$)/.test(s.src));
            if (!scriptTag) throw new Error(t('The database engine is not available.'));
            client = sv.createClient({ win, bytes, urls: sv.assetUrls(scriptTag.src) });
            await client.start();
            const q = async (sql) => (await client.call('sql', { sql }, { timeoutMs: 20000 })).rows;
            const meta = await q('SELECT name, value FROM metadata');
            const zooms = await q('SELECT zoom_level, COUNT(*) FROM tiles GROUP BY zoom_level');
            client.cancel(); client = null;
            return G.summarizeMbtiles(meta, zooms);
        }

        async function render() {
            const my = ++epoch;
            dom.clear();
            if (observer) observer.disconnect();
            observer = null;
            win.UVSkew.need(win, REQUIRED);
            const fileData = ctx.fileData;
            const bytes = fileData.bytes;
            const ext = String(fileData.ext || '').toLowerCase();
            if (!bytes) throw new Error(t('No file content loaded'));
            if (bytes.length > MAX_BYTES) throw new Error(t('This file is {size} MB. Files above {limit} MB are not opened here.', { size: Math.round(bytes.length / 1048576), limit: Math.round(MAX_BYTES / 1048576) }));
            const r = rootEl();
            r.textContent = '';
            const notes = [];
            const side = el('div', { class: 'm3-side' });
            const main = el('div', { class: 'm3-main m3-map', tabindex: '0', role: 'region', 'aria-label': t('Map and tables') });
            const body = el('div', { class: 'm3-body' }, main, side);
            const toolbar = el('div', { class: 'm3-bar', role: 'toolbar', 'aria-label': t('Map controls') });
            r.append(el('h2', { class: 'm3-title', text: fileData.name || ext }), toolbar, body);

            if (ext === 'mbtiles') {
                const s = await readMbtiles(bytes);
                if (my !== epoch) return;
                main.classList.remove('m3-map');
                main.append(K.keyValueTable(dom, t('Tile summary'), [[t('Tiles'), K.fmt(s.total)], [t('Zoom levels'), s.zooms.length ? s.zooms[0].zoom + ' to ' + s.zooms[s.zooms.length - 1].zoom : ''], [t('Bounds (west, south, east, north)'), s.bounds ? s.bounds.join(', ') : '']]));
                main.append(K.dataTable(dom, t('Tiles per zoom level'), [t('Zoom'), t('Tiles')], s.zooms.map((z) => [z.zoom, K.fmt(z.tiles)])));
                main.append(K.dataTable(dom, t('Metadata'), [t('Name'), t('Value')], Object.entries(s.meta)));
                notes.push(t('Tile images are not drawn. The tile count and metadata come from the database.'));
            } else if (ext === 'dbf') {
                const d = G.parseDbf(bytes);
                main.classList.remove('m3-map');
                main.append(K.dataTable(dom, t('Fields'), [t('Name'), t('Type'), t('Length')], d.fields.map((f) => [f.name, f.type, f.length])));
                main.append(K.dataTable(dom, t('Records'), d.fields.map((f) => f.name), d.rows.slice(0, TABLE_ROWS)));
                notes.push(t('{n} records in the file.', { n: K.fmt(d.recordCount) }));
                if (d.rows.length > TABLE_ROWS) notes.push(t('Showing the first {n} records.', { n: TABLE_ROWS }));
                if (d.damaged) notes.push(t('The file is shorter than its header says, so only the records present are shown.'));
                notes.push(t('Text is read as single byte characters; the code page is not applied.'));
            } else {
                const parsed = ext === 'kml' ? G.parseKML(decode(bytes)) : ext === 'gpx' ? G.parseGPX(decode(bytes)) : ext === 'geojson' ? G.parseGeoJSON(decode(bytes)) : G.parseShp(bytes);
                const summary = G.summaryOf(parsed.features);
                const area = drawArea(parsed.features, summary, main);
                const b = summary.bounds;
                side.append(K.keyValueTable(dom, t('Map statistics'), [
                    [t('Format'), parsed.format], [t('Features'), K.fmt(summary.features)], [t('Vertices'), K.fmt(summary.vertices)],
                    [t('Points'), K.fmt(summary.kinds.point)], [t('Lines'), K.fmt(summary.kinds.line)], [t('Polygons'), K.fmt(summary.kinds.polygon)],
                    [t('Extent (west, south, east, north)'), b ? [b.minX, b.minY, b.maxX, b.maxY].map(K.dim).join(', ') : ''], [t('Shape type'), parsed.header ? parsed.header.typeName : ''],
                ]));
                const ft = featureTable(parsed.features, (i) => { area.select(i); ft.rows.forEach((row, n) => row.classList.toggle('m3-selected', n === i)); });
                side.append(ft.table);
                [[t('Zoom in'), () => area.zoom(1.4)], [t('Zoom out'), () => area.zoom(1 / 1.4)], [t('Reset view'), () => area.home()]].forEach(([label, fn]) => {
                    const btn = el('button', { type: 'button', class: 'm3-btn', text: label, 'aria-label': label });
                    dom.listen(btn, 'click', fn);
                    toolbar.append(btn);
                });
                if (parsed.features.length > ft.shown) notes.push(t('The table lists the first {n} features.', { n: TABLE_ROWS }));
                if (parsed.truncated) notes.push(t('The file is larger than the limits, so only part of it is drawn.'));
                if (!b) notes.push(t('No drawable geometry was found.'));
                if (ext === 'shp') notes.push(t('Attributes are stored in the .dbf file next to this one. Open that file to see them.'));
                notes.push(t('Drawn on a plain canvas: no map tiles and no network. Coordinates are shown as stored; no map projection is applied.'));
            }
            const list = el('ul', { class: 'm3-notes' });
            notes.forEach((n) => list.append(el('li', { text: n })));
            (side.childElementCount ? side : main).append(list);
            if (!toolbar.childElementCount) toolbar.classList.add('hidden');
            ctx.showPane('map-viewer');
        }

        return { render, destroy, themeChanged: () => { if (redraw) redraw(); } };
    }

    function registerWith(registry, getWin) {
        let view = null;
        const get = (ctx) => {
            if (!view) view = createMapView(ctx, getWin());
            return view;
        };
        registry.register({
            id: 'geomap',
            extensions: EXTENSIONS,
            kinds: ['geomap'],
            paneId: 'map-viewer',
            claim: (ctx) => (EXTENSIONS.includes(String(ctx.fileData.ext || '').toLowerCase()) ? 'geomap' : null),
            extensionFor: (kind, current) => current,
            render: (ctx) => get(ctx).render(),
            destroy: () => view && view.destroy(),
            themeChanged: () => view && view.themeChanged(),
        });
    }

    return { createMapView, registerWith, EXTENSIONS, MAX_BYTES };
});
