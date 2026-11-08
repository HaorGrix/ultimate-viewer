import type { Ctx } from '../context';
import { ExtractFault } from '../errors';
import { loadIife, loadUmd, webviewDir } from '../libs';
import { mdTable } from '../tables';
import { inflateRawSync } from 'node:zlib';
import type { Extractor } from './types';

const DEFAULT_ROWS = 20;
const CELL_CHARS = 200;

interface DataErrorLike extends Error {
    kind?: string;
}

interface Fmt {
    LIMITS: { DECODE_CELLS: number; COLUMNS: number };
    DataError: new (kind: string, message: string) => DataErrorLike;
    checkParquetEnvelope(bytes: Uint8Array): { footerLength: number };
    checkSchemaShape(schema: unknown): { columns: number; depth: number };
    checkParquetMetadata(meta: ParquetMeta, size: number): { rowGroupRows: number[]; numRows: number };
    capDecompressor(fn: (input: Uint8Array, n: number) => Uint8Array): (input: Uint8Array, n: number) => Uint8Array;
    planRowGroups(rows: number[], start: number, end: number): { groupRows: number }[];
    withinDecodeBudget(plan: { groupRows: number }[], columns: number): { group: number; groupRows: number } | null;
}

interface SchemaNode {
    element: { name: string; type?: string; converted_type?: string; repetition_type?: string; num_children?: number };
    children: SchemaNode[];
}

interface ParquetMeta {
    version: number;
    created_by?: string;
    schema: unknown;
    row_groups: { num_rows: bigint | number; columns: { meta_data?: { codec?: string } }[] }[];
    key_value_metadata?: { key: string; value?: string }[];
}

interface ParquetLib {
    parquetMetadataAsync(file: unknown, opts: Record<string, unknown>): Promise<ParquetMeta>;
    parquetSchema(meta: ParquetMeta): SchemaNode;
    parquetRead(opts: Record<string, unknown>): Promise<void>;
    snappyUncompress(input: Uint8Array, out: Uint8Array): void;
    gunzip(input: Uint8Array, out: Uint8Array): Uint8Array;
    decompressBrotli(input: Uint8Array, n: number): Uint8Array;
    decompressZstd(input: Uint8Array, out: Uint8Array): Uint8Array;
    decompressLz4(input: Uint8Array, n: number): Uint8Array;
    decompressLz4Raw(input: Uint8Array, n: number): Uint8Array;
}

interface ArrowVector {
    get(i: number): unknown;
}

interface ArrowLib {
    tableFromIPC(bytes: Uint8Array): { numRows: number; schema: { fields: { name: string; type: unknown; nullable: boolean }[]; metadata?: Map<string, string> }; batches: unknown[]; getChildAt(i: number): ArrowVector };
}

interface AvroContainer {
    schema: { kind: string; fields?: { name: string; type: unknown }[] };
    codec: string;
    rows: number;
    blocks: number;
    truncated: boolean;
    meta: Map<string, Uint8Array>;
    readRows(start: number, end: number): unknown[][];
}

interface Avro {
    readHeader(bytes: Uint8Array): { codec: string };
    openContainer(bytes: Uint8Array, codecs: Record<string, (input: Uint8Array, max: number) => Uint8Array>): AvroContainer;
    describe(type: unknown): string;
    snappyDeclaredLength(input: Uint8Array): number;
}

function plain(v: unknown): string {
    if (v === null || v === undefined) return 'null';
    if (typeof v === 'bigint') return v.toString();
    if (v instanceof Date) return Number.isNaN(v.getTime()) ? 'invalid date' : v.toISOString();
    if (v instanceof Uint8Array) return `<binary ${v.length} bytes>`;
    if (typeof v === 'object') {
        try { return JSON.stringify(v, (_k, x: unknown) => (typeof x === 'bigint' ? x.toString() : x instanceof Uint8Array ? `<binary ${x.length} bytes>` : x)); } catch { return '[object]'; }
    }
    const s = String(v);
    return s.length > CELL_CHARS ? `${s.slice(0, CELL_CHARS)}...` : s;
}

function cap(s: string): string {
    return s.length > CELL_CHARS ? `${s.slice(0, CELL_CHARS)}...` : s;
}

function window(ctx: Ctx, total: number): { from: number; to: number } {
    const from = Math.max(1, ctx.selector.rows?.[0] ?? 1);
    const to = Math.min(total, ctx.selector.rows?.[1] ?? from + DEFAULT_ROWS - 1, from + ctx.limits.maxTableRows - 1);
    return { from, to };
}

function wrap<T>(label: string, fn: () => T): T {
    try {
        return fn();
    } catch (e) {
        if (e instanceof ExtractFault) throw e;
        const m = e instanceof Error ? e.message : String(e);
        const kind = (e as DataErrorLike).kind;
        const big = (e as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE' || e instanceof RangeError;
        throw new ExtractFault(big || kind === 'limit' || kind === 'bomb' ? 'too-large' : kind === 'encrypted' ? 'password-required' : 'corrupt', `${label}: ${m.slice(0, 250)}`);
    }
}

async function wrapAsync<T>(label: string, fn: () => Promise<T>): Promise<T> {
    try {
        return await fn();
    } catch (e) {
        return wrap(label, () => { throw e; });
    }
}

function flatten(node: SchemaNode, depth: number, out: string[]): void {
    for (const c of node.children) {
        const e = c.element;
        out.push(`${'  '.repeat(depth)}${e.name}: ${e.converted_type ?? e.type ?? (e.num_children ? 'group' : '?')}${e.repetition_type === 'REQUIRED' ? '' : ' (nullable)'}`);
        if (depth < 8) flatten(c, depth + 1, out);
    }
}

async function parquet(ctx: Ctx, describeOnly: boolean): Promise<void> {
    const fmt = loadUmd<Fmt>(webviewDir(ctx.libDir), 'dataFormat.js');
    const lib = loadIife<ParquetLib>(ctx.libDir, 'hyparquet.iife.js', 'UVParquetLib');
    const bytes = ctx.bytes;
    wrap('Parquet', () => fmt.checkParquetEnvelope(bytes));
    const file = { byteLength: bytes.length, slice: (s: number, e: number): ArrayBuffer => bytes.buffer.slice(bytes.byteOffset + s, bytes.byteOffset + Math.min(e, bytes.length)) as ArrayBuffer };
    const meta = await wrapAsync('The Parquet footer', () => lib.parquetMetadataAsync(file, { geoparquet: false }));
    const shape = wrap('The Parquet schema', () => fmt.checkSchemaShape(meta.schema));
    const { rowGroupRows, numRows } = wrap('The Parquet metadata', () => fmt.checkParquetMetadata(meta, bytes.length));
    const tree = await wrapAsync('The Parquet schema', async () => lib.parquetSchema(meta));
    const names = tree.children.map((c) => c.element.name);
    ctx.meta('rows', numRows);
    ctx.meta('columns', names.length);
    ctx.meta('rowGroups', meta.row_groups.length);
    ctx.meta('createdBy', meta.created_by);
    ctx.meta('schemaDepth', shape.depth);
    ctx.structure.tables = [{ index: 0, name: 'data', rows: numRows, columns: names.length }];
    ctx.cover('schema', 'yes');
    ctx.cover('key-value metadata', 'yes');
    ctx.cover('first rows', 'yes');
    if (describeOnly) return;
    const lines: string[] = [];
    flatten(tree, 0, lines);
    ctx.sink.line('Schema:');
    for (const l of lines) ctx.sink.line(l);
    for (const kv of (meta.key_value_metadata ?? []).slice(0, 50)) ctx.sink.line(`metadata ${kv.key}: ${cap(String(kv.value ?? ''))}`);
    const { from, to } = window(ctx, numRows);
    const plan = fmt.planRowGroups(rowGroupRows, from - 1, to);
    const over = fmt.withinDecodeBudget(plan, names.length);
    if (over) throw new ExtractFault('too-large', `Row group ${over.group} is too large to decode for ${names.length} columns.`);
    const c = (f: (i: Uint8Array, n: number) => Uint8Array) => fmt.capDecompressor(f);
    const compressors = {
        SNAPPY: c((i, n) => { const o = new Uint8Array(n); lib.snappyUncompress(i, o); return o; }),
        GZIP: c((i, n) => lib.gunzip(i, new Uint8Array(n))),
        BROTLI: c((i, n) => lib.decompressBrotli(i, n)),
        ZSTD: c((i, n) => lib.decompressZstd(i, new Uint8Array(n))),
        LZ4: c((i, n) => lib.decompressLz4(i, n)),
        LZ4_RAW: c((i, n) => lib.decompressLz4Raw(i, n)),
    };
    let rows: unknown[][] = [];
    ctx.check();
    await wrapAsync('Row data', () => lib.parquetRead({ file, metadata: meta, columns: names, rowStart: from - 1, rowEnd: to, compressors, useOffsetIndex: true, geoparquet: false, utf8: false, onComplete: (r: unknown[][]) => { rows = r; } }));
    ctx.sink.line();
    ctx.sink.line(`Rows ${from}-${from + rows.length - 1} of ${numRows}:`);
    for (const l of mdTable([names, ...rows.map((r) => r.map(plain))])) if (!ctx.sink.line(l)) break;
    if (to < numRows) ctx.more(`Rows ${to + 1}-${numRows} were not returned. Use the rows selector to continue.`);
}

async function arrow(ctx: Ctx, describeOnly: boolean): Promise<void> {
    const fmt = loadUmd<Fmt>(webviewDir(ctx.libDir), 'dataFormat.js');
    const lib = loadIife<ArrowLib>(ctx.libDir, 'arrow.iife.js', 'UVArrowLib');
    if (ctx.bytes.length < 8) throw new ExtractFault('corrupt', 'The file is too short to be an Arrow file.');
    const table = await wrapAsync('The Arrow data', async () => lib.tableFromIPC(ctx.bytes));
    const fields = table.schema.fields;
    if (fields.length > fmt.LIMITS.COLUMNS) throw new ExtractFault('too-large', `The file has ${fields.length} columns, above the limit.`);
    ctx.meta('rows', table.numRows);
    ctx.meta('columns', fields.length);
    ctx.meta('recordBatches', table.batches.length);
    ctx.structure.tables = [{ index: 0, name: 'data', rows: table.numRows, columns: fields.length }];
    ctx.cover('schema', 'yes');
    ctx.cover('first rows', 'yes');
    if (describeOnly) return;
    ctx.sink.line('Schema:');
    for (const f of fields) ctx.sink.line(`${f.name}: ${String(f.type)}${f.nullable ? ' (nullable)' : ''}`);
    const { from, to } = window(ctx, table.numRows);
    const vectors = fields.map((_f, i) => table.getChildAt(i));
    const rows: string[][] = [];
    for (let r = from - 1; r < to; r++) rows.push(vectors.map((v) => plain(v.get(r))));
    ctx.sink.line();
    ctx.sink.line(`Rows ${from}-${to} of ${table.numRows}:`);
    for (const l of mdTable([fields.map((f) => f.name), ...rows])) if (!ctx.sink.line(l)) break;
    if (to < table.numRows) ctx.more(`Rows ${to + 1}-${table.numRows} were not returned. Use the rows selector to continue.`);
}

async function avro(ctx: Ctx, describeOnly: boolean): Promise<void> {
    const dir = webviewDir(ctx.libDir);
    const fmt = loadUmd<Fmt>(dir, 'dataFormat.js');
    const Avro = loadUmd<Avro>(dir, 'avroReader.js');
    const lib = loadIife<ParquetLib>(ctx.libDir, 'hyparquet.iife.js', 'UVParquetLib');
    const container = wrap('The Avro file', () => {
        const codecs: Record<string, (input: Uint8Array, max: number) => Uint8Array> = {};
        if (Avro.readHeader(ctx.bytes).codec !== 'null') {
            codecs.deflate = (input, max) => new Uint8Array(inflateRawSync(input, { maxOutputLength: max }));
            codecs.snappy = (input, max) => {
                const n = Avro.snappyDeclaredLength(input);
                if (n < 0 || n > max) throw new fmt.DataError('bomb', 'An Avro block claims too many bytes once decompressed.');
                const out = new Uint8Array(n);
                lib.snappyUncompress(input, out);
                return out;
            };
        }
        return Avro.openContainer(ctx.bytes, codecs);
    });
    const fields = container.schema.kind === 'record' ? (container.schema.fields ?? []) : [{ name: 'value', type: container.schema }];
    ctx.meta('rows', container.rows);
    ctx.meta('fields', fields.length);
    ctx.meta('blocks', container.blocks);
    ctx.meta('codec', container.codec);
    ctx.structure.tables = [{ index: 0, name: 'data', rows: container.rows, columns: fields.length }];
    if (container.truncated) ctx.warn('The Avro file is truncated; only complete blocks are counted.');
    ctx.cover('schema', 'yes');
    ctx.cover('first rows', 'yes');
    if (describeOnly) return;
    ctx.sink.line('Schema:');
    for (const f of fields) ctx.sink.line(`${f.name}: ${Avro.describe(f.type)}`);
    const { from, to } = window(ctx, container.rows);
    const rows = wrap('Row data', () => container.readRows(from - 1, to));
    ctx.sink.line();
    ctx.sink.line(`Rows ${from}-${from + rows.length - 1} of ${container.rows}:`);
    for (const l of mdTable([fields.map((f) => f.name), ...rows.map((r) => r.map(plain))])) if (!ctx.sink.line(l)) break;
    if (to < container.rows) ctx.more(`Rows ${to + 1}-${container.rows} were not returned. Use the rows selector to continue.`);
}

export const columnarExtractor: Extractor = {
    describe: (ctx) => (ctx.kind === 'parquet' ? parquet(ctx, true) : ctx.kind === 'arrow' ? arrow(ctx, true) : avro(ctx, true)),
    read: (ctx) => (ctx.kind === 'parquet' ? parquet(ctx, false) : ctx.kind === 'arrow' ? arrow(ctx, false) : avro(ctx, false)),
};
