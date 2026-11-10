/* HTTP request file viewer (.http, .rest): a list of the requests in the file, each with its method, address, headers and
 * body. It never sends anything and never fills in {{variables}}; response scripts are shown, not run. Read-only.
 * Parsing is in httpCore.js. Loaded as a classic script (window.UVHttpView). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.UVHttpView = factory();
        if (root.UVRegistry) root.UVHttpView.registerWith(root.UVRegistry, () => root);
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const REQUIRED = ['UVViewKit', 'UVHttpCore'];

    function createHttpView(ctx, win) {
        win.UVSkew.need(win, REQUIRED);
        const Kit = win.UVViewKit;
        const t = ctx.t;
        const scope = Kit.createScope(win.document, 'http-root');
        let model = null;

        function destroy() {
            scope.destroy();
            model = null;
        }

        function requestCard(request, index) {
            const { el } = scope;
            const title = request.name || request.url;
            const card = el('details', { class: 'http-card', open: index < 5 ? '' : undefined });
            card.append(el('summary', { class: 'http-summary' },
                el('span', { class: 'http-method', text: request.method }), el('span', { class: 'http-url', text: request.url }),
                el('span', { class: 'http-line', text: t('line {n}', { n: request.line }) })));
            const body = el('div', { class: 'http-detail' });
            if (request.name) body.append(el('p', { class: 'http-name', text: title }));
            if (request.comments.length) body.append(el('p', { class: 'views-note', text: request.comments.join(' ') }));
            if (request.version) body.append(el('p', { class: 'views-note', text: request.version }));
            if (request.headers.length) {
                const dl = el('dl', { class: 'http-headers', 'aria-label': t('Headers') });
                request.headers.forEach((h) => dl.append(el('dt', { text: h.name }), el('dd', { text: h.value })));
                body.append(el('h3', { class: 'http-h', text: t('Headers') }), dl);
                if (request.headerCap) body.append(el('p', { class: 'views-note', text: t('More headers follow; only the first {n} are shown.', { n: request.headers.length }) }));
            } else body.append(el('p', { class: 'views-note', text: t('No headers.') }));
            if (request.bodyFile) body.append(el('h3', { class: 'http-h', text: t('Body') }), el('p', { class: 'views-note', text: t('The body is read from the file {name} when the request runs; it is not read here.', { name: request.bodyFile }) }));
            else if (request.body) {
                body.append(el('h3', { class: 'http-h', text: t('Body') }), el('pre', { class: 'views-source http-body', tabindex: '0', 'aria-label': t('Request body'), text: request.body }));
                if (request.bodyTruncated) body.append(el('p', { class: 'views-note', text: t('The body is long, so only the start is shown.') }));
            }
            if (request.script) body.append(el('h3', { class: 'http-h', text: t('Response script (not run)') }), el('pre', { class: 'views-source http-body', tabindex: '0', 'aria-label': t('Response script'), text: request.script }));
            if (request.variables.length) body.append(el('p', { class: 'views-note', text: t('Variables used (not filled in): {names}', { names: request.variables.join(', ') }) }));
            card.append(body);
            return card;
        }

        async function render() {
            destroy();
            const text = Kit.readText(win, ctx.fileData.bytes);
            model = win.UVHttpCore.parseHttp(text);
            ctx.showPane('http-viewer');
            const { el } = scope;
            const host = scope.rootEl();
            host.append(el('p', { class: 'views-foot views-foot-top', role: 'status', text: t('{n} requests. Nothing is sent from this view.', { n: model.requests.length }) }));
            if (model.variables.length) {
                const dl = el('dl', { class: 'http-headers', 'aria-label': t('Variables defined in the file') });
                model.variables.forEach((v) => dl.append(el('dt', { text: '@' + v.name }), el('dd', { text: v.value })));
                host.append(el('details', { class: 'http-card' }, el('summary', { class: 'http-summary', text: t('Variables defined in the file ({n})', { n: model.variables.length }) }), dl));
            }
            const listEl = el('div', { class: 'http-list', role: 'list', 'aria-label': t('Requests') });
            model.requests.forEach((r, i) => {
                const item = el('div', { role: 'listitem' }, requestCard(r, i));
                listEl.append(item);
            });
            host.append(listEl);
            if (!model.requests.length) host.append(el('p', { class: 'views-foot', role: 'status', text: t('No requests were found in this file.') }));
            const notes = [];
            if (model.skipped) notes.push(t('{n} sections could not be read as a request.', { n: model.skipped }));
            if (model.truncated) notes.push(t('The file has more requests than can be shown.'));
            if (notes.length) host.append(el('p', { class: 'views-foot', role: 'note', text: notes.join(' ') }));
        }

        return { render, destroy };
    }

    function registerWith(registry, getWin) {
        let view = null;
        const get = (ctx) => {
            if (!view) view = createHttpView(ctx, getWin());
            return view;
        };
        const extensions = getWin().UVViewTypes ? getWin().UVViewTypes.BY_VIEW.http : [];
        const detect = (ctx) => (getWin().UVViewKit && getWin().UVViewKit.ownsFile(getWin(), ctx, extensions) ? 'httpfile' : null);
        registry.register({
            id: 'httpfile',
            extensions,
            kinds: ['httpfile'],
            paneId: 'http-viewer',
            detect,
            detectText: detect,
            extensionFor: (kind, current) => current,
            render: (ctx) => get(ctx).render(),
            destroy: () => view && view.destroy(),
        });
    }

    return { createHttpView, registerWith };
});
