/* CSV and TSV dialect: which encoding the bytes use, which character separates fields, which character quotes them,
 * and whether the first row is a header. Pure logic with no DOM. A non-default dialect is only ever used to READ the
 * file: the text is converted to plain comma-separated text in memory and shown read-only, and the file on disk is
 * never rewritten (see spreadsheetView.js).
 * Loaded as a classic script (window.UVCsvDialect) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVCsvDialect = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** Encodings offered; every label is one TextDecoder understands. 'auto' keeps the viewer's own rule. */
    const ENCODINGS = Object.freeze([
        'auto', 'utf-8', 'utf-16le', 'utf-16be', 'windows-1252', 'windows-1250', 'windows-1251', 'iso-8859-2', 'iso-8859-15', 'koi8-r',
        'gbk', 'gb18030', 'big5', 'shift_jis', 'euc-jp', 'euc-kr',
    ]);
    const DELIMITERS = Object.freeze({ comma: ',', semicolon: ';', tab: '\t', pipe: '|' });
    const QUOTES = Object.freeze({ double: '"', single: "'", none: '' });
    const LIMITS = Object.freeze({ MAX_ROWS: 1048576, MAX_COLS: 16384, MAX_CELLS: 20000000, SAMPLE_CHARS: 65536 });

    const defaults = () => ({ encoding: 'auto', delimiter: 'auto', custom: '', quote: 'double', header: 'auto' });
    const isDefault = (d) => d.encoding === 'auto' && d.delimiter === 'auto' && d.quote === 'double' && d.header === 'auto';

    /** A clean dialect from untrusted input (remembered state); unknown values fall back to the defaults. */
    function sanitize(raw) {
        const out = defaults();
        if (!raw || typeof raw !== 'object') return out;
        if (ENCODINGS.includes(raw.encoding)) out.encoding = raw.encoding;
        if (raw.delimiter === 'auto' || raw.delimiter === 'custom' || Object.prototype.hasOwnProperty.call(DELIMITERS, raw.delimiter)) out.delimiter = raw.delimiter;
        if (typeof raw.custom === 'string' && raw.custom.length === 1 && raw.custom !== '\n' && raw.custom !== '\r') out.custom = raw.custom;
        if (out.delimiter === 'custom' && out.custom === '') out.delimiter = 'auto';
        if (Object.prototype.hasOwnProperty.call(QUOTES, raw.quote)) out.quote = raw.quote;
        if (raw.header === 'yes' || raw.header === 'no' || raw.header === 'auto') out.header = raw.header;
        return out;
    }

    /** Decodes bytes with a chosen encoding. 'auto' is not handled here (the viewer's own decoder does that). */
    function decode(bytes, encoding) {
        if (!ENCODINGS.includes(encoding) || encoding === 'auto') throw new Error('Unknown encoding');
        let start = 0;
        if (encoding === 'utf-8' && bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) start = 3;
        if (encoding === 'utf-16le' && bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) start = 2;
        if (encoding === 'utf-16be' && bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) start = 2;
        const text = new TextDecoder(encoding, { fatal: false }).decode(bytes.subarray(start));
        let bad = 0;
        for (let i = text.indexOf('�'); i >= 0 && bad < 1000; i = text.indexOf('�', i + 1)) bad += 1;
        return { text, replaced: bad };
    }

    /** The delimiter that splits the first lines into the same number of fields most consistently; a comma when nothing fits. */
    function detectDelimiter(text, quote) {
        const sample = text.slice(0, LIMITS.SAMPLE_CHARS);
        const q = quote === undefined ? '"' : quote;
        let best = ',';
        let bestScore = 0;
        for (const d of Object.values(DELIMITERS)) {
            const counts = [];
            let count = 0;
            let inQuote = false;
            for (let i = 0; i < sample.length && counts.length < 30; i++) {
                const c = sample[i];
                if (q && c === q) inQuote = !inQuote;
                else if (!inQuote && c === d) count += 1;
                else if (!inQuote && c === '\n') { counts.push(count); count = 0; }
            }
            const rows = counts.filter((n) => n > 0);
            if (rows.length === 0) continue;
            const mode = rows.sort((a, b) => a - b)[Math.floor(rows.length / 2)];
            const agree = rows.filter((n) => n === mode).length;
            const score = agree * 1000 + mode;
            if (score > bestScore) { bestScore = score; best = d; }
        }
        return best;
    }

    /**
     * Splits text into rows of fields. Quoted fields may hold the delimiter and line breaks; a doubled quote is one quote.
     * @returns {{ rows: string[][], truncated: boolean }}
     */
    function parse(text, delimiter, quote, limits) {
        const max = Object.assign({}, LIMITS, limits);
        const rows = [];
        let row = [];
        let field = '';
        let inQuote = false;
        let atStart = true;
        let cells = 0;
        let truncated = false;
        const endRow = () => {
            row.push(field);
            field = '';
            cells += row.length;
            rows.push(row.length > max.MAX_COLS ? row.slice(0, max.MAX_COLS) : row);
            row = [];
            atStart = true;
            if (rows.length >= max.MAX_ROWS || cells >= max.MAX_CELLS) truncated = true;
        };
        for (let i = 0; i < text.length && !truncated; i++) {
            const c = text[i];
            if (inQuote) {
                if (c === quote) {
                    if (text[i + 1] === quote) { field += quote; i += 1; } else inQuote = false;
                } else field += c;
            } else if (quote && c === quote && atStart) { inQuote = true; atStart = false; }
            else if (c === delimiter) { row.push(field); field = ''; atStart = true; }
            else if (c === '\n' || c === '\r') {
                if (c === '\r' && text[i + 1] === '\n') i += 1;
                endRow();
            } else { field += c; atStart = false; }
        }
        if (!truncated && (field !== '' || row.length > 0)) endRow();
        return { rows, truncated };
    }

    const needsQuote = (v) => /[",\r\n]/.test(v);
    /** Rows as comma-separated text with double quotes and \n line ends: the shape the spreadsheet reader expects. */
    function toCanonical(rows) {
        return rows.map((r) => r.map((v) => (needsQuote(v) ? '"' + v.replace(/"/g, '""') + '"' : v)).join(',')).join('\n');
    }

    /** The delimiter character a dialect means for this text. */
    function delimiterFor(dialect, text, ext) {
        if (dialect.delimiter === 'custom') return dialect.custom;
        if (dialect.delimiter !== 'auto') return DELIMITERS[dialect.delimiter];
        if (ext === 'tsv') return '\t';
        return detectDelimiter(text, QUOTES[dialect.quote]);
    }

    /** True when the first row looks like column titles: no cell reads as a number and the titles differ. */
    function looksLikeHeader(rows) {
        if (rows.length < 2) return false;
        const first = rows[0];
        if (first.some((v) => v.trim() === '' || /^[+-]?\d+(\.\d+)?$/.test(v.trim()))) return false;
        return new Set(first).size === first.length;
    }

    /**
     * Applies a dialect to bytes.
     * @returns {{ text: string, rows: string[][], delimiter: string, header: boolean, replaced: number, truncated: boolean }} `text` is canonical comma-separated text
     */
    function apply(bytes, dialect, decodeAuto, ext) {
        const decoded = dialect.encoding === 'auto' ? { text: decodeAuto(bytes), replaced: 0 } : decode(bytes, dialect.encoding);
        const delimiter = delimiterFor(dialect, decoded.text, ext);
        const parsed = parse(decoded.text, delimiter, QUOTES[dialect.quote]);
        const header = dialect.header === 'yes' ? true : dialect.header === 'no' ? false : looksLikeHeader(parsed.rows);
        return { text: toCanonical(parsed.rows), rows: parsed.rows, delimiter, header, replaced: decoded.replaced, truncated: parsed.truncated };
    }

    return { ENCODINGS, DELIMITERS, QUOTES, LIMITS, defaults, isDefault, sanitize, decode, detectDelimiter, parse, toCanonical, delimiterFor, looksLikeHeader, apply };
});
