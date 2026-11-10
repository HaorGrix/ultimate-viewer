/* Spreadsheet tools in the page: the "Save a copy as" menu with its loss warning, find and replace, auto-fit, and the
 * "Edit in the text editor" button. The logic is in sheetTools.js; this file only reads the buttons, shows messages and hands
 * results to the viewer (spreadsheetView.js), which owns the workbook and its undo history.
 * Loaded as a classic script (window.UVSheetToolsUi). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./cellModel.js'), require('./sheetIO.js'), require('./sheetTools.js'), require('./sheetText.js'));
    else root.UVSheetToolsUi = factory(root.UVCells, root.UVSheetIO, root.UVSheetTools, root.UVSheetText);
})(typeof self !== 'undefined' ? self : this, function (Cells, SheetIO, Tools, SheetText) {
    'use strict';

    /** Rows measured for one column when fitting its width; the rest of a longer sheet is not read. */
    const AUTOFIT_ROWS = 5000;
    /** Most columns one auto-fit command measures. */
    const AUTOFIT_COLUMNS = 256;
    const ROWS_PER_PAUSE = 2000;

    /**
     * @param {{ t: Function, postMessage: Function }} ctx the viewer context (see registry.js)
     * @param {object} host what the spreadsheet viewer offers: state, libraries, selection, edits and messages
     */
    function createToolsUi(ctx, host) {
        const t = ctx.t;
        const $ = (id) => document.getElementById(id);
        let awaitingExport = false;
        let pendingTarget = null;
        let busy = false;
        let bound = false;

        const source = () => host.fileData.ext;
        const isFlatSource = () => source() === 'csv' || source() === 'tsv';
        const say = (message) => host.say(message);

        // ---- Save a copy as ----------------------------------------------------------------

        /** Fills the "Save a copy as" menu with every format except the file's own. */
        function fillConvertMenu() {
            const select = $('tb-convert');
            if (!select) return;
            while (select.options.length > 1) select.remove(1);
            Tools.targetsFor(source()).forEach((target) => select.add(new Option(Tools.FORMAT_NAMES[target], target)));
            select.value = '';
        }

        function encoder(text) {
            return new TextEncoder().encode(text);
        }

        /** The text format for a delimited copy: the source's own when it is a CSV or TSV, else UTF-8 with a mark only when it has non-ASCII text (so Excel reads accents). */
        function textFormatFor(text) {
            if (isFlatSource() && host.fileData.textFormat) return host.fileData.textFormat;
            // eslint-disable-next-line no-control-regex
            return { bom: /[^\u0000-\u007f]/.test(text) ? 'utf-8' : 'none', eol: '\n' };
        }

        /** Rows of a large text table, in the cell limit of a conversion, as typed values. Null when the table is too big. */
        async function tableRows() {
            const table = host.table();
            const rows = table.rowCount();
            const cols = table.colCount();
            if (rows * cols > Tools.MAX_CONVERT_CELLS) return null;
            const out = [];
            for (let r = 1; r <= rows; r++) {
                const line = [];
                for (let c = 1; c <= cols; c++) line.push(Tools.typedText(table.get(r, c)));
                out.push(line);
                if (r % ROWS_PER_PAUSE === 0) await host.slicer.tick();
            }
            return out;
        }

        async function tableDelimited(delimiter) {
            const table = host.table();
            const rows = table.rowCount();
            const cols = table.colCount();
            const lines = [];
            for (let r = 1; r <= rows; r++) {
                const fields = [];
                for (let c = 1; c <= cols; c++) fields.push(SheetText.quoteField(table.get(r, c), delimiter));
                lines.push(fields.join(delimiter));
                if (r % ROWS_PER_PAUSE === 0) await host.slicer.tick();
            }
            return lines.join('\n');
        }

        /**
         * The bytes of the copy in the target format.
         * @returns {Promise<Uint8Array | null>} null when the file is too large for that format (already said)
         */
        async function buildCopy(target) {
            const libs = host.libs();
            const delimiter = target === 'tsv' ? '\t' : ',';
            if (host.table()) {
                if (target === 'csv' || target === 'tsv') {
                    const text = await tableDelimited(delimiter);
                    return libs.UVFormats.encodeTextFile(text, textFormatFor(text));
                }
                const rows = await tableRows();
                if (!rows) {
                    say(t('This file has too many cells to convert to {format} here. Convert it to CSV or TSV instead.', { format: Tools.FORMAT_NAMES[target] }));
                    return null;
                }
                if (target === 'json') return encoder(Tools.rowsToJson(rows));
                const book = new libs.ExcelJS.Workbook();
                book.addWorksheet('Sheet1').addRows(rows);
                return new Uint8Array(await book.xlsx.writeBuffer());
            }
            const sheet = host.sheet();
            if (target === 'xlsx') return new Uint8Array(await host.workbook().xlsx.writeBuffer());
            if (target === 'json') return encoder(Tools.rowsToJson(Tools.worksheetRows(sheet)));
            const text = SheetIO.encodeDelimited(SheetIO.getAoa(sheet), libs.XLSX, delimiter);
            return libs.UVFormats.encodeTextFile(text, textFormatFor(text));
        }

        function conversionInfo(target) {
            const names = host.sheetNames();
            const flat = Boolean(host.table());
            return {
                source: source(),
                target,
                sheetCount: names.length,
                sheetName: names[host.state.currentSheetIndex],
                formulaCount: flat || source() !== 'xlsx' ? 0 : Tools.countFormulas(host.sheet()),
            };
        }

        async function runConversion(target) {
            hideNotice();
            say(t('Preparing the {format} copy…', { format: Tools.FORMAT_NAMES[target] }));
            try {
                const bytes = await buildCopy(target);
                if (!bytes) return;
                if (bytes.byteLength === 0) throw new Error('The copy is empty');
                const names = host.sheetNames();
                const sheetName = names.length > 1 && target !== 'xlsx' ? names[host.state.currentSheetIndex] : '';
                const name = Tools.exportFileName(host.fileData.name, target, sheetName);
                const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
                awaitingExport = true;
                ctx.postMessage({ type: 'exportFile', name, format: target, data: buffer }, [buffer]);
                say(t('Choose where to save {name}', { name }));
            } catch (error) {
                console.error('Conversion failed:', error);
                say(t('Export failed: {message}', { message: String((error && error.message) || error) }));
            }
        }

        function hideNotice() {
            const notice = $('sheet-convert-notice');
            if (notice) notice.classList.add('hidden');
            pendingTarget = null;
        }

        /** Shows what the conversion loses and waits for the person to go on. Returns at once when nothing is lost. */
        function startConversion(target) {
            if (!host.hasDocument() || !Tools.TARGETS.includes(target)) return;
            const warnings = Tools.conversionWarnings(conversionInfo(target));
            if (warnings.length === 0) { void runConversion(target); return; }
            const notice = $('sheet-convert-notice');
            const list = $('sheet-convert-list');
            if (!notice || !list) { void runConversion(target); return; }
            pendingTarget = target;
            $('sheet-convert-title').textContent = t('Save a copy as {format}?', { format: Tools.FORMAT_NAMES[target] });
            list.textContent = '';
            warnings.forEach((warning) => {
                const item = document.createElement('li');
                item.textContent = t(warning.key, warning.vars);
                list.appendChild(item);
            });
            notice.classList.remove('hidden');
            $('sheet-convert-go').focus();
        }

        // ---- find and replace --------------------------------------------------------------

        function findModel() {
            if (host.table()) {
                const table = host.table();
                return {
                    sheetCount: 1,
                    rows: () => table.rowCount(),
                    cols: () => table.colCount(),
                    text: (_s, r, c) => table.get(r, c),
                    isFormula: () => false,
                };
            }
            const sheets = host.workbook().worksheets;
            const cellAt = (s, r, c) => {
                const row = sheets[s].findRow(r);
                return row ? row.findCell(c) : undefined;
            };
            return {
                sheetCount: sheets.length,
                rows: (s) => sheets[s].rowCount || 0,
                cols: (s) => sheets[s].columnCount || 0,
                text: (s, r, c) => {
                    const cell = cellAt(s, r, c);
                    return cell ? Cells.cellToText(cell.value, 'display') : '';
                },
                isFormula: (s, r, c) => {
                    const cell = cellAt(s, r, c);
                    const v = cell && cell.value;
                    return Boolean(v && typeof v === 'object' && (v.formula !== undefined || v.sharedFormula !== undefined));
                },
            };
        }

        const findStatus = (message) => { const out = $('sf-status'); if (out) out.textContent = message; };
        const findValue = () => ($('sf-find') ? $('sf-find').value : '');
        const allSheets = () => Boolean($('sf-scope') && $('sf-scope').value === 'all' && !host.table() && host.sheetNames().length > 1);

        function matcher() {
            const m = Tools.createMatcher({ needle: findValue(), matchCase: $('sf-case').checked, wholeCell: $('sf-whole').checked });
            if (!m) findStatus(t('Type the text to find.'));
            return m;
        }

        /** Find and replace works on source rows, so a sort or filter must be cleared first. */
        function viewIsClear() {
            if (!host.grid.isViewActive()) return true;
            findStatus(t('Clear the sort and filter before using find and replace.'));
            return false;
        }

        function activePosition() {
            return { sheet: host.state.currentSheetIndex, row: host.srcRow(host.state.activeRow), col: host.state.activeCol };
        }

        function cellLabel(pos) {
            const label = Cells.getColLetter(pos.col - 1) + pos.row;
            return allSheets() ? host.sheetNames()[pos.sheet] + '!' + label : label;
        }

        async function guarded(work) {
            if (busy || !host.hasDocument()) return;
            busy = true;
            setFindBusy(true);
            try {
                await work();
            } catch (error) {
                console.error('Find and replace failed:', error);
                findStatus(t('Find and replace failed: {message}', { message: String((error && error.message) || error) }));
            } finally {
                busy = false;
                setFindBusy(false);
            }
        }

        function setFindBusy(on) {
            ['sf-prev', 'sf-next', 'sf-replace-one', 'sf-replace-all'].forEach((id) => {
                const el = $(id);
                if (el) el.disabled = on || (host.isReadOnly() && id.startsWith('sf-replace'));
            });
        }

        function step(direction) {
            return guarded(async () => {
                const m = matcher();
                if (!m || !viewIsClear()) return;
                findStatus(t('Searching…'));
                const found = await Tools.findNext(findModel(), m, activePosition(), direction, { allSheets: allSheets(), tick: () => host.slicer.tick() });
                if (!found) { findStatus(t('No matches')); return; }
                host.showCell(found.sheet, found.row, found.col);
                findStatus(t('Found in {cell}', { cell: cellLabel(found) }));
            });
        }

        function replaceOne() {
            return guarded(async () => {
                if (host.isReadOnly()) { findStatus(t('This file is read-only.')); return; }
                const m = matcher();
                if (!m || !viewIsClear()) return;
                const model = findModel();
                const here = activePosition();
                const text = model.text(here.sheet, here.row, here.col);
                if (text !== '' && m.test(text) && !model.isFormula(here.sheet, here.row, here.col)) {
                    const after = m.replace(text, $('sf-replace').value);
                    if (after !== text) await host.applyReplacements([{ sheet: here.sheet, row: here.row, col: here.col, before: text, after }]);
                }
                findStatus(t('Searching…'));
                const found = await Tools.findNext(findModel(), m, here, 1, { allSheets: allSheets(), tick: () => host.slicer.tick() });
                if (!found) { findStatus(t('No more matches')); return; }
                host.showCell(found.sheet, found.row, found.col);
                findStatus(t('Found in {cell}', { cell: cellLabel(found) }));
            });
        }

        function replaceAll() {
            return guarded(async () => {
                if (host.isReadOnly()) { findStatus(t('This file is read-only.')); return; }
                const m = matcher();
                if (!m || !viewIsClear()) return;
                findStatus(t('Searching…'));
                const result = await Tools.collectReplacements(findModel(), m, $('sf-replace').value, { allSheets: allSheets(), sheet: host.state.currentSheetIndex, tick: () => host.slicer.tick() });
                const skipped = result.skippedFormulas > 0 ? ' ' + t('{count} formula cells were left alone.', { count: result.skippedFormulas }) : '';
                if (result.changes.length === 0) { findStatus(result.matched === 0 ? t('No matches') : t('No cells changed.') + skipped); return; }
                if (result.changes.length > host.maxChanges) {
                    findStatus(t('Too many cells would change. Narrow the search to fewer than {limit}.', { limit: host.maxChanges }));
                    return;
                }
                await host.applyReplacements(result.changes);
                findStatus(t('{count} cells changed.', { count: result.changes.length }) + skipped);
            });
        }

        function openFind(withReplace) {
            const panel = $('sheet-find-panel');
            if (!panel || !host.hasDocument()) return;
            panel.classList.remove('hidden');
            const scope = $('sf-scope');
            if (scope) scope.parentElement.classList.toggle('hidden', host.table() !== null || host.sheetNames().length < 2);
            ['sf-replace', 'sf-replace-one', 'sf-replace-all'].forEach((id) => { const el = $(id); if (el) el.disabled = host.isReadOnly(); });
            const input = $(withReplace && !host.isReadOnly() ? 'sf-replace' : 'sf-find');
            const b = host.bounds();
            if (b.minRow === b.maxRow && b.minCol === b.maxCol && !$('sf-find').value) {
                const text = host.currentSource().text(host.srcRow(b.minRow), b.minCol);
                if (text && text.length <= 100 && text.indexOf('\n') < 0) $('sf-find').value = text;
            }
            input.focus();
            input.select();
        }

        function closeFind() {
            const panel = $('sheet-find-panel');
            if (!panel || panel.classList.contains('hidden')) return false;
            panel.classList.add('hidden');
            findStatus('');
            const grid = $('spreadsheet-table');
            if (grid) { const focusable = grid.querySelector('[tabindex]'); if (focusable) focusable.focus({ preventScroll: true }); }
            return true;
        }

        // ---- auto-fit ----------------------------------------------------------------------

        /** Sets the width of the given columns (1-based) to fit their longest text among the first rows. */
        function autoFit(columns) {
            if (!host.hasDocument()) return;
            const src = host.currentSource();
            const extent = host.grid.dataExtent();
            const wanted = columns.filter((c) => c >= 1 && c <= Math.max(1, extent.cols));
            if (wanted.length > AUTOFIT_COLUMNS) { say(t('Too many columns selected. Select fewer than {limit}.', { limit: AUTOFIT_COLUMNS })); return; }
            const rows = Math.min(extent.rows, AUTOFIT_ROWS);
            const widths = {};
            for (const c of wanted) {
                const texts = [];
                for (let r = 1; r <= rows; r++) texts.push(src.text(r, c));
                widths[c] = Tools.fitWidth(texts);
            }
            host.grid.setColumnWidths(widths);
            say(t('Fitted {count} columns to their text.', { count: wanted.length }));
        }

        function autoFitSelection() {
            const b = host.bounds();
            const columns = [];
            for (let c = b.minCol; c <= b.maxCol && columns.length <= AUTOFIT_COLUMNS; c++) columns.push(c);
            autoFit(columns);
        }

        // ---- Edit in the text editor ---------------------------------------------------------------

        function openAsText() {
            if (host.isDirty()) say(t('If you changed the grid, save it first: the text editor shows the file on disk.'));
            ctx.postMessage({ type: 'openAsText' });
        }

        // ---- wiring ------------------------------------------------------------------------

        function onHostMessage(event) {
            const message = event.data;
            if (!awaitingExport || !message || typeof message.type !== 'string') return;
            if (message.type === 'exportSaved') { awaitingExport = false; say(t('Saved {name}', { name: String(message.name || '') })); }
            else if (message.type === 'exportCancelled') { awaitingExport = false; say(t('Export cancelled.')); }
        }

        function onKeyDown(e) {
            const pane = $('spreadsheet-viewer');
            if (!pane || pane.classList.contains('hidden')) return false;
            const mod = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey;
            const key = String(e.key).toLowerCase();
            if (mod && (key === 'f' || key === 'h')) { openFind(key === 'h'); e.preventDefault(); return true; }
            if (e.key === 'Escape' && pendingTarget) { hideNotice(); e.preventDefault(); return true; }
            return false;
        }

        /** Looks up the buttons (the page is rebuilt for every file) and attaches their handlers once. */
        function bind() {
            fillConvertMenu();
            const textButton = $('tb-open-text');
            if (textButton) textButton.classList.toggle('hidden', !/^(csv|tsv)$/i.test(String(host.fileData.originalExt || host.fileData.ext || '')));
            if (bound) return;
            bound = true;
            const on = (id, handler) => { const el = $(id); if (el) el.onclick = handler; };
            const select = $('tb-convert');
            if (select) select.onchange = () => { const target = select.value; select.value = ''; startConversion(target); };
            on('sheet-convert-go', () => { const target = pendingTarget; if (target) void runConversion(target); });
            on('sheet-convert-cancel', hideNotice);
            on('tb-find', () => openFind(false));
            on('tb-autofit', autoFitSelection);
            on('tb-open-text', openAsText);
            on('sf-next', () => { void step(1); });
            on('sf-prev', () => { void step(-1); });
            on('sf-replace-one', () => { void replaceOne(); });
            on('sf-replace-all', () => { void replaceAll(); });
            on('sf-close', closeFind);
            const find = $('sf-find');
            if (find) find.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); void step(e.shiftKey ? -1 : 1); } };
            const replace = $('sf-replace');
            if (replace) replace.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); void replaceOne(); } };
            const panel = $('sheet-find-panel');
            if (panel) panel.onkeydown = (e) => { if (e.key === 'Escape') { closeFind(); e.preventDefault(); e.stopPropagation(); } };
            window.addEventListener('message', onHostMessage);
        }

        function destroy() {
            window.removeEventListener('message', onHostMessage);
            bound = false;
        }

        return { bind, onKeyDown, autoFit, openFind, closeFind, startConversion, destroy };
    }

    return { createToolsUi, AUTOFIT_ROWS, AUTOFIT_COLUMNS };
});
