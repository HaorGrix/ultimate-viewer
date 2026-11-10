/* Report converters, part 1: the shared report model, the adapters that turn each viewer's display model into it, the writers
 * (JSON, text, CSV) and the key-material filter. A report is { format, title, summary: [[label, value]], sections: [{ title, note,
 * columns, rows }], notes: [text], warnings: [text] }. Every value is cut to a length cap, sections and rows are capped, and any text
 * that looks like private key material (a PEM private key block, an age secret key, a long base64 run after a key label) is replaced
 * before anything is written. Nothing here reads a file or runs anything from one.
 * Classic script (window.UVReportCore) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVReportCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const LIMITS = Object.freeze({ MAX_BYTES: 192 * 1024 * 1024, MAX_ROWS: 20000, MAX_SECTIONS: 200, MAX_TEXT: 2000, MAX_DEPTH: 6 });

    class ReportError extends Error { constructor(message, code) { super(message); this.name = 'ReportError'; this.code = code || 'invalid'; } }
    const fail = (message, code) => { throw new ReportError(message, code); };

    const REDACTED = '[private key material removed]';
    const PEM_PRIVATE = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY[A-Z0-9 ]*-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY[A-Z0-9 ]*-----|$)/g;
    const AGE_SECRET = /AGE-SECRET-KEY-[A-Z0-9]+/gi;
    const AGE_PLUGIN_SECRET = /AGE-PLUGIN-[A-Z0-9]*-[A-Z0-9]+/g;
    const LABELLED_KEY = /((?:private|secret|d|p|q|dp|dq|qi|priv)[ _-]?(?:key|exponent)?\s*[:=]\s*)(?:0x)?[A-Fa-f0-9:]{32,}/gi;

    /** Text with private key material replaced and control characters turned into spaces, cut to the text cap. */
    function safeText(value) {
        let s = value === null || value === undefined ? '' : String(value);
        s = s.replace(PEM_PRIVATE, REDACTED).replace(AGE_SECRET, REDACTED).replace(AGE_PLUGIN_SECRET, REDACTED).replace(LABELLED_KEY, '$1' + REDACTED);
        // eslint-disable-next-line no-control-regex
        s = s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ');
        return s.length > LIMITS.MAX_TEXT ? s.slice(0, LIMITS.MAX_TEXT) + '...' : s;
    }

    const cell = (v) => (typeof v === 'number' || typeof v === 'boolean' ? v : safeText(v));
    const pair = (p) => (Array.isArray(p) ? [safeText(p[0]), safeText(p[1])] : null);

    function newReport(format, title) {
        return { format: safeText(format), title: safeText(title || format), summary: [], sections: [], notes: [], warnings: [] };
    }

    function addSection(report, title, columns, rows, note) {
        if (report.sections.length >= LIMITS.MAX_SECTIONS) return;
        const list = Array.isArray(rows) ? rows : [];
        const cols = (columns || []).map(safeText);
        const kept = list.slice(0, LIMITS.MAX_ROWS).map((r) => (Array.isArray(r) ? r : [r]).map(cell));
        const more = list.length > kept.length ? 'Showing the first ' + kept.length + ' of ' + list.length + ' rows.' : '';
        report.sections.push({ title: safeText(title), note: safeText([note, more].filter(Boolean).join(' ')), columns: cols, rows: kept });
    }

    // ------------------------------------------------------------------ adapters from the viewer models

    const warningText = (w) => (w && typeof w === 'object' ? (w.level ? w.level + ': ' : '') + w.text : w);

    /** ml/*: { format, summary, sections: [{ title, note, columns, rows, pre }], warnings: [{ level, text }] } */
    function fromMl(m) {
        const r = newReport(m.format, m.format);
        r.summary = (m.summary || []).map(pair).filter(Boolean);
        for (const s of m.sections || []) addSection(r, s.title, s.columns, s.rows || (s.pre ? [[s.pre]] : []), s.note);
        r.warnings = (m.warnings || []).map((w) => safeText(warningText(w)));
        return r;
    }

    /** Tables in the bin and misc shapes: { title, columns, rows, total?, note?, truncated? }. */
    function fromTables(r, tables) {
        for (const t of tables || []) {
            const note = [t.note, t.truncated ? 'The list was cut.' : ''].filter(Boolean).join(' ');
            addSection(r, t.title || t.name, t.columns, t.rows, note);
        }
    }

    /** binaries/*: { format, summary: [[k, v]], tables, notes } */
    function fromBin(m) {
        const r = newReport(m.format, m.format);
        r.summary = (m.summary || []).map(pair).filter(Boolean);
        fromTables(r, m.tables);
        r.notes = (m.notes || []).map(safeText);
        return r;
    }

    /** misc/* and streams/*: { title, rows: [[k, v]], tables, notes } */
    function fromMisc(m) {
        const r = newReport(m.title, m.title);
        r.summary = (m.rows || []).map(pair).filter(Boolean);
        fromTables(r, m.tables);
        r.notes = (m.notes || []).map(safeText);
        return r;
    }

    /** packages/*: { format, title, info: [[k, v]], sections, notes } */
    function fromPkg(m) {
        const r = newReport(m.format, m.title);
        r.summary = (m.info || []).map(pair).filter(Boolean);
        fromTables(r, m.sections);
        r.notes = (m.notes || []).map(safeText);
        return r;
    }

    /** statdb/*: { format, title, meta, notes, tables: [{ name, variables, rows, totalRows }] } */
    function fromStat(m) {
        const r = newReport(m.format, m.title);
        r.summary = (m.meta || []).map(pair).filter(Boolean);
        for (const t of m.tables || []) {
            const names = (t.variables || []).map((v) => (typeof v === 'string' ? v : v.name));
            const note = t.rowsNote || (Number.isFinite(t.totalRows) && t.totalRows > (t.rows || []).length ? 'The viewer reads the first ' + t.rows.length + ' of ' + t.totalRows + ' rows.' : '');
            addSection(r, t.name, names, t.rows, note);
        }
        r.notes = (m.notes || []).map(safeText);
        return r;
    }

    /** crypto/*: { title, items: [{ heading, status, rows: [{ k, v }], lines, notes }], notes } */
    function fromCrypto(m) {
        const r = newReport(m.title, m.title);
        for (const item of m.items || []) {
            addSection(r, item.heading + (item.status && item.status.text ? ' (' + item.status.text + ')' : ''), ['Field', 'Value'], (item.rows || []).map((row) => [row.k, row.v]), (item.notes || []).join(' '));
            if ((item.lines || []).length) addSection(r, item.heading + ': details', ['Line'], item.lines.map((l) => [l]));
        }
        r.notes = (m.notes || []).map(safeText);
        if (m.error) r.warnings.push(safeText(m.error));
        return r;
    }

    /** sci/*: { format, title, summary, notes, root } with a node tree; one row per node. */
    function fromSci(m) {
        const r = newReport(m.format, m.title || m.format);
        r.summary = (m.summary || []).map(pair).filter(Boolean);
        const rows = [];
        const walk = (node, depth) => {
            if (rows.length >= LIMITS.MAX_ROWS || depth > 64) return;
            rows.push([node.path || '/', node.kind, node.dtype || '', Array.isArray(node.dims) ? node.dims.join(' x ') : '', (node.attrs || []).map((a) => a.name + '=' + a.value).join('; ')]);
            for (const c of node.children || []) walk(c, depth + 1);
        };
        if (m.root) walk(m.root, 0);
        addSection(r, 'Structure', ['Path', 'Kind', 'Type', 'Dimensions', 'Attributes'], rows, m.truncated ? 'The viewer cut the tree.' : '');
        r.notes = (m.notes || []).map(safeText);
        return r;
    }

    /** A plain object (STEP header, IGES counts, DWG tag, USD prims): scalars become the summary, lists and maps become sections. */
    function fromObject(title, obj) {
        const r = newReport(title, title);
        const seen = new Set();
        const rowsFor = (value, depth) => {
            const out = [];
            const walk = (v, path, d) => {
                if (out.length >= LIMITS.MAX_ROWS || d > LIMITS.MAX_DEPTH) return;
                if (v === null || v === undefined || typeof v !== 'object') { out.push([path, v]); return; }
                if (seen.has(v)) return;
                seen.add(v);
                const entries = Array.isArray(v) ? v.map((x, i) => [String(i), x]) : Object.entries(v);
                for (const [k, x] of entries) walk(x, path ? path + '.' + k : k, d + 1);
                seen.delete(v);
            };
            walk(value, '', depth);
            return out;
        };
        const rows = rowsFor(obj, 0);
        addSection(r, 'Details', ['Field', 'Value'], rows.length ? rows : [['(none)', '']]);
        return r;
    }

    // ------------------------------------------------------------------ writers

    function toJson(report) {
        return JSON.stringify(report, null, 2) + '\n';
    }

    function toText(report) {
        const out = [report.title];
        out.push('='.repeat(Math.min(report.title.length, 72)), '');
        if (report.format && report.format !== report.title) out.push('Format: ' + report.format);
        for (const [k, v] of report.summary) out.push(k + ': ' + v);
        for (const s of report.sections) {
            out.push('', s.title, '-'.repeat(Math.min(s.title.length, 72)));
            if (s.note) out.push(s.note);
            if (s.columns.length) out.push(s.columns.join(' | '));
            for (const row of s.rows) out.push(row.join(' | '));
        }
        if (report.warnings.length) out.push('', 'Warnings', ...report.warnings.map((w) => '- ' + w));
        if (report.notes.length) out.push('', 'Notes', ...report.notes.map((n) => '- ' + n));
        return out.join('\n') + '\n';
    }

    /** RFC 4180 CSV with CRLF line ends; a cell that starts with = + - or @ is prefixed so a spreadsheet does not run it as a formula. */
    function csvCell(v) {
        let s = v === null || v === undefined ? '' : String(v);
        if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
        return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }
    const toCsv = (columns, rows) => [columns].concat(rows).map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

    const utf8 = (text) => new TextEncoder().encode(text);

    return { LIMITS, ReportError, fail, REDACTED, safeText, newReport, addSection, fromMl, fromBin, fromMisc, fromPkg, fromStat, fromCrypto, fromSci, fromObject, toJson, toText, toCsv, csvCell, utf8 };
});
