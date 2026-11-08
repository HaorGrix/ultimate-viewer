// Builds the SQLite sample and test databases with the vendored sql.js (the same engine the viewer uses).
// Used by scripts/make-samples.mjs, the unit tests and the browser tests.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const libs = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'webview', 'libs');
let sqlPromise = null;

/** The sql.js module, loaded once from the vendored browser build and its .wasm file. */
export function loadSql() {
    if (!sqlPromise) {
        const init = require(join(libs, 'sql-wasm-browser.js'));
        sqlPromise = init({ wasmBinary: readFileSync(join(libs, 'sqljs', 'sql-wasm-browser.wasm')) });
    }
    return sqlPromise;
}

/** A 1x1 PNG, stored as a BLOB so the viewer's image detection has something to find. */
export const TINY_PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));

/** Deterministic bytes (a linear congruential generator), so damaged samples are the same on every run. */
export function pseudoRandomBytes(length, seed = 7) {
    const out = new Uint8Array(length);
    let x = seed;
    for (let i = 0; i < length; i++) {
        x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
        out[i] = x >>> 24;
    }
    return out;
}

function insertAll(db, sql, rows) {
    const stmt = db.prepare(sql);
    try {
        db.run('BEGIN');
        for (const row of rows) {
            stmt.run(row);
        }
        db.run('COMMIT');
    } finally {
        stmt.free();
    }
}

/**
 * A database with every kind of value the viewer shows: tables with keys, a foreign key, an index, a view, NULLs,
 * Bengali and markup text, a very long text, a PNG and random BLOBs, 64-bit integers, and a table whose name has a quote.
 * @param {{ customers?: number, orders?: number }} [sizes]
 */
export function sampleDatabase(SQL, sizes = {}) {
    const customers = sizes.customers ?? 250;
    const orders = sizes.orders ?? 1200;
    const db = new SQL.Database();
    try {
        db.run(`CREATE TABLE customers (
            id INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            email TEXT,
            notes TEXT
        )`);
        db.run(`CREATE TABLE orders (
            id INTEGER PRIMARY KEY,
            customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
            total REAL,
            placed TEXT
        )`);
        db.run('CREATE INDEX idx_orders_customer ON orders(customer_id)');
        db.run('CREATE TABLE files (id INTEGER PRIMARY KEY, name TEXT, data BLOB)');
        db.run('CREATE TABLE nums (n INTEGER, label TEXT)');
        db.run('CREATE TABLE "odd ""name"" table" (a, b)');
        db.run('CREATE VIEW big_orders AS SELECT o.id, c.name, o.total FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.total > 500');

        const names = ['Ada Lovelace', 'Grace Hopper', 'Alan Turing', 'Katherine Johnson', 'Linus Torvalds', 'Margaret Hamilton'];
        const rows = [];
        for (let i = 1; i <= customers; i++) {
            let name = `${names[i % names.length]} ${i}`;
            let email = `user${i}@example.com`;
            let notes = i % 5 === 0 ? null : `Customer number ${i}`;
            if (i === 1) { name = 'Tricky, "quoted"\nname'; }
            if (i === 2) { name = '=SUM(A1:A9)'; }
            if (i === 3) { name = '<script>alert(1)</script>'; email = null; }
            if (i === 4) { name = 'রহিম উদ্দিন'; }
            if (i === 5) { notes = 'x'.repeat(50000); }
            rows.push([i, name, email, notes]);
        }
        insertAll(db, 'INSERT INTO customers VALUES (?, ?, ?, ?)', rows);
        const orderRows = [];
        for (let i = 1; i <= orders; i++) orderRows.push([i, 1 + (i % customers), Math.round(((i * 37) % 1000) * 100) / 100, `2026-${String(1 + (i % 12)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}`]);
        insertAll(db, 'INSERT INTO orders VALUES (?, ?, ?, ?)', orderRows);
        insertAll(db, 'INSERT INTO files VALUES (?, ?, ?)', [
            [1, 'pixel.png', TINY_PNG],
            [2, 'random.bin', pseudoRandomBytes(300)],
            [3, 'missing.bin', null],
        ]);
        insertAll(db, 'INSERT INTO nums VALUES (?, ?)', [[9223372036854775807n, 'int64 max'], [-5, 'negative'], [0, 'zero']]);
        insertAll(db, 'INSERT INTO "odd ""name"" table" VALUES (?, ?)', [[1, 'a'], [2, 'b']]);
        return db.export();
    } finally {
        db.close();
    }
}

/**
 * A hostile database: thousands of tables, and a view that never finishes (a recursive query that counts forever).
 * The sidebar must stay usable and the view must be stopped by the time limit.
 */
export function hostileDatabase(SQL, tables = 3000) {
    const db = new SQL.Database();
    try {
        db.run('BEGIN');
        for (let i = 0; i < tables; i++) db.run(`CREATE TABLE t${String(i).padStart(5, '0')} (a, b)`);
        db.run('CREATE VIEW forever AS WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c) SELECT count(*) AS n FROM c');
        db.run('COMMIT');
        return db.export();
    } finally {
        db.close();
    }
}

/**
 * Damaged files: no header at all, a valid 100-byte header followed by garbage, a real database cut in half (SQLite
 * refuses it as malformed), a bare header, and a real database whose first page is intact but every later page is noise
 * (it opens, and each table read reports the damage).
 */
export function damagedDatabases(valid) {
    const garbageAfterHeader = new Uint8Array(100 + 8192);
    garbageAfterHeader.set(valid.subarray(0, 100), 0);
    garbageAfterHeader.set(pseudoRandomBytes(8192, 11), 100);
    const noisyPages = valid.slice();
    noisyPages.set(pseudoRandomBytes(valid.length - 4096, 5), 4096);
    return {
        'damaged-pages.sqlite': noisyPages,
        'corrupt.db': pseudoRandomBytes(4096, 3),
        'garbage-after-header.sqlite': garbageAfterHeader,
        'truncated.sqlite': valid.slice(0, Math.floor(valid.length / 2)),
        'header-only.db': valid.slice(0, 100),
    };
}
