/* Subtitle viewer (.srt, .vtt, .ass, .lrc, .sub): a cue table with start, end, length and text, a search that narrows the
 * table, and a simple timing check (end before start, zero or very short or very long cues, overlaps, cues out of order).
 * Read-only. Parsing is in subtitleCore.js. Loaded as a classic script (window.UVSubtitleView). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.UVSubtitleView = factory();
        if (root.UVRegistry) root.UVSubtitleView.registerWith(root.UVRegistry, () => root);
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const ROW_HEIGHT = 24;
    const DEBOUNCE_MS = 200;
    const REQUIRED = ['UVViewKit', 'UVSubtitleCore'];
    const ISSUE_LABEL = {
        reversed: 'Ends before it starts', empty: 'Zero length', short: 'Very short', long: 'Very long', overlap: 'Overlaps the previous cue', order: 'Out of order',
    };

    function createSubtitleView(ctx, win) {
        win.UVSkew.need(win, REQUIRED);
        const Kit = win.UVViewKit;
        const Core = win.UVSubtitleCore;
        const t = ctx.t;
        const scope = Kit.createScope(win.document, 'subtitle-root');
        let model = null;
        let list = null;
        let timer = null;
        let countEl = null;
        let query = '';
        let problemsOnly = false;
        let editor = null;

        function destroy() {
            if (timer) win.clearTimeout(timer);
            timer = null;
            if (editor) editor.destroy();
            editor = null;
            scope.destroy();
            model = null;
            list = null;
        }

        const oneLine = (text) => text.replace(/\n+/g, ' / ');

        function renderRow(pos, node) {
            const i = model.visible[pos];
            const cue = model.cues[i];
            const issues = model.issues[i];
            node.className = 'views-row sub-row' + (issues.length ? ' sub-problem' : '');
            const cell = (cls, text) => scope.el('span', { class: 'sub-cell ' + cls, text });
            node.append(
                cell('sub-n', String(i + 1)),
                cell('sub-time', Core.formatTime(cue.start)),
                cell('sub-time', cue.end === null ? '' : Core.formatTime(cue.end)),
                cell('sub-len', cue.end === null ? '' : ((cue.end - cue.start) / 1000).toFixed(2) + ' s'),
                cell('sub-text', oneLine(cue.text)),
                cell('sub-issues', issues.map((code) => t(ISSUE_LABEL[code])).join(', ')),
            );
        }

        function refresh() {
            const needle = query.toLowerCase();
            const out = [];
            for (let i = 0; i < model.cues.length; i++) {
                if (problemsOnly && !model.issues[i].length) continue;
                if (needle && model.cues[i].text.toLowerCase().indexOf(needle) < 0) continue;
                out.push(i);
            }
            model.visible = out;
            list.setCount(out.length);
            list.box.scrollTop = 0;
            countEl.textContent = t('{shown} of {total} cues', { shown: out.length, total: model.cues.length });
        }

        async function render() {
            destroy();
            const text = Kit.readText(win, ctx.fileData.bytes);
            const parsed = Core.parseSubtitles(ctx.fileData.originalExt, text);
            const issues = Core.checkTiming(parsed.cues);
            model = { cues: parsed.cues, issues, visible: [] };
            query = '';
            problemsOnly = false;
            ctx.showPane('subtitle-viewer');
            const { el, on } = scope;
            const host = scope.rootEl();
            const problemCount = issues.filter((x) => x.length).length;
            const search = el('input', { type: 'search', class: 'tb-input views-search', 'aria-label': t('Search cues'), placeholder: t('Search cues'), autocomplete: 'off', spellcheck: 'false' });
            on(search, 'input', () => {
                if (timer) win.clearTimeout(timer);
                timer = win.setTimeout(() => { query = search.value; refresh(); }, DEBOUNCE_MS);
            });
            countEl = el('span', { class: 'views-note', role: 'status' });
            const last = parsed.cues.length ? parsed.cues[parsed.cues.length - 1] : null;
            const span = last ? Core.formatTime(last.end === null ? last.start : last.end) : '';
            host.append(el('div', { class: 'views-bar', role: 'toolbar', 'aria-label': t('Cue filters') }, search,
                Kit.toggleButton(scope, t('Timing problems only') + ' (' + problemCount + ')', false, (on_) => { problemsOnly = on_; refresh(); }), countEl));
            host.append(el('p', { class: 'views-foot views-foot-top', text: parsed.cues.length ? t('{n} cues, running to {end}. {problems} with a timing problem.', { n: parsed.cues.length, end: span, problems: problemCount }) : t('No cues were read from this file.') }));
            host.append(el('div', { class: 'sub-head', 'aria-hidden': 'true' },
                el('span', { class: 'sub-cell sub-n', text: '#' }), el('span', { class: 'sub-cell sub-time', text: t('Start') }), el('span', { class: 'sub-cell sub-time', text: t('End') }),
                el('span', { class: 'sub-cell sub-len', text: t('Length') }), el('span', { class: 'sub-cell sub-text', text: t('Text') }), el('span', { class: 'sub-cell sub-issues', text: t('Timing') })));
            list = Kit.windowedList(scope, { label: t('Subtitle cues'), rowHeight: ROW_HEIGHT, count: 0, renderRow, role: 'region' });
            host.append(list.box);
            const notes = parsed.notes.map((n) => t(n));
            if (parsed.truncated) notes.push(t('The file has more cues than can be shown.'));
            if (notes.length) host.append(el('p', { class: 'views-foot', role: 'note', text: notes.join(' ') }));
            refresh();
            editor = win.UVSubtitleEditUi && !ctx.fileData.readOnly && ctx.fileData.bytes ? win.UVSubtitleEditUi.mount(ctx, win, host) : null;
        }

        /** Writes the edited subtitles in place; with no edit session the file is saved as it is. */
        function save() {
            if (editor) editor.save();
            else ctx.postSave(ctx.fileData.bytes);
        }

        return { render, destroy, save, capture: () => (list ? { top: list.box.scrollTop } : null), restore: (state) => { if (state && list) list.box.scrollTop = state.top || 0; } };
    }

    function registerWith(registry, getWin) {
        let view = null;
        const get = (ctx) => {
            if (!view) view = createSubtitleView(ctx, getWin());
            return view;
        };
        const extensions = getWin().UVViewTypes ? getWin().UVViewTypes.BY_VIEW.subtitle : [];
        const detect = (ctx) => (getWin().UVViewKit && getWin().UVViewKit.ownsFile(getWin(), ctx, extensions) ? 'subtitle' : null);
        registry.register({
            id: 'subtitle',
            extensions,
            kinds: ['subtitle'],
            paneId: 'subtitle-viewer',
            toolbar: ['save'],
            save: (ctx) => get(ctx).save(),
            detect,
            detectText: detect,
            extensionFor: (kind, current) => current,
            render: (ctx) => get(ctx).render(),
            destroy: () => view && view.destroy(),
            captureState: () => (view ? view.capture() : null),
            restoreState: (state) => view && view.restore(state),
        });
    }

    return { createSubtitleView, registerWith };
});
