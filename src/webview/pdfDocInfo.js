/* Document properties for the PDF viewer: title, author, producer, dates, page size and the file's flags.
 * The text comes from the file, so it is shown as plain text only, with control characters removed and a length cap.
 * The producer, creator and dates help a reader judge where a suspicious file came from.
 * Classic script (window.UVPdfDocInfo); the formatting functions are pure and tested in Node. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(root);
    else root.UVPdfDocInfo = factory(root);
})(typeof self !== 'undefined' ? self : this, function (root) {
    'use strict';

    const MAX_TEXT = 500;
    const MM_PER_POINT = 25.4 / 72;
    /** Common paper sizes in millimetres, narrow side first. */
    const PAPER = [
        ['A3', 297, 420], ['A4', 210, 297], ['A5', 148, 210], ['A6', 105, 148],
        ['Letter', 215.9, 279.4], ['Legal', 215.9, 355.6], ['Tabloid', 279.4, 431.8],
    ];

    /** Text from the file made safe to show: no control characters, no bidirectional controls, at most 500 characters. */
    function cleanText(value) {
        // eslint-disable-next-line no-control-regex
        const text = String(value === undefined || value === null ? '' : value).replace(/[\u0000-\u001f\u007f-\u009f‎‏‪-‮⁦-⁩]/g, ' ').replace(/\s+/g, ' ').trim();
        return text.length > MAX_TEXT ? text.slice(0, MAX_TEXT) + '...' : text;
    }

    /** Reads a PDF date such as D:20240102030405+05'30' into an ISO string (UTC), or null when it is not a date. */
    function parsePdfDate(value) {
        const match = /^D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?(?:(Z)|([+-])(\d{2})(?:'?(\d{2})'?)?)?/.exec(String(value || '').trim());
        if (!match) return null;
        const part = (i, fallback) => (match[i] === undefined ? fallback : Number(match[i]));
        const year = Number(match[1]);
        const month = part(2, 1);
        const day = part(3, 1);
        const hour = part(4, 0);
        const minute = part(5, 0);
        const second = part(6, 0);
        if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) return null;
        let millis = Date.UTC(year, month - 1, day, hour, minute, second);
        if (match[8]) {
            const offset = (Number(match[9]) * 60 + Number(match[10] || 0)) * 60000;
            millis -= match[8] === '+' ? offset : -offset;
        }
        return Number.isFinite(millis) ? new Date(millis).toISOString() : null;
    }

    /** The dimensions of a page in millimetres, its paper name when it is a common size (A4, Letter...) and its orientation; null for an unusable size. */
    function describePageSize(widthPoints, heightPoints) {
        if (!(widthPoints > 0) || !(heightPoints > 0)) return null;
        const w = widthPoints * MM_PER_POINT;
        const h = heightPoints * MM_PER_POINT;
        const [narrow, wide] = w <= h ? [w, h] : [h, w];
        const paper = PAPER.find(([, pw, ph]) => Math.abs(pw - narrow) <= 1.5 && Math.abs(ph - wide) <= 1.5);
        const orientation = Math.abs(w - h) <= 1 ? 'square' : (w < h ? 'portrait' : 'landscape');
        return { width: Math.round(w * 10) / 10, height: Math.round(h * 10) / 10, paper: paper ? paper[0] : null, orientation };
    }

    function formatBytes(bytes) {
        if (!Number.isFinite(bytes) || bytes < 0) return '';
        if (bytes < 1024) return bytes + ' B';
        if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
        return (bytes / 1048576).toFixed(1) + ' MB';
    }

    /**
     * Builds the rows of the properties list. Each row is { label, value } with the label as an English key.
     * @param {{ info?: object, metadata?: { get?: Function } | null }} meta pdf.js getMetadata() result
     * @param {{ pageCount: number, page?: { width: number, height: number } | null, size?: number | null, t: Function, locale?: string }} extra
     */
    function buildRows(meta, extra) {
        const info = (meta && meta.info) || {};
        const t = extra.t;
        const rows = [];
        const add = (label, value) => { const text = cleanText(value); if (text) rows.push({ label, value: text }); };
        add('Title', info.Title);
        add('Author', info.Author);
        add('Subject', info.Subject);
        add('Keywords', info.Keywords);
        add('Created with', info.Creator);
        add('PDF producer', info.Producer);
        const date = (raw) => {
            const iso = parsePdfDate(raw);
            if (!iso) return cleanText(raw);
            return new Date(iso).toLocaleString(extra.locale || undefined, { dateStyle: 'medium', timeStyle: 'short' });
        };
        if (info.CreationDate) add('Created', date(info.CreationDate));
        if (info.ModDate) add('Modified', date(info.ModDate));
        add('PDF version', info.PDFFormatVersion);
        add('Pages', String(extra.pageCount));
        if (extra.page) {
            const size = describePageSize(extra.page.width, extra.page.height);
            if (size) add('Page size', size.width + ' x ' + size.height + ' mm (' + (size.paper ? size.paper + ', ' : '') + t(size.orientation) + ')');
        }
        if (extra.size !== null && extra.size !== undefined) add('File size', formatBytes(extra.size));
        const flags = [];
        if (info.IsLinearized) flags.push(t('fast web view'));
        if (info.IsAcroFormPresent) flags.push(t('has form fields'));
        if (info.IsXFAPresent) flags.push(t('has XFA forms (not run)'));
        if (info.IsCollectionPresent) flags.push(t('is a portfolio'));
        if (info.IsSignaturesPresent) flags.push(t('has digital signatures'));
        add('Features', flags.join(', '));
        return rows;
    }

    /**
     * Opens the properties dialog.
     * @param {{ pdf: object, doc: Document, host: Element, t: Function, size: number | null, locale?: string }} o
     */
    async function show(o) {
        const { pdf, doc, host, t } = o;
        const dialog = root.UVPdfDialog.open({ doc, host, t, title: 'Document properties', idPrefix: 'uv-pdf-info' });
        const loading = doc.createElement('p');
        loading.textContent = t('Loading...');
        dialog.body.append(loading);
        try {
            const [meta, first] = await Promise.all([pdf.getMetadata(), pdf.getPage(1)]);
            if (!dialog.isOpen()) return;
            const view = first.view;
            const turned = first.rotate % 180 !== 0;
            const page = { width: turned ? view[3] - view[1] : view[2] - view[0], height: turned ? view[2] - view[0] : view[3] - view[1] };
            const rows = buildRows(meta, { pageCount: pdf.numPages, page, size: o.size, t, locale: o.locale });
            const list = doc.createElement('dl');
            list.className = 'uv-pdf-info';
            for (const row of rows) {
                const term = doc.createElement('dt');
                term.textContent = t(row.label);
                const value = doc.createElement('dd');
                value.textContent = row.value;
                list.append(term, value);
            }
            loading.replaceWith(list);
        } catch (error) {
            console.error('[UltimateViewer] Document properties failed:', error);
            loading.textContent = t('The document properties could not be read.');
            loading.setAttribute('role', 'alert');
        }
        dialog.focusFirst();
    }

    return { cleanText, parsePdfDate, describePageSize, formatBytes, buildRows, show };
});
