/* Diff and patch viewer (.diff, .patch): coloured unified diff with a file list and previous and next hunk and file
 * buttons. Added lines are marked with "+" and drawn on the selection colour, removed lines with "-" and drawn in the error
 * colour, so colour is never the only signal. Only the rows in view are in the page. Read-only.
 * Pure parsing is in diffCore.js. Loaded as a classic script (window.UVDiffView). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.UVDiffView = factory();
        if (root.UVRegistry) root.UVDiffView.registerWith(root.UVRegistry, () => root);
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const ROW_HEIGHT = 20;
    const REQUIRED = ['UVViewKit', 'UVDiffCore'];
    const MARK = { add: '+', del: '-', ctx: ' ', hunk: '', file: '', meta: '', note: '' };

    function createDiffView(ctx, win) {
        win.UVSkew.need(win, REQUIRED);
        const Kit = win.UVViewKit;
        const t = ctx.t;
        const scope = Kit.createScope(win.document, 'diff-root');
        let model = null;
        let list = null;
        let cursor = 0;
        let fileButtons = [];
        let status = null;

        function destroy() {
            scope.destroy();
            model = null;
            list = null;
            fileButtons = [];
            status = null;
        }

        function go(row) {
            cursor = row;
            list.scrollToIndex(row, true);
            const file = model.rows[row].file;
            fileButtons.forEach((b, i) => b.setAttribute('aria-current', i === file ? 'true' : 'false'));
        }

        function stepHunk(direction) {
            const { hunks } = model;
            if (!hunks.length) { status.textContent = t('This file has no hunks.'); return; }
            const found = direction > 0 ? hunks.find((h) => h.row > cursor) : [...hunks].reverse().find((h) => h.row < cursor);
            const target = found || (direction > 0 ? hunks[0] : hunks[hunks.length - 1]);
            go(target.row);
            status.textContent = t('Hunk {n} of {total}', { n: hunks.indexOf(target) + 1, total: hunks.length });
        }

        function stepFile(direction) {
            const { files } = model;
            if (!files.length) return;
            const current = Math.max(0, model.rows[cursor] ? model.rows[cursor].file : 0);
            const next = (current + direction + files.length) % files.length;
            go(files[next].row);
            status.textContent = t('File {n} of {total}', { n: next + 1, total: files.length });
        }

        function renderRow(i, node) {
            const row = model.rows[i];
            node.className = 'views-row diff-row diff-' + row.type;
            const old = scope.el('span', { class: 'diff-no', 'aria-hidden': 'true', text: row.oldNo ? String(row.oldNo) : '' });
            const now = scope.el('span', { class: 'diff-no', 'aria-hidden': 'true', text: row.newNo ? String(row.newNo) : '' });
            const label = row.type === 'add' ? t('Added line') : row.type === 'del' ? t('Removed line') : '';
            node.append(old, now, scope.el('span', { class: 'diff-mark', 'aria-label': label || undefined, text: MARK[row.type] }), scope.el('span', { class: 'diff-tx', text: row.text }));
        }

        async function render() {
            destroy();
            const text = Kit.readText(win, ctx.fileData.bytes);
            model = win.UVDiffCore.parseDiff(text);
            cursor = 0;
            ctx.showPane('diff-viewer');
            const { el, on } = scope;
            const host = scope.rootEl();
            const button = (label, handler) => { const b = el('button', { type: 'button', class: 'tb-btn', text: label }); on(b, 'click', handler); return b; };
            status = el('span', { class: 'views-note', role: 'status' });
            const summary = t('{files} files, {added} added, {removed} removed', { files: model.files.length, added: model.added, removed: model.removed });
            const bar = el('div', { class: 'views-bar', role: 'toolbar', 'aria-label': t('Diff navigation') },
                button(t('Previous hunk'), () => stepHunk(-1)), button(t('Next hunk'), () => stepHunk(1)),
                button(t('Previous file'), () => stepFile(-1)), button(t('Next file'), () => stepFile(1)),
                el('span', { class: 'views-note', text: summary }), status);
            const side = el('nav', { class: 'diff-files', 'aria-label': t('Files in this diff') });
            fileButtons = model.files.map((f) => {
                const b = el('button', { type: 'button', class: 'diff-file', title: f.name }, el('span', { class: 'diff-file-name', text: f.name || t('(unnamed)') }), el('span', { class: 'diff-file-stat', text: `${t(f.status)} +${f.added} -${f.removed}` }));
                on(b, 'click', () => go(f.row));
                side.append(b);
                return b;
            });
            list = Kit.windowedList(scope, { label: t('Diff'), rowHeight: ROW_HEIGHT, count: model.rows.length, renderRow, role: 'region' });
            const notes = [];
            if (model.truncated) notes.push(t('The diff is large, so only the first part is shown.'));
            model.files.filter((f) => f.note).slice(0, 5).forEach((f) => notes.push(f.name + ': ' + t(f.note)));
            host.append(bar, el('div', { class: 'diff-body' }, model.files.length ? side : '', list.box));
            if (notes.length) host.append(el('p', { class: 'views-foot', role: 'note', text: notes.join(' ') }));
            if (!model.rows.length) host.append(el('p', { class: 'views-foot', role: 'status', text: t('The file is empty.') }));
            list.paint();
        }

        return { render, destroy, capture: () => (list ? { top: list.box.scrollTop, cursor } : null), restore: (state) => { if (state && list) { cursor = state.cursor || 0; list.box.scrollTop = state.top || 0; } } };
    }

    function registerWith(registry, getWin) {
        let view = null;
        const get = (ctx) => {
            if (!view) view = createDiffView(ctx, getWin());
            return view;
        };
        const extensions = getWin().UVViewTypes ? getWin().UVViewTypes.BY_VIEW.diff : [];
        const detect = (ctx) => (getWin().UVViewKit && getWin().UVViewKit.ownsFile(getWin(), ctx, extensions) ? 'diff' : null);
        registry.register({
            id: 'diff',
            extensions,
            kinds: ['diff'],
            paneId: 'diff-viewer',
            detect,
            detectText: detect,
            extensionFor: (kind, current) => current,
            render: (ctx) => get(ctx).render(),
            destroy: () => view && view.destroy(),
            captureState: () => (view ? view.capture() : null),
            restoreState: (state) => view && view.restore(state),
        });
    }

    return { createDiffView, registerWith };
});
