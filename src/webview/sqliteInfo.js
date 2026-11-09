/* SQLite extras with no DOM: the read-only pragmas behind the Info tab, how their answers are shown, the integrity-check
 * summary, and JSON formatting for the cell detail panel. sqliteView.js draws them.
 * Loaded as a classic script (window.UVSqliteInfo) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVSqliteInfo = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** Pragmas read for the Info tab, in display order. Each one is on the read-only list in sqliteCore.js. */
    const INFO_PRAGMAS = ['page_size', 'page_count', 'freelist_count', 'encoding', 'user_version', 'application_id', 'schema_version', 'journal_mode'];

    /** JSON text longer than this is shown as it is, because formatting it would hold a second copy in the page. */
    const MAX_JSON_CHARS = 1000000;
    /** At most this many integrity problems are listed. */
    const MAX_PROBLEMS = 20;

    /** The single value a one-row, one-column pragma answer holds, or null. */
    function firstValue(result) {
        return result && Array.isArray(result.rows) && result.rows.length && Array.isArray(result.rows[0]) ? result.rows[0][0] : null;
    }

    /** Names the file ids stored in application_id that are well known; other values are shown as hex. */
    function describeApplicationId(value) {
        const known = { 0x47504b47: 'GeoPackage (GPKG)', 0x47503130: 'GeoPackage 1.0 (GP10)', 0x47503131: 'GeoPackage 1.1 (GP11)' };
        const n = Number(value);
        if (!Number.isFinite(n) || n === 0) return '0';
        const unsigned = n >>> 0;
        const label = known[unsigned];
        return label ? `${n} (0x${unsigned.toString(16).toUpperCase()}, ${label})` : `${n} (0x${unsigned.toString(16).toUpperCase()})`;
    }

    /**
     * The rows of the Info table: { key, label, value } with plain English labels. `answers` maps a pragma name to the
     * value it returned; a missing answer is shown as an empty value rather than guessed.
     * @param {Record<string, unknown>} answers
     * @param {(bytes: number) => string} formatBytes
     */
    function infoRows(answers, formatBytes) {
        const get = (k) => (answers[k] === undefined || answers[k] === null ? '' : answers[k]);
        const pageSize = Number(answers.page_size);
        const pageCount = Number(answers.page_count);
        const size = Number.isFinite(pageSize) && Number.isFinite(pageCount) ? formatBytes(pageSize * pageCount) : '';
        const free = Number(answers.freelist_count);
        const freeBytes = Number.isFinite(free) && Number.isFinite(pageSize) ? ` (${formatBytes(free * pageSize)})` : '';
        return [
            { key: 'page_size', label: 'Page size', value: get('page_size') === '' ? '' : `${get('page_size')} bytes` },
            { key: 'page_count', label: 'Pages', value: String(get('page_count')) },
            { key: 'size', label: 'Size of all pages', value: size },
            { key: 'freelist_count', label: 'Unused pages', value: get('freelist_count') === '' ? '' : `${get('freelist_count')}${freeBytes}` },
            { key: 'encoding', label: 'Text encoding', value: String(get('encoding')) },
            { key: 'user_version', label: 'User version', value: String(get('user_version')) },
            { key: 'application_id', label: 'Application ID', value: get('application_id') === '' ? '' : describeApplicationId(get('application_id')) },
            { key: 'schema_version', label: 'Schema version', value: String(get('schema_version')) },
            { key: 'journal_mode', label: 'Journal mode', value: String(get('journal_mode')) },
        ];
    }

    /**
     * What `PRAGMA integrity_check` returned: { ok: true } for the single row "ok", otherwise the problems (at most
     * MAX_PROBLEMS) and whether more were cut.
     * @param {{ rows: unknown[][], truncated?: boolean }} result
     */
    function integritySummary(result) {
        const messages = (result.rows || []).map((r) => String(r[0]));
        if (messages.length === 1 && messages[0] === 'ok') return { ok: true, problems: [], more: false };
        return { ok: false, problems: messages.slice(0, MAX_PROBLEMS), more: messages.length > MAX_PROBLEMS || Boolean(result.truncated) };
    }

    /**
     * Pretty JSON for a text cell, or null when the text is not a JSON object or array, is too long, or has been cut short.
     * Plain numbers and strings are left as they are because formatting them adds nothing.
     */
    function prettyJson(text) {
        if (typeof text !== 'string' || text.length > MAX_JSON_CHARS) return null;
        const trimmed = text.trim();
        if (!(trimmed.startsWith('{') && trimmed.endsWith('}')) && !(trimmed.startsWith('[') && trimmed.endsWith(']'))) return null;
        try {
            return JSON.stringify(JSON.parse(trimmed), null, 2);
        } catch {
            return null;
        }
    }

    return { INFO_PRAGMAS, MAX_JSON_CHARS, MAX_PROBLEMS, firstValue, describeApplicationId, infoRows, integritySummary, prettyJson };
});
