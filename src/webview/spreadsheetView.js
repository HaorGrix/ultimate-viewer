/* global Element */
/* Spreadsheet viewer and editor: toolbar, formula bar, selection, cell editing, undo and save.
 * The grid itself is in sheetGrid.js, cell logic in cellModel.js, reading and writing in sheetIO.js and undo in
 * sheetHistory.js. This file only wires them to the page and registers the formats with UVRegistry.
 * Loaded as a classic script (window.UVSpreadsheet). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('./cellModel.js'), require('./sheetIO.js'), require('./sheetHistory.js'), require('./sheetGrid.js'), require('./sheetText.js'), require('./sheetToolsUi.js'));
    } else {
        root.UVSpreadsheet = factory(root.UVCells, root.UVSheetIO, root.UVSheetHistory, root.UVSheetGrid, root.UVSheetText, root.UVSheetToolsUi);
        if (root.UVRegistry) {
            root.UVSpreadsheet.registerWith(root.UVRegistry, () => ({ ExcelJS: root.ExcelJS, XLSX: root.XLSX, JSZip: root.JSZip, UVFormats: root.UVFormats }));
        }
    }
})(typeof self !== 'undefined' ? self : this, function (Cells, SheetIO, SheetHistory, SheetGrid, SheetText, SheetToolsUi) {
    'use strict';

    const FORMATS = ['xlsx', 'xls', 'ods', 'csv', 'tsv'];
    /** Most cells one command (Delete, paste, copy, a format change) touches, so a command never freezes the page. */
    const MAX_COMMAND_CELLS = 250000;
    const STATS_DEBOUNCE_MS = 150;

    /** Builds one spreadsheet viewer bound to the shared viewer context (see registry.js). */
    function createSpreadsheetView(ctx, libs) {
        const { fileData } = ctx;
        const S = {
            currentWorkbook: null, currentSheetIndex: 0,
            activeRow: 1, activeCol: 1,
            startSelectionRow: 1, startSelectionCol: 1, endSelectionRow: 1, endSelectionCol: 1,
            isSelectingRange: false, table: null, truncated: false,
            viewState: { sortCol: 0, sortDir: 'asc', filterCol: 0, filterText: '', frozen: false },
        };
        const history = SheetHistory.createHistory();
        /** The remembered reading choices for a CSV or TSV file (see csvDialect.js). Anything but the defaults opens the file read-only. */
        let dialect = null;
        let dialectFile = null;
        let strip = null;
        const win = () => document.defaultView;
        const Dialect = () => win().UVCsvDialect;
        const dialectActive = () => Boolean(dialect) && Dialect() !== undefined && !Dialect().isDefault(dialect);

        // Toolbar and formula bar elements, looked up on every render.
        let tbUndo, tbRedo, tbFontFamily, tbFontSize, tbBold, tbItalic, tbUnderline, tbStrike;
        let tbTextColorBtn, tbTextColor, tbTextColorIndicator, tbFillColorBtn, tbFillColor, tbFillColorIndicator;
        let tbAlignLeft, tbAlignCenter, tbAlignRight, tbWrap, tbMerge;
        let tbAddRow, tbDelRow, tbAddCol, tbDelCol, tbAddRowAbove, tbAddColLeft;
        let formulaCellIndicator, formulaInput;
        let statusSelectionInfo, statusStatCount, statusStatSum, statusStatAvg, statusStatMin, statusStatMax, statusViewInfo;
        let textSource = null;
        let statsTimer = null;
        let statsToken = 0;
        const slicer = SheetText.createSlicer();

        const $ = (id) => document.getElementById(id);
        const sheet = () => S.currentWorkbook.worksheets[S.currentSheetIndex];
        const isText = () => S.table !== null;
        /** True for xlsm, xltx, xltm, xls, xlsb and ods when the copy editors are on: cells are edited here and the result is saved as a new .xlsx (engines/editorsOffice/officeEditUi.js). The file itself is never written. */
        const copyMode = () => fileData.copyEditing === true && Boolean(win().UVSheetCopyCore) && win().UVSheetCopyCore.isCopySheet(fileData.originalExt);
        const isReadOnly = () => (Boolean(fileData.readOnly) && !copyMode()) || (fileData.ext === 'xlsb' && !copyMode()) || S.truncated || (isDelimited() && dialectActive());
        const isDelimited = () => fileData.ext === 'csv' || fileData.ext === 'tsv';
        const hasDocument = () => isText() || S.currentWorkbook !== null;
        const currentSource = () => (isText() ? textSource : SheetGrid.sheetSource(sheet()));
        const sheetNames = () => (isText() ? ['Sheet1'] : S.currentWorkbook.worksheets.map((w) => w.name));
        const srcRow = (d) => grid.srcRow(d);
        const say = (message) => { if (statusViewInfo) statusViewInfo.textContent = message; };
        const FORMAT_BUTTONS = ['tb-bold', 'tb-italic', 'tb-underline', 'tb-strike', 'tb-font-family', 'tb-font-size', 'tb-text-color-btn', 'tb-fill-color-btn',
            'tb-align-left', 'tb-align-center', 'tb-align-right', 'tb-wrap', 'tb-merge', 'tb-add-row', 'tb-add-row-above', 'tb-del-row', 'tb-add-col', 'tb-add-col-left', 'tb-del-col'];
        const bounds = () => Cells.selectionBounds({ startRow: S.startSelectionRow, endRow: S.endSelectionRow, startCol: S.startSelectionCol, endCol: S.endSelectionCol });
        let revision = 0;
        let pendingNote = '';
        let savedCache = null;
        const markWorkbookDirty = () => {
            revision += 1;
            if (copyMode()) return;
            ctx.postMessage({ type: 'contentChanged' });
        };

        function querySpreadsheetDOMElements() {
            tbUndo = $('tb-undo'); tbRedo = $('tb-redo');
            tbFontFamily = $('tb-font-family'); tbFontSize = $('tb-font-size');
            tbBold = $('tb-bold'); tbItalic = $('tb-italic'); tbUnderline = $('tb-underline'); tbStrike = $('tb-strike');
            tbTextColorBtn = $('tb-text-color-btn'); tbTextColor = $('tb-text-color'); tbTextColorIndicator = $('tb-text-color-indicator');
            tbFillColorBtn = $('tb-fill-color-btn'); tbFillColor = $('tb-fill-color'); tbFillColorIndicator = $('tb-fill-color-indicator');
            tbAlignLeft = $('tb-align-left'); tbAlignCenter = $('tb-align-center'); tbAlignRight = $('tb-align-right');
            tbWrap = $('tb-wrap'); tbMerge = $('tb-merge');
            tbAddRow = $('tb-add-row'); tbDelRow = $('tb-del-row'); tbAddCol = $('tb-add-col'); tbDelCol = $('tb-del-col');
            tbAddRowAbove = $('tb-add-row-above'); tbAddColLeft = $('tb-add-col-left');
            formulaCellIndicator = $('formula-cell-indicator'); formulaInput = $('formula-input');
            statusSelectionInfo = $('status-selection-info'); statusStatCount = $('status-stat-count');
            statusStatSum = $('status-stat-sum'); statusStatAvg = $('status-stat-avg');
            statusStatMin = $('status-stat-min'); statusStatMax = $('status-stat-max'); statusViewInfo = $('status-view-info');
        }

        // ---- changing the workbook ------------------------------------------------------------
        // Every change goes through history.exec so edits, undo, redo and save run one at a time in order.

        function report(error, what) {
            console.error(what + ' failed:', error);
        }

        /** Changes cell values or styles and records a small undo delta. `pick` lists the cells to touch. */
        function editCells(pick, mutate) {
            return history.exec(() => {
                const ws = sheet();
                history.recordCells(S.currentSheetIndex, pick(ws), () => mutate(ws));
                grid.refresh();
                afterDataChange();
            }).catch((error) => report(error, 'Edit'));
        }

        /** Changes cells of a large text table. `changes` hold source rows: `{ row, col, text }`. */
        function editText(changes) {
            return history.exec(() => {
                const done = [];
                for (const change of changes) {
                    const before = S.table.set(change.row, change.col, change.text);
                    if (before !== change.text) done.push({ row: change.row, col: change.col, before, after: change.text });
                }
                if (done.length === 0) return;
                history.recordChanges(0, done);
                grid.refresh();
                afterDataChange();
            }).catch((error) => report(error, 'Edit'));
        }

        function afterDataChange() {
            markWorkbookDirty();
            const query = $('sheet-search-input');
            if (query && query.value) void grid.runSearch(query.value, true);
        }

        const tooMany = () => say(ctx.t('Too many cells selected. Select fewer than {limit}.', { limit: MAX_COMMAND_CELLS }));

        /** The selected cells as source positions, or null when the selection is too big for one command. */
        function selectedCells() {
            const b = bounds();
            if ((b.maxRow - b.minRow + 1) * (b.maxCol - b.minCol + 1) > MAX_COMMAND_CELLS) { tooMany(); return null; }
            const out = [];
            for (let r = b.minRow; r <= b.maxRow; r++) for (let c = b.minCol; c <= b.maxCol; c++) out.push({ row: srcRow(r), col: c });
            return out;
        }

        function selectionTargets(ws) {
            const cells = selectedCells();
            return cells ? cells.map((p) => ({ row: p.row, col: p.col, cell: ws.getRow(p.row).getCell(p.col) })) : [];
        }

        function applySelectionFormat(formatFn) {
            if (!S.currentWorkbook) return;
            void editCells(selectionTargets, () => selectionTargets(sheet()).forEach((t) => formatFn(t.cell)));
        }

        /** Row and column inserts, deletes and merges move cells, so they keep a whole-workbook snapshot. */
        function structuralEdit(mutate) {
            return history.exec(async () => {
                await history.recordSnapshot(() => S.currentWorkbook.xlsx.writeBuffer());
                const ws = sheet();
                grid.resetView();
                mutate(ws);
                grid.renderGrid();
                afterDataChange();
            }).catch((error) => report(error, 'Edit'));
        }

        const historyEnv = {
            applyCells(entry, direction) {
                if (isText()) {
                    entry.changes.forEach((change) => S.table.set(change.row, change.col, change[direction]));
                    return;
                }
                // A change may name its own sheet (a replace across all sheets is one undo step).
                entry.changes.forEach((change) => {
                    const ws = S.currentWorkbook.worksheets[change.sheet !== undefined ? change.sheet : entry.sheet];
                    SheetHistory.restoreCell(ws.getRow(change.row).getCell(change.col), change[direction]);
                });
            },
            snapshot: () => S.currentWorkbook.xlsx.writeBuffer(),
            restore: (buffer) => S.currentWorkbook.xlsx.load(buffer),
        };

        function runHistory(step, what) {
            return history.exec(async () => {
                const structural = (step === history.undo ? history.peekUndo() : history.peekRedo()) === 'snapshot';
                if (!(await step(historyEnv))) return;
                if (structural) { grid.resetView(); grid.renderGrid(); } else if (isText()) grid.refresh(); else grid.renderGrid();
                afterDataChange();
            }).catch((error) => report(error, what));
        }

        const performUndo = () => runHistory(history.undo, 'Undo');
        const performRedo = () => runHistory(history.redo, 'Redo');

        function mergeSelectedRange() {
            if (!S.currentWorkbook) return;
            if (grid.isViewActive()) { say(ctx.t('Clear the sort and filter before merging cells.')); return; }
            const b = bounds();
            if (b.minRow === b.maxRow && b.minCol === b.maxCol) return;
            const rangeStr = Cells.rangeLabel(b);
            void structuralEdit((ws) => {
                const merged = ws.model && ws.model.merges && ws.model.merges.includes(rangeStr);
                try {
                    if (merged) ws.unmergeCells(rangeStr);
                    else ws.mergeCells(rangeStr);
                } catch (err) {
                    console.error('Merge/Unmerge failed:', err);
                }
            });
        }

        function clearActiveCells() {
            if (!hasDocument() || isReadOnly()) return;
            if (isText()) {
                const cells = selectedCells();
                if (cells) void editText(cells.map((p) => ({ row: p.row, col: p.col, text: '' })));
                return;
            }
            void editCells(selectionTargets, (ws) => selectionTargets(ws).forEach((t) => { t.cell.value = null; }));
        }

        // ---- toolbar ----------------------------------------------------------------------------

        let listenersInitialized = false;

        /** Deletes every selected row, last first. ExcelJS shifts rows wrongly when asked to remove several at once, so they go one by one. */
        function deleteSelectedRows() {
            if (!S.currentWorkbook) return;
            const b = bounds();
            const rows = [];
            for (let d = b.minRow; d <= b.maxRow; d++) rows.push(srcRow(d));
            const first = Math.min(...rows);
            void structuralEdit((ws) => {
                rows.sort((x, y) => y - x).forEach((row) => ws.spliceRows(row, 1));
                S.activeRow = Math.max(1, first - 1);
                S.startSelectionRow = S.activeRow; S.endSelectionRow = S.activeRow;
            });
        }

        function deleteSelectedColumns() {
            if (!S.currentWorkbook) return;
            const b = bounds();
            void structuralEdit((ws) => {
                ws.spliceColumns(b.minCol, b.maxCol - b.minCol + 1);
                S.activeCol = Math.max(1, b.minCol - 1);
                S.startSelectionCol = S.activeCol; S.endSelectionCol = S.activeCol;
            });
        }

        /** Flips a font flag for the selection, judged by the active cell. `off` is the value that means "not set". */
        function toggleFont(prop, isOn, off) {
            const cell = sheet().getRow(srcRow(S.activeRow)).getCell(S.activeCol);
            const value = isOn(cell) ? off : true;
            applySelectionFormat((c) => { c.font = { ...c.font, [prop]: value }; });
        }

        function registerToolbarListeners() {
            if (listenersInitialized) return;
            listenersInitialized = true;

            if (tbUndo) tbUndo.onclick = () => performUndo();
            if (tbRedo) tbRedo.onclick = () => performRedo();

            if (tbBold) tbBold.onclick = () => toggleFont('bold', (c) => !!(c.font && c.font.bold), false);
            if (tbItalic) tbItalic.onclick = () => toggleFont('italic', (c) => !!(c.font && c.font.italic), false);
            if (tbUnderline) tbUnderline.onclick = () => toggleFont('underline', (c) => !!(c.font && c.font.underline && c.font.underline !== 'none'), 'none');
            if (tbStrike) tbStrike.onclick = () => toggleFont('strike', (c) => !!(c.font && c.font.strike), false);

            if (tbFontFamily) tbFontFamily.onchange = () => {
                const family = tbFontFamily.value;
                applySelectionFormat((c) => { c.font = { ...c.font, name: family }; });
            };
            if (tbFontSize) tbFontSize.onchange = () => {
                const size = parseInt(tbFontSize.value, 10);
                applySelectionFormat((c) => { c.font = { ...c.font, size }; });
            };

            if (tbTextColorBtn) tbTextColorBtn.onclick = () => tbTextColor.click();
            if (tbTextColor) tbTextColor.onchange = () => {
                const hex = tbTextColor.value;
                if (tbTextColorIndicator) tbTextColorIndicator.style.backgroundColor = hex;
                const argb = Cells.hexToArgb(hex);
                applySelectionFormat((c) => { c.font = { ...c.font, color: { argb } }; });
            };

            if (tbFillColorBtn) tbFillColorBtn.onclick = () => tbFillColor.click();
            if (tbFillColor) tbFillColor.onchange = () => {
                const hex = tbFillColor.value;
                if (tbFillColorIndicator) tbFillColorIndicator.style.backgroundColor = hex;
                const argb = Cells.hexToArgb(hex);
                applySelectionFormat((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb } }; });
            };

            const align = (horizontal) => () => applySelectionFormat((c) => { c.alignment = { ...c.alignment, horizontal }; });
            if (tbAlignLeft) tbAlignLeft.onclick = align('left');
            if (tbAlignCenter) tbAlignCenter.onclick = align('center');
            if (tbAlignRight) tbAlignRight.onclick = align('right');

            if (tbWrap) tbWrap.onclick = () => {
                const cell = sheet().getRow(srcRow(S.activeRow)).getCell(S.activeCol);
                const wrapped = !!(cell.alignment && cell.alignment.wrapText);
                applySelectionFormat((c) => { c.alignment = { ...c.alignment, wrapText: !wrapped }; });
            };

            if (tbMerge) tbMerge.onclick = () => mergeSelectedRange();

            if (tbAddRow) tbAddRow.onclick = () => { const at = srcRow(S.activeRow); void structuralEdit((ws) => { S.activeRow = at; ws.spliceRows(at + 1, 0, []); }); };
            if (tbAddRowAbove) tbAddRowAbove.onclick = () => { const at = srcRow(S.activeRow); void structuralEdit((ws) => { S.activeRow = at; ws.spliceRows(at, 0, []); }); };
            if (tbDelRow) tbDelRow.onclick = () => deleteSelectedRows();
            if (tbAddCol) tbAddCol.onclick = () => { void structuralEdit((ws) => ws.spliceColumns(S.activeCol + 1, 0, [])); };
            if (tbAddColLeft) tbAddColLeft.onclick = () => { void structuralEdit((ws) => ws.spliceColumns(S.activeCol, 0, [])); };
            if (tbDelCol) tbDelCol.onclick = () => deleteSelectedColumns();

            if (formulaInput) formulaInput.onkeydown = (e) => {
                if (e.key !== 'Enter' || isReadOnly()) return;
                commitCellText(S.activeRow, S.activeCol, formulaInput.value);
                formulaInput.blur();
            };

            document.addEventListener('keydown', onKeyDown);
            document.addEventListener('copy', onCopy);
            document.addEventListener('cut', onCopy);
            document.addEventListener('paste', onPaste);
        }

        function onKeyDown(e) {
            if (document.getElementById('spreadsheet-viewer').classList.contains('hidden')) return;
            // Enter and Space on a focused toolbar or header button press that button; the grid must not take them.
            if ((e.key === 'Enter' || e.key === ' ') && document.activeElement && document.activeElement.tagName === 'BUTTON') return;
            const isEditing = document.querySelector('#spreadsheet-table textarea') !== null;
            const isFormulaBarFocused = document.activeElement === formulaInput;
            const isSearchFocused = document.activeElement === $('sheet-search-input');
            const typing = document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);

            if (!isEditing && tools.onKeyDown(e)) return;
            if (isEditing || isFormulaBarFocused || isSearchFocused || typing) {
                if (e.key === 'Escape') {
                    if (isEditing) cancelCellEdit($(`cell-${S.activeRow}-${S.activeCol}`));
                    e.preventDefault();
                } else if (e.key === 'Enter' && !e.shiftKey && isEditing) {
                    finishCellEdit($(`cell-${S.activeRow}-${S.activeCol}`), S.activeRow, S.activeCol);
                    moveActiveCell(1, 0);
                    e.preventDefault();
                }
                return;
            }

            if (!hasDocument()) return;
            // The Bold, Italic and Underline buttons advertise Ctrl+B, Ctrl+I and Ctrl+U (Cmd on a Mac): press the button.
            const formatButton = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey ? { b: 'tb-bold', i: 'tb-italic', u: 'tb-underline' }[String(e.key).toLowerCase()] : undefined;
            if (formatButton) {
                const button = $(formatButton);
                if (button && !button.disabled && !isReadOnly()) { button.click(); e.preventDefault(); }
                return;
            }
            if (grid.handleNavKey(e)) { e.preventDefault(); return; }
            let handled = true;
            switch (e.key) {
                case 'Tab': moveActiveCell(0, e.shiftKey ? -1 : 1); break;
                case 'Enter': {
                    grid.reveal(S.activeRow, S.activeCol);
                    const activeTd = grid.cellEl(S.activeRow, S.activeCol);
                    if (activeTd && !isReadOnly()) startCellEdit(activeTd, S.activeRow, S.activeCol);
                    break;
                }
                case 'Backspace':
                case 'Delete': clearActiveCells(); break;
                default: handled = false;
            }
            if (handled) e.preventDefault();
        }

        // ---- selection, formula bar, toolbar state -------------------------------------------

        function updateFormulaBar() {
            if (!hasDocument() || !grid.displayRowCount()) return;
            formulaCellIndicator.textContent = Cells.getColLetter(S.activeCol - 1) + srcRow(S.activeRow);
            formulaInput.value = currentSource().editText(srcRow(S.activeRow), S.activeCol);
        }

        // A cell can use a font or size the list does not offer; add it so the box never shows a wrong value.
        function setSelectValue(select, value) {
            if (!Array.from(select.options).some((o) => o.value === value)) select.add(new Option(value, value));
            select.value = value;
        }

        function syncToolbarWithCell(found) {
            if (!hasDocument()) return;
            const cell = found || {};
            setSelectValue(tbFontFamily, (cell.font && cell.font.name) || 'Arial');
            setSelectValue(tbFontSize, String(Math.round((cell.font && cell.font.size) || 11)));

            tbBold.classList.toggle('active', !!(cell.font && cell.font.bold));
            tbItalic.classList.toggle('active', !!(cell.font && cell.font.italic));
            tbUnderline.classList.toggle('active', !!(cell.font && cell.font.underline && cell.font.underline !== 'none'));
            tbStrike.classList.toggle('active', !!(cell.font && cell.font.strike));

            tbTextColorIndicator.style.backgroundColor = cell.font && cell.font.color && cell.font.color.argb
                ? Cells.argbToHex(cell.font.color.argb) : 'var(--fg-color)';
            tbFillColorIndicator.style.backgroundColor = cell.fill && cell.fill.type === 'pattern' && cell.fill.pattern === 'solid' && cell.fill.fgColor && cell.fill.fgColor.argb
                ? Cells.argbToHex(cell.fill.fgColor.argb) : 'transparent';

            const align = (cell.alignment && cell.alignment.horizontal) || 'left';
            tbAlignLeft.classList.toggle('active', align === 'left');
            tbAlignCenter.classList.toggle('active', align === 'center');
            tbAlignRight.classList.toggle('active', align === 'right');
            tbWrap.classList.toggle('active', !!(cell.alignment && cell.alignment.wrapText));
        }

        function setStat(el, text) {
            if (!el) return;
            el.textContent = text;
            el.classList.toggle('hidden', text === '');
        }

        function showStats(label, stats) {
            const t = ctx.t;
            statusSelectionInfo.textContent = t('Selected: {range}', { range: label });
            if (!stats || stats.count <= 1) {
                [statusStatCount, statusStatSum, statusStatAvg, statusStatMin, statusStatMax].forEach((el) => setStat(el, ''));
                return;
            }
            setStat(statusStatCount, t('Count: {n}', { n: stats.count }));
            const n = (v) => Number(v.toFixed(3));
            if (stats.numCount > 0) {
                setStat(statusStatSum, t('Sum: {n}', { n: n(stats.sum) }));
                setStat(statusStatAvg, t('Avg: {n}', { n: n(stats.avg) }));
                setStat(statusStatMin, t('Min: {n}', { n: n(stats.min) }));
                setStat(statusStatMax, t('Max: {n}', { n: n(stats.max) }));
            } else {
                [statusStatSum, statusStatAvg, statusStatMin, statusStatMax].forEach((el) => setStat(el, ''));
            }
        }

        /** Updates the selection summary (count, sum, average, minimum, maximum). Big selections are counted in slices and cancelled by the next change. */
        async function calculateRangeStats() {
            if (!hasDocument() || !grid.displayRowCount()) return;
            const token = ++statsToken;
            const b = bounds();
            const label = Cells.rangeLabel(b);
            const source = currentSource();
            const cells = (b.maxRow - b.minRow + 1) * (b.maxCol - b.minCol + 1);
            if (cells > 20000) { showStats(label, null); setStat(statusStatCount, ctx.t('Calculating…')); }
            const stats = await Cells.summarizeRange((r, c) => source.statValue(srcRow(r), c), b, { slicer, isCancelled: () => token !== statsToken });
            if (token !== statsToken || stats.cancelled) return;
            showStats(label, stats);
        }

        function scheduleStats() {
            if (statsTimer) clearTimeout(statsTimer);
            statsTimer = setTimeout(() => { statsTimer = null; void calculateRangeStats().catch((error) => report(error, 'Selection summary')); }, STATS_DEBOUNCE_MS);
        }

        /** Runs after every change of the selection, from the mouse or the keyboard. */
        function onSelectionChanged() {
            updateFormulaBar();
            syncToolbarWithCell(currentSource().style(srcRow(S.activeRow), S.activeCol));
            statusSelectionInfo.textContent = ctx.t('Selected: {range}', { range: Cells.rangeLabel(bounds()) });
            scheduleStats();
        }

        function moveActiveCell(rowDiff, colDiff) {
            if (!hasDocument()) return;
            grid.moveBy(rowDiff, colDiff, false);
        }

        // ---- copy and paste -------------------------------------------------------------------

        const clipboardTarget = (e) => {
            const pane = $('spreadsheet-viewer');
            if (!pane || pane.classList.contains('hidden') || !hasDocument()) return false;
            const active = document.activeElement;
            if (active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) return false;
            return !(e.target instanceof Element && e.target.closest('input, textarea, select'));
        };

        function onCopy(e) {
            if (!clipboardTarget(e) || !e.clipboardData) return;
            const b = bounds();
            if ((b.maxRow - b.minRow + 1) * (b.maxCol - b.minCol + 1) > MAX_COMMAND_CELLS) { tooMany(); return; }
            const source = currentSource();
            const rows = [];
            for (let r = b.minRow; r <= b.maxRow; r++) {
                const line = [];
                for (let c = b.minCol; c <= b.maxCol; c++) line.push(source.editText(srcRow(r), c));
                rows.push(line);
            }
            e.clipboardData.setData('text/plain', Cells.formatClipboard(rows));
            e.preventDefault();
            if (e.type === 'cut') clearActiveCells();
        }

        function onPaste(e) {
            if (!clipboardTarget(e) || !e.clipboardData || isReadOnly()) return;
            const text = e.clipboardData.getData('text/plain');
            if (!text) return;
            e.preventDefault();
            const block = Cells.parseClipboard(text);
            const b = bounds();
            const height = block.length;
            const width = block.reduce((m, row) => Math.max(m, row.length), 0);
            if (height * width > MAX_COMMAND_CELLS) { tooMany(); return; }
            const lastRow = grid.displayRowCount();
            const lastCol = grid.colCount();
            const placed = [];
            for (let i = 0; i < height && b.minRow + i <= lastRow; i++) {
                for (let j = 0; j < block[i].length && b.minCol + j <= lastCol; j++) placed.push({ row: srcRow(b.minRow + i), col: b.minCol + j, text: block[i][j] });
            }
            if (isText()) { void editText(placed); return; }
            void editCells((ws) => placed.map((p) => ({ row: p.row, col: p.col, cell: ws.getRow(p.row).getCell(p.col) })), (ws) => {
                placed.forEach((p) => {
                    const cell = ws.getRow(p.row).getCell(p.col);
                    if (p.text !== Cells.cellToText(cell.value, 'edit')) cell.value = Cells.parseCellInput(p.text, cell.value);
                });
            });
        }

        // ---- cell editing ---------------------------------------------------------------------

        /** Sets one cell from typed text, recording undo, unless the text is what the cell already shows. */
        function commitCellText(row, col, text) {
            const src = srcRow(row);
            if (text === currentSource().editText(src, col)) return false;
            if (isText()) {
                void editText([{ row: src, col, text }]);
                return true;
            }
            const previous = sheet().getRow(src).getCell(col).value;
            void editCells((ws) => [{ row: src, col, cell: ws.getRow(src).getCell(col) }], (ws) => {
                ws.getRow(src).getCell(col).value = Cells.parseCellInput(text, previous);
            });
            return true;
        }

        function startCellEdit(td, rIndex, cIndex) {
            if (td.querySelector('textarea') || isReadOnly()) return;
            td.dataset.originalText = td.textContent;
            td.textContent = '';
            td.classList.add('sg-editing');
            grid.setEditingRow(rIndex);

            const textarea = document.createElement('textarea');
            textarea.value = currentSource().editText(srcRow(rIndex), cIndex);
            textarea.className = 'sg-editor';
            textarea.setAttribute('aria-label', ctx.t('Edit cell {cell}', { cell: Cells.getColLetter(cIndex - 1) + srcRow(rIndex) }));
            td.appendChild(textarea);
            textarea.focus();
            textarea.onblur = () => finishCellEdit(td, rIndex, cIndex);
        }

        function finishCellEdit(td, rIndex, cIndex) {
            const textarea = td.querySelector('textarea');
            if (!textarea) return;
            const newVal = textarea.value;
            // The editor is removed before the grid is redrawn, so its blur cannot start a second redraw.
            td.textContent = '';
            td.classList.remove('sg-editing');
            grid.setEditingRow(0);
            // Nothing typed: the cell keeps its exact value (dates, rich text, links) and the file stays clean.
            if (newVal === currentSource().editText(srcRow(rIndex), cIndex)) {
                grid.refresh();
                return;
            }
            td.textContent = newVal;
            commitCellText(rIndex, cIndex, newVal);
        }

        function cancelCellEdit(td) {
            if (!td || !td.querySelector('textarea')) return;
            td.textContent = td.dataset.originalText || '';
            td.classList.remove('sg-editing');
            grid.setEditingRow(0);
        }

        // ---- the grid, wired to this view ------------------------------------------------------

        const grid = SheetGrid.createGrid(S, {
            source: currentSource,
            sheetNames,
            t: (key, vars) => ctx.t(key, vars),
            readOnly: isReadOnly,
            startEdit: startCellEdit,
            markDirty: markWorkbookDirty,
            selectionChanged: onSelectionChanged,
            afterRender: updateFormulaBar,
            status: say,
            autoFit: (column) => tools.autoFit([column]),
        });

        // ---- spreadsheet tools: save a copy as, find and replace, auto-fit, Edit in the text editor -----------

        /** Selects a cell given by sheet index and source row, switching sheet first. */
        function showCell(sheetIndex, row, col) {
            if (sheetIndex !== S.currentSheetIndex) {
                grid.loadSheet(sheetIndex);
                grid.renderSheetTabs();
            }
            grid.moveTo(row, col, false);
            grid.updateGridHighlights();
            calculateRangeStats().catch((error) => report(error, 'Selection summary'));
        }

        /**
         * Writes replaced text into cells as one undo step. `changes` hold sheet index, source row, column and the new text.
         * Text goes through the same typing rules as the cell editor (plain numbers become numbers).
         */
        function applyReplacements(changes) {
            if (isText()) return editText(changes.map((change) => ({ row: change.row, col: change.col, text: change.after })));
            return history.exec(() => {
                const recorded = changes.map((change) => {
                    const cell = S.currentWorkbook.worksheets[change.sheet].getRow(change.row).getCell(change.col);
                    const before = SheetHistory.captureCell(cell);
                    // A text cell stays text (a replace must not turn "=cat" into a formula); other cells follow the typing rules.
                    cell.value = typeof cell.value === 'string' ? change.after : Cells.parseCellInput(change.after, cell.value);
                    return { sheet: change.sheet, row: change.row, col: change.col, before, after: SheetHistory.captureCell(cell) };
                });
                history.recordChanges(S.currentSheetIndex, recorded);
                grid.refresh();
                afterDataChange();
            }).catch((error) => report(error, 'Replace'));
        }

        const tools = SheetToolsUi.createToolsUi(ctx, {
            fileData,
            state: S,
            grid,
            slicer,
            maxChanges: MAX_COMMAND_CELLS,
            libs: () => libs(),
            say,
            t: ctx.t,
            hasDocument,
            isReadOnly,
            isDirty: () => revision > 0,
            table: () => S.table,
            workbook: () => S.currentWorkbook,
            sheet,
            sheetNames,
            currentSource,
            srcRow,
            bounds,
            showCell,
            applyReplacements,
        });

        // ---- load and save --------------------------------------------------------------------

        function setLargeMode(on) {
            FORMAT_BUTTONS.forEach((id) => { const el = $(id); if (el) el.disabled = on; });
            say(on ? ctx.t('Large file: formatting and row or column changes are off.') : '');
        }

        async function openLarge(bytes) {
            ctx.showPane('spreadsheet-viewer');
            const label = (f) => ctx.t('Reading rows… {percent}%', { percent: Math.round(f * 100) });
            grid.showProgress(0, label(0));
            try {
                const opened = await SheetText.openTextTable(bytes, dialectActive() ? 'csv' : fileData.ext, { slicer, onProgress: (f) => grid.showProgress(f, label(f)) });
                S.table = opened.table;
                S.currentWorkbook = null;
                S.truncated = opened.table.truncated;
                textSource = SheetGrid.tableSource(opened.table);
                fileData.textFormat = opened.textFormat;
            } finally {
                grid.showProgress(null);
            }
            setLargeMode(true);
            if (S.truncated) say(ctx.t('Only the first {limit} rows are shown. The file is read-only.', { limit: SheetText.MAX_ROWS }));
        }

        async function render() {
            querySpreadsheetDOMElements();
            registerToolbarListeners();
            if (!fileData.bytes) throw new Error('No file content loaded');

            revision = 0;
            S.table = null;
            S.truncated = false;
            textSource = null;
            savedCache = null;
            history.clear();
            if (dialectFile !== fileData.name) { dialect = Dialect() ? Dialect().defaults() : null; dialectFile = fileData.name; }
            let bytes = fileData.bytes;
            let ext = fileData.ext;
            let header = null;
            if (isDelimited() && dialectActive()) {
                // Read with the chosen choices: the text is converted to plain comma text in memory; the file is untouched.
                const applied = Dialect().apply(bytes, dialect, (b) => libs().UVFormats.decodeTextFile(b).text, fileData.ext);
                bytes = new TextEncoder().encode(applied.text);
                ext = 'csv';
                header = applied.header;
                const notes = [];
                if (applied.replaced > 0) notes.push(ctx.t('Some bytes are not valid in this encoding and show as a replacement character.'));
                if (applied.truncated) notes.push(ctx.t('Only the first rows are shown.'));
                notes.push(ctx.t('Read-only: viewing with your format choices. The file is not rewritten.'));
                pendingNote = notes.join(' ');
            } else {
                pendingNote = '';
            }
            if (isDelimited() && bytes.length > SheetText.LARGE_TEXT_BYTES) {
                await openLarge(bytes);
            } else {
                const loaded = await SheetIO.loadWorkbook(libs(), ext, bytes);
                S.currentWorkbook = loaded.workbook;
                if (loaded.textFormat) fileData.textFormat = loaded.textFormat;
                setLargeMode(false);
            }
            S.currentSheetIndex = 0;
            if (header !== null) S.viewState.frozen = header;
            if (dialectActive() && isDelimited()) FORMAT_BUTTONS.forEach((id) => { const el = $(id); if (el) el.disabled = true; });
            if (pendingNote) say(pendingNote);
            ensureStrip();

            grid.renderSheetTabs();
            grid.loadSheet(0);
            grid.setupViewTools();
            tools.bind();
            ctx.showPane('spreadsheet-viewer');
            if (copyMode()) document.body.classList.remove('read-only');
            onSelectionChanged();
        }

        /** Writes the document: CSV or TSV as text, workbooks as xlsx. See SheetIO.planSave for the .csv-named spreadsheet case. */
        function save() {
            return history.exec(async () => {
                if (!hasDocument() || copyMode() || (isDelimited() && dialectActive())) return;
                // Saving twice without an edit in between (the host asks again for hot exit or Save As) reuses the bytes.
                if (savedCache && savedCache.revision === revision) {
                    ctx.postSave(savedCache.bytes);
                    return;
                }
                let bytes;
                if (isText()) {
                    bytes = await S.table.toBytes(fileData.textFormat, slicer);
                } else {
                    const plan = SheetIO.planSave(fileData.originalExt || fileData.ext, fileData.ext, S.currentWorkbook.worksheets.length);
                    if (plan.warning) console.warn(plan.warning);
                    if (plan.format === 'refuse') throw new Error(plan.warning);
                    if (plan.format === 'none') return;
                    if (plan.format === 'xlsx') {
                        bytes = new Uint8Array(await S.currentWorkbook.xlsx.writeBuffer());
                    } else {
                        const text = SheetIO.encodeDelimited(SheetIO.getAoa(sheet()), libs().XLSX, plan.format === 'tsv' ? '\t' : ',');
                        bytes = libs().UVFormats.encodeTextFile(text, fileData.textFormat);
                    }
                }
                savedCache = { revision, bytes };
                ctx.postSave(bytes);
            });
        }

        /** The workbook as it is now, as .xlsx bytes, for the copy editors. Runs in order with edits and undo. */
        function copyBytes() {
            return history.exec(async () => {
                if (!copyMode() || !S.currentWorkbook) throw new Error('This file is not open for editing a copy.');
                return new Uint8Array(await S.currentWorkbook.xlsx.writeBuffer());
            });
        }

        // ---- tools strip: data profile and CSV format ------------------------------------------

        /** The profile of the open sheet: the first rows of every column, as text. */
        async function runProfile() {
            const Profile = win().UVDataProfile;
            if (!Profile) throw new Error(ctx.t('The profile is not available. Reload the window.'));
            const source = currentSource();
            const m = source.measure();
            const cols = Math.min(m.dataCols, Profile.LIMITS.MAX_COLUMNS);
            const useHeader = S.viewState.frozen || (Dialect() && m.dataRows > 1 && Dialect().looksLikeHeader([0, 1].map((r) => Array.from({ length: cols }, (_, c) => source.text(r + 1, c + 1)))));
            const names = Array.from({ length: cols }, (_, c) => (useHeader && source.text(1, c + 1) !== '' ? source.text(1, c + 1) : ctx.t('Column {n}', { n: c + 1 })));
            const first = useHeader ? 2 : 1;
            return Profile.profileSource(names, {
                total: Math.max(0, m.dataRows - first + 1),
                fromText: true,
                read: async (from, to) => {
                    const rows = [];
                    for (let r = from; r < to; r++) rows.push(Array.from({ length: cols }, (_, c) => source.text(first + r, c + 1)));
                    return rows;
                },
            });
        }

        async function setDialect(next) {
            dialect = Dialect().sanitize(next);
            if (strip) strip.invalidate();
            try {
                await render();
                if (strip) strip.say(ctx.t('Reread with your format choices.'));
            } catch (error) {
                dialect = Dialect().defaults();
                report(error, 'Reading with the chosen format');
                say(ctx.t('The file could not be read with those choices: {reason}', { reason: String((error && error.message) || error) }));
                await render();
            }
        }

        function ensureStrip() {
            if (strip || !win().UVDataToolsStrip || !Dialect()) return;
            const anchor = $('spreadsheet-toolbar');
            if (!anchor) return;
            strip = win().UVDataToolsStrip.create(document, {
                t: (key, vars) => ctx.t(key, vars), anchor, isDelimited, getDialect: () => dialect || Dialect().defaults(), setDialect, runProfile, say,
            });
            strip.update();
        }

        // ---- remembered view state -----------------------------------------------------------

        function captureState() {
            if (!hasDocument()) return null;
            return { sheet: S.currentSheetIndex, row: S.activeRow, col: S.activeCol, endRow: S.endSelectionRow, endCol: S.endSelectionCol, ...(dialectActive() ? { dialect: { ...dialect } } : {}) };
        }

        function restoreState(state) {
            if (!hasDocument() || !state) return;
            if (state.dialect && isDelimited() && Dialect()) {
                const wanted = Dialect().sanitize(state.dialect);
                if (JSON.stringify(wanted) !== JSON.stringify(dialect)) {
                    dialect = wanted;
                    const rest = { ...state };
                    delete rest.dialect;
                    void render().then(() => restoreState(rest)).catch((error) => report(error, 'Restoring the format'));
                    return;
                }
            }
            const count = sheetNames().length;
            if (Number.isInteger(state.sheet) && state.sheet >= 0 && state.sheet < count && state.sheet !== S.currentSheetIndex) {
                grid.loadSheet(state.sheet);
                grid.renderSheetTabs();
            }
            const int = (v, min) => (Number.isInteger(v) && v >= min ? v : min);
            grid.moveTo(int(state.row, 1), int(state.col, 1), false);
            S.endSelectionRow = Math.min(grid.displayRowCount(), int(state.endRow, 1));
            S.endSelectionCol = Math.min(grid.colCount(), int(state.endCol, 1));
            grid.updateGridHighlights();
            calculateRangeStats().catch((error) => report(error, 'Selection summary'));
        }

        // ---- going to a place ----------------------------------------------------------------

        /** Selects a cell or range, switching sheet first. { sheet, cell } or { row, column }. Says why and returns false when the place does not exist. */
        function goTo(location) {
            if (!hasDocument()) return false;
            const names = sheetNames();
            let index = S.currentSheetIndex;
            if (location.sheet !== undefined && !isText() && !isDelimited()) {
                index = names.indexOf(location.sheet);
                if (index < 0) index = names.findIndex((name) => name.toLowerCase() === location.sheet.toLowerCase());
                if (index < 0) {
                    ctx.say(ctx.t('Could not find the sheet {name}. The workbook has {count} sheets.', { name: location.sheet, count: names.length }));
                    return false;
                }
            }
            const bounds = location.cell !== undefined
                ? UVLocation.cellBounds(location.cell)
                : { row: location.row - 1, col: location.column - 1, endRow: location.row - 1, endCol: location.column - 1 };
            if (index !== S.currentSheetIndex) {
                grid.loadSheet(index);
                grid.renderSheetTabs();
            }
            const rows = grid.displayRowCount();
            const cols = grid.colCount();
            if (bounds.row + 1 > rows || bounds.col + 1 > cols) {
                const label = location.cell !== undefined ? location.cell : 'R' + location.row + 'C' + location.column;
                ctx.say(ctx.t('Could not find {cell}. The sheet has {rows} rows and {cols} columns.', { cell: label, rows, cols }));
                return false;
            }
            grid.moveTo(bounds.row + 1, bounds.col + 1, false);
            if (bounds.endRow > bounds.row || bounds.endCol > bounds.col) grid.moveTo(Math.min(rows, bounds.endRow + 1), Math.min(cols, bounds.endCol + 1), true);
            grid.updateGridHighlights();
            calculateRangeStats().catch((error) => report(error, 'Selection summary'));
            return true;
        }

        /** The selected cell (or range) as a Location, in source row numbers. Null when nothing is drawn. */
        function currentLocation() {
            if (!hasDocument()) return null;
            const row = srcRow(S.activeRow);
            if (isText() || isDelimited()) return { row, column: S.activeCol };
            const letters = (col) => UVLocation.columnLetters(col - 1);
            let cell = letters(S.activeCol) + row;
            const ranged = (S.endSelectionRow !== S.activeRow || S.endSelectionCol !== S.activeCol) && !grid.isViewActive();
            if (ranged) cell += ':' + letters(S.endSelectionCol) + S.endSelectionRow;
            return { sheet: sheetNames()[S.currentSheetIndex], cell };
        }

        /**
         * The sheet on screen for printing: rows in their current sort and filter order, each with its source row number.
         * Cut at `limits.maxSheetRows` rows and `limits.maxSheetColumns` columns, and says so in `truncated`.
         */
        function printData(limits) {
            if (!hasDocument()) return null;
            const extent = grid.dataExtent();
            const total = grid.isViewActive() ? grid.displayRowCount() : extent.rows;
            const columns = Math.max(1, Math.min(extent.cols, limits.maxSheetColumns));
            const count = Math.min(total, limits.maxSheetRows);
            const source = currentSource();
            const rows = [];
            for (let d = 1; d <= count; d++) {
                const number = srcRow(d);
                const cells = [];
                for (let c = 1; c <= columns; c++) cells.push(source.text(number, c));
                rows.push({ number, cells });
            }
            return { name: sheetNames()[S.currentSheetIndex], rows, columns, truncated: total > count || extent.cols > columns };
        }

        /** Most characters read from the sheet for Ask AI before the excerpt is cut anyway. */
        const AI_READ_LIMIT = 200000;

        /** Ask AI: the selected cells as tab-separated text, with the sheet name and the A1:C5 range. A lone cell is sent only when asked for with the shortcut. */
        function getAiSelection(options) {
            if (!hasDocument()) return null;
            const b = bounds();
            const count = (b.maxRow - b.minRow + 1) * (b.maxCol - b.minCol + 1);
            if (count < 2 && !(options && options.explicit)) return null;
            const source = currentSource();
            const rows = [];
            let size = 0;
            for (let r = b.minRow; r <= b.maxRow && size < AI_READ_LIMIT; r++) {
                const line = [];
                for (let c = b.minCol; c <= b.maxCol; c++) line.push(source.editText(srcRow(r), c));
                size += line.join('').length + line.length;
                rows.push(line);
            }
            const text = Cells.formatClipboard(rows);
            if (text.trim() === '') return null;
            const location = { range: Cells.rangeLabel(b), firstRow: b.minRow, lastRow: b.maxRow, firstColumn: Cells.getColLetter(b.minCol - 1), lastColumn: Cells.getColLetter(b.maxCol - 1) };
            const delimited = /^(csv|tsv)$/i.test(String(fileData.originalExt || fileData.ext || ''));
            if (!delimited) location.sheet = sheetNames()[S.currentSheetIndex];
            return { text, kind: delimited ? 'csv' : 'spreadsheet', location, anchorEl: document.querySelector('#spreadsheet-viewer .selected-cell') };
        }

        function destroy() {
            if (statsTimer) clearTimeout(statsTimer);
            statsToken += 1;
            if (strip) { strip.destroy(); strip = null; }
            tools.destroy();
            grid.destroy();
        }

        return {
            render, save, copyBytes, captureState, restoreState, destroy, printData, getAiSelection, goTo, currentLocation,
            reset: () => history.clear(),
            undoRedo: (kind) => (kind === 'undo' ? performUndo() : performRedo()),
            themeChanged: () => grid.paintCellColors(),
        };
    }

    /** Registers the spreadsheet formats with a registry. `libs` returns the page libraries, looked up when first needed. */
    function registerWith(registry, libs) {
        let view = null;
        const get = (ctx) => {
            if (!view) view = createSpreadsheetView(ctx, libs);
            return view;
        };
        return registry.register({
            id: 'spreadsheet',
            extensions: FORMATS,
            kinds: FORMATS,
            paneId: 'spreadsheet-viewer',
            toolbar: ['save'],
            // A CSV in a legacy encoding (GBK, Shift_JIS ...) is not valid UTF-8, so the sniffer calls it binary; the name and the absence of NUL bytes say it is text.
            detect: (ctx) => {
                const data = ctx.fileData;
                const ext = String(data.ext || '').toLowerCase();
                if ((ext !== 'csv' && ext !== 'tsv') || !data.bytes) return null;
                return data.bytes.subarray(0, 8192).includes(0) ? null : ext;
            },
            render: (ctx) => get(ctx).render(),
            save: (ctx) => get(ctx).save(),
            copyBytes: (ctx) => get(ctx).copyBytes(),
            printData: (ctx, limits) => get(ctx).printData(limits),
            getAiSelection: (ctx, options) => (view ? view.getAiSelection(options) : null),
            locations: ['sheet', 'csv'],
            goTo: (ctx, location) => get(ctx).goTo(location),
            currentLocation: () => (view ? view.currentLocation() : null),
            destroy: () => view && view.destroy(),
            reset: () => view && view.reset(),
            undoRedo: (kind, ctx) => get(ctx).undoRedo(kind),
            themeChanged: () => view && view.themeChanged(),
            captureState: () => (view ? view.captureState() : null),
            restoreState: (state) => view && view.restoreState(state),
        });
    }

    return { createSpreadsheetView, registerWith, FORMATS };
});
