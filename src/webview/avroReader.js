/* Avro object container reader, written for the viewer: the schema parser, a block index that reads only block
 * headers, and a record decoder with hard caps on nesting, collection sizes and decompressed block size.
 * 64-bit integers are BigInt. Pure (no DOM); decompressors are passed in. Loaded as a classic script
 * (window.UVAvro) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./dataFormat.js'));
    else root.UVAvro = factory(root.UVDataFormat);
})(typeof self !== 'undefined' ? self : this, function (Fmt) {
    'use strict';

    const { LIMITS, DataError } = Fmt;
    const MAX_DECODE_DEPTH = 64;
    const MAX_ITEMS_PER_RECORD = 2000000;
    const MAX_BLOCK_RECORDS = 5000000;
    const MAX_HEADER_ENTRIES = 1000;
    const PRIMITIVES = new Set(['null', 'boolean', 'int', 'long', 'float', 'double', 'bytes', 'string']);
    const utf8 = new TextDecoder('utf-8');

    // ------------------------------------------------------------------ schema

    /** Parses the schema JSON into nodes: { kind, name?, fields?, items?, values?, symbols?, size?, branches?, logical?, precision?, scale? }. */
    function parseSchema(json) {
        const named = new Map();
        let count = 0;
        const parse = (s, namespace, depth) => {
            if (depth > LIMITS.SCHEMA_DEPTH) throw new DataError('limit', 'The Avro schema is nested more than ' + LIMITS.SCHEMA_DEPTH + ' levels deep, which the viewer refuses.');
            if (++count > LIMITS.SCHEMA_ELEMENTS) throw new DataError('limit', 'The Avro schema has more than ' + LIMITS.SCHEMA_ELEMENTS + ' parts, which the viewer refuses.');
            if (typeof s === 'string') {
                if (PRIMITIVES.has(s)) return { kind: s };
                const full = s.includes('.') ? s : (namespace ? namespace + '.' : '') + s;
                const ref = named.get(full) || named.get(s);
                if (!ref) throw new DataError('schema', 'The Avro schema refers to an unknown type "' + s + '".');
                return ref;
            }
            if (Array.isArray(s)) {
                if (s.length > 4096) throw new DataError('limit', 'An Avro union has too many branches.');
                return { kind: 'union', branches: s.map((b) => parse(b, namespace, depth + 1)) };
            }
            if (!s || typeof s !== 'object' || typeof s.type === 'undefined') throw new DataError('schema', 'The Avro schema is not valid.');
            const logical = typeof s.logicalType === 'string' ? s.logicalType : null;
            const base = (node) => Object.assign(node, logical ? { logical, precision: s.precision, scale: s.scale } : {});
            const ns = typeof s.namespace === 'string' ? s.namespace : (typeof s.name === 'string' && s.name.includes('.') ? s.name.slice(0, s.name.lastIndexOf('.')) : namespace);
            const register = (node) => {
                const short = String(s.name).split('.').pop();
                const full = String(s.name).includes('.') ? String(s.name) : (ns ? ns + '.' : '') + short;
                node.name = short;
                node.fullName = full;
                named.set(full, node);
                if (!named.has(short)) named.set(short, node);
            };
            switch (s.type) {
                case 'record':
                case 'error': {
                    if (typeof s.name !== 'string' || !Array.isArray(s.fields)) throw new DataError('schema', 'An Avro record has no name or fields.');
                    if (s.fields.length > LIMITS.COLUMNS) throw new DataError('limit', 'An Avro record has more than ' + LIMITS.COLUMNS + ' fields.');
                    const node = { kind: 'record', fields: [], doc: s.doc };
                    register(node);
                    for (const f of s.fields) {
                        if (!f || typeof f.name !== 'string') throw new DataError('schema', 'An Avro field has no name.');
                        node.fields.push({ name: f.name, doc: f.doc, type: parse(f.type, ns, depth + 1) });
                    }
                    return base(node);
                }
                case 'enum': {
                    if (typeof s.name !== 'string' || !Array.isArray(s.symbols)) throw new DataError('schema', 'An Avro enum has no name or symbols.');
                    const node = { kind: 'enum', symbols: s.symbols.map(String) };
                    register(node);
                    return node;
                }
                case 'fixed': {
                    if (typeof s.name !== 'string' || !Number.isInteger(s.size) || s.size < 0 || s.size > 1 << 24) throw new DataError('schema', 'An Avro fixed type has an invalid size.');
                    const node = { kind: 'fixed', size: s.size };
                    register(node);
                    return base(node);
                }
                case 'array': return base({ kind: 'array', items: parse(s.items, ns, depth + 1) });
                case 'map': return base({ kind: 'map', values: parse(s.values, ns, depth + 1) });
                default: {
                    const inner = parse(s.type, namespace, depth + 1);
                    return logical ? Object.assign({}, inner, { logical, precision: s.precision, scale: s.scale }) : inner;
                }
            }
        };
        return parse(json, '', 0);
    }

    /** Human text for a node: "long (timestamp-millis)", "array<string>", "union<null, string>". */
    function describe(node, seen = new Set(), depth = 0) {
        if (depth > 8) return '...';
        const logical = node.logical ? ' (' + node.logical + (node.logical === 'decimal' ? ', ' + node.precision + ',' + (node.scale || 0) : '') + ')' : '';
        switch (node.kind) {
            case 'record': return seen.has(node) ? 'record ' + node.name : 'record ' + node.name;
            case 'enum': return 'enum ' + node.name;
            case 'fixed': return 'fixed(' + node.size + ')' + logical;
            case 'array': return 'array<' + describe(node.items, seen, depth + 1) + '>';
            case 'map': return 'map<string, ' + describe(node.values, seen, depth + 1) + '>';
            case 'union': return 'union<' + node.branches.map((b) => describe(b, seen, depth + 1)).join(', ') + '>';
            default: return node.kind + logical;
        }
    }

    /** True when null is one of the branches. */
    const isNullable = (node) => node.kind === 'null' || (node.kind === 'union' && node.branches.some((b) => b.kind === 'null'));

    /** The non-null branch of a nullable union, else the node itself. */
    function unwrapNullable(node) {
        if (node.kind !== 'union') return node;
        const rest = node.branches.filter((b) => b.kind !== 'null');
        return rest.length === 1 ? rest[0] : node;
    }

    // ------------------------------------------------------------------ binary reading

    function createReader(bytes, pos = 0) {
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const r = {
            bytes, pos,
            need(n) {
                if (n < 0 || r.pos + n > bytes.length) throw new DataError('truncated', 'The Avro data ends in the middle of a value.');
            },
            long() {
                let result = 0n;
                let shift = 0n;
                for (let i = 0; i < 10; i++) {
                    r.need(1);
                    const b = bytes[r.pos++];
                    result |= BigInt(b & 0x7f) << shift;
                    if ((b & 0x80) === 0) return (result >> 1n) ^ -(result & 1n);
                    shift += 7n;
                }
                throw new DataError('corrupt', 'An Avro integer is longer than 10 bytes.');
            },
            /** A non-negative length or count as a safe number. */
            count() {
                const v = r.long();
                if (v < 0n || v > BigInt(Number.MAX_SAFE_INTEGER)) throw new DataError('corrupt', 'An Avro length is out of range.');
                return Number(v);
            },
            int() {
                const v = r.long();
                if (v < -2147483648n || v > 2147483647n) throw new DataError('corrupt', 'An Avro int is out of range.');
                return Number(v);
            },
            take(n) { r.need(n); const out = bytes.subarray(r.pos, r.pos + n); r.pos += n; return out; },
            float() { r.need(4); const v = view.getFloat32(r.pos, true); r.pos += 4; return v; },
            double() { r.need(8); const v = view.getFloat64(r.pos, true); r.pos += 8; return v; },
            string() { return utf8.decode(r.take(r.count())); },
        };
        return r;
    }

    function decodeValue(node, r, depth, budget) {
        if (depth > MAX_DECODE_DEPTH) throw new DataError('limit', 'A record is nested more than ' + MAX_DECODE_DEPTH + ' levels deep.');
        switch (node.kind) {
            case 'null': return null;
            case 'boolean': { r.need(1); return r.bytes[r.pos++] !== 0; }
            case 'int': return r.int();
            case 'long': return r.long();
            case 'float': return r.float();
            case 'double': return r.double();
            case 'bytes': return convertBytes(node, r.take(r.count()).slice());
            case 'string': return r.string();
            case 'fixed': return convertBytes(node, r.take(node.size).slice());
            case 'enum': {
                const i = r.int();
                if (i < 0 || i >= node.symbols.length) throw new DataError('corrupt', 'An Avro enum value is out of range.');
                return node.symbols[i];
            }
            case 'union': {
                const i = r.int();
                if (i < 0 || i >= node.branches.length) throw new DataError('corrupt', 'An Avro union index is out of range.');
                return decodeValue(node.branches[i], r, depth + 1, budget);
            }
            case 'record': {
                const out = Object.create(null);
                for (const f of node.fields) out[f.name] = decodeValue(f.type, r, depth + 1, budget);
                return out;
            }
            case 'array': {
                const out = [];
                for (;;) {
                    let n = r.long();
                    if (n === 0n) break;
                    if (n < 0n) { n = -n; r.count(); }
                    if (n > BigInt(MAX_ITEMS_PER_RECORD)) throw new DataError('limit', 'An array claims ' + n + ' items, above the limit.');
                    budget.items -= Number(n);
                    if (budget.items < 0) throw new DataError('limit', 'A record holds more than ' + MAX_ITEMS_PER_RECORD + ' collection items.');
                    for (let i = 0; i < Number(n); i++) out.push(decodeValue(node.items, r, depth + 1, budget));
                }
                return out;
            }
            case 'map': {
                const out = new Map();
                for (;;) {
                    let n = r.long();
                    if (n === 0n) break;
                    if (n < 0n) { n = -n; r.count(); }
                    if (n > BigInt(MAX_ITEMS_PER_RECORD)) throw new DataError('limit', 'A map claims ' + n + ' entries, above the limit.');
                    budget.items -= Number(n);
                    if (budget.items < 0) throw new DataError('limit', 'A record holds more than ' + MAX_ITEMS_PER_RECORD + ' collection items.');
                    for (let i = 0; i < Number(n); i++) { const k = r.string(); out.set(k, decodeValue(node.values, r, depth + 1, budget)); }
                }
                return out;
            }
            default: throw new DataError('schema', 'Unsupported Avro type ' + node.kind + '.');
        }
    }

    /** decimal bytes become an exact decimal string; everything else stays bytes. */
    function convertBytes(node, bytes) {
        if (node.logical === 'decimal' && bytes.length > 0 && bytes.length <= 64) {
            let v = 0n;
            for (const b of bytes) v = (v << 8n) | BigInt(b);
            const bits = BigInt(bytes.length * 8);
            if (v >= 1n << (bits - 1n)) v -= 1n << bits;
            return Fmt.formatDecimal(v, node.scale || 0);
        }
        if (node.logical === 'uuid' && bytes.length === 16) {
            const h = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
            return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
        }
        return bytes;
    }

    /** What the schema says about the way a top-level field is shown. */
    function columnHints(type) {
        const t = unwrapNullable(type);
        const hints = {};
        switch (t.logical) {
            case 'date': hints.daysSinceEpoch = true; break;
            case 'time-millis': hints.timeUnit = 'ms'; break;
            case 'time-micros': hints.timeUnit = 'us'; break;
            case 'decimal': hints.decimalText = true; break;
            default: break;
        }
        if (t.logical === 'timestamp-millis') hints.timestampUnit = 'ms';
        if (t.logical === 'timestamp-micros') hints.timestampUnit = 'us';
        if (t.logical === 'local-timestamp-millis') { hints.timestampUnit = 'ms'; hints.utc = false; }
        if (t.logical === 'local-timestamp-micros') { hints.timestampUnit = 'us'; hints.utc = false; }
        return hints;
    }

    /** Applies date and timestamp meaning to a decoded top-level value. */
    function applyHints(value, hints) {
        if (value === null || value === undefined) return value;
        if (hints.timestampUnit && (typeof value === 'bigint' || typeof value === 'number')) return Fmt.makeTimestamp(value, hints.timestampUnit);
        if (hints.daysSinceEpoch && typeof value === 'number') return new Date(value * 86400000);
        return value;
    }

    // ------------------------------------------------------------------ container

    const MAGIC = [0x4f, 0x62, 0x6a, 0x01];

    /** Reads and validates the container header: schema, codec, metadata and sync marker. */
    function readHeader(bytes) {
        if (bytes.length < 4 || MAGIC.some((m, i) => bytes[i] !== m)) throw new DataError('magic', 'This is not an Avro file: the header does not start with Obj and the version byte 1.');
        const r = createReader(bytes, 4);
        const meta = new Map();
        try {
            for (;;) {
                let n = r.long();
                if (n === 0n) break;
                if (n < 0n) { n = -n; r.count(); }
                if (n > BigInt(MAX_HEADER_ENTRIES) || meta.size + Number(n) > MAX_HEADER_ENTRIES) throw new DataError('limit', 'The Avro header has too many metadata entries.');
                for (let i = 0; i < Number(n); i++) { const k = r.string(); meta.set(k, r.take(r.count())); }
            }
            const sync = r.take(16).slice();
            const schemaBytes = meta.get('avro.schema');
            if (!schemaBytes) throw new DataError('schema', 'The Avro header has no schema.');
            let schema;
            try { schema = parseSchema(JSON.parse(utf8.decode(schemaBytes))); } catch (e) {
                if (e instanceof DataError) throw e;
                throw new DataError('schema', 'The Avro schema is not valid JSON.');
            }
            const codecBytes = meta.get('avro.codec');
            const codec = codecBytes ? utf8.decode(codecBytes) : 'null';
            if (!['null', 'deflate', 'snappy'].includes(codec)) throw new DataError('codec', 'This Avro file is compressed with "' + codec + '", which the viewer does not support. Supported: null, deflate and snappy.');
            return { meta, sync, schema, schemaJson: utf8.decode(schemaBytes), codec, dataStart: r.pos };
        } catch (e) {
            if (e instanceof DataError && e.code === 'truncated') throw new DataError('truncated', 'The Avro header is cut short, so the file is truncated or damaged.');
            throw e;
        }
    }

    /**
     * Opens an Avro container file: header, schema and a block index (header fields only, no data is decoded).
     * `codecs` supplies { deflate(bytes, max), snappy(bytes, max) } for compressed files.
     */
    function openContainer(bytes, codecs = {}) {
        const { meta, sync, schema, schemaJson, codec, dataStart } = readHeader(bytes);
        if ((codec === 'deflate' && !codecs.deflate) || (codec === 'snappy' && !codecs.snappy)) throw new DataError('codec', 'The decompressor for "' + codec + '" is not available.');
        const r = createReader(bytes, dataStart);
        const index = { counts: [], starts: [], pos: [], sizes: [] };
        let rows = 0;
        let truncated = false;
        while (r.pos < bytes.length) {
            const blockAt = r.pos;
            let count;
            let size;
            try { count = r.count(); size = r.count(); } catch { truncated = true; r.pos = blockAt; break; }
            if (count > MAX_BLOCK_RECORDS) throw new DataError('limit', 'An Avro block claims ' + count + ' records, above the limit of ' + MAX_BLOCK_RECORDS + '.');
            if (size > LIMITS.PAGE_BYTES) throw new DataError('limit', 'An Avro block is ' + Fmt.formatBytes(size) + ', above the ' + Fmt.formatBytes(LIMITS.PAGE_BYTES) + ' block limit.');
            if (r.pos + size + 16 > bytes.length) { truncated = true; r.pos = blockAt; break; }
            const dataAt = r.pos;
            r.pos += size;
            for (let i = 0; i < 16; i++) if (bytes[r.pos + i] !== sync[i]) throw new DataError('sync', 'A block of the Avro file does not end with the sync marker, so the file is damaged.');
            r.pos += 16;
            if (index.counts.length >= LIMITS.AVRO_BLOCKS) throw new DataError('limit', 'The Avro file has more than ' + LIMITS.AVRO_BLOCKS + ' blocks, above the limit.');
            index.counts.push(count);
            index.starts.push(rows);
            index.pos.push(dataAt);
            index.sizes.push(size);
            rows += count;
            if (rows > LIMITS.ROWS) throw new DataError('limit', 'The file claims more rows than the viewer accepts.');
        }
        if (truncated && index.counts.length === 0 && bytes.length > dataStart) throw new DataError('truncated', 'The Avro file is truncated: the first data block is incomplete.');
        return { schema, schemaJson, codec, meta, rows, blocks: index.counts.length, truncated, readRows };

        /** Decoded rows [start, end) as arrays in field order. */
        function readRows(start, end) {
            // A file whose top-level type is not a record is shown as one column named "value".
            if (schema.kind !== 'record') return readRecords(start, end, (rd, b) => [decodeValue(schema, rd, 0, b)]);
            const hints = schema.fields.map((f) => columnHints(f.type));
            return readRecords(start, end, (rd, b) => schema.fields.map((f, i) => applyHints(decodeValue(f.type, rd, 1, b), hints[i])));
        }

        function readRecords(start, end, decodeRow) {
            const out = [];
            if (end <= start || index.counts.length === 0) return out;
            let b = Fmt.locateGroup(index.starts, start);
            for (; b < index.counts.length && index.starts[b] < end; b++) {
                const raw = bytes.subarray(index.pos[b], index.pos[b] + index.sizes[b]);
                const data = decompress(raw);
                const rd = createReader(data);
                const last = Math.min(end, index.starts[b] + index.counts[b]) - index.starts[b];
                for (let i = 0; i < last; i++) {
                    const row = decodeRow(rd, { items: MAX_ITEMS_PER_RECORD });
                    if (index.starts[b] + i >= start) out.push(row);
                }
            }
            return out;
        }

        function decompress(raw) {
            if (codec === 'null') return raw;
            if (codec === 'deflate') return codecs.deflate(raw, LIMITS.PAGE_BYTES);
            // snappy: the data, then a 4-byte big-endian CRC32 of the uncompressed bytes.
            if (raw.length < 4) throw new DataError('corrupt', 'A snappy block is too short.');
            const body = raw.subarray(0, raw.length - 4);
            const out = codecs.snappy(body, LIMITS.PAGE_BYTES);
            const expected = ((raw[raw.length - 4] << 24) | (raw[raw.length - 3] << 16) | (raw[raw.length - 2] << 8) | raw[raw.length - 1]) >>> 0;
            if (crc32(out) !== expected) throw new DataError('corrupt', 'A snappy block failed its checksum, so the file is damaged.');
            return out;
        }
    }

    let crcTable = null;
    function crc32(data) {
        if (!crcTable) {
            crcTable = new Uint32Array(256);
            for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0; }
        }
        let c = 0xffffffff;
        for (let i = 0; i < data.length; i++) c = crcTable[(c ^ data[i]) & 0xff] ^ (c >>> 8);
        return (c ^ 0xffffffff) >>> 0;
    }

    /** The length a snappy stream declares for its output (a varint at the start), or -1 when invalid. */
    function snappyDeclaredLength(input) {
        let result = 0;
        let shift = 0;
        for (let i = 0; i < Math.min(5, input.length); i++) {
            result += (input[i] & 0x7f) * 2 ** shift;
            if ((input[i] & 0x80) === 0) return result;
            shift += 7;
        }
        return -1;
    }

    return { readHeader, parseSchema, describe, isNullable, unwrapNullable, openContainer, columnHints, snappyDeclaredLength, crc32, createReader, decodeValue, MAX_ITEMS_PER_RECORD };
});
