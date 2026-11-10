/* Package and disk image viewer: shows the result of UVPkgCore as an information list, filterable tables, short text
 * previews and honest notes. Everything from the file is inserted as text. Loaded as a classic script (window.UVPkgView). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.UVPkgView = factory();
        if (root.UVRegistry) root.UVPkgView.registerWith(root.UVRegistry, () => root);
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** Rows drawn at once; "Show more" adds the next batch. */
    const BATCH = 500;
    let sectionCounter = 0;

    function createPkgView(ctx, win) {
        const doc = win.document;
        const t = ctx.t;
        const rootEl = () => doc.getElementById('pkg-root');
        let listeners = [];
        let epoch = 0;

        const el = (tag, props, ...children) => {
            const node = doc.createElement(tag);
            Object.entries(props || {}).forEach(([k, v]) => {
                if (k === 'class') node.className = v;
                else if (k === 'text') node.textContent = v;
                else if (k.startsWith('on')) { node.addEventListener(k.slice(2), v); listeners.push([node, k.slice(2), v]); } else node.setAttribute(k, v);
            });
            children.forEach((c) => node.append(c));
            return node;
        };

        function destroy() {
            epoch++;
            for (const [node, type, fn] of listeners) node.removeEventListener(type, fn);
            listeners = [];
            const r = rootEl();
            if (r) r.textContent = '';
        }

        function renderTable(section) {
            const id = 'pkg-section-' + ++sectionCounter;
            const heading = el('h3', { id: id + '-title', class: 'pkg-heading', text: t(section.title) + ' (' + section.total + ')' });
            const wrap = el('section', { class: 'pkg-section', 'aria-labelledby': id + '-title' }, heading);
            if (!section.rows.length) {
                wrap.append(el('p', { class: 'pkg-empty', text: t('Nothing to show.') }));
                return wrap;
            }
            const body = el('tbody');
            const status = el('p', { class: 'pkg-status', role: 'status', 'aria-live': 'polite' });
            const more = el('button', { type: 'button', class: 'pkg-more', text: t('Show more') });
            let matches = section.rows;
            let shown = 0;
            const draw = (reset) => {
                if (reset) { body.textContent = ''; shown = 0; }
                const next = matches.slice(shown, shown + BATCH);
                next.forEach((row) => body.append(el('tr', null, ...row.map((cell) => el('td', { text: cell })))));
                shown += next.length;
                more.hidden = shown >= matches.length;
                status.textContent = t('Showing {shown} of {total}', { shown, total: matches.length }) + (section.truncated ? ' ' + t('(the file has {all} in total; the rest is not listed)', { all: section.total }) : '');
            };
            if (section.rows.length > 10) {
                const input = el('input', { type: 'search', class: 'pkg-filter', 'aria-label': t('Filter {title}', { title: t(section.title) }), placeholder: t('Filter') });
                const onInput = () => {
                    const q = input.value.trim().toLowerCase();
                    matches = q ? section.rows.filter((row) => row.join(' ').toLowerCase().includes(q)) : section.rows;
                    draw(true);
                };
                input.addEventListener('input', onInput);
                listeners.push([input, 'input', onInput]);
                wrap.append(input);
            }
            const head = el('tr', null, ...section.columns.map((c) => el('th', { scope: 'col', text: t(c) })));
            const tableEl = el('table', { class: 'pkg-table' }, el('caption', { class: 'pkg-sr-only', text: t(section.title) }), el('thead', null, head), body);
            const onMore = () => draw(false);
            more.addEventListener('click', onMore);
            listeners.push([more, 'click', onMore]);
            wrap.append(el('div', { class: 'pkg-scroll', tabindex: '0', role: 'region', 'aria-label': t(section.title) }, tableEl), status, more);
            draw(true);
            return wrap;
        }

        function renderResult(container, result) {
            container.append(el('h2', { class: 'pkg-title', text: t(result.title) }), el('p', { class: 'pkg-format', text: t(result.format) }));
            if (result.info.length) {
                const list = el('dl', { class: 'pkg-dl' });
                result.info.forEach(([k, v]) => list.append(el('dt', { text: t(k) }), el('dd', { text: v })));
                container.append(list);
            }
            result.sections.forEach((s) => container.append(renderTable(s)));
            if (result.previews.length) {
                const wrap = el('section', { class: 'pkg-section', 'aria-label': t('Text previews') }, el('h3', { class: 'pkg-heading', text: t('Text previews') }));
                result.previews.forEach((p) => wrap.append(el('details', { class: 'pkg-preview' }, el('summary', { text: p.title }), el('pre', { class: 'pkg-pre', text: p.text }))));
                container.append(wrap);
            }
            if (result.notes.length) {
                const notes = el('ul', { class: 'pkg-notes', 'aria-label': t('What was not decoded') });
                result.notes.forEach((n) => notes.append(el('li', { text: t(n) })));
                container.append(notes);
            }
        }

        async function render() {
            destroy();
            const bytes = ctx.fileData.bytes;
            if (!bytes) throw new Error('No file content loaded');
            const mine = epoch;
            const container = rootEl();
            ctx.showPane('pkg-viewer');
            const outcome = await win.UVPkgCore.open(ctx.fileData.ext, bytes);
            if (mine !== epoch) return;
            if (!outcome.ok) {
                container.append(el('p', { class: 'pkg-error', role: 'alert', text: t(outcome.message) }));
                return;
            }
            renderResult(container, outcome.result);
        }

        return { render, destroy };
    }

    function registerWith(registry, getWin) {
        let view = null;
        const get = (ctx) => {
            if (!view) view = createPkgView(ctx, getWin());
            return view;
        };
        registry.register({
            id: 'packages',
            extensions: ['iso', 'img', 'dmg', 'snap', 'rpm', 'gem', 'msi', 'asar', 'pak', 'pkg', 'rdb', 'nib', 'scpt'],
            kinds: ['package'],
            claims: { extensions: ['msi'], overKinds: ['ole'] },
            paneId: 'pkg-viewer',
            detect: (ctx) => (getWin().UVPkgCore.EXTENSIONS.includes(String(ctx.fileData.ext).toLowerCase()) ? 'package' : null),
            extensionFor: (kind, current) => current,
            render: (ctx) => get(ctx).render(),
            destroy: () => view && view.destroy(),
            captureState: () => null,
            restoreState: () => undefined,
        });
    }

    return { createPkgView, registerWith };
});
