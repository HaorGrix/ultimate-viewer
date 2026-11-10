/* Legacy documents viewer: Word 97, PowerPoint 97, Outlook messages, e-books, Visio, iWork bundles, mailboxes, calendars and
 * contacts. Draws the display model from readers.js (title, properties, notes about what is not decoded, cover and images,
 * sections or cards). Everything from the file is inserted as text; images are checked by content type and shown from blob
 * URLs. Calendars, contacts and mailboxes keep their raw text one button away. Loaded as a classic script (window.UVLegacyView). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else {
        root.UVLegacyView = factory();
        if (root.UVRegistry) root.UVLegacyView.registerWith(root.UVRegistry, () => root);
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MAX_BLOCKS = 20000;
    const MAX_ROWS = 2000;
    const OPEN_SECTIONS = 3;

    function createLegacyView(ctx, win) {
        const doc = win.document;
        const t = ctx.t;
        const rootEl = () => doc.getElementById('legacy-root');
        let urls = [];
        let epoch = 0;
        let rawShown = false;

        const el = (tag, props, ...children) => {
            const node = doc.createElement(tag);
            Object.entries(props || {}).forEach(([k, v]) => {
                if (k === 'class') node.className = v;
                else if (k === 'text') node.textContent = v;
                else node.setAttribute(k, v);
            });
            children.forEach((c) => node.append(c));
            return node;
        };

        function destroy() {
            epoch++;
            urls.forEach((u) => win.URL.revokeObjectURL(u));
            urls = [];
            rawShown = false;
            const r = rootEl();
            if (r) r.textContent = '';
        }

        const size = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : n >= 1024 ? Math.round(n / 1024) + ' KB' : n + ' B');

        function dl(rows) {
            const list = el('dl', { class: 'legacy-dl' });
            rows.forEach(([k, v]) => list.append(el('dt', { text: t(k) }), el('dd', { text: v })));
            return list;
        }

        function attachmentList(list) {
            const ul = el('ul', { class: 'legacy-attachments', 'aria-label': t('Attachments') });
            list.slice(0, 500).forEach((a) => ul.append(el('li', { text: a.name + (a.size ? ' (' + size(a.size) + ')' : '') })));
            return ul;
        }

        function table(rows) {
            const tbl = el('table', { class: 'legacy-table' });
            const body = el('tbody');
            rows.slice(0, MAX_ROWS).forEach((row) => {
                const tr = el('tr');
                row.forEach((cell) => tr.append(el('td', { text: cell })));
                body.append(tr);
            });
            tbl.append(body);
            return tbl;
        }

        function renderBlocks(container, blocks, budget) {
            for (const b of blocks) {
                if (budget.left <= 0) return false;
                budget.left--;
                if (b.type === 'p') container.append(el('p', { class: 'legacy-p', text: b.text }));
                else if (b.type === 'table') container.append(table(b.rows));
                else if (b.type === 'break') container.append(el('hr', { class: 'legacy-break' }));
            }
            return true;
        }

        function renderSections(sections, budget) {
            const wrap = el('div', { class: 'legacy-sections' });
            const single = sections.length === 1 && !sections[0].title;
            sections.forEach((s, i) => {
                if (single) { renderBlocks(wrap, s.blocks, budget); return; }
                const details = el('details', { class: 'legacy-section' });
                if (i < OPEN_SECTIONS) details.setAttribute('open', '');
                details.append(el('summary', { text: s.title || t('Section {n}', { n: i + 1 }) }));
                const inner = el('div', { class: 'legacy-section-body' });
                if (s.blocks.length === 0) inner.append(el('p', { class: 'legacy-note', text: t('No text.') }));
                renderBlocks(inner, s.blocks, budget);
                details.append(inner);
                wrap.append(details);
            });
            return wrap;
        }

        function renderItems(items) {
            const wrap = el('div', { class: 'legacy-items', role: 'list', 'aria-label': t('Entries') });
            items.forEach((item, i) => {
                const card = el('details', { class: 'legacy-card', role: 'listitem' });
                if (items.length <= 3) card.setAttribute('open', '');
                card.append(el('summary', { text: item.title || t('Entry {n}', { n: i + 1 }) }));
                const inner = el('div', { class: 'legacy-card-body' });
                if (item.fields.length > 0) inner.append(dl(item.fields));
                if (item.body) inner.append(el('pre', { class: 'legacy-body', text: item.body }));
                if (item.attachments.length > 0) inner.append(attachmentList(item.attachments));
                if (item.note) inner.append(el('p', { class: 'legacy-note', text: t(item.note) }));
                card.append(inner);
                wrap.append(card);
            });
            return wrap;
        }

        function image(img) {
            const mime = /^image\/(png|jpeg|gif|webp)$/.test(img.mime) ? img.mime : '';
            if (!mime) return null;
            const url = win.URL.createObjectURL(new win.Blob([img.bytes], { type: mime }));
            urls.push(url);
            const figure = el('figure', { class: 'legacy-figure' });
            figure.append(el('img', { src: url, alt: img.name, class: 'legacy-img' }), el('figcaption', { text: img.name }));
            return figure;
        }

        function build(model) {
            const frag = doc.createDocumentFragment();
            const head = el('header', { class: 'legacy-head' });
            head.append(el('h1', { class: 'legacy-title', text: model.title || t(model.label) }));
            head.append(el('p', { class: 'legacy-kind', text: t(model.label) }));
            frag.append(head);
            if (model.meta.length > 0) frag.append(dl(model.meta));
            model.notes.forEach((n) => frag.append(el('p', { class: 'legacy-note', role: 'note', text: t(n) })));
            model.images.slice(0, 24).forEach((img) => { const f = image(img); if (f) frag.append(f); });
            if (model.attachments.length > 0) {
                frag.append(el('h2', { class: 'legacy-h2', text: t('Attachments') }), attachmentList(model.attachments));
                frag.append(el('p', { class: 'legacy-note', text: t('Attachments are listed only; they are not opened.') }));
            }
            const content = el('div', { class: 'legacy-content' });
            const budget = { left: MAX_BLOCKS };
            if (model.sections.length > 0) content.append(renderSections(model.sections, budget));
            if (model.items.length > 0) content.append(renderItems(model.items));
            if (budget.left <= 0) content.append(el('p', { class: 'legacy-note', text: t('The text is cut here; the file has more.') }));
            if (model.sections.length === 0 && model.items.length === 0 && model.images.length === 0) content.append(el('p', { class: 'legacy-note', text: t('No text was found in this file.') }));
            if (model.raw !== null) {
                const toggle = el('button', { type: 'button', class: 'legacy-raw-toggle', 'aria-pressed': 'false', text: t('Show raw text') });
                const pre = el('pre', { class: 'legacy-raw', tabindex: '0', 'aria-label': t('Raw text') });
                pre.textContent = model.raw;
                pre.hidden = true;
                toggle.addEventListener('click', () => {
                    rawShown = !rawShown;
                    pre.hidden = !rawShown;
                    content.hidden = rawShown;
                    toggle.setAttribute('aria-pressed', String(rawShown));
                    toggle.textContent = rawShown ? t('Show cards') : t('Show raw text');
                });
                frag.append(toggle, pre);
            }
            frag.append(content);
            return frag;
        }

        async function render() {
            const bytes = ctx.fileData.bytes;
            if (!bytes) throw new Error('No file content loaded');
            win.UVSkew.need(win, ['UVLegacy']);
            destroy();
            const my = epoch;
            const model = await win.UVLegacy.read(ctx.fileData.ext, bytes, { JSZip: win.JSZip, parseEml: win.UVFormats.parseEml });
            if (my !== epoch) return;
            const r = rootEl();
            r.textContent = '';
            r.append(build(model));
            ctx.showPane('legacy-viewer');
        }

        return { render, destroy };
    }

    function registerWith(registry, getWin) {
        let view = null;
        const get = (ctx) => {
            if (!view) view = createLegacyView(ctx, getWin());
            return view;
        };
        registry.register({
            id: 'legacy',
            extensions: getWin().UVLegacyDetect ? getWin().UVLegacyDetect.EXTENSIONS : [],
            kinds: ['legacy'],
            extensionFor: (kind, currentExt) => (getWin().UVLegacyDetect && getWin().UVLegacyDetect.EXTENSIONS.includes(kind) ? kind : currentExt),
            paneId: 'legacy-viewer',
            render: (ctx) => get(ctx).render(),
            destroy: () => view && view.destroy(),
        });
    }

    return { createLegacyView, registerWith };
});
