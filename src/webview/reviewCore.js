/* Review changes: logic with no DOM, so Node can test it. Classic script (window.UVReviewCore) and CommonJS.
 *  - headlineText: the translated one-line count for the Changes chip
 *  - pixelDiff: per-pixel difference of two pictures, with a heat overlay
 *  - markStyle: the CSS that outlines changed spreadsheet cells, by cell id (cells are redrawn while scrolling, ids stay)
 *  - formatPlace: the text shown for a place when the viewer cannot jump to it */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVReviewCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** Pictures are compared only up to this many pixels on the larger of the two sides. */
    const MAX_PIXELS = 50 * 1000 * 1000;
    /** A channel difference above this counts as a changed pixel (JPEG noise stays below it). */
    const DEFAULT_THRESHOLD = 8;

    const KEYS = {
        lines: 'Changed lines: {count}',
        keys: 'Changed keys: {count}',
        cells: 'Changed cells: {count}',
        rows: 'Changed rows: {count}',
        sheets: 'Changed sheets: {count}',
        pages: 'Changed pages: {list}',
        slides: 'Changed slides: {list}',
        paragraphs: 'Changed paragraphs: {count}',
        entries: 'Changed entries: {count}',
        tables: 'Changed tables: {count}',
        schema: 'Schema changes: {count}',
        bytes: 'Changed byte ranges: {count}',
        image: 'Picture changed',
        file: 'File changed',
        mixed: 'Changes: {count}',
    };

    /** The translated headline. `t(key, vars)` is the page's translator. */
    function headlineText(headline, t) {
        if (!headline) return '';
        const key = KEYS[headline.area] || KEYS.mixed;
        const list = Array.isArray(headline.list) && headline.list.length ? headline.list.join(', ') + (headline.count > headline.list.length ? ', ...' : '') : String(headline.count);
        return t(key, { count: String(headline.count), list });
    }

    /**
     * Compares two pictures given as { width, height, data } with RGBA bytes. The result covers the larger of the two
     * sizes; a pixel outside one picture counts as changed. Returns { ok:false, reason:'too-large' } above MAX_PIXELS.
     * heat: RGBA, opaque red where pixels differ, transparent elsewhere.
     */
    function pixelDiff(a, b, threshold) {
        const limit = typeof threshold === 'number' ? threshold : DEFAULT_THRESHOLD;
        const width = Math.max(a.width, b.width);
        const height = Math.max(a.height, b.height);
        if (width * height > MAX_PIXELS) return { ok: false, reason: 'too-large', cap: MAX_PIXELS };
        const heat = new Uint8ClampedArray(width * height * 4);
        let changed = 0;
        let minX = width;
        let minY = height;
        let maxX = -1;
        let maxY = -1;
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const inA = x < a.width && y < a.height;
                const inB = x < b.width && y < b.height;
                let differs = inA !== inB;
                if (inA && inB) {
                    const i = (y * a.width + x) * 4;
                    const j = (y * b.width + x) * 4;
                    differs = Math.abs(a.data[i] - b.data[j]) > limit || Math.abs(a.data[i + 1] - b.data[j + 1]) > limit
                        || Math.abs(a.data[i + 2] - b.data[j + 2]) > limit || Math.abs(a.data[i + 3] - b.data[j + 3]) > limit;
                }
                if (!differs) continue;
                const k = (y * width + x) * 4;
                heat[k] = 255;
                heat[k + 3] = 255;
                changed++;
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
            }
        }
        return { ok: true, width, height, changed, total: width * height, heat, bounds: changed ? { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 } : null };
    }

    /** CSS outlining cells `[row, col]` (display rows, one-based) by their ids. Only integers are used. */
    function markStyle(cells) {
        const ids = cells
            .filter((c) => Number.isInteger(c[0]) && Number.isInteger(c[1]) && c[0] > 0 && c[1] > 0)
            .map((c) => '#cell-' + c[0] + '-' + c[1]);
        return ids.length ? ids.join(',\n') + ' { outline: 2px solid var(--uv-accent); outline-offset: -2px; }' : '';
    }

    /** "line 12" stays as the host wrote it; a place the page cannot jump to is shown as text. */
    function formatPlace(item) {
        return String(item && item.location ? item.location : '');
    }

    return { MAX_PIXELS, DEFAULT_THRESHOLD, headlineText, pixelDiff, markStyle, formatPlace, KEYS };
});
