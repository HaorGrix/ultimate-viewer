/* SQLite viewer: the database worker. The page builds a Blob from sql-wasm-browser.js, sqliteCore.js and this file,
 * so the worker needs no network, no importScripts and no eval (the CSP allows blob workers and WebAssembly only).
 * Everything runs here, off the page thread, so a hostile query (WITH RECURSIVE that never ends) can be stopped by
 * terminating the worker. The database lives in memory only and is opened read-only: PRAGMA query_only=ON, and every
 * user statement passes UVSqliteCore.classifyStatement again here.
 * Requests: { id, op, payload }. Answers: { id, ok: true, result } or { id, ok: false, error }. */
(function () {
    'use strict';

    const core = self.UVSqliteCore;
    const edit = self.UVSqliteEdit;
    const MASTER_TYPES = "type IN ('table', 'view', 'index')";
    const MAX_SQL_TEXT = 100000;
    let db = null;

    const messageOf = (error) => (error instanceof Error ? error.message : String(error));

    function requireDb() {
        if (!db) throw new Error('The database is not open');
        return db;
    }

    /** Runs a small internal query and returns every row as an object. Only for catalogue queries, never user SQL. */
    function rows(sql, params) {
        const stmt = requireDb().prepare(sql);
        try {
            if (params) stmt.bind(params);
            const out = [];
            while (stmt.step()) out.push(stmt.getAsObject());
            return out;
        } finally {
            stmt.free();
        }
    }

    /**
     * Steps one statement and returns at most `cap` rows in the form sent to the page. Stops early, and says so, when the
     * cap or the text budget is reached. `limits.columns` bounds the columns kept.
     */
    function collect(sql, params, cap) {
        const stmt = requireDb().prepare(sql);
        try {
            if (params) stmt.bind(params);
            const names = stmt.getColumnNames();
            const shown = Math.min(names.length, core.MAX_GRID_COLUMNS);
            const budget = { chars: core.RESULT_CHAR_CAP };
            const out = [];
            let truncated = false;
            while (stmt.step()) {
                if (out.length >= cap) { truncated = true; break; }
                out.push(stmt.get(null, { useBigInt: true }).slice(0, shown).map((v) => core.wireValue(v, budget)));
                if (budget.chars <= 0) { truncated = true; break; }
            }
            return { columns: names.slice(0, shown), columnCount: names.length, rows: out, truncated };
        } finally {
            stmt.free();
        }
    }

    /** The visible columns of a table or view, read from the database. Throws when the name is not a table or view. */
    function columnsOf(name) {
        const kind = rows("SELECT type FROM sqlite_master WHERE name = :n AND type IN ('table', 'view')", { ':n': String(name) });
        if (kind.length === 0) throw new Error('There is no table or view named ' + String(name));
        return rows('SELECT name, type, "notnull" AS not_null, dflt_value, pk, hidden FROM pragma_table_xinfo(:n)', { ':n': String(name) }).filter((c) => c.hidden !== 1);
    }

    /** Puts the database back in its read-only state. Needed after opening and after export, which reopens the database. */
    function lockDown() {
        db.exec('PRAGMA query_only = ON');
        db.exec('PRAGMA trusted_schema = OFF');
        db.exec('PRAGMA cell_size_check = ON');
        const check = db.exec('PRAGMA query_only');
        if (!check.length || Number(check[0].values[0][0]) !== 1) {
            db = null;
            throw new Error('The database could not be opened read-only');
        }
    }

    /** What the row editor may do with a table: see UVSqliteEdit.describeTable. Read from the database, never from the page. */
    function planOf(name) {
        const meta = rows('SELECT type, sql FROM sqlite_master WHERE name = :n AND type IN (\'table\', \'view\')', { ':n': String(name) });
        if (meta.length === 0) throw new Error('There is no table or view named ' + String(name));
        const columns = rows('SELECT name, type, "notnull" AS not_null, dflt_value, pk, hidden FROM pragma_table_xinfo(:n)', { ':n': String(name) });
        let hasRowid = false;
        if (meta[0].type === 'table') {
            try {
                rows('SELECT rowid FROM ' + core.quoteIdent(name) + ' LIMIT 0');
                hasRowid = true;
            } catch (error) {
                hasRowid = false;
            }
        }
        return edit.describeTable({ type: meta[0].type, sql: meta[0].sql === null ? null : String(meta[0].sql), columns, hasRowid });
    }

    const handlers = {
        async open(payload) {
            const SQL = await self.initSqlJs({ wasmBinary: payload.wasm });
            try {
                db = new SQL.Database(payload.bytes);
                db.exec('SELECT count(*) FROM sqlite_master');
            } catch (error) {
                db = null;
                throw new Error('This file is not a readable SQLite database: ' + messageOf(error), { cause: error });
            }
            lockDown();
            return { ok: true };
        },

        async schema() {
            const found = rows(
                'SELECT type, name, tbl_name AS tbl, sql FROM sqlite_master WHERE ' + MASTER_TYPES + " AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY CASE type WHEN 'table' THEN 0 WHEN 'view' THEN 1 ELSE 2 END, name LIMIT :lim",
                { ':lim': core.MAX_OBJECTS + 1 },
            );
            const truncated = found.length > core.MAX_OBJECTS;
            const objects = found.slice(0, core.MAX_OBJECTS).map((o) => ({ type: o.type, name: o.name, tbl: o.tbl, sql: o.sql === null ? null : String(o.sql).slice(0, MAX_SQL_TEXT) }));
            return { objects, truncated };
        },

        async objectInfo(payload) {
            const meta = rows('SELECT type, name, tbl_name AS tbl, sql FROM sqlite_master WHERE name = :n AND ' + MASTER_TYPES, { ':n': String(payload.name) });
            if (meta.length === 0) throw new Error('There is no object named ' + String(payload.name));
            const info = { type: meta[0].type, name: meta[0].name, tbl: meta[0].tbl, sql: meta[0].sql === null ? null : String(meta[0].sql).slice(0, MAX_SQL_TEXT), columns: [], foreignKeys: [], indexes: [] };
            if (info.type === 'index') {
                info.columns = rows('SELECT name FROM pragma_index_info(:n) ORDER BY seqno', { ':n': info.name }).map((c) => ({ name: c.name === null ? '(expression)' : c.name }));
                const owner = rows('SELECT "unique" AS uniq FROM pragma_index_list(:t) WHERE name = :n', { ':t': info.tbl, ':n': info.name });
                info.unique = owner.length > 0 && owner[0].uniq === 1;
                return info;
            }
            info.columns = columnsOf(info.name);
            if (info.type === 'table') {
                info.foreignKeys = rows('SELECT id, "table" AS ref, "from" AS src, "to" AS dst, on_update, on_delete FROM pragma_foreign_key_list(:n) ORDER BY id, seq', { ':n': info.name });
                info.indexes = rows('SELECT name, "unique" AS uniq, origin FROM pragma_index_list(:n) LIMIT 200', { ':n': info.name }).map((ix) => ({
                    name: ix.name, unique: ix.uniq === 1, origin: ix.origin,
                    columns: rows('SELECT name FROM pragma_index_info(:i) ORDER BY seqno', { ':i': ix.name }).map((c) => (c.name === null ? '(expression)' : c.name)),
                }));
            }
            return info;
        },

        async page(payload) {
            const columns = columnsOf(payload.table);
            const names = columns.map((c) => c.name);
            const withRowid = payload.withRowid === true && planOf(payload.table).by === 'rowid';
            const query = core.buildBrowse({ table: payload.table, columns: names, sort: payload.sort || null, filter: payload.filter || '', limit: payload.limit, offset: payload.offset, rowid: withRowid });
            const started = Date.now();
            const result = collect(query.sql, query.params, payload.limit);
            if (withRowid) {
                result.rowids = result.rows.map((r) => r[0]);
                result.rows = result.rows.map((r) => r.slice(1));
                result.columns = result.columns.slice(1);
            }
            result.types = columns.slice(0, result.columns.length).map((c) => c.type || '');
            result.elapsedMs = Date.now() - started;
            return result;
        },

        async count(payload) {
            const names = columnsOf(payload.table).map((c) => c.name);
            const query = core.buildCount({ table: payload.table, columns: names, filter: payload.filter || '' });
            const result = collect(query.sql, query.params, 1);
            return core.boundedCount(result.rows[0] && result.rows[0][0]);
        },

        /** Whether the database is in its read-only state (it is, except inside applyEdits). */
        async lockState() {
            const check = requireDb().exec('PRAGMA query_only');
            return { queryOnly: check.length > 0 && Number(check[0].values[0][0]) === 1 };
        },

        async editPlan(payload) {
            return planOf(payload.table);
        },

        /** Applies the page's list of changes in one transaction: all of them, or none. Statements are built here from the database's own plan. */
        async applyEdits(payload) {
            const plan = planOf(payload.table);
            const statements = edit.buildStatements(String(payload.table), plan, payload.ops);
            requireDb();
            db.exec('PRAGMA query_only = OFF');
            try {
                db.exec('PRAGMA foreign_keys = ON');
                db.exec('BEGIN');
                try {
                    for (let i = 0; i < statements.length; i++) {
                        db.run(statements[i].sql, statements[i].params);
                        if (db.getRowsModified() !== statements[i].expect) throw new Error('Change ' + (i + 1) + ' did not change exactly one row (the row may have been changed already). Nothing was applied.');
                    }
                    db.exec('COMMIT');
                } catch (error) {
                    db.exec('ROLLBACK');
                    throw error;
                }
            } finally {
                db.exec('PRAGMA foreign_keys = OFF');
                lockDown();
            }
            return { applied: statements.length };
        },

        /** The database file as it is now. Exporting reopens the database inside sql.js, so it is locked down again. */
        async exportDb() {
            const bytes = requireDb().export();
            lockDown();
            return { bytes };
        },

        async sql(payload) {
            const verdict = core.classifyStatement(payload.sql);
            if (!verdict.ok) throw new Error(verdict.reason);
            const started = Date.now();
            const result = collect(payload.sql, null, core.RESULT_ROW_CAP);
            result.kind = verdict.kind;
            result.rowCap = core.RESULT_ROW_CAP;
            result.elapsedMs = Date.now() - started;
            return result;
        },

        async exportCsv(payload) {
            let sql;
            let params = null;
            if (payload.source === 'table') {
                const names = columnsOf(payload.table).map((c) => c.name);
                const query = core.buildBrowse({ table: payload.table, columns: names, sort: payload.sort || null, filter: payload.filter || '', limit: core.EXPORT_ROW_CAP + 1, offset: 0 });
                sql = query.sql;
                params = query.params;
            } else {
                const verdict = core.classifyStatement(payload.sql);
                if (!verdict.ok) throw new Error(verdict.reason);
                sql = payload.sql;
            }
            const stmt = requireDb().prepare(sql);
            try {
                if (params) stmt.bind(params);
                const parts = [core.csvLine(stmt.getColumnNames())];
                let size = parts[0].length;
                let count = 0;
                let truncated = false;
                while (stmt.step()) {
                    if (count >= core.EXPORT_ROW_CAP || size >= core.EXPORT_BYTE_CAP) { truncated = true; break; }
                    const line = core.csvLine(stmt.get(null, { useBigInt: true }));
                    parts.push(line);
                    size += line.length;
                    count += 1;
                }
                const body = new TextEncoder().encode(parts.join(''));
                const bytes = new Uint8Array(body.length + 3);
                bytes.set([0xef, 0xbb, 0xbf], 0);
                bytes.set(body, 3);
                return { bytes, rows: count, truncated };
            } finally {
                stmt.free();
            }
        },
    };

    self.onmessage = async (event) => {
        const { id, op, payload } = event.data;
        try {
            if (!Object.prototype.hasOwnProperty.call(handlers, op)) throw new Error('Unknown request');
            self.postMessage({ id, ok: true, result: await handlers[op](payload) });
        } catch (error) {
            self.postMessage({ id, ok: false, error: messageOf(error) });
        }
    };
})();
