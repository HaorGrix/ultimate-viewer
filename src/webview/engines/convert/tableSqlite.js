/* SQLite and GeoPackage helpers for the table converters. Two parts.
 * 1. A small synchronous reader for the database's own catalogue (sqlite_master) and for the GeoPackage geometry list, so the Convert
 *    menu can list the tables before anything is loaded. It follows the b-tree pages with page, depth and record limits.
 * 2. Functions that read tables through sql.js (passed in as `SQL`, loaded by tableConvert.js): table to model, SQL dump, GeoPackage
 *    geometry (WKB) to GeoJSON and WKT. Only fixed SELECT statements on real tables are run, with PRAGMA query_only and trusted_schema off.
 * Classic script (window.UVTableSqlite) and CommonJS for the Node tests. Needs UVTableModel. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./tableModel.js'));
    else root.UVTableSqlite = factory(root.UVTableModel);
})(typeof self !== 'undefined' ? self : this, function (M) {
    'use strict';

    const { LIMITS, TableError } = M;
    const MAX_TABLES = 50;
    const MAX_DB_BYTES = 200 * 1024 * 1024;
    const MAX_PAGES = 20000;
    const MAX_RECORDS = 20000;
    const ROW_CAP = M.LIMITS.COLUMNAR_ROWS;
    const DEADLINE_MS = 60000;
    const SQLITE_EXTENSIONS = Object.freeze(['sqlite', 'sqlite3', 'db', 'db3', 's3db', 'sl3', 'gpkg']);

    // ------------------------------------------------------------------ catalogue reader (no sql.js)

    function isSqlite(bytes) {
        if (!bytes || bytes.length < 100) return false;
        const magic = 'SQLite format 3\u0000';
        for (let i = 0; i < 16; i++) if (bytes[i] !== magic.charCodeAt(i)) return false;
        return true;
    }

    /** Reads the first `maxCols` values of a record whose payload starts at `at` (length `len`, all of it local). */
    function decodeRecord(b, at, len, maxCols) {
        const end = at + len;
        let p = at;
        const varint = () => {
            let v = 0;
            for (let i = 0; i < 9 && p < end; i++) {
                const byte = b[p++];
                if (i === 8) return v * 256 + byte;
                v = v * 128 + (byte & 0x7f);
                if (!(byte & 0x80)) return v;
            }
            return -1;
        };
        const headerSize = varint();
        if (headerSize < 1 || at + headerSize > end) return null;
        const hEnd = at + headerSize;
        const types = [];
        while (p < hEnd && types.length < maxCols) { const t = varint(); if (t < 0) return null; types.push(t); }
        let q = hEnd;
        const out = [];
        for (const t of types) {
            const size = t >= 12 ? (t - 12 - (t % 2 === 0 ? 0 : 1)) / 2 : [0, 1, 2, 3, 4, 6, 8, 8, 0, 0, 0, 0][t];
            if (q + size > end) { out.push(undefined); q = end; continue; }
            if (t === 0) out.push(null);
            else if (t >= 1 && t <= 6) {
                let v = 0;
                for (let i = 0; i < size; i++) v = v * 256 + b[q + i];
                if (size && b[q] & 0x80 && size < 8) v -= 2 ** (8 * size);
                out.push(v);
            } else if (t === 7) out.push(new DataView(b.buffer, b.byteOffset + q, 8).getFloat64(0));
            else if (t === 8) out.push(0);
            else if (t === 9) out.push(1);
            else if (t >= 12 && t % 2 === 0) out.push(b.subarray(q, q + size));
            else if (t >= 13) out.push(new TextDecoder('utf-8').decode(b.subarray(q, q + size)));
            else out.push(undefined);
            q += size;
        }
        return out;
    }

    /** Calls fn(values) for each record of a table b-tree (root page number, 1-based), reading up to maxCols values. Returns false when a limit stopped it. */
    function walkTable(bytes, rootPage, maxCols, fn) {
        let pageSize = (bytes[16] << 8) | bytes[17];
        if (pageSize === 1) pageSize = 65536;
        if (pageSize < 512 || (pageSize & (pageSize - 1)) !== 0) return false;
        const usable = pageSize - bytes[20];
        const pages = Math.floor(bytes.length / pageSize);
        const seen = new Set();
        let records = 0;
        let complete = true;
        const visit = (page, depth) => {
            if (depth > 24 || page < 1 || page > pages || seen.has(page) || seen.size >= MAX_PAGES) { complete = false; return; }
            seen.add(page);
            const base = (page - 1) * pageSize;
            const h = base + (page === 1 ? 100 : 0);
            const type = bytes[h];
            const cells = (bytes[h + 3] << 8) | bytes[h + 4];
            if (type === 0x05) {
                const ptrs = h + 12;
                for (let i = 0; i < cells; i++) {
                    const cell = base + ((bytes[ptrs + 2 * i] << 8) | bytes[ptrs + 2 * i + 1]);
                    if (cell + 4 > bytes.length) { complete = false; return; }
                    visit(((bytes[cell] << 24) | (bytes[cell + 1] << 16) | (bytes[cell + 2] << 8) | bytes[cell + 3]) >>> 0, depth + 1);
                }
                visit(((bytes[h + 8] << 24) | (bytes[h + 9] << 16) | (bytes[h + 10] << 8) | bytes[h + 11]) >>> 0, depth + 1);
            } else if (type === 0x0d) {
                const ptrs = h + 8;
                for (let i = 0; i < cells; i++) {
                    if (records >= MAX_RECORDS) { complete = false; return; }
                    let p = base + ((bytes[ptrs + 2 * i] << 8) | bytes[ptrs + 2 * i + 1]);
                    const pageEnd = base + pageSize;
                    const readVar = () => { let v = 0; for (let k = 0; k < 9 && p < pageEnd; k++) { const byte = bytes[p++]; if (k === 8) return v * 256 + byte; v = v * 128 + (byte & 0x7f); if (!(byte & 0x80)) return v; } return 0; };
                    const payload = readVar();
                    readVar();
                    const maxLocal = usable - 35;
                    let local = payload;
                    if (payload > maxLocal) {
                        const minLocal = Math.floor(((usable - 12) * 32) / 255) - 23;
                        const k = minLocal + ((payload - minLocal) % (usable - 4));
                        local = k <= maxLocal ? k : minLocal;
                    }
                    if (p + local > pageEnd) { complete = false; continue; }
                    const values = decodeRecord(bytes, p, local, maxCols);
                    records++;
                    if (values) fn(values);
                }
            } else complete = false;
        };
        visit(rootPage, 0);
        return complete;
    }

    /** The user tables of a database, as [{ name, root, sql }]. Null when the file is not a UTF-8 SQLite database. */
    function catalogue(bytes) {
        if (!isSqlite(bytes)) return null;
        const encoding = (bytes[56] << 24) | (bytes[57] << 16) | (bytes[58] << 8) | bytes[59];
        if (encoding !== 1) return null;
        const tables = [];
        walkTable(bytes, 1, 5, (v) => {
            if (v[0] === 'table' && typeof v[1] === 'string' && typeof v[3] === 'number' && v[3] > 0) tables.push({ name: v[1], root: v[3], sql: typeof v[4] === 'string' ? v[4] : '' });
        });
        return tables;
    }

    const isInternal = (name) => /^(sqlite_|gpkg_|rtree_|gpkgext_|gpkgOgr)/i.test(name);

    /** Tables the Convert menu offers: [{ name, geometry: boolean }]. Up to 50. Null when the file is not a readable SQLite database. */
    function listTables(bytes, ext) {
        const all = catalogue(bytes);
        if (!all) return null;
        const geometry = new Set();
        if (ext === 'gpkg') {
            const gc = all.find((t) => t.name === 'gpkg_geometry_columns');
            if (gc) walkTable(bytes, gc.root, 2, (v) => { if (typeof v[0] === 'string') geometry.add(v[0]); });
        }
        return all.filter((t) => !isInternal(t.name)).slice(0, MAX_TABLES).map((t) => ({ name: t.name, geometry: geometry.has(t.name) }));
    }

    // ------------------------------------------------------------------ sql.js access

    const q = M.quoteIdent;

    function openDb(SQL, bytes) {
        if (bytes.length > MAX_DB_BYTES) throw new TableError('too-large', 'The database is ' + Math.round(bytes.length / 1048576) + ' MB, above the ' + (MAX_DB_BYTES / 1048576) + ' MB limit.');
        if (!isSqlite(bytes)) throw new TableError('format', 'This file does not start with the SQLite header, so it is not a SQLite database.');
        let db;
        try {
            db = new SQL.Database(bytes);
            db.exec('PRAGMA trusted_schema = OFF');
            db.exec('SELECT count(*) FROM sqlite_master');
            db.exec('PRAGMA query_only = ON');
        } catch (e) {
            if (db) db.close();
            throw new TableError('parse', 'This is not a readable SQLite database: ' + String((e && e.message) || e).slice(0, 200));
        }
        return db;
    }

    function selectAll(db, sql, params) {
        const stmt = db.prepare(sql);
        try {
            if (params) stmt.bind(params);
            const rows = [];
            while (stmt.step()) rows.push(stmt.getAsObject());
            return rows;
        } finally {
            stmt.free();
        }
    }

    function tableInfo(db, name) {
        const master = selectAll(db, "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name = :n", { ':n': name });
        if (master.length === 0) throw new TableError('missing', 'The database has no table named "' + String(name).slice(0, 80) + '".');
        if (/^\s*CREATE\s+VIRTUAL/i.test(String(master[0].sql || ''))) throw new TableError('virtual', 'The table "' + String(name).slice(0, 80) + '" is a virtual table, which cannot be converted.');
        const cols = selectAll(db, 'SELECT name, type FROM pragma_table_info(:n)', { ':n': name });
        if (cols.length === 0) throw new TableError('missing', 'The table "' + String(name).slice(0, 80) + '" has no readable columns.');
        return { ddl: String(master[0].sql || ''), columns: cols.slice(0, LIMITS.COLUMNS).map((c) => ({ name: String(c.name), type: String(c.type || '') })), cut: cols.length > LIMITS.COLUMNS };
    }

    /** Steps a table query and calls fn(row) for each row until the row cap, the deadline or fn returns false. Returns { rows, capped, timedOut }. */
    function eachRow(db, info, name, cap, fn) {
        const stmt = db.prepare('SELECT ' + info.columns.map((c) => q(c.name)).join(', ') + ' FROM ' + q(name));
        const started = Date.now();
        let rows = 0;
        try {
            while (stmt.step()) {
                if (rows >= cap) return { rows, capped: true, timedOut: false };
                if ((rows & 1023) === 1023 && Date.now() - started > DEADLINE_MS) return { rows, capped: true, timedOut: true };
                if (fn(stmt.get(null, { useBigInt: true })) === false) return { rows, capped: true, timedOut: false };
                rows++;
            }
        } finally {
            stmt.free();
        }
        return { rows, capped: false, timedOut: false };
    }

    /** Reads one table into a model (up to the row cap). Geometry columns are decoded when `geometry` names them. */
    function readTable(db, name, geometry) {
        const info = tableInfo(db, name);
        const rows = [];
        const notes = [];
        const geoAt = geometry ? info.columns.findIndex((c) => c.name === geometry.column) : -1;
        const stats = { badGeometry: 0, unsupported: 0, droppedM: 0 };
        const r = eachRow(db, info, name, ROW_CAP, (row) => {
            if (geoAt >= 0) row[geoAt] = row[geoAt] instanceof Uint8Array ? decodeGeometry(row[geoAt], stats) : null;
            rows.push(row);
        });
        const total = r.capped ? Number((selectAll(db, 'SELECT count(*) AS n FROM ' + q(name))[0] || {}).n) : r.rows;
        if (r.capped) notes.push('Only the first ' + r.rows.toLocaleString('en-US') + ' of ' + total.toLocaleString('en-US') + ' rows are written' + (r.timedOut ? ' (reading took too long).' : '.'));
        if (info.cut) notes.push('Only the first ' + LIMITS.COLUMNS + ' columns are written.');
        return { names: info.columns.map((c) => c.name), hints: info.columns.map(() => ({})), types: info.columns.map((c) => c.type), rows, notes, total, capped: r.capped, info, geoAt, geoStats: stats };
    }

    // ------------------------------------------------------------------ SQL dump

    /** INSERT statements for one table into the sink, up to `cap` rows. Returns { rows, capped, stopped, timedOut }; stopped means the SQL size limit was hit. */
    function dumpData(db, name, info, out, stats, cap) {
        const table = q(name);
        const cols = info.columns.map((c) => q(c.name)).join(', ');
        const batch = [];
        let stopped = false;
        const flush = () => { if (batch.length) { out.push('INSERT INTO ' + table + ' (' + cols + ') VALUES\n' + batch.join(',\n') + ';\n'); batch.length = 0; } };
        const r = eachRow(db, info, name, cap, (row) => {
            if (out.full()) { stopped = true; return false; }
            batch.push('(' + row.map((v) => M.sqlLiteral(v, null, stats)).join(', ') + ')');
            if (batch.length >= 100) flush();
            return true;
        });
        flush();
        return { rows: r.rows, capped: r.capped, stopped, timedOut: r.timedOut };
    }

    /** One table as SQL: its own CREATE statement, its rows (up to the row cap) and its indexes. */
    function dumpTable(db, name) {
        const info = tableInfo(db, name);
        const stats = M.newStats();
        const out = M.sink(LIMITS.SQL_CHARS);
        out.push('BEGIN TRANSACTION;\n' + (info.ddl || 'CREATE TABLE ' + q(name) + ' (' + info.columns.map((c) => q(c.name) + (c.type ? ' ' + c.type : '')).join(', ') + ')') + ';\n');
        const r = dumpData(db, name, info, out, stats, ROW_CAP);
        for (const ix of selectAll(db, "SELECT sql FROM sqlite_master WHERE type = 'index' AND tbl_name = :n AND sql IS NOT NULL ORDER BY name", { ':n': name })) out.push(String(ix.sql) + ';\n');
        out.push('COMMIT;\n');
        return { text: out.text(), rows: r.rows, capped: r.capped, stopped: r.stopped, timedOut: r.timedOut, stats, cut: info.cut };
    }

    /** The whole database as SQL: every table with its rows, then indexes, views and triggers. Stops at the SQL size limit. */
    function dumpDatabase(db) {
        const stats = M.newStats();
        const out = M.sink(LIMITS.SQL_CHARS);
        const warnings = [];
        out.push('PRAGMA foreign_keys=OFF;\nBEGIN TRANSACTION;\n');
        const objects = selectAll(db, "SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY rowid");
        let stoppedAt = null;
        let virtual = 0;
        let rowsTotal = 0;
        for (const o of objects) {
            if (o.type !== 'table') continue;
            if (/^\s*CREATE\s+VIRTUAL/i.test(String(o.sql))) { virtual++; continue; }
            if (stoppedAt) break;
            out.push(String(o.sql) + ';\n');
            const info = tableInfo(db, String(o.name));
            const r = dumpData(db, String(o.name), info, out, stats, Infinity);
            rowsTotal += r.rows;
            if (r.stopped || r.timedOut) stoppedAt = String(o.name);
        }
        if (!stoppedAt) for (const o of objects) {
            if (o.type === 'table' || (o.type !== 'index' && o.type !== 'view' && o.type !== 'trigger')) continue;
            out.push(String(o.sql) + ';\n');
        }
        out.push('COMMIT;\n');
        if (stoppedAt) warnings.push('The dump stopped inside the table "' + stoppedAt.slice(0, 80) + '" at the ' + (LIMITS.SQL_CHARS / 1048576) + ' MB limit. Later tables, and all indexes, views and triggers, are missing.');
        if (virtual) warnings.push(virtual + ' virtual table' + (virtual === 1 ? ' is' : 's are') + ' not written (their definitions need the extension that created them).');
        if (selectAll(db, "SELECT 1 AS x FROM sqlite_master WHERE name = 'sqlite_sequence'").length > 0) warnings.push('AUTOINCREMENT counters (sqlite_sequence) are not written.');
        warnings.push('Database settings such as page size, user_version and application_id are not written.');
        return { text: out.text(), warnings, stats, rows: rowsTotal };
    }

    // ------------------------------------------------------------------ GeoPackage geometry

    const ENVELOPE = [0, 32, 48, 48, 64];

    /** Decodes one WKB geometry at `at`. Returns { geometry, end } where geometry is GeoJSON-shaped or null (empty or unsupported). */
    function readWkb(b, at, state, depth) {
        const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
        const need = (n, p) => { if (p + n > b.length) throw new TableError('geometry', 'The geometry is cut short.'); };
        need(5, at);
        const little = b[at] === 1;
        if (b[at] > 1) throw new TableError('geometry', 'The geometry has a bad byte order flag.');
        let type = dv.getUint32(at + 1, little);
        let p = at + 5;
        let hasZ = false; let hasM = false;
        if (type & 0x80000000) hasZ = true;
        if (type & 0x40000000) hasM = true;
        if (type & 0x20000000) { need(4, p); p += 4; }
        type &= 0x1fffffff;
        if (type >= 1000) { const dim = Math.floor(type / 1000); hasZ = hasZ || dim === 1 || dim === 3; hasM = hasM || dim === 2 || dim === 3; type %= 1000; }
        const width = 2 + (hasZ ? 1 : 0) + (hasM ? 1 : 0);
        if (hasM) state.droppedM = true;
        const point = () => {
            need(width * 8, p);
            const c = [dv.getFloat64(p, little), dv.getFloat64(p + 8, little)];
            if (hasZ) c.push(dv.getFloat64(p + 16, little));
            p += width * 8;
            return c;
        };
        const count = () => {
            need(4, p);
            const n = dv.getUint32(p, little);
            p += 4;
            return n;
        };
        const points = () => {
            const n = count();
            if (n * width * 8 > b.length - p || (state.budget -= n) < 0) throw new TableError('geometry', 'The geometry holds more coordinates than the limit.');
            const out = [];
            for (let i = 0; i < n; i++) out.push(point());
            return out;
        };
        const finite = (c) => c.every((x) => Number.isFinite(x));
        switch (type) {
            case 1: {
                const c = point();
                return { geometry: Number.isNaN(c[0]) && Number.isNaN(c[1]) ? null : finite(c) ? { type: 'Point', coordinates: c } : null, end: p };
            }
            case 2: return { geometry: { type: 'LineString', coordinates: points() }, end: p };
            case 3: {
                const n = count();
                if (n > b.length - p) throw new TableError('geometry', 'The polygon claims more rings than the data holds.');
                const rings = [];
                for (let i = 0; i < n; i++) rings.push(points());
                return { geometry: { type: 'Polygon', coordinates: rings }, end: p };
            }
            case 4: case 5: case 6: case 7: {
                if (depth > 3) throw new TableError('geometry', 'Geometry collections are nested too deeply.');
                const n = count();
                if (n > (b.length - p) / 5) throw new TableError('geometry', 'The geometry claims more parts than the data holds.');
                const parts = [];
                for (let i = 0; i < n; i++) { const r = readWkb(b, p, state, depth + 1); p = r.end; if (r.geometry) parts.push(r.geometry); }
                if (type === 7) return { geometry: { type: 'GeometryCollection', geometries: parts }, end: p };
                const name = type === 4 ? 'MultiPoint' : type === 5 ? 'MultiLineString' : 'MultiPolygon';
                return { geometry: { type: name, coordinates: parts.map((g) => g.coordinates) }, end: p };
            }
            default:
                state.unsupported++;
                throw new TableError('geometry', 'Geometry type ' + type + ' (curves and surfaces) is not supported.');
        }
    }

    /** Decodes a GeoPackage geometry blob. Returns { srs, geometry } with geometry null when empty; { error } when it cannot be read. */
    function decodeGeometry(blob, stats) {
        try {
            if (blob.length < 8 || blob[0] !== 0x47 || blob[1] !== 0x50) throw new TableError('geometry', 'Not a GeoPackage geometry (no GP header).');
            if (blob[2] !== 0) throw new TableError('geometry', 'Unknown GeoPackage geometry version.');
            const flags = blob[3];
            const env = (flags >> 1) & 7;
            if (env > 4) throw new TableError('geometry', 'Bad envelope flag.');
            const little = (flags & 1) === 1;
            const srs = new DataView(blob.buffer, blob.byteOffset, blob.byteLength).getInt32(4, little);
            if (flags & 0x10) return { srs, geometry: null };
            const state = { budget: 1000000, droppedM: false, unsupported: 0 };
            const r = readWkb(blob, 8 + ENVELOPE[env], state, 0);
            if (state.droppedM) stats.droppedM++;
            return { srs, geometry: r.geometry };
        } catch (e) {
            if (e instanceof TableError) { stats.badGeometry++; return { error: e.message }; }
            throw e;
        }
    }

    const wktCoord = (c) => c.slice(0, 3).join(' ');
    const wktRing = (r) => '(' + r.map(wktCoord).join(', ') + ')';
    /** Well-known text of a decoded geometry. */
    function toWkt(g) {
        if (!g) return '';
        switch (g.type) {
            case 'Point': return 'POINT (' + wktCoord(g.coordinates) + ')';
            case 'LineString': return 'LINESTRING ' + wktRing(g.coordinates);
            case 'Polygon': return 'POLYGON (' + g.coordinates.map(wktRing).join(', ') + ')';
            case 'MultiPoint': return 'MULTIPOINT (' + g.coordinates.map((c) => '(' + wktCoord(c) + ')').join(', ') + ')';
            case 'MultiLineString': return 'MULTILINESTRING (' + g.coordinates.map(wktRing).join(', ') + ')';
            case 'MultiPolygon': return 'MULTIPOLYGON (' + g.coordinates.map((p) => '(' + p.map(wktRing).join(', ') + ')').join(', ') + ')';
            default: return 'GEOMETRYCOLLECTION (' + g.geometries.map(toWkt).join(', ') + ')';
        }
    }

    /** The geometry column and SRS of a feature table: { column, srsId, srsName, org, orgId } or null. */
    function geometryInfo(db, table) {
        let geo;
        try { geo = selectAll(db, 'SELECT column_name, srs_id FROM gpkg_geometry_columns WHERE table_name = :t', { ':t': table }); } catch { return null; }
        if (geo.length === 0) return null;
        let srs;
        try { srs = selectAll(db, 'SELECT srs_name, organization, organization_coordsys_id FROM gpkg_spatial_ref_sys WHERE srs_id = :s', { ':s': Number(geo[0].srs_id) }); } catch { srs = []; }
        return { column: String(geo[0].column_name), srsId: Number(geo[0].srs_id), srsName: srs[0] ? String(srs[0].srs_name) : '', org: srs[0] ? String(srs[0].organization) : '', orgId: srs[0] ? Number(srs[0].organization_coordsys_id) : null };
    }

    /** A GeoPackage feature table as GeoJSON text. */
    function toGeoJson(model, geoAt) {
        const stats = M.newStats();
        const out = M.sink(LIMITS.OUTPUT_CHARS);
        out.push('{"type":"FeatureCollection","features":[');
        let written = 0;
        for (const row of model.rows) {
            if (out.full()) break;
            const fields = [];
            for (let c = 0; c < model.names.length; c++) if (c !== geoAt) fields.push(JSON.stringify(model.names[c]) + ':' + M.jsonText(row[c], null, stats, 0));
            const g = row[geoAt];
            out.push((written ? ',\n' : '\n') + '{"type":"Feature","geometry":' + (g && g.geometry ? JSON.stringify(g.geometry) : 'null') + ',"properties":{' + fields.join(',') + '}}');
            written++;
        }
        out.push(written ? '\n]}\n' : ']}\n');
        return { text: out.text(), written, stats };
    }

    return {
        MAX_TABLES, MAX_DB_BYTES, SQLITE_EXTENSIONS, isSqlite, catalogue, listTables, walkTable, decodeRecord,
        openDb, selectAll, tableInfo, readTable, dumpTable, dumpDatabase, decodeGeometry, toWkt, geometryInfo, toGeoJson,
    };
});
