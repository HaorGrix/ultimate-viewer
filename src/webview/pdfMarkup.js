/* Underline and strikethrough for the PDF viewer: turns the selected text into markups, shows them on the page until
 * the document is saved, and hands them to pdfMarkupCore.js, which writes them into the file.
 *
 * The person selects text and chooses Underline or Strikethrough (the same way as the Highlight button when text is
 * already selected). Each markup is kept in PDF space, so it stays right when the page is zoomed or rotated.
 * Classic script (window.UVPdfMarkup). Needs UVPdfMarkupCore. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./pdfMarkupCore.js'));
    else root.UVPdfMarkup = factory(root.UVPdfMarkupCore);
})(typeof self !== 'undefined' ? self : this, function (core) {
    'use strict';

    const ICONS = {
        underline: '<path d="M6 4v7a6 6 0 0 0 12 0V4"/><path d="M4 21h16"/>',
        strikeout: '<path d="M16 4H9a3 3 0 0 0-2.8 4"/><path d="M14 12a4 4 0 0 1 0 8H6"/><path d="M4 12h16"/>',
    };
    const SVG_NS = 'http://www.w3.org/2000/svg';
    /** The announcements after an action, per kind. */
    const ADDED = { underline: 'Underline added.', strikeout: 'Strikethrough added.' };
    const REMOVED = { underline: 'Underline removed.', strikeout: 'Strikethrough removed.' };

    function icon(kind) {
        const svg = document.createElementNS(SVG_NS, 'svg');
        svg.setAttribute('class', 'ic');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('aria-hidden', 'true');
        svg.setAttribute('focusable', 'false');
        svg.setAttribute('fill', 'none');
        svg.setAttribute('stroke', 'currentColor');
        svg.setAttribute('stroke-width', '1.8');
        svg.setAttribute('stroke-linecap', 'round');
        svg.setAttribute('stroke-linejoin', 'round');
        // The icon markup is a constant above, never file content.
        svg.innerHTML = ICONS[kind];
        return svg;
    }

    const rgb = (colour) => 'rgb(' + colour.map((c) => Math.round(c * 255)).join(',') + ')';

    /**
     * @param {object} o
     * @param {(num: number) => object | undefined} o.entry the page record of pdfView (wrap, viewport, rendered)
     * @param {number} o.pageCount
     * @param {Function} o.t translator
     * @param {Function} o.say announces a message
     * @param {() => number} o.nextSeq the shared action counter, so undo can tell which action came last
     * @param {() => void} o.onChange called when a markup was added or removed
     * @param {AbortSignal} o.signal ends the listeners
     */
    function create(o) {
        const { t } = o;
        /** @type {{ id: number, seq: number, page: number, kind: string, quads: number[][] }[]} */
        let markups = [];
        let undone = [];
        let nextId = 1;
        const buttons = {};

        function clearOverlays(entry) {
            entry.wrap.querySelectorAll('.uv-markup').forEach((el) => el.remove());
        }

        /** Draws a page's markups over it. The page must have been drawn (it has a viewport). */
        function paint(entry) {
            clearOverlays(entry);
            if (!entry.viewport) return;
            const { viewport } = entry;
            for (const m of markups.filter((x) => x.page === entry.num)) {
                for (const q of m.quads) {
                    const points = [0, 2, 4, 6].map((i) => viewport.convertToViewportPoint(q[i], q[i + 1]));
                    const xs = points.map((p) => p[0]);
                    const ys = points.map((p) => p[1]);
                    const left = Math.min(...xs); const right = Math.max(...xs);
                    const top = Math.min(...ys); const bottom = Math.max(...ys);
                    const box = document.createElement('div');
                    box.className = 'uv-markup uv-markup-' + m.kind;
                    box.setAttribute('aria-hidden', 'true');
                    box.style.left = (left / viewport.width * 100) + '%';
                    box.style.top = (top / viewport.height * 100) + '%';
                    box.style.width = ((right - left) / viewport.width * 100) + '%';
                    box.style.height = ((bottom - top) / viewport.height * 100) + '%';
                    box.style.setProperty('--uv-markup-colour', rgb(core.COLOURS[m.kind]));
                    entry.wrap.appendChild(box);
                }
            }
        }

        function repaintAll() {
            for (let n = 1; n <= o.pageCount; n++) {
                const entry = o.entry(n);
                if (entry && entry.viewport) paint(entry);
            }
        }

        /** The text boxes of the current selection, grouped by page, in page pixels. */
        function selectedRects() {
            const selection = document.getSelection();
            if (!selection || selection.isCollapsed || selection.rangeCount === 0) return new Map();
            const range = selection.getRangeAt(0);
            const byPage = new Map();
            for (let n = 1; n <= o.pageCount; n++) {
                const entry = o.entry(n);
                if (!entry || !entry.viewport || !range.intersectsNode(entry.wrap)) continue;
                const layer = entry.wrap.querySelector('.textLayer');
                if (!layer) continue;
                const origin = entry.wrap.getBoundingClientRect();
                const rects = [];
                for (const span of layer.querySelectorAll('span')) {
                    if (span.classList.contains('markedContent') || !range.intersectsNode(span)) continue;
                    const part = document.createRange();
                    part.selectNodeContents(span);
                    if (span.contains(range.startContainer)) part.setStart(range.startContainer, range.startOffset);
                    if (span.contains(range.endContainer)) part.setEnd(range.endContainer, range.endOffset);
                    for (const r of part.getClientRects()) {
                        rects.push({ left: r.left - origin.left, top: r.top - origin.top, right: r.right - origin.left, bottom: r.bottom - origin.top });
                    }
                }
                if (rects.length) byPage.set(n, { entry, rects });
            }
            return byPage;
        }

        function add(kind) {
            const selected = selectedRects();
            let added = 0;
            for (const [page, { entry, rects }] of selected) {
                const quads = core.quadsFromRects(rects, (x, y) => entry.viewport.convertToPdfPoint(x, y));
                if (!quads.length) continue;
                markups.push({ id: nextId++, seq: o.nextSeq(), page, kind, quads });
                paint(entry);
                added++;
            }
            if (!added) {
                o.say(t('Select some text first, then choose Underline or Strikethrough. The hand tool must be off.'));
                return false;
            }
            undone = [];
            o.say(t(ADDED[kind]));
            o.onChange();
            return true;
        }

        function undo() {
            const last = markups.reduce((best, m) => (!best || m.seq > best.seq ? m : best), null);
            if (!last) return false;
            markups = markups.filter((m) => m !== last);
            undone.push(last);
            const entry = o.entry(last.page);
            if (entry) paint(entry);
            o.say(t(REMOVED[last.kind]));
            o.onChange();
            return true;
        }

        function redo() {
            const back = undone.pop();
            if (!back) return false;
            back.seq = o.nextSeq();
            markups.push(back);
            const entry = o.entry(back.page);
            if (entry) paint(entry);
            o.say(t(ADDED[back.kind]));
            o.onChange();
            return true;
        }

        function makeButton(kind, label) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'tb-btn';
            button.id = 'pdf-annotate-' + kind;
            const text = t(label);
            button.title = text;
            button.setAttribute('aria-label', text);
            button.appendChild(icon(kind));
            button.addEventListener('click', () => add(kind), { signal: o.signal });
            buttons[kind] = button;
            return button;
        }

        return {
            buttons: [makeButton('underline', 'Underline selected text'), makeButton('strikeout', 'Strike through selected text')],
            attachPage: paint,
            detachPage: clearOverlays,
            repaintAll,
            add,
            undo,
            redo,
            /** The sequence number of the newest markup, 0 when there is none. */
            latestSeq: () => markups.reduce((best, m) => Math.max(best, m.seq), 0),
            canUndo: () => markups.length > 0,
            canRedo: () => undone.length > 0,
            /** The markups to write into the file: page, kind and quads. */
            list: () => markups.map((m) => ({ page: m.page, kind: m.kind, quads: m.quads })),
            count: () => markups.length,
        };
    }

    return { create, ADDED, REMOVED };
});
