/* Table converters for the Convert menu. Sources: Parquet, Arrow and Feather, Avro, JSON Lines, JSON, CSV, TSV, Excel and ODS
 * sheets (the first sheet), SQLite databases and GeoPackages. Targets: CSV (four encodings and delimiters), TSV, JSON, JSON Lines,
 * SQL, Markdown, HTML, XLSX, ODS, a JSON Schema, and for GeoPackage feature tables GeoJSON. A SQLite file lists one set of items
 * per table (up to 50) plus a whole-database SQL dump. Every result says exactly what was lost in `warnings`.
 * Pure of the page except for loading sql.js on demand. Contract (AGENT-RULES-W8): targetsFor(ext, bytes) and convert(ext, format, bytes)
 * -> promise of { ok: true, ext, data, warnings } or { ok: false, error: { code, message } }. It never rejects.
 * Registers itself in window.UVConvertGroups. Classic script (window.UVTableConvert) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('./tableModel.js'), require('./tableSources.js'), require('./tableSqlite.js'), require('./tableSchema.js'), root, '');
    } else {
        const api = factory(root.UVTableModel, root.UVTableSources, root.UVTableSqlite, root.UVTableSchema, root, document.currentScript ? document.currentScript.src : '');
        root.UVTableConvert = api;
        (root.UVConvertGroups = root.UVConvertGroups || []).push({ global: 'UVTableConvert' });
    }
})(typeof self !== 'undefined' ? self : this, function (M, S, Q, Schema, root, scriptUrl) {
    'use strict';

    const { LIMITS, TableError } = M;
    const FORMATS = {
        csv: { label: 'CSV, comma separated, UTF-8 (.csv)', ext: 'csv' },
        'csv-bom': { label: 'CSV, comma separated, UTF-8 with BOM (.csv)', ext: 'csv' },
        'csv-semicolon': { label: 'CSV, semicolon separated, UTF-8 (.csv)', ext: 'csv' },
        'csv-semicolon-bom': { label: 'CSV, semicolon separated, UTF-8 with BOM (.csv)', ext: 'csv' },
        tsv: { label: 'TSV, tab separated, UTF-8 (.tsv)', ext: 'tsv' },
        json: { label: 'JSON, list of objects (.json)', ext: 'json' },
        jsonl: { label: 'JSON Lines (.jsonl)', ext: 'jsonl' },
        sql: { label: 'SQL, CREATE TABLE and INSERT (.sql)', ext: 'sql' },
        md: { label: 'Markdown table (.md)', ext: 'md' },
        html: { label: 'HTML table (.html)', ext: 'html' },
        xlsx: { label: 'Excel workbook (.xlsx)', ext: 'xlsx' },
        ods: { label: 'OpenDocument spreadsheet (.ods)', ext: 'ods' },
        schema: { label: 'JSON Schema (.json)', ext: 'json' },
    };
    const SQLITE_TABLE_FORMATS = ['csv', 'json', 'jsonl', 'sql'];
    const TABLE_LABEL = { csv: 'CSV', json: 'JSON', jsonl: 'JSON Lines', sql: 'SQL' };
    const TEXT_SOURCES = ['csv', 'tsv', 'json', 'jsonl', 'ndjson'];
    const BOM = [0xef, 0xbb, 0xbf];

    // ------------------------------------------------------------------ dependencies (replaceable for tests)

    const injected = {};
    let sqlPromise = null;
    const deps = () => ({
        Sources: injected.Sources || root.UVDataSources || null,
        XLSX: injected.XLSX || root.XLSX || null,
        win: injected.win || root,
    });

    /** Test seam: { Sources, XLSX, win, SQL }. */
    function configure(options) {
        Object.assign(injected, options || {});
        sqlPromise = null;
    }

    function loadSql() {
        if (injected.SQL) return Promise.resolve(injected.SQL);
        if (!sqlPromise) {
            sqlPromise = (async () => {
                const d = deps();
                if (!d.Sources || !d.win.document) throw new TableError('library', 'The database engine is not available on this page.');
                const init = await d.Sources.loadLib(d.win, 'sql-wasm-browser.js', 'initSqlJs');
                const wasmUrl = new URL('../../libs/sqljs/sql-wasm-browser.wasm', scriptUrl).href;
                const response = await d.win.fetch(wasmUrl);
                if (!response.ok) throw new TableError('library', 'The database engine file could not be loaded.');
                return init({ wasmBinary: await response.arrayBuffer() });
            })().catch((e) => { sqlPromise = null; throw e; });
        }
        return sqlPromise;
    }

    // ------------------------------------------------------------------ menu

    const shortName = (name) => (name.length > 40 ? name.slice(0, 40) + '...' : name);
    const bytesOf = (text, bom) => {
        const body = new TextEncoder().encode(text);
        if (!bom) return body;
        const out = new Uint8Array(body.length + 3);
        out.set(BOM, 0);
        out.set(body, 3);
        return out;
    };

    function tableTargets(ext) {
        const keys = ['csv', 'csv-bom'];
        if (ext === 'csv' || ext === 'tsv') keys.push('csv-semicolon', 'csv-semicolon-bom');
        if (ext !== 'tsv') keys.push('tsv');
        if (ext !== 'json') keys.push('json');
        if (ext !== 'jsonl' && ext !== 'ndjson') keys.push('jsonl');
        keys.push('sql', 'md', 'html');
        if (TEXT_SOURCES.includes(ext)) keys.push('xlsx', 'ods');
        keys.push('schema');
        return keys.map((k) => ({ format: k, label: FORMATS[k].label, ext: FORMATS[k].ext }));
    }

    /** The conversions offered for a file extension, as [{ format, label, ext }]. A SQLite file needs its bytes to list the tables. */
    const MENU_TABLES = 12;

    function targetsFor(ext, bytes) {
        const e = String(ext || '').toLowerCase();
        if (S.ALL.includes(e)) return tableTargets(e);
        if (!Q.SQLITE_EXTENSIONS.includes(e) || !bytes) return [];
        let tables;
        try { tables = Q.listTables(bytes, e); } catch { return []; }
        if (!tables) return [];
        const out = [{ format: 'dump', label: 'SQL dump of the whole database (.sql)', ext: 'sql' }];
        // Four exports per table would make a long menu; the menu lists the first 12 tables and the SQL dump covers the rest.
        for (const t of tables.slice(0, MENU_TABLES)) {
            for (const f of SQLITE_TABLE_FORMATS) out.push({ format: 'tbl:' + f + ':' + t.name, label: TABLE_LABEL[f] + ' of table "' + shortName(t.name) + '" (.' + FORMATS[f].ext + ')', ext: FORMATS[f].ext });
            if (t.geometry) out.push({ format: 'tbl:geojson:' + t.name, label: 'GeoJSON of table "' + shortName(t.name) + '" (.geojson)', ext: 'geojson' });
        }
        return out;
    }

    // ------------------------------------------------------------------ warnings

    const plural = (n, one, many) => n.toLocaleString('en-US') + ' ' + (n === 1 ? one : many);

    function writerWarnings(format, model, res) {
        const w = [];
        const s = res.stats;
        if (res.capped) {
            const total = model.total;
            w.push('Only the first ' + res.written.toLocaleString('en-US') + (total && total > res.written ? ' of ' + total.toLocaleString('en-US') : '') + ' rows are written' + (res.written < model.rows.length ? ', because the result reached its size limit.' : '.'));
        }
        const isJson = format === 'json' || format === 'jsonl';
        const isSql = format === 'sql';
        if (isJson && s.bigint) w.push(plural(s.bigint, 'integer beyond', 'integers beyond') + ' 2^53 (9,007,199,254,740,991) ' + (s.bigint === 1 ? 'is' : 'are') + ' written as text strings, because many JSON readers use 64-bit floating point numbers and would lose digits.');
        if (isJson && s.nonFinite) w.push(plural(s.nonFinite, 'NaN or infinite number is', 'NaN or infinite numbers are') + ' written as the strings "NaN", "Infinity" or "-Infinity", because JSON has no such numbers.');
        if (isSql && s.nonFinite) w.push(s.nonFinite + ' NaN value' + (s.nonFinite === 1 ? '' : 's') + ' became NULL and infinite values became 9e999 or -9e999.');
        if (s.binary) w.push('Binary values are written as ' + (isSql ? 'BLOB literals.' : 'hexadecimal text.'));
        if (s.nested && !isJson) w.push('Nested values (lists, objects) are written as JSON text inside one cell.');
        if (s.dates && format !== 'xlsx' && format !== 'ods') w.push('Dates and times are written as ISO 8601 text' + (isJson ? ', because JSON has no date type.' : '.'));
        if (s.decimals && (isJson || isSql)) w.push('Decimal, time-of-day and duration values are written as text so that no digits are lost.');
        if (s.nul) w.push('NUL characters in text were removed (' + s.nul + ' values).');
        if (isSql && s.bools) w.push('true and false are written as 1 and 0.');
        if (isSql) w.push('Column types are guessed from the values (INTEGER, REAL, TEXT, BLOB). The table is named "data". Primary keys, indexes and constraints are not written.');
        if (['csv', 'csv-bom', 'csv-semicolon', 'csv-semicolon-bom', 'tsv', 'md', 'html'].includes(format)) {
            if (s.nulls) w.push('Null and missing values become empty cells (' + s.nulls.toLocaleString('en-US') + ').');
            if (model.types) w.push('Column types are not kept: every value becomes text.');
        }
        if (s.formula) w.push(plural(s.formula, 'text value starts', 'text values start') + ' with =, +, - or @ and got a leading apostrophe, so a spreadsheet does not run it as a formula.');
        if (res.extra && res.extra.tabbed) w.push('Tabs and line breaks inside ' + plural(res.extra.tabbed, 'cell were', 'cells were') + ' replaced with spaces, because TSV cannot hold them.');
        if (format === 'md') w.push('Markdown characters in the data are escaped with a backslash, and line breaks inside cells become <br>.');
        if (format === 'html') w.push('The table has no styling. Only text is kept.');
        if (isJson && model.rows.some((r) => r.some((v) => v === undefined))) w.push('Keys that are missing from some objects are written as null.');
        return w;
    }

    const modelWarnings = (model) => model.notes.slice();

    // ------------------------------------------------------------------ spreadsheet writer

    function writeSheet(model, bookType, XLSX) {
        if (!XLSX) throw new TableError('library', 'The spreadsheet writer is not loaded. Reload the window.');
        const stats = M.newStats();
        const rowsKept = Math.min(model.rows.length, LIMITS.SHEET_ROWS);
        const ws = {};
        const text = (s) => {
            const str = String(s);
            if (str.length <= LIMITS.SHEET_CELL) return str;
            stats.longCell++;
            return str.slice(0, LIMITS.SHEET_CELL);
        };
        const cell = (v0, hint) => {
            const v = M.plain(v0);
            if (v === null || v === undefined) return null;
            if (typeof v === 'boolean') return { t: 'b', v };
            if (typeof v === 'number') return Number.isFinite(v) ? { t: 'n', v } : (stats.nonFinite++, { t: 's', v: String(v) });
            if (typeof v === 'bigint') return v >= BigInt(-M.SAFE) && v <= BigInt(M.SAFE) && !(hint && hint.decimalScale != null) ? { t: 'n', v: Number(v) } : (stats.bigint++, { t: 's', v: v.toString() });
            if (v instanceof Date) { stats.dates++; return Number.isNaN(v.getTime()) ? null : { t: 'd', v, z: 'yyyy-mm-dd hh:mm:ss' }; }
            return { t: 's', v: text(M.cellText(v, hint, stats)) };
        };
        const addr = (r, c) => XLSX.utils.encode_cell({ r, c });
        model.names.forEach((n, c) => { ws[addr(0, c)] = { t: 's', v: text(n) }; });
        for (let r = 0; r < rowsKept; r++) {
            const row = model.rows[r];
            for (let c = 0; c < model.names.length; c++) {
                const k = cell(row[c], model.hints[c]);
                if (k) ws[addr(r + 1, c)] = k;
            }
        }
        ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rowsKept, c: Math.max(0, model.names.length - 1) } });
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
        const out = XLSX.write(wb, { bookType, type: 'array', cellDates: true, compression: true });
        const warnings = [];
        if (rowsKept < model.rows.length || model.capped) warnings.push('Only the first ' + rowsKept.toLocaleString('en-US') + (model.total && model.total > rowsKept ? ' of ' + model.total.toLocaleString('en-US') : '') + ' rows are written to the spreadsheet.');
        if (stats.bigint) warnings.push(plural(stats.bigint, 'integer beyond', 'integers beyond') + ' 2^53 ' + (stats.bigint === 1 ? 'is' : 'are') + ' stored as text, because spreadsheet numbers are 64-bit floating point.');
        if (stats.nonFinite) warnings.push(stats.nonFinite + ' NaN or infinite value' + (stats.nonFinite === 1 ? ' is' : 's are') + ' stored as text.');
        if (stats.binary) warnings.push('Binary values are stored as hexadecimal text.');
        if (stats.nested) warnings.push('Nested values (lists, objects) are stored as JSON text inside one cell.');
        if (stats.longCell) warnings.push(plural(stats.longCell, 'cell is', 'cells are') + ' longer than ' + LIMITS.SHEET_CELL.toLocaleString('en-US') + ' characters, the most a spreadsheet cell holds, and ' + (stats.longCell === 1 ? 'was' : 'were') + ' cut.');
        warnings.push('The workbook has one sheet with plain cells. Text that starts with = is stored as text and does not run as a formula. There is no formatting, column width or filter.');
        return { data: new Uint8Array(out), warnings };
    }

    // ------------------------------------------------------------------ conversions

    const fail = (code, message) => ({ ok: false, error: { code, message } });

    async function convertTable(ext, format, bytes) {
        const spec = FORMATS[format];
        if (!spec || !tableTargets(ext).some((t) => t.format === format)) return fail('unsupported', 'Choose a different target format.');
        const d = deps();
        const model = await S.read(ext, bytes, d);
        const warnings = modelWarnings(model);
        if (format === 'xlsx' || format === 'ods') {
            const sheet = writeSheet(model, format, d.XLSX);
            return { ok: true, ext: spec.ext, data: sheet.data, warnings: warnings.concat(sheet.warnings) };
        }
        if (format === 'schema') {
            const s = Schema.infer(model);
            return { ok: true, ext: spec.ext, data: bytesOf(s.text, false), warnings: warnings.concat(s.warnings) };
        }
        let res;
        let bom = false;
        if (format.startsWith('csv')) {
            res = M.writeDelimited(model, format.includes('semicolon') ? ';' : ',');
            bom = format.endsWith('-bom');
        } else if (format === 'tsv') res = M.writeDelimited(model, '\t');
        else if (format === 'json') res = M.writeJson(model);
        else if (format === 'jsonl') res = M.writeJsonl(model);
        else if (format === 'sql') res = M.writeSql(model, 'data');
        else if (format === 'md') res = M.writeMarkdown(model);
        else res = M.writeHtml(model);
        return { ok: true, ext: spec.ext, data: bytesOf(res.text, bom), warnings: warnings.concat(writerWarnings(format, model, res)) };
    }

    function srsLine(info) {
        if (!info) return 'No spatial reference system is listed for this table.';
        const label = (info.srsName || 'unnamed') + (info.org ? ' (' + info.org + ':' + info.orgId + ')' : ' (id ' + info.srsId + ')');
        return 'Spatial reference system: ' + label + '.';
    }

    async function convertSqlite(ext, format, bytes) {
        const SQL = await loadSql();
        const db = Q.openDb(SQL, bytes);
        try {
            if (format === 'dump') {
                const dump = Q.dumpDatabase(db);
                return { ok: true, ext: 'sql', data: bytesOf(dump.text, false), warnings: dump.warnings };
            }
            const m = /^tbl:(csv|json|jsonl|sql|geojson):([\s\S]+)$/.exec(format);
            if (!m) return fail('unsupported', 'Choose a different target format.');
            const [, kind, name] = m;
            if (kind === 'sql') {
                const dump = Q.dumpTable(db, name);
                const warnings = ['The table\'s own CREATE statement and its indexes are kept. Views, triggers and other tables are not written.'];
                if (dump.capped) warnings.push('Only the first ' + dump.rows.toLocaleString('en-US') + ' rows are written' + (dump.stopped ? ', because the result reached its size limit.' : '.'));
                if (dump.cut) warnings.push('Only the first ' + LIMITS.COLUMNS + ' columns are written.');
                if (dump.timedOut) warnings.push('Reading stopped because it took too long.');
                return { ok: true, ext: 'sql', data: bytesOf(dump.text, false), warnings };
            }
            const geo = ext === 'gpkg' ? Q.geometryInfo(db, name) : null;
            if (kind === 'geojson' && !geo) return fail('no-geometry', 'This table has no geometry column in the GeoPackage catalogue.');
            const model = Q.readTable(db, name, geo);
            const warnings = modelWarnings(model);
            const gs = model.geoStats;
            if (geo) {
                warnings.push(srsLine(geo));
                if (gs.badGeometry) warnings.push(plural(gs.badGeometry, 'geometry could not be read and is', 'geometries could not be read and are') + ' written as empty.');
                if (gs.droppedM) warnings.push('Measure (M) values in the geometries are dropped.');
            }
            if (kind === 'geojson') {
                const g = Q.toGeoJson(model, model.geoAt);
                if (geo.srsId !== 4326) warnings.push('The coordinates stay in the table\'s own system and are not converted to longitude and latitude (WGS 84), which GeoJSON readers expect.');
                if (g.written < model.rows.length) warnings.push('Only the first ' + g.written.toLocaleString('en-US') + ' features are written, because the result reached its size limit.');
                if (g.stats.bigint) warnings.push(plural(g.stats.bigint, 'integer beyond', 'integers beyond') + ' 2^53 ' + (g.stats.bigint === 1 ? 'is' : 'are') + ' written as text strings.');
                if (g.stats.binary) warnings.push('Binary values are written as hexadecimal text.');
                return { ok: true, ext: 'geojson', data: bytesOf(g.text, false), warnings };
            }
            if (model.geoAt >= 0) {
                for (const row of model.rows) {
                    const g = row[model.geoAt];
                    row[model.geoAt] = kind === 'csv' ? (g && g.geometry ? Q.toWkt(g.geometry) : null) : (g && g.geometry) || null;
                }
                warnings.push(kind === 'csv' ? 'The geometry column is written as WKT text.' : 'The geometry column is written as a GeoJSON geometry object.');
            }
            const res = kind === 'csv' ? M.writeDelimited(model, ',') : kind === 'json' ? M.writeJson(model) : M.writeJsonl(model);
            return { ok: true, ext: kind, data: bytesOf(res.text, false), warnings: warnings.concat(writerWarnings(kind, { rows: model.rows, total: model.total, types: null }, res)) };
        } finally {
            db.close();
        }
    }

    /** Converts a file. Returns a promise of { ok: true, ext, data, warnings } or { ok: false, error: { code, message } }. Never rejects. */
    async function convert(ext, format, bytes) {
        try {
            const e = String(ext || '').toLowerCase();
            if (!(bytes instanceof Uint8Array) || bytes.length === 0) return fail('invalid', 'The file is empty.');
            if (S.ALL.includes(e)) return await convertTable(e, String(format), bytes);
            if (Q.SQLITE_EXTENSIONS.includes(e)) return await convertSqlite(e, String(format), bytes);
            return fail('unsupported', 'Files of this type cannot be converted here.');
        } catch (error) {
            if (error instanceof TableError) return fail(error.code, error.message);
            return fail('invalid', error instanceof Error && error.message ? error.message.slice(0, 300) : 'The conversion failed unexpectedly.');
        }
    }

    return { FORMATS, targetsFor, convert, configure, writeSheet };
});
