/* Table model and text writers for the table converters (tableConvert.js). Pure logic, no DOM, no network, no eval.
 * A model is { names: string[], hints: object[], rows: any[][], notes: string[], total: number | null, capped: boolean }:
 * values are null, undefined (key absent in a JSON object), boolean, number, bigint, string, Date, Uint8Array, Map, Array,
 * plain objects and the data viewer's timestamp objects. This file reads delimited text and JSON, guesses column types from
 * text, and writes CSV, TSV, JSON, JSON Lines, SQL, Markdown and HTML with a stats object that the callers turn into warnings.
 * Classic script (window.UVTableModel) and CommonJS for the Node tests. Needs UVDataFormat. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('../../dataFormat.js'));
    else root.UVTableModel = factory(root.UVDataFormat);
})(typeof self !== 'undefined' ? self : this, function (Fmt) {
    'use strict';

    const MIB = 1024 * 1024;
    const LIMITS = Object.freeze({
        /** Bytes of a text or spreadsheet source that are read. */
        INPUT_BYTES: 64 * MIB,
        /** Rows read from CSV, TSV, JSON, JSON Lines and spreadsheets. */
        TEXT_ROWS: 1000000,
        /** Rows read from Parquet, Arrow and Avro: the data viewer's export row limit. */
        COLUMNAR_ROWS: Fmt.LIMITS.EXPORT_ROWS,
        /** Rows written to a spreadsheet file. */
        SHEET_ROWS: 100000,
        COLUMNS: 2000,
        /** Characters of text one writer produces (SQL has its own, lower limit). */
        OUTPUT_CHARS: 64 * MIB,
        SQL_CHARS: 50 * MIB,
        JSON_DEPTH: 64,
        JSON_NODES: 20000000,
        /** Longest text a spreadsheet cell may hold. */
        SHEET_CELL: 32767,
        /** Values of one column that are remembered to decide on an enum. */
        ENUM_MAX: 19,
    });

    const SAFE = 9007199254740991;
    const hex = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i++) s += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16); return s; };
    const isTs = (v) => typeof Fmt.isTimestamp === 'function' && Fmt.isTimestamp(v);

    class TableError extends Error {
        constructor(code, message) { super(message); this.name = 'TableError'; this.code = code; }
    }

    // ------------------------------------------------------------------ text decoding

    /** Decodes bytes to text: BOM first, then UTF-16 without a BOM by its NUL pattern, then strict UTF-8, else Windows-1252. */
    function decodeText(bytes) {
        const notes = [];
        const b = bytes;
        if (b.length >= 4 && b[0] === 0xff && b[1] === 0xfe && b[2] === 0 && b[3] === 0) throw new TableError('encoding', 'This file is UTF-32, which cannot be read here. Save it as UTF-8 or UTF-16 first.');
        if (b.length >= 2 && b[0] === 0xff && b[1] === 0xfe) return { text: new TextDecoder('utf-16le').decode(b.subarray(2)), encoding: 'UTF-16 LE', notes };
        if (b.length >= 2 && b[0] === 0xfe && b[1] === 0xff) return { text: new TextDecoder('utf-16be').decode(b.subarray(2)), encoding: 'UTF-16 BE', notes };
        if (b.length >= 3 && b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return { text: new TextDecoder('utf-8').decode(b.subarray(3)), encoding: 'UTF-8', notes };
        const sample = Math.min(b.length, 400);
        let even = 0; let odd = 0;
        for (let i = 0; i < sample; i++) if (b[i] === 0) { if (i % 2) odd++; else even++; }
        if (sample >= 8 && odd > sample / 8 && even === 0) return { text: new TextDecoder('utf-16le').decode(b), encoding: 'UTF-16 LE', notes };
        if (sample >= 8 && even > sample / 8 && odd === 0) return { text: new TextDecoder('utf-16be').decode(b), encoding: 'UTF-16 BE', notes };
        try {
            return { text: new TextDecoder('utf-8', { fatal: true }).decode(b), encoding: 'UTF-8', notes };
        } catch {
            notes.push('The file is not valid UTF-8, so it was read as Windows-1252 (which includes Latin-1). If accented letters look wrong, the original encoding is something else.');
            return { text: new TextDecoder('windows-1252').decode(b), encoding: 'Windows-1252', notes };
        }
    }

    // ------------------------------------------------------------------ delimited text

    /** Picks the delimiter of a CSV file from its first line (outside quotes). Falls back to a comma. */
    function detectDelimiter(text) {
        const counts = { ',': 0, ';': 0, '\t': 0, '|': 0 };
        let quoted = false;
        const end = Math.min(text.length, 8192);
        for (let i = 0; i < end; i++) {
            const c = text[i];
            if (c === '"') quoted = !quoted;
            else if (!quoted && (c === '\n' || c === '\r')) break;
            else if (!quoted && Object.prototype.hasOwnProperty.call(counts, c)) counts[c]++;
        }
        let best = ','; let n = 0;
        for (const d of [',', ';', '\t', '|']) if (counts[d] > n) { best = d; n = counts[d]; }
        return best;
    }

    /** RFC 4180 reader. Quoted cells may hold the delimiter and line breaks. Stops after maxRows rows. */
    function parseDelimited(text, delimiter, maxRows) {
        const rows = [];
        let row = [];
        let cell = '';
        let quoted = false;
        let wasQuoted = false;
        let truncated = false;
        let i = 0;
        const n = text.length;
        const finishRow = () => { row.push(cell); rows.push(row); row = []; cell = ''; wasQuoted = false; };
        while (i < n) {
            const c = text[i];
            if (quoted) {
                if (c === '"') {
                    if (text[i + 1] === '"') { cell += '"'; i += 2; continue; }
                    quoted = false; i++; continue;
                }
                cell += c; i++; continue;
            }
            if (c === '"' && cell === '' && !wasQuoted) { quoted = true; wasQuoted = true; i++; continue; }
            if (c === delimiter) { row.push(cell); cell = ''; wasQuoted = false; i++; continue; }
            if (c === '\n' || c === '\r') {
                if (c === '\r' && text[i + 1] === '\n') i++;
                i++;
                finishRow();
                if (rows.length >= maxRows) { truncated = i < n; return { rows, truncated, unterminated: false }; }
                continue;
            }
            cell += c; i++;
        }
        const unterminated = quoted;
        if (cell !== '' || row.length > 0 || wasQuoted) finishRow();
        return { rows, truncated, unterminated };
    }

    /** Unique, non-empty header names. Returns the names and how many were changed. */
    function cleanHeaders(raw, width) {
        const seen = new Set();
        const names = [];
        let changed = 0;
        for (let i = 0; i < width; i++) {
            let name = i < raw.length && raw[i] !== null && raw[i] !== undefined ? String(raw[i]) : '';
            if (name === '') { name = 'column_' + (i + 1); changed++; }
            let unique = name; let k = 2;
            while (seen.has(unique)) { unique = name + '_' + k++; }
            if (unique !== name) changed++;
            seen.add(unique);
            names.push(unique);
        }
        return { names, changed };
    }

    const INT_RE = /^-?(?:0|[1-9][0-9]*)$/;
    const DEC_RE = /^-?(?:0|[1-9][0-9]*)\.[0-9]+$/;

    /** Turns a column of text cells into numbers or booleans when every non-empty cell agrees. Returns the column type. */
    function guessColumn(rows, c) {
        let kind = null;
        for (let r = 0; r < rows.length; r++) {
            const v = rows[r][c];
            if (v === '' || v === undefined) continue;
            let k;
            if (INT_RE.test(v) && v !== '-0') k = 'int';
            else if (DEC_RE.test(v) && v.replace(/^-?0*\.?/, '').replace('.', '').replace(/0+$/, '').length <= 15) k = 'dec';
            else if (v === 'true' || v === 'false') k = 'bool';
            else return 'text';
            if (kind === null) kind = k;
            else if (kind !== k) { if ((kind === 'int' && k === 'dec') || (kind === 'dec' && k === 'int')) kind = 'dec'; else return 'text'; }
        }
        return kind === null ? 'empty' : kind;
    }

    /** Builds a model from delimited text rows (first row is the header). Types are guessed from the text. */
    function modelFromRows(table, notes) {
        const header = table[0] || [];
        let width = header.length;
        let ragged = 0;
        for (let r = 1; r < table.length; r++) { if (table[r].length > width) width = table[r].length; }
        let cut = false;
        if (width > LIMITS.COLUMNS) { width = LIMITS.COLUMNS; cut = true; }
        const { names, changed } = cleanHeaders(header, width);
        const body = table.slice(1);
        for (const row of body) {
            if (row.length !== width) ragged++;
            while (row.length < width) row.push('');
            if (row.length > width) row.length = width;
        }
        const kinds = [];
        for (let c = 0; c < width; c++) kinds.push(guessColumn(body, c));
        let typed = 0; let leadingZero = 0;
        for (let c = 0; c < width; c++) {
            const k = kinds[c];
            if (k === 'int' || k === 'dec') typed++;
            if (k === 'bool') typed++;
            for (let r = 0; r < body.length; r++) {
                const v = body[r][c];
                if (v === '') { body[r][c] = null; continue; }
                if (k === 'int') { const num = Number(v); body[r][c] = Math.abs(num) > SAFE ? BigInt(v) : num; }
                else if (k === 'dec') body[r][c] = Number(v);
                else if (k === 'bool') body[r][c] = v === 'true';
                else if (k === 'text' && /^-?0[0-9]/.test(v)) leadingZero++;
            }
        }
        if (changed) notes.push(changed + ' column name' + (changed === 1 ? ' was' : 's were') + ' empty or repeated and got a unique name.');
        if (ragged) notes.push(ragged + ' row' + (ragged === 1 ? ' had' : 's had') + ' a different number of cells than the header; short rows were filled with empty values' + (cut ? ' and cells past ' + LIMITS.COLUMNS + ' columns were dropped.' : '.'));
        else if (cut) notes.push('Only the first ' + LIMITS.COLUMNS + ' columns are read.');
        if (typed) notes.push('Text has no types. ' + typed + ' column' + (typed === 1 ? ' was' : 's were') + ' read as numbers or true/false because every filled cell looked like one. Everything else stays text, and values with leading zeros stay text' + (leadingZero ? ' (' + leadingZero + ' such values)' : '') + '.');
        return { names, hints: names.map(() => ({})), rows: body, notes, total: body.length, capped: false };
    }

    // ------------------------------------------------------------------ JSON reader

    /** Strict JSON reader. Objects become Maps (key order and keys like __proto__ survive), integers beyond 2^53 become BigInt. */
    function parseJson(text) {
        let i = 0;
        let nodes = 0;
        const n = text.length;
        const fail = (msg) => { throw new TableError('json', 'Invalid JSON at character ' + i + ': ' + msg); };
        const ws = () => { while (i < n) { const c = text.charCodeAt(i); if (c === 32 || c === 9 || c === 10 || c === 13) i++; else break; } };
        const value = (depth) => {
            if (depth > LIMITS.JSON_DEPTH) fail('nested more than ' + LIMITS.JSON_DEPTH + ' levels');
            if (++nodes > LIMITS.JSON_NODES) fail('too many values');
            ws();
            const c = text[i];
            if (c === '{') {
                i++;
                const map = new Map();
                ws();
                if (text[i] === '}') { i++; return map; }
                for (;;) {
                    ws();
                    if (text[i] !== '"') fail('expected a key');
                    const key = str();
                    ws();
                    if (text[i] !== ':') fail('expected a colon');
                    i++;
                    map.set(key, value(depth + 1));
                    ws();
                    if (text[i] === ',') { i++; continue; }
                    if (text[i] === '}') { i++; return map; }
                    fail('expected a comma or }');
                }
            }
            if (c === '[') {
                i++;
                const arr = [];
                ws();
                if (text[i] === ']') { i++; return arr; }
                for (;;) {
                    arr.push(value(depth + 1));
                    ws();
                    if (text[i] === ',') { i++; continue; }
                    if (text[i] === ']') { i++; return arr; }
                    fail('expected a comma or ]');
                }
            }
            if (c === '"') return str();
            if (text.startsWith('true', i)) { i += 4; return true; }
            if (text.startsWith('false', i)) { i += 5; return false; }
            if (text.startsWith('null', i)) { i += 4; return null; }
            const m = /^-?(?:0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?/.exec(text.slice(i, i + 400));
            if (!m) fail('unexpected character');
            i += m[0].length;
            if (!m[1] && !m[2]) { const num = Number(m[0]); return Math.abs(num) > SAFE ? BigInt(m[0]) : num; }
            return Number(m[0]);
        };
        const str = () => {
            i++;
            let out = '';
            let start = i;
            for (;;) {
                if (i >= n) fail('unterminated string');
                const c = text.charCodeAt(i);
                if (c === 34) { out += text.slice(start, i); i++; return out; }
                if (c < 32) fail('control character in a string');
                if (c === 92) {
                    out += text.slice(start, i);
                    const e = text[i + 1];
                    const simple = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };
                    if (Object.prototype.hasOwnProperty.call(simple, e)) { out += simple[e]; i += 2; }
                    else if (e === 'u' && /^[0-9a-fA-F]{4}$/.test(text.slice(i + 2, i + 6))) { out += String.fromCharCode(parseInt(text.slice(i + 2, i + 6), 16)); i += 6; }
                    else fail('bad escape');
                    start = i;
                } else i++;
            }
        };
        const v = value(0);
        ws();
        if (i < n) fail('extra text after the value');
        return v;
    }

    /** Builds a model from a list of JSON values: objects (Maps) become rows by key, arrays by position, scalars one "value" column. */
    function modelFromValues(items, notes) {
        const index = new Map();
        const names = [];
        let cut = false;
        let scalar = false; let positional = false; let objects = false;
        for (const item of items) {
            if (item instanceof Map) {
                objects = true;
                for (const k of item.keys()) {
                    if (!index.has(k)) { if (names.length >= LIMITS.COLUMNS) { cut = true; continue; } index.set(k, names.length); names.push(k); }
                }
            } else if (Array.isArray(item)) { positional = true; } else scalar = true;
        }
        if (!objects && positional) {
            let w = 0;
            for (const item of items) if (Array.isArray(item)) w = Math.max(w, item.length);
            w = Math.min(w, LIMITS.COLUMNS);
            for (let c = 0; c < w; c++) names.push('column_' + (c + 1));
        }
        if (!objects && !positional && scalar) names.push('value');
        const rows = items.map((item) => {
            const row = new Array(names.length);
            if (item instanceof Map) { for (const [k, v] of item) { const at = index.get(k); if (at !== undefined) row[at] = v; } }
            else if (Array.isArray(item) && !objects) { for (let c = 0; c < names.length; c++) row[c] = c < item.length ? item[c] : null; }
            else row[0] = item;
            return row;
        });
        if ((objects && (positional || scalar)) || (positional && scalar)) notes.push('The list mixes objects with other values. Values that are not objects were put in the first column.');
        if (cut) notes.push('Only the first ' + LIMITS.COLUMNS + ' different keys become columns.');
        return { names: cleanHeaders(names, names.length).names, hints: names.map(() => ({})), rows, notes, total: rows.length, capped: false };
    }

    // ------------------------------------------------------------------ value text

    const plain = (v) => (v !== null && v !== undefined && typeof v === 'object' && !(v instanceof Date) && !(v instanceof Uint8Array) && !isTs(v) && !(v instanceof Map) && !Array.isArray(v) ? Fmt.toPlain(v) : v);

    function newStats() {
        return { bigint: 0, nonFinite: 0, binary: 0, nested: 0, dates: 0, decimals: 0, nul: 0, formula: 0, nulls: 0, longCell: 0, objects: 0 };
    }

    const isHinted = (h, v) => h && (typeof v === 'number' || typeof v === 'bigint') && (h.decimalScale != null || h.timeUnit || h.durationUnit);

    /** JSON text of a value, with the stats updated for everything that does not survive as a JSON number, string or boolean. */
    function jsonText(v0, hint, stats, depth) {
        const v = plain(v0);
        if (v === null || v === undefined) return 'null';
        if (isHinted(hint, v)) { stats.decimals++; return JSON.stringify(Fmt.formatScalar(v, hint).text); }
        switch (typeof v) {
            case 'boolean': return v ? 'true' : 'false';
            case 'string': return JSON.stringify(v);
            case 'number':
                if (Number.isFinite(v)) return Object.is(v, -0) ? '-0' : String(v);
                stats.nonFinite++;
                return JSON.stringify(Number.isNaN(v) ? 'NaN' : v > 0 ? 'Infinity' : '-Infinity');
            case 'bigint':
                if (v >= BigInt(-SAFE) && v <= BigInt(SAFE)) return v.toString();
                stats.bigint++;
                return JSON.stringify(v.toString());
            default:
        }
        if (v instanceof Date) { stats.dates++; return Number.isNaN(v.getTime()) ? 'null' : JSON.stringify(v.toISOString()); }
        if (isTs(v)) { stats.dates++; return JSON.stringify(Fmt.formatScalar(v, hint || {}).text); }
        if (v instanceof Uint8Array) { stats.binary++; return JSON.stringify(hex(v)); }
        if (depth > LIMITS.JSON_DEPTH) return JSON.stringify('[nesting too deep]');
        if (Array.isArray(v)) return '[' + v.map((x) => jsonText(x, null, stats, depth + 1)).join(',') + ']';
        const entries = v instanceof Map ? Array.from(v) : Object.entries(v);
        return '{' + entries.map(([k, x]) => JSON.stringify(String(k)) + ':' + jsonText(x, null, stats, depth + 1)).join(',') + '}';
    }

    /** Plain text of a value for CSV, SQL text, Markdown and HTML. Null is the empty string. */
    function cellText(v0, hint, stats) {
        const v = plain(v0);
        if (v === null || v === undefined) { stats.nulls++; return ''; }
        if (typeof v === 'string') return v;
        if (v instanceof Uint8Array) { stats.binary++; return hex(v); }
        if (typeof v === 'object' && !(v instanceof Date) && !isTs(v)) { stats.nested++; return jsonText(v, null, stats, 0); }
        if (v instanceof Date) { stats.dates++; return Number.isNaN(v.getTime()) ? '' : v.toISOString(); }
        if (isTs(v) || isHinted(hint, v)) { if (isTs(v)) stats.dates++; else stats.decimals++; return Fmt.formatScalar(v, hint || {}).text; }
        if (typeof v === 'number' && !Number.isFinite(v)) stats.nonFinite++;
        return Fmt.formatScalar(v, hint || {}).text;
    }

    // ------------------------------------------------------------------ writers

    /** Collects text up to a character limit. */
    function sink(limit) {
        const parts = [];
        let size = 0;
        return {
            full() { return size >= limit; },
            push(s) { parts.push(s); size += s.length; },
            text() { return parts.join(''); },
        };
    }

    const FORMULA_RE = /^[=@\t\r]|^[+-](?![0-9.])/;

    function result(out, written, model, stats, extra) {
        return { text: out.text(), written, capped: written < model.rows.length, stats, extra: extra || {} };
    }

    /** CSV or TSV text. Text a spreadsheet would run as a formula gets a leading apostrophe. */
    function writeDelimited(model, delimiter) {
        const stats = newStats();
        const out = sink(LIMITS.OUTPUT_CHARS);
        const quoteIf = (text) => {
            if (delimiter === '\t') return text.replace(/\t/g, ' ').replace(/\r\n|\r|\n/g, ' ');
            return /["\r\n]/.test(text) || text.includes(delimiter) ? '"' + text.replace(/"/g, '""') + '"' : text;
        };
        const guard = (text, v) => {
            if (typeof v === 'string' && FORMULA_RE.test(text)) { stats.formula++; return "'" + text; }
            return text;
        };
        out.push(model.names.map((n) => quoteIf(guard(n, n))).join(delimiter) + '\r\n');
        let written = 0;
        let tabbed = 0;
        for (const row of model.rows) {
            if (out.full()) break;
            const cells = new Array(model.names.length);
            for (let c = 0; c < cells.length; c++) {
                const raw = plain(row[c]);
                let text = cellText(raw, model.hints[c], stats);
                if (delimiter === '\t' && /[\t\r\n]/.test(text)) tabbed++;
                text = guard(text, raw);
                cells[c] = quoteIf(text);
            }
            out.push(cells.join(delimiter) + '\r\n');
            written++;
        }
        return result(out, written, model, stats, { tabbed });
    }

    /** Distinct keys of a model for JSON objects: column names are already unique. */
    function writeJson(model) {
        const stats = newStats();
        const out = sink(LIMITS.OUTPUT_CHARS);
        const keys = model.names.map((n) => JSON.stringify(n));
        out.push('[');
        let written = 0;
        for (const row of model.rows) {
            if (out.full()) break;
            const fields = [];
            for (let c = 0; c < keys.length; c++) fields.push(keys[c] + ':' + jsonText(row[c], model.hints[c], stats, 0));
            out.push((written ? ',\n  ' : '\n  ') + '{' + fields.join(',') + '}');
            written++;
        }
        out.push(written ? '\n]\n' : ']\n');
        return result(out, written, model, stats);
    }

    function writeJsonl(model) {
        const stats = newStats();
        const out = sink(LIMITS.OUTPUT_CHARS);
        const keys = model.names.map((n) => JSON.stringify(n));
        let written = 0;
        for (const row of model.rows) {
            if (out.full()) break;
            const fields = [];
            for (let c = 0; c < keys.length; c++) fields.push(keys[c] + ':' + jsonText(row[c], model.hints[c], stats, 0));
            out.push('{' + fields.join(',') + '}\n');
            written++;
        }
        return result(out, written, model, stats);
    }

    const mdEscape = (s) => s.replace(/[\\|`*_[\]<&~]/g, (m) => '\\' + m).replace(/\r\n|\r|\n/g, '<br>');
    const htmlEscape = (s) => s.replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m]);

    function writeMarkdown(model) {
        const stats = newStats();
        const out = sink(LIMITS.OUTPUT_CHARS);
        out.push('| ' + model.names.map(mdEscape).join(' | ') + ' |\n| ' + model.names.map(() => '---').join(' | ') + ' |\n');
        let written = 0;
        for (const row of model.rows) {
            if (out.full()) break;
            out.push('| ' + model.names.map((_n, c) => mdEscape(cellText(row[c], model.hints[c], stats))).join(' | ') + ' |\n');
            written++;
        }
        return result(out, written, model, stats);
    }

    function writeHtml(model) {
        const stats = newStats();
        const out = sink(LIMITS.OUTPUT_CHARS);
        out.push('<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>Table</title>\n</head>\n<body>\n<table>\n<thead>\n<tr>' + model.names.map((n) => '<th scope="col">' + htmlEscape(n) + '</th>').join('') + '</tr>\n</thead>\n<tbody>\n');
        let written = 0;
        for (const row of model.rows) {
            if (out.full()) break;
            out.push('<tr>' + model.names.map((_n, c) => '<td>' + htmlEscape(cellText(row[c], model.hints[c], stats)) + '</td>').join('') + '</tr>\n');
            written++;
        }
        out.push('</tbody>\n</table>\n</body>\n</html>\n');
        return result(out, written, model, stats);
    }

    // ------------------------------------------------------------------ SQL

    // eslint-disable-next-line no-control-regex -- NUL cannot be quoted in SQL
    const quoteIdent = (name) => '"' + String(name).replace(/\u0000/g, '').replace(/"/g, '""') + '"';

    /** The SQL column type for a model column, from the values present. */
    function sqlTypeOf(model, c) {
        let kind = null;
        const merge = (k) => { kind = kind === null || kind === k ? k : (kind === 'INTEGER' && k === 'REAL') || (kind === 'REAL' && k === 'INTEGER') ? 'REAL' : 'TEXT'; };
        for (const row of model.rows) {
            const v = plain(row[c]);
            if (v === null || v === undefined) continue;
            if (isHinted(model.hints[c], v)) merge('TEXT');
            else if (typeof v === 'bigint' || typeof v === 'boolean') merge('INTEGER');
            else if (typeof v === 'number') merge(Number.isInteger(v) ? 'INTEGER' : 'REAL');
            else if (v instanceof Uint8Array) merge('BLOB');
            else merge('TEXT');
            if (kind === 'TEXT') break;
        }
        return kind || 'TEXT';
    }

    /** One SQL literal. */
    function sqlLiteral(v0, hint, stats) {
        const v = plain(v0);
        if (v === null || v === undefined) return 'NULL';
        if (isHinted(hint, v)) { stats.decimals++; return "'" + Fmt.formatScalar(v, hint).text.replace(/'/g, "''") + "'"; }
        if (typeof v === 'boolean') { stats.bools = (stats.bools || 0) + 1; return v ? '1' : '0'; }
        if (typeof v === 'bigint') return v.toString();
        if (typeof v === 'number') {
            if (Number.isNaN(v)) { stats.nonFinite++; return 'NULL'; }
            if (!Number.isFinite(v)) { stats.nonFinite++; return v > 0 ? '9e999' : '-9e999'; }
            return String(v);
        }
        if (v instanceof Uint8Array) return "X'" + hex(v) + "'";
        const text = cellText(v, hint, stats);
        // eslint-disable-next-line no-control-regex -- NUL cannot be written in an SQL text literal
        const clean = text.indexOf('\u0000') >= 0 ? (stats.nul++, text.replace(/\u0000/g, '')) : text;
        return "'" + clean.replace(/'/g, "''") + "'";
    }

    /** CREATE TABLE plus INSERT statements for a model. Stops at the SQL size limit. */
    function writeSql(model, tableName) {
        const stats = newStats();
        const out = sink(LIMITS.SQL_CHARS);
        const table = quoteIdent(tableName || 'data');
        const cols = model.names.map(quoteIdent);
        out.push('BEGIN TRANSACTION;\nCREATE TABLE ' + table + ' (' + cols.map((c, i) => c + ' ' + sqlTypeOf(model, i)).join(', ') + ');\n');
        let written = 0;
        const batch = [];
        const flush = () => { if (batch.length) { out.push('INSERT INTO ' + table + ' (' + cols.join(', ') + ') VALUES\n' + batch.join(',\n') + ';\n'); batch.length = 0; } };
        for (const row of model.rows) {
            if (out.full()) break;
            batch.push('(' + model.names.map((_n, c) => sqlLiteral(row[c], model.hints[c], stats)).join(', ') + ')');
            written++;
            if (batch.length >= 100) flush();
        }
        flush();
        out.push('COMMIT;\n');
        return result(out, written, model, stats);
    }

    return {
        LIMITS, TableError, SAFE, newStats, hex, plain,
        decodeText, detectDelimiter, parseDelimited, cleanHeaders, modelFromRows, parseJson, modelFromValues,
        jsonText, cellText, sink, quoteIdent, sqlLiteral, sqlTypeOf,
        writeDelimited, writeJson, writeJsonl, writeMarkdown, writeHtml, writeSql,
    };
});
