/* Log viewer (.log, .trace, .err, .out): a windowed list for files of any practical size, level detection (error, warn,
 * info, debug) with a filter for each, a text search that narrows the list to matching lines, timestamp detection with the
 * covered time span, and a jump to the next or previous error. Only the lines in view are in the page. Read-only.
 * Pure analysis is in logCore.js. Loaded as a classic script (window.UVLogView). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.UVLogView = factory();
        if (root.UVRegistry) root.UVLogView.registerWith(root.UVRegistry, () => root);
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const ROW_HEIGHT = 20;
    const DEBOUNCE_MS = 200;
    const REQUIRED = ['UVViewKit', 'UVLogCore'];
    const LEVEL_LABEL = { error: 'Error', warn: 'Warn', info: 'Info', debug: 'Debug' };

    function createLogView(ctx, win) {
        win.UVSkew.need(win, REQUIRED);
        const Kit = win.UVViewKit;
        const Core = win.UVLogCore;
        const t = ctx.t;
        const scope = Kit.createScope(win.document, 'log-root');
        let model = null;
        let list = null;
        let timer = null;
        let countEl = null;
        let statusEl = null;
        let shown = new Set(['error', 'warn', 'info', 'debug', 'none']);
        let query = '';
        let current = -1;

        function destroy() {
            if (timer) win.clearTimeout(timer);
            timer = null;
            scope.destroy();
            model = null;
            list = null;
        }

        function renderRow(pos, node) {
            const line = model.visible[pos];
            const text = Core.lineAt(model.text, model.index.starts, line);
            const code = model.info.levels[line];
            const level = code ? Core.LEVELS[code - 1] : 'none';
            node.className = 'views-row log-row log-' + level + (pos === current ? ' log-current' : '');
            const clipped = text.length > Core.MAX_LINE_CHARS ? text.slice(0, Core.MAX_LINE_CHARS) : text;
            node.append(scope.el('span', { class: 'log-no', 'aria-hidden': 'true', text: String(line + 1) }));
            node.append(scope.el('span', { class: 'log-level', text: code ? t(LEVEL_LABEL[level]) : '' }));
            const body = scope.el('span', { class: 'log-tx' });
            const time = Core.findTime(clipped);
            if (time) {
                body.append(clipped.slice(0, time.index), scope.el('span', { class: 'log-time', text: clipped.slice(time.index, time.index + time.length) }), clipped.slice(time.index + time.length));
            } else body.append(clipped);
            if (text.length > clipped.length) body.append(scope.el('span', { class: 'log-cut', text: ' ' + t('... {n} more characters', { n: text.length - clipped.length }) }));
            node.append(body);
        }

        function refresh() {
            model.visible = Core.filterLines(model.text, model.index, model.info, shown, query);
            current = -1;
            list.setCount(model.visible.length);
            list.box.scrollTop = 0;
            countEl.textContent = t('{shown} of {total} lines', { shown: model.visible.length, total: model.index.count });
        }

        function jump(code, direction) {
            if (!model.visible.length) { statusEl.textContent = t('No lines are shown.'); return; }
            const from = current >= 0 ? current : list.firstIndex() - direction;
            const pos = Core.nextWithLevel(model.visible, model.info.levels, code, from, direction);
            if (pos < 0) { statusEl.textContent = t('No {level} lines in this view.', { level: t(LEVEL_LABEL[Core.LEVELS[code - 1]]).toLowerCase() }); return; }
            current = pos;
            list.scrollToIndex(pos, false);
            statusEl.textContent = t('Line {n}', { n: model.visible[pos] + 1 });
        }

        function summaryText() {
            const { counts, timeKind, first, last, stamped } = model.info;
            const parts = [t('{error} errors, {warn} warnings', { error: counts.error, warn: counts.warn })];
            if (stamped) {
                const span = Number.isFinite(first) && Number.isFinite(last) && last > first ? ' (' + t('spans {duration}', { duration: duration(last - first) }) + ')' : '';
                parts.push(t('{n} lines with a {kind} timestamp', { n: stamped, kind: timeKind }) + span);
            } else parts.push(t('No timestamps found'));
            return parts.join('. ') + '.';
        }

        function duration(ms) {
            if (ms < 1000) return Math.round(ms) + ' ms';
            const s = ms / 1000;
            if (s < 120) return s.toFixed(1) + ' s';
            if (s < 7200) return Math.round(s / 60) + ' min';
            if (s < 172800) return (s / 3600).toFixed(1) + ' h';
            return Math.round(s / 86400) + ' days';
        }

        async function render() {
            destroy();
            const text = Kit.readText(win, ctx.fileData.bytes);
            const index = Core.buildIndex(text);
            model = { text, index, info: await Core.analyseAsync(text, index), visible: null };
            shown = new Set(['error', 'warn', 'info', 'debug', 'none']);
            query = '';
            current = -1;
            ctx.showPane('log-viewer');
            const { el, on } = scope;
            const host = scope.rootEl();
            const search = el('input', { type: 'search', class: 'tb-input views-search', 'aria-label': t('Search lines'), placeholder: t('Search lines'), autocomplete: 'off', spellcheck: 'false' });
            countEl = el('span', { class: 'views-note', role: 'status' });
            statusEl = el('span', { class: 'views-note', role: 'status' });
            const group = el('div', { class: 'views-group', role: 'group', 'aria-label': t('Show levels') });
            for (const level of [...Core.LEVELS, 'none']) {
                const label = level === 'none' ? t('Other') : t(LEVEL_LABEL[level]);
                const total = model.info.counts[level];
                group.append(Kit.toggleButton(scope, `${label} ${total}`, true, (on_) => {
                    if (on_) shown.add(level); else shown.delete(level);
                    refresh();
                }));
            }
            const button = (label, handler) => { const b = el('button', { type: 'button', class: 'tb-btn', text: label }); on(b, 'click', handler); return b; };
            on(search, 'input', () => {
                if (timer) win.clearTimeout(timer);
                timer = win.setTimeout(() => { query = search.value; refresh(); }, DEBOUNCE_MS);
            });
            on(host, 'keydown', (e) => {
                if (e.key === 'F8') { e.preventDefault(); jump(Core.CODE.error, e.shiftKey ? -1 : 1); }
            });
            host.append(
                el('div', { class: 'views-bar', role: 'toolbar', 'aria-label': t('Log filters') }, search, group,
                    button(t('Previous error'), () => jump(Core.CODE.error, -1)), button(t('Next error'), () => jump(Core.CODE.error, 1)), countEl, statusEl),
                el('p', { class: 'views-foot views-foot-top', text: summaryText() }),
            );
            list = Kit.windowedList(scope, { label: t('Log lines'), rowHeight: ROW_HEIGHT, count: 0, renderRow, role: 'region' });
            host.append(list.box);
            if (index.truncated) host.append(el('p', { class: 'views-foot', role: 'note', text: t('The log has more than {n} lines, so only the first {n} are shown.', { n: Core.MAX_LINES }) }));
            refresh();
        }

        return { render, destroy, capture: () => (list ? { top: list.box.scrollTop } : null), restore: (state) => { if (state && list) list.box.scrollTop = state.top || 0; } };
    }

    function registerWith(registry, getWin) {
        let view = null;
        const get = (ctx) => {
            if (!view) view = createLogView(ctx, getWin());
            return view;
        };
        const extensions = getWin().UVViewTypes ? getWin().UVViewTypes.BY_VIEW.log : [];
        const detect = (ctx) => (getWin().UVViewKit && getWin().UVViewKit.ownsFile(getWin(), ctx, extensions) ? 'logview' : null);
        registry.register({
            id: 'log',
            extensions,
            kinds: ['logview'],
            paneId: 'log-viewer',
            detect,
            detectText: detect,
            extensionFor: (kind, current) => current,
            render: (ctx) => get(ctx).render(),
            destroy: () => view && view.destroy(),
            captureState: () => (view ? view.capture() : null),
            restoreState: (state) => view && view.restore(state),
        });
    }

    return { createLogView, registerWith };
});
