/* Location model: a place inside a file (page 12, cell B7, line 40 ...) and its URI fragment syntax.
 * Pure and dependency free. Loaded as a classic script (window.UVLocation) and in Node through module.exports.
 * The same module is imported by the extension host (src/location.ts), so the page and the host agree on one grammar.
 *
 * A Location is a plain object. Its keys tell which kind it is:
 *   { page, search?, rect? }          PDF page, optional text to highlight, optional box [x, y, width, height]
 *   { sheet, cell }                   spreadsheet sheet and a cell (B7) or range (B7:D9)
 *   { line, column?, endLine? }       text, code and Markdown line
 *   { heading }                       Markdown or Word heading text
 *   { slide }                         presentation slide
 *   { offset, length? }               byte offset in the hex view
 *   { row, column }                   CSV row and column (one based)
 *   { entry }                         archive entry path
 *   { table, row? }                   SQLite table and optional row
 *   { paragraph }                     Word paragraph
 *
 * Fragment syntax (after the '#'), keys are case sensitive:
 *   #page=12  #page=12&search=revenue  #page=3&rect=0.1,0.2,0.5,0.3  #sheet=Sales&cell=B7  #Sheet1!B7  #'My Sheet'!B7:D9
 *   #L40  #L40-52  #L40C5  #line=40&column=5&endLine=52  #slide=3  #heading=Roadmap  #offset=0x1F40&length=16
 *   #paragraph=5  #entry=src/a.txt  #table=orders&row=10  #row=3&column=2
 *
 * Parsing is strict: unknown or repeated keys, mixed kinds, out of range numbers, long strings and control characters are
 * all rejected. Nothing is ever evaluated: a fragment is only split and matched against fixed patterns.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVLocation = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MAX_FRAGMENT = 600;
    const MAX_TEXT = 256;
    const MAX_SHEET = 128;
    const MAX_PATH = 400;
    const LIMITS = {
        page: [1, 1000000], slide: [1, 100000], paragraph: [1, 10000000], line: [1, 100000000], endLine: [1, 100000000],
        column: [1, 100000], row: [1, 100000000], offset: [0, 1099511627775], length: [1, 4294967295], rectValue: [0, 1000000],
    };
    const KEY_SETS = {
        page: ['page', 'search', 'rect'],
        sheet: ['sheet', 'cell'],
        line: ['line', 'column', 'endLine'],
        heading: ['heading'],
        slide: ['slide'],
        offset: ['offset', 'length'],
        csv: ['row', 'column'],
        entry: ['entry'],
        table: ['table', 'row'],
        paragraph: ['paragraph'],
    };
    const CELL = /^([A-Za-z]{1,3})([1-9][0-9]{0,6})(?::([A-Za-z]{1,3})([1-9][0-9]{0,6}))?$/;
    // eslint-disable-next-line no-control-regex
    const CONTROL = /[\u0000-\u001f\u007f]/;

    const fail = (error) => ({ ok: false, error });
    const ok = (location) => ({ ok: true, location });

    function integer(text, name, hex) {
        const pattern = hex ? /^(?:0[xX][0-9a-fA-F]{1,11}|[0-9]{1,13})$/ : /^[0-9]{1,13}$/;
        if (typeof text !== 'string' || !pattern.test(text)) return null;
        const value = /^0[xX]/.test(text) ? parseInt(text.slice(2), 16) : parseInt(text, 10);
        const [min, max] = LIMITS[name];
        return Number.isSafeInteger(value) && value >= min && value <= max ? value : null;
    }

    function safeText(text, max) {
        return typeof text === 'string' && text.length > 0 && text.length <= max && !CONTROL.test(text) ? text : null;
    }

    function safeEntry(text) {
        const value = safeText(text, MAX_PATH);
        if (value === null || value.includes('\\') || value.startsWith('/')) return null;
        return value.split('/').some((part) => part === '..') ? null : value;
    }

    function parseCell(text) {
        const match = CELL.exec(text);
        if (!match) return null;
        const columns = [match[1].toUpperCase(), match[3] ? match[3].toUpperCase() : null];
        return columns[1] ? columns[0] + match[2] + ':' + columns[1] + match[4] : columns[0] + match[2];
    }

    function decode(part) {
        try {
            return decodeURIComponent(part.replace(/\+/g, ' '));
        } catch {
            return null;
        }
    }

    /** Splits "a=1&b=2" into pairs. Returns null for an empty key, a repeated key or an undecodable part. */
    function pairs(text) {
        const result = new Map();
        for (const piece of text.split('&')) {
            const cut = piece.indexOf('=');
            if (cut < 1) return null;
            const key = decode(piece.slice(0, cut));
            const value = decode(piece.slice(cut + 1));
            if (key === null || value === null || result.has(key)) return null;
            result.set(key, value);
        }
        return result;
    }

    function pickKind(keys) {
        const names = Array.from(keys);
        if (names.includes('page')) return 'page';
        if (names.includes('sheet') || names.includes('cell')) return 'sheet';
        if (names.includes('line') || names.includes('endLine')) return 'line';
        if (names.includes('heading')) return 'heading';
        if (names.includes('slide')) return 'slide';
        if (names.includes('offset')) return 'offset';
        if (names.includes('entry')) return 'entry';
        if (names.includes('table')) return 'table';
        if (names.includes('paragraph')) return 'paragraph';
        if (names.includes('row') && names.includes('column')) return 'csv';
        return null;
    }

    function parseRect(text) {
        const parts = text.split(',');
        if (parts.length !== 4) return null;
        const numbers = parts.map((p) => (/^[0-9]{1,7}(?:\.[0-9]{1,6})?$/.test(p) ? Number(p) : NaN));
        return numbers.every((n) => Number.isFinite(n) && n <= LIMITS.rectValue[1]) ? numbers : null;
    }

    function fromPairs(map) {
        const kind = pickKind(map.keys());
        if (!kind) return fail('Unknown or incomplete location.');
        for (const key of map.keys()) if (!KEY_SETS[kind].includes(key)) return fail('The key "' + key.slice(0, 20) + '" does not belong in a ' + kind + ' location.');
        const get = (key) => (map.has(key) ? map.get(key) : undefined);
        const need = (key, name, hex) => {
            const value = integer(get(key), name || key, hex);
            return value;
        };
        switch (kind) {
            case 'page': {
                const page = need('page');
                if (page === null) return fail('The page number is not valid.');
                const location = { page };
                if (map.has('search')) {
                    const search = safeText(get('search'), MAX_TEXT);
                    if (search === null) return fail('The search text is not valid.');
                    location.search = search;
                }
                if (map.has('rect')) {
                    const rect = parseRect(get('rect'));
                    if (rect === null) return fail('The rectangle is not valid.');
                    location.rect = rect;
                }
                return ok(location);
            }
            case 'sheet': {
                const sheet = safeText(get('sheet'), MAX_SHEET);
                const cell = typeof get('cell') === 'string' ? parseCell(get('cell')) : null;
                if (sheet === null || cell === null) return fail('The sheet or cell is not valid.');
                return ok({ sheet, cell });
            }
            case 'line': {
                const line = need('line');
                if (line === null) return fail('The line number is not valid.');
                const location = { line };
                if (map.has('column')) {
                    const column = need('column');
                    if (column === null) return fail('The column is not valid.');
                    location.column = column;
                }
                if (map.has('endLine')) {
                    const endLine = need('endLine');
                    if (endLine === null || endLine < line) return fail('The end line is not valid.');
                    location.endLine = endLine;
                }
                return ok(location);
            }
            case 'heading': {
                const heading = safeText(get('heading'), MAX_TEXT);
                return heading === null ? fail('The heading is not valid.') : ok({ heading });
            }
            case 'slide': {
                const slide = need('slide');
                return slide === null ? fail('The slide number is not valid.') : ok({ slide });
            }
            case 'offset': {
                const offset = need('offset', 'offset', true);
                if (offset === null) return fail('The offset is not valid.');
                const location = { offset };
                if (map.has('length')) {
                    const length = need('length', 'length', true);
                    if (length === null) return fail('The length is not valid.');
                    location.length = length;
                }
                return ok(location);
            }
            case 'csv': {
                const row = need('row');
                const column = need('column');
                return row === null || column === null ? fail('The row or column is not valid.') : ok({ row, column });
            }
            case 'entry': {
                const entry = safeEntry(get('entry'));
                return entry === null ? fail('The archive entry is not valid.') : ok({ entry });
            }
            case 'table': {
                const table = safeText(get('table'), MAX_SHEET);
                if (table === null) return fail('The table name is not valid.');
                const location = { table };
                if (map.has('row')) {
                    const row = need('row');
                    if (row === null) return fail('The row is not valid.');
                    location.row = row;
                }
                return ok(location);
            }
            default: {
                const paragraph = need('paragraph');
                return paragraph === null ? fail('The paragraph number is not valid.') : ok({ paragraph });
            }
        }
    }

    const FRIENDLY_LINE = /^L([0-9]{1,9})(?:C([0-9]{1,6}))?(?:-([0-9]{1,9}))?$/;
    // eslint-disable-next-line no-control-regex
    const FRIENDLY_SHEET = /^(?:'((?:[^'\u0000-\u001f]|'')+)'|([^'!&=\s][^!&=]*))!([A-Za-z0-9:]{2,24})$/;

    /** Parses the text after '#'. A leading '#' is accepted. Returns { ok: true, location } or { ok: false, error }. */
    function parse(input) {
        if (typeof input !== 'string') return fail('The location is not text.');
        const text = input.charAt(0) === '#' ? input.slice(1) : input;
        if (text.length === 0) return fail('The location is empty.');
        if (text.length > MAX_FRAGMENT) return fail('The location is too long.');
        if (CONTROL.test(text)) return fail('The location has control characters.');
        const friendlyLine = FRIENDLY_LINE.exec(text);
        if (friendlyLine) {
            const line = integer(friendlyLine[1], 'line');
            if (line === null) return fail('The line number is not valid.');
            const location = { line };
            if (friendlyLine[2] !== undefined) {
                const column = integer(friendlyLine[2], 'column');
                if (column === null) return fail('The column is not valid.');
                location.column = column;
            }
            if (friendlyLine[3] !== undefined) {
                const endLine = integer(friendlyLine[3], 'endLine');
                if (endLine === null || endLine < line) return fail('The end line is not valid.');
                location.endLine = endLine;
            }
            return ok(location);
        }
        if (!text.includes('=')) {
            const decoded = decode(text);
            const sheetMatch = decoded === null ? null : FRIENDLY_SHEET.exec(decoded);
            if (!sheetMatch) return fail('Unknown or incomplete location.');
            const sheet = safeText(sheetMatch[1] !== undefined ? sheetMatch[1].replace(/''/g, "'") : sheetMatch[2], MAX_SHEET);
            const cell = parseCell(sheetMatch[3]);
            return sheet === null || cell === null ? fail('The sheet or cell is not valid.') : ok({ sheet, cell });
        }
        const map = pairs(text);
        return map === null ? fail('The location could not be read.') : fromPairs(map);
    }

    /** Checks an object that did not come from parse (for example a message): returns the clean Location or null. */
    function validate(value) {
        if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
        const map = new Map();
        for (const key of Object.keys(value)) {
            const item = value[key];
            if (key === 'rect') {
                if (!Array.isArray(item) || item.length !== 4 || !item.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0)) return null;
                map.set(key, item.join(','));
            } else if (typeof item === 'number') {
                if (!Number.isSafeInteger(item) || item < 0) return null;
                map.set(key, String(item));
            } else if (typeof item === 'string') {
                map.set(key, item);
            } else {
                return null;
            }
        }
        const result = fromPairs(map);
        return result.ok ? result.location : null;
    }

    const enc = (text) => encodeURIComponent(text).replace(/%2F/g, '/').replace(/%3A/g, ':');
    const SIMPLE_SHEET = /^[A-Za-z_][A-Za-z0-9_]{0,30}$/;

    /** Formats a Location as fragment text without the '#'. With { friendly: true } uses #L40, #Sheet1!B7 where that is lossless. */
    function format(location, options) {
        const clean = validate(location);
        if (!clean) throw new Error('Not a valid location.');
        const friendly = Boolean(options && options.friendly);
        if (typeof clean.page === 'number') {
            return 'page=' + clean.page + (clean.rect ? '&rect=' + clean.rect.join(',') : '') + (clean.search !== undefined ? '&search=' + enc(clean.search) : '');
        }
        if (clean.cell !== undefined) {
            if (friendly && SIMPLE_SHEET.test(clean.sheet)) return clean.sheet + '!' + clean.cell;
            return 'sheet=' + enc(clean.sheet) + '&cell=' + clean.cell;
        }
        if (clean.line !== undefined) {
            if (friendly) return 'L' + clean.line + (clean.column !== undefined ? 'C' + clean.column : '') + (clean.endLine !== undefined ? '-' + clean.endLine : '');
            return 'line=' + clean.line + (clean.column !== undefined ? '&column=' + clean.column : '') + (clean.endLine !== undefined ? '&endLine=' + clean.endLine : '');
        }
        if (clean.heading !== undefined) return 'heading=' + enc(clean.heading);
        if (clean.slide !== undefined) return 'slide=' + clean.slide;
        if (clean.offset !== undefined) return 'offset=0x' + clean.offset.toString(16).toUpperCase() + (clean.length !== undefined ? '&length=' + clean.length : '');
        if (clean.entry !== undefined) return 'entry=' + enc(clean.entry);
        if (clean.table !== undefined) return 'table=' + enc(clean.table) + (clean.row !== undefined ? '&row=' + clean.row : '');
        if (clean.paragraph !== undefined) return 'paragraph=' + clean.paragraph;
        return 'row=' + clean.row + '&column=' + clean.column;
    }

    /** The kind name of a Location: 'page', 'sheet', 'line', 'heading', 'slide', 'offset', 'csv', 'entry', 'table' or 'paragraph'. */
    function kindOf(location) {
        const clean = validate(location);
        return clean ? pickKind(Object.keys(clean)) : null;
    }

    /** One based column number of a column letter such as "AB" (A is 1). */
    function columnNumber(letters) {
        let n = 0;
        for (const ch of String(letters).toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
        return n;
    }

    /** Splits a normalised cell or range into zero based { row, col, endRow, endCol } (a single cell has end equal to start). Null when invalid. */
    function cellBounds(cell) {
        const match = typeof cell === 'string' ? CELL.exec(cell) : null;
        if (!match) return null;
        const col = columnNumber(match[1]) - 1;
        const row = Number(match[2]) - 1;
        const endCol = match[3] ? columnNumber(match[3]) - 1 : col;
        const endRow = match[4] ? Number(match[4]) - 1 : row;
        return { row: Math.min(row, endRow), col: Math.min(col, endCol), endRow: Math.max(row, endRow), endCol: Math.max(col, endCol) };
    }

    /** Letters for a zero based column index (0 is A). */
    function columnLetters(index) {
        let n = index + 1;
        let letters = '';
        while (n > 0) {
            const rest = (n - 1) % 26;
            letters = String.fromCharCode(65 + rest) + letters;
            n = Math.floor((n - 1) / 26);
        }
        return letters;
    }

    return { parse, validate, format, kindOf, KINDS: Object.keys(KEY_SETS), cellBounds, columnLetters, columnNumber, MAX_FRAGMENT, MAX_PATH };
});
