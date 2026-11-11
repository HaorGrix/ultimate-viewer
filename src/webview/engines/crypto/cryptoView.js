/* Certificates and keys viewer: draws the model from analyze.js as headed sections with label and value rows. Every value
 * from the file goes in as text (textContent), never as markup. Private key material never reaches this layer; the model
 * carries only "private key present (not shown)" with algorithm and size. Read only; no network access.
 * Loaded as a classic script (window.UVKeysView) and registers itself with UVRegistry. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.UVKeysView = factory();
        if (root.UVRegistry) root.UVKeysView.registerWith(root.UVRegistry, () => root);
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const EXTENSIONS = ['pem', 'crt', 'cer', 'csr', 'der', 'p12', 'pfx', 'jks', 'pub', 'gpg', 'pgp', 'asc', 'sops', 'age', 'jwt'];
    const TONE_LABEL = { ok: 'Good', warn: 'Warning', bad: 'Problem', info: 'Note' };

    function createKeysView(ctx, win) {
        const doc = win.document;
        const t = ctx.t;
        const rootEl = () => doc.getElementById('crypto-root');
        let epoch = 0;
        let pendingScroll = 0;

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
            const r = rootEl();
            if (r) r.textContent = '';
        }

        function itemNode(item, index) {
            const id = 'crypto-h-' + index;
            const section = el('section', { class: 'crypto-item', 'aria-labelledby': id });
            section.append(el('h2', { id, class: 'crypto-h', text: t(item.heading) }));
            if (item.status) {
                const tone = TONE_LABEL[item.status.tone] ? item.status.tone : 'info';
                section.classList.add('crypto-tone-' + tone);
                section.append(el('p', { class: 'crypto-status', text: t(TONE_LABEL[tone]) + ': ' + t(item.status.text) }));
            }
            if (item.rows.length) {
                const list = el('dl', { class: 'crypto-dl' });
                item.rows.forEach((r) => {
                    list.append(el('dt', { text: r.k ? t(r.k) : '' }), el('dd', { class: r.mono ? 'crypto-mono' : '', text: r.v }));
                });
                section.append(list);
            }
            if (item.lines.length) {
                const ul = el('ul', { class: 'crypto-lines' });
                item.lines.forEach((l) => ul.append(el('li', { text: l })));
                section.append(ul);
            }
            item.notes.forEach((n) => section.append(el('p', { class: 'crypto-note', text: t(n) })));
            return section;
        }

        async function render() {
            const mine = ++epoch;
            const r = rootEl();
            r.textContent = '';
            ctx.showPane('crypto-viewer');
            win.UVSkew.need(win, ['UVKeysAnalyze']);
            const bytes = ctx.fileData.bytes;
            if (!bytes) throw new Error(t('The file content is not available.'));
            const model = await win.UVKeysAnalyze.analyze(bytes, {});
            if (mine !== epoch) return;
            const head = el('header', { class: 'crypto-head' }, el('h1', { class: 'crypto-title', text: t(model.title) }));
            head.append(el('p', { class: 'crypto-note', text: t('Read only. Nothing is sent anywhere. Private keys and secret values are never shown.') }));
            r.append(head);
            if (model.error) {
                r.append(el('p', { class: 'crypto-error', role: 'alert', text: t(model.error) }));
            }
            const body = el('div', { class: 'crypto-body', tabindex: '0', role: 'region', 'aria-label': t('Certificates and keys details') });
            model.items.forEach((item, i) => body.append(itemNode(item, i)));
            model.notes.forEach((n) => body.append(el('p', { class: 'crypto-note', text: t(n) })));
            r.append(body);
            body.scrollTop = pendingScroll;
            pendingScroll = 0;
        }

        function capture() {
            const body = rootEl() && rootEl().querySelector('.crypto-body');
            return body ? { scroll: body.scrollTop } : null;
        }

        function restore(state) {
            pendingScroll = state && Number.isFinite(state.scroll) ? state.scroll : 0;
            const body = rootEl() && rootEl().querySelector('.crypto-body');
            if (body) body.scrollTop = pendingScroll;
        }

        return { render, destroy, capture, restore };
    }

    /** Looks for the content when the extension is the only clue: PEM and text keys sniff as text, DER and key stores as binary. */
    function claims(ctx) {
        const ext = String(ctx.fileData.ext || ctx.fileData.originalExt || '').toLowerCase();
        const bytes = ctx.fileData.bytes;
        // .key is also Keynote, a zip: only a file that is not a zip is a key here.
        const keyFile = ext === 'key' && Boolean(bytes) && !(bytes[0] === 0x50 && bytes[1] === 0x4b);
        return (EXTENSIONS.includes(ext) || keyFile) && Boolean(bytes) ? 'crypto' : null;
    }

    function registerWith(registry, getWin) {
        let view = null;
        const get = (ctx) => {
            if (!view) view = createKeysView(ctx, getWin());
            return view;
        };
        registry.register({
            id: 'crypto',
            extensions: EXTENSIONS,
            kinds: ['crypto'],
            paneId: 'crypto-viewer',
            detect: (ctx) => claims(ctx),
            detectText: (ctx) => claims(ctx),
            extensionFor: (kind, current) => current,
            render: (ctx) => get(ctx).render(),
            destroy: () => view && view.destroy(),
            captureState: () => (view ? view.capture() : null),
            restoreState: (state) => view && view.restore(state),
        });
    }

    return { createKeysView, registerWith, EXTENSIONS };
});
