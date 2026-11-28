/* Makes the tables of text documents fit the window and stay readable, so none needs a scrollbar and no word is broken
 * without need. It watches the whole viewer page, so every format that draws a table inside a page of text (Markdown,
 * Word, e-books, notebooks and the rest) gets the same behaviour. Data grids, hex dumps and slides are left alone.
 * Loaded in the webview as a classic script (window.UVTableFit) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.UVTableFit = factory();
        if (root.document) root.UVTableFit.start(root.document, root);
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** Text sizes tried, as a share of the normal size: first with whole words, then with the long words allowed to break. */
    const DENSE_SCALES = [1, 0.9, 0.8, 0.72, 0.65];
    const CRUSH_SCALES = [0.8, 0.72, 0.65, 0.58];
    /** Tables that are data grids, hex dumps or slides: they scroll or scale on their own and must keep their layout. */
    const SKIP = '.dv-table, .sq-table, .dp-table, #hex-inspector-table, .uv-slide, [id^="pptx"], .pptx-slide, [data-uv-table-fit="off"]';
    const CLASSES = ['uv-table-dense', 'uv-table-crush'];
    /** A table with more rows than this is a data dump, not a table in a text: it is left as it is, because laying it out again for every change costs seconds. */
    const MAX_ROWS = 1500;
    /** A table with more rows than this is measured on a sample of its rows, so a long table costs about as much as a short one. */
    const SAMPLE_ROWS = 120;
    /** Extra pixels every column gets, because borders and rounding do not shrink with the text. */
    const SLACK = 2;

    /** The width a table can use: the content width of the element that holds it. */
    function roomOf(win, table) {
        const parent = table.parentElement;
        const style = win.getComputedStyle(parent);
        return parent.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    }

    function overflows(table, room) {
        return table.scrollWidth > table.clientWidth + 1 || table.getBoundingClientRect().width > room + 1;
    }

    /** True when some word of four or more letters is drawn across two lines. */
    function breaksWords(doc, win, table) {
        let checked = 0;
        for (const cell of table.querySelectorAll('td, th')) {
            const walker = doc.createTreeWalker(cell, win.NodeFilter.SHOW_TEXT);
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
                for (const word of node.data.matchAll(/[A-Za-z]{4,}/g)) {
                    if (++checked > 400) return false;
                    const range = doc.createRange();
                    range.setStart(node, word.index);
                    range.setEnd(node, word.index + word[0].length);
                    if (new Set(Array.from(range.getClientRects(), (rect) => Math.round(rect.top))).size > 1) return true;
                }
            }
        }
        return false;
    }

    /**
     * For each column of a plain table: the longest word and a typical word (both in px, with every word on one line)
     * and the amount of text. Null for a table with merged cells.
     */
    function measureColumns(doc, win, table) {
        const rows = Array.from(table.rows);
        const count = rows.length ? rows[0].cells.length : 0;
        if (!count || table.querySelector('[colspan], [rowspan]') || rows.some((row) => row.cells.length !== count)) return null;
        const words = Array.from({ length: count }, () => []);
        const heading = new Array(count).fill(0);
        const text = new Array(count).fill(1);
        // The first rows, then rows spread evenly through the rest.
        const sampled = rows.length > SAMPLE_ROWS;
        const measured = sampled
            ? rows.map((row, index) => [row, index]).filter(([, index]) => index < 40 || (index - 40) % Math.ceil((rows.length - 40) / (SAMPLE_ROWS - 40)) === 0)
            : rows.map((row, index) => [row, index]);
        table.style.whiteSpace = 'nowrap';
        measured.forEach(([row, rowIndex]) => {
            Array.from(row.cells).forEach((cell, index) => {
                text[index] += cell.textContent.trim().length;
                const walker = doc.createTreeWalker(cell, win.NodeFilter.SHOW_TEXT);
                for (let node = walker.nextNode(); node; node = walker.nextNode()) {
                    // Text inside inline code or bold has its own side padding, which a word's own box does not include.
                    const owner = win.getComputedStyle(node.parentElement);
                    const inset = node.parentElement === cell ? 0 : parseFloat(owner.paddingLeft) + parseFloat(owner.paddingRight);
                    for (const word of node.data.matchAll(/[^\s-]+-?/g)) {
                        const range = doc.createRange();
                        range.setStart(node, word.index);
                        range.setEnd(node, word.index + word[0].length);
                        const width = range.getBoundingClientRect().width + inset;
                        words[index].push(width);
                        if (rowIndex === 0) heading[index] = Math.max(heading[index], width);
                    }
                }
            });
        });
        table.style.whiteSpace = '';
        const sorted = words.map((list) => list.sort((p, q) => p - q));
        return {
            longest: sorted.map((list) => list[list.length - 1] || 0),
            // A typical word, but never narrower than the longest word of the heading, which is the label of the column.
            typical: sorted.map((list, index) => Math.max(list[Math.floor(0.85 * (list.length - 1))] || 0, heading[index])),
            heading,
            text,
            sampled,
        };
    }

    /**
     * Chooses the text size and the column widths. Each column gets at least its longest word and the rest of the
     * width is shared by the amount of text. If whole words cannot fit even at the smallest size, the columns that
     * gain most from it are allowed to break their rare long words, but stay as wide as their typical words, so only
     * those long words wrap inside themselves. All widths are measured at the normal size and scaled together.
     */
    function planColumns(measured, pad, fontPx, room, scales) {
        const count = measured.longest.length;
        const share = measured.text.reduce((sum, amount) => sum + amount, 0);
        const result = (scale, min, broken) => {
            const extra = Math.max(0, room - min.reduce((sum, width) => sum + width, 0));
            const raw = min.map((width, index) => width + extra * measured.text[index] / share);
            const sum = raw.reduce((total, width) => total + width, 0);
            return { scale, broken, widths: raw.map((width) => width / sum * 100) };
        };
        for (const [list, mayBreak] of [[scales.dense, false], [scales.crush, true]]) {
            for (const scale of list) {
                const min = measured.longest.map((word) => (word + pad) * scale + SLACK);
                const typical = measured.typical.map((word) => (word + pad) * scale + SLACK);
                const broken = new Set();
                let total = min.reduce((sum, width) => sum + width, 0);
                while (mayBreak && total > room && broken.size < count) {
                    let best = -1;
                    min.forEach((width, index) => { if (!broken.has(index) && (best < 0 || width - typical[index] > min[best] - typical[best])) best = index; });
                    broken.add(best);
                    total -= min[best] - typical[best];
                    min[best] = typical[best];
                }
                if (total <= room) return result(scale, min, broken);
                if (mayBreak && scale === list[list.length - 1]) {
                    // Not even typical words fit: the columns share the width in proportion, but none goes below its own heading word.
                    const floors = measured.heading.map((heading) => (Math.max(heading, 1.8 * fontPx) + pad) * scale + SLACK);
                    const floorSum = floors.reduce((sum, width) => sum + width, 0);
                    const wish = min.map((width, index) => Math.max(0, width * room / total - floors[index]));
                    const wishSum = wish.reduce((sum, width) => sum + width, 0);
                    const spare = Math.max(0, room - floorSum);
                    const widths = floors.map((floor, index) => floor + (wishSum > 0 ? spare * wish[index] / wishSum : spare / count));
                    const whole = widths.reduce((sum, width) => sum + width, 0);
                    return { scale, broken: new Set(min.keys()), widths: widths.map((width) => width / whole * 100) };
                }
            }
        }
        return null;
    }

    function reset(table) {
        table.classList.remove(...CLASSES);
        table.style.removeProperty('--uv-dense');
        table.style.removeProperty('table-layout');
        table.querySelectorAll('.uv-cell-break').forEach((cell) => cell.classList.remove('uv-cell-break'));
        if (table.rows.length) Array.from(table.rows[0].cells).forEach((cell) => cell.style.removeProperty('width'));
        // A table with its own column elements (Word) keeps their original widths for the next time.
        table.querySelectorAll(':scope > colgroup > col[data-uv-width]').forEach((col) => {
            col.style.width = col.getAttribute('data-uv-width');
            col.removeAttribute('data-uv-width');
        });
    }

    /** True when the table's text gets smaller as the table's own size does; text with a fixed font size of its own does not. */
    function respondsToScale(doc, win, table) {
        const walker = doc.createTreeWalker(table, win.NodeFilter.SHOW_TEXT, { acceptNode: (node) => (node.data.trim() ? win.NodeFilter.FILTER_ACCEPT : win.NodeFilter.FILTER_REJECT) });
        const node = walker.nextNode();
        if (!node) return false;
        const size = () => parseFloat(win.getComputedStyle(node.parentElement).fontSize);
        const normal = size();
        table.style.setProperty('--uv-dense', '0.5');
        const small = size();
        table.style.setProperty('--uv-dense', '1');
        return small < normal * 0.9;
    }

    /** True when an earlier pass changed the table's layout. A fitted table always carries the dense class. */
    function isFitted(table) {
        return table.classList.contains('uv-table-dense');
    }

    /** The room the table can use when it needs fitting (it overflows or breaks a word), and 0 when it is fine as it is. Reads only: it changes nothing. */
    function roomIfNeeded(doc, win, table) {
        if (table.rows.length > MAX_ROWS || !table.rows.length) return 0;
        const room = roomOf(win, table);
        if (room <= 0) return 0;
        return !overflows(table, room) && !breaksWords(doc, win, table) ? 0 : room;
    }

    /** Fits one table to the room its container has, or leaves it as it is when it already fits and keeps its words whole. */
    function fitTable(doc, win, table) {
        if (table.rows.length > MAX_ROWS) return;
        if (isFitted(table)) reset(table);
        const room = roomIfNeeded(doc, win, table);
        if (room > 0) applyFit(doc, win, table, room);
    }

    /** Applies the text size and column widths that make a table fit `room`. */
    function applyFit(doc, win, table, room) {
        table.classList.add('uv-table-dense');
        table.style.setProperty('--uv-dense', '1');
        // Text that has its own font size (Word documents) is not scaled; only the columns are reflowed.
        const scalable = respondsToScale(doc, win, table);
        const scales = { dense: scalable ? DENSE_SCALES : [1], crush: scalable ? CRUSH_SCALES : [1] };
        const measured = measureColumns(doc, win, table);
        let plan = null;
        if (measured) {
            const first = win.getComputedStyle(table.rows[0].cells[0]);
            const tableStyle = win.getComputedStyle(table);
            // With separate borders the gaps between the cells use up width too.
            const gap = tableStyle.borderCollapse === 'separate' ? parseFloat(tableStyle.borderSpacing) || 0 : 0;
            const usable = room - (measured.longest.length + 1) * gap;
            const pad = parseFloat(first.paddingLeft) + parseFloat(first.paddingRight) + parseFloat(first.borderLeftWidth) + parseFloat(first.borderRightWidth);
            plan = planColumns(measured, pad, parseFloat(tableStyle.fontSize), usable, scales);
            if (plan) plan.widths = plan.widths.map((width) => width * usable / room);
        }
        if (!plan) {
            // A table with merged cells: smaller text, then breaking inside words.
            if (!scales.dense.concat(scales.crush).some((scale) => { table.style.setProperty('--uv-dense', String(scale)); return !overflows(table, room); })) {
                table.classList.add('uv-table-crush');
            }
            return;
        }
        table.style.setProperty('--uv-dense', String(plan.scale));
        table.style.setProperty('table-layout', 'fixed');
        Array.from(table.rows[0].cells).forEach((cell, index) => { cell.style.setProperty('width', plan.widths[index] + '%'); });
        const cols = Array.from(table.querySelectorAll(':scope > colgroup > col'));
        if (cols.length === plan.widths.length) {
            cols.forEach((col, index) => {
                col.setAttribute('data-uv-width', col.style.width);
                col.style.setProperty('width', plan.widths[index] + '%');
            });
        }
        // A row that was not measured may hold a longer word than any that was, so every cell may wrap inside a word.
        if (measured && measured.sampled) table.classList.add('uv-table-crush');
        else {
            for (const row of table.rows) {
                Array.from(row.cells).forEach((cell, index) => { if (plan.broken.has(index)) cell.classList.add('uv-cell-break'); });
            }
        }
    }

    /** Every table of the page that a text document drew: not nested in another table, not a data grid or a slide. */
    function textTables(page) {
        return Array.from(page.querySelectorAll('table')).filter((table) => !table.closest(SKIP) && !table.parentElement.closest('td, th'));
    }

    /**
     * Watches `page` (the viewer's content area): tables are fitted when they appear and again whenever the page
     * changes size, so a wider window gives a table its normal size back.
     */
    function watch(doc, win, page) {
        let frame = 0;
        let everything = true;
        let width = -1;
        // Tables already fitted for the current width. Only tables that are new, or whose content changed, are looked at again.
        let seen = new WeakSet();
        const fitAll = () => {
            frame = 0;
            if (everything) seen = new WeakSet();
            everything = false;
            // Three passes, so the browser lays the page out once for all the reads instead of once per table: undo earlier fits,
            // then find the tables that need one (reads only), then fit those.
            const tables = textTables(page).filter((table) => table.rows.length <= MAX_ROWS && !seen.has(table));
            for (const table of tables) if (isFitted(table)) reset(table);
            const needing = [];
            for (const table of tables) {
                seen.add(table);
                const room = roomIfNeeded(doc, win, table);
                if (room > 0) needing.push([table, room]);
            }
            for (const [table, room] of needing) applyFit(doc, win, table, room);
        };
        const schedule = (all) => {
            if (all) everything = true;
            if (!frame) frame = win.requestAnimationFrame(fitAll);
        };
        const mutations = typeof win.MutationObserver === 'function'
            ? new win.MutationObserver((records) => {
                for (const record of records) {
                    const node = record.target.nodeType === 1 ? record.target : record.target.parentElement;
                    const table = node && node.closest ? node.closest('table') : null;
                    if (table) seen.delete(table);
                }
                schedule(false);
            })
            : null;
        if (mutations) mutations.observe(page, { childList: true, subtree: true, characterData: true });
        // A change of height (the tables themselves make the page longer or shorter) is not a reason to measure again; a change of width is.
        const sizes = typeof win.ResizeObserver === 'function'
            ? new win.ResizeObserver((entries) => {
                const next = entries.length ? entries[entries.length - 1].contentRect.width : page.clientWidth;
                if (Math.abs(next - width) < 1) return;
                width = next;
                schedule(true);
            })
            : null;
        if (sizes) sizes.observe(page);
        schedule(true);
        return {
            refresh() { everything = true; fitAll(); },
            stop() {
                if (frame) win.cancelAnimationFrame(frame);
                if (mutations) mutations.disconnect();
                if (sizes) sizes.disconnect();
            },
        };
    }

    /** Starts watching the viewer page once the document has it. */
    function start(doc, win) {
        const begin = () => {
            const page = doc.getElementById('viewer-body') || doc.body;
            if (page) win.UVTableFit.watcher = watch(doc, win, page);
        };
        if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', begin); else begin();
    }

    return { fitTable, watch, start, planColumns, measureColumns };
});
