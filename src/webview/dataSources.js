/* Readers for the columnar formats. Each one opens bytes and returns the same small interface:
 *   { format, numRows, columns: [{ name, type, nullable, hints }], schemaRows, info, metadata, groups, warnings,
 *     read(start, end, columnIndexes) -> Promise<rows>, destroy() }
 * Libraries (hyparquet with its decompressors, apache-arrow) are vendored in libs/ and loaded on first use.
 * Loaded as a classic script (window.UVDataSources) and in Node tests through module.exports. */
(function (root, factory) {
    const scriptUrl = typeof document !== 'undefined' && document.currentScript ? document.currentScript.src : '';
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./dataFormat.js'), require('./avroReader.js'), require('./jsonlSource.js'), '');
    else root.UVDataSources = factory(root.UVDataFormat, root.UVAvro, root.UVJsonl, scriptUrl);
})(typeof self !== 'undefined' ? self : this, function (Fmt, Avro, Jsonl, scriptUrl) {
    'use strict';

    const { LIMITS, DataError } = Fmt;
    const loading = new Map();

    /** Loads a vendored library script once and returns its global. `win` is the page's window; `inject(url)` is a test seam. */
    function loadLib(win, file, globalName) {
        if (win[globalName]) return Promise.resolve(win[globalName]);
        if (!loading.has(file)) {
            loading.set(file, new Promise((resolve, reject) => {
                const script = win.document.createElement('script');
                script.src = scriptUrl.replace(/[^/]*$/, '') + 'libs/' + file;
                script.onload = () => (win[globalName] ? resolve(win[globalName]) : (loading.delete(file), reject(new Error('The library ' + file + ' did not load.'))));
                script.onerror = () => { loading.delete(file); reject(new Error('The library ' + file + ' could not be loaded.')); };
                win.document.head.appendChild(script);
            }));
        }
        return loading.get(file);
    }

    const shortError = (e) => String((e && e.message) || e).replace(/\s+/g, ' ').slice(0, 240);

    /** Runs a reader step and turns any library failure into one clear DataError. */
    async function guarded(what, fn) {
        try {
            return await fn();
        } catch (e) {
            if (e instanceof DataError) throw e;
            if (e instanceof RangeError && /allocation|array length|buffer/i.test(e.message)) throw new DataError('memory', what + ' needs more memory than is available: ' + shortError(e));
            throw new DataError('parse', what + ' could not be read: ' + shortError(e));
        }
    }

    // ------------------------------------------------------------------ Parquet

    const TS_UNIT = { MILLIS: 'ms', MICROS: 'us', NANOS: 'ns' };

    /** What a Parquet schema element means for display: type text and formatting hints. */
    function parquetColumnInfo(el) {
        const lt = el.logical_type;
        const ct = el.converted_type;
        const hints = {};
        const notes = [];
        if (el.num_children) {
            if (lt && (lt.type === 'LIST' || lt.type === 'MAP') || ct === 'LIST' || ct === 'MAP') notes.push(lt ? lt.type : ct);
            return { type: notes.length ? notes[0] : 'STRUCT', hints };
        }
        const base = el.type + (el.type === 'FIXED_LEN_BYTE_ARRAY' ? '(' + el.type_length + ')' : '');
        let logical = '';
        if (lt && lt.type === 'DECIMAL' || ct === 'DECIMAL') {
            const scale = lt && lt.scale != null ? lt.scale : el.scale || 0;
            const precision = lt && lt.precision != null ? lt.precision : el.precision || 0;
            hints.decimalScale = scale;
            hints.decimalApprox = precision > 15;
            logical = 'DECIMAL(' + precision + ',' + scale + ')';
        } else if (lt && lt.type === 'TIMESTAMP') {
            hints.utc = !!lt.isAdjustedToUTC;
            logical = 'TIMESTAMP(' + (lt.unit || '') + (lt.isAdjustedToUTC ? ', UTC' : ', no time zone') + ')';
        } else if (ct === 'TIMESTAMP_MILLIS' || ct === 'TIMESTAMP_MICROS') {
            hints.utc = true;
            logical = ct;
        } else if (lt && lt.type === 'DATE' || ct === 'DATE') {
            hints.dateOnly = true;
            logical = 'DATE';
        } else if (lt && lt.type === 'TIME') {
            hints.timeUnit = TS_UNIT[lt.unit] || 'ms';
            logical = 'TIME(' + (lt.unit || '') + ')';
        } else if (ct === 'TIME_MILLIS' || ct === 'TIME_MICROS') {
            hints.timeUnit = ct === 'TIME_MILLIS' ? 'ms' : 'us';
            logical = ct;
        } else if (lt) {
            logical = lt.type + (lt.type === 'INTEGER' ? '(' + lt.bitWidth + (lt.isSigned ? '' : ', unsigned') + ')' : '');
        } else if (ct) {
            logical = ct;
        }
        return { type: logical ? base + ' / ' + logical : base, hints };
    }

    function flattenParquetTree(node, depth, out) {
        for (const child of node.children) {
            const info = parquetColumnInfo(child.element);
            out.push({
                depth,
                name: child.element.name,
                type: child.element.num_children ? info.type + ' of ' + child.element.num_children : info.type,
                nullable: child.element.repetition_type !== 'REQUIRED',
                note: child.element.repetition_type === 'REPEATED' ? 'repeated' : '',
            });
            if (child.children && child.children.length) flattenParquetTree(child, depth + 1, out);
        }
        return out;
    }

    async function openParquet(bytes, win) {
        const envelope = Fmt.checkParquetEnvelope(bytes);
        const lib = await loadLib(win, 'hyparquet.iife.js', 'UVParquetLib');
        const file = {
            byteLength: bytes.length,
            slice: (start, end) => bytes.buffer.slice(bytes.byteOffset + start, bytes.byteOffset + Math.min(end, bytes.length)),
        };
        const meta = await guarded('The Parquet footer', () => lib.parquetMetadataAsync(file, { geoparquet: false }));
        const shape = Fmt.checkSchemaShape(meta.schema);
        const { rowGroupRows, numRows } = Fmt.checkParquetMetadata(meta, bytes.length);
        const tree = await guarded('The Parquet schema', () => lib.parquetSchema(meta));
        const columns = tree.children.map((child) => {
            const info = parquetColumnInfo(child.element);
            return { name: child.element.name, type: child.element.num_children ? info.type : info.type, nullable: child.element.repetition_type !== 'REQUIRED', hints: info.hints };
        });
        const names = new Set();
        for (const c of columns) {
            if (names.has(c.name)) throw new DataError('schema', 'Two columns are both named "' + c.name + '", which the viewer cannot read apart.');
            names.add(c.name);
        }
        const codecs = new Set();
        const groups = meta.row_groups.slice(0, 500).map((g, i) => {
            const used = new Set(g.columns.map((c) => c.meta_data && c.meta_data.codec).filter(Boolean));
            used.forEach((u) => codecs.add(u));
            return { index: i, rows: Number(g.num_rows), bytes: Number(g.total_byte_size), compressed: g.columns.reduce((s, c) => s + Number((c.meta_data && c.meta_data.total_compressed_size) || 0n), 0), codecs: Array.from(used).join(', ') };
        });
        meta.row_groups.slice(500).forEach((g) => g.columns.forEach((c) => c.meta_data && codecs.add(c.meta_data.codec)));
        const metadata = (meta.key_value_metadata || []).slice(0, 200).map((kv) => [String(kv.key), String(kv.value == null ? '' : kv.value).slice(0, 4000)]);
        const cap = Fmt.capDecompressor;
        const compressors = {
            SNAPPY: cap((input, n) => { const out = new Uint8Array(n); lib.snappyUncompress(input, out); return out; }),
            GZIP: cap((input, n) => lib.gunzip(input, new Uint8Array(n))),
            BROTLI: cap((input, n) => lib.decompressBrotli(input, n)),
            ZSTD: cap((input, n) => lib.decompressZstd(input, new Uint8Array(n))),
            LZ4: cap((input, n) => lib.decompressLz4(input, n)),
            LZ4_RAW: cap((input, n) => lib.decompressLz4Raw(input, n)),
        };
        const parsers = {
            timestampFromMilliseconds: (v) => Fmt.makeTimestamp(v, 'ms'),
            timestampFromMicroseconds: (v) => Fmt.makeTimestamp(v, 'us'),
            timestampFromNanoseconds: (v) => Fmt.makeTimestamp(v, 'ns'),
        };
        return {
            format: 'parquet',
            numRows,
            columns,
            schemaRows: flattenParquetTree(tree, 0, []),
            info: [
                ['Format', 'Apache Parquet (version ' + meta.version + ')'],
                ['Rows', numRows.toLocaleString('en-US')],
                ['Columns', String(shape.columns)],
                ['Row groups', String(meta.row_groups.length)],
                ['Compression', Array.from(codecs).join(', ') || 'none'],
                ['Created by', meta.created_by || 'unknown'],
                ['Footer', Fmt.formatBytes(envelope.footerLength)],
                ['Schema depth', String(shape.depth)],
            ],
            metadata,
            groups,
            warnings: [],
            async read(start, end, columnIndexes) {
                const wanted = columnIndexes.map((i) => columns[i].name);
                const plan = Fmt.planRowGroups(rowGroupRows, start, end);
                const over = Fmt.withinDecodeBudget(plan, wanted.length);
                if (over) throw new DataError('limit', 'Row group ' + over.group + ' holds ' + over.groupRows.toLocaleString('en-US') + ' rows. Decoding it for ' + wanted.length + ' columns would pass the budget of ' + LIMITS.DECODE_CELLS.toLocaleString('en-US') + ' cells. Hide some columns and try again.');
                let rows = [];
                await guarded('Row data', () => lib.parquetRead({
                    file, metadata: meta, columns: wanted, rowStart: start, rowEnd: end, compressors, parsers, useOffsetIndex: true, geoparquet: false, utf8: false,
                    onComplete: (r) => { rows = r; },
                }));
                return rows;
            },
            destroy() { /* nothing is held beyond the file bytes */ },
        };
    }

    // ------------------------------------------------------------------ Arrow IPC and Feather

    const ARROW_TS_UNIT = ['s', 'ms', 'us', 'ns'];
    const ARROW_TIME_UNIT = ['s', 'ms', 'us', 'ns'];

    /** Reads raw 64-bit timestamps so nothing rounds to milliseconds. Falls back to the library's value. */
    function rawTimestampGetter(vector, unit) {
        const chunks = vector.data;
        const starts = [];
        let sum = 0;
        for (const c of chunks) { starts.push(sum); sum += c.length; }
        return (i) => {
            const v = vector.get(i);
            if (v === null || v === undefined) return null;
            const c = Fmt.locateGroup(starts, i);
            const data = chunks[c];
            const raw = data.values && data.values[data.offset + i - starts[c]];
            if (typeof raw === 'bigint') return Fmt.makeTimestamp(raw, unit);
            if (typeof v === 'number') return Fmt.makeTimestamp(BigInt(Math.round(v)), 'ms');
            return v;
        };
    }

    function arrowTypeDepth(type, depth) {
        if (depth > LIMITS.SCHEMA_DEPTH) throw new DataError('limit', 'The schema is nested more than ' + LIMITS.SCHEMA_DEPTH + ' levels deep, which the viewer refuses.');
        let deepest = depth;
        for (const child of type.children || []) deepest = Math.max(deepest, arrowTypeDepth(child.type, depth + 1));
        return deepest;
    }

    function arrowSchemaRows(field, depth, out) {
        out.push({ depth, name: field.name, type: String(field.type), nullable: !!field.nullable, note: '' });
        for (const child of field.type.children || []) arrowSchemaRows(child, depth + 1, out);
        return out;
    }

    function arrowColumn(lib, field, vector) {
        const T = lib.Type;
        const type = field.type;
        const hints = {};
        let get = (i) => vector.get(i);
        switch (type.typeId) {
            case T.Timestamp: {
                const unit = ARROW_TS_UNIT[type.unit] || 'ms';
                hints.utc = !!type.timezone;
                if (type.timezone) hints.tz = type.timezone;
                get = rawTimestampGetter(vector, unit);
                break;
            }
            case T.Date: hints.dateOnly = true; { const base = get; get = (i) => { const v = base(i); return typeof v === 'number' ? new Date(v) : v; }; } break;
            case T.Time: hints.timeUnit = ARROW_TIME_UNIT[type.unit] || 'ms'; break;
            case T.Duration: hints.durationUnit = ARROW_TIME_UNIT[type.unit] || 'ms'; break;
            case T.Decimal: {
                hints.decimalText = true;
                const scale = type.scale || 0;
                get = (i) => { const v = vector.get(i); return v === null || v === undefined ? null : Fmt.formatDecimal(BigInt(v.toString()), scale); };
                break;
            }
            default: break;
        }
        return { column: { name: field.name, type: String(type), nullable: !!field.nullable, hints }, get };
    }

    async function openArrow(bytes, win) {
        const lib = await loadLib(win, 'arrow.iife.js', 'UVArrowLib');
        if (bytes.length < 8) throw new DataError('truncated', 'This file is too short to be an Arrow file.');
        const table = await guarded('The Arrow data', () => lib.tableFromIPC(bytes));
        const fields = table.schema.fields;
        if (fields.length > LIMITS.COLUMNS) throw new DataError('limit', 'The file has ' + fields.length + ' columns, above the limit of ' + LIMITS.COLUMNS + '.');
        if (table.batches.length > LIMITS.ARROW_BATCHES) throw new DataError('limit', 'The file has ' + table.batches.length + ' record batches, above the limit of ' + LIMITS.ARROW_BATCHES + '.');
        if (table.numRows > LIMITS.ROWS) throw new DataError('limit', 'The file claims more rows than the viewer accepts.');
        let depth = 0;
        fields.forEach((f) => { depth = Math.max(depth, arrowTypeDepth(f.type, 1)); });
        const accessors = fields.map((f, i) => arrowColumn(lib, f, table.getChildAt(i)));
        const schemaRows = [];
        fields.forEach((f) => arrowSchemaRows(f, 0, schemaRows));
        const metadata = [];
        for (const [k, v] of table.schema.metadata || []) { if (metadata.length < 200) metadata.push([String(k), String(v).slice(0, 4000)]); }
        const isFile = bytes.length >= 6 && bytes[0] === 0x41 && bytes[1] === 0x52 && bytes[2] === 0x52 && bytes[3] === 0x4f && bytes[4] === 0x57 && bytes[5] === 0x31;
        return {
            format: 'arrow',
            numRows: table.numRows,
            columns: accessors.map((a) => a.column),
            schemaRows,
            info: [
                ['Format', isFile ? 'Arrow IPC file (also Feather version 2)' : 'Arrow IPC stream'],
                ['Rows', table.numRows.toLocaleString('en-US')],
                ['Columns', String(fields.length)],
                ['Record batches', String(table.batches.length)],
                ['Schema depth', String(depth)],
            ],
            metadata,
            groups: table.batches.slice(0, 500).map((b, i) => ({ index: i, rows: b.numRows, bytes: null, compressed: null, codecs: '' })),
            warnings: [],
            async read(start, end, columnIndexes) {
                const rows = [];
                const stop = Math.min(end, table.numRows);
                for (let r = start; r < stop; r++) rows.push(columnIndexes.map((c) => accessors[c].get(r)));
                return rows;
            },
            destroy() { /* views over the file bytes only */ },
        };
    }

    // ------------------------------------------------------------------ Avro

    function avroFields(schema) {
        if (schema.kind !== 'record') return [{ name: 'value', type: schema }];
        return schema.fields;
    }

    function avroSchemaRows(type, name, depth, out, seen) {
        const node = Avro.unwrapNullable(type);
        out.push({ depth, name, type: Avro.describe(type), nullable: Avro.isNullable(type), note: '' });
        if (depth >= 6 || seen.has(node)) return;
        const next = new Set(seen);
        if (node.kind === 'record') {
            next.add(node);
            node.fields.forEach((f) => avroSchemaRows(f.type, f.name, depth + 1, out, next));
        } else if (node.kind === 'array') avroSchemaRows(node.items, 'items', depth + 1, out, next);
        else if (node.kind === 'map') avroSchemaRows(node.values, 'values', depth + 1, out, next);
    }

    async function openAvro(bytes, win) {
        const codecs = {};
        const container = await guarded('The Avro header', async () => {
            if (Avro.readHeader(bytes).codec !== 'null') {
                const lib = await loadLib(win, 'hyparquet.iife.js', 'UVParquetLib');
                codecs.deflate = (input, max) => lib.inflateRaw(input, max);
                codecs.snappy = (input, max) => {
                    const n = Avro.snappyDeclaredLength(input);
                    if (n < 0 || n > max) throw new DataError('bomb', 'An Avro block claims ' + n + ' bytes once decompressed, above the limit. The file is refused.');
                    const out = new Uint8Array(n);
                    lib.snappyUncompress(input, out);
                    return out;
                };
            }
            return Avro.openContainer(bytes, codecs);
        });
        const fields = avroFields(container.schema);
        if (fields.length > LIMITS.COLUMNS) throw new DataError('limit', 'The file has more than ' + LIMITS.COLUMNS + ' fields.');
        const columns = fields.map((f) => {
            const t = Avro.unwrapNullable(f.type);
            const hints = Avro.columnHints(f.type);
            if (t.logical === 'timestamp-millis' || t.logical === 'timestamp-micros') hints.utc = true;
            if (t.logical === 'date') hints.dateOnly = true;
            return { name: f.name, type: Avro.describe(f.type), nullable: Avro.isNullable(f.type), hints };
        });
        const schemaRows = [];
        fields.forEach((f) => avroSchemaRows(f.type, f.name, 0, schemaRows, new Set()));
        const metadata = [];
        for (const [k, v] of container.meta) {
            if (k === 'avro.schema') continue;
            if (metadata.length < 200) metadata.push([k, new TextDecoder().decode(v).slice(0, 4000)]);
        }
        const warnings = container.truncated ? ['truncated'] : [];
        return {
            format: 'avro',
            numRows: container.rows,
            columns,
            schemaRows,
            info: [
                ['Format', 'Apache Avro object container file'],
                ['Rows', container.rows.toLocaleString('en-US')],
                ['Fields', String(fields.length)],
                ['Blocks', String(container.blocks)],
                ['Compression', container.codec],
            ],
            metadata,
            groups: [],
            warnings,
            async read(start, end, columnIndexes) {
                const rows = await guarded('Row data', async () => container.readRows(start, end));
                return rows.map((row) => columnIndexes.map((c) => row[c]));
            },
            destroy() { /* nothing held */ },
        };
    }

    /** Opens bytes as the given format ('parquet', 'arrow', 'avro', 'jsonl'). */
    function open(format, bytes, win) {
        if (format === 'jsonl') {
            if (!Jsonl) return Promise.reject(new DataError('format', 'The JSON Lines reader is not loaded. Reload the window.'));
            return Jsonl.openJsonl(bytes);
        }
        if (format === 'parquet') return openParquet(bytes, win);
        if (format === 'arrow') return openArrow(bytes, win);
        if (format === 'avro') return openAvro(bytes, win);
        return Promise.reject(new DataError('format', 'Unknown data format ' + format + '.'));
    }

    return { open, openParquet, openArrow, openAvro, loadLib, parquetColumnInfo };
});
