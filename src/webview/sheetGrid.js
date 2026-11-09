/* global ResizeObserver, Element, setInterval, clearInterval */
/* Spreadsheet grid: draws a sheet through a window. Only the rows and columns that are visible (plus a few of
 * overscan) exist in the page, however large the sheet is. Sort, filter, freeze, search, selection, keyboard
 * navigation, sheet tabs and column and row resizing live here. The grid reads the shared state object `S` and tells
 * the view about changes through `hooks`, so it never decides what an edit means.
 *
 * Page structure (all inside #spreadsheet-grid-container, the scroller):
 *   .sg-sizer                  sets the scroll area (never taller than UVSheetWindow.MAX_PHYSICAL_PX)
 *     #spreadsheet-table       role=grid, sticky, as large as the scroller's visible part
 *       .sg-head               role=rowgroup: the corner and the column letters
 *       .sg-frozen             role=rowgroup: the first row, only while "freeze header row" is on
 *       .sg-body               role=rowgroup: the visible rows, each a role=row with a row number and cells
 *
 * Rows and columns are numbered the way the user sees them ("display" numbers). Sorting and filtering put the
 * source rows in another order; `srcRow(display)` maps back. aria-rowindex and aria-colindex count the header row
 * and the row-number column as 1, as before, and aria-rowcount and aria-colcount hold the full size.
 *
 * Loaded as a classic script (window.UVSheetGrid). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./cellModel.js'), require('./sheetWindow.js'), require('./sheetText.js'));
    else root.UVSheetGrid = factory(root.UVCells, root.UVSheetWindow, root.UVSheetText);
})(typeof self !== 'undefined' ? self : this, function (Cells, Win, Text) {
    'use strict';

    const ROW_H = 24;
    const COL_W = 100;
    const HDR_H = 28;
    const MIN_SIZE = 18;
    const OVERSCAN_ROWS = 6;
    const OVERSCAN_COLS = 2;
    const PX_PER_CHAR = 7.5;
    const PT_TO_PX = 1.35;
    /** Sorting and filtering run in one go up to this many rows; beyond it they run in slices with a progress message. */
    const SYNC_VIEW_ROWS = 20000;
    const MAX_MATCHES = 200000;
    /** A cell draws at most this many characters; the editor and the formula bar still hold all of it. */
    const MAX_CELL_TEXT = 32768;
    const KEY_COLS = 16385;
    const FALLBACK_W = 1000;
    const FALLBACK_H = 600;

    // ---- sources: what the grid draws, whether a workbook sheet or a large text table -------------

    function parseMerge(range) {
        const [a, b] = range.split(':');
        if (!a || !b) return null;
        const r1 = parseInt(a.replace(/[a-zA-Z]/g, ''), 10);
        const r2 = parseInt(b.replace(/[a-zA-Z]/g, ''), 10);
        const c1 = Cells.colLetterToNumber(a.replace(/[0-9]/g, ''));
        const c2 = Cells.colLetterToNumber(b.replace(/[0-9]/g, ''));
        if (![r1, r2, c1, c2].every(Number.isFinite) || r1 < 1 || c1 < 1 || r2 < r1 || c2 < c1) return null;
        return { r1, c1, r2, c2 };
    }

    /** A source over an ExcelJS worksheet. It only reads cells that exist, so scrolling creates no empty cell objects. */
    function sheetSource(ws) {
        const cellAt = (r, c) => {
            const row = ws.findRow(r);
            return row ? row.findCell(c) : undefined;
        };
        return {
            kind: 'sheet',
            persistsSizes: true,
            worksheet: ws,
            measure() {
                const dataRows = ws.actualRowCount || ws.rowCount || 0;
                const dataCols = ws.columnCount || 0;
                const cols = Math.max(26, dataCols);
                const colWidths = {};
                for (let c = 1; c <= cols; c++) {
                    const width = ws.getColumn(c).width;
                    if (width) colWidths[c] = Math.max(MIN_SIZE, Math.round(width * PX_PER_CHAR));
                }
                const rowHeights = {};
                ws.eachRow({ includeEmpty: false }, (row) => { if (row.height) rowHeights[row.number] = Math.max(MIN_SIZE, Math.round(row.height * PT_TO_PX)); });
                const merges = ((ws.model && ws.model.merges) || []).map(parseMerge).filter(Boolean);
                return { rows: Math.max(100, dataRows), cols, dataRows, dataCols, merges, colWidths, rowHeights };
            },
            text(r, c) {
                const cell = cellAt(r, c);
                return cell ? Cells.cellToText(cell.value, 'display') : '';
            },
            editText(r, c) {
                const cell = cellAt(r, c);
                return cell ? Cells.cellToText(cell.value, 'edit') : '';
            },
            statValue(r, c) {
                const cell = cellAt(r, c);
                return cell ? Cells.statValue(cell.value) : null;
            },
            style: cellAt,
            searchRow(r, needle) {
                const row = ws.findRow(r);
                const out = [];
                if (row) row.eachCell({ includeEmpty: false }, (cell, c) => { if (Cells.cellToText(cell.value, 'display').toLowerCase().indexOf(needle) >= 0) out.push(c); });
                return out;
            },
            setColWidth(c, px) { ws.getColumn(c).width = px / PX_PER_CHAR; },
            setRowHeight(r, px) { ws.getRow(r).height = px / PT_TO_PX; },
        };
    }

    /** A source over a large text table (sheetText.js). Sizes set by the user last for the session only. */
    function tableSource(table) {
        const colWidths = {};
        const rowHeights = {};
        return {
            kind: 'text',
            persistsSizes: false,
            table,
            measure() {
                const dataRows = table.rowCount();
                const dataCols = table.colCount();
                return { rows: Math.max(100, dataRows), cols: Math.max(26, dataCols), dataRows, dataCols, merges: [], colWidths: Object.assign({}, colWidths), rowHeights: Object.assign({}, rowHeights) };
            },
            text: (r, c) => table.get(r, c),
            editText: (r, c) => table.get(r, c),
            statValue: (r, c) => table.get(r, c),
            style: () => undefined,
            searchRow: (r, needle) => table.searchRow(r, needle),
            setColWidth(c, px) { colWidths[c] = px; },
            setRowHeight(r, px) { rowHeights[r] = px; },
        };
    }

    // ---- the grid -------------------------------------------------------------------------------

    /**
     * @param {object} S shared state: currentWorkbook, currentSheetIndex, activeRow, activeCol, start/end selection,
     *   isSelectingRange, viewState { sortCol, sortDir, filterCol, filterText, frozen }
     * @param {{ source: () => object, readOnly: () => boolean, startEdit: (td: HTMLElement, row: number, col: number) => void,
     *   markDirty: () => void, selectionChanged: () => void, afterRender: () => void, status: (message: string) => void,
     *   sheetNames: () => string[], t: (key: string, vars?: object) => string }} hooks
     */
    function createGrid(S, hooks) {
        const t = hooks.t;
        const $ = (id) => document.getElementById(id);
        let container = null;
        let sizer = null;
        let viewport = null;
        let headLayer = null;
        let frozenLayer = null;
        let bodyLayer = null;
        let progressEl = null;
        let resizeObserver = null;

        let L = null; // layout of the current sheet: source, measure, axes
        let view = { rows: null }; // display rows 2.. as source rows, or null for the natural order
        let M = null; // metrics of the last layout: scrollers, sizes
        const rows = new Map(); // display row -> { el, cells: Map(col -> el), left }
        let headCells = new Map(); // col -> element
        let colWindow = '';
        let lastU = NaN;
        let marked = [];
        let editingRow = 0;
        let viewToken = 0;
        let search = { needle: '', keys: new Float64Array(0), capped: false, current: -1, token: 0 };
        let themeBg = null;
        let autoScrollTimer = null;
        let navToken = 0;
        let pointer = { x: 0, y: 0 };
        const slicer = Text.createSlicer();

        // ---- mapping and size ---------------------------------------------------------------

        const displayRows = () => (view.rows ? view.rows.length + 1 : L.measure.rows);
        const srcRow = (d) => {
            if (d <= 1 || !view.rows) return d;
            const s = view.rows[d - 2];
            return s === undefined ? d : s;
        };

        function ensureElements() {
            if (container) return;
            container = $('spreadsheet-grid-container');
            const old = $('spreadsheet-table');
            sizer = document.createElement('div');
            sizer.className = 'sg-sizer';
            viewport = old && old.tagName === 'DIV' ? old : document.createElement('div');
            viewport.id = 'spreadsheet-table';
            viewport.className = 'sg-viewport';
            viewport.setAttribute('role', 'grid');
            viewport.tabIndex = 0;
            viewport.setAttribute('aria-label', t('Spreadsheet grid'));
            headLayer = document.createElement('div');
            headLayer.className = 'sg-head';
            headLayer.setAttribute('role', 'rowgroup');
            frozenLayer = document.createElement('div');
            frozenLayer.className = 'sg-frozen';
            frozenLayer.setAttribute('role', 'rowgroup');
            bodyLayer = document.createElement('div');
            bodyLayer.className = 'sg-body';
            bodyLayer.setAttribute('role', 'rowgroup');
            viewport.replaceChildren(headLayer, frozenLayer, bodyLayer);
            sizer.appendChild(viewport);
            container.replaceChildren(sizer);
            progressEl = document.createElement('div');
            progressEl.className = 'sg-progress hidden';
            progressEl.setAttribute('role', 'status');
            const bar = document.createElement('progress');
            bar.max = 100;
            bar.setAttribute('aria-label', t('Loading rows'));
            const label = document.createElement('span');
            progressEl.append(bar, label);
            container.appendChild(progressEl);

            container.addEventListener('scroll', onScroll, { passive: true });
            if (typeof ResizeObserver !== 'undefined') {
                resizeObserver = new ResizeObserver(() => { if (L) relayout(); });
                resizeObserver.observe(container);
            }
            viewport.addEventListener('mousedown', onMouseDown);
            viewport.addEventListener('dblclick', onDblClick);
            document.addEventListener('mousemove', onMouseMove);
            document.addEventListener('mouseup', onMouseUp);
        }

        function destroy() {
            if (resizeObserver) resizeObserver.disconnect();
            resizeObserver = null;
            viewToken += 1;
            search.token += 1;
            stopAutoScroll();
        }

        function showProgress(fraction, label) {
            ensureElements();
            const bar = progressEl.querySelector('progress');
            if (fraction === null) {
                progressEl.classList.add('hidden');
                return;
            }
            progressEl.classList.remove('hidden');
            bar.value = Math.round(fraction * 100);
            progressEl.querySelector('span').textContent = label;
        }

        function buildAxes() {
            const m = L.measure;
            const count = displayRows();
            const rowOv = {};
            if (!view.rows) {
                for (const k of Object.keys(m.rowHeights)) if (Number(k) <= count) rowOv[k] = m.rowHeights[k];
            } else if (m.rowHeights[1]) {
                rowOv[1] = m.rowHeights[1];
            }
            const colOv = {};
            for (const k of Object.keys(m.colWidths)) colOv[k] = m.colWidths[k];
            L.rowAxis = Win.createAxis({ count, size: ROW_H, overrides: rowOv });
            L.colAxis = Win.createAxis({ count: m.cols, size: COL_W, overrides: colOv });
            L.rowHdrW = Math.max(48, 16 + 9 * String(count).length);
            L.merges = view.rows ? [] : m.merges;
        }

        function computeMetrics() {
            const cw = container.clientWidth || FALLBACK_W;
            const ch = container.clientHeight || FALLBACK_H;
            const frozenH = S.viewState.frozen ? L.rowAxis.sizeOf(1) : 0;
            const bodyH = Math.max(1, ch - HDR_H - frozenH);
            const bodyW = Math.max(1, cw - L.rowHdrW);
            const originRow = S.viewState.frozen ? 2 : 1;
            const originY = L.rowAxis.offset(originRow);
            M = {
                cw, ch, frozenH, bodyH, bodyW, originRow, originY,
                vs: Win.createScroller(L.rowAxis.total() - originY, bodyH),
                hs: Win.createScroller(L.colAxis.total(), bodyW),
            };
        }

        function layoutSizer() {
            sizer.style.width = (M.hs.maxPhysical + M.cw) + 'px';
            sizer.style.height = (M.vs.maxPhysical + M.ch) + 'px';
            viewport.style.width = M.cw + 'px';
            viewport.style.height = M.ch + 'px';
            headLayer.style.height = HDR_H + 'px';
            frozenLayer.style.top = HDR_H + 'px';
            frozenLayer.style.height = M.frozenH + 'px';
            frozenLayer.hidden = M.frozenH === 0;
            bodyLayer.style.top = (HDR_H + M.frozenH) + 'px';
            viewport.setAttribute('aria-rowcount', String(displayRows() + 1));
            viewport.setAttribute('aria-colcount', String(L.measure.cols + 1));
            viewport.setAttribute('aria-multiselectable', 'true');
        }

        const scrollV = () => M.vs.toVirtual(container.scrollTop);
        const scrollU = () => M.hs.toVirtual(container.scrollLeft);

        /** Everything about the layout changed (size, sort, freeze): measure again and redraw the window. */
        function relayout() {
            ensureElements();
            const v = M ? scrollV() : 0;
            const u = M ? scrollU() : 0;
            computeMetrics();
            layoutSizer();
            container.scrollTop = M.vs.toPhysical(v);
            container.scrollLeft = M.hs.toPhysical(u);
            clearWindow();
            renderWindow();
        }

        function clearWindow() {
            rows.forEach((rec, d) => {
                if (d === editingRow) return;
                rec.el.remove();
                rows.delete(d);
            });
            headCells.forEach((el) => el.remove());
            headCells = new Map();
            colWindow = '';
            lastU = NaN;
            themeBg = UVTheme.readToken(document, '--uv-bg') || UVTheme.WHITE;
        }

        let scrollScheduled = false;
        function onScroll() {
            if (!L || scrollScheduled) return;
            scrollScheduled = true;
            const run = () => { scrollScheduled = false; renderWindow(); };
            if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run); else run();
        }

        // ---- drawing the window -------------------------------------------------------------

        function setCellBox(el, left, width) {
            el.style.left = left + 'px';
            el.style.width = width + 'px';
        }

        function buildCell(d, c, span) {
            const src = srcRow(d);
            const source = L.source;
            const td = document.createElement('div');
            td.className = 'sg-cell';
            td.id = `cell-${d}-${c}`;
            td.dataset.row = String(d);
            td.dataset.col = String(c);
            td.setAttribute('role', 'gridcell');
            td.setAttribute('aria-colindex', String(c + 1));
            td.setAttribute('aria-selected', 'false');
            if (span) {
                if (span.m.c2 > span.m.c1) td.setAttribute('aria-colspan', String(span.m.c2 - span.m.c1 + 1));
                if (span.m.r2 > span.m.r1) td.setAttribute('aria-rowspan', String(span.m.r2 - span.m.r1 + 1));
                td.classList.add('sg-merged');
            }
            const text = source.text(src, c);
            td.textContent = text.length > MAX_CELL_TEXT ? text.slice(0, MAX_CELL_TEXT) + '…' : text;
            const cell = source.style(src, c);
            if (cell) styleCell(td, cell);
            if (search.keys.length && isMatch(d, c)) td.classList.add('match-cell');
            return td;
        }

        function styleCell(td, cell) {
            let fill = null;
            let font = null;
            if (cell.fill && cell.fill.type === 'pattern' && cell.fill.pattern === 'solid' && cell.fill.fgColor && cell.fill.fgColor.argb) {
                const hex = Cells.argbToHex(cell.fill.fgColor.argb);
                td.style.backgroundColor = hex;
                fill = UVTheme.parseColor(hex);
            }
            if (cell.font) {
                if (cell.font.bold) td.style.fontWeight = 'bold';
                if (cell.font.italic) td.style.fontStyle = 'italic';
                if (cell.font.underline && cell.font.underline !== 'none') td.style.textDecoration = 'underline';
                if (cell.font.strike) td.style.textDecoration = (td.style.textDecoration ? td.style.textDecoration + ' ' : '') + 'line-through';
                if (cell.font.size) td.style.fontSize = cell.font.size + 'pt';
                if (cell.font.color && cell.font.color.argb) font = UVTheme.parseColor(Cells.argbToHex(cell.font.color.argb));
                if (cell.font.name) td.style.fontFamily = cell.font.name;
            }
            const color = UVTheme.cellTextColor(font, fill, themeBg);
            if (color) td.style.color = UVTheme.toCss(color);
            if (cell.alignment) {
                if (cell.alignment.horizontal) td.style.textAlign = cell.alignment.horizontal;
                if (cell.alignment.wrapText) td.style.whiteSpace = 'pre-wrap';
            }
            if (cell.border) {
                if (cell.border.top) td.style.borderTop = '2px solid var(--accent-color)';
                if (cell.border.bottom) td.style.borderBottom = '2px solid var(--accent-color)';
                if (cell.border.left) td.style.borderLeft = '2px solid var(--accent-color)';
                if (cell.border.right) td.style.borderRight = '2px solid var(--accent-color)';
            }
        }

        function fillRowCells(rec, d, cr) {
            const rowEl = rec.el;
            const merges = L.merges.length ? Win.mergesInWindow(L.merges, { first: d, last: d }, { first: 1, last: L.measure.cols }) : [];
            const anchors = merges.filter((m) => m.r1 === d);
            const columns = [];
            for (let c = cr.first; c <= cr.last; c++) columns.push(c);
            anchors.forEach((m) => { if (m.c1 < cr.first || m.c1 > cr.last) columns.push(m.c1); });
            const u = lastU;
            for (const c of columns) {
                const cover = merges.find((m) => d >= m.r1 && d <= m.r2 && c >= m.c1 && c <= m.c2);
                if (cover && !(cover.r1 === d && cover.c1 === c)) continue;
                const td = buildCell(d, c, cover ? { m: cover } : null);
                const x0 = L.colAxis.offset(c);
                const width = cover ? L.colAxis.offset(cover.c2 + 1) - x0 : L.colAxis.sizeOf(c);
                setCellBox(td, L.rowHdrW + x0 - u, width);
                if (cover) td.style.height = (L.rowAxis.offset(cover.r2 + 1) - L.rowAxis.offset(d)) + 'px';
                rowEl.appendChild(td);
                rec.cells.set(c, td);
            }
        }

        function buildRow(d, cr) {
            const el = document.createElement('div');
            el.className = 'sg-row';
            el.id = `row-${srcRow(d)}`;
            el.dataset.d = String(d);
            el.setAttribute('role', 'row');
            el.setAttribute('aria-rowindex', String(d + 1));
            el.style.height = L.rowAxis.sizeOf(d) + 'px';
            const num = document.createElement('div');
            num.className = 'row-num-col';
            num.setAttribute('role', 'rowheader');
            num.setAttribute('aria-colindex', '1');
            num.dataset.row = String(d);
            num.style.width = L.rowHdrW + 'px';
            num.textContent = String(srcRow(d));
            const handle = document.createElement('div');
            handle.className = 'row-resize-handle';
            handle.dataset.resizeRow = String(d);
            num.appendChild(handle);
            el.appendChild(num);
            const rec = { el, cells: new Map(), top: NaN };
            fillRowCells(rec, d, cr);
            if (search.keys.length && rowHasMatch(d)) el.classList.add('match-row');
            return rec;
        }

        function buildHeader(cr) {
            if (headCells.size === 0 && !headLayer.firstChild) {
                const row = document.createElement('div');
                row.className = 'sg-row sg-head-row';
                row.setAttribute('role', 'row');
                row.setAttribute('aria-rowindex', '1');
                const corner = document.createElement('div');
                corner.className = 'col-hdr-corner';
                corner.setAttribute('role', 'columnheader');
                corner.setAttribute('aria-colindex', '1');
                corner.style.width = L.rowHdrW + 'px';
                const label = document.createElement('span');
                label.className = 'uv-visually-hidden';
                label.textContent = t('Row numbers');
                corner.appendChild(label);
                row.appendChild(corner);
                headLayer.appendChild(row);
            }
            const row = headLayer.firstChild;
            headLayer.firstChild.firstChild.style.width = L.rowHdrW + 'px';
            for (let c = cr.first; c <= cr.last; c++) {
                const th = document.createElement('div');
                th.className = 'sg-colhdr';
                th.dataset.col = String(c);
                th.setAttribute('role', 'columnheader');
                th.setAttribute('aria-colindex', String(c + 1));
                th.textContent = Cells.getColLetter(c - 1);
                const handle = document.createElement('div');
                handle.className = 'col-resize-handle';
                handle.dataset.resizeCol = String(c);
                th.appendChild(handle);
                th.style.left = (L.rowHdrW + L.colAxis.offset(c) - lastU) + 'px';
                th.style.width = L.colAxis.sizeOf(c) + 'px';
                row.appendChild(th);
                headCells.set(c, th);
            }
        }

        function insertSorted(layer, el, d) {
            let next = layer.firstChild;
            while (next && Number(next.dataset.d) < d) next = next.nextSibling;
            layer.insertBefore(el, next);
        }

        function renderWindow() {
            if (!L) return;
            const v = scrollV();
            const u = scrollU();
            const start = M.originY + v;
            const count = displayRows();
            const rr = Win.visibleRange(L.rowAxis, start, M.bodyH, OVERSCAN_ROWS);
            if (S.viewState.frozen && rr.first < 2) rr.first = 2;
            const cr = Win.visibleRange(L.colAxis, u, M.bodyW, OVERSCAN_COLS);

            const key = cr.first + ':' + cr.last;
            if (key !== colWindow) {
                rows.forEach((rec, d) => {
                    if (d === editingRow) return;
                    rec.cells.forEach((el) => el.remove());
                    rec.cells.clear();
                    rec.rebuild = true;
                });
                headCells.forEach((el) => el.remove());
                headCells = new Map();
                colWindow = key;
                lastU = u;
                buildHeader(cr);
            }

            const need = new Set();
            for (let d = rr.first; d <= rr.last; d++) need.add(d);
            if (S.viewState.frozen && count >= 1) need.add(1);
            if (S.activeRow >= 1 && S.activeRow <= count) need.add(S.activeRow);
            if (editingRow) need.add(editingRow);
            if (L.merges.length) {
                Win.mergesInWindow(L.merges, rr, cr).forEach((m) => { if (m.r1 >= 1 && m.r1 <= count) need.add(m.r1); });
            }

            rows.forEach((rec, d) => {
                if (!need.has(d) && d !== editingRow) { rec.el.remove(); rows.delete(d); }
            });
            need.forEach((d) => {
                let rec = rows.get(d);
                if (rec && rec.rebuild) {
                    rec.rebuild = false;
                    fillRowCells(rec, d, cr);
                }
                if (!rec) {
                    rec = buildRow(d, cr);
                    rows.set(d, rec);
                    if (d === 1 && S.viewState.frozen) frozenLayer.appendChild(rec.el);
                    else insertSorted(bodyLayer, rec.el, d);
                }
            });

            if (u !== lastU) {
                lastU = u;
                headCells.forEach((el, c) => { el.style.left = (L.rowHdrW + L.colAxis.offset(c) - u) + 'px'; });
                rows.forEach((rec) => rec.cells.forEach((el, c) => {
                    const x0 = L.colAxis.offset(c);
                    el.style.left = (L.rowHdrW + x0 - u) + 'px';
                }));
            }

            rows.forEach((rec, d) => {
                const top = d === 1 && S.viewState.frozen ? 0 : Math.max(-1e6, Math.min(1e6, L.rowAxis.offset(d) - M.originY - v));
                if (top !== rec.top) {
                    rec.top = top;
                    rec.el.style.top = top + 'px';
                }
            });
            paintSelection();
            syncActiveDescendant();
        }

        // ---- selection ----------------------------------------------------------------------

        function selectionBounds() {
            return Cells.selectionBounds({ startRow: S.startSelectionRow, endRow: S.endSelectionRow, startCol: S.startSelectionCol, endCol: S.endSelectionCol });
        }

        function paintSelection() {
            marked.forEach((el) => { el.classList.remove('selected-cell', 'range-selected'); el.setAttribute('aria-selected', 'false'); });
            marked = [];
            if (!L) return;
            const b = selectionBounds();
            rows.forEach((rec, d) => {
                if (d < b.minRow || d > b.maxRow) return;
                rec.cells.forEach((el, c) => {
                    if (c < b.minCol || c > b.maxCol) return;
                    el.classList.add('range-selected');
                    el.setAttribute('aria-selected', 'true');
                    marked.push(el);
                });
            });
            const active = cellEl(S.activeRow, S.activeCol);
            if (active) {
                active.classList.add('selected-cell');
                if (marked.indexOf(active) < 0) marked.push(active);
            }
        }

        function cellEl(d, c) {
            const rec = rows.get(d);
            if (!rec) return null;
            const own = rec.cells.get(c);
            if (own) return own;
            const m = Win.mergeAt(L.merges, d, c);
            if (!m) return null;
            const anchorRec = rows.get(m.r1);
            return anchorRec ? anchorRec.cells.get(m.c1) || null : null;
        }

        function syncActiveDescendant() {
            const el = cellEl(S.activeRow, S.activeCol);
            if (el) viewport.setAttribute('aria-activedescendant', el.id);
            else viewport.removeAttribute('aria-activedescendant');
        }

        function updateGridHighlights() {
            if (!L) return;
            renderWindow();
        }

        function setSelection(row, col, extend) {
            const dRows = displayRows();
            const r = Math.max(1, Math.min(dRows, row));
            const c = Math.max(1, Math.min(L.measure.cols, col));
            if (extend) {
                S.endSelectionRow = r;
                S.endSelectionCol = c;
            } else {
                S.activeRow = r; S.activeCol = c;
                S.startSelectionRow = r; S.startSelectionCol = c;
                S.endSelectionRow = r; S.endSelectionCol = c;
            }
        }

        /** Scrolls so the cell is fully visible, with the least movement. */
        function reveal(d, c) {
            if (!L) return;
            const frozenRow = S.viewState.frozen && d === 1;
            if (!frozenRow) {
                const targetV = Win.revealOffset(L.rowAxis, d, M.originY + scrollV(), M.bodyH) - M.originY;
                const clampedV = Math.max(0, targetV);
                if (Math.abs(clampedV - scrollV()) > 0.5) container.scrollTop = M.vs.toPhysical(clampedV);
            }
            const targetU = Win.revealOffset(L.colAxis, c, scrollU(), M.bodyW);
            if (Math.abs(targetU - scrollU()) > 0.5) container.scrollLeft = M.hs.toPhysical(targetU);
            renderWindow();
        }

        function moveTo(row, col, extend) {
            if (!L) return;
            navToken += 1;
            setSelection(row, col, extend);
            const focusRow = extend ? S.endSelectionRow : S.activeRow;
            const focusCol = extend ? S.endSelectionCol : S.activeCol;
            reveal(focusRow, focusCol);
            hooks.selectionChanged();
        }

        function moveBy(dr, dc, extend) {
            const r = (extend ? S.endSelectionRow : S.activeRow) + dr;
            const c = (extend ? S.endSelectionCol : S.activeCol) + dc;
            moveTo(r, c, extend);
        }

        function pageRows() {
            return Math.max(1, Math.floor(M.bodyH / ROW_H) - 1);
        }

        /**
         * Ctrl+Arrow: the end of the run of filled cells, or the next filled cell after a gap, or the sheet edge. Scans in
         * slices, so a column of a million rows never blocks the page. Returns null when a newer move replaced it.
         */
        async function nearEdge(r, c, dr, dc, token) {
            const maxR = displayRows();
            const maxC = L.measure.cols;
            const inside = (rr, cc) => rr >= 1 && rr <= maxR && cc >= 1 && cc <= maxC;
            const empty = (rr, cc) => L.source.text(srcRow(rr), cc) === '';
            let nr = r + dr;
            let nc = c + dc;
            if (!inside(nr, nc)) return { r, c };
            let steps = 0;
            const pause = async () => {
                if ((++steps & 2047) !== 0) return true;
                await slicer.tick();
                return token === navToken;
            };
            if (!empty(r, c) && !empty(nr, nc)) {
                while (inside(nr + dr, nc + dc) && !empty(nr + dr, nc + dc)) {
                    nr += dr; nc += dc;
                    if (!(await pause())) return null;
                }
            } else {
                while (inside(nr, nc) && empty(nr, nc)) {
                    nr += dr; nc += dc;
                    if (!(await pause())) return null;
                }
                if (!inside(nr, nc)) { nr -= dr; nc -= dc; }
            }
            return { r: nr, c: nc };
        }

        function jumpToEdge(r, c, dr, dc, extend) {
            const token = ++navToken;
            nearEdge(r, c, dr, dc, token).then((target) => {
                if (target && token === navToken) moveTo(target.r, target.c, extend);
            }).catch((error) => console.error('Move failed:', error));
        }

        /** Keyboard navigation. Returns true when the key was a movement key. */
        function handleNavKey(e) {
            if (!L) return false;
            const ctrl = e.ctrlKey || e.metaKey;
            const extend = e.shiftKey;
            const r0 = extend ? S.endSelectionRow : S.activeRow;
            const c0 = extend ? S.endSelectionCol : S.activeCol;
            const dataRows = view.rows ? displayRows() : Math.max(1, L.measure.dataRows);
            const dataCols = Math.max(1, L.measure.dataCols);
            let r = r0;
            let c = c0;
            switch (e.key) {
                case 'ArrowUp': if (ctrl) { jumpToEdge(r0, c0, -1, 0, extend); return true; } r -= 1; break;
                case 'ArrowDown': if (ctrl) { jumpToEdge(r0, c0, 1, 0, extend); return true; } r += 1; break;
                case 'ArrowLeft': if (ctrl) { jumpToEdge(r0, c0, 0, -1, extend); return true; } c -= 1; break;
                case 'ArrowRight': if (ctrl) { jumpToEdge(r0, c0, 0, 1, extend); return true; } c += 1; break;
                case 'Home': if (ctrl) { r = 1; c = 1; } else c = 1; break;
                case 'End': if (ctrl) { r = dataRows; c = dataCols; } else c = dataCols; break;
                case 'PageUp': r -= pageRows(); break;
                case 'PageDown': r += pageRows(); break;
                case 'a':
                case 'A':
                    if (!ctrl) return false;
                    S.startSelectionRow = 1; S.startSelectionCol = 1;
                    S.endSelectionRow = displayRows(); S.endSelectionCol = L.measure.cols;
                    paintSelection();
                    hooks.selectionChanged();
                    return true;
                default: return false;
            }
            moveTo(r, c, extend);
            return true;
        }

        // ---- mouse --------------------------------------------------------------------------

        function hitFromPoint(clientX, clientY) {
            const rect = viewport.getBoundingClientRect();
            const x = clientX - rect.left - L.rowHdrW;
            const y = clientY - rect.top - HDR_H;
            const col = L.colAxis.indexAt(Math.max(0, x) + scrollU());
            let row;
            if (S.viewState.frozen && y >= 0 && y < M.frozenH) row = 1;
            else row = L.rowAxis.indexAt(M.originY + scrollV() + Math.max(0, y - M.frozenH));
            return { row: Math.max(1, row), col: Math.max(1, col), x, y };
        }

        function onMouseDown(e) {
            if (e.button !== 0 || !L) return;
            const target = e.target;
            if (!(target instanceof Element)) return;
            if (target.dataset.resizeCol) { startColResize(e, Number(target.dataset.resizeCol)); return; }
            if (target.dataset.resizeRow) { startRowResize(e, Number(target.dataset.resizeRow)); return; }
            if (!viewport.contains(document.activeElement) || document.activeElement === document.body) viewport.focus({ preventScroll: true });
            const cell = target.closest('.sg-cell');
            const header = target.closest('.sg-colhdr');
            const rowNum = target.closest('.row-num-col');
            if (cell) {
                S.isSelectingRange = true;
                const r = Number(cell.dataset.row);
                const c = Number(cell.dataset.col);
                if (e.shiftKey) { S.endSelectionRow = r; S.endSelectionCol = c; } else setSelection(r, c, false);
                renderWindow();
                hooks.selectionChanged();
                startAutoScroll();
            } else if (header) {
                const c = Number(header.dataset.col);
                setSelection(1, c, false);
                S.endSelectionRow = displayRows();
                renderWindow();
                hooks.selectionChanged();
            } else if (rowNum) {
                const r = Number(rowNum.dataset.row);
                setSelection(r, 1, false);
                S.endSelectionCol = L.measure.cols;
                renderWindow();
                hooks.selectionChanged();
            }
        }

        function onMouseMove(e) {
            pointer = { x: e.clientX, y: e.clientY };
            if (!S.isSelectingRange || !L) return;
            extendTo(e.clientX, e.clientY);
        }

        function extendTo(clientX, clientY) {
            const hit = hitFromPoint(clientX, clientY);
            if (hit.row === S.endSelectionRow && hit.col === S.endSelectionCol) return;
            S.endSelectionRow = Math.min(displayRows(), hit.row);
            S.endSelectionCol = Math.min(L.measure.cols, hit.col);
            renderWindow();
        }

        function onMouseUp() {
            if (!S.isSelectingRange) return;
            S.isSelectingRange = false;
            stopAutoScroll();
            hooks.selectionChanged();
        }

        function startAutoScroll() {
            stopAutoScroll();
            autoScrollTimer = setInterval(() => {
                if (!S.isSelectingRange || !L) return;
                const rect = viewport.getBoundingClientRect();
                const dy = pointer.y < rect.top + HDR_H ? -40 : pointer.y > rect.bottom ? 40 : 0;
                const dx = pointer.x < rect.left + L.rowHdrW ? -40 : pointer.x > rect.right ? 40 : 0;
                if (!dx && !dy) return;
                container.scrollTop += dy;
                container.scrollLeft += dx;
                extendTo(pointer.x, pointer.y);
            }, 50);
        }

        function stopAutoScroll() {
            if (autoScrollTimer) clearInterval(autoScrollTimer);
            autoScrollTimer = null;
        }

        function onDblClick(e) {
            if (!(e.target instanceof Element)) return;
            if (e.target.dataset.resizeCol && hooks.autoFit) { hooks.autoFit(Number(e.target.dataset.resizeCol)); return; }
            if (hooks.readOnly()) return;
            const cell = e.target.closest('.sg-cell');
            if (cell) hooks.startEdit(cell, Number(cell.dataset.row), Number(cell.dataset.col));
        }

        function trackDrag(e, onMove, onEnd) {
            e.preventDefault();
            e.stopPropagation();
            const move = (ev) => onMove(ev);
            const up = () => {
                document.removeEventListener('mousemove', move);
                document.removeEventListener('mouseup', up);
                onEnd();
            };
            document.addEventListener('mousemove', move);
            document.addEventListener('mouseup', up);
        }

        function startColResize(e, c) {
            const startX = e.pageX;
            const startWidth = L.colAxis.sizeOf(c);
            trackDrag(e, (ev) => {
                const width = Math.max(40, Math.round(startWidth + (ev.pageX - startX)));
                L.colAxis.setSize(c, width);
                L.source.setColWidth(c, width);
                L.measure.colWidths[c] = width;
                relayout();
            }, () => { if (L.source.persistsSizes) hooks.markDirty(); });
        }

        /** Sets the widths of several columns at once, `{ column: pixels }`. The widths are kept in the file when the format stores them. */
        function setColumnWidths(widths) {
            if (!L) return;
            for (const key of Object.keys(widths)) {
                const c = Number(key);
                const width = Math.max(40, Math.round(widths[key]));
                L.colAxis.setSize(c, width);
                L.source.setColWidth(c, width);
                L.measure.colWidths[c] = width;
            }
            relayout();
            if (L.source.persistsSizes && !hooks.readOnly()) hooks.markDirty();
        }

        function startRowResize(e, d) {
            const startY = e.pageY;
            const startHeight = L.rowAxis.sizeOf(d);
            trackDrag(e, (ev) => {
                const height = Math.max(MIN_SIZE, Math.round(startHeight + (ev.pageY - startY)));
                L.rowAxis.setSize(d, height);
                L.source.setRowHeight(srcRow(d), height);
                L.measure.rowHeights[srcRow(d)] = height;
                relayout();
            }, () => { if (L.source.persistsSizes) hooks.markDirty(); });
        }

        // ---- sort and filter ----------------------------------------------------------------

        function viewParts() {
            const vs = S.viewState;
            const needle = vs.filterText.toLowerCase();
            return { filtering: Boolean(needle) && vs.filterCol > 0, needle, sorting: vs.sortCol > 0, vs };
        }

        function computeViewSync(parts) {
            const { filtering, needle, sorting, vs } = parts;
            const source = L.source;
            const list = [];
            for (let r = 2; r <= L.measure.rows; r++) {
                if (filtering && source.text(r, vs.filterCol).toLowerCase().indexOf(needle) < 0) continue;
                list.push(r);
            }
            if (sorting) {
                const keys = new Map();
                list.forEach((r) => keys.set(r, Cells.sortKey(source.text(r, vs.sortCol))));
                list.sort((a, b) => Cells.compareSortKeys(keys.get(a), keys.get(b), vs.sortDir));
            }
            return Uint32Array.from(list);
        }

        async function computeViewAsync(parts, token) {
            const { filtering, needle, sorting, vs } = parts;
            const source = L.source;
            const total = L.measure.rows;
            let list = new Uint32Array(1 << 16);
            let n = 0;
            const alive = () => token === viewToken;
            for (let r = 2; r <= total; r++) {
                if (!filtering || source.text(r, vs.filterCol).toLowerCase().indexOf(needle) >= 0) {
                    if (n === list.length) { const grown = new Uint32Array(n * 2); grown.set(list); list = grown; }
                    list[n++] = r;
                }
                if ((r & 1023) === 0) {
                    await slicer.tick();
                    if (!alive()) return null;
                    hooks.status(t('Filtering… {percent}%', { percent: Math.round((r / total) * 100) }));
                }
            }
            list = list.slice(0, n);
            if (!sorting) return list;
            const keys = new Array(total + 1);
            for (let i = 0; i < n; i++) {
                keys[list[i]] = Cells.sortKey(source.text(list[i], vs.sortCol));
                if ((i & 1023) === 0) {
                    await slicer.tick();
                    if (!alive()) return null;
                    hooks.status(t('Sorting… {percent}%', { percent: Math.round((i / n) * 50) }));
                }
            }
            const sorted = await Text.sortRows(list, (a, b) => Cells.compareSortKeys(keys[a], keys[b], vs.sortDir), slicer, (f) => {
                if (alive()) hooks.status(t('Sorting… {percent}%', { percent: 50 + Math.round(f * 50) }));
            });
            return alive() ? sorted : null;
        }

        function finishView(rowsList) {
            view.rows = rowsList;
            const parts = viewParts();
            hooks.status(parts.filtering ? t('{shown} of {total} rows shown', { shown: rowsList.length, total: L.measure.rows - 1 }) : '');
            buildAxes();
            if (S.activeRow > displayRows()) setSelection(displayRows(), S.activeCol, false);
            relayout();
            hooks.selectionChanged();
            runSearch(search.needle, true);
        }

        /** Sorts, filters and freezes according to S.viewState. Small sheets finish before this returns. */
        function applyViewState() {
            if (!L) return Promise.resolve();
            const token = ++viewToken;
            const freeze = $('tb-freeze');
            if (freeze) {
                freeze.setAttribute('aria-pressed', String(S.viewState.frozen));
                freeze.classList.toggle('active', S.viewState.frozen);
            }
            const parts = viewParts();
            if (!parts.filtering && !parts.sorting) {
                if (view.rows) { finishView(null); } else { relayout(); }
                hooks.status('');
                return Promise.resolve();
            }
            if (L.measure.rows <= SYNC_VIEW_ROWS) {
                finishView(computeViewSync(parts));
                return Promise.resolve();
            }
            return computeViewAsync(parts, token).then((list) => { if (list) finishView(list); }).catch((error) => {
                console.error('Sort or filter failed:', error);
                hooks.status('');
            });
        }

        /** Drops sort and filter (row inserts and deletes make the saved order meaningless). */
        function resetView() {
            viewToken += 1;
            S.viewState = Object.assign({}, S.viewState, { sortCol: 0, sortDir: 'asc', filterCol: 0, filterText: '' });
            const f = $('tb-filter-input');
            if (f) f.value = '';
            view.rows = null;
            hooks.status('');
        }

        // ---- search -------------------------------------------------------------------------

        function isMatch(d, c) {
            const key = d * KEY_COLS + c;
            const keys = search.keys;
            let lo = 0;
            let hi = keys.length - 1;
            while (lo <= hi) {
                const mid = (lo + hi) >> 1;
                if (keys[mid] === key) return true;
                if (keys[mid] < key) lo = mid + 1; else hi = mid - 1;
            }
            return false;
        }

        function rowHasMatch(d) {
            const keys = search.keys;
            const key = d * KEY_COLS;
            let lo = 0;
            let hi = keys.length;
            while (lo < hi) {
                const mid = (lo + hi) >> 1;
                if (keys[mid] < key) lo = mid + 1; else hi = mid;
            }
            return lo < keys.length && keys[lo] < key + KEY_COLS;
        }

        function searchSummary() {
            const n = search.keys.length;
            if (!search.needle) return '';
            if (n === 0) return t('No matches');
            const count = search.capped ? t('{count}+ matches', { count: n }) : t('{count} matches', { count: n });
            return search.current >= 0 ? t('Match {n} of {total}', { n: search.current + 1, total: n }) + ' (' + count + ')' : count;
        }

        function publishSearch() {
            const out = $('sheet-search-results');
            if (out) out.textContent = searchSummary();
        }

        /** Finds every cell that contains the text (case-insensitive) and highlights them. Large sheets search in slices. */
        function runSearch(query, keepPosition) {
            return searchCells(query, keepPosition).catch((error) => console.error('Search failed:', error));
        }

        async function searchCells(query, keepPosition) {
            const needle = String(query || '').trim().toLowerCase();
            const token = ++search.token;
            if (!needle || !L) {
                search = { needle: '', keys: new Float64Array(0), capped: false, current: -1, token };
                clearWindow();
                renderWindow();
                publishSearch();
                return;
            }
            const out = $('sheet-search-results');
            let keys = new Float64Array(1024);
            let n = 0;
            let capped = false;
            const total = displayRows();
            const source = L.source;
            for (let d = 1; d <= total && !capped; d++) {
                const cols = source.searchRow(srcRow(d), needle);
                for (const c of cols) {
                    if (n >= MAX_MATCHES) { capped = true; break; }
                    if (n === keys.length) { const grown = new Float64Array(n * 2); grown.set(keys); keys = grown; }
                    keys[n++] = d * KEY_COLS + c;
                }
                if ((d & 255) === 0) {
                    await slicer.tick();
                    if (token !== search.token) return;
                    if (out && total > SYNC_VIEW_ROWS) out.textContent = t('Searching… {percent}%', { percent: Math.round((d / total) * 100) });
                }
            }
            if (token !== search.token) return;
            const previous = keepPosition && search.needle === needle ? search.current : -1;
            search = { needle, keys: keys.slice(0, n), capped, current: Math.min(previous, n - 1), token };
            clearWindow();
            renderWindow();
            publishSearch();
        }

        /** Selects the next (direction 1) or previous (-1) match, wrapping at the ends. */
        function stepMatch(direction) {
            const n = search.keys.length;
            if (!n) return false;
            let at;
            if (search.current < 0) {
                const here = S.activeRow * KEY_COLS + S.activeCol;
                at = direction > 0 ? search.keys.findIndex((k) => k > here) : -1;
                if (direction < 0) for (let i = n - 1; i >= 0; i--) if (search.keys[i] < here) { at = i; break; }
                if (at < 0) at = direction > 0 ? 0 : n - 1;
            } else {
                at = (search.current + direction + n) % n;
            }
            search.current = at;
            const key = search.keys[at];
            const d = Math.floor(key / KEY_COLS);
            const c = key - d * KEY_COLS;
            moveTo(d, c, false);
            publishSearch();
            return true;
        }

        // ---- tabs and tools -----------------------------------------------------------------

        function setupViewTools() {
            const bind = (id, handler) => {
                const el = $(id);
                if (el) el.onclick = handler;
            };
            bind('tb-sort-asc', () => { S.viewState.sortCol = S.activeCol; S.viewState.sortDir = 'asc'; applyViewState(); });
            bind('tb-sort-desc', () => { S.viewState.sortCol = S.activeCol; S.viewState.sortDir = 'desc'; applyViewState(); });
            bind('tb-sort-clear', () => { S.viewState.sortCol = 0; S.viewState.filterText = ''; const f = $('tb-filter-input'); if (f) f.value = ''; applyViewState(); });
            bind('tb-freeze', () => { S.viewState.frozen = !S.viewState.frozen; applyViewState(); });
            const filter = $('tb-filter-input');
            if (filter) {
                filter.oninput = () => {
                    S.viewState.filterCol = S.activeCol;
                    S.viewState.filterText = filter.value;
                    applyViewState();
                };
            }
            const searchInput = $('sheet-search-input');
            if (searchInput) {
                searchInput.oninput = () => { void runSearch(searchInput.value, false); };
                searchInput.onkeydown = (e) => {
                    if (e.key !== 'Enter') return;
                    e.preventDefault();
                    stepMatch(e.shiftKey ? -1 : 1);
                };
            }
        }

        function renderSheetTabs() {
            const tabContainer = $('sheet-tabs');
            tabContainer.innerHTML = '';
            const names = hooks.sheetNames();
            if (names.length <= 1) {
                tabContainer.style.display = 'none';
                return;
            }
            tabContainer.style.display = 'flex';
            const tabs = [];
            const select = (index, focus) => {
                tabs.forEach((tab, i) => {
                    tab.classList.toggle('active', i === index);
                    tab.setAttribute('aria-selected', String(i === index));
                    tab.tabIndex = i === index ? 0 : -1;
                });
                if (focus) tabs[index].focus();
                loadSheet(index);
            };
            names.forEach((name, index) => {
                const tab = document.createElement('div');
                tab.className = `tab ${index === S.currentSheetIndex ? 'active' : ''}`;
                tab.textContent = name;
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
            S.viewState = { sortCol: 0, sortDir: 'asc', filterCol: 0, filterText: '', frozen: S.viewState.frozen };
            view = { rows: null };
            search = { needle: '', keys: new Float64Array(0), capped: false, current: -1, token: search.token + 1 };
            const input = $('sheet-search-input');
            if (input) input.value = '';
            publishSearch();
            S.activeRow = 1; S.activeCol = 1;
            S.startSelectionRow = 1; S.startSelectionCol = 1;
            S.endSelectionRow = 1; S.endSelectionCol = 1;
            M = null;
            renderGrid();
        }

        /** Measures the current source again (sizes, merges, row and column counts) and redraws the window. */
        function renderGrid() {
            ensureElements();
            L = { source: hooks.source() };
            L.measure = L.source.measure();
            buildAxes();
            if (S.activeRow > displayRows()) setSelection(displayRows(), S.activeCol, false);
            relayout();
            hooks.afterRender();
        }

        /** Redraws the visible cells after a cell value or style changed. Row and column counts stay as they were. */
        function refresh() {
            if (!L) { renderGrid(); return; }
            clearWindow();
            renderWindow();
        }

        function setEditingRow(d) {
            editingRow = d;
            if (!d && L) renderWindow();
        }

        function paintCellColors() {
            refresh();
        }

        return {
            renderGrid, refresh, applyViewState, setupViewTools, renderSheetTabs, loadSheet, updateGridHighlights,
            paintCellColors, reveal, moveTo, moveBy, handleNavKey, resetView, srcRow, cellEl, setEditingRow, destroy,
            runSearch, stepMatch, showProgress, setColumnWidths,
            displayRowCount: () => (L ? displayRows() : 0),
            colCount: () => (L ? L.measure.cols : 0),
            dataExtent: () => (L ? { rows: L.measure.dataRows, cols: L.measure.dataCols } : { rows: 0, cols: 0 }),
            isViewActive: () => Boolean(view.rows),
            scrollToRow: (d) => reveal(d, S.activeCol),
        };
    }

    return { createGrid, sheetSource, tableSource, parseMerge, ROW_H, COL_W, HDR_H, SYNC_VIEW_ROWS };
});
