/* Report converters, part 2: structured data exports. NumPy arrays (.npy, .npz) to CSV and JSON, MessagePack to JSON, the Protocol
 * Buffers wire dump and BitTorrent files to JSON (through the viewers' own display models), the scientific array tree (HDF5, NetCDF,
 * MATLAB, FITS) to JSON and text, its 1-D and 2-D variables to a zip of CSV files, and MBTiles raster tiles to a zip.
 * The readers are the viewers' own (UVMlNumpy, UVStreamMsgpack, UVStreamProtobuf, UVMiscDocs, UVSciCore); this file decodes only what
 * they do not expose (the array element values). Limits: 2,000,000 array elements, 2000 tiles, 200 variables. The file is hostile
 * input: nothing is executed, an object array (a pickle) is refused, nothing is fetched. Classic script (window.UVReportArrays) and
 * CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        const paths = { UVMlBytes: '../ml/mlBytes.js', UVMlZip: '../ml/mlZip.js', UVMlNumpy: '../ml/mlNumpy.js', UVStreamMsgpack: '../streams/streamMsgpack.js', UVStreamProtobuf: '../streams/streamProtobuf.js', UVMiscDocs: '../misc/miscDocs.js', UVSciBytes: '../sci/sciBytes.js', UVSciCore: '../sci/sciCore.js' };
        module.exports = factory(require('./reportCore.js'), (name) => require(paths[name]), root, '');
    } else {
        root.UVReportArrays = factory(root.UVReportCore, (name) => root[name], root, document.currentScript ? document.currentScript.src : '');
    }
})(typeof self !== 'undefined' ? self : this, function (C, get, root, scriptUrl) {
    'use strict';

    const MAX_ELEMENTS = 2000000;
    const MAX_ENTRY_BYTES = 64 * 1024 * 1024;
    const MAX_TILES = 2000;
    const MAX_TILE_BYTES = 128 * 1024 * 1024;
    const MAX_VARIABLES = 200;
    const { fail } = C;
    /** The viewer modules load in another order than this file, so each is looked up on first use (the skew guard pattern). */
    const lazy = (name) => new Proxy({}, { get: (_, key) => { const m = get(name); if (!m) fail('FileGrix was updated and this window still has the old version. Reload the window and try again.', 'stale-window'); return m[key]; } });
    const MB = lazy('UVMlBytes'); const Z = lazy('UVMlZip'); const Np = lazy('UVMlNumpy'); const Mp = lazy('UVStreamMsgpack'); const Pb = lazy('UVStreamProtobuf');
    const Docs = lazy('UVMiscDocs'); const SB = lazy('UVSciBytes'); const Sci = lazy('UVSciCore');

    const injected = {};
    let sqlPromise = null;
    /** Test seam: { JSZip, SQL }. */
    function configure(options) { Object.assign(injected, options || {}); sqlPromise = null; }
    const jszip = () => {
        const J = injected.JSZip || root.JSZip;
        if (!J) fail('The zip writer is not available in this window. Reload the window and try again.', 'unavailable');
        return J;
    };
    async function zipOf(files) {
        const zip = new (jszip())();
        for (const [name, data] of files) zip.file(name, data, { createFolders: false });
        zip.forEach((_path, entry) => { entry.date = new Date(Date.UTC(2000, 0, 1)); }); // a fixed entry date, so the same input gives the same bytes
        return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } });
    }
    const safeName = (s) => String(s).replace(/^\/+/, '').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^\.+/, '_').slice(0, 80) || 'item';

    async function inflateRaw(bytes, max) {
        if (typeof DecompressionStream !== 'function') fail('This window cannot unpack compressed parts.', 'unavailable');
        const stream = new DecompressionStream('deflate-raw');
        const writer = stream.writable.getWriter();
        writer.write(bytes).catch(() => {});
        writer.close().catch(() => {});
        const reader = stream.readable.getReader();
        const chunks = []; let total = 0;
        try {
            while (total < max) {
                const { done, value } = await reader.read();
                if (done) break;
                chunks.push(value); total += value.length;
            }
        } catch { fail('A compressed part of the file could not be unpacked.'); }
        await reader.cancel().catch(() => {});
        const out = new Uint8Array(Math.min(total, max));
        let at = 0;
        for (const c of chunks) { const take = Math.min(c.length, out.length - at); out.set(c.subarray(0, take), at); at += take; }
        return out;
    }

    // ------------------------------------------------------------------ NumPy

    /** Decodes one .npy file into { dtype, shape, values (C order), special (count of NaN or infinite) }. */
    function decodeNpy(bytes) {
        let h;
        try { h = Np.parseNpyHeader(bytes); } catch (e) { fail(e instanceof Error ? e.message : 'The NumPy header could not be read.'); }
        const dt = h.dtype;
        if (h.structured || !dt) fail('Structured NumPy arrays (named fields) are not converted.', 'unsupported');
        if (dt.kind === 'O') fail('This is an object array. Its contents are a Python pickle, which FileGrix never decodes, so it is not converted.', 'unsupported');
        if (!'biufSU'.includes(dt.kind)) fail('NumPy ' + dt.name + ' arrays are not converted.', 'unsupported');
        const n = MB.product(h.shape);
        if (!Number.isFinite(n) || n > MAX_ELEMENTS) fail('The array has more than ' + MAX_ELEMENTS.toLocaleString('en-US') + ' elements, which is over the conversion limit.', 'too-large');
        const width = dt.kind === 'U' ? dt.size * 4 : dt.size;
        if (!(width > 0)) fail('The element size is not valid.');
        if (bytes.length - h.dataStart < n * width) fail('The file is shorter than its header says: it may be cut off.');
        const dv = new DataView(bytes.buffer, bytes.byteOffset + h.dataStart, n * width);
        const le = !dt.big;
        const flat = new Array(n);
        let special = 0;
        for (let i = 0; i < n; i++) {
            const at = i * width;
            let v;
            switch (dt.kind) {
                case 'b': v = dv.getUint8(at) !== 0; break;
                case 'i':
                    if (dt.size === 1) v = dv.getInt8(at); else if (dt.size === 2) v = dv.getInt16(at, le); else if (dt.size === 4) v = dv.getInt32(at, le);
                    else if (dt.size === 8) { const b = dv.getBigInt64(at, le); v = b >= -9007199254740991n && b <= 9007199254740991n ? Number(b) : b.toString(); } else fail('Integer size ' + dt.size + ' is not converted.', 'unsupported');
                    break;
                case 'u':
                    if (dt.size === 1) v = dv.getUint8(at); else if (dt.size === 2) v = dv.getUint16(at, le); else if (dt.size === 4) v = dv.getUint32(at, le);
                    else if (dt.size === 8) { const b = dv.getBigUint64(at, le); v = b <= 9007199254740991n ? Number(b) : b.toString(); } else fail('Integer size ' + dt.size + ' is not converted.', 'unsupported');
                    break;
                case 'f':
                    if (dt.size === 2) v = MB.halfToNumber(dv.getUint16(at, le)); else if (dt.size === 4) v = dv.getFloat32(at, le); else if (dt.size === 8) v = dv.getFloat64(at, le); else fail('Float size ' + dt.size + ' is not converted.', 'unsupported');
                    if (!Number.isFinite(v)) special++;
                    break;
                case 'S': { let end = width; while (end > 0 && dv.getUint8(at + end - 1) === 0) end--; let s = ''; for (let k = 0; k < end; k++) s += String.fromCharCode(dv.getUint8(at + k)); v = s; break; }
                default: { let s = ''; for (let k = 0; k < dt.size; k++) { const cp = dv.getUint32(at + k * 4, le); if (cp === 0) break; s += cp <= 0x10ffff && (cp < 0xd800 || cp > 0xdfff) ? String.fromCodePoint(cp) : '�'; } v = s; }
            }
            flat[i] = v;
        }
        let values = flat;
        if (h.fortran && h.shape.length > 1) {
            const shape = h.shape;
            const out = new Array(n);
            const idx = new Array(shape.length).fill(0);
            const fstride = new Array(shape.length);
            let acc = 1;
            for (let d = 0; d < shape.length; d++) { fstride[d] = acc; acc *= shape[d]; }
            for (let i = 0; i < n; i++) {
                let src = 0;
                for (let d = 0; d < shape.length; d++) src += idx[d] * fstride[d];
                out[i] = flat[src];
                for (let d = shape.length - 1; d >= 0; d--) { if (++idx[d] < shape[d]) break; idx[d] = 0; }
            }
            values = out;
        }
        return { dtype: h.descr, shape: h.shape, values, special, fortran: h.fortran };
    }

    /** Rows of a decoded array: 1-D is one column, 2-D keeps its shape, higher dimensions flatten to (first axis, the rest). */
    function matrixOf(a) {
        const s = a.shape;
        if (s.length === 0) return { rows: 1, cols: 1 };
        if (s.length === 1) return { rows: s[0], cols: 1, vector: true };
        return { rows: s[0], cols: s.slice(1).reduce((p, x) => p * x, 1) };
    }

    function arrayWarnings(a, prefix) {
        const w = [];
        if (a.shape.length > 2) w.push(prefix + 'The array has ' + a.shape.length + ' dimensions (shape ' + a.shape.join(' x ') + '). It is flattened to ' + a.shape[0] + ' rows by ' + matrixOf(a).cols + ' columns, in C order.');
        if (a.fortran && a.shape.length > 1) w.push(prefix + 'The data was stored in Fortran (column-major) order and is written in C (row-major) order.');
        return w;
    }

    function arrayCsv(a) {
        const m = matrixOf(a);
        const rows = [];
        const header = m.vector || a.shape.length === 0 ? ['value'] : Array.from({ length: m.cols }, (_, i) => 'c' + i);
        for (let r = 0; r < m.rows; r++) rows.push(a.values.slice(r * m.cols, (r + 1) * m.cols).map((v) => (typeof v === 'number' && !Number.isFinite(v) ? (Number.isNaN(v) ? 'nan' : v > 0 ? 'inf' : '-inf') : v)));
        return C.toCsv(header, rows);
    }

    function arrayJsonValue(a, warnings, prefix) {
        const m = matrixOf(a);
        const clean = (v) => { if (typeof v === 'number' && !Number.isFinite(v)) return null; return v; };
        if (a.special) warnings.push(prefix + a.special + ' value(s) are NaN or infinite. JSON has no such numbers, so they are written as null.');
        let data;
        if (a.shape.length === 0) data = clean(a.values[0]);
        else if (m.vector) data = a.values.map(clean);
        else { data = []; for (let r = 0; r < m.rows; r++) data.push(a.values.slice(r * m.cols, (r + 1) * m.cols).map(clean)); }
        return { dtype: a.dtype, shape: a.shape, order: 'C', data };
    }

    async function npzArrays(bytes) {
        if (!Z.isZip(bytes)) fail('This is not a NumPy archive: a .npz file is a zip of .npy files.');
        const listing = Z.listZip(bytes);
        const arrays = [];
        let elements = 0;
        for (const entry of listing.entries) {
            if (!/\.npy$/i.test(entry.name)) continue;
            if (entry.encrypted) fail('The archive entry "' + entry.name + '" is encrypted.', 'unsupported');
            if (entry.size > MAX_ENTRY_BYTES) fail('The array "' + entry.name + '" is larger than the conversion limit.', 'too-large');
            const data = await Z.readEntry(bytes, entry, entry.size + 16, inflateRaw);
            if (!data) fail('The array "' + entry.name + '" uses a compression method that is not supported.', 'unsupported');
            const a = decodeNpy(data);
            elements += a.values.length;
            if (elements > MAX_ELEMENTS) fail('The archive holds more than ' + MAX_ELEMENTS.toLocaleString('en-US') + ' elements in total, which is over the conversion limit.', 'too-large');
            arrays.push({ name: entry.name.replace(/\.npy$/i, ''), array: a });
            if (arrays.length >= 500) break;
        }
        if (!arrays.length) fail('The archive holds no .npy arrays.');
        return arrays;
    }

    async function convertNumpy(ext, format, bytes) {
        const isNpz = ext === 'npz' && Z.isZip(bytes);
        const warnings = [];
        if (!isNpz) {
            const a = decodeNpy(bytes);
            warnings.push(...arrayWarnings(a, ''));
            if (format === 'csv') {
                if (a.special) warnings.push(a.special + ' value(s) are NaN or infinite and are written as nan, inf or -inf.');
                return { data: C.utf8(arrayCsv(a)), ext: 'csv', warnings };
            }
            return { data: C.utf8(JSON.stringify(arrayJsonValue(a, warnings, '')) + '\n'), ext: 'json', warnings };
        }
        const arrays = await npzArrays(bytes);
        if (format === 'csv') {
            const files = arrays.map(({ name, array }) => { warnings.push(...arrayWarnings(array, name + ': ')); return [safeName(name) + '.csv', C.utf8(arrayCsv(array))]; });
            warnings.push('Each array is written as its own CSV file inside the zip.');
            return { data: await zipOf(files), ext: 'zip', warnings };
        }
        const out = {};
        for (const { name, array } of arrays) { warnings.push(...arrayWarnings(array, name + ': ')); out[name] = arrayJsonValue(array, warnings, name + ': '); }
        return { data: C.utf8(JSON.stringify(out) + '\n'), ext: 'json', warnings };
    }

    // ------------------------------------------------------------------ MessagePack

    function msgpackTree(rows) {
        let i = 0;
        const notes = new Set();
        const scalar = (type, value) => {
            if (/^u?int/.test(type)) { const n = Number(value); return Number.isSafeInteger(n) ? n : String(value); }
            if (/^float/.test(type)) { const n = Number(value); if (Number.isFinite(n)) return n; notes.add('NaN and infinite floats are written as text because JSON has no such numbers.'); return String(value); }
            if (type === 'bool') return value === 'true';
            if (type === 'nil') return null;
            if (type === 'str') return String(value);
            notes.add('Binary and extension values are written as the text the viewer shows (a size and the first bytes), not the full bytes.');
            return String(value);
        };
        function node() {
            const row = rows[i++];
            if (!row) return undefined;
            const [path, type, value] = row;
            if (type === 'array') {
                const n = parseInt(value, 10) || 0;
                const list = [];
                for (let k = 0; k < n && i < rows.length; k++) list.push(node());
                return list;
            }
            if (type === 'map') {
                const n = parseInt(value, 10) || 0;
                const obj = Object.create(null);
                for (let k = 0; k < n && i < rows.length; k++) {
                    const next = rows[i];
                    const rel = next[0].slice(path.length + 1);
                    if (rel === 'key' + k && (next[1] === 'array' || next[1] === 'map')) {
                        const key = node();
                        const val = rows[i] && rows[i][0] === path + '.value' + k ? node() : undefined;
                        obj[JSON.stringify(key)] = val;
                        notes.add('A map used a list or map as a key. That key is written as its JSON text.');
                    } else {
                        const before = i;
                        const val = node();
                        const key = rel || String(before);
                        if (key in obj) notes.add('A map repeated a key; the last value is kept.');
                        obj[key] = val;
                    }
                }
                return obj;
            }
            return scalar(type, value);
        }
        const tops = [];
        while (i < rows.length) tops.push(node());
        return { value: tops.length === 1 ? tops[0] : tops, notes: Array.from(notes) };
    }

    function convertMsgpack(bytes) {
        if (!bytes.length) fail('The file is empty.');
        const r = Mp.decode(bytes);
        if (!r.rows.length) fail(r.problem || 'No MessagePack value could be read.');
        const tree = msgpackTree(r.rows);
        const warnings = ['Text longer than 200 characters is cut by the reader, and map keys are written as text.'].concat(tree.notes);
        if (r.problem) warnings.push(r.problem + ' Only the values before that point are written.');
        if (r.capped) warnings.push('The tree was cut at ' + Mp.MAX_ROWS + ' values or ' + Mp.MAX_DEPTH + ' levels of nesting.');
        if (r.top > 1) warnings.push('The file holds ' + r.top + ' top-level values, written as a JSON list.');
        return { data: C.utf8(JSON.stringify(tree.value, (k, v) => (typeof v === 'string' ? C.safeText(v) : v), 2) + '\n'), ext: 'json', warnings };
    }

    // ------------------------------------------------------------------ viewer-model JSON (protobuf, torrent)

    function modelJson(model) {
        const report = C.fromMisc(model);
        return C.utf8(C.toJson(report));
    }

    function convertWire(bytes) {
        let m;
        try { m = Pb.parseProtobuf(bytes); } catch (e) { fail(e instanceof Error ? e.message : 'The bytes are not a Protocol Buffers message.'); }
        return { data: modelJson(m), ext: 'json', warnings: ['There is no schema, so field names and types are guesses from the wire format: nested messages and text are heuristics.', 'The list is capped, and long values are cut by the reader.'] };
    }

    function convertTorrent(bytes) {
        let m;
        try { m = Docs.parseTorrent(bytes); } catch (e) { fail(e instanceof Error ? e.message : 'The file is not a torrent.'); }
        return { data: modelJson(m), ext: 'json', warnings: ['The report holds what the viewer shows: names, sizes, trackers and the file list. Piece hashes are summarised, not listed in full.'] };
    }

    // ------------------------------------------------------------------ scientific files

    async function sciModel(ext, bytes) {
        try { return await Sci.parse(bytes, ext, { inflate: SB.inflatePrefix }); } catch (e) { fail(e instanceof Error ? e.message : 'The file could not be read.'); }
        return null;
    }

    function nodeJson(node, depth, budget) {
        const out = { name: C.safeText(node.name), path: C.safeText(node.path), kind: node.kind };
        if (node.dtype) out.type = C.safeText(node.dtype);
        if (Array.isArray(node.dims) && node.dims.length) out.dimensions = node.dims;
        if (node.attrs && node.attrs.length) out.attributes = node.attrs.slice(0, 64).map((a) => ({ name: C.safeText(a.name), type: C.safeText(a.type), value: C.safeText(a.value) }));
        if (node.rows && node.rows.length) out.properties = node.rows.slice(0, 32).map((r) => [C.safeText(r[0]), C.safeText(r[1])]);
        if (node.preview) out.preview = { total: node.preview.total, values: node.preview.values.map(C.safeText) };
        if (node.notes && node.notes.length) out.notes = node.notes.map(C.safeText);
        if (node.children && node.children.length && depth < 64) {
            out.children = [];
            for (const c of node.children) { if (budget.n++ >= 5000) break; out.children.push(nodeJson(c, depth + 1, budget)); }
        }
        return out;
    }

    function treeText(node, depth, lines) {
        if (lines.length > 20000) return;
        const dims = Array.isArray(node.dims) && node.dims.length ? '[' + node.dims.join(' x ') + ']' : '';
        lines.push('  '.repeat(depth) + C.safeText((node.name || '/') + ' (' + node.kind + (node.dtype ? ', ' + node.dtype : '') + ')' + dims));
        for (const a of (node.attrs || []).slice(0, 64)) lines.push('  '.repeat(depth + 1) + '@' + C.safeText(a.name + ' = ' + a.value));
        for (const c of node.children || []) treeText(c, depth + 1, lines);
    }

    async function convertSci(ext, format, bytes) {
        const m = await sciModel(ext, bytes);
        const warnings = ['Only the structure the viewer reads is written: attribute values and data previews are shortened, and data blocks that the reader does not decode are listed by name only.'].concat((m.notes || []).map(C.safeText));
        if (format === 'tree-json') {
            const doc = { format: C.safeText(m.format), summary: (m.summary || []).map((p) => [C.safeText(p[0]), C.safeText(p[1])]), notes: (m.notes || []).map(C.safeText), tree: nodeJson(m.root, 0, { n: 0 }) };
            return { data: C.utf8(JSON.stringify(doc, null, 2) + '\n'), ext: 'json', warnings };
        }
        if (format === 'tree-text') {
            const lines = [C.safeText(m.format)];
            for (const p of m.summary || []) lines.push(C.safeText(p[0] + ': ' + p[1]));
            lines.push('');
            treeText(m.root, 0, lines);
            return { data: C.utf8(lines.join('\n') + '\n'), ext: 'txt', warnings };
        }
        const files = [];
        const walk = (node, depth) => {
            if (files.length >= MAX_VARIABLES || depth > 64) return;
            const dims = Array.isArray(node.dims) ? node.dims : [];
            if (node.preview && !node.preview.text && dims.length >= 1 && dims.length <= 2 && node.preview.values.length) {
                const v = node.preview.values;
                const total = node.preview.total;
                let csv;
                if (dims.length === 2 && v.length >= dims[1]) {
                    const whole = Math.floor(v.length / dims[1]);
                    const rows = [];
                    for (let r = 0; r < whole; r++) rows.push(v.slice(r * dims[1], (r + 1) * dims[1]));
                    csv = C.toCsv(Array.from({ length: dims[1] }, (_, i) => 'c' + i), rows);
                    if (whole < dims[0]) warnings.push(node.path + ': the reader decodes only the first ' + v.length + ' of ' + total + ' values, so only the first ' + whole + ' of ' + dims[0] + ' rows are in the CSV.');
                } else {
                    csv = C.toCsv(['value'], v.map((x) => [x]));
                    if (v.length < total) warnings.push(node.path + ': the reader decodes only the first ' + v.length + ' of ' + total + ' values; the rest are not in the CSV.');
                }
                files.push([safeName(node.path) + '.csv', C.utf8(csv)]);
            }
            for (const c of node.children || []) walk(c, depth + 1);
        };
        walk(m.root, 0);
        if (!files.length) fail('The file has no 1-D or 2-D variable whose values the reader decodes.');
        warnings.push('Each variable is written as its own CSV file inside the zip. The reader previews at most ' + SB.LIMITS.maxPreview + ' values per variable.');
        return { data: await zipOf(files), ext: 'zip', warnings };
    }

    // ------------------------------------------------------------------ MBTiles

    function loadSql() {
        if (injected.SQL) return Promise.resolve(injected.SQL);
        if (!sqlPromise) {
            sqlPromise = (async () => {
                if (!root.UVDataSources || !root.document) fail('The database engine is not available on this page.', 'unavailable');
                const init = await root.UVDataSources.loadLib(root, 'sql-wasm-browser.js', 'initSqlJs');
                const response = await root.fetch(new URL('../../libs/sqljs/sql-wasm-browser.wasm', scriptUrl).href);
                if (!response.ok) fail('The database engine file could not be loaded.', 'unavailable');
                return init({ wasmBinary: await response.arrayBuffer() });
            })().catch((e) => { sqlPromise = null; throw e; });
        }
        return sqlPromise;
    }

    function imageKind(b) {
        if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
        if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
        return null;
    }

    async function convertMbtiles(bytes, Q) {
        const SQL = await loadSql();
        let db;
        try { db = Q.openDb(SQL, bytes); } catch (e) { fail(e instanceof Error ? e.message : 'The database could not be opened.'); }
        try {
            const files = [];
            let other = 0; let total = 0; let skipped = 0; let size = 0;
            const count = db.exec('SELECT COUNT(*) FROM tiles');
            total = count[0] ? Number(count[0].values[0][0]) : 0;
            const stmt = db.prepare('SELECT zoom_level, tile_column, tile_row, tile_data FROM tiles ORDER BY zoom_level, tile_column, tile_row LIMIT ' + (MAX_TILES * 2));
            while (stmt.step() && files.length < MAX_TILES) {
                const [z, x, tmsY, data] = stmt.get();
                if (!(data instanceof Uint8Array)) { other++; continue; }
                const kind = imageKind(data);
                if (!kind) { other++; continue; }
                if (!Number.isInteger(z) || z < 0 || z > 30 || !Number.isInteger(x) || !Number.isInteger(tmsY)) { skipped++; continue; }
                size += data.length;
                if (size > MAX_TILE_BYTES) fail('The tiles are larger than the conversion limit.', 'too-large');
                files.push(['tiles/' + z + '/' + x + '/' + (Math.pow(2, z) - 1 - tmsY) + '.' + kind, data]);
            }
            stmt.free();
            const meta = {};
            try { for (const r of db.exec('SELECT name, value FROM metadata')[0].values.slice(0, 200)) meta[C.safeText(r[0])] = C.safeText(r[1]); } catch { /* a file without a metadata table still has tiles */ }
            if (!files.length) fail(other ? 'The tiles are not PNG or JPEG images (vector tiles, for example), so there is nothing to export.' : 'The database holds no tiles.');
            files.push(['metadata.json', C.utf8(JSON.stringify(meta, null, 2) + '\n')]);
            const warnings = ['Tiles are written as tiles/{zoom}/{x}/{y}.png or .jpg with y counted from the top (the usual web map order); MBTiles stores y from the bottom.'];
            if (total > MAX_TILES) warnings.push('Only the first ' + MAX_TILES + ' of ' + total + ' tiles are written.');
            if (other) warnings.push(other + ' tile(s) are not PNG or JPEG images and are left out.');
            if (skipped) warnings.push(skipped + ' tile(s) with an invalid position are left out.');
            return { data: await zipOf(files), ext: 'zip', warnings };
        } finally {
            db.close();
        }
    }

    return { MAX_ELEMENTS, MAX_TILES, configure, inflateRaw, decodeNpy, convertNumpy, convertMsgpack, convertWire, convertTorrent, convertSci, convertMbtiles, msgpackTree, zipOf };
});
