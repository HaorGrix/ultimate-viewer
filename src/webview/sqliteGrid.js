/* SQLite viewer: the data grid. Draws only the rows in view (fixed row height, a spacer for the rest), so ten thousand
 * result rows cost a few dozen elements. ARIA grid with a roving tab stop: arrows, Home, End, PageUp, PageDown,
 * Enter opens a cell, Space or Enter on a header sorts, Ctrl+C copies the cell, Ctrl+Shift+C copies the row.
 * Cell text is always set with textContent, never as HTML. Loaded as a classic script (window.UVSqliteGrid). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVSqliteGrid = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const ROW_HEIGHT = 28;
    const BUFFER_ROWS = 8;
    const ROW_NUMBER_WIDTH = 72;
    const FALLBACK_VIEW_HEIGHT = 600;

    /** Pixel width of a column from its name: wide enough for the header, never huge. */
    function columnWidth(name) {
        return Math.min(280, Math.max(120, String(name).length * 9 + 64));
    }

    /** The first and last row index to draw for a scroll position. Both are -1 for an empty grid. */
    function visibleRange(scrollTop, viewHeight, rowCount, rowHeight, buffer) {
        if (rowCount <= 0) return { first: -1, last: -1 };
        const first = Math.max(0, Math.floor(scrollTop / rowHeight) - buffer);
        const last = Math.min(rowCount - 1, Math.floor((scrollTop + viewHeight) / rowHeight) + buffer);
        return { first, last };
    }

    /**
     * @param {Document} doc
     * @param {{ label: string, t: (key: string, vars?: object) => string, display: (cell: any) => string,
     *   onSort?: (column: number) => void, onOpen?: (row: number, column: number) => void,
     *   onCopy?: (kind: 'cell'|'row', row: number, column: number) => void }} options
     */
    function createGrid(doc, options) {
        const t = options.t;
        const el = doc.createElement('div');
        el.className = 'sq-grid';
        el.setAttribute('role', 'grid');
        el.setAttribute('aria-label', options.label);
        el.setAttribute('aria-keyshortcuts', 'Control+C Control+Shift+C');
        const head = doc.createElement('div');
        head.className = 'sq-row sq-head';
        head.setAttribute('role', 'row');
        head.setAttribute('aria-rowindex', '1');
        const body = doc.createElement('div');
        body.className = 'sq-body';
        body.setAttribute('role', 'rowgroup');
        el.append(head, body);

        let columns = [];
        let rows = [];
        let widths = [];
        let totalWidth = ROW_NUMBER_WIDTH;
        let startNumber = 1;
        let sort = null;
        let active = { r: -1, c: 0 };
        const cache = new Map();
        let frame = 0;

        const cellEl = (r, c) => (r < 0 ? head.querySelector('[data-c="' + c + '"]') : (cache.get(r) && cache.get(r).querySelector('[data-c="' + c + '"]')));

        function applyTabStops() {
            el.querySelectorAll('[tabindex="0"]').forEach((n) => n.setAttribute('tabindex', '-1'));
            const target = cellEl(active.r, active.c);
            if (target) target.setAttribute('tabindex', '0');
        }

        function buildHeader() {
            head.textContent = '';
            head.style.width = totalWidth + 'px';
            const corner = doc.createElement('div');
            corner.className = 'sq-cell sq-rownum';
            corner.setAttribute('role', 'columnheader');
            corner.setAttribute('aria-colindex', '1');
            corner.textContent = '#';
            corner.style.flex = '0 0 ' + ROW_NUMBER_WIDTH + 'px';
            head.appendChild(corner);
            columns.forEach((name, c) => {
                const th = doc.createElement('div');
                th.className = 'sq-cell sq-th';
                th.setAttribute('role', 'columnheader');
                th.setAttribute('aria-colindex', String(c + 2));
                th.setAttribute('data-c', String(c));
                th.setAttribute('tabindex', '-1');
                th.style.flex = '0 0 ' + widths[c] + 'px';
                th.setAttribute('aria-sort', sort && sort.column === c ? (sort.dir === 'desc' ? 'descending' : 'ascending') : 'none');
                const label = doc.createElement('span');
                label.className = 'sq-th-name';
                label.textContent = name;
                const mark = doc.createElement('span');
                mark.className = 'sq-th-mark';
                mark.setAttribute('aria-hidden', 'true');
                mark.textContent = sort && sort.column === c ? (sort.dir === 'desc' ? '▼' : '▲') : '';
                th.append(label, mark);
                th.title = t('Sort by {name}', { name });
                head.appendChild(th);
            });
        }

        function makeRow(r) {
            const row = doc.createElement('div');
            row.className = 'sq-row';
            row.setAttribute('role', 'row');
            row.setAttribute('aria-rowindex', String(r + 2));
            row.setAttribute('data-r', String(r));
            row.style.top = r * ROW_HEIGHT + 'px';
            row.style.width = totalWidth + 'px';
            const num = doc.createElement('div');
            num.className = 'sq-cell sq-rownum';
            num.setAttribute('role', 'rowheader');
            num.setAttribute('aria-colindex', '1');
            num.style.flex = '0 0 ' + ROW_NUMBER_WIDTH + 'px';
            num.textContent = String(startNumber + r);
            row.appendChild(num);
            const values = rows[r];
            for (let c = 0; c < columns.length; c++) {
                const cell = doc.createElement('div');
                const value = values[c];
                cell.className = 'sq-cell' + (value === null ? ' sq-null' : typeof value === 'number' ? ' sq-num' : value && typeof value === 'object' && value.t === 'blob' ? ' sq-blob' : '');
                cell.setAttribute('role', 'gridcell');
                cell.setAttribute('aria-colindex', String(c + 2));
                cell.setAttribute('data-c', String(c));
                cell.setAttribute('tabindex', active.r === r && active.c === c ? '0' : '-1');
                cell.style.flex = '0 0 ' + widths[c] + 'px';
                cell.textContent = options.display(value);
                if (active.r === r && active.c === c) cell.classList.add('sq-active');
                row.appendChild(cell);
            }
            return row;
        }

        function render() {
            frame = 0;
            const viewHeight = el.clientHeight || FALLBACK_VIEW_HEIGHT;
            const { first, last } = visibleRange(el.scrollTop, viewHeight, rows.length, ROW_HEIGHT, BUFFER_ROWS);
            for (const [r, node] of cache) {
                if (r < first || r > last) {
                    node.remove();
                    cache.delete(r);
                }
            }
            for (let r = first; r >= 0 && r <= last; r++) {
                if (cache.has(r)) continue;
                const node = makeRow(r);
                let next = null;
                for (let j = r + 1; j <= last && !next; j++) next = cache.get(j) || null;
                body.insertBefore(node, next);
                cache.set(r, node);
            }
        }

        const schedule = () => {
            if (!frame) frame = (doc.defaultView && doc.defaultView.requestAnimationFrame ? doc.defaultView.requestAnimationFrame(render) : setTimeout(render, 16));
        };

        function mark(r, c) {
            const previous = el.querySelector('.sq-active');
            if (previous) previous.classList.remove('sq-active');
            active = { r, c };
            const target = cellEl(r, c);
            if (target) target.classList.add('sq-active');
            applyTabStops();
            return target;
        }

        /** Makes a cell the active one, scrolls it into view and moves focus to it. */
        function focusCell(r, c) {
            const row = Math.max(-1, Math.min(rows.length - 1, r));
            const column = Math.max(0, Math.min(columns.length - 1, c));
            if (columns.length === 0) return;
            if (row >= 0) {
                const top = row * ROW_HEIGHT;
                const viewHeight = el.clientHeight || FALLBACK_VIEW_HEIGHT;
                if (top < el.scrollTop) el.scrollTop = top;
                else if (top + ROW_HEIGHT > el.scrollTop + viewHeight - ROW_HEIGHT) el.scrollTop = top + ROW_HEIGHT - viewHeight + ROW_HEIGHT;
                render();
            }
            const target = mark(row, column);
            if (target) target.focus();
        }

        function onKeyDown(event) {
            const target = event.target.closest && event.target.closest('[data-c]');
            if (!target) return;
            const c = Number(target.getAttribute('data-c'));
            const rowEl = target.closest('[data-r]');
            const r = rowEl ? Number(rowEl.getAttribute('data-r')) : -1;
            const page = Math.max(1, Math.floor((el.clientHeight || FALLBACK_VIEW_HEIGHT) / ROW_HEIGHT) - 1);
            const key = event.key;
            const move = (nr, nc) => { event.preventDefault(); focusCell(nr, nc); };
            if (key === 'ArrowDown') move(r + 1, c);
            else if (key === 'ArrowUp') move(r - 1, c);
            else if (key === 'ArrowRight') move(r, c + 1);
            else if (key === 'ArrowLeft') move(r, c - 1);
            else if (key === 'PageDown') move(r + page, c);
            else if (key === 'PageUp') move(Math.max(0, r - page), c);
            else if (key === 'Home') move(event.ctrlKey || event.metaKey ? 0 : r, 0);
            else if (key === 'End') move(event.ctrlKey || event.metaKey ? rows.length - 1 : r, columns.length - 1);
            else if (key === 'Enter' || key === ' ') {
                event.preventDefault();
                if (r < 0) { if (options.onSort) options.onSort(c); } else if (options.onOpen) options.onOpen(r, c);
            } else if ((event.ctrlKey || event.metaKey) && (key === 'c' || key === 'C') && r >= 0 && options.onCopy) {
                event.preventDefault();
                options.onCopy(event.shiftKey ? 'row' : 'cell', r, c);
            }
        }

        function onClick(event) {
            const target = event.target.closest && event.target.closest('[data-c]');
            if (!target) return;
            const c = Number(target.getAttribute('data-c'));
            const rowEl = target.closest('[data-r]');
            const r = rowEl ? Number(rowEl.getAttribute('data-r')) : -1;
            mark(r, c);
            target.focus();
            if (r < 0) { if (options.onSort) options.onSort(c); } else if (options.onOpen) options.onOpen(r, c);
        }

        el.addEventListener('keydown', onKeyDown);
        el.addEventListener('click', onClick);
        el.addEventListener('scroll', schedule, { passive: true });
        // The grid is built while its pane is hidden (zero height), so it draws again when it is given a size.
        const ResizeObserverClass = doc.defaultView && doc.defaultView.ResizeObserver;
        const observer = ResizeObserverClass ? new ResizeObserverClass(schedule) : null;
        if (observer) observer.observe(el);

        /**
         * Replaces the content. `startNumber` is the number shown for the first row (page offset + 1);
         * `totalRows` is the full row count for aria-rowcount, or -1 when unknown.
         */
        function setData(data) {
            columns = data.columns;
            rows = data.rows;
            sort = data.sort || null;
            startNumber = data.startNumber || 1;
            widths = columns.map(columnWidth);
            totalWidth = ROW_NUMBER_WIDTH + widths.reduce((a, b) => a + b, 0);
            cache.clear();
            body.textContent = '';
            body.style.height = rows.length * ROW_HEIGHT + 'px';
            body.style.width = totalWidth + 'px';
            el.setAttribute('aria-rowcount', String(data.totalRows === undefined ? rows.length + 1 : data.totalRows < 0 ? -1 : data.totalRows + 1));
            el.setAttribute('aria-colcount', String(columns.length + 1));
            active = { r: rows.length ? 0 : -1, c: 0 };
            el.scrollTop = 0;
            buildHeader();
            render();
            applyTabStops();
        }

        /** Updates aria-rowcount once the full row count is known (it is not when the page is first drawn). */
        function setTotalRows(total) {
            el.setAttribute('aria-rowcount', String(total + 1));
        }

        function focus() {
            if (columns.length) focusCell(active.r, active.c);
        }

        return {
            el, setData, setTotalRows, focus, focusCell, refresh: schedule,
            getRow: (r) => rows[r],
            getCell: (r, c) => (rows[r] ? rows[r][c] : undefined),
            getColumns: () => columns.slice(),
            getRowCount: () => rows.length,
            getActive: () => ({ r: active.r, c: active.c }),
            destroy() {
                el.removeEventListener('keydown', onKeyDown);
                el.removeEventListener('click', onClick);
                el.removeEventListener('scroll', schedule);
                if (observer) observer.disconnect();
                cache.clear();
                el.remove();
            },
        };
    }

    return { createGrid, columnWidth, visibleRange, ROW_HEIGHT, BUFFER_ROWS };
});
