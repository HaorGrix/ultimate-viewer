/* The "we can always show something" page. When a file has no viewer, or its viewer cannot open it, this
 * shows what the file is, why, a text or hex preview and buttons to open it another way. It never shows
 * an error title. Loaded as a classic script (window.UVFallback) and in Node tests via module.exports.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVFallback = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const TEXT_STEP = 200 * 1024;
    const HEX_STEP = 4096;

    /** Human readable size, for example 1536 -> "1.5 KB". */
    function formatSize(bytes) {
        if (!Number.isFinite(bytes) || bytes < 0) return '';
        if (bytes < 1024) return `${bytes} B`;
        const units = ['KB', 'MB', 'GB'];
        let value = bytes / 1024;
        let unit = 0;
        while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit++; }
        return `${Number(value.toFixed(value < 10 ? 1 : 0))} ${units[unit]}`;
    }

    /** Decodes a slice of `bytes` as UTF-8 (or UTF-16 with a byte order mark). */
    function decodeText(bytes, offset, length) {
        const slice = bytes.subarray(offset, offset + length);
        const utf16 = slice.length >= 2 && ((slice[0] === 0xff && slice[1] === 0xfe) || (slice[0] === 0xfe && slice[1] === 0xff));
        const label = utf16 ? (slice[0] === 0xff ? 'utf-16le' : 'utf-16be') : 'utf-8';
        return new TextDecoder(label).decode(slice);
    }

    /** Pretty-prints JSON when the text is valid JSON, otherwise returns it unchanged. */
    function prettyJson(text) {
        try { return JSON.stringify(JSON.parse(text), null, 2); } catch { return text; }
    }

    /**
     * Fills the fallback page.
     * @param {Document} doc
     * @param {object} options { title, label, size, reason, bytes, mode: 'text'|'hex'|'none', isJson, t, hexDump, actions }
     */
    function show(doc, options) {
        const $ = (id) => doc.getElementById(id);
        const t = options.t;
        $('fallback-title').textContent = options.title;
        const message = $('fallback-message');
        message.textContent = options.reason || t('There is no dedicated viewer for this kind of file, so here is a preview.');

        const facts = $('fallback-facts');
        facts.textContent = '';
        const add = (label, value) => {
            if (!value) return;
            const dt = doc.createElement('dt');
            dt.textContent = t(label);
            const dd = doc.createElement('dd');
            dd.textContent = value;
            facts.append(dt, dd);
        };
        add('Type', options.label);
        add('Size', formatSize(options.size));

        const preview = $('fallback-preview');
        const more = $('fallback-more');
        preview.textContent = '';
        more.classList.add('hidden');
        more.onclick = null;

        const bytes = options.bytes;
        if (!bytes || !bytes.length || options.mode === 'none') {
            preview.classList.add('hidden');
        } else if (options.mode === 'text') {
            preview.classList.remove('hidden');
            preview.setAttribute('aria-label', t('Text preview'));
            preview.setAttribute('data-mode', 'text');
            let shown = Math.min(TEXT_STEP, bytes.length);
            const paint = () => {
                const text = decodeText(bytes, 0, shown);
                preview.textContent = options.isJson && shown >= bytes.length ? prettyJson(text) : text;
                const more_ = shown < bytes.length;
                more.classList.toggle('hidden', !more_);
            };
            more.textContent = t('Show more');
            more.onclick = () => { shown = Math.min(bytes.length, shown + TEXT_STEP); paint(); };
            paint();
        } else {
            preview.classList.remove('hidden');
            preview.setAttribute('aria-label', t('Hex preview'));
            preview.setAttribute('data-mode', 'hex');
            let shown = Math.min(HEX_STEP, bytes.length);
            const paint = () => {
                preview.textContent = options.hexDump(bytes, { offset: 0, length: shown });
                more.classList.toggle('hidden', shown >= bytes.length);
            };
            more.textContent = t('Show more');
            more.onclick = () => { shown = Math.min(bytes.length, shown + HEX_STEP * 4); paint(); };
            paint();
        }

        $('fb-open-text').onclick = options.actions.openAsText;
        const hexButton = $('fb-open-hex');
        if (hexButton) {
            hexButton.classList.toggle('hidden', !options.canOpenHex);
            hexButton.onclick = options.actions.openHex || null;
        }
        $('fb-open-external').onclick = options.actions.openExternal;
        $('fb-reveal').onclick = options.actions.reveal;
    }

    /** Line height of the preview in pixels. */
    function previewLineHeight(doc, preview) {
        const value = parseFloat(doc.defaultView.getComputedStyle(preview).lineHeight);
        return value > 0 ? value : 20;
    }

    /**
     * Selects a line (or lines) in the text preview and scrolls to it, loading more of the file when the line is further down.
     * Returns { ok: true } or { ok: false, total } with the number of lines the file has.
     * @param {Document} doc
     * @param {{line: number, endLine?: number, column?: number}} location
     */
    function goToLine(doc, location) {
        const preview = doc.getElementById('fallback-preview');
        const more = doc.getElementById('fallback-more');
        if (!preview || preview.classList.contains('hidden') || preview.getAttribute('data-mode') !== 'text') return { ok: false, total: 0 };
        const lines = () => (preview.textContent.length === 0 ? 1 : preview.textContent.replace(/\n$/, '').split('\n').length);
        for (let guard = 0; guard < 4096 && lines() < location.line && !more.classList.contains('hidden'); guard++) more.click();
        const total = lines();
        if (location.line > total) return { ok: false, total };
        const textNode = preview.firstChild;
        const text = preview.textContent;
        let start = 0;
        for (let current = 1; current < location.line; current++) start = text.indexOf('\n', start) + 1;
        const last = Math.min(location.endLine === undefined ? location.line : location.endLine, total);
        let end = start;
        for (let current = location.line; current <= last; current++) {
            const next = text.indexOf('\n', end);
            end = next < 0 ? text.length : next;
            if (current < last && next >= 0) end += 1;
        }
        if (location.column !== undefined && location.endLine === undefined) start = Math.min(end, start + location.column - 1);
        preview.focus({ preventScroll: true });
        if (textNode) {
            const range = doc.createRange();
            range.setStart(textNode, start);
            range.setEnd(textNode, end);
            const selection = doc.defaultView.getSelection();
            selection.removeAllRanges();
            selection.addRange(range);
        }
        preview.scrollTop = Math.max(0, (location.line - 3) * previewLineHeight(doc, preview));
        return { ok: true, total };
    }

    /** The line at the top of the text preview, or 0 when the page shows no text preview. */
    function topLine(doc) {
        const preview = doc.getElementById('fallback-preview');
        if (!preview || preview.classList.contains('hidden') || preview.getAttribute('data-mode') !== 'text') return 0;
        return Math.floor(preview.scrollTop / previewLineHeight(doc, preview)) + 1;
    }

    /**
     * The reason to show for an error from a viewer. Messages the viewer wrote itself are kept; the wording of a program
     * error ("Cannot read properties of undefined", "Unexpected token", "is not a function") means nothing to a reader,
     * so it becomes one plain sentence and the detail stays in the console.
     */
    function plainReason(message, t) {
        const text = String(message == null ? '' : message).trim();
        const internal = /^(TypeError|RangeError|ReferenceError|SyntaxError|URIError)\b|Cannot read propert|Cannot set propert|is not a function|is not defined|is not iterable|undefined|Unexpected (token|end)|Invalid (array|string) length|out of memory|Maximum call stack|NaN\b|\[object |typed array length|outside the bounds|out of bounds|^THREE\.|Record 0x|\b0x[0-9a-f]+\b|JSON at position|after JSON|after property|end of central directory|Unexpected non-whitespace/i.test(text);
        if (!text) return t('The file could not be read.');
        if (/disk image is malformed|not a readable SQLite database|file is not a database|database or disk is full/i.test(text)) return t('The database is damaged or incomplete, so its tables cannot be read.');
        if (/Corrupted zip|central dir|end of central directory|invalid block type|unexpected EOF|incorrect header check|invalid (distance|code|stored)/i.test(text)) return t('The compressed data is damaged or incomplete.');
        if (internal) return t('The contents are not what this type of file should hold, or are damaged. Check that the file is complete.');
        return text;
    }

    return { show, formatSize, plainReason, decodeText, prettyJson, goToLine, topLine };
});
