/* Reading aids for the Word viewer: an outline of the headings, search inside the document, zoom, and switches that
 * show comments and tracked changes. The logic is pure (Node tested); attach() builds the toolbar and outline panel.
 * Nothing here changes the drawn text: matches are marked with the CSS Custom Highlight API, not with new elements,
 * so editing keeps working on the same paragraphs.
 * Loaded as a classic script (window.UVDocxTools) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVDocxTools = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];
    /** Search stops collecting here so a one-letter search in a huge document stays quick. */
    const MAX_MATCHES = 5000;
    const HIGHLIGHT = 'uv-docx-match';
    const HIGHLIGHT_CURRENT = 'uv-docx-match-current';

    /**
     * The headings among the drawn paragraphs. docx-preview gives a paragraph the class of its Word style, such as
     * "docx_heading1" or "docx_title". Empty headings are skipped.
     * @param {Array<{ className: string, text: string }>} paragraphs
     * @returns {Array<{ index: number, level: number, text: string }>}
     */
    function buildOutline(paragraphs) {
        const outline = [];
        paragraphs.forEach((p, index) => {
            const text = String(p.text || '').replace(/\s+/g, ' ').trim();
            if (!text) return;
            const name = String(p.className || '');
            const heading = /heading[\s_-]*([1-9])/i.exec(name);
            if (heading) outline.push({ index, level: Number(heading[1]), text });
            else if (/(^|[\s_-])title($|[\s_-])/i.test(name)) outline.push({ index, level: 1, text });
        });
        return outline;
    }

    /**
     * Every match of `query` in the paragraph texts, as { paragraph, start, end } (end exclusive), in reading order.
     * An empty query matches nothing. Stops after MAX_MATCHES.
     */
    function findMatches(texts, query, matchCase) {
        const out = [];
        if (!query) return out;
        const needle = matchCase ? query : query.toLowerCase();
        for (let p = 0; p < texts.length; p++) {
            const hay = matchCase ? texts[p] : texts[p].toLowerCase();
            let from = 0;
            for (;;) {
                const at = hay.indexOf(needle, from);
                if (at < 0) break;
                out.push({ paragraph: p, start: at, end: at + needle.length });
                if (out.length >= MAX_MATCHES) return out;
                from = at + Math.max(1, needle.length);
            }
        }
        return out;
    }

    /** The next or previous match number, wrapping around the ends. -1 when there are no matches. */
    function stepMatch(current, count, direction) {
        if (count < 1) return -1;
        return (current + direction + count) % count;
    }

    /** The next zoom step in a direction (+1 or -1); the same zoom at either end. */
    function stepZoom(current, direction) {
        if (direction > 0) return ZOOM_STEPS.find((z) => z > current + 1e-9) || ZOOM_STEPS[ZOOM_STEPS.length - 1];
        const smaller = ZOOM_STEPS.filter((z) => z < current - 1e-9);
        return smaller.length ? smaller[smaller.length - 1] : ZOOM_STEPS[0];
    }

    /**
     * How many pages a drawn document is: the count the program that wrote the file saved (docProps/app.xml), or, without one,
     * the height of the drawn text divided by the height of one page. The text is drawn as one long sheet per Word section,
     * so this is a close guide and not Word's own layout.
     * @param {{ declared?: number, contentHeight: number, pageHeight: number }} m
     */
    function totalPages(m) {
        const drawn = m.contentHeight > 0 && m.pageHeight > 0 ? Math.max(1, Math.min(100000, Math.ceil(m.contentHeight / m.pageHeight - 0.08))) : 0;
        if (Number.isFinite(m.declared) && m.declared >= 1) {
            const saved = Math.min(100000, Math.round(m.declared));
            // A saved count that is far from what is drawn (a stale or wrong value in the file) is not trusted.
            return drawn && (saved > drawn * 2 || saved * 2 < drawn) ? drawn : saved;
        }
        return drawn;
    }

    /**
     * The page the reader is on: the one under a point a quarter of the way down the visible area, and the last page once the end is in view.
     * @param {{ offset: number, contentHeight: number, total: number, atEnd: boolean }} m offset is how far that point is from the top of the text.
     */
    function currentPage(m) {
        if (!(m.total >= 1)) return 0;
        if (m.atEnd) return m.total;
        if (!(m.contentHeight > 0)) return 1;
        const ratio = Math.max(0, Math.min(0.999999, m.offset / m.contentHeight));
        return Math.min(m.total, Math.floor(ratio * m.total) + 1);
    }

    /** The saved page count in the text of docProps/app.xml, or 0 when the file has none. */
    function declaredPages(appXml) {
        const match = /<(?:[A-Za-z0-9]+:)?Pages>\s*(\d{1,6})\s*<\/(?:[A-Za-z0-9]+:)?Pages>/.exec(String(appXml || ''));
        return match ? Number(match[1]) : 0;
    }

    /**
     * Builds the toolbar and outline panel above the document and wires them.
     * @param {{ doc: Document, win: Window, viewer: HTMLElement, wrapper: HTMLElement, container: HTMLElement, t: Function,
     *           paragraphs: () => HTMLElement[], setReview: (review: {comments: boolean, changes: boolean}) => Promise<void>, canReview: () => boolean }} opts
     * @returns {{ refresh: () => void, destroy: () => void }}
     */
    function attach(opts) {
        const { doc, win, viewer, wrapper, container, t, paragraphs, setReview, canReview } = opts;
        const declared = opts.declaredPages || (() => 0);
        let zoom = 1;
        let matches = [];
        let at = -1;
        let ranges = [];
        const review = { comments: false, changes: false };
        const el = (tag, props, children) => {
            const node = doc.createElement(tag);
            for (const [k, v] of Object.entries(props || {})) { if (k === 'text') node.textContent = v; else node.setAttribute(k, v); }
            (children || []).forEach((c) => node.appendChild(c));
            return node;
        };
        const button = (id, text) => el('button', { type: 'button', class: 'tb-btn', id, text });

        const outlineBtn = button('docx-outline-toggle', t('Outline'));
        outlineBtn.setAttribute('aria-expanded', 'false');
        outlineBtn.setAttribute('aria-controls', 'docx-outline');
        const search = el('input', { id: 'docx-search', class: 'tb-input', type: 'search', placeholder: t('Search in document'), 'aria-label': t('Search in document'), autocomplete: 'off' });
        const prev = button('docx-search-prev', t('Previous match'));
        const next = button('docx-search-next', t('Next match'));
        const caseBox = el('input', { id: 'docx-search-case', type: 'checkbox' });
        const caseLabel = el('label', { for: 'docx-search-case', text: t('Match case') });
        const count = el('span', { id: 'docx-search-count', role: 'status', 'aria-live': 'polite' });
        const out = button('docx-zoom-out', t('Zoom out'));
        const level = button('docx-zoom-level', '100%');
        level.setAttribute('aria-label', '100%, ' + t('Reset zoom'));
        const zin = button('docx-zoom-in', t('Zoom in'));
        const commentsBox = el('input', { id: 'docx-show-comments', type: 'checkbox' });
        const commentsLabel = el('label', { for: 'docx-show-comments', text: t('Show comments') });
        const changesBox = el('input', { id: 'docx-show-changes', type: 'checkbox' });
        const changesLabel = el('label', { for: 'docx-show-changes', text: t('Show tracked changes') });
        const pageInfo = el('span', { id: 'docx-page-info', class: 'docx-page-info', title: t('Page count as saved in the file, or estimated from the length of the text') });
        const bar = el('div', { id: 'docx-reading-bar', class: 'docx-reading-bar', role: 'toolbar', 'aria-label': t('Reading tools') },
            [outlineBtn, pageInfo, search, prev, next, caseBox, caseLabel, count, out, level, zin, commentsBox, commentsLabel, changesBox, changesLabel]);
        const outlinePanel = el('nav', { id: 'docx-outline', class: 'docx-outline hidden', 'aria-label': t('Document outline') });
        viewer.insertBefore(bar, wrapper);
        viewer.insertBefore(outlinePanel, wrapper);

        let pageFrame = 0;
        /** Writes "Page 3 of 12" for the text on screen. Hidden when the page size is unknown. */
        function showPage() {
            pageFrame = 0;
            const sections = container.querySelectorAll('section');
            const first = sections[0];
            const wrapperBox = wrapper.getBoundingClientRect();
            const box = container.getBoundingClientRect();
            if (!first || box.height <= 0) { pageInfo.textContent = ''; return; }
            const firstBox = first.getBoundingClientRect();
            const width = parseFloat(first.style.width);
            const minHeight = parseFloat(first.style.minHeight);
            const pageHeight = width > 0 && minHeight > 0 ? firstBox.width * (minHeight / width) : 0;
            const total = totalPages({ declared: declared(), contentHeight: box.height, pageHeight });
            if (!total) { pageInfo.textContent = ''; return; }
            const offset = wrapperBox.top + wrapper.clientHeight * 0.25 - box.top;
            const atEnd = wrapper.scrollTop + wrapper.clientHeight >= wrapper.scrollHeight - 2;
            pageInfo.textContent = t('Page {page} of {total}', { page: currentPage({ offset, contentHeight: box.height, total, atEnd }), total });
        }
        const schedulePage = () => { if (!pageFrame) pageFrame = win.requestAnimationFrame(showPage); };
        wrapper.addEventListener('scroll', schedulePage, { passive: true });

        function clearMarks() {
            if (win.CSS && win.CSS.highlights) { win.CSS.highlights.delete(HIGHLIGHT); win.CSS.highlights.delete(HIGHLIGHT_CURRENT); }
            ranges = [];
        }

        /** A DOM range for characters start..end of an element's text. */
        function rangeIn(element, start, end) {
            const walker = doc.createTreeWalker(element, 4);
            let pos = 0;
            let a = null;
            let b = null;
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
                const len = node.nodeValue.length;
                if (!a && start < pos + len) a = [node, start - pos];
                if (end <= pos + len) { b = [node, end - pos]; break; }
                pos += len;
            }
            if (!a || !b) return null;
            const range = doc.createRange();
            range.setStart(a[0], a[1]);
            range.setEnd(b[0], b[1]);
            return range;
        }

        function paint() {
            clearMarks();
            const list = paragraphs();
            ranges = matches.map((m) => (list[m.paragraph] ? rangeIn(list[m.paragraph], m.start, m.end) : null));
            if (win.CSS && win.CSS.highlights && typeof win.Highlight === 'function' && ranges.some(Boolean)) {
                win.CSS.highlights.set(HIGHLIGHT, new win.Highlight(...ranges.filter(Boolean)));
                if (at >= 0 && ranges[at]) win.CSS.highlights.set(HIGHLIGHT_CURRENT, new win.Highlight(ranges[at]));
            }
            if (at >= 0 && ranges[at]) {
                const node = ranges[at].startContainer.parentElement;
                if (node) node.scrollIntoView({ block: 'center' });
            }
            count.textContent = matches.length === 0 ? (search.value ? t('No matches') : '') : t('Match {n} of {total}', { n: at + 1, total: matches.length >= MAX_MATCHES ? MAX_MATCHES + '+' : matches.length });
        }

        function runSearch(keepPlace) {
            const texts = paragraphs().map((p) => p.textContent);
            matches = findMatches(texts, search.value, caseBox.checked);
            at = matches.length === 0 ? -1 : keepPlace && at >= 0 && at < matches.length ? at : 0;
            paint();
        }

        function move(direction) {
            if (matches.length === 0) return;
            at = stepMatch(at, matches.length, direction);
            paint();
        }

        function buildOutlinePanel() {
            outlinePanel.textContent = '';
            const list = paragraphs();
            const items = buildOutline(list.map((p) => ({ className: p.className, text: p.textContent })));
            if (items.length === 0) {
                outlinePanel.appendChild(el('p', { class: 'docx-outline-empty', text: t('This document has no headings.') }));
                return;
            }
            const ul = el('ul');
            for (const item of items) {
                const b = el('button', { type: 'button', class: 'docx-outline-item', style: `padding-inline-start:${(item.level - 1) * 12 + 8}px`, text: item.text });
                b.addEventListener('click', () => {
                    const target = list[item.index];
                    if (target) target.scrollIntoView({ block: 'start' });
                });
                ul.appendChild(el('li', {}, [b]));
            }
            outlinePanel.appendChild(ul);
        }

        function setZoom(z) {
            zoom = z;
            container.style.zoom = String(zoom);
            level.textContent = Math.round(zoom * 100) + '%';
            level.setAttribute('aria-label', level.textContent + ', ' + t('Reset zoom'));
            schedulePage();
        }

        outlineBtn.addEventListener('click', () => {
            const open = outlinePanel.classList.toggle('hidden') === false;
            outlineBtn.setAttribute('aria-expanded', String(open));
            if (open) buildOutlinePanel();
        });
        search.addEventListener('input', () => runSearch(false));
        search.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); move(e.shiftKey ? -1 : 1); }
            else if (e.key === 'Escape') { search.value = ''; runSearch(false); }
        });
        caseBox.addEventListener('change', () => runSearch(false));
        prev.addEventListener('click', () => move(-1));
        next.addEventListener('click', () => move(1));
        out.addEventListener('click', () => setZoom(stepZoom(zoom, -1)));
        zin.addEventListener('click', () => setZoom(stepZoom(zoom, 1)));
        level.addEventListener('click', () => setZoom(1));
        const onReview = async () => {
            review.comments = commentsBox.checked;
            review.changes = changesBox.checked;
            await setReview({ comments: review.comments, changes: review.changes });
        };
        commentsBox.addEventListener('change', () => { void onReview(); });
        changesBox.addEventListener('change', () => { void onReview(); });
        const onKey = (e) => {
            const mod = e.ctrlKey || e.metaKey;
            if (mod && e.key.toLowerCase() === 'f') { e.preventDefault(); search.focus(); search.select(); }
            else if (mod && (e.key === '+' || e.key === '=')) { e.preventDefault(); setZoom(stepZoom(zoom, 1)); }
            else if (mod && e.key === '-') { e.preventDefault(); setZoom(stepZoom(zoom, -1)); }
            else if (mod && e.key === '0') { e.preventDefault(); setZoom(1); }
        };
        viewer.addEventListener('keydown', onKey);

        return {
            /** Called after every redraw: the paragraphs are new elements, so the outline and the marks are rebuilt. */
            refresh() {
                const canSwitch = canReview();
                commentsBox.disabled = !canSwitch;
                changesBox.disabled = !canSwitch;
                setZoom(zoom);
                schedulePage();
                if (!outlinePanel.classList.contains('hidden')) buildOutlinePanel();
                if (search.value) runSearch(true); else clearMarks();
            },
            destroy() {
                clearMarks();
                wrapper.removeEventListener('scroll', schedulePage);
                if (pageFrame) win.cancelAnimationFrame(pageFrame);
                viewer.removeEventListener('keydown', onKey);
                bar.remove();
                outlinePanel.remove();
            },
        };
    }

    return { ZOOM_STEPS, MAX_MATCHES, buildOutline, findMatches, stepMatch, stepZoom, totalPages, currentPage, declaredPages, attach };
});
