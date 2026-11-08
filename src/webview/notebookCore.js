/* Jupyter notebook logic with no DOM: nbformat 3 and 4 parsing and normalisation, the choice of which output
 * representation to show, image data URL checks, and the ANSI colour converter used for streams and tracebacks.
 * A notebook is only ever read and drawn, never executed. notebookView.js draws it.
 * Loaded as a classic script (window.UVNotebookCore) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVNotebookCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** A notebook file larger than this is refused. Embedded images make real notebooks large, so the cap is generous. */
    const MAX_BYTES = 50 * 1024 * 1024;
    /** Cells beyond this count are left out, with a note. */
    const MAX_CELLS = 5000;
    /** Outputs beyond this count in one cell are left out, with a note. */
    const MAX_OUTPUTS_PER_CELL = 500;
    /** One embedded image may decode to at most this many bytes. */
    const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
    /** All embedded images together may decode to at most this many bytes. */
    const MAX_TOTAL_IMAGE_BYTES = 64 * 1024 * 1024;
    /** An image whose header claims more pixels than this is refused (a decompression bomb is small on disk and huge in memory). */
    const MAX_IMAGE_PIXELS = 64 * 1000 * 1000;
    /** Text outputs show this many characters first, then an expand control. */
    const TEXT_PREVIEW_CHARS = 20000;
    /** Expanding never shows more than this many characters of one output. */
    const TEXT_HARD_CHARS = 2000000;
    /** HTML output larger than this is not rendered. */
    const MAX_HTML_CHARS = 2000000;
    /** The JSON tree stops here: levels, and nodes in one tree. */
    const MAX_JSON_DEPTH = 12;
    const MAX_JSON_NODES = 5000;

    /** Error messages by code. The view translates them. */
    const ERRORS = {
        'too-large': 'This notebook is larger than {mb} MB, the limit of the notebook viewer.',
        'not-json': 'This file is not valid JSON, so it is not a notebook.',
        'too-deep': 'This notebook is nested too deeply to read safely.',
        'not-notebook': 'This JSON file does not look like a Jupyter notebook: it has no cells.',
    };

    class NotebookError extends Error {
        constructor(code, vars) {
            super(ERRORS[code] || code);
            this.name = 'NotebookError';
            this.code = code;
            this.vars = vars || {};
        }
    }

    const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

    /** Text that nbformat stores as a string or as an array of line strings. Anything else is empty. */
    function joinText(value) {
        if (typeof value === 'string') return value;
        if (Array.isArray(value)) {
            let out = '';
            for (const part of value) if (typeof part === 'string') out += part;
            return out;
        }
        return '';
    }

    const MIME_PATTERN = /^[a-z][a-z0-9.+-]*\/[a-z0-9.+-]+$/i;
    const V3_MIMES = { text: 'text/plain', html: 'text/html', png: 'image/png', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', latex: 'text/latex', json: 'application/json', javascript: 'application/javascript' };

    /** The data bundle of an output, as an object without a prototype: mime type to string (or parsed JSON). */
    function normaliseData(output) {
        const data = Object.create(null);
        if (isObject(output.data)) {
            for (const key of Object.keys(output.data)) {
                if (!MIME_PATTERN.test(key)) continue;
                const mime = key.toLowerCase();
                const value = output.data[key];
                if (mime === 'application/json' || /\+json$/.test(mime)) data[mime] = value;
                else data[mime] = joinText(value);
            }
        } else {
            for (const key of Object.keys(V3_MIMES)) {
                if (output[key] === undefined) continue;
                data[V3_MIMES[key]] = key === 'json' ? output[key] : joinText(output[key]);
            }
        }
        return data;
    }

    /** Normalises one output to { kind: 'stream'|'result'|'display'|'error', ... }, or null for something unknown. */
    function normaliseOutput(output) {
        if (!isObject(output)) return null;
        const type = output.output_type;
        if (type === 'stream') {
            const name = output.name === 'stderr' || output.stream === 'stderr' ? 'stderr' : 'stdout';
            return { kind: 'stream', name, text: joinText(output.text) };
        }
        if (type === 'execute_result' || type === 'pyout' || type === 'display_data') {
            const count = output.execution_count !== undefined ? output.execution_count : output.prompt_number;
            return {
                kind: type === 'display_data' ? 'display' : 'result',
                executionCount: Number.isSafeInteger(count) ? count : null,
                data: normaliseData(output),
            };
        }
        if (type === 'error' || type === 'pyerr') {
            const trace = Array.isArray(output.traceback) ? output.traceback.map((line) => joinText(line)) : joinText(output.traceback) ? [joinText(output.traceback)] : [];
            return { kind: 'error', ename: joinText(output.ename), evalue: joinText(output.evalue), traceback: trace };
        }
        return null;
    }

    /** Normalises one cell to { type: 'markdown'|'code'|'raw', source, executionCount, outputs, outputsOmitted }. */
    function normaliseCell(cell) {
        if (!isObject(cell)) return null;
        let type = cell.cell_type === 'markdown' || cell.cell_type === 'code' ? cell.cell_type : 'raw';
        let source = joinText(cell.source !== undefined ? cell.source : cell.input);
        if (cell.cell_type === 'heading') {
            type = 'markdown';
            const level = Number.isSafeInteger(cell.level) ? Math.min(6, Math.max(1, cell.level)) : 1;
            source = '#'.repeat(level) + ' ' + source;
        }
        const out = { type, source, executionCount: null, outputs: [], outputsOmitted: 0 };
        if (type === 'code') {
            const count = cell.execution_count !== undefined ? cell.execution_count : cell.prompt_number;
            out.executionCount = Number.isSafeInteger(count) ? count : null;
            const list = Array.isArray(cell.outputs) ? cell.outputs : [];
            for (const raw of list) {
                if (out.outputs.length >= MAX_OUTPUTS_PER_CELL) { out.outputsOmitted = list.length - MAX_OUTPUTS_PER_CELL; break; }
                const normal = normaliseOutput(raw);
                if (normal) out.outputs.push(normal);
            }
        }
        return out;
    }

    /** Decodes bytes (or takes a string) as UTF-8 text without a byte order mark. */
    function decodeText(input) {
        if (typeof input === 'string') return input.replace(/^\uFEFF/, '');
        return new TextDecoder('utf-8').decode(input).replace(/^\uFEFF/, '');
    }

    /**
     * Parses and normalises a notebook (nbformat 3 or 4, with missing fields tolerated).
     * @param {Uint8Array|string} input
     * @returns {{ format: number, minor: number|null, language: string, cells: object[], cellsOmitted: number, warnings: string[] }}
     * @throws {NotebookError}
     */
    function parseNotebook(input) {
        const size = typeof input === 'string' ? input.length : input.length;
        if (size > MAX_BYTES) throw new NotebookError('too-large', { mb: MAX_BYTES / (1024 * 1024) });
        let json;
        try {
            json = JSON.parse(decodeText(input));
        } catch (error) {
            throw new NotebookError(error instanceof RangeError ? 'too-deep' : 'not-json');
        }
        if (!isObject(json)) throw new NotebookError('not-notebook');
        const warnings = [];
        let list;
        let format = Number.isSafeInteger(json.nbformat) ? json.nbformat : null;
        if (Array.isArray(json.cells)) {
            list = json.cells;
            if (format === null) { format = 4; warnings.push('no-format'); }
        } else if (Array.isArray(json.worksheets)) {
            list = [];
            for (const sheet of json.worksheets) if (isObject(sheet) && Array.isArray(sheet.cells)) list.push(...sheet.cells);
            if (format === null) format = 3;
        } else {
            throw new NotebookError('not-notebook');
        }
        if (format !== 3 && format !== 4) warnings.push('unknown-format');
        const meta = isObject(json.metadata) ? json.metadata : {};
        const info = isObject(meta.language_info) ? meta.language_info : {};
        const kernel = isObject(meta.kernelspec) ? meta.kernelspec : {};
        const language = String(joinText(info.name) || joinText(kernel.language) || joinText(meta.language) || '').toLowerCase();
        const cells = [];
        let omitted = 0;
        for (const raw of list) {
            if (cells.length >= MAX_CELLS) { omitted = list.length - MAX_CELLS; break; }
            const cell = normaliseCell(raw);
            if (cell) cells.push(cell);
        }
        return { format, minor: Number.isSafeInteger(json.nbformat_minor) ? json.nbformat_minor : null, language, cells, cellsOmitted: omitted, warnings };
    }

    // ---- choosing what to show -------------------------------------------------------------------

    /** Representations drawn, richest first. */
    const PRIORITY = ['text/html', 'image/svg+xml', 'image/png', 'image/jpeg', 'image/gif', 'text/markdown', 'text/latex', 'application/json', 'text/plain'];
    const WIDGET_MIME = /widget/i;

    /** True for output that only a running notebook could show: JavaScript and widgets. They are never run here. */
    function isExecutableMime(mime) {
        return mime === 'application/javascript' || mime === 'text/javascript' || WIDGET_MIME.test(mime);
    }

    /**
     * The representations of an output in the order they should be tried, and whether the output also carried
     * something executable that is not run.
     * @param {Record<string, unknown>} data
     */
    function candidates(data) {
        const mimes = Object.keys(data);
        const order = PRIORITY.filter((mime) => mimes.includes(mime));
        for (const mime of mimes) if (!order.includes(mime) && /\+json$/.test(mime) && !isExecutableMime(mime)) order.push(mime);
        return { order, executable: mimes.some(isExecutableMime) };
    }

    // ---- images ---------------------------------------------------------------------------------

    const IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/gif']);
    const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

    function bytesOf(base64Prefix) {
        const binary = atob(base64Prefix);
        const out = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
        return out;
    }

    /** Width and height claimed by the header of a PNG, GIF or JPEG, or null when they cannot be read. */
    function imageSize(mime, clean) {
        try {
            if (mime === 'image/png') {
                const b = bytesOf(clean.slice(0, 44));
                const view = new DataView(b.buffer);
                return { width: view.getUint32(16), height: view.getUint32(20) };
            }
            if (mime === 'image/gif') {
                const b = bytesOf(clean.slice(0, 16));
                return { width: b[6] | (b[7] << 8), height: b[8] | (b[9] << 8) };
            }
            const b = bytesOf(clean.slice(0, Math.min(clean.length, 87384) - (Math.min(clean.length, 87384) % 4)));
            let i = 2;
            while (i + 9 < b.length) {
                if (b[i] !== 0xff) { i++; continue; }
                const marker = b[i + 1];
                if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
                    return { width: (b[i + 7] << 8) | b[i + 8], height: (b[i + 5] << 8) | b[i + 6] };
                }
                i += 2 + ((b[i + 2] << 8) | b[i + 3]);
            }
        } catch {
            return null;
        }
        return null;
    }

    const MAGIC = { 'image/png': [0x89, 0x50, 0x4e, 0x47], 'image/jpeg': [0xff, 0xd8, 0xff], 'image/gif': [0x47, 0x49, 0x46, 0x38] };

    /**
     * Checks an embedded image and builds its data URL without decoding it. The size is estimated from the text
     * length, so an image that claims gigabytes is refused before anything is copied.
     * @param {string} mime image/png, image/jpeg or image/gif
     * @param {string} text base64, possibly with line breaks
     * @param {{ maxBytes?: number, remaining?: number }} [limits] remaining = what is left of the notebook's image budget
     * @returns {{ ok: true, url: string, bytes: number } | { ok: false, reason: 'unsupported'|'too-large'|'invalid'|'too-many-pixels' }}
     */
    function imageDataUrl(mime, text, limits) {
        if (!IMAGE_MIMES.has(mime)) return { ok: false, reason: 'unsupported' };
        const cap = Math.min((limits && limits.maxBytes) || MAX_IMAGE_BYTES, (limits && limits.remaining !== undefined) ? limits.remaining : Infinity);
        // Allow for line breaks every 76 characters before counting.
        if (text.length > Math.ceil((cap * 4) / 3) * 1.05 + 16) return { ok: false, reason: 'too-large' };
        const clean = text.replace(/\s+/g, '');
        if (clean.length === 0 || clean.length % 4 !== 0 || !BASE64.test(clean)) return { ok: false, reason: 'invalid' };
        const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
        const bytes = (clean.length / 4) * 3 - padding;
        if (bytes > cap) return { ok: false, reason: 'too-large' };
        const head = bytesOf(clean.slice(0, 8));
        if (!MAGIC[mime].every((value, i) => head[i] === value)) return { ok: false, reason: 'invalid' };
        const size = imageSize(mime, clean);
        if (size && (size.width * size.height > MAX_IMAGE_PIXELS || size.width <= 0 || size.height <= 0)) return { ok: false, reason: 'too-many-pixels' };
        return { ok: true, url: `data:${mime};base64,${clean}`, bytes };
    }

    // ---- ANSI -------------------------------------------------------------------------------------

    /** Plain text, with every escape sequence removed. */
    function stripAnsi(text) {
        return parseAnsi(text).map((span) => span.text).join('');
    }

    /**
     * Applies carriage returns the way a terminal shows them: text after a bare CR replaces the start of the line.
     * Progress bars write "\r" updates; without this the output would be one line per update.
     */
    function applyCarriageReturns(text) {
        if (text.indexOf('\r') < 0) return text;
        return text.replace(/\r\n/g, '\n').split('\n').map((line) => {
            if (line.indexOf('\r') < 0) return line;
            const parts = line.split('\r').filter((part) => part !== '');
            if (parts.length === 0) return '';
            if (line.indexOf('\x1b') >= 0) return parts[parts.length - 1];
            let result = '';
            for (const part of parts) result = part.length >= result.length ? part : part + result.slice(part.length);
            return result;
        }).join('\n');
    }

    const BASE_STYLE = { fg: null, bg: null, bold: false, dim: false, italic: false, underline: false, strike: false, inverse: false };

    const same = (a, b) => (a === b) || (a !== null && b !== null && a.i === b.i && (a.i !== undefined || (a.rgb[0] === b.rgb[0] && a.rgb[1] === b.rgb[1] && a.rgb[2] === b.rgb[2])));
    const sameStyle = (a, b) => same(a.fg, b.fg) && same(a.bg, b.bg) && a.bold === b.bold && a.dim === b.dim && a.italic === b.italic && a.underline === b.underline && a.strike === b.strike && a.inverse === b.inverse;

    /** Applies the parameters of one SGR sequence ("1;31", "38;5;208", "38;2;10;20;30") to a style. */
    function applySgr(style, params) {
        const codes = params === '' ? [0] : params.split(/[;:]/).map((p) => (p === '' ? 0 : Number(p)));
        for (let i = 0; i < codes.length; i++) {
            const code = codes[i];
            if (!Number.isFinite(code)) continue;
            if (code === 0) Object.assign(style, BASE_STYLE);
            else if (code === 1) style.bold = true;
            else if (code === 2) style.dim = true;
            else if (code === 3) style.italic = true;
            else if (code === 4) style.underline = true;
            else if (code === 7) style.inverse = true;
            else if (code === 9) style.strike = true;
            else if (code === 22) { style.bold = false; style.dim = false; }
            else if (code === 23) style.italic = false;
            else if (code === 24) style.underline = false;
            else if (code === 27) style.inverse = false;
            else if (code === 29) style.strike = false;
            else if (code >= 30 && code <= 37) style.fg = { i: code - 30 };
            else if (code >= 90 && code <= 97) style.fg = { i: code - 90 + 8 };
            else if (code >= 40 && code <= 47) style.bg = { i: code - 40 };
            else if (code >= 100 && code <= 107) style.bg = { i: code - 100 + 8 };
            else if (code === 39) style.fg = null;
            else if (code === 49) style.bg = null;
            else if (code === 38 || code === 48) {
                const target = code === 38 ? 'fg' : 'bg';
                if (codes[i + 1] === 5 && Number.isFinite(codes[i + 2])) {
                    style[target] = xterm256(Math.min(255, Math.max(0, codes[i + 2])));
                    i += 2;
                } else if (codes[i + 1] === 2 && codes.slice(i + 2, i + 5).length === 3 && codes.slice(i + 2, i + 5).every(Number.isFinite)) {
                    style[target] = { rgb: codes.slice(i + 2, i + 5).map((v) => Math.min(255, Math.max(0, v))) };
                    i += 4;
                } else {
                    break;
                }
            }
        }
    }

    /** A colour of the 256-colour palette: the first 16 are the named colours, then a 6x6x6 cube, then 24 greys. */
    function xterm256(n) {
        if (n < 16) return { i: n };
        if (n >= 232) { const v = 8 + (n - 232) * 10; return { rgb: [v, v, v] }; }
        const c = n - 16;
        const level = (x) => (x === 0 ? 0 : 55 + x * 40);
        return { rgb: [level(Math.floor(c / 36)), level(Math.floor(c / 6) % 6), level(c % 6)] };
    }

    /**
     * Splits text into styled spans. Colour is carried as data ({ i } for the 16 named colours, { rgb } for others), never as
     * markup, so the caller builds text nodes. Escape sequences other than colour and style are dropped.
     * @param {string} text
     * @returns {{ text: string, style: object }[]}
     */
    function parseAnsi(text) {
        const spans = [];
        let style = Object.assign({}, BASE_STYLE);
        let buffer = '';
        let pos = 0;
        const flush = () => {
            if (!buffer) return;
            const last = spans[spans.length - 1];
            if (last && sameStyle(last.style, style)) last.text += buffer;
            else spans.push({ text: buffer, style: Object.assign({}, style) });
            buffer = '';
        };
        const source = String(text);
        while (pos < source.length) {
            const esc = source.indexOf('\x1b', pos);
            const end = esc < 0 ? source.length : esc;
            if (end > pos) buffer += source.slice(pos, end);
            if (esc < 0) break;
            pos = esc + 1;
            const next = source[pos];
            if (next === '[') {
                let i = pos + 1;
                while (i < source.length && source.charCodeAt(i) >= 0x30 && source.charCodeAt(i) <= 0x3f) i++;
                while (i < source.length && source.charCodeAt(i) >= 0x20 && source.charCodeAt(i) <= 0x2f) i++;
                if (i < source.length) {
                    if (source[i] === 'm') {
                        flush();
                        const params = source.slice(pos + 1, i);
                        if (/^[0-9;:]*$/.test(params)) applySgr(style, params);
                    }
                    pos = i + 1;
                } else {
                    pos = source.length;
                }
            } else if (next === ']') {
                // An operating system command ends with BEL or ESC backslash.
                let i = pos + 1;
                while (i < source.length && source[i] !== '\x07' && !(source[i] === '\x1b' && source[i + 1] === '\\')) i++;
                pos = source[i] === '\x07' ? i + 1 : i + 2;
            } else {
                pos += 1;
            }
        }
        flush();
        // Other control characters (bell, backspace, form feed) have no place in a text node.
        // eslint-disable-next-line no-control-regex
        return spans.map((span) => ({ text: span.text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, ''), style: span.style })).filter((span) => span.text !== '');
    }

    /** The 16 named colours as RGB, used as the starting point; the view moves each until it reads on the theme. */
    const ANSI16 = [
        [0, 0, 0], [205, 49, 49], [13, 188, 121], [229, 229, 16], [36, 114, 200], [188, 63, 188], [17, 168, 205], [229, 229, 229],
        [102, 102, 102], [241, 76, 76], [35, 209, 139], [245, 245, 67], [59, 142, 234], [214, 112, 214], [41, 184, 219], [255, 255, 255],
    ];

    /** Cuts text to `limit` characters on a line boundary when one is near. */
    function truncate(text, limit) {
        if (text.length <= limit) return { text, omitted: 0 };
        let cut = text.lastIndexOf('\n', limit);
        if (cut < limit * 0.8) cut = limit;
        return { text: text.slice(0, cut), omitted: text.length - cut };
    }

    /** Headings in Markdown source: [{ depth, text }], skipping fenced code. Used for the outline before a cell is drawn. */
    function markdownHeadings(source) {
        const out = [];
        let fence = null;
        for (const line of source.split('\n')) {
            const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line);
            if (marker) {
                if (!fence) fence = marker[1][0];
                else if (marker[1][0] === fence) fence = null;
                continue;
            }
            if (fence) continue;
            const heading = /^ {0,3}(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/.exec(line);
            if (heading) out.push({ depth: heading[1].length, text: heading[2] });
        }
        return out;
    }

    return {
        MAX_BYTES, MAX_CELLS, MAX_OUTPUTS_PER_CELL, MAX_IMAGE_BYTES, MAX_TOTAL_IMAGE_BYTES, MAX_IMAGE_PIXELS,
        TEXT_PREVIEW_CHARS, TEXT_HARD_CHARS, MAX_HTML_CHARS, MAX_JSON_DEPTH, MAX_JSON_NODES, ERRORS, ANSI16,
        NotebookError, joinText, normaliseOutput, normaliseCell, parseNotebook,
        candidates, isExecutableMime, imageDataUrl, imageSize,
        parseAnsi, stripAnsi, applyCarriageReturns, xterm256, truncate, markdownHeadings,
    };
});
