/* Readers that turn a file into the table model of tableModel.js: CSV and TSV (any common encoding), JSON, JSON Lines,
 * spreadsheets (the first sheet, through the vendored SheetJS) and Parquet, Arrow and Avro (through the data viewer's readers).
 * Every reader has size, row and column limits, runs no code from the file and uses no network. Each returns a promise of a
 * model, or throws a TableError whose message is a plain sentence.
 * Classic script (window.UVTableSources) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./tableModel.js'), require('../../dataFormat.js'));
    else root.UVTableSources = factory(root.UVTableModel, root.UVDataFormat);
})(typeof self !== 'undefined' ? self : this, function (M, Fmt) {
    'use strict';

    const { LIMITS, TableError } = M;
    const COLUMNAR = Object.freeze({ parquet: 'parquet', parq: 'parquet', pq: 'parquet', arrow: 'arrow', feather: 'arrow', arrows: 'arrow', avro: 'avro' });
    const SHEETS = Object.freeze(['xlsx', 'xls', 'xlsm', 'ods']);
    const DELIMITED = Object.freeze(['csv', 'tsv']);
    const JSONS = Object.freeze(['json']);
    const LINES = Object.freeze(['jsonl', 'ndjson']);
    const ALL = Object.freeze(Object.keys(COLUMNAR).concat(SHEETS, DELIMITED, JSONS, LINES));

    function checkInput(bytes) {
        if (!(bytes instanceof Uint8Array) || bytes.length === 0) throw new TableError('empty', 'The file is empty.');
        if (bytes.length > LIMITS.INPUT_BYTES) throw new TableError('too-large', 'The file is ' + Math.round(bytes.length / 1048576) + ' MB, above the ' + Math.round(LIMITS.INPUT_BYTES / 1048576) + ' MB limit for conversion.');
    }

    const capNote = (rows) => 'Only the first ' + rows.toLocaleString('en-US') + ' rows are read and written.';

    function readDelimited(ext, bytes) {
        checkInput(bytes);
        const { text, encoding, notes } = M.decodeText(bytes);
        const delimiter = ext === 'tsv' ? '\t' : M.detectDelimiter(text);
        const parsed = M.parseDelimited(text, delimiter, LIMITS.TEXT_ROWS + 1);
        if (parsed.rows.length === 0) throw new TableError('empty', 'The file has no rows.');
        if (parsed.unterminated) notes.push('A quoted cell is never closed. Everything after the opening quote was read as one cell.');
        if (encoding !== 'UTF-8') notes.push('The file was read as ' + encoding + '.');
        if (ext === 'csv' && delimiter !== ',') notes.push('The file was read as ' + (delimiter === ';' ? 'semicolon' : delimiter === '|' ? 'pipe' : 'tab') + ' separated.');
        let rows = parsed.rows;
        let capped = false;
        if (rows.length > LIMITS.TEXT_ROWS + 1 || parsed.truncated) { rows = rows.slice(0, LIMITS.TEXT_ROWS + 1); capped = true; }
        const model = M.modelFromRows(rows, notes);
        if (capped) { model.capped = true; model.total = null; notes.push(capNote(LIMITS.TEXT_ROWS)); }
        return model;
    }

    function readJson(bytes) {
        checkInput(bytes);
        const { text, notes } = M.decodeText(bytes);
        const value = M.parseJson(text);
        if (!Array.isArray(value)) throw new TableError('shape', 'The JSON file must hold a list at the top (for example [{"a": 1}, {"a": 2}]). A single object cannot become a table here.');
        let items = value;
        let capped = false;
        if (items.length > LIMITS.TEXT_ROWS) { items = items.slice(0, LIMITS.TEXT_ROWS); capped = true; }
        if (items.length === 0) throw new TableError('empty', 'The list is empty, so there is nothing to convert.');
        const model = M.modelFromValues(items, notes);
        if (capped) { model.capped = true; model.total = value.length; notes.push(capNote(LIMITS.TEXT_ROWS)); }
        return model;
    }

    function readJsonl(bytes) {
        checkInput(bytes);
        const { text, notes } = M.decodeText(bytes);
        const items = [];
        let bad = 0;
        let capped = false;
        let first = 0;
        let at = 0;
        const n = text.length;
        let line = 0;
        while (at < n) {
            let end = text.indexOf('\n', at);
            if (end < 0) end = n;
            line++;
            const slice = text.slice(at, end).trim();
            at = end + 1;
            if (slice === '') continue;
            if (items.length >= LIMITS.TEXT_ROWS) { capped = true; break; }
            try {
                items.push(M.parseJson(slice));
            } catch {
                bad++;
                if (!first) first = line;
            }
        }
        if (bad) notes.push(bad + ' line' + (bad === 1 ? ' is' : 's are') + ' not valid JSON and ' + (bad === 1 ? 'was' : 'were') + ' skipped (the first is line ' + first + ').');
        if (items.length === 0) throw new TableError('empty', 'No line of the file is a JSON value, so there is nothing to convert.');
        const model = M.modelFromValues(items, notes);
        if (capped) { model.capped = true; model.total = null; notes.push(capNote(LIMITS.TEXT_ROWS)); }
        return model;
    }

    const ZIP_SHEETS = Object.freeze(['xlsx', 'xlsm', 'ods']);
    const isZip = (bytes) => bytes.length >= 22 && bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 3 || bytes[2] === 5);
    const isOle = (bytes) => bytes.length >= 8 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0;
    const LOCKED = 'This file is password protected. Open it in the viewer, enter its password when asked, then convert it from there.';

    /** True when an OpenDocument package lists encrypted parts. Needs the page's JSZip; without it the check is skipped. */
    async function odfLocked(bytes) {
        const Zip = typeof JSZip === 'function' ? JSZip : (typeof require === 'function' ? require('../../libs/jszip.min.js') : null);
        if (!Zip) return false;
        try {
            const entry = (await Zip.loadAsync(bytes)).file('META-INF/manifest.xml');
            return Boolean(entry) && /encryption-data/.test(await entry.async('string'));
        } catch { return false; }
    }

    /** Checks the container before the spreadsheet reader sees it, so a file that is not a spreadsheet is refused in one plain sentence. */
    async function checkSheet(ext, bytes) {
        if (!ZIP_SHEETS.includes(ext)) return;
        if (isOle(bytes)) throw new TableError('encrypted', LOCKED);
        if (!isZip(bytes)) throw new TableError('parse', 'This is not a valid .' + ext + ' file: it is not a spreadsheet package. The file may be damaged, cut short or have the wrong extension.');
        if (ext === 'ods' && await odfLocked(bytes)) throw new TableError('encrypted', LOCKED);
    }

    function readSheet(bytes, XLSX) {
        checkInput(bytes);
        if (!XLSX) throw new TableError('library', 'The spreadsheet reader is not loaded. Reload the window.');
        let book;
        try {
            book = XLSX.read(bytes, { type: 'array', cellDates: true, sheetRows: LIMITS.TEXT_ROWS + 2, bookVBA: false, cellFormula: false, cellStyles: false });
        } catch (e) {
            throw new TableError('parse', 'The spreadsheet could not be read: ' + String((e && e.message) || e).slice(0, 200));
        }
        const name = book.SheetNames && book.SheetNames[0];
        const sheet = name ? book.Sheets[name] : null;
        if (!sheet) throw new TableError('empty', 'The workbook has no sheets.');
        const aoa = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: null, blankrows: false });
        if (aoa.length === 0) throw new TableError('empty', 'The first sheet is empty.');
        const notes = [];
        if (book.SheetNames.length > 1) notes.push('The workbook has ' + book.SheetNames.length + ' sheets. Only the first one, "' + String(name).slice(0, 60) + '", is converted.');
        if (sheet['!merges'] && sheet['!merges'].length) notes.push('Merged cells are not kept: the value sits in the top-left cell and the others are empty.');
        notes.push('Formulas are replaced by their last saved values. Formatting, colours, charts and other sheet features are not kept. The first row is used as the column names.');
        let width = 0;
        for (const row of aoa) if (row.length > width) width = row.length;
        if (width > LIMITS.COLUMNS) { width = LIMITS.COLUMNS; notes.push('Only the first ' + LIMITS.COLUMNS + ' columns are read.'); }
        const { names, changed } = M.cleanHeaders(aoa[0].map((h) => (h === null ? '' : h instanceof Date ? h.toISOString() : String(h))), width);
        if (changed) notes.push(changed + ' column name' + (changed === 1 ? ' was' : 's were') + ' empty or repeated and got a unique name.');
        let rows = aoa.slice(1).map((r) => { const row = r.slice(0, width); while (row.length < width) row.push(null); return row; });
        let capped = false;
        if (rows.length > LIMITS.TEXT_ROWS) { rows = rows.slice(0, LIMITS.TEXT_ROWS); capped = true; notes.push(capNote(LIMITS.TEXT_ROWS)); }
        return { names, hints: names.map(() => ({})), rows, notes, total: capped ? null : rows.length, capped };
    }

    async function readColumnar(ext, bytes, deps) {
        checkInput(bytes);
        const { Sources, win } = deps;
        if (!Sources) throw new TableError('library', 'The data readers are not loaded. Reload the window.');
        const format = Fmt.sniffData(bytes, ext) || COLUMNAR[ext];
        let source;
        try {
            source = await Sources.open(format, bytes, win);
        } catch (e) {
            throw new TableError('parse', String((e && e.message) || e).slice(0, 300));
        }
        try {
            const notes = [];
            const wanted = Math.min(source.columns.length, LIMITS.COLUMNS);
            if (source.columns.length > wanted) notes.push('The file has ' + source.columns.length.toLocaleString('en-US') + ' columns. Only the first ' + LIMITS.COLUMNS + ' are written.');
            const indexes = Array.from({ length: wanted }, (_v, i) => i);
            const total = source.numRows;
            let limit = Math.min(total, LIMITS.COLUMNAR_ROWS);
            const cellBudget = 20000000;
            if (limit * wanted > cellBudget) limit = Math.max(1, Math.floor(cellBudget / Math.max(1, wanted)));
            const rows = [];
            for (let at = 0; at < limit; at += 2000) {
                const batch = await source.read(at, Math.min(limit, at + 2000), indexes);
                for (const row of batch) rows.push(row);
            }
            const capped = total > rows.length;
            if (capped) notes.push('Only the first ' + rows.length.toLocaleString('en-US') + ' of ' + total.toLocaleString('en-US') + ' rows are written.');
            if (source.warnings && source.warnings.includes('truncated')) notes.push('The file looks cut short or damaged. The rows read before the damage are written.');
            const names = M.cleanHeaders(source.columns.slice(0, wanted).map((c) => c.name), wanted);
            if (names.changed) notes.push(names.changed + ' column name' + (names.changed === 1 ? ' was' : 's were') + ' empty or repeated and got a unique name.');
            return { names: names.names, hints: source.columns.slice(0, wanted).map((c) => c.hints || {}), types: source.columns.slice(0, wanted).map((c) => c.type), rows, notes, total, capped };
        } catch (e) {
            if (e instanceof TableError) throw e;
            throw new TableError('parse', 'The rows could not be read: ' + String((e && e.message) || e).slice(0, 300));
        } finally {
            if (typeof source.destroy === 'function') source.destroy();
        }
    }

    /** Reads a file of any supported table type into a model. `deps` is { Sources, XLSX, win }. */
    async function read(ext, bytes, deps) {
        const e = String(ext || '').toLowerCase();
        if (Object.prototype.hasOwnProperty.call(COLUMNAR, e)) return readColumnar(e, bytes, deps);
        if (SHEETS.includes(e)) { await checkSheet(e, bytes); return readSheet(bytes, deps.XLSX); }
        if (DELIMITED.includes(e)) return readDelimited(e, bytes);
        if (JSONS.includes(e)) return readJson(bytes);
        if (LINES.includes(e)) return readJsonl(bytes);
        throw new TableError('unsupported', 'Files of this type cannot be converted here.');
    }

    return { COLUMNAR, SHEETS, DELIMITED, JSONS, LINES, ALL, read, readDelimited, readJson, readJsonl, readSheet, readColumnar };
});
