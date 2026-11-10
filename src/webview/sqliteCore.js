/* SQLite viewer: pure logic with no DOM and no database. Statement classifier (read-only gate), identifier quoting,
 * browse and count queries with bound parameters, paging arithmetic, BLOB and text previews, CSV encoding.
 * Loaded as a classic script (window.UVSqliteCore), in the database worker (self.UVSqliteCore) and in Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVSqliteCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** The whole file is held in memory by sql.js (and copied into the database worker), so larger files are refused. */
    const MAX_DB_BYTES = 200 * 1024 * 1024;
    /** Rows a user query may show. The worker stops stepping here and says so. */
    const RESULT_ROW_CAP = 10000;
    /** Rows one CSV export may hold, and its size in bytes. */
    const EXPORT_ROW_CAP = 100000;
    const EXPORT_BYTE_CAP = 32 * 1024 * 1024;
    /** A row count is bounded: above this the sidebar and pager say "1,000,000+". */
    const COUNT_CAP = 1000000;
    const PAGE_SIZES = [50, 100, 250];
    const DEFAULT_PAGE_SIZE = 100;
    /** Columns that take part in the filter box (an OR chain that is too deep is refused by SQLite). */
    const MAX_FILTER_COLUMNS = 100;
    /** Columns drawn in the grid. */
    const MAX_GRID_COLUMNS = 200;
    /** Objects listed in the sidebar. */
    const MAX_OBJECTS = 5000;
    /** Characters of a text value sent to the page, and shown in a grid cell. */
    const TEXT_CELL_MAX = 20000;
    const TEXT_PREVIEW_CHARS = 200;
    /** Bytes of a BLOB sent for the hex preview, and the largest image sent whole. */
    const BLOB_HEAD_BYTES = 256;
    const IMAGE_MAX_BYTES = 1024 * 1024;
    /** Total characters of cell text in one result, so ten thousand wide rows cannot exhaust the page. */
    const RESULT_CHAR_CAP = 16 * 1024 * 1024;
    const TIME_LIMITS_MS = [2000, 10000, 30000, 60000];
    const DEFAULT_TIME_LIMIT_MS = 10000;
    const COUNT_TIME_LIMIT_MS = 5000;

    const HEADER = [0x53, 0x51, 0x4c, 0x69, 0x74, 0x65, 0x20, 0x66, 0x6f, 0x72, 0x6d, 0x61, 0x74, 0x20, 0x33, 0x00];

    /** True when the bytes start with "SQLite format 3" and a NUL, the 16-byte header of every database file. */
    function isSqliteHeader(bytes) {
        if (!bytes || bytes.length < 100) return false;
        for (let i = 0; i < HEADER.length; i++) if (bytes[i] !== HEADER[i]) return false;
        return true;
    }

    /** Quotes an identifier for SQL: wrapped in double quotes, inner quotes doubled. NUL cannot be quoted, so it is refused. */
    function quoteIdent(name) {
        const text = String(name);
        if (text.indexOf('\u0000') >= 0) throw new Error('A name with a NUL character cannot be used');
        return '"' + text.replace(/"/g, '""') + '"';
    }

    /** The pattern for a LIKE filter: the text with % _ and \ escaped, wrapped in %. Used with ESCAPE '\'. */
    function likePattern(text) {
        return '%' + String(text).replace(/[\\%_]/g, (c) => '\\' + c) + '%';
    }

    // ------------------------------------------------------------------ the read-only gate

    /** Splits SQL into words, quoted names, strings, numbers, punctuation and semicolons. Comments and blanks are dropped. */
    function tokenize(sql) {
        const tokens = [];
        const text = String(sql);
        let i = 0;
        while (i < text.length) {
            const c = text[i];
            if (/\s/.test(c)) { i++; continue; }
            if (c === '-' && text[i + 1] === '-') {
                const end = text.indexOf('\n', i);
                i = end < 0 ? text.length : end + 1;
                continue;
            }
            if (c === '/' && text[i + 1] === '*') {
                const end = text.indexOf('*/', i + 2);
                if (end < 0) return { error: 'comment' };
                i = end + 2;
                continue;
            }
            if (c === "'" || c === '"' || c === '`') {
                let j = i + 1;
                for (;;) {
                    if (j >= text.length) return { error: 'quote' };
                    if (text[j] === c) {
                        if (text[j + 1] === c) { j += 2; continue; }
                        break;
                    }
                    j++;
                }
                tokens.push({ type: c === "'" ? 'string' : 'name', text: text.slice(i + 1, j) });
                i = j + 1;
                continue;
            }
            if (c === '[') {
                const end = text.indexOf(']', i + 1);
                if (end < 0) return { error: 'bracket' };
                tokens.push({ type: 'name', text: text.slice(i + 1, end) });
                i = end + 1;
                continue;
            }
            if (/[A-Za-z_]/.test(c) || c.charCodeAt(0) > 127) {
                let j = i + 1;
                while (j < text.length && (/[A-Za-z0-9_$]/.test(text[j]) || text.charCodeAt(j) > 127)) j++;
                tokens.push({ type: 'word', text: text.slice(i, j) });
                i = j;
                continue;
            }
            if (/[0-9]/.test(c)) {
                let j = i + 1;
                while (j < text.length && /[0-9A-Za-z_.]/.test(text[j])) j++;
                tokens.push({ type: 'number', text: text.slice(i, j) });
                i = j;
                continue;
            }
            tokens.push({ type: c === ';' ? 'semicolon' : 'punct', text: c });
            i++;
        }
        return { tokens };
    }

    /** Words that start a statement that changes the database or its connection. They are refused anywhere in a statement. */
    const FORBIDDEN_WORDS = new Set([
        'INSERT', 'UPDATE', 'DELETE', 'ATTACH', 'DETACH', 'VACUUM', 'DROP', 'CREATE', 'ALTER', 'REINDEX', 'ANALYZE',
        'BEGIN', 'COMMIT', 'ROLLBACK', 'SAVEPOINT', 'RELEASE', 'LOAD_EXTENSION',
    ]);

    /** Pragmas that only read. A pragma with an `=` is always refused, and so is any pragma not listed. */
    const READ_PRAGMAS = new Set([
        'table_info', 'table_xinfo', 'table_list', 'index_list', 'index_info', 'index_xinfo', 'foreign_key_list',
        'database_list', 'collation_list', 'function_list', 'module_list', 'pragma_list', 'compile_options',
        'page_count', 'page_size', 'freelist_count', 'schema_version', 'user_version', 'application_id',
        'encoding', 'journal_mode', 'integrity_check', 'quick_check', 'foreign_key_check',
    ]);

    const START_WORDS = new Set(['SELECT', 'WITH', 'VALUES']);

    /** The English messages for a refused statement, keyed by code. The page translates them with the same keys. */
    const REASONS = {
        'not-text': 'The statement is not text.',
        'too-long': 'The statement is longer than 100,000 characters.',
        'comment': 'The comment is never closed.',
        'quote': 'The quoted text is never closed.',
        'bracket': 'The bracketed name is never closed.',
        'empty': 'Type a statement first.',
        'multiple': 'Only one statement can run at a time.',
        'forbidden': 'This viewer is read-only. {word} is not allowed.',
        'start': 'Only SELECT, WITH, VALUES, EXPLAIN and read-only PRAGMA statements are allowed.',
        'explain': 'EXPLAIN may only explain a SELECT, WITH or VALUES statement.',
        'pragma-set': 'A PRAGMA cannot be set here. Only reading is allowed.',
        'pragma-name': 'PRAGMA {name} is not available. Only read-only pragmas such as table_info, index_list and foreign_key_list are.',
    };

    function refuse(code, vars) {
        const reason = REASONS[code].replace(/\{(\w+)\}/g, (m, key) => (vars && key in vars ? String(vars[key]) : m));
        return { ok: false, code, vars: vars || {}, reason };
    }

    /**
     * Decides whether a piece of SQL may run. Only one statement is allowed and it must be a plain read:
     * SELECT, WITH ... SELECT, VALUES, EXPLAIN [QUERY PLAN] of one of those, or a read-only PRAGMA.
     * The page also opens the database with `PRAGMA query_only=ON`, so this is the first of two walls.
     * @returns {{ ok: true, kind: string } | { ok: false, reason: string }}
     */
    function classifyStatement(sql) {
        if (typeof sql !== 'string') return refuse('not-text');
        if (sql.length > 100000) return refuse('too-long');
        const lexed = tokenize(sql);
        if (lexed.error) return refuse(lexed.error);
        const tokens = lexed.tokens;
        while (tokens.length && tokens[tokens.length - 1].type === 'semicolon') tokens.pop();
        if (tokens.length === 0) return refuse('empty');
        if (tokens.some((t) => t.type === 'semicolon')) return refuse('multiple');
        const words = tokens.filter((t) => t.type === 'word').map((t) => t.text.toUpperCase());
        const bad = words.find((w) => FORBIDDEN_WORDS.has(w));
        if (bad) return refuse('forbidden', { word: bad });
        for (let i = 0; i < tokens.length - 1; i++) {
            if (tokens[i].type === 'word' && tokens[i].text.toUpperCase() === 'REPLACE' && tokens[i + 1].type === 'word' && tokens[i + 1].text.toUpperCase() === 'INTO') {
                return refuse('forbidden', { word: 'REPLACE INTO' });
            }
        }
        const first = tokens[0];
        if (first.type !== 'word') return refuse('start');
        const head = first.text.toUpperCase();
        if (START_WORDS.has(head)) return { ok: true, kind: head.toLowerCase() };
        if (head === 'EXPLAIN') {
            let at = 1;
            if (tokens[at] && tokens[at].type === 'word' && tokens[at].text.toUpperCase() === 'QUERY' && tokens[at + 1] && tokens[at + 1].text.toUpperCase() === 'PLAN') at += 2;
            const inner = tokens[at] && tokens[at].type === 'word' ? tokens[at].text.toUpperCase() : '';
            return START_WORDS.has(inner) ? { ok: true, kind: 'explain' } : refuse('explain');
        }
        if (head === 'PRAGMA') {
            if (tokens.some((t) => t.type === 'punct' && t.text === '=')) return refuse('pragma-set');
            let at = 1;
            if (tokens[at + 1] && tokens[at + 1].text === '.' && tokens[at + 2]) at += 2;
            const name = tokens[at] && (tokens[at].type === 'word' || tokens[at].type === 'name') ? tokens[at].text.toLowerCase() : '';
            if (!READ_PRAGMAS.has(name)) return refuse('pragma-name', { name: name || '?' });
            return { ok: true, kind: 'pragma' };
        }
        return refuse('start');
    }

    // ------------------------------------------------------------------ browsing queries

    /** `WHERE (CAST("a" AS TEXT) LIKE :pattern ESCAPE '\' OR ...)` over the given column names, or an empty string. */
    function filterClause(columns, filter) {
        if (!filter) return '';
        const used = columns.slice(0, MAX_FILTER_COLUMNS);
        if (used.length === 0) return '';
        return ' WHERE (' + used.map((c) => 'CAST(' + quoteIdent(c) + " AS TEXT) LIKE :pattern ESCAPE '\\'").join(' OR ') + ')';
    }

    /**
     * One page of a table or view. Names are quoted; the filter text, limit and offset are bound parameters.
     * @param {{ table: string, columns: string[], sort?: { column: string, dir: 'asc'|'desc' } | null, filter?: string, limit: number, offset: number, rowid?: boolean }} spec
     *   `rowid` puts the row id first (used by the row editor)
     *   `columns` must come from the database itself (PRAGMA table_xinfo), and `sort.column` must be one of them.
     */
    function buildBrowse(spec) {
        if (!Number.isInteger(spec.limit) || spec.limit < 1 || !Number.isInteger(spec.offset) || spec.offset < 0) throw new Error('Bad page range');
        let sql = 'SELECT ' + (spec.rowid ? 'rowid, ' : '') + '* FROM ' + quoteIdent(spec.table) + filterClause(spec.columns, spec.filter);
        if (spec.sort) {
            if (spec.columns.indexOf(spec.sort.column) < 0) throw new Error('Unknown sort column');
            sql += ' ORDER BY ' + quoteIdent(spec.sort.column) + (spec.sort.dir === 'desc' ? ' DESC' : ' ASC');
        }
        sql += ' LIMIT :limit OFFSET :offset';
        const params = { ':limit': spec.limit, ':offset': spec.offset };
        if (spec.filter) params[':pattern'] = likePattern(spec.filter);
        return { sql, params };
    }

    /** A bounded count: stops after COUNT_CAP + 1 rows, so a huge table cannot make the count slow. */
    function buildCount(spec) {
        const sql = 'SELECT COUNT(*) FROM (SELECT 1 FROM ' + quoteIdent(spec.table) + filterClause(spec.columns || [], spec.filter) + ' LIMIT :cap)';
        const params = { ':cap': COUNT_CAP + 1 };
        if (spec.filter && (spec.columns || []).length) params[':pattern'] = likePattern(spec.filter);
        return { sql, params };
    }

    /** Turns a raw count into what is shown: { n, capped }. */
    function boundedCount(raw) {
        const n = Math.max(0, Number(raw) || 0);
        return n > COUNT_CAP ? { n: COUNT_CAP, capped: true } : { n, capped: false };
    }

    function formatCount(count) {
        if (!count) return '';
        return count.n.toLocaleString('en-US') + (count.capped ? '+' : '');
    }

    // ------------------------------------------------------------------ paging

    const pageCount = (total, size) => Math.max(1, Math.ceil(total / size));
    const clampPage = (page, total, size) => Math.min(Math.max(1, Math.floor(page) || 1), pageCount(total, size));
    const offsetFor = (page, size) => (Math.max(1, Math.floor(page) || 1) - 1) * size;

    /** First and last row numbers (1-based) on a page; both 0 when the table is empty. */
    function pageRange(page, size, total) {
        if (total <= 0) return { from: 0, to: 0 };
        const from = offsetFor(page, size) + 1;
        return { from, to: Math.min(total, from + size - 1) };
    }

    // ------------------------------------------------------------------ values

    const IMAGE_SIGNATURES = [
        { mime: 'image/png', test: (b) => b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 },
        { mime: 'image/jpeg', test: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
        { mime: 'image/gif', test: (b) => b.length > 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38 },
        { mime: 'image/webp', test: (b) => b.length > 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50 },
        { mime: 'image/bmp', test: (b) => b.length > 14 && b[0] === 0x42 && b[1] === 0x4d },
    ];

    /** The image type of a BLOB from its first bytes, or null. SVG is never treated as an image here (it can carry script). */
    function imageMime(head) {
        const match = IMAGE_SIGNATURES.find((s) => s.test(head));
        return match ? match.mime : null;
    }

    const hex2 = (n) => (n < 16 ? '0' : '') + n.toString(16).toUpperCase();

    /** "89 50 4E 47 ..." for the first `max` bytes. */
    function hexPreview(bytes, max) {
        const count = Math.min(bytes.length, max === undefined ? 16 : max);
        const parts = [];
        for (let i = 0; i < count; i++) parts.push(hex2(bytes[i]));
        return parts.join(' ') + (bytes.length > count ? ' ...' : '');
    }

    /** A classic dump: offset, 16 hex bytes, then printable characters. */
    function hexDump(bytes) {
        const lines = [];
        for (let at = 0; at < bytes.length; at += 16) {
            const row = bytes.slice(at, at + 16);
            const hex = Array.from(row, hex2).join(' ').padEnd(47, ' ');
            const text = Array.from(row, (b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : '.')).join('');
            lines.push(at.toString(16).padStart(6, '0') + '  ' + hex + '  ' + text);
        }
        return lines.join('\n');
    }

    function formatBytes(n) {
        if (n < 1024) return n + ' B';
        if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
        return (n / (1024 * 1024)).toFixed(1) + ' MB';
    }

    /**
     * Turns a value from sql.js into what is sent to the page: numbers, short strings and null stay as they are;
     * long text, BLOBs and big integers become small tagged objects. `budget.chars` is reduced by the text sent.
     */
    function wireValue(value, budget) {
        if (value === null || value === undefined) return null;
        if (typeof value === 'number') return value;
        if (typeof value === 'bigint') {
            // sql.js returns every integer as a BigInt when asked to; only those outside the safe range need the exact text.
            return value >= -9007199254740991n && value <= 9007199254740991n ? Number(value) : { t: 'big', s: value.toString() };
        }
        if (typeof value === 'string') {
            if (budget && budget.chars <= 0) return { t: 'text', s: '', n: value.length };
            if (value.length <= TEXT_CELL_MAX) {
                if (budget) budget.chars -= value.length;
                return value;
            }
            if (budget) budget.chars -= TEXT_CELL_MAX;
            return { t: 'text', s: value.slice(0, TEXT_CELL_MAX), n: value.length };
        }
        if (value instanceof Uint8Array) {
            const head = value.slice(0, BLOB_HEAD_BYTES);
            const mime = imageMime(head);
            const cell = { t: 'blob', n: value.length, head, img: mime };
            if (mime && value.length <= IMAGE_MAX_BYTES) cell.data = value.slice();
            return cell;
        }
        return String(value);
    }

    /** The one-line text a grid cell shows. */
    function cellDisplay(cell) {
        if (cell === null || cell === undefined) return 'NULL';
        if (typeof cell === 'number') return String(cell);
        if (typeof cell === 'string') return oneLine(cell, TEXT_PREVIEW_CHARS);
        if (cell.t === 'text') return oneLine(cell.s, TEXT_PREVIEW_CHARS);
        if (cell.t === 'big') return cell.s;
        if (cell.t === 'blob') return '[BLOB ' + formatBytes(cell.n) + '] ' + hexPreview(cell.head, 8);
        return '';
    }

    function oneLine(text, max) {
        const flat = text.replace(/[\r\n\t]+/g, ' ');
        return flat.length > max ? flat.slice(0, max) + '…' : flat;
    }

    /** The full text of a cell for copying: the value as the page holds it. */
    function cellCopyText(cell) {
        if (cell === null || cell === undefined) return '';
        if (typeof cell === 'number' || typeof cell === 'string') return String(cell);
        if (cell.t === 'text') return cell.s;
        if (cell.t === 'big') return cell.s;
        if (cell.t === 'blob') return hexPreview(cell.head, BLOB_HEAD_BYTES);
        return '';
    }

    /** True when a cell's value was cut or is not plain text, so the detail view has more to show. */
    function cellIsExpandable(cell) {
        if (cell === null || cell === undefined || typeof cell === 'number') return false;
        if (typeof cell === 'string') return cell.length > TEXT_PREVIEW_CHARS || /[\r\n]/.test(cell);
        return cell.t === 'text' || cell.t === 'blob';
    }

    // ------------------------------------------------------------------ CSV

    /**
     * One CSV field from a raw sql.js value. Text that a spreadsheet would run as a formula (starts with = + - @ tab or
     * return) gets a leading apostrophe. BLOBs are written as "[BLOB n bytes]".
     */
    function csvField(value) {
        if (value === null || value === undefined) return '';
        if (typeof value === 'number') return String(value);
        if (typeof value === 'bigint') return value.toString();
        if (value instanceof Uint8Array) return '[BLOB ' + value.length + ' bytes]';
        let text = String(value);
        if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
        return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
    }

    function csvLine(values) {
        return values.map(csvField).join(',') + '\r\n';
    }

    /** A safe file name for an export: no folders or control characters, no leading dot, bounded length, with the extension. */
    function exportFileName(base, ext) {
        // eslint-disable-next-line no-control-regex
        let name = String(base).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '').trim().slice(0, 100);
        if (!name) name = 'export';
        return name + '.' + ext;
    }

    return {
        MAX_DB_BYTES, RESULT_ROW_CAP, EXPORT_ROW_CAP, EXPORT_BYTE_CAP, COUNT_CAP, PAGE_SIZES, DEFAULT_PAGE_SIZE,
        MAX_FILTER_COLUMNS, MAX_GRID_COLUMNS, MAX_OBJECTS, TEXT_CELL_MAX, TEXT_PREVIEW_CHARS, BLOB_HEAD_BYTES, IMAGE_MAX_BYTES,
        RESULT_CHAR_CAP, TIME_LIMITS_MS, DEFAULT_TIME_LIMIT_MS, COUNT_TIME_LIMIT_MS, READ_PRAGMAS, REASONS,
        isSqliteHeader, quoteIdent, likePattern, tokenize, classifyStatement, buildBrowse, buildCount, boundedCount, formatCount,
        pageCount, clampPage, offsetFor, pageRange, imageMime, hexPreview, hexDump, formatBytes, wireValue, cellDisplay,
        cellCopyText, cellIsExpandable, csvField, csvLine, exportFileName,
    };
});
