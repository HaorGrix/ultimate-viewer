/* Profile viewer (.cpuprofile, .heapprofile, .heapsnapshot): a table of the top functions by own time or own bytes, or of the
 * top objects by retained size (with a second table of object counts by constructor for a heap snapshot). Sizes are capped
 * (see profileCore.js) and the page says when a number is own size instead of retained size. Read-only.
 * Loaded as a classic script (window.UVCodeProfileView). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.UVCodeProfileView = factory();
        if (root.UVRegistry) root.UVCodeProfileView.registerWith(root.UVRegistry, () => root);
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const REQUIRED = ['UVViewKit', 'UVProfileCore'];

    function createProfileView(ctx, win) {
        win.UVSkew.need(win, REQUIRED);
        const Kit = win.UVViewKit;
        const t = ctx.t;
        const scope = Kit.createScope(win.document, 'profile-root');
        let tab = 'main';
        let result = null;

        function destroy() {
            scope.destroy();
            result = null;
        }

        const fmtCount = (n) => Math.round(n).toLocaleString('en-US');
        const fmtOwn = (r, value) => (r.unit === 'ms' ? value.toFixed(1) + ' ms' : r.unit === 'bytes' ? Kit.formatBytes(value) : fmtCount(value) + ' ' + t('hits'));

        function table(label, headings, rows) {
            const { el } = scope;
            const head = el('tr', {});
            headings.forEach(([text, numeric]) => head.append(el('th', { scope: 'col', class: numeric ? 'prof-num' : '', text })));
            const body = el('tbody', {});
            rows.forEach((cells) => {
                const tr = el('tr', {});
                cells.forEach(([text, numeric, title]) => tr.append(el('td', { class: numeric ? 'prof-num' : '', title, text })));
                body.append(tr);
            });
            return el('div', { class: 'prof-scroll', tabindex: '0', role: 'region', 'aria-label': label }, el('table', { class: 'prof-table' }, el('caption', { class: 'prof-caption', text: label }), el('thead', {}, head), body));
        }

        function functionRows(r) {
            return r.functions.map((f) => [
                [f.name, false, f.name],
                [(f.url ? f.url.split(/[\\/]/).pop() : t('(native)')) + (f.url ? ':' + f.line : ''), false, f.url ? f.url + ':' + f.line + ':' + f.column : ''],
                [fmtOwn(r, f.own), true],
                [((f.own / r.total) * 100).toFixed(1) + '%', true],
                [fmtOwn(r, f.total), true],
                [fmtCount(f.calls), true],
            ]);
        }

        function draw() {
            const { el, on } = scope;
            const host = scope.rootEl();
            host.textContent = '';
            if (result.error) {
                host.append(el('p', { class: 'views-foot views-foot-top', role: 'alert', text: t(result.error) }));
                return;
            }
            if (result.kind === 'snapshot') {
                const group = el('div', { class: 'views-group', role: 'group', 'aria-label': t('Tables') });
                for (const [key, label] of [['main', t('Top objects')], ['groups', t('By constructor')]]) {
                    const b = el('button', { type: 'button', class: 'tb-btn views-toggle' + (tab === key ? ' tb-primary' : ''), 'aria-pressed': String(tab === key), text: label });
                    on(b, 'click', () => { tab = key; draw(); });
                    group.append(b);
                }
                host.append(el('div', { class: 'views-bar' }, group));
                host.append(el('p', { class: 'views-foot views-foot-top', text: t('{nodes} objects, {edges} references, {size} own size in total.', { nodes: fmtCount(result.nodeCount), edges: fmtCount(result.edgeCount), size: Kit.formatBytes(result.totalSelf) }) + ' ' + (result.retained ? t('Retained size is the memory that would be freed if the object were removed.') : result.note ? t(result.note) : '') }));
                if (tab === 'main') {
                    host.append(table(t('Top objects by {kind} size', { kind: result.retained ? t('retained') : t('own') }),
                        [[t('Object')], [t('Type')], [t('Id'), true], [t('Own size'), true], [result.retained ? t('Retained size') : t('Size'), true]],
                        result.topObjects.map((o) => [[o.name, false, o.name], [o.type], [String(o.id), true], [Kit.formatBytes(o.selfSize), true], [Kit.formatBytes(o.retainedSize), true]])));
                } else {
                    host.append(table(t('Objects by constructor, largest own size first'),
                        [[t('Constructor')], [t('Count'), true], [t('Own size'), true]],
                        result.byConstructor.map((g) => [[g.name, false, g.name], [fmtCount(g.count), true], [Kit.formatBytes(g.selfSize), true]])));
                }
                return;
            }
            const cpu = result.kind === 'cpu';
            host.append(el('p', { class: 'views-foot views-foot-top', text: cpu
                ? t('{n} functions, {samples} samples over {duration}.', { n: fmtCount(result.functionCount), samples: fmtCount(result.sampleCount), duration: (result.durationMs / 1000).toFixed(2) + ' s' })
                : t('{n} functions, {size} allocated in total.', { n: fmtCount(result.functionCount), size: Kit.formatBytes(result.total) }) }));
            host.append(table(cpu ? t('Top functions by own time') : t('Top functions by own size'),
                [[t('Function')], [t('Location')], [cpu ? t('Own time') : t('Own size'), true], [t('Share'), true], [cpu ? t('Total time') : t('Total size'), true], [t('Calls'), true]],
                functionRows(result)));
            if (result.functionCount > result.functions.length) host.append(el('p', { class: 'views-foot', role: 'note', text: t('Only the top {n} functions are listed.', { n: result.functions.length }) }));
        }

        async function render() {
            destroy();
            const text = Kit.readText(win, ctx.fileData.bytes);
            result = win.UVProfileCore.parseProfile(ctx.fileData.originalExt, text);
            tab = 'main';
            ctx.showPane('profile-viewer');
            draw();
        }

        return { render, destroy };
    }

    function registerWith(registry, getWin) {
        let view = null;
        const get = (ctx) => {
            if (!view) view = createProfileView(ctx, getWin());
            return view;
        };
        const extensions = getWin().UVViewTypes ? getWin().UVViewTypes.BY_VIEW.profile : [];
        const detect = (ctx) => (getWin().UVViewKit && getWin().UVViewKit.ownsFile(getWin(), ctx, extensions) ? 'profile' : null);
        registry.register({
            id: 'profile',
            extensions,
            kinds: ['profile'],
            paneId: 'profile-viewer',
            detect,
            detectText: detect,
            extensionFor: (kind, current) => current,
            render: (ctx) => get(ctx).render(),
            destroy: () => view && view.destroy(),
        });
    }

    return { createProfileView, registerWith };
});
