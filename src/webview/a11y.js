/* Accessibility layer: names for icon buttons, landmark roles, live regions and spreadsheet grid semantics.
 * Loaded as a classic script (window.UVA11y) and in Node tests via module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVA11y = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** Gives every button without visible text an accessible name taken from its title. */
    function nameButtons(rootEl) {
        rootEl.querySelectorAll('button, input, select').forEach((el) => {
            if (el.hasAttribute('aria-label') || el.hasAttribute('aria-labelledby')) return;
            const title = el.getAttribute('title');
            const hasText = el.tagName === 'BUTTON' && (el.textContent || '').trim().length > 1;
            if (title && !hasText) el.setAttribute('aria-label', title);
        });
    }

    function applyLandmarks(rootEl) {
        const set = (selector, attrs) => {
            const el = rootEl.querySelector(selector);
            if (el) for (const [k, v] of Object.entries(attrs)) if (!el.hasAttribute(k)) el.setAttribute(k, v);
        };
        set('#viewer-header', { role: 'banner' });
        set('#viewer-body', { role: 'main' });
        set('#toolbar-actions', { role: 'toolbar', 'aria-label': 'Document toolbar' });
        set('#spreadsheet-toolbar', { role: 'toolbar', 'aria-label': 'Spreadsheet toolbar' });
        set('#docx-toolbar', { role: 'toolbar', 'aria-label': 'Document toolbar' });
        set('#markdown-toolbar', { role: 'toolbar', 'aria-label': 'Markdown toolbar' });
        set('#spreadsheet-viewer', { role: 'region', 'aria-label': 'Spreadsheet' });
        set('#sheet-tabs', { role: 'tablist', 'aria-label': 'Sheets' });
        set('#spreadsheet-status-stats', { role: 'status', 'aria-live': 'polite', 'aria-label': 'Selection summary' });
        set('#sheet-search-results', { role: 'status', 'aria-live': 'polite' });
        set('#loader', { role: 'status', 'aria-live': 'polite' });
        set('#error-pane', { role: 'alert' });
        set('#zip-tree', { 'aria-label': 'Archive Contents' });
        set('#image-preview', { alt: 'Image preview' });
        rootEl.querySelectorAll('.toolbar-separator').forEach((el) => el.setAttribute('role', 'separator'));
        rootEl.querySelectorAll('.tb-toggle').forEach((el) => {
            if (!el.hasAttribute('aria-pressed')) el.setAttribute('aria-pressed', 'false');
        });
    }

    /** Applies grid semantics to the rendered spreadsheet table. Safe to call after every re-render. */
    function applyGridRoles(table) {
        if (!table || !table.rows) return;
        table.setAttribute('role', 'grid');
        const rows = Array.from(table.rows);
        rows.forEach((row, r) => {
            row.setAttribute('role', 'row');
            row.setAttribute('aria-rowindex', String(r + 1));
            Array.from(row.cells).forEach((cell, c) => {
                const isHeader = cell.tagName === 'TH' || cell.classList.contains('row-num-col');
                cell.setAttribute('role', isHeader ? (r === 0 ? 'columnheader' : 'rowheader') : 'gridcell');
                cell.setAttribute('aria-colindex', String(c + 1));
                if (!isHeader) {
                    cell.setAttribute('aria-selected', cell.classList.contains('selected-cell') || cell.classList.contains('range-selected') ? 'true' : 'false');
                }
            });
        });
        table.setAttribute('aria-rowcount', String(rows.length));
    }

    /** Re-applies grid roles whenever the table content or selection classes change. */
    function observeGrid(table) {
        if (!table || !table.rows || table.dataset.a11yObserved) return null;
        table.dataset.a11yObserved = '1';
        let scheduled = false;
        const run = () => { scheduled = false; applyGridRoles(table); };
        const observer = new MutationObserver(() => {
            if (!scheduled) { scheduled = true; Promise.resolve().then(run); }
        });
        observer.observe(table, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
        applyGridRoles(table);
        return observer;
    }

    function apply(rootEl) {
        applyLandmarks(rootEl);
        nameButtons(rootEl);
        observeGrid(rootEl.querySelector('#spreadsheet-table'));
    }

    return { apply, nameButtons, applyLandmarks, applyGridRoles, observeGrid };
});
