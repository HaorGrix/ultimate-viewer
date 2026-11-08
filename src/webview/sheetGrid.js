/* Spreadsheet grid: draws a worksheet as a table, with sort, filter, freeze, paging, sheet tabs, column and row
 * resizing and selection highlights. It reads the shared state object `S` and tells the view about changes
 * through `hooks`, so it never decides what an edit means.
 * Loaded as a classic script (window.UVSheetGrid). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./cellModel.js'));
    else root.UVSheetGrid = factory(root.UVCells);
})(typeof self !== 'undefined' ? self : this, function (Cells) {
    'use strict';

    const ROW_PAGE = 500;

    /**
     * @param {object} S shared state: currentWorkbook, currentSheetIndex, activeRow, activeCol, start/end selection, isSelectingRange, rowLimit, viewState
     * @param {{ readOnly: () => boolean, startEdit: (td: HTMLElement, row: number, col: number) => void, markDirty: () => void, onSelect: (cell: object) => void, afterRender: () => void }} hooks
     */
    function createGrid(S, hooks) {
        function cellSortKey(tr, col) {
            const td = tr.querySelector(`td[data-col="${col}"]`);
            const text = td ? td.textContent.trim() : '';
            const number = Number(text.replace(/,/g, ''));
            return text !== '' && !Number.isNaN(number) ? number : text.toLowerCase();
        }

        function applyViewState() {
            const table = document.getElementById('spreadsheet-table');
            if (!table) return;
            // Row 1 is the header: it always stays on top and is never sorted or filtered away.
            const rows = Array.from(table.querySelectorAll('tr[id^="row-"]')).filter((tr) => tr.id !== 'row-1');

            rows.sort((a, b) => {
                if (S.viewState.sortCol === 0) return Number(a.id.slice(4)) - Number(b.id.slice(4));
                const ka = cellSortKey(a, S.viewState.sortCol);
                const kb = cellSortKey(b, S.viewState.sortCol);
                const blankA = ka === '';
                const blankB = kb === '';
                if (blankA !== blankB) return blankA ? 1 : -1;
                const order = typeof ka === 'number' && typeof kb === 'number'
                    ? ka - kb
                    : String(ka).localeCompare(String(kb), undefined, { numeric: true });
                return S.viewState.sortDir === 'asc' ? order : -order;
            });
            rows.forEach((tr) => table.appendChild(tr));
            const headerRow = document.getElementById('row-1');
            if (headerRow) headerRow.hidden = false;

            const needle = S.viewState.filterText.toLowerCase();
            let shown = 0;
            rows.forEach((tr) => {
                let visible = true;
                if (needle && S.viewState.filterCol > 0) {
                    const td = tr.querySelector(`td[data-col="${S.viewState.filterCol}"]`);
                    visible = Boolean(td) && td.textContent.toLowerCase().includes(needle);
                }
                tr.hidden = !visible;
                if (visible) shown++;
            });

            table.classList.toggle('freeze-first-row', S.viewState.frozen);
            const freeze = document.getElementById('tb-freeze');
            if (freeze) {
                freeze.setAttribute('aria-pressed', String(S.viewState.frozen));
                freeze.classList.toggle('active', S.viewState.frozen);
            }
            const status = document.getElementById('sheet-search-results');
            if (status && needle) status.textContent = UVI18n.t('{count} matches', { count: shown });
            UVA11y.applyGridRoles(table);
        }

        function renderRowFooter(worksheet, totalRows, renderedRows) {
            const container = document.getElementById('spreadsheet-grid-container');
            const old = document.getElementById('grid-more');
            if (old) old.remove();
            const actual = worksheet.actualRowCount || worksheet.rowCount || 0;
            if (actual <= renderedRows) return;
            const bar = document.createElement('div');
            bar.id = 'grid-more';
            bar.setAttribute('role', 'status');
            const text = document.createElement('span');
            text.textContent = UVI18n.t('Showing {shown} of {total} rows', { shown: renderedRows, total: actual });
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'tb-btn';
            button.textContent = UVI18n.t('Show more rows');
            button.addEventListener('click', () => {
                S.rowLimit += ROW_PAGE;
                renderGrid(S.currentWorkbook.worksheets[S.currentSheetIndex]);
            });
            bar.append(text, button);
            container.appendChild(bar);
        }

        function setupViewTools() {
            const bind = (id, handler) => {
                const el = document.getElementById(id);
                if (el) el.onclick = handler;
            };
            bind('tb-sort-asc', () => { S.viewState.sortCol = S.activeCol; S.viewState.sortDir = 'asc'; applyViewState(); });
            bind('tb-sort-desc', () => { S.viewState.sortCol = S.activeCol; S.viewState.sortDir = 'desc'; applyViewState(); });
            bind('tb-sort-clear', () => { S.viewState.sortCol = 0; S.viewState.filterText = ''; const f = document.getElementById('tb-filter-input'); if (f) f.value = ''; applyViewState(); });
            bind('tb-freeze', () => { S.viewState.frozen = !S.viewState.frozen; applyViewState(); });
            const filter = document.getElementById('tb-filter-input');
            if (filter) {
                filter.oninput = () => {
                    S.viewState.filterCol = S.activeCol;
                    S.viewState.filterText = filter.value;
                    applyViewState();
                };
            }
        }

        function renderSheetTabs() {
            const tabContainer = document.getElementById('sheet-tabs');
            tabContainer.innerHTML = '';
        
            if (!S.currentWorkbook || S.currentWorkbook.worksheets.length <= 1) {
                tabContainer.style.display = 'none';
                return;
            }
            tabContainer.style.display = 'flex';

            const tabs = [];
            const select = (index, focus) => {
                tabs.forEach((t, i) => {
                    t.classList.toggle('active', i === index);
                    t.setAttribute('aria-selected', String(i === index));
                    t.tabIndex = i === index ? 0 : -1;
                });
                if (focus) tabs[index].focus();
                loadSheet(index);
            };
            S.currentWorkbook.worksheets.forEach((sheet, index) => {
                const tab = document.createElement('div');
                tab.className = `tab ${index === S.currentSheetIndex ? 'active' : ''}`;
                tab.textContent = sheet.name;
                tab.setAttribute('role', 'tab');
                tab.setAttribute('aria-selected', String(index === S.currentSheetIndex));
                tab.tabIndex = index === S.currentSheetIndex ? 0 : -1;
                tab.addEventListener('click', () => select(index, false));
                tab.addEventListener('keydown', (event) => {
                    const last = tabs.length - 1;
                    if (event.key === 'Enter' || event.key === ' ') select(index, true);
                    else if (event.key === 'ArrowRight') select(index === last ? 0 : index + 1, true);
                    else if (event.key === 'ArrowLeft') select(index === 0 ? last : index - 1, true);
                    else if (event.key === 'Home') select(0, true);
                    else if (event.key === 'End') select(last, true);
                    else return;
                    event.preventDefault();
                });
                tabs.push(tab);
                tabContainer.appendChild(tab);
            });
        }

        function loadSheet(index) {
            S.currentSheetIndex = index;
            S.rowLimit = ROW_PAGE;
            S.viewState = { sortCol: 0, sortDir: 'asc', filterCol: 0, filterText: '', frozen: S.viewState.frozen };
            const worksheet = S.currentWorkbook.worksheets[index];
            S.activeRow = 1;
            S.activeCol = 1;
            S.startSelectionRow = 1; S.startSelectionCol = 1;
            S.endSelectionRow = 1; S.endSelectionCol = 1;
            renderGrid(worksheet);
        }

        function renderGrid(worksheet) {
            const table = document.getElementById('spreadsheet-table');
            table.innerHTML = '';

            const maxRow = Math.max(100, worksheet.actualRowCount || worksheet.rowCount);
            let maxCol = Math.max(26, worksheet.columnCount || 1);

            if (maxRow === 0) {
                table.innerHTML = '<tr><td style="padding:20px; text-align:center;">Sheet is empty</td></tr>';
                return;
            }

            const mergeMap = {};
            const skipCells = new Set();
            if (worksheet.model && worksheet.model.merges) {
                worksheet.model.merges.forEach(rangeStr => {
                    const [startAddr, endAddr] = rangeStr.split(':');
                    if (!startAddr || !endAddr) return;
                    const startCol = Cells.colLetterToNumber(startAddr.replace(/[0-9]/g, ''));
                    const startRow = parseInt(startAddr.replace(/[a-zA-Z]/g, ''), 10);
                    const endCol = Cells.colLetterToNumber(endAddr.replace(/[0-9]/g, ''));
                    const endRow = parseInt(endAddr.replace(/[a-zA-Z]/g, ''), 10);
                
                    const rowspan = endRow - startRow + 1;
                    const colspan = endCol - startCol + 1;
                
                    mergeMap[startAddr] = { rowspan, colspan };
                
                    for (let r = startRow; r <= endRow; r++) {
                        for (let c = startCol; c <= endCol; c++) {
                            if (r === startRow && c === startCol) continue;
                            const addr = Cells.getColLetter(c - 1) + r;
                            skipCells.add(addr);
                        }
                    }
                });
            }

            const headerRow = document.createElement('tr');
            const cornerHeader = document.createElement('th');
            cornerHeader.className = 'col-hdr-corner';
            const cornerLabel = document.createElement('span');
            cornerLabel.className = 'uv-visually-hidden';
            cornerLabel.textContent = UVI18n.t('Row numbers');
            cornerHeader.appendChild(cornerLabel);
            headerRow.appendChild(cornerHeader);

            for (let c = 1; c <= maxCol; c++) {
                const th = document.createElement('th');
                th.textContent = Cells.getColLetter(c - 1);
                th.dataset.col = c;
                th.style.position = 'relative';

                const resizeHandle = document.createElement('div');
                resizeHandle.className = 'col-resize-handle';
                resizeHandle.addEventListener('mousedown', (e) => startColResize(e, c, worksheet));
                th.appendChild(resizeHandle);

                headerRow.appendChild(th);
            }
            table.appendChild(headerRow);

            // Rows are rendered in pages of 500 so large files stay responsive; the footer loads more.
            const renderMaxRow = Math.min(maxRow, S.rowLimit);

            for (let rIndex = 1; rIndex <= renderMaxRow; rIndex++) {
                const row = worksheet.getRow(rIndex);
                const tr = document.createElement('tr');
                tr.id = `row-${rIndex}`;
            
                if (row.height) {
                    tr.style.height = (row.height * 1.35) + 'px';
                }

                const rowNumTd = document.createElement('td');
                rowNumTd.className = 'row-num-col';
                rowNumTd.textContent = rIndex;
                rowNumTd.style.position = 'relative';

                const resizeHandle = document.createElement('div');
                resizeHandle.className = 'row-resize-handle';
                resizeHandle.addEventListener('mousedown', (e) => startRowResize(e, rIndex, worksheet));
                rowNumTd.appendChild(resizeHandle);

                tr.appendChild(rowNumTd);

                for (let cIndex = 1; cIndex <= maxCol; cIndex++) {
                    const colLetter = Cells.getColLetter(cIndex - 1);
                    const cellAddress = colLetter + rIndex;

                    if (skipCells.has(cellAddress)) {
                        continue;
                    }

                    const td = document.createElement('td');
                    td.id = `cell-${rIndex}-${cIndex}`;
                    td.dataset.row = rIndex;
                    td.dataset.col = cIndex;

                    const cell = row.getCell(cIndex);

                    if (mergeMap[cellAddress]) {
                        td.rowSpan = mergeMap[cellAddress].rowspan;
                        td.colSpan = mergeMap[cellAddress].colspan;
                    }

                    const val = Cells.cellToText(cell.value, 'display');
                
                    td.textContent = val;
                    td.style.whiteSpace = 'pre-wrap';
                    td.style.wordBreak = 'break-word';

                    if (cell.fill && cell.fill.type === 'pattern' && cell.fill.pattern === 'solid') {
                        const color = cell.fill.fgColor;
                        if (color && color.argb) {
                            td.style.backgroundColor = Cells.argbToHex(color.argb);
                            td.dataset.fill = Cells.argbToHex(color.argb);
                        }
                    }

                    if (cell.font) {
                        if (cell.font.bold) td.style.fontWeight = 'bold';
                        if (cell.font.italic) td.style.fontStyle = 'italic';
                        if (cell.font.underline && cell.font.underline !== 'none') td.style.textDecoration = 'underline';
                        if (cell.font.strike) td.style.textDecoration = (td.style.textDecoration ? td.style.textDecoration + ' ' : '') + 'line-through';
                        if (cell.font.size) td.style.fontSize = cell.font.size + 'pt';
                        if (cell.font.color && cell.font.color.argb) {
                            td.style.color = Cells.argbToHex(cell.font.color.argb);
                            td.dataset.font = Cells.argbToHex(cell.font.color.argb);
                        }
                        if (cell.font.name) td.style.fontFamily = cell.font.name;
                    }

                    if (cell.alignment) {
                        if (cell.alignment.horizontal) td.style.textAlign = cell.alignment.horizontal;
                        if (cell.alignment.vertical) td.style.verticalAlign = cell.alignment.vertical;
                        if (cell.alignment.wrapText) {
                            td.style.whiteSpace = 'pre-wrap';
                            td.style.wordBreak = 'break-word';
                        } else {
                            td.style.whiteSpace = 'nowrap';
                            td.style.wordBreak = 'normal';
                        }
                    } else {
                        td.style.whiteSpace = 'pre-wrap';
                        td.style.wordBreak = 'break-word';
                    }

                    if (cell.border) {
                        if (cell.border.top) td.style.borderTop = '2px solid var(--accent-color)';
                        if (cell.border.bottom) td.style.borderBottom = '2px solid var(--accent-color)';
                        if (cell.border.left) td.style.borderLeft = '2px solid var(--accent-color)';
                        if (cell.border.right) td.style.borderRight = '2px solid var(--accent-color)';
                    }

                    const col = worksheet.getColumn(cIndex);
                    if (col && col.width) {
                        td.style.width = (col.width * 7.5) + 'px';
                        td.style.minWidth = (col.width * 7.5) + 'px';
                        td.style.maxWidth = (col.width * 7.5) + 'px';
                    }

                    td.addEventListener('mousedown', (e) => {
                        if (e.button !== 0) return;
                        S.isSelectingRange = true;
                        S.activeRow = rIndex;
                        S.activeCol = cIndex;
                        S.startSelectionRow = rIndex;
                        S.startSelectionCol = cIndex;
                        S.endSelectionRow = rIndex;
                        S.endSelectionCol = cIndex;
                        updateGridHighlights();
                        hooks.onSelect(cell);
                    });

                    td.addEventListener('mouseenter', () => {
                        if (S.isSelectingRange) {
                            S.endSelectionRow = rIndex;
                            S.endSelectionCol = cIndex;
                            updateGridHighlights();
                        }
                    });

                    td.addEventListener('dblclick', () => {
                        if (hooks.readOnly()) return;
                        hooks.startEdit(td, rIndex, cIndex);
                    });

                    tr.appendChild(td);
                }
                table.appendChild(tr);
            }

            renderRowFooter(worksheet, maxRow, renderMaxRow);
            paintCellColors(table);
            applyViewState();

            for (let c = 1; c <= maxCol; c++) {
                const th = table.querySelector(`th[data-col="${c}"]`);
                const col = worksheet.getColumn(c);
                if (th && col && col.width) {
                    th.style.width = (col.width * 7.5) + 'px';
                    th.style.minWidth = (col.width * 7.5) + 'px';
                    th.style.maxWidth = (col.width * 7.5) + 'px';
                }
            }

            updateGridHighlights();
            hooks.afterRender();
        }

        function startColResize(e, colIndex, worksheet) {
            e.preventDefault();
            e.stopPropagation();
            const startX = e.pageX;
            const th = document.querySelector(`#spreadsheet-table th[data-col="${colIndex}"]`);
            const startWidth = th.offsetWidth;

            function onMouseMove(moveEvent) {
                const newWidth = Math.max(40, startWidth + (moveEvent.pageX - startX));
                th.style.width = newWidth + 'px';
                th.style.minWidth = newWidth + 'px';
                th.style.maxWidth = newWidth + 'px';
            
                const cells = document.querySelectorAll(`#spreadsheet-table td[data-col="${colIndex}"]`);
                cells.forEach(cell => {
                    cell.style.width = newWidth + 'px';
                    cell.style.minWidth = newWidth + 'px';
                    cell.style.maxWidth = newWidth + 'px';
                });
            
                const col = worksheet.getColumn(colIndex);
                col.width = newWidth / 7.5;
            }

            function onMouseUp() {
                document.removeEventListener('mousemove', onMouseMove);
                document.removeEventListener('mouseup', onMouseUp);
                hooks.markDirty();
            }

            document.addEventListener('mousemove', onMouseMove);
            document.addEventListener('mouseup', onMouseUp);
        }

        function startRowResize(e, rowIndex, worksheet) {
            e.preventDefault();
            e.stopPropagation();
            const startY = e.pageY;
            const tr = document.getElementById(`row-${rowIndex}`);
            const startHeight = tr.offsetHeight;

            function onMouseMove(moveEvent) {
                const newHeight = Math.max(18, startHeight + (moveEvent.pageY - startY));
                tr.style.height = newHeight + 'px';
            
                const row = worksheet.getRow(rowIndex);
                row.height = newHeight / 1.35;
            }

            function onMouseUp() {
                document.removeEventListener('mousemove', onMouseMove);
                document.removeEventListener('mouseup', onMouseUp);
                hooks.markDirty();
            }

            document.addEventListener('mousemove', onMouseMove);
            document.addEventListener('mouseup', onMouseUp);
        }

        function updateGridHighlights() {
            document.querySelectorAll('#spreadsheet-table td').forEach(td => {
                td.classList.remove('selected-cell', 'range-selected');
            });

            const minRow = Math.min(S.startSelectionRow, S.endSelectionRow);
            const maxRow = Math.max(S.startSelectionRow, S.endSelectionRow);
            const minCol = Math.min(S.startSelectionCol, S.endSelectionCol);
            const maxCol = Math.max(S.startSelectionCol, S.endSelectionCol);

            for (let r = minRow; r <= maxRow; r++) {
                for (let c = minCol; c <= maxCol; c++) {
                    const td = document.getElementById(`cell-${r}-${c}`);
                    if (td) {
                        td.classList.add('range-selected');
                    }
                }
            }

            const activeTd = document.getElementById(`cell-${S.activeRow}-${S.activeCol}`);
            if (activeTd) {
                activeTd.classList.add('selected-cell');
            }
        }

        function paintCellColors(scope) {
            const themeBg = UVTheme.readToken(document, '--uv-bg') || UVTheme.WHITE;
            (scope || document).querySelectorAll('#spreadsheet-table td').forEach((td) => {
                const fill = td.dataset.fill ? UVTheme.parseColor(td.dataset.fill) : null;
                const font = td.dataset.font ? UVTheme.parseColor(td.dataset.font) : null;
                const color = UVTheme.cellTextColor(font, fill, themeBg);
                td.style.color = color ? UVTheme.toCss(color) : '';
            });
        }
        return { renderGrid, applyViewState, setupViewTools, renderSheetTabs, loadSheet, updateGridHighlights, paintCellColors, ROW_PAGE };
    }

    return { createGrid, ROW_PAGE };
});
