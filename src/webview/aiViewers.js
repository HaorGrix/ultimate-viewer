/* Ask AI: how each viewer turns the current selection into { text, kind, location } (the `getAiSelection(ctx, options)`
 * hook of the viewer registry, see registry.js). The DOM viewers share one reader of the browser selection and add
 * their own location: this file holds those, so a viewer file needs no change. The hex and spreadsheet viewers keep
 * their selection in their own model and define the hook themselves.
 *
 *   options.explicit  true when the person asked with the shortcut: a lone cell or the whole image may then be sent
 *                     where a mouse selection of nothing would not show the toolbar.
 *
 * The hook returns null when there is nothing to send. Viewers without a hook here (font, media) have no selectable
 * content and say so in the documentation.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./aiContext.js'));
    else root.UVAiViewers = factory(root.UVAiContext);
})(typeof self !== 'undefined' ? self : this, function (Ai) {
    'use strict';

    const FOLLOWING = 4; // Node.DOCUMENT_POSITION_FOLLOWING
    const HEADING_TAGS = /^H[1-6]$/;

    const clean = (text) => String(text).replace(/\r\n?/g, '\n').trim();
    const clip = (text, max) => String(text).replace(/\s+/g, ' ').trim().slice(0, max);
    const elementOf = (node) => (node && node.nodeType === 1 ? node : node && node.parentElement) || null;

    /**
     * The selection inside `pane`, from a text field (Markdown editor) or the page, or null.
     * Returns { text, range, field } where `range` is the DOM range (null for a field) and `field` the textarea or input.
     */
    function readSelection(win, pane) {
        if (!pane) return null;
        const doc = win.document;
        const active = doc.activeElement;
        if (active && /^(TEXTAREA|INPUT)$/.test(active.tagName) && pane.contains(active)) {
            const start = active.selectionStart;
            const end = active.selectionEnd;
            if (typeof start !== 'number' || start === end) return null;
            const text = clean(active.value.slice(start, end));
            return text ? { text, range: null, field: active, start, end } : null;
        }
        const selection = win.getSelection && win.getSelection();
        if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
        const range = selection.getRangeAt(0);
        const host = elementOf(range.commonAncestorContainer);
        if (!host || !pane.contains(host) || host.closest('.uv-ai')) return null;
        const text = clean(selection.toString());
        return text ? { text, range, field: null } : null;
    }

    /** "Heading > Subheading" above `target` in `pane`, from real headings and Word heading paragraphs. */
    function headingPath(pane, target) {
        if (!target) return '';
        const stack = [];
        const nodes = pane.querySelectorAll('h1, h2, h3, h4, h5, h6, p');
        for (const node of nodes) {
            const isTarget = node === target || node.contains(target) || target.contains(node);
            if (!isTarget && (target.compareDocumentPosition(node) & FOLLOWING)) break;
            let level = 0;
            if (HEADING_TAGS.test(node.tagName)) level = Number(node.tagName.slice(1));
            else {
                const match = /heading\s*-?\s*([1-6])/i.exec(String(node.className));
                if (match) level = Number(match[1]);
            }
            if (level > 0 && node.textContent.trim()) {
                stack.length = Math.min(stack.length, level - 1);
                stack[level - 1] = clip(node.textContent, 80);
            }
            if (node === target) break;
        }
        return stack.filter(Boolean).join(' > ');
    }

    const withHeading = (location, pane, target) => {
        const path = headingPath(pane, target);
        if (path) location.headingPath = path;
        return location;
    };

    // ---- per viewer -----------------------------------------------------------------------

    function pdf(win) {
        const pane = win.document.getElementById('pdf-viewer');
        const found = readSelection(win, pane);
        if (!found || !found.range) return null;
        const page = elementOf(found.range.startContainer).closest('.pdf-page');
        if (!page) return null;
        const first = Number(page.dataset.page);
        const endPage = elementOf(found.range.endContainer).closest('.pdf-page');
        const last = endPage ? Number(endPage.dataset.page) : first;
        const location = { page: first };
        if (last !== first) location.lastPage = last;
        else {
            const layer = page.querySelector('.textLayer');
            if (layer) {
                const before = win.document.createRange();
                before.selectNodeContents(layer);
                before.setEnd(found.range.startContainer, found.range.startOffset);
                const from = before.toString().length;
                location.from = from;
                location.to = from + found.range.toString().length;
            }
        }
        return { text: found.text, kind: 'pdf', location };
    }

    function wordLike(kind, paneId) {
        return (win) => {
            const pane = win.document.getElementById(paneId);
            const found = readSelection(win, pane);
            if (!found || !found.range) return null;
            const paragraph = elementOf(found.range.startContainer).closest('p, li, h1, h2, h3, h4, h5, h6');
            const location = {};
            if (paragraph) {
                const all = Array.from(pane.querySelectorAll('p, li, h1, h2, h3, h4, h5, h6'));
                location.paragraph = all.indexOf(paragraph) + 1;
                withHeading(location, pane, paragraph);
            }
            return { text: found.text, kind, location };
        };
    }

    function markdown(win) {
        const pane = win.document.getElementById('markdown-viewer');
        const found = readSelection(win, pane);
        if (!found) return null;
        if (found.field) {
            const span = Ai.lineSpan(found.field.value, found.start, found.end);
            return { text: found.text, kind: 'markdown', location: { startLine: span.startLine, endLine: span.endLine } };
        }
        const block = elementOf(found.range.startContainer).closest('p, li, h1, h2, h3, h4, h5, h6, pre, blockquote, td, th');
        // The renderer keeps no source line numbers, so the place is the heading path.
        return { text: found.text, kind: 'markdown', location: withHeading({}, pane, block) };
    }

    function fallbackText(win) {
        const preview = win.document.getElementById('fallback-preview');
        const found = readSelection(win, win.document.getElementById('fallback-viewer'));
        if (!found || !found.range) return null;
        if (preview && preview.contains(found.range.startContainer)) {
            const before = win.document.createRange();
            before.selectNodeContents(preview);
            before.setEnd(found.range.startContainer, found.range.startOffset);
            const from = before.toString().length;
            const span = Ai.lineSpan(preview.textContent, from, from + found.range.toString().length);
            return { text: found.text, kind: 'text', location: { startLine: span.startLine, endLine: span.endLine } };
        }
        return { text: found.text, kind: 'document', location: {} };
    }

    function pptx(win) {
        const pane = win.document.getElementById('pptx-viewer');
        const found = readSelection(win, pane);
        if (!found || !found.range) return null;
        const slide = elementOf(found.range.startContainer).closest('.uv-pptx-slide');
        const slides = Array.from(pane.querySelectorAll('.uv-pptx-slide'));
        const location = slide ? { slide: slides.indexOf(slide) + 1 } : {};
        return { text: found.text, kind: 'pptx', location };
    }

    function archive(win) {
        const pane = win.document.getElementById('zip-viewer');
        const found = readSelection(win, pane);
        if (!found) return null;
        const active = pane.querySelector('#zip-tree [aria-current="true"]');
        const entry = active ? active.title || '' : '';
        return { text: found.text, kind: 'archive', location: entry ? { entry } : {} };
    }

    /** Row number shown in a grid row (the first column), or 0. */
    const rowNumber = (rowEl) => {
        const head = rowEl && rowEl.querySelector('.sq-rownum');
        const n = head ? Number(String(head.textContent).replace(/[^\d]/g, '')) : 0;
        return Number.isFinite(n) ? n : 0;
    };

    function gridSelection(win, paneId, kind, tableOf) {
        const pane = win.document.getElementById(paneId);
        const found = readSelection(win, pane);
        const location = {};
        if (!found || !found.range) return null;
        const a = rowNumber(elementOf(found.range.startContainer).closest('[data-r]'));
        const b = rowNumber(elementOf(found.range.endContainer).closest('[data-r]'));
        if (a) { location.firstRow = Math.min(a, b || a); location.lastRow = Math.max(a, b || a); }
        const table = tableOf(pane);
        if (table) location.table = table;
        return { text: found.text, kind, location };
    }

    /** The focused cell of a grid, for a request made with the shortcut and no text selected. */
    function focusedCell(win, paneId, kind, tableOf) {
        const pane = win.document.getElementById(paneId);
        const cell = win.document.activeElement && win.document.activeElement.closest && win.document.activeElement.closest('[data-c]');
        if (!pane || !cell || !pane.contains(cell)) return null;
        const row = cell.closest('[data-r]');
        const number = rowNumber(row);
        const text = clean(cell.textContent);
        if (!text || !number) return null;
        const location = { firstRow: number, lastRow: number };
        const table = tableOf(pane);
        if (table) location.table = table;
        return { text, kind, location };
    }

    const sqliteTable = (pane) => {
        const item = pane.querySelector('.sq-item.active');
        return item ? item.getAttribute('data-name') || '' : '';
    };

    function sqlite(win, ctx, options) {
        return gridSelection(win, 'sqlite-viewer', 'sqlite', sqliteTable) || (options && options.explicit ? focusedCell(win, 'sqlite-viewer', 'sqlite', sqliteTable) : null);
    }

    function dataFile(win, ctx, options) {
        const none = () => '';
        const picked = gridSelection(win, 'data-viewer', 'data', none) || (options && options.explicit ? focusedCell(win, 'data-viewer', 'data', none) : null);
        if (!picked) return null;
        const location = {};
        if (picked.location.firstRow) location.row = picked.location.firstRow;
        if (picked.location.lastRow && picked.location.lastRow !== picked.location.firstRow) location.lastRow = picked.location.lastRow;
        return { text: picked.text, kind: 'data', location };
    }

    function notebook(win) {
        const pane = win.document.getElementById('notebook-viewer');
        const cells = win.document.getElementById('nb-cells');
        const found = readSelection(win, pane);
        if (!found || !found.range || !cells) return null;
        let node = elementOf(found.range.startContainer);
        while (node && node.parentElement !== cells) node = node.parentElement;
        const location = {};
        if (node) {
            location.cell = Array.prototype.indexOf.call(cells.children, node) + 1;
            const type = /\b(code|markdown|raw)\b/.exec(String(node.className));
            if (type) location.cellType = type[1];
        }
        return { text: found.text, kind: 'notebook', location };
    }

    /** An image has no text: the file's size and the whole picture (a region tool does not exist yet). */
    function imageLike(paneId) {
        return (win, ctx, options) => {
            const found = readSelection(win, win.document.getElementById(paneId));
            if (found && found.range) return { text: found.text, kind: 'document', location: {} };
            if (!options || !options.explicit) return null;
            const pane = win.document.getElementById(paneId);
            const picture = pane && pane.querySelector('img[src]:not([src=""]), canvas');
            const width = picture ? picture.naturalWidth || picture.width : 0;
            const height = picture ? picture.naturalHeight || picture.height : 0;
            const location = {};
            if (width > 0 && height > 0) { location.width = width; location.height = height; }
            return { text: '', kind: 'image', location };
        };
    }

    function generic(paneId, kind) {
        return (win) => {
            const found = readSelection(win, win.document.getElementById(paneId));
            return found ? { text: found.text, kind, location: {} } : null;
        };
    }

    const HOOKS = {
        pdf,
        docx: wordLike('word', 'docx-viewer'),
        documents: wordLike('document', 'doc-viewer'),
        markdown,
        pptx,
        archive,
        sqlite,
        data: dataFile,
        notebook,
        image: imageLike('image-viewer'),
        raster: imageLike('image-viewer'),
        psd: imageLike('image-viewer'),
        tiff: imageLike('image-viewer'),
        drawio: generic('drawio-viewer', 'document'),
    };

    /**
     * Adds `getAiSelection` to every registered viewer that has none, and gives the shared fallback preview a hook.
     * `entryFor` maps registry ids to hooks; unknown viewers (font, media) are left without one.
     */
    function attach(registry, win) {
        for (const entry of registry.all()) {
            if (typeof entry.getAiSelection === 'function') continue;
            const hook = HOOKS[entry.id];
            if (hook) entry.getAiSelection = (ctx, options) => hook(win, ctx, options);
        }
    }

    /** The selection of the preview page (plain text files and other files the fallback shows). */
    const fallbackSelection = (win) => fallbackText(win);

    return { attach, readSelection, headingPath, fallbackSelection, HOOKS };
});
