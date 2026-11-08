/* Windowing maths for the spreadsheet grid, with no DOM: axes with fixed or per-item sizes (prefix sums), the
 * scaled scroll that keeps a sheet of any height reachable under the browser's element-height cap, the visible
 * range, hit testing and the merged cells that touch a window.
 *
 * Items are numbered from 1 (rows and columns, as in a spreadsheet). Positions are in pixels from the start of
 * the axis, so item `i` spans [offset(i), offset(i + 1)).
 *
 * Loaded as a classic script (window.UVSheetWindow) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVSheetWindow = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /**
     * The tallest scroll area the grid asks for. Chromium stops at about 33.5 million pixels and Firefox at about
     * 17.9 million, so the grid stays below both and maps the scrollbar onto the real position (see createScroller).
     */
    const MAX_PHYSICAL_PX = 16000000;

    /**
     * A row or column axis. `size` is the default size of an item and `overrides` ({ [item]: px }) holds the items
     * the file sizes itself. With no overrides every lookup is arithmetic and uses no memory; with overrides a
     * prefix-sum array makes `offset` O(1) and `indexAt` a binary search.
     * @param {{ count: number, size: number, overrides?: Record<number, number> }} options
     */
    function createAxis(options) {
        const count = Math.max(0, Math.floor(options.count));
        const size = options.size;
        let overrides = Object.assign({}, options.overrides || {});
        let prefix = null;

        function rebuild() {
            const keys = Object.keys(overrides);
            if (keys.length === 0) { prefix = null; return; }
            prefix = new Float64Array(count + 1);
            let sum = 0;
            for (let i = 1; i <= count; i++) {
                prefix[i - 1] = sum;
                const own = overrides[i];
                sum += own === undefined ? size : own;
            }
            prefix[count] = sum;
        }
        rebuild();

        const clampItem = (i) => (i < 1 ? 1 : i > count + 1 ? count + 1 : i);

        /** Start of item `i` (item count + 1 gives the total). */
        function offset(i) {
            const k = clampItem(i);
            return prefix ? prefix[k - 1] : (k - 1) * size;
        }

        function sizeOf(i) {
            if (i < 1 || i > count) return 0;
            const own = overrides[i];
            return own === undefined ? size : own;
        }

        /** The item that contains `pos`, clamped to the first and last item. 0 when the axis is empty. */
        function indexAt(pos) {
            if (count === 0) return 0;
            if (pos <= 0) return 1;
            if (!prefix) return Math.min(count, Math.floor(pos / size) + 1);
            let lo = 0;
            let hi = count - 1;
            while (lo < hi) {
                const mid = (lo + hi + 1) >> 1;
                if (prefix[mid] <= pos) lo = mid; else hi = mid - 1;
            }
            return lo + 1;
        }

        function setSize(i, px) {
            if (i < 1 || i > count) return;
            overrides[i] = px;
            rebuild();
        }

        return { count, size, offset, sizeOf, indexAt, setSize, total: () => offset(count + 1), overrides: () => Object.assign({}, overrides) };
    }

    /**
     * Maps between the browser's scroll position (physical) and the position in the sheet (virtual). A sheet that
     * fits is mapped one to one. A taller one gets a scroll area of `maxPhysical` pixels and the scrollbar is
     * stretched across the whole sheet, so the last row can always be reached.
     * @param {number} total height (or width) of the sheet content in pixels
     * @param {number} viewport height (or width) of the visible window in pixels
     */
    function createScroller(total, viewport, maxPhysical) {
        const cap = maxPhysical === undefined ? MAX_PHYSICAL_PX : maxPhysical;
        const physicalTotal = Math.min(total, cap);
        const maxVirtual = Math.max(0, total - viewport);
        const maxPhysicalScroll = Math.max(0, physicalTotal - viewport);
        const scaled = maxVirtual > maxPhysicalScroll;
        const clamp = (v, max) => (v < 0 ? 0 : v > max ? max : v);
        return {
            scaled,
            maxVirtual,
            maxPhysical: maxPhysicalScroll,
            toVirtual(physical) {
                if (maxPhysicalScroll === 0) return 0;
                const p = clamp(physical, maxPhysicalScroll);
                return scaled ? (p / maxPhysicalScroll) * maxVirtual : p;
            },
            toPhysical(virtual) {
                if (maxVirtual === 0) return 0;
                const v = clamp(virtual, maxVirtual);
                return scaled ? (v / maxVirtual) * maxPhysicalScroll : v;
            },
        };
    }

    /**
     * The items that touch the window [start, start + size) plus `overscan` extra items on each side.
     * @returns {{ first: number, last: number }} first > last when the axis is empty
     */
    function visibleRange(axis, start, size, overscan) {
        if (axis.count === 0) return { first: 1, last: 0 };
        const extra = overscan || 0;
        const first = Math.max(1, axis.indexAt(start) - extra);
        const last = Math.min(axis.count, axis.indexAt(Math.max(start, start + size - 1)) + extra);
        return { first, last };
    }

    /** The cell under a point given in sheet coordinates (x from the first column, y from the first row). */
    function hitTest(rowAxis, colAxis, x, y) {
        return { row: rowAxis.indexAt(y), col: colAxis.indexAt(x) };
    }

    /**
     * The scroll position that brings item `index` fully into the window with the least movement, or the
     * current position when it is already visible.
     */
    function revealOffset(axis, index, scroll, viewport) {
        const start = axis.offset(index);
        const end = axis.offset(index + 1);
        if (start < scroll) return start;
        if (end > scroll + viewport) return Math.max(0, end - viewport);
        return scroll;
    }

    /**
     * Merged ranges that touch a window of rows and columns. A merge whose first cell is outside the window
     * is still returned, so it can be drawn from its real position and clipped by the window edge.
     * @param {{ r1: number, c1: number, r2: number, c2: number }[]} merges
     * @returns {{ r1: number, c1: number, r2: number, c2: number }[]}
     */
    function mergesInWindow(merges, rows, cols) {
        const out = [];
        for (const m of merges) {
            if (m.r2 >= rows.first && m.r1 <= rows.last && m.c2 >= cols.first && m.c1 <= cols.last) out.push(m);
        }
        return out;
    }

    /** The merge that covers a cell, or null. */
    function mergeAt(merges, row, col) {
        for (const m of merges) if (row >= m.r1 && row <= m.r2 && col >= m.c1 && col <= m.c2) return m;
        return null;
    }

    return { MAX_PHYSICAL_PX, createAxis, createScroller, visibleRange, hitTest, revealOffset, mergesInWindow, mergeAt };
});
