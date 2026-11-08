import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Ctx } from '../context';
import { ExtractFault } from '../errors';
import { loadUmd } from '../libs';
import { mdTable } from '../tables';
import type { TableInfo } from '../types';
import type { Extractor } from './types';

type SqlValue = string | number | Uint8Array | null;

interface SqlDatabase {
    exec(sql: string, params?: SqlValue[]): { columns: string[]; values: SqlValue[][] }[];
    close(): void;
}

interface SqlJs {
    Database: new (data: Uint8Array) => SqlDatabase;
}

type InitSqlJs = (config: { wasmBinary: Buffer }) => Promise<SqlJs>;

const SAMPLE_ROWS = 10;
const CELL_CHARS = 300;
const COUNT_CAP = 1_000_000;
const MAX_TABLES = 500;

let sqlPromise: Promise<SqlJs> | undefined;

function loadSql(libDir: string): Promise<SqlJs> {
    if (!sqlPromise) {
        const mod = loadUmd<InitSqlJs | { default: InitSqlJs }>(libDir, 'sql-wasm-browser.js');
        const fn: InitSqlJs = typeof mod === 'function' ? mod : mod.default;
        sqlPromise = fn({ wasmBinary: readFileSync(join(libDir, 'sqljs', 'sql-wasm-browser.wasm')) });
        sqlPromise.catch(() => { sqlPromise = undefined; });
    }
    return sqlPromise;
}

function quote(name: string): string {
    if (name.includes('\0')) throw new ExtractFault('corrupt', 'A table name contains a NUL character.');
    return `"${name.replace(/"/g, '""')}"`;
}

function cell(v: SqlValue): string {
    if (v === null) return 'NULL';
    if (v instanceof Uint8Array) return `<blob ${v.length} bytes>`;
    const s = String(v);
    return s.length > CELL_CHARS ? `${s.slice(0, CELL_CHARS)}...` : s;
}

function open(ctx: Ctx, SQL: SqlJs): SqlDatabase {
    if (ctx.bytes.length < 100) throw new ExtractFault('corrupt', 'The file is too short to be a SQLite database.');
    try {
        const db = new SQL.Database(ctx.bytes);
        db.exec('PRAGMA query_only = ON');
        db.exec('SELECT count(*) FROM sqlite_master');
        return db;
    } catch (e) {
        const m = e instanceof Error ? e.message : String(e);
        if (/encrypted|not a database/i.test(m)) throw new ExtractFault('corrupt', 'The file is not a readable SQLite database (it may be encrypted or damaged).');
        throw new ExtractFault('corrupt', `The database could not be opened: ${m.slice(0, 200)}`);
    }
}

interface Schema {
    tables: { name: string; sql: string }[];
    others: { type: string; name: string; sql: string }[];
}

function readSchema(db: SqlDatabase): Schema {
    const res = db.exec("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name LIMIT 5000");
    const schema: Schema = { tables: [], others: [] };
    for (const row of res[0]?.values ?? []) {
        const [type, name, sql] = [String(row[0]), String(row[1]), row[2] === null ? '' : String(row[2])];
        if (type === 'table' && !/^\s*CREATE\s+VIRTUAL/i.test(sql)) schema.tables.push({ name, sql });
        else schema.others.push({ type, name, sql });
    }
    return schema;
}

function countRows(db: SqlDatabase, table: string): number {
    const r = db.exec(`SELECT count(*) FROM (SELECT 1 FROM ${quote(table)} LIMIT ${COUNT_CAP + 1})`);
    return Number(r[0]?.values[0]?.[0] ?? 0);
}

function columnsOf(db: SqlDatabase, table: string): string[] {
    const r = db.exec('SELECT name FROM pragma_table_info(?)', [table]);
    return (r[0]?.values ?? []).map((v) => String(v[0]));
}

function infoFor(ctx: Ctx, db: SqlDatabase, schema: Schema): TableInfo[] {
    const infos: TableInfo[] = [];
    if (schema.tables.length > MAX_TABLES) ctx.more(`The database has ${schema.tables.length} tables; only the first ${MAX_TABLES} are described.`);
    for (const t of schema.tables.slice(0, MAX_TABLES)) {
        ctx.check();
        infos.push({ index: infos.length, name: t.name, rows: countRows(db, t.name), columns: columnsOf(db, t.name).length });
    }
    ctx.structure.tables = infos;
    ctx.meta('tables', infos.length);
    ctx.meta('otherObjects', schema.others.length);
    const pragma = db.exec('PRAGMA page_size');
    ctx.meta('pageSize', Number(pragma[0]?.values[0]?.[0] ?? 0));
    return infos;
}

async function run(ctx: Ctx, describeOnly: boolean): Promise<void> {
    const SQL = await loadSql(ctx.libDir);
    const db = open(ctx, SQL);
    try {
        const schema = readSchema(db);
        const infos = infoFor(ctx, db, schema);
        if (infos.some((i) => i.rows > COUNT_CAP)) ctx.more(`Row counts above ${COUNT_CAP} are shown as ${COUNT_CAP + 1}.`);
        ctx.cover('schema', 'yes');
        ctx.cover('sample rows', 'yes');
        ctx.cover('views and triggers (definitions only)', 'yes');
        ctx.cover('statements stored in the file', 'no');
        if (describeOnly) return;
        const sel = ctx.selector;
        const pick = sel.table !== undefined ? [schema.tables[sel.table]].filter(Boolean) : schema.tables.slice(0, MAX_TABLES);
        if (sel.table !== undefined && pick.length === 0) throw new ExtractFault('invalid-argument', `The database has ${schema.tables.length} table(s); table ${sel.table} does not exist.`);
        if (sel.table === undefined) {
            ctx.sink.line('Schema:');
            for (const t of schema.tables.slice(0, MAX_TABLES)) ctx.sink.line(`${t.sql};`);
            for (const o of schema.others) ctx.sink.line(`-- ${o.type} ${o.name} (definition, never executed)\n${o.sql};`);
            ctx.sink.line();
        }
        const from = Math.max(1, sel.rows?.[0] ?? 1);
        const to = Math.min(sel.rows?.[1] ?? from + SAMPLE_ROWS - 1, from + ctx.limits.maxTableRows - 1);
        for (const t of pick) {
            if (ctx.sink.full) break;
            ctx.check();
            const info = infos.find((i) => i.name === t.name) ?? { index: -1, name: t.name, rows: countRows(db, t.name), columns: columnsOf(db, t.name).length };
            const res = db.exec(`SELECT * FROM ${quote(t.name)} LIMIT ${Math.max(1, to - from + 1)} OFFSET ${from - 1}`);
            const cols = res[0]?.columns ?? columnsOf(db, t.name);
            const rows = (res[0]?.values ?? []).map((r) => r.map(cell));
            ctx.sink.line(`## Table ${t.name} (${info.rows} row(s), ${info.columns} column(s)); rows ${from}-${from + Math.max(0, rows.length - 1)}`);
            for (const l of mdTable([cols, ...rows])) if (!ctx.sink.line(l)) break;
            ctx.sink.line();
        }
    } finally {
        db.close();
    }
}

export const sqliteExtractor: Extractor = {
    describe: (ctx) => run(ctx, true),
    read: (ctx) => run(ctx, false),
};
