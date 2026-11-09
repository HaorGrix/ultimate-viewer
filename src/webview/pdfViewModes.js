/* How the PDF pages are laid out and handled: scroll modes (vertical, horizontal, wrapped, single page), spread modes
 * (none, odd, even), and the hand and text-selection tools. The settings logic is pure and tested in Node; the layout
 * part moves the existing page elements of pdfView.js between plain and spread containers, and CSS does the rest.
 * Classic script (window.UVPdfViewModes). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVPdfViewModes = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const SCROLL_MODES = ['vertical', 'horizontal', 'wrapped', 'page'];
    const SPREAD_MODES = ['none', 'odd', 'even'];
    const SIDEBARS = ['none', 'thumbnails', 'outline'];
    const ZOOMS = ['actual', 'fitWidth', 'fitPage', '75', '125', '150', '200'];
    const DEFAULTS = { zoom: 'actual', sidebar: 'none', scroll: 'vertical', spread: 'none' };
    const SCROLL_LABELS = { vertical: 'Vertical scrolling', horizontal: 'Horizontal scrolling', wrapped: 'Wrapped scrolling', page: 'Single page' };
    const SPREAD_LABELS = { none: 'No spreads', odd: 'Odd spreads', even: 'Even spreads' };

    /** Reads the settings the host sent. Anything unknown becomes the default, so a bad setting can never break the viewer. */
    function parseViewSettings(raw) {
        const source = raw && typeof raw === 'object' ? raw : {};
        const pick = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);
        return {
            zoom: pick(source.zoom, ZOOMS, DEFAULTS.zoom),
            sidebar: pick(source.sidebar, SIDEBARS, DEFAULTS.sidebar),
            scroll: pick(source.scroll, SCROLL_MODES, DEFAULTS.scroll),
            spread: pick(source.spread, SPREAD_MODES, DEFAULTS.spread),
        };
    }

    /**
     * Which pages sit side by side. "odd" pairs 1-2, 3-4 (page 1 starts a spread); "even" leaves page 1 alone and
     * pairs 2-3, 4-5, the layout of a book.
     * @returns {number[][]}
     */
    function spreadGroups(count, spread) {
        const groups = [];
        if (spread === 'none') {
            for (let n = 1; n <= count; n++) groups.push([n]);
            return groups;
        }
        let n = 1;
        if (spread === 'even' && count >= 1) { groups.push([1]); n = 2; }
        for (; n <= count; n += 2) groups.push(n + 1 <= count ? [n, n + 1] : [n]);
        return groups;
    }

    /** How many pages are wide at most. */
    const columns = (spread) => (spread === 'none' ? 1 : 2);

    /** The page the previous or next control goes to: one page, or one spread when pages are paired. */
    function stepTarget(count, current, direction, spread) {
        const groups = spreadGroups(count, spread);
        const index = groups.findIndex((g) => g.includes(current));
        const target = groups[Math.min(groups.length - 1, Math.max(0, index + direction))];
        return target ? target[0] : current;
    }

    /**
     * Sets up the layout controller.
     * @param {object} o
     * @param {Document} o.doc
     * @param {HTMLElement} o.pagesEl the scrolling container
     * @param {{ num: number, wrap: HTMLElement }[]} o.pages the page records, filled by pdfView as it builds the document
     * @param {Function} o.t translator
     * @param {Function} o.say announces a message
     * @param {(settings: { scroll: string, spread: string }) => void} o.onChange called after the layout changed
     */
    function create(o) {
        const { doc, pagesEl, pages, t } = o;
        let scroll = DEFAULTS.scroll;
        let spread = DEFAULTS.spread;
        let tool = 'select';
        let groups = [];
        const buttons = {};
        let scrollSelect = null;
        let spreadSelect = null;

        function restructure() {
            for (const entry of pages) pagesEl.appendChild(entry.wrap);
            pagesEl.querySelectorAll('.pdf-spread').forEach((node) => node.remove());
            groups = spreadGroups(pages.length, spread);
            if (spread !== 'none') {
                for (const group of groups) {
                    const holder = doc.createElement('div');
                    holder.className = 'pdf-spread';
                    holder.setAttribute('role', 'group');
                    holder.setAttribute('aria-label', t(group.length === 2 ? 'Pages {a} and {b}' : 'Page {n}', { a: group[0], b: group[1], n: group[0] }));
                    pagesEl.appendChild(holder);
                    for (const n of group) holder.appendChild(pages[n - 1].wrap);
                }
            }
            pagesEl.dataset.scroll = scroll;
        }

        /** The element that shows or hides as one unit in single-page mode. */
        const unitOf = (entry) => (spread === 'none' ? entry.wrap : entry.wrap.parentElement);

        /** In single-page mode, shows the page (or spread) that holds `num` and hides the rest. */
        function show(num) {
            if (scroll !== 'page') return;
            const entry = pages[num - 1];
            if (!entry) return;
            const keep = unitOf(entry);
            const units = spread === 'none' ? pages.map((p) => p.wrap) : [...pagesEl.querySelectorAll('.pdf-spread')];
            for (const unit of units) unit.classList.toggle('uv-off', unit !== keep);
        }

        function syncControls() {
            if (scrollSelect) scrollSelect.value = scroll;
            if (spreadSelect) spreadSelect.value = spread;
        }

        function set(next, quiet) {
            const changed = next.scroll !== scroll || next.spread !== spread;
            scroll = SCROLL_MODES.includes(next.scroll) ? next.scroll : scroll;
            spread = SPREAD_MODES.includes(next.spread) ? next.spread : spread;
            pagesEl.querySelectorAll('.uv-off').forEach((node) => node.classList.remove('uv-off'));
            restructure();
            syncControls();
            if (changed || !quiet) o.onChange({ scroll, spread });
        }

        function setTool(next) {
            tool = next;
            pagesEl.classList.toggle('uv-hand', next === 'hand');
            if (buttons.hand) buttons.hand.setAttribute('aria-pressed', String(next === 'hand'));
            if (buttons.select) buttons.select.setAttribute('aria-pressed', String(next === 'select'));
            o.say(t(next === 'hand' ? 'Hand tool on. Drag the page to scroll.' : 'Text selection tool on.'));
        }

        // ---- the hand tool: drag to scroll --------------------------------

        let drag = null;
        const NO_PAN = 'a, input, select, textarea, button, .annotationEditorLayer:not(.nonEditing)';
        pagesEl.addEventListener('pointerdown', (event) => {
            if (tool !== 'hand' || event.button !== 0 || (event.target instanceof Element && event.target.closest(NO_PAN))) return;
            event.preventDefault();
            drag = { x: event.clientX, y: event.clientY, left: pagesEl.scrollLeft, top: pagesEl.scrollTop, id: event.pointerId };
            pagesEl.setPointerCapture(event.pointerId);
            pagesEl.classList.add('uv-panning');
        });
        pagesEl.addEventListener('pointermove', (event) => {
            if (!drag || event.pointerId !== drag.id) return;
            pagesEl.scrollLeft = drag.left - (event.clientX - drag.x);
            pagesEl.scrollTop = drag.top - (event.clientY - drag.y);
        });
        const endDrag = (event) => {
            if (!drag || event.pointerId !== drag.id) return;
            if (pagesEl.hasPointerCapture(event.pointerId)) pagesEl.releasePointerCapture(event.pointerId);
            drag = null;
            pagesEl.classList.remove('uv-panning');
        };
        pagesEl.addEventListener('pointerup', endDrag);
        pagesEl.addEventListener('pointercancel', endDrag);

        // ---- controls -----------------------------------------------------

        function makeSelect(id, label, values, labels, current, onPick) {
            const select = doc.createElement('select');
            select.id = id;
            select.className = 'tb-input';
            const text = t(label);
            select.title = text;
            select.setAttribute('aria-label', text);
            for (const value of values) {
                const option = doc.createElement('option');
                option.value = value;
                option.textContent = t(labels[value]);
                select.appendChild(option);
            }
            select.value = current;
            select.addEventListener('change', () => onPick(select.value));
            return select;
        }

        function makeToggle(id, label, svg, pressed, onClick) {
            const button = doc.createElement('button');
            button.type = 'button';
            button.className = 'tb-btn';
            button.id = id;
            const text = t(label);
            button.title = text;
            button.setAttribute('aria-label', text);
            button.setAttribute('aria-pressed', String(pressed));
            button.innerHTML = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + svg + '</svg>';
            button.addEventListener('click', onClick);
            return button;
        }

        // The icon markup above and below is constant, never file content.
        buttons.select = makeToggle('pdf-tool-select', 'Text selection tool', '<path d="M5 3l14 8-6 1.5L10 19z"/>', true, () => setTool('select'));
        buttons.hand = makeToggle('pdf-tool-hand', 'Hand tool (drag to scroll)', '<path d="M18 11V6a2 2 0 0 0-4 0v4M14 10V4a2 2 0 0 0-4 0v6M10 10.5V6a2 2 0 0 0-4 0v8"/><path d="M18 11a2 2 0 1 1 4 0v3a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.9-5.9-2.4L3.4 16a2 2 0 0 1 3.2-2.4L8 15"/>', false, () => setTool('hand'));
        scrollSelect = makeSelect('pdf-scroll-mode', 'Scroll mode', SCROLL_MODES, SCROLL_LABELS, scroll, (value) => set({ scroll: value, spread }));
        spreadSelect = makeSelect('pdf-spread-mode', 'Page layout', SPREAD_MODES, SPREAD_LABELS, spread, (value) => set({ scroll, spread: value }));

        return {
            controls: () => [scrollSelect, spreadSelect, buttons.select, buttons.hand],
            get: () => ({ scroll, spread }),
            set,
            show,
            isPage: () => scroll === 'page',
            columns: () => columns(spread),
            step: (current, direction) => stepTarget(pages.length, current, direction, spread),
            /** Where to scroll so that the page is at the start of the view. */
            scrollTarget(entry) {
                const view = pagesEl.getBoundingClientRect();
                const box = entry.wrap.getBoundingClientRect();
                const horizontal = scroll === 'horizontal';
                return {
                    top: Math.max(0, pagesEl.scrollTop + box.top - view.top - 12),
                    left: horizontal ? Math.max(0, pagesEl.scrollLeft + box.left - view.left - 12) : pagesEl.scrollLeft,
                };
            },
            /** The page under the reader's eye while scrolling, or null in single-page mode (the page is chosen by navigation there). */
            pageUnderView(fallback) {
                if (scroll === 'page') return null;
                const view = pagesEl.getBoundingClientRect();
                const probeX = view.left + (scroll === 'horizontal' ? pagesEl.clientWidth / 3 : 0);
                const probeY = view.top + (scroll === 'horizontal' ? 0 : pagesEl.clientHeight / 3);
                for (const entry of pages) {
                    const box = entry.wrap.getBoundingClientRect();
                    const hit = scroll === 'horizontal' ? box.left <= probeX && box.right >= probeX : box.top <= probeY && box.bottom >= probeY;
                    if (hit) return entry.num;
                }
                return fallback;
            },
            destroy() {
                pagesEl.classList.remove('uv-hand', 'uv-panning');
                pagesEl.removeAttribute('data-scroll');
            },
        };
    }

    return { SCROLL_MODES, SPREAD_MODES, SIDEBARS, ZOOMS, DEFAULTS, parseViewSettings, spreadGroups, columns, stepTarget, create };
});
