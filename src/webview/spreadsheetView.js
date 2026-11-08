/* Spreadsheet viewer and editor: toolbar, formula bar, selection, cell editing, undo and save.
 * The grid itself is in sheetGrid.js, cell logic in cellModel.js, reading and writing in sheetIO.js and undo in
 * sheetHistory.js. This file only wires them to the page and registers the formats with UVRegistry.
 * Loaded as a classic script (window.UVSpreadsheet). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('./cellModel.js'), require('./sheetIO.js'), require('./sheetHistory.js'), require('./sheetGrid.js'));
    } else {
        root.UVSpreadsheet = factory(root.UVCells, root.UVSheetIO, root.UVSheetHistory, root.UVSheetGrid);
        if (root.UVRegistry) {
            root.UVSpreadsheet.registerWith(root.UVRegistry, () => ({ ExcelJS: root.ExcelJS, XLSX: root.XLSX, JSZip: root.JSZip, UVFormats: root.UVFormats }));
        }
    }
})(typeof self !== 'undefined' ? self : this, function (Cells, SheetIO, SheetHistory, SheetGrid) {
    'use strict';

    const FORMATS = ['xlsx', 'xls', 'ods', 'csv', 'tsv'];

    /** Builds one spreadsheet viewer bound to the shared viewer context (see registry.js). */
    function createSpreadsheetView(ctx, libs) {
        const { fileData } = ctx;
        const S = {
            currentWorkbook: null, currentSheetIndex: 0,
            activeRow: 1, activeCol: 1,
            startSelectionRow: 1, startSelectionCol: 1, endSelectionRow: 1, endSelectionCol: 1,
            isSelectingRange: false, rowLimit: SheetGrid.ROW_PAGE,
            viewState: { sortCol: 0, sortDir: 'asc', filterCol: 0, filterText: '', frozen: false },
        };
        const history = SheetHistory.createHistory();

        // Toolbar and formula bar elements, looked up on every render.
        let tbUndo, tbRedo, tbFontFamily, tbFontSize, tbBold, tbItalic, tbUnderline, tbStrike;
        let tbTextColorBtn, tbTextColor, tbTextColorIndicator, tbFillColorBtn, tbFillColor, tbFillColorIndicator;
        let tbAlignLeft, tbAlignCenter, tbAlignRight, tbWrap, tbMerge;
        let tbAddRow, tbDelRow, tbAddCol, tbDelCol;
        let formulaCellIndicator, formulaInput;
        let statusSelectionInfo, statusStatCount, statusStatSum, statusStatAvg;

        const $ = (id) => document.getElementById(id);
        const sheet = () => S.currentWorkbook.worksheets[S.currentSheetIndex];
        const bounds = () => Cells.selectionBounds({ startRow: S.startSelectionRow, endRow: S.endSelectionRow, startCol: S.startSelectionCol, endCol: S.endSelectionCol });
        let revision = 0;
        let savedCache = null;
        const markWorkbookDirty = () => {
            revision += 1;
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
            formulaCellIndicator = $('formula-cell-indicator'); formulaInput = $('formula-input');
            statusSelectionInfo = $('status-selection-info'); statusStatCount = $('status-stat-count');
            statusStatSum = $('status-stat-sum'); statusStatAvg = $('status-stat-avg');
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
                grid.renderGrid(ws);
                markWorkbookDirty();
            }).catch((error) => report(error, 'Edit'));
        }

        function selectionTargets(ws) {
            const b = bounds();
            const out = [];
            for (let r = b.minRow; r <= b.maxRow; r++) {
                const row = ws.getRow(r);
                for (let c = b.minCol; c <= b.maxCol; c++) out.push({ row: r, col: c, cell: row.getCell(c) });
            }
            return out;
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
                mutate(ws);
                grid.renderGrid(ws);
                markWorkbookDirty();
            }).catch((error) => report(error, 'Edit'));
        }

        const historyEnv = {
            applyCells(entry, direction) {
                const ws = S.currentWorkbook.worksheets[entry.sheet];
                entry.changes.forEach((change) => SheetHistory.restoreCell(ws.getRow(change.row).getCell(change.col), change[direction]));
            },
            snapshot: () => S.currentWorkbook.xlsx.writeBuffer(),
            restore: (buffer) => S.currentWorkbook.xlsx.load(buffer),
        };

        function runHistory(step, what) {
            return history.exec(async () => {
                if (!(await step(historyEnv))) return;
                grid.renderGrid(sheet());
                markWorkbookDirty();
            }).catch((error) => report(error, what));
        }

        const performUndo = () => runHistory(history.undo, 'Undo');
        const performRedo = () => runHistory(history.redo, 'Redo');

        function mergeSelectedRange() {
            if (!S.currentWorkbook) return;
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
            if (!S.currentWorkbook || fileData.readOnly) return;
            void editCells(selectionTargets, (ws) => selectionTargets(ws).forEach((t) => { t.cell.value = null; }));
        }

        // ---- toolbar ----------------------------------------------------------------------------

        let listenersInitialized = false;

        /** Flips a font flag for the selection, judged by the active cell. `off` is the value that means "not set". */
        function toggleFont(prop, isOn, off) {
            const cell = sheet().getRow(S.activeRow).getCell(S.activeCol);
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
                const cell = sheet().getRow(S.activeRow).getCell(S.activeCol);
                const wrapped = !!(cell.alignment && cell.alignment.wrapText);
                applySelectionFormat((c) => { c.alignment = { ...c.alignment, wrapText: !wrapped }; });
            };

            if (tbMerge) tbMerge.onclick = () => mergeSelectedRange();

            if (tbAddRow) tbAddRow.onclick = () => { void structuralEdit((ws) => ws.spliceRows(S.activeRow + 1, 0, [])); };
            if (tbDelRow) tbDelRow.onclick = () => {
                void structuralEdit((ws) => {
                    ws.spliceRows(S.activeRow, 1);
                    S.activeRow = Math.max(1, S.activeRow - 1);
                    S.startSelectionRow = S.activeRow; S.endSelectionRow = S.activeRow;
                });
            };
            if (tbAddCol) tbAddCol.onclick = () => { void structuralEdit((ws) => ws.spliceColumns(S.activeCol + 1, 0, [])); };
            if (tbDelCol) tbDelCol.onclick = () => {
                void structuralEdit((ws) => {
                    ws.spliceColumns(S.activeCol, 1);
                    S.activeCol = Math.max(1, S.activeCol - 1);
                    S.startSelectionCol = S.activeCol; S.endSelectionCol = S.activeCol;
                });
            };

            if (formulaInput) formulaInput.onkeydown = (e) => {
                if (e.key !== 'Enter' || fileData.readOnly) return;
                commitCellText(S.activeRow, S.activeCol, formulaInput.value);
                formulaInput.blur();
            };

            document.addEventListener('mouseup', () => {
                if (S.isSelectingRange) {
                    S.isSelectingRange = false;
                    calculateRangeStats();
                }
            });

            document.addEventListener('keydown', onKeyDown);
        }

        function onKeyDown(e) {
            if (document.getElementById('spreadsheet-viewer').classList.contains('hidden')) return;
            const isEditing = document.querySelector('#spreadsheet-table textarea') !== null;
            const isFormulaBarFocused = document.activeElement === formulaInput;
            const isSearchFocused = document.activeElement === $('sheet-search-input');

            if (isEditing || isFormulaBarFocused || isSearchFocused) {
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

            let handled = true;
            switch (e.key) {
                case 'ArrowUp': moveActiveCell(-1, 0); break;
                case 'ArrowDown': moveActiveCell(1, 0); break;
                case 'ArrowLeft': moveActiveCell(0, -1); break;
                case 'ArrowRight': moveActiveCell(0, 1); break;
                case 'Tab': moveActiveCell(0, e.shiftKey ? -1 : 1); break;
                case 'Enter': {
                    const activeTd = $(`cell-${S.activeRow}-${S.activeCol}`);
                    if (activeTd && !fileData.readOnly) startCellEdit(activeTd, S.activeRow, S.activeCol);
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
            if (!S.currentWorkbook) return;
            formulaCellIndicator.textContent = Cells.getColLetter(S.activeCol - 1) + S.activeRow;
            formulaInput.value = Cells.cellToText(sheet().getRow(S.activeRow).getCell(S.activeCol).value, 'edit');
        }

        // A cell can use a font or size the list does not offer; add it so the box never shows a wrong value.
        function setSelectValue(select, value) {
            if (!Array.from(select.options).some((o) => o.value === value)) select.add(new Option(value, value));
            select.value = value;
        }

        function syncToolbarWithCell(cell) {
            if (!cell) return;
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

        function calculateRangeStats() {
            if (!S.currentWorkbook) return;
            const b = bounds();
            const stats = Cells.rangeStats(sheet(), b);
            const t = ctx.t;
            statusSelectionInfo.textContent = `Selected: ${Cells.rangeLabel(b)}`;
            if (stats.count > 1) {
                statusStatCount.textContent = t('Count: {n}', { n: stats.count });
                statusStatCount.classList.remove('hidden');
                if (stats.numCount > 0) {
                    statusStatSum.textContent = t('Sum: {n}', { n: Number(stats.sum.toFixed(3)) });
                    statusStatSum.classList.remove('hidden');
                    statusStatAvg.textContent = t('Avg: {n}', { n: Number(stats.avg.toFixed(3)) });
                    statusStatAvg.classList.remove('hidden');
                } else {
                    statusStatSum.classList.add('hidden');
                    statusStatAvg.classList.add('hidden');
                }
            } else {
                statusStatCount.classList.add('hidden');
                statusStatSum.classList.add('hidden');
                statusStatAvg.classList.add('hidden');
            }
        }

        function moveActiveCell(rowDiff, colDiff) {
            if (!S.currentWorkbook) return;
            const ws = sheet();
            const maxRow = Math.max(100, ws.actualRowCount || ws.rowCount);
            const maxCol = Cells.widestRow(ws, 26);
            S.activeRow = Math.max(1, Math.min(maxRow, S.activeRow + rowDiff));
            S.activeCol = Math.max(1, Math.min(maxCol, S.activeCol + colDiff));
            S.startSelectionRow = S.activeRow; S.startSelectionCol = S.activeCol;
            S.endSelectionRow = S.activeRow; S.endSelectionCol = S.activeCol;

            grid.updateGridHighlights();
            updateFormulaBar();
            syncToolbarWithCell(ws.getRow(S.activeRow).getCell(S.activeCol));
            const activeTd = $(`cell-${S.activeRow}-${S.activeCol}`);
            if (activeTd) activeTd.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }

        // ---- cell editing ---------------------------------------------------------------------

        /** Sets one cell from typed text, recording undo, unless the text is what the cell already shows. */
        function commitCellText(row, col, text) {
            const cell = sheet().getRow(row).getCell(col);
            const previous = cell.value;
            if (text === Cells.cellToText(previous, 'edit')) return false;
            void editCells((ws) => [{ row, col, cell: ws.getRow(row).getCell(col) }], (ws) => {
                ws.getRow(row).getCell(col).value = Cells.parseCellInput(text, previous);
            });
            return true;
        }

        function startCellEdit(td, rIndex, cIndex) {
            if (td.querySelector('textarea')) return;
            const cell = sheet().getRow(rIndex).getCell(cIndex);
            td.dataset.originalHtml = td.innerHTML;
            td.innerHTML = '';

            const textarea = document.createElement('textarea');
            textarea.value = Cells.cellToText(cell.value, 'edit');
            Object.assign(textarea.style, {
                width: '100%', height: '100%', minHeight: '45px', boxSizing: 'border-box', fontFamily: 'inherit', fontSize: 'inherit',
                background: 'var(--vscode-input-background, #3c3c3c)', color: 'var(--vscode-input-foreground, #cccccc)',
                border: '1px solid var(--accent-color)', borderRadius: '2px', resize: 'vertical', padding: '2px', outline: 'none',
            });
            td.appendChild(textarea);
            textarea.focus();
            textarea.onblur = () => finishCellEdit(td, rIndex, cIndex);
        }

        function finishCellEdit(td, rIndex, cIndex) {
            const textarea = td.querySelector('textarea');
            if (!textarea) return;
            const newVal = textarea.value;
            // Nothing typed: the cell keeps its exact value (dates, rich text, links) and the file stays clean.
            if (newVal === Cells.cellToText(sheet().getRow(rIndex).getCell(cIndex).value, 'edit')) {
                grid.renderGrid(sheet());
                return;
            }
            // The editor is removed before the grid is rebuilt, so its blur cannot start a second render.
            td.innerHTML = '';
            td.textContent = newVal;
            commitCellText(rIndex, cIndex, newVal);
        }

        function cancelCellEdit(td) {
            if (!td) return;
            if (!td.querySelector('textarea')) return;
            td.innerHTML = td.dataset.originalHtml || '';
        }

        // ---- search ---------------------------------------------------------------------------

        function setupSpreadsheetSearch() {
            const searchInput = $('sheet-search-input');
            const searchResults = $('sheet-search-results');
            searchInput.oninput = () => {
                const query = searchInput.value.toLowerCase().trim();
                const rows = Array.from($('spreadsheet-table').rows).slice(1);
                let count = 0;
                rows.forEach((row) => {
                    let match = false;
                    row.querySelectorAll('td:not(.row-num-col)').forEach((cell) => {
                        if (query && cell.textContent.toLowerCase().includes(query)) match = true;
                    });
                    row.classList.toggle('match-row', Boolean(query && match));
                    if (query && match) count++;
                });
                searchResults.textContent = query ? ctx.t('{count} matches', { count }) : '';
            };
        }

        // ---- the grid, wired to this view ------------------------------------------------------

        const grid = SheetGrid.createGrid(S, {
            readOnly: () => fileData.readOnly,
            startEdit: startCellEdit,
            markDirty: markWorkbookDirty,
            onSelect(cell) {
                updateFormulaBar();
                syncToolbarWithCell(cell);
            },
            afterRender: updateFormulaBar,
        });

        // ---- load and save --------------------------------------------------------------------

        async function render() {
            querySpreadsheetDOMElements();
            registerToolbarListeners();
            if (!fileData.bytes) throw new Error('No file content loaded');

            const loaded = await SheetIO.loadWorkbook(libs(), fileData.ext, fileData.bytes);
            S.currentWorkbook = loaded.workbook;
            S.currentSheetIndex = 0;
            savedCache = null;
            if (loaded.textFormat) fileData.textFormat = loaded.textFormat;
            history.clear();

            grid.renderSheetTabs();
            grid.loadSheet(0);
            setupSpreadsheetSearch();
            grid.setupViewTools();
            ctx.showPane('spreadsheet-viewer');
            syncToolbarWithCell(sheet().getCell(1, 1));
        }

        /** Writes the document: CSV or TSV as text, workbooks as xlsx. See SheetIO.planSave for the .csv-named spreadsheet case. */
        function save() {
            return history.exec(async () => {
                if (!S.currentWorkbook) return;
                // Saving twice without an edit in between (the host asks again for hot exit or Save As) reuses the bytes.
                if (savedCache && savedCache.revision === revision) {
                    ctx.postSave(savedCache.bytes);
                    return;
                }
                const plan = SheetIO.planSave(fileData.originalExt || fileData.ext, fileData.ext, S.currentWorkbook.worksheets.length);
                if (plan.warning) console.warn(plan.warning);
                if (plan.format === 'refuse') throw new Error(plan.warning);
                if (plan.format === 'none') return;
                let bytes;
                if (plan.format === 'xlsx') {
                    bytes = new Uint8Array(await S.currentWorkbook.xlsx.writeBuffer());
                } else {
                    const text = SheetIO.encodeDelimited(SheetIO.getAoa(sheet()), libs().XLSX, plan.format === 'tsv' ? '\t' : ',');
                    bytes = libs().UVFormats.encodeTextFile(text, fileData.textFormat);
                }
                savedCache = { revision, bytes };
                ctx.postSave(bytes);
            });
        }

        // ---- remembered view state -----------------------------------------------------------

        function captureState() {
            if (!S.currentWorkbook) return null;
            return { sheet: S.currentSheetIndex, row: S.activeRow, col: S.activeCol, endRow: S.endSelectionRow, endCol: S.endSelectionCol };
        }

        function restoreState(state) {
            if (!S.currentWorkbook || !state) return;
            const count = S.currentWorkbook.worksheets.length;
            if (Number.isInteger(state.sheet) && state.sheet >= 0 && state.sheet < count && state.sheet !== S.currentSheetIndex) {
                grid.loadSheet(state.sheet);
                grid.renderSheetTabs();
            }
            const int = (v, min) => (Number.isInteger(v) && v >= min ? v : min);
            S.activeRow = int(state.row, 1); S.activeCol = int(state.col, 1);
            S.startSelectionRow = S.activeRow; S.startSelectionCol = S.activeCol;
            S.endSelectionRow = int(state.endRow, 1); S.endSelectionCol = int(state.endCol, 1);
            if (S.activeRow > S.rowLimit) S.rowLimit = Math.ceil(S.activeRow / SheetGrid.ROW_PAGE) * SheetGrid.ROW_PAGE;
            grid.renderGrid(sheet());
            syncToolbarWithCell(sheet().getRow(S.activeRow).getCell(S.activeCol));
            calculateRangeStats();
        }

        return {
            render, save, captureState, restoreState,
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
            render: (ctx) => get(ctx).render(),
            save: (ctx) => get(ctx).save(),
            reset: () => view && view.reset(),
            undoRedo: (kind, ctx) => get(ctx).undoRedo(kind),
            themeChanged: () => view && view.themeChanged(),
            captureState: () => (view ? view.captureState() : null),
            restoreState: (state) => view && view.restoreState(state),
        });
    }

    return { createSpreadsheetView, registerWith, FORMATS };
});
