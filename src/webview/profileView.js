/* Draws a data profile (see dataProfile.js) as an accessible table: a caption that says how much of the file was
 * read, one row per column. Used by the data viewer and the spreadsheet viewer. Text only: no value is ever put into
 * the page as HTML.
 * Loaded as a classic script (window.UVProfileView) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVProfileView = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const fmt = (n) => Number(n).toLocaleString('en-US');

    /** "12 (3.5%)" for a share of the rows, or just the count when there are no rows. */
    function share(part, whole) {
        if (!whole) return fmt(part);
        const percent = (part / whole) * 100;
        return fmt(part) + ' (' + (percent >= 10 || percent === 0 ? Math.round(percent) : Math.round(percent * 10) / 10) + '%)';
    }

    /**
     * The text of each cell of a column row, in column order: name, type, values, missing, distinct, min, max.
     * @param {object} column one entry of the profile's columns
     * @param {(key: string, vars?: object) => string} t
     */
    function rowCells(column, t) {
        let distinct = '-';
        if (column.distinct !== null) distinct = (column.distinctExact ? '' : '>= ') + fmt(column.distinct);
        return [
            column.name,
            t(column.type),
            fmt(column.nonNull),
            share(column.nulls, column.count),
            distinct,
            column.min === null ? '-' : column.min,
            column.max === null ? '-' : column.max,
        ];
    }

    /** The sentence under the table title: how many rows the numbers come from. */
    function describe(profile, t) {
        const base = t('Based on {rows} row(s).', { rows: fmt(profile.rows) });
        return profile.truncated ? base + ' ' + t('The file has more rows; only the first ones were read.') : base;
    }

    /**
     * Builds the profile table into `host`, replacing what it held.
     * @param {Document} doc
     * @param {Element} host
     * @param {object} profile result of createProfiler().result()
     * @param {(key: string, vars?: object) => string} t
     */
    function render(doc, host, profile, t) {
        host.textContent = '';
        const note = doc.createElement('p');
        note.className = 'dp-note';
        note.textContent = describe(profile, t);
        const table = doc.createElement('table');
        table.className = 'dp-table';
        const caption = doc.createElement('caption');
        caption.textContent = t('Data profile');
        table.append(caption);
        const head = doc.createElement('tr');
        ['Column', 'Type', 'Values', 'Missing', 'Distinct', 'Smallest', 'Largest'].forEach((label) => {
            const th = doc.createElement('th');
            th.scope = 'col';
            th.textContent = t(label);
            head.append(th);
        });
        const thead = doc.createElement('thead');
        thead.append(head);
        const tbody = doc.createElement('tbody');
        profile.columns.forEach((column) => {
            const tr = doc.createElement('tr');
            rowCells(column, t).forEach((text, i) => {
                const cell = doc.createElement(i === 0 ? 'th' : 'td');
                if (i === 0) cell.scope = 'row';
                cell.textContent = text;
                tr.append(cell);
            });
            tbody.append(tr);
        });
        table.append(thead, tbody);
        host.append(note, table);
        return table;
    }

    return { render, rowCells, describe, share };
});
