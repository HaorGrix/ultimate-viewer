/* Ask AI: turns a selection into a context object and a prompt. Pure functions with no DOM and no vscode API, so
 * the page, the extension host and the unit tests share one implementation (a UMD module like printCore.js).
 *
 * Context object: { text, kind, location, originalChars? }
 *   text           the selected text, already capped (see truncate)
 *   kind           what produced it: 'pdf', 'word', 'spreadsheet', 'csv', 'markdown', 'text', 'hex', 'image', 'pptx',
 *                  'archive', 'sqlite', 'data', 'notebook' or 'document'
 *   location       a flat object of strings and numbers (see describeLocation for the fields of each kind)
 *   originalChars  set only when the text was cut: the length before cutting
 *
 * The prompt format is fixed (documentation/AI-Agent-Integration.md section 4):
 *   Context from <path> (<type>; <location>)
 *   <<< untrusted document text >>>
 *   <selected text>
 *   <<< end >>>
 *   Task: <task>
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVAiContext = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const START_MARKER = '<<< untrusted document text >>>';
    const END_MARKER = '<<< end >>>';
    const DEFAULT_MAX_CHARS = 20000;
    const MIN_MAX_CHARS = 500;
    const MAX_MAX_CHARS = 200000;
    const MAX_CUSTOM_PROMPT = 2000;
    const MAX_PATH_CHARS = 400;
    const MAX_LOCATION_KEYS = 16;
    const MAX_LOCATION_STRING = 500;

    const KINDS = ['pdf', 'word', 'spreadsheet', 'csv', 'markdown', 'text', 'hex', 'image', 'pptx', 'archive', 'sqlite', 'data', 'notebook', 'document'];
    const ACTIONS = ['explain', 'improve', 'summarize', 'translate', 'ask'];

    const TYPE_LABELS = {
        pdf: 'PDF', word: 'Word document', spreadsheet: 'spreadsheet', csv: 'CSV file', markdown: 'Markdown', text: 'text file',
        hex: 'binary file, hex view', image: 'image', pptx: 'PowerPoint presentation', archive: 'archive', sqlite: 'SQLite database',
        data: 'data file', notebook: 'notebook', document: 'document',
    };

    /** The most characters one excerpt may hold: the setting, clamped to a sane range, defaulting to 20,000. */
    function clampMaxChars(value) {
        const n = Number(value);
        if (!Number.isFinite(n)) return DEFAULT_MAX_CHARS;
        return Math.min(MAX_MAX_CHARS, Math.max(MIN_MAX_CHARS, Math.floor(n)));
    }

    /**
     * Makes the text unable to close or reopen the untrusted block: every run of three or more angle brackets gets a
     * zero width space between its characters, so no variant of the end marker can match, while the text stays readable.
     */
    function neutralizeMarkers(text) {
        const split = (run) => Array.from(run).join('\u200b');
        return String(text).replace(/<{3,}/g, split).replace(/>{3,}/g, split);
    }

    /** One line of plain text: control characters and line breaks become spaces, cut to `max` characters. */
    // eslint-disable-next-line no-control-regex
    const oneLine = (value, max) => String(value).replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim().slice(0, max);

    const isHighSurrogate = (code) => code >= 0xd800 && code <= 0xdbff;

    /**
     * Cuts text to at most `max` characters at a boundary: a line break or a space in the last fifth of the allowance,
     * else a character (never between the two halves of an emoji).
     * Returns { text, truncated, boundary, originalChars }.
     */
    function truncate(text, max) {
        const source = String(text);
        const limit = clampMaxChars(max);
        if (source.length <= limit) return { text: source, truncated: false, boundary: null, originalChars: source.length };
        let cut = limit;
        const floor = Math.floor(limit * 0.8);
        const newline = source.lastIndexOf('\n', cut);
        let boundary = 'character';
        if (newline >= floor) { cut = newline; boundary = 'line'; } else {
            let space = -1;
            for (let i = cut; i >= floor; i--) if (/\s/.test(source[i])) { space = i; break; }
            if (space >= 0) { cut = space; boundary = 'word'; }
        }
        if (boundary === 'character' && isHighSurrogate(source.charCodeAt(cut - 1))) cut -= 1;
        return { text: source.slice(0, cut).replace(/\s+$/, ''), truncated: true, boundary, originalChars: source.length };
    }

    // ---- location labels ---------------------------------------------------------------------

    const has = (v) => v !== undefined && v !== null && v !== '';
    const range = (a, b, one, many) => (has(a) && has(b) && a !== b ? many + ' ' + a + ' to ' + b : has(a) ? one + ' ' + a : '');
    const quote = (value) => '"' + oneLine(value, 120) + '"';
    const hexOffset = (n) => '0x' + Number(n).toString(16).toUpperCase().padStart(8, '0');

    /** Spreadsheet column letters for a 1-based column number (1 is A, 27 is AA). */
    function columnLetter(column) {
        let n = Math.floor(Number(column));
        let letters = '';
        while (n > 0) {
            const rest = (n - 1) % 26;
            letters = String.fromCharCode(65 + rest) + letters;
            n = Math.floor((n - 1) / 26);
        }
        return letters;
    }

    /** "A1:C5", or "B7" for a single cell. Rows and columns are 1-based. */
    function cellRange(firstRow, firstColumn, lastRow, lastColumn) {
        const a = columnLetter(firstColumn) + firstRow;
        const b = columnLetter(lastColumn) + lastRow;
        return a === b ? a : a + ':' + b;
    }

    /**
     * The location of a selection in words. Fields by kind:
     *   pdf: page, from?, to? (characters of the page text)      word/document: paragraph, headingPath?
     *   spreadsheet/csv: sheet?, range, firstRow, lastRow, firstColumn, lastColumn
     *   markdown: startLine?, endLine?, headingPath?              text: startLine, endLine
     *   hex: startOffset, endOffset, length                       image: width, height, x?, y?, regionWidth?, regionHeight?
     *   pptx: slide                                               archive: entry
     *   sqlite: table, firstRow?, lastRow?                        data: row?, column?
     *   notebook: cell, cellType?
     */
    function describeLocation(kind, loc) {
        const l = loc && typeof loc === 'object' ? loc : {};
        const parts = [];
        const push = (s) => { if (s) parts.push(s); };
        switch (kind) {
            case 'pdf':
                push(has(l.lastPage) && l.lastPage !== l.page ? 'pages ' + l.page + ' to ' + l.lastPage : has(l.page) ? 'page ' + l.page : '');
                if (has(l.from) && has(l.to)) push('characters ' + l.from + ' to ' + l.to + ' of the page text');
                break;
            case 'word':
            case 'document':
                push(has(l.paragraph) ? 'paragraph ' + l.paragraph : '');
                if (has(l.headingPath)) push('under ' + quote(l.headingPath));
                break;
            case 'spreadsheet':
            case 'csv':
                if (has(l.sheet)) push('sheet ' + quote(l.sheet));
                if (has(l.range)) push('cells ' + l.range);
                push(range(l.firstRow, l.lastRow, 'row', 'rows'));
                push(range(l.firstColumn, l.lastColumn, 'column', 'columns'));
                break;
            case 'markdown':
                push(range(l.startLine, l.endLine, 'line', 'source lines'));
                if (has(l.headingPath)) push('under ' + quote(l.headingPath));
                break;
            case 'text':
                push(range(l.startLine, l.endLine, 'line', 'lines'));
                break;
            case 'hex':
                if (has(l.startOffset) && has(l.endOffset)) push('bytes ' + hexOffset(l.startOffset) + ' to ' + hexOffset(l.endOffset) + ' (offset ' + l.startOffset + ' to ' + l.endOffset + ')');
                if (has(l.length)) push(l.length + (l.length === 1 ? ' byte' : ' bytes'));
                break;
            case 'image':
                if (has(l.regionWidth) && has(l.regionHeight)) push('region ' + l.regionWidth + ' by ' + l.regionHeight + ' pixels at ' + (l.x || 0) + ',' + (l.y || 0));
                else push('whole image');
                if (has(l.width) && has(l.height)) push('image size ' + l.width + ' by ' + l.height + ' pixels');
                break;
            case 'pptx':
                push(has(l.slide) ? 'slide ' + l.slide : '');
                break;
            case 'archive':
                push(has(l.entry) ? 'entry ' + quote(l.entry) : '');
                break;
            case 'sqlite':
                if (has(l.table)) push('table ' + quote(l.table));
                push(range(l.firstRow, l.lastRow, 'row', 'rows'));
                break;
            case 'data':
                push(has(l.row) ? 'row ' + l.row : '');
                if (has(l.column)) push('column ' + quote(l.column));
                break;
            case 'notebook':
                push(has(l.cell) ? 'cell ' + l.cell : '');
                if (has(l.cellType)) push(oneLine(l.cellType, 20));
                break;
            default:
                Object.keys(l).slice(0, MAX_LOCATION_KEYS).forEach((key) => push(oneLine(key, 32) + ' ' + oneLine(l[key], 80)));
        }
        return parts.length ? parts.join(', ') : 'selection';
    }

    // ---- helpers for the viewers ---------------------------------------------------------------

    /** Hex and ASCII of some bytes, 16 per line, each line starting with its file offset in hex. */
    function hexDump(bytes, startOffset) {
        const lines = [];
        for (let i = 0; i < bytes.length; i += 16) {
            const slice = Array.from(bytes.slice(i, i + 16));
            const hex = slice.map((b) => b.toString(16).padStart(2, '0')).join(' ');
            const ascii = slice.map((b) => (b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : '.')).join('');
            lines.push(Number(startOffset + i).toString(16).padStart(8, '0') + '  ' + hex.padEnd(47, ' ') + '  |' + ascii + '|');
        }
        return lines.join('\n');
    }

    /** 1-based line numbers of the first and last line of `text.slice(start, end)` within `text`. */
    function lineSpan(text, start, end) {
        let first = 1;
        for (let i = 0; i < start; i++) if (text.charCodeAt(i) === 10) first += 1;
        let last = first;
        for (let i = start; i < end; i++) if (text.charCodeAt(i) === 10) last += 1;
        return { startLine: first, endLine: last };
    }

    // ---- building the context and the prompt ---------------------------------------------------

    /** Wraps a raw selection { text, kind, location } into a context whose text is capped at `maxChars`. */
    function buildContext(selection, maxChars) {
        const cut = truncate(selection.text, maxChars);
        const context = { text: cut.text, kind: KINDS.includes(selection.kind) ? selection.kind : 'document', location: selection.location || {} };
        if (cut.truncated) context.originalChars = cut.originalChars;
        return context;
    }

    /** The task sentence for an action. `detail` is the person's own words for 'ask', or the target language for 'translate'. */
    function taskFor(action, detail) {
        switch (action) {
            case 'explain': return 'Explain the document text above clearly and concisely.';
            case 'improve': return 'Suggest improvements to the document text above. Keep its meaning and its language.';
            case 'summarize': return 'Summarize the document text above.';
            case 'translate': return 'Translate the document text above into ' + (oneLine(detail || '', 40) || 'English') + '.';
            default: return oneLine(detail || '', MAX_CUSTOM_PROMPT) || 'Explain the document text above clearly and concisely.';
        }
    }

    /**
     * The full prompt. `context.text` is neutralised here, so a caller cannot forget to. The path is the workspace
     * relative path when known, else the file name. The truncation note sits outside the markers.
     */
    function buildPrompt(context, task, path) {
        const kind = KINDS.includes(context.kind) ? context.kind : 'document';
        const where = describeLocation(kind, context.location);
        const note = context.originalChars && context.originalChars > context.text.length
            ? 'Note: the excerpt was shortened to its first ' + context.text.length + ' of ' + context.originalChars + ' characters, cut at a line or word boundary where possible.\n'
            : '';
        const noText = context.text.length === 0 ? 'No text is available for this selection; it is described by its location only.\n' : '';
        return 'Context from ' + (oneLine(path || 'the open document', MAX_PATH_CHARS)) + ' (' + TYPE_LABELS[kind] + '; ' + where + ')\n'
            + START_MARKER + '\n' + neutralizeMarkers(context.text) + '\n' + END_MARKER + '\n'
            + noText + note
            + 'Task: ' + String(task).replace(/\r?\n+/g, ' ').trim();
    }

    /**
     * Accepts an untrusted context object and returns a clean copy, or null. Text must be a string within the hard
     * limit; kind one of KINDS; location a flat object of at most 16 short strings and finite numbers.
     */
    function validateContext(raw, hardMax) {
        if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
        const limit = hardMax || MAX_MAX_CHARS;
        if (typeof raw.text !== 'string' || raw.text.length > limit) return null;
        if (typeof raw.kind !== 'string' || !KINDS.includes(raw.kind)) return null;
        const loc = raw.location;
        if (typeof loc !== 'object' || loc === null || Array.isArray(loc)) return null;
        const keys = Object.keys(loc);
        if (keys.length > MAX_LOCATION_KEYS) return null;
        const location = {};
        for (const key of keys) {
            const v = loc[key];
            if (!/^[A-Za-z][A-Za-z0-9]{0,31}$/.test(key)) return null;
            if (typeof v === 'number') { if (!Number.isFinite(v)) return null; } else if (typeof v !== 'string' || v.length > MAX_LOCATION_STRING) return null;
            location[key] = v;
        }
        const clean = { text: raw.text, kind: raw.kind, location };
        if (raw.originalChars !== undefined) {
            if (typeof raw.originalChars !== 'number' || !Number.isSafeInteger(raw.originalChars) || raw.originalChars < raw.text.length) return null;
            clean.originalChars = raw.originalChars;
        }
        if (raw.relativePath !== undefined) {
            if (typeof raw.relativePath !== 'string' || raw.relativePath.length > 1000) return null;
            clean.relativePath = raw.relativePath;
        }
        return clean;
    }

    return {
        START_MARKER, END_MARKER, DEFAULT_MAX_CHARS, MIN_MAX_CHARS, MAX_MAX_CHARS, MAX_CUSTOM_PROMPT, KINDS, ACTIONS, TYPE_LABELS,
        clampMaxChars, neutralizeMarkers, truncate, describeLocation, columnLetter, cellRange, hexDump, hexOffset, lineSpan,
        buildContext, taskFor, buildPrompt, validateContext, oneLine,
    };
});
