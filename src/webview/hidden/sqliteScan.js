/* SQLite scanner. Reports the structure a person does not see in a table browser, and nothing about the row contents.
 *
 * Reads the 100-byte header (application_id, user_version) and walks the sqlite_master table (the list of tables, views, indexes and triggers) with
 * a small b-tree reader, so it works without loading the database engine. Row data is not read, because guessing at prompt-like text in rows
 * would be noise: a database holds text on purpose.
 *
 * Classic script (window.UVHiddenSqlite) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
    else root.UVHiddenSqlite = factory(root.UVHiddenCore);
})(typeof self !== 'undefined' ? self : this, function (Core) {
    'use strict';

    const MAX_PAGES_READ = 20000;
    const MAX_OBJECTS = 20000;

    const u16 = (b, i) => (b[i] << 8) | b[i + 1];
    const u32 = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;

    function varint(b, i) {
        let value = 0;
        for (let k = 0; k < 9; k++) {
            if (i + k >= b.length) return { v: 0, n: 1 };
            const byte = b[i + k];
            if (k === 8) return { v: value * 256 + byte, n: 9 };
            value = value * 128 + (byte & 0x7f);
            if (!(byte & 0x80)) return { v: value, n: k + 1 };
        }
        return { v: value, n: 9 };
    }

    /** Values of one record: numbers, text and null (blobs are skipped). */
    function readRecord(b, start, end) {
        const head = varint(b, start);
        const headerEnd = start + head.v;
        if (headerEnd > end || head.v > 4096) return null;
        const types = [];
        let p = start + head.n;
        while (p < headerEnd && types.length < 32) { const t = varint(b, p); types.push(t.v); p += t.n; }
        const out = [];
        let at = headerEnd;
        for (const t of types) {
            const size = t >= 12 ? (t % 2 === 0 ? (t - 12) / 2 : (t - 13) / 2) : [0, 1, 2, 3, 4, 6, 8, 8, 0, 0][t] || 0;
            if (at + size > end) return null;
            if (t >= 13 && t % 2 === 1) out.push(Core.decodeUtf8(b.subarray(at, at + size)));
            else if (t >= 1 && t <= 6) { let n = 0; for (let k = 0; k < size; k++) n = n * 256 + b[at + k]; out.push(n); } else out.push(t === 8 ? 0 : t === 9 ? 1 : null);
            at += size;
        }
        return out;
    }

    /** Rows of sqlite_master: [type, name, tbl_name, rootpage, sql]. Returns { rows, complete }. */
    function readMaster(bytes, pageSize, reserved) {
        const rows = [];
        let complete = true;
        const visited = new Set();
        let pagesRead = 0;
        const usable = pageSize - reserved;
        const walk = (pageNumber, depth) => {
            if (depth > 12 || visited.has(pageNumber) || pagesRead++ > MAX_PAGES_READ || rows.length >= MAX_OBJECTS) { complete = false; return; }
            visited.add(pageNumber);
            const base = (pageNumber - 1) * pageSize;
            if (pageNumber < 1 || base + pageSize > bytes.length) { complete = false; return; }
            const hdr = base + (pageNumber === 1 ? 100 : 0);
            const type = bytes[hdr];
            const cells = u16(bytes, hdr + 3);
            if (type === 0x0d) {
                for (let c = 0; c < cells && rows.length < MAX_OBJECTS; c++) {
                    const ptr = u16(bytes, hdr + 8 + c * 2);
                    let p = base + ptr;
                    const size = varint(bytes, p); p += size.n;
                    p += varint(bytes, p).n;
                    const maxLocal = usable - 35;
                    if (size.v > maxLocal) { complete = false; continue; }
                    const record = readRecord(bytes, p, Math.min(bytes.length, p + size.v));
                    if (record) rows.push(record); else complete = false;
                }
            } else if (type === 0x05) {
                for (let c = 0; c < cells; c++) {
                    const ptr = u16(bytes, hdr + 12 + c * 2);
                    walk(u32(bytes, base + ptr), depth + 1);
                }
                walk(u32(bytes, hdr + 8), depth + 1);
            } else complete = false;
        };
        walk(1, 0);
        return { rows, complete };
    }

    async function scanSqlite(input, run) {
        run.scanner = 'sqlite';
        const bytes = input.bytes;
        if (!bytes || bytes.length < 100 || Core.decodeUtf8(bytes.subarray(0, 15)) !== 'SQLite format 3') {
            run.cover({ notChecked: ['the file does not start with the SQLite header'] });
            return;
        }
        let pageSize = u16(bytes, 16);
        if (pageSize === 1) pageSize = 65536;
        const reserved = bytes[20];
        const userVersion = u32(bytes, 60);
        const applicationId = u32(bytes, 68);
        const walMode = bytes[18] === 2;
        if (userVersion || applicationId) {
            run.add({
                severity: 'info', category: 'database-internal', where: 'Database header', location: { offset: 60 },
                summary: 'application_id 0x' + applicationId.toString(16).toUpperCase().padStart(8, '0') + ', user_version ' + userVersion + ' (set by the program that made the file; not shown in a table browser)',
                excerpt: 'application_id=' + applicationId + ' user_version=' + userVersion,
            });
        }
        if (pageSize < 512 || pageSize > 65536 || (pageSize & (pageSize - 1)) !== 0) {
            run.cover({ notChecked: ['the page size in the header is not valid, so the list of tables could not be read'] });
            return;
        }
        const { rows, complete } = readMaster(bytes, pageSize, reserved);
        const kinds = { table: [], view: [], index: [], trigger: [] };
        for (const r of rows) if (kinds[r[0]]) kinds[r[0]].push(r);
        const internal = kinds.table.filter((r) => String(r[1]).startsWith('sqlite_'));
        if (internal.length) run.add({ severity: 'info', category: 'database-internal', where: 'Database schema', location: {}, summary: Core.plural(internal.length, 'internal table') + ' created by SQLite itself: ' + internal.map((r) => r[1]).join(', '), excerpt: internal.map((r) => r[1]).join(', ') });
        if (kinds.trigger.length) run.add({ severity: 'warning', category: 'database-internal', where: 'Database schema', location: {}, summary: 'Triggers that run SQL automatically when rows change: ' + kinds.trigger.length, excerpt: kinds.trigger.slice(0, 10).map((r) => r[1]).join(', ') });
        if (kinds.view.length) run.add({ severity: 'info', category: 'database-internal', where: 'Database schema', location: {}, summary: Core.plural(kinds.view.length, 'view') + ' (stored queries)', excerpt: kinds.view.slice(0, 10).map((r) => r[1]).join(', ') });
        if (walMode) run.add({ severity: 'info', category: 'database-internal', where: 'Database header', location: { offset: 18 }, summary: 'The database uses write-ahead logging. Recent changes may sit in a separate -wal file that is not part of this file.', excerpt: '' });
        run.cover({
            checked: ['application_id and user_version', 'internal tables, views and triggers from the schema list', 'write-ahead logging flag'],
            notChecked: ['the contents of tables and cells (deliberately: a database holds text on purpose)', 'a -wal file next to the database'].concat(complete ? [] : ['part of the schema list could not be read (large or unusual pages), so counts may be low']),
        });
    }

    return { scanSqlite, readMaster, varint };
});
