// Builders for Parquet, Arrow, Feather and Avro test files, and for damaged and hostile ones.
// Used by scripts/make-samples.mjs, test/data.test.js and test/e2e/data.e2e.mjs. Writers are dev dependencies only.
import { createRequire } from 'node:module';
import { gzipSync, brotliCompressSync, deflateRawSync, deflateRaw } from 'node:zlib';
import { Buffer } from 'node:buffer';
import * as A from 'apache-arrow';
import { parquetWriteBuffer } from 'hyparquet-writer';

const require = createRequire(import.meta.url);
const avro = require('avsc');

export const BIG_INT = 9007199254740993n; // 2^53 + 1: a double cannot hold it
const WORDS = ['alpha', 'beta', 'বাংলা', 'delta', 'café', 'long ' + 'x'.repeat(400)];

// ------------------------------------------------------------------ Parquet

const SCHEMA = [
    { name: 'root', num_children: 11 },
    { name: 'id', type: 'INT64', repetition_type: 'REQUIRED' },
    { name: 'name', type: 'BYTE_ARRAY', converted_type: 'UTF8', repetition_type: 'REQUIRED' },
    { name: 'score', type: 'DOUBLE', repetition_type: 'OPTIONAL' },
    { name: 'active', type: 'BOOLEAN', repetition_type: 'OPTIONAL' },
    { name: 'note', type: 'BYTE_ARRAY', converted_type: 'UTF8', repetition_type: 'OPTIONAL' },
    { name: 'created', type: 'INT64', converted_type: 'TIMESTAMP_MILLIS', repetition_type: 'OPTIONAL' },
    { name: 'day', type: 'INT32', converted_type: 'DATE', repetition_type: 'OPTIONAL' },
    { name: 'price', type: 'FIXED_LEN_BYTE_ARRAY', type_length: 8, converted_type: 'DECIMAL', scale: 2, precision: 18, repetition_type: 'OPTIONAL' },
    { name: 'blob', type: 'BYTE_ARRAY', repetition_type: 'OPTIONAL' },
    { name: 'tags', converted_type: 'LIST', num_children: 1, repetition_type: 'OPTIONAL' },
    { name: 'list', num_children: 1, repetition_type: 'REPEATED' },
    { name: 'element', type: 'BYTE_ARRAY', converted_type: 'UTF8', repetition_type: 'OPTIONAL' },
    { name: 'person', num_children: 2, repetition_type: 'OPTIONAL' },
    { name: 'pname', type: 'BYTE_ARRAY', converted_type: 'UTF8', repetition_type: 'OPTIONAL' },
    { name: 'age', type: 'INT32', repetition_type: 'OPTIONAL' },
];

/** Row i (0-based) of the sample table, the same for every format so tests compare like with like. */
export function sampleRow(i) {
    return {
        id: i === 0 ? BIG_INT : BigInt(i + 1),
        name: WORDS[i % WORDS.length] + (i % WORDS.length === 5 ? '' : ' ' + (i + 1)),
        score: i === 1 ? NaN : i % 4 === 0 ? null : i * 1.5,
        active: i % 5 === 0 ? null : i % 2 === 0,
        note: i % 3 === 0 ? null : 'note ' + i,
        created: 1700000000123 + i * 1000,
        day: 19000 + i,
        price: BigInt(12345 + i),
        blob: i % 7 === 0 ? null : Uint8Array.from([i & 255, 1, 2, 3, 255]),
        tags: i % 6 === 0 ? null : ['t' + i, 'u' + i],
        person: i % 8 === 0 ? null : { pname: 'Person ' + i, age: i },
    };
}

export function parquetBytes(rows = 50, options = {}) {
    const columnData = [
        { name: 'id', data: Array.from({ length: rows }, (_, i) => sampleRow(i).id) },
        { name: 'name', data: Array.from({ length: rows }, (_, i) => sampleRow(i).name) },
        { name: 'score', data: Array.from({ length: rows }, (_, i) => sampleRow(i).score) },
        { name: 'active', data: Array.from({ length: rows }, (_, i) => sampleRow(i).active) },
        { name: 'note', data: Array.from({ length: rows }, (_, i) => sampleRow(i).note) },
        { name: 'created', data: Array.from({ length: rows }, (_, i) => sampleRow(i).created) },
        { name: 'day', data: Array.from({ length: rows }, (_, i) => sampleRow(i).day) },
        { name: 'price', data: Array.from({ length: rows }, (_, i) => sampleRow(i).price) },
        { name: 'blob', data: Array.from({ length: rows }, (_, i) => sampleRow(i).blob) },
        { name: 'tags', data: Array.from({ length: rows }, (_, i) => sampleRow(i).tags) },
        { name: 'person', data: Array.from({ length: rows }, (_, i) => sampleRow(i).person) },
    ];
    return new Uint8Array(parquetWriteBuffer({
        schema: SCHEMA, columnData, rowGroupSize: options.rowGroupSize || 20,
        codec: options.codec, compressors: options.compressors,
        kvMetadata: [{ key: 'producer', value: 'ultimate-viewer tests' }],
    }));
}

/** Node compressors for writing GZIP, BROTLI and ZSTD test files (Parquet reading is what is under test). */
export async function nodeCompressors() {
    const zlib = await import('node:zlib');
    const out = { GZIP: (input) => new Uint8Array(gzipSync(input)), BROTLI: (input) => new Uint8Array(brotliCompressSync(input)) };
    if (typeof zlib.zstdCompressSync === 'function') out.ZSTD = (input) => new Uint8Array(zlib.zstdCompressSync(input));
    return out;
}

/** A large two-column file: one million rows by default, in 100,000-row groups. Built column by column, so it stays small. */
export function bigParquetBytes(rows = 1000000) {
    const id = new BigInt64Array(rows);
    const value = new Float64Array(rows);
    for (let i = 0; i < rows; i++) { id[i] = BigInt(i) * 3n; value[i] = i / 4; }
    return new Uint8Array(parquetWriteBuffer({
        columnData: [{ name: 'id', data: id, type: 'INT64' }, { name: 'value', data: value, type: 'DOUBLE' }],
        rowGroupSize: 100000, statistics: false,
    }));
}

// ------------------------------------------------------------------ Arrow and Feather

export function arrowTable(rows = 50) {
    const R = Array.from({ length: rows }, (_, i) => sampleRow(i));
    const vec = (type, values) => A.vectorFromArray(values, type);
    const tz = 'Asia/Dhaka';
    return new A.Table({
        id: vec(new A.Int64(), R.map((r) => r.id)),
        name: vec(new A.Utf8(), R.map((r) => r.name)),
        score: vec(new A.Float64(), R.map((r) => r.score)),
        active: vec(new A.Bool(), R.map((r) => r.active)),
        note: vec(new A.Utf8(), R.map((r) => r.note)),
        created: vec(new A.TimestampMillisecond(tz), R.map((r) => r.created)),
        day: vec(new A.DateDay(), R.map((r) => new Date(r.day * 86400000))),
        price: vec(new A.Decimal(2, 18, 128), R.map((r) => Uint32Array.from([Number(r.price), 0, 0, 0]))),
        blob: vec(new A.Binary(), R.map((r) => r.blob)),
        tags: vec(new A.List(new A.Field('item', new A.Utf8())), R.map((r) => r.tags)),
        person: vec(new A.Struct([new A.Field('pname', new A.Utf8()), new A.Field('age', new A.Int32())]), R.map((r) => r.person)),
    });
}

/** kind: 'file' (Arrow IPC file and Feather v2) or 'stream'. */
export function arrowBytes(kind = 'file', rows = 50) {
    return A.tableToIPC(arrowTable(rows), kind);
}

export function bigArrowBytes(rows = 1000000) {
    const id = new BigInt64Array(rows);
    const value = new Float64Array(rows);
    for (let i = 0; i < rows; i++) { id[i] = BigInt(i) * 3n; value[i] = i / 4; }
    return A.tableToIPC(A.tableFromArrays({ id, value }), 'file');
}

// ------------------------------------------------------------------ Avro

const AVRO_SCHEMA = {
    type: 'record', name: 'Row', fields: [
        { name: 'id', type: 'long' },
        { name: 'name', type: 'string' },
        { name: 'score', type: ['null', 'double'] },
        { name: 'active', type: ['null', 'boolean'] },
        { name: 'note', type: ['null', 'string'] },
        { name: 'created', type: { type: 'long', logicalType: 'timestamp-millis' } },
        { name: 'day', type: { type: 'int', logicalType: 'date' } },
        { name: 'price', type: { type: 'bytes', logicalType: 'decimal', precision: 18, scale: 2 } },
        { name: 'blob', type: ['null', 'bytes'] },
        { name: 'tags', type: ['null', { type: 'array', items: 'string' }] },
        { name: 'person', type: ['null', { type: 'record', name: 'Person', fields: [{ name: 'pname', type: 'string' }, { name: 'age', type: 'int' }] }] },
        { name: 'props', type: { type: 'map', values: 'int' } },
        { name: 'kind', type: { type: 'enum', name: 'Kind', symbols: ['A', 'B', 'C'] } },
    ],
};

/** avsc reads and writes long as a double by default. This type keeps all 64 bits as a BigInt. */
export const BIGINT_LONG = avro.types.LongType.__with({
    fromBuffer: (buf) => buf.readBigInt64LE(0),
    toBuffer: (n) => { const b = Buffer.alloc(8); b.writeBigInt64LE(BigInt(n)); return b; },
    fromJSON: (n) => BigInt(n),
    toJSON: (n) => Number(n),
    isValid: (n) => typeof n === 'bigint' || Number.isInteger(n),
    compare: (a, b) => (a < b ? -1 : a > b ? 1 : 0),
});

const decimalBytes = (n) => { const b = Buffer.alloc(8); b.writeBigInt64BE(n); return b; };

/** Snappy as Avro stores it: the data, then a big-endian CRC32 of the uncompressed bytes. Literal-only, which is valid snappy. */
function avroSnappy(buf, callback) {
    const chunks = [];
    let n = buf.length;
    const header = [];
    do { header.push((n & 0x7f) | (n > 0x7f ? 0x80 : 0)); n = Math.floor(n / 128); } while (n > 0);
    chunks.push(Buffer.from(header));
    for (let at = 0; at < buf.length; at += 60) {
        const piece = buf.subarray(at, Math.min(buf.length, at + 60));
        chunks.push(Buffer.from([(piece.length - 1) << 2]), piece);
    }
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(buf));
    callback(null, Buffer.concat([...chunks, crc]));
}

function crc32(data) {
    let c = 0xffffffff;
    for (const byte of data) {
        c ^= byte;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    return (c ^ 0xffffffff) >>> 0;
}

/** Zigzag varint, the Avro long encoding. */
const avroLong = (n) => Buffer.from(zigzag(n));

/**
 * An Avro container file. Records are encoded by avsc, the container (header, blocks, codecs) is written here so the
 * schema keeps its logical types and 64-bit integers stay exact. codec: 'null', 'deflate' or 'snappy'.
 */
export async function avroBytes(codec = 'null', rows = 50, options = {}) {
    const type = avro.Type.forSchema(AVRO_SCHEMA, { typeHook: (s) => (s && s.type === 'long' ? BIGINT_LONG : undefined) });
    const sync = Buffer.alloc(16, 0xab);
    const schema = Buffer.from(JSON.stringify(AVRO_SCHEMA));
    const meta = Buffer.concat([avroLong(2), avroLong(10), Buffer.from('avro.codec'), avroLong(codec.length), Buffer.from(codec), avroLong(11), Buffer.from('avro.schema'), avroLong(schema.length), schema, avroLong(0)]);
    const compress = (buf) => new Promise((resolve, reject) => {
        if (codec === 'null') resolve(buf);
        else if (codec === 'deflate') deflateRaw(buf, (e, out) => (e ? reject(e) : resolve(out)));
        else avroSnappy(buf, (e, out) => (e ? reject(e) : resolve(out)));
    });
    const parts = [Buffer.from('Obj\x01'), meta, sync];
    const perBlock = options.blockRows || 8;
    for (let at = 0; at < rows; at += perBlock) {
        const count = Math.min(perBlock, rows - at);
        const records = [];
        for (let i = at; i < at + count; i++) {
            const r = sampleRow(i);
            records.push(type.toBuffer({
                id: r.id, name: r.name, score: r.score, active: r.active, note: r.note,
                created: BigInt(r.created), day: r.day, price: decimalBytes(r.price), blob: r.blob === null ? null : Buffer.from(r.blob),
                tags: r.tags, person: r.person,
                props: { one: 1, two: 2 }, kind: ['A', 'B', 'C'][i % 3],
            }));
        }
        const body = await compress(Buffer.concat(records));
        parts.push(avroLong(count), avroLong(body.length), body, sync);
    }
    return new Uint8Array(Buffer.concat(parts));
}

// ------------------------------------------------------------------ damaged and hostile files

/** A minimal Thrift compact-protocol writer, enough to forge Parquet metadata and page headers. */
const T = { i32: 5, i64: 6, bin: 8, list: 9, struct: 12 };
const varint = (n) => { n = BigInt(n); const out = []; while (n > 0x7fn) { out.push(Number(n & 0x7fn) | 0x80); n >>= 7n; } out.push(Number(n)); return out; };
const zigzag = (n) => varint(BigInt.asUintN(64, (BigInt(n) << 1n) ^ (BigInt(n) >> 63n)));
function struct(fields) {
    const out = [];
    let last = 0;
    for (const [id, type, value] of fields) {
        out.push(((id - last) << 4) | type);
        last = id;
        if (type === T.i32 || type === T.i64) out.push(...zigzag(value));
        else if (type === T.bin) { const b = Buffer.from(value); out.push(...varint(b.length), ...b); } else if (type === T.list) {
            const [elemType, items] = value;
            if (items.length < 15) out.push((items.length << 4) | elemType); else out.push(0xf0 | elemType, ...varint(items.length));
            for (const item of items) out.push(...(elemType === T.struct ? item : elemType === T.i32 ? zigzag(item) : varint(item.length).concat([...Buffer.from(item)])));
        } else if (type === T.struct) out.push(...value);
    }
    out.push(0);
    return out;
}

function forgeParquet({ schemaElements, numRows, rowGroups, pages = Buffer.alloc(0) }) {
    const meta = struct([
        [1, T.i32, 1],
        [2, T.list, [T.struct, schemaElements]],
        [3, T.i64, numRows],
        [4, T.list, [T.struct, rowGroups]],
    ]);
    const footer = Buffer.from(meta);
    const len = Buffer.alloc(4);
    len.writeUInt32LE(footer.length);
    return new Uint8Array(Buffer.concat([Buffer.from('PAR1'), pages, footer, len, Buffer.from('PAR1')]));
}

const schemaElement = (name, extra = []) => struct([...extra.filter(([id]) => id < 4), [4, T.bin, name], ...extra.filter(([id]) => id >= 4)]);
const leafSchema = (name) => schemaElement(name, [[1, T.i32, 2], [3, T.i32, 1]]); // INT64, OPTIONAL... type id 2 = INT64
const rootSchema = (children) => schemaElement('root', [[5, T.i32, children]]);

/** A column chunk descriptor for the forged files. */
function chunk({ offset, size, codecId = 0, values = 1, uncompressed = 1 }) {
    const meta = struct([
        [1, T.i32, 2], [2, T.list, [T.i32, [0]]], [3, T.list, [T.bin, ['c']]], [4, T.i32, codecId], [5, T.i64, values],
        [6, T.i64, uncompressed], [7, T.i64, size], [9, T.i64, offset],
    ]);
    return struct([[2, T.i64, offset], [3, T.struct, meta]]);
}

export const hostile = {
    /** The footer says there are ten trillion rows in a file of a few hundred bytes. */
    parquetBillions: () => forgeParquet({ schemaElements: [rootSchema(1), leafSchema('c')], numRows: 10000000000000, rowGroups: [struct([[1, T.list, [T.struct, [chunk({ offset: 4, size: 8 })]]], [2, T.i64, 8], [3, T.i64, 10000000000000]])] }),
    /** The root says it has a billion children. */
    parquetBillionColumns: () => forgeParquet({ schemaElements: [rootSchema(1000000000), leafSchema('c')], numRows: 1, rowGroups: [] }),
    /** A schema nested 200 levels deep. */
    parquetDeepSchema: () => {
        const elements = [rootSchema(1)];
        for (let i = 0; i < 200; i++) elements.push(schemaElement('g' + i, [[5, T.i32, 1], [3, T.i32, 1]]));
        elements.push(leafSchema('leaf'));
        return forgeParquet({ schemaElements: elements, numRows: 1, rowGroups: [] });
    },
    /** A column chunk that starts past the end of the file. */
    parquetBadRange: () => forgeParquet({ schemaElements: [rootSchema(1), leafSchema('c')], numRows: 1, rowGroups: [struct([[1, T.list, [T.struct, [chunk({ offset: 5000000, size: 400 })]]], [2, T.i64, 8], [3, T.i64, 1]])] }),
    /** A Snappy page whose header claims 2 GiB once decompressed. */
    parquetBomb: () => {
        const body = Buffer.from([0x80, 0x80, 0x80, 0x80, 0x08, 0x00]);
        const dataPageHeader = struct([[1, T.i32, 1], [2, T.i32, 0], [3, T.i32, 3], [4, T.i32, 3]]);
        const page = Buffer.from(struct([[1, T.i32, 0], [2, T.i32, 2147483647], [3, T.i32, body.length], [5, T.struct, dataPageHeader]]));
        const pages = Buffer.concat([page, body]);
        return forgeParquet({ schemaElements: [rootSchema(1), leafSchema('c')], numRows: 1, pages, rowGroups: [struct([[1, T.list, [T.struct, [chunk({ offset: 4, size: pages.length, codecId: 1, uncompressed: 2147483647 })]]], [2, T.i64, 8], [3, T.i64, 1]])] });
    },
    parquetBadMagic: () => { const b = parquetBytes(5); b[0] = 0x58; return b; },
    parquetTruncated: () => { const b = parquetBytes(50); return b.slice(0, Math.floor(b.length / 2)); },
    arrowBadMagic: () => { const b = new Uint8Array(arrowBytes('file', 5)); b.set(Buffer.from('XXXXXX')); return b; },
    arrowTruncated: () => { const b = arrowBytes('file', 50); return b.slice(0, Math.floor(b.length / 2)); },
    arrowJunk: () => new Uint8Array([0x41, 0x52, 0x52, 0x4f, 0x57, 0x31, 0, 0, ...Array.from({ length: 200 }, (_, i) => (i * 37) & 255)]),
    avroBadMagic: async () => { const b = await avroBytes('null', 5); b[0] = 0x58; return b; },
    avroTruncated: async () => { const b = await avroBytes('null', 200); return b.slice(0, Math.floor(b.length * 0.6)); },
    /** A deflate block that expands to 100 MB of zeros from about 100 KB of data. */
    avroDeflateBomb: () => {
        const schema = Buffer.from(JSON.stringify({ type: 'record', name: 'R', fields: [{ name: 'a', type: 'string' }] }));
        const sync = Buffer.alloc(16, 7);
        const long = (n) => Buffer.from(zigzag(n));
        const meta = Buffer.concat([long(2), long(10), Buffer.from('avro.codec'), long(7), Buffer.from('deflate'), long(11), Buffer.from('avro.schema'), long(schema.length), schema, long(0)]);
        const data = deflateRawSync(Buffer.alloc(100 * 1024 * 1024));
        return new Uint8Array(Buffer.concat([Buffer.from('Obj\x01'), meta, sync, long(1), long(data.length), data, sync]));
    },
    /** A record that holds an array claiming 2^50 items (each takes no bytes). */
    avroHugeArray: () => {
        const schema = Buffer.from(JSON.stringify({ type: 'record', name: 'R', fields: [{ name: 'a', type: { type: 'array', items: 'null' } }] }));
        const sync = Buffer.alloc(16, 9);
        const long = (n) => Buffer.from(zigzag(n));
        const meta = Buffer.concat([long(1), long(11), Buffer.from('avro.schema'), long(schema.length), schema, long(0)]);
        const record = Buffer.concat([long(2n ** 50n), long(0)]);
        return new Uint8Array(Buffer.concat([Buffer.from('Obj\x01'), meta, sync, long(1), long(record.length), record, sync]));
    },
    /** A schema whose types nest 300 levels deep. */
    avroDeepSchema: () => {
        let type = 'int';
        for (let i = 0; i < 300; i++) type = { type: 'array', items: type };
        const schema = Buffer.from(JSON.stringify({ type: 'record', name: 'R', fields: [{ name: 'a', type }] }));
        const sync = Buffer.alloc(16, 5);
        const long = (n) => Buffer.from(zigzag(n));
        const meta = Buffer.concat([long(1), long(11), Buffer.from('avro.schema'), long(schema.length), schema, long(0)]);
        return new Uint8Array(Buffer.concat([Buffer.from('Obj\x01'), meta, sync]));
    },
};
