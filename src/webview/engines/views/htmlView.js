/* HTML preview (.html, .htm): a Source | Preview switch. The preview is a sandboxed frame with no scripts and no network:
 * the page is sanitised with the bundled DOMPurify first (see htmlCore.js), the frame has an empty sandbox attribute, and the
 * page inside carries a policy that forbids every request. The source view shows the text as it is. Read-only.
 * Loaded as a classic script (window.UVHtmlView). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.UVHtmlView = factory();
        if (root.UVRegistry) root.UVHtmlView.registerWith(root.UVRegistry, () => root);
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const REQUIRED = ['UVViewKit', 'UVHtmlCore', 'DOMPurify'];

    function createHtmlView(ctx, win) {
        win.UVSkew.need(win, REQUIRED);
        const Kit = win.UVViewKit;
        const Core = win.UVHtmlCore;
        const t = ctx.t;
        const scope = Kit.createScope(win.document, 'html-root');
        let mode = 'preview';
        let page = null;

        function destroy() {
            scope.destroy();
            page = null;
        }

        function draw() {
            const host = scope.rootEl();
            host.textContent = '';
            const { el, on } = scope;
            const canPreview = page.text.length <= Core.MAX_PREVIEW_CHARS;
            if (!canPreview) mode = 'source';
            const group = el('div', { class: 'views-group', role: 'group', 'aria-label': t('View') });
            for (const [key, label] of [['source', t('Source')], ['preview', t('Preview')]]) {
                const button = el('button', { type: 'button', class: 'tb-btn views-toggle' + (mode === key ? ' tb-primary' : ''), 'aria-pressed': String(mode === key), text: label });
                if (key === 'preview' && !canPreview) button.disabled = true;
                on(button, 'click', () => { mode = key; draw(); });
                group.append(button);
            }
            const notes = [];
            if (mode === 'preview') {
                const built = Core.buildPreview(win.DOMPurify, page.text);
                notes.push(t('Scripts, frames, forms, remote images and links are removed, and nothing is loaded from the network.'));
                if (built.removed > 0) notes.push(t('{n} unsafe parts were removed.', { n: built.removed }));
                const frame = el('iframe', { class: 'views-frame', sandbox: '', title: t('Sanitised page preview'), referrerpolicy: 'no-referrer' });
                frame.srcdoc = built.doc;
                host.append(el('div', { class: 'views-bar' }, group, el('span', { class: 'views-note', role: 'status', text: notes.join(' ') })), frame);
            } else {
                if (!canPreview) notes.push(t('The page is too large to preview, so only the source is shown.'));
                const shown = page.text.length > Core.MAX_SOURCE_CHARS ? page.text.slice(0, Core.MAX_SOURCE_CHARS) : page.text;
                if (shown.length < page.text.length) notes.push(t('Only the first {n} characters are shown.', { n: Core.MAX_SOURCE_CHARS }));
                host.append(
                    el('div', { class: 'views-bar' }, group, el('span', { class: 'views-note', role: 'status', text: notes.join(' ') })),
                    el('pre', { class: 'views-source', tabindex: '0', 'aria-label': t('HTML source'), text: shown }),
                );
            }
        }

        async function render() {
            destroy();
            page = { text: Kit.readText(win, ctx.fileData.bytes) };
            mode = 'preview';
            ctx.showPane('html-viewer');
            draw();
        }

        return { render, destroy, capture: () => ({ mode }), restore: (state) => { if (state && (state.mode === 'source' || state.mode === 'preview') && page) { mode = state.mode; draw(); } } };
    }

    function registerWith(registry, getWin) {
        let view = null;
        const get = (ctx) => {
            if (!view) view = createHtmlView(ctx, getWin());
            return view;
        };
        const extensions = getWin().UVViewTypes ? getWin().UVViewTypes.BY_VIEW.html : [];
        const detect = (ctx) => (getWin().UVViewKit && getWin().UVViewKit.ownsFile(getWin(), ctx, extensions) ? 'htmlpreview' : null);
        registry.register({
            id: 'htmlpreview',
            extensions,
            kinds: ['htmlpreview'],
            paneId: 'html-viewer',
            detect,
            detectText: detect,
            extensionFor: (kind, current) => current,
            render: (ctx) => get(ctx).render(),
            destroy: () => view && view.destroy(),
            captureState: () => (view ? view.capture() : null),
            restoreState: (state) => view && view.restore(state),
        });
    }

    return { createHtmlView, registerWith };
});
