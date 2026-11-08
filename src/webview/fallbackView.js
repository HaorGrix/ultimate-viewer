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
        if (!bytes || options.mode === 'none') {
            preview.classList.add('hidden');
        } else if (options.mode === 'text') {
            preview.classList.remove('hidden');
            preview.setAttribute('aria-label', t('Text preview'));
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

    return { show, formatSize, decodeText, prettyJson };
});
