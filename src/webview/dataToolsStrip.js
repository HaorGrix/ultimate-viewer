/* Tools strip of the spreadsheet viewer: a Profile button that shows the data profile of the open sheet, and, for CSV
 * and TSV files, a Format button with the encoding, separator, quote and header-row choices (csvDialect.js). The strip
 * is built here and inserted after the toolbar, so the toolbar markup stays unchanged. A choice other than the
 * defaults re-reads the file and shows it read-only; the file itself is never rewritten.
 * Loaded as a classic script (window.UVDataToolsStrip) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVDataToolsStrip = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const ENCODING_LABELS = {
        auto: 'Automatic', 'utf-8': 'UTF-8', 'utf-16le': 'UTF-16 LE', 'utf-16be': 'UTF-16 BE', 'windows-1252': 'Windows-1252 (Western)', 'windows-1250': 'Windows-1250 (Central European)',
        'windows-1251': 'Windows-1251 (Cyrillic)', 'iso-8859-2': 'ISO-8859-2', 'iso-8859-15': 'ISO-8859-15', 'koi8-r': 'KOI8-R', gbk: 'GBK (Chinese)', gb18030: 'GB18030 (Chinese)',
        big5: 'Big5 (Chinese)', shift_jis: 'Shift_JIS (Japanese)', 'euc-jp': 'EUC-JP (Japanese)', 'euc-kr': 'EUC-KR (Korean)',
    };
    const DELIMITER_LABELS = { auto: 'Automatic', comma: 'Comma', semicolon: 'Semicolon', tab: 'Tab', pipe: 'Pipe', custom: 'Other character' };
    const QUOTE_LABELS = { double: 'Double quote', single: 'Single quote', none: 'No quote character' };
    const HEADER_LABELS = { auto: 'Automatic', yes: 'Yes', no: 'No' };

    /**
     * @param {Document} doc
     * @param {{ t: Function, dialect: object, anchor: Element, isDelimited: () => boolean, getDialect: () => object, setDialect: (d: object) => Promise<void>, runProfile: () => Promise<object>, say: (text: string) => void }} hooks
     */
    function create(doc, hooks) {
        const t = hooks.t;
        const D = () => doc.defaultView.UVCsvDialect;
        const el = (tag, props, ...kids) => {
            const n = doc.createElement(tag);
            Object.entries(props || {}).forEach(([k, v]) => { if (k === 'text') n.textContent = v; else if (k === 'class') n.className = v; else n.setAttribute(k, String(v)); });
            kids.forEach((k) => n.append(k));
            return n;
        };
        const select = (id, label, values, labels, current) => {
            const s = el('select', { id, class: 'st-select' });
            values.forEach((v) => s.append(Object.assign(el('option', { value: v }), { textContent: t(labels[v] || v), selected: v === current })));
            return el('label', { class: 'st-field', for: id }, el('span', { text: t(label) }), s);
        };

        const root = el('div', { id: 'sheet-tools', class: 'st-strip' });
        const buttons = el('div', { class: 'st-buttons', role: 'group', 'aria-label': t('Sheet tools') });
        const profileBtn = el('button', { type: 'button', class: 'tb-btn', 'aria-expanded': 'false', 'aria-controls': 'sheet-profile', text: t('Profile') });
        const formatBtn = el('button', { type: 'button', class: 'tb-btn', 'aria-expanded': 'false', 'aria-controls': 'sheet-format', text: t('Format') });
        const live = el('span', { class: 'st-live', role: 'status', 'aria-live': 'polite' });
        buttons.append(profileBtn, formatBtn, live);
        const profilePanel = el('section', { id: 'sheet-profile', class: 'st-panel hidden', tabindex: '0', 'aria-label': t('Data profile') });
        const formatPanel = el('section', { id: 'sheet-format', class: 'st-panel hidden', 'aria-label': t('Text file format') });
        root.append(buttons, formatPanel, profilePanel);
        hooks.anchor.after(root);

        let profileToken = 0;
        const toggle = (btn, panel, open) => {
            const next = open === undefined ? panel.classList.contains('hidden') : open;
            panel.classList.toggle('hidden', !next);
            btn.setAttribute('aria-expanded', String(next));
            return next;
        };

        async function showProfile() {
            const token = ++profileToken;
            profilePanel.replaceChildren(el('p', { role: 'status', class: 'dp-note', text: t('Reading rows...') }));
            try {
                const result = await hooks.runProfile();
                if (token !== profileToken) return;
                const view = doc.defaultView.UVProfileView;
                if (!view) throw new Error(t('The profile is not available. Reload the window.'));
                view.render(doc, profilePanel, result, (k, v) => t(k, v));
            } catch (error) {
                if (token === profileToken) profilePanel.replaceChildren(el('p', { role: 'alert', class: 'dp-note', text: String((error && error.message) || error) }));
            }
        }
        profileBtn.addEventListener('click', () => { if (toggle(profileBtn, profilePanel)) void showProfile(); });

        function buildFormat() {
            const d = D().defaults();
            const cur = hooks.getDialect();
            formatPanel.replaceChildren();
            const enc = select('st-encoding', 'Encoding', D().ENCODINGS, ENCODING_LABELS, cur.encoding);
            const del = select('st-delimiter', 'Separator', ['auto', 'comma', 'semicolon', 'tab', 'pipe', 'custom'], DELIMITER_LABELS, cur.delimiter);
            const custom = el('input', { id: 'st-custom', class: 'st-input', type: 'text', maxlength: '1', 'aria-label': t('Other separator character'), value: cur.custom });
            const quo = select('st-quote', 'Quote', Object.keys(D().QUOTES), QUOTE_LABELS, cur.quote);
            const hdr = select('st-header', 'First row is a header', ['auto', 'yes', 'no'], HEADER_LABELS, cur.header);
            const reset = el('button', { type: 'button', class: 'tb-btn', text: t('Reset to automatic') });
            const note = el('p', { class: 'dp-note', text: t('These choices only change how the file is read. The file is shown read-only and is never rewritten.') });
            const read = () => D().sanitize({
                encoding: enc.querySelector('select').value, delimiter: del.querySelector('select').value, custom: custom.value,
                quote: quo.querySelector('select').value, header: hdr.querySelector('select').value,
            });
            const apply = () => { custom.disabled = del.querySelector('select').value !== 'custom'; void hooks.setDialect(read()); };
            [enc, del, quo, hdr].forEach((f) => f.querySelector('select').addEventListener('change', apply));
            custom.addEventListener('change', apply);
            custom.disabled = cur.delimiter !== 'custom';
            reset.addEventListener('click', () => { void hooks.setDialect(d).then(buildFormat); });
            formatPanel.append(enc, del, custom, quo, hdr, reset, note);
        }
        formatBtn.addEventListener('click', () => { if (toggle(formatBtn, formatPanel)) buildFormat(); });

        return {
            /** Shows or hides the Format button for the open file. */
            update() { formatBtn.classList.toggle('hidden', !hooks.isDelimited()); if (!hooks.isDelimited()) toggle(formatBtn, formatPanel, false); },
            say(text) { live.textContent = text; },
            /** Closes the profile, which is out of date after the file is read again. */
            invalidate() { profileToken++; toggle(profileBtn, profilePanel, false); },
            destroy() { profileToken++; root.remove(); },
        };
    }

    return { create, ENCODING_LABELS };
});
