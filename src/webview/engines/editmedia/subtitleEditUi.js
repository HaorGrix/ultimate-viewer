/* Subtitle timing editor panel for the subtitle viewer: shift all cues (or a range) by an offset, scale timing, edit the start,
 * end and text of a cue, delete cues, renumber, undo, and save the file in place with its own encoding and line breaks.
 * The parsing and writing is in subtitleEditCore.js. Loaded as a classic script (window.UVSubtitleEditUi). */
(function (root, factory) {
    root.UVSubtitleEditUi = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const PAGE = 100;
    const HISTORY = 30;
    const HISTORY_CHARS = 60000000;
    const REQUIRED = ['UVSubtitleEdit', 'UVTextCodec'];
    const PROBLEM = { reversed: 'Ends before it starts', overlap: 'Overlaps an earlier cue' };

    /** Adds the "Edit timing" button and panel to the subtitle viewer's root element. Returns { save, destroy } or null. */
    function mount(ctx, win, host) {
        if (REQUIRED.some((name) => !win[name])) return null;
        const { fileData } = ctx;
        const Core = win.UVSubtitleEdit;
        const Codec = win.UVTextCodec;
        const doc = win.document;
        const t = (key, vars) => ctx.t(key, vars);
        const ext = String(fileData.originalExt || fileData.ext).toLowerCase();
        const info = Codec.detect(fileData.bytes);
        if (info.kind !== 'text' || !Core.EXTENSIONS.includes(ext)) return null;
        const split = Codec.splitBreaks(Codec.decode(fileData.bytes, info));
        const format = { encoding: info.encoding, bom: info.bom, lossy: info.lossy, breaks: split.breaks, dominant: split.dominant };

        let model = null;
        let page = 0;
        let savedText = split.text;
        let history = [];
        let at = -1;
        const sections = Array.from(host.children);
        const ui = {};

        const el = (tag, props, children) => {
            const node = Object.assign(doc.createElement(tag), props || {});
            (children || []).forEach((child) => node.append(child));
            return node;
        };
        const button = (label, id) => el('button', { type: 'button', id, className: 'tb-btn', textContent: label });
        const say = (text) => { ui.status.textContent = text; };
        const input = (id, label, props) => {
            const field = el('input', Object.assign({ type: 'text', id, autocomplete: 'off', spellcheck: false }, props || {}));
            return { field, label: el('label', { htmlFor: id }, [el('span', { textContent: label }), field]) };
        };
        const fail = (error) => say(error && error.name === 'SubtitleEditError' ? t(error.message) : t('The edit could not be made: {reason}', { reason: error && error.message ? error.message : String(error) }));

        function snapshot() {
            const text = Core.serialize(model);
            history = history.slice(0, at + 1);
            history.push(text);
            let total = history.reduce((n, h) => n + h.length, 0);
            while (history.length > HISTORY || (total > HISTORY_CHARS && history.length > 1)) { total -= history.shift().length; }
            at = history.length - 1;
        }
        function load(text) {
            model = Core.parse(ext, text);
        }

        function refreshState() {
            const dirty = Core.serialize(model) !== savedText;
            ui.dirty.textContent = dirty ? t('Unsaved changes') : t('No changes');
            ui.undo.disabled = at <= 0;
            ui.redo.disabled = at >= history.length - 1;
            ui.renumber.disabled = model.format !== 'srt' && model.format !== 'vtt';
        }

        function drawRows() {
            const pages = Math.max(1, Math.ceil(model.cues.length / PAGE));
            page = Math.min(page, pages - 1);
            ui.body.textContent = '';
            const bad = new Map(Core.problems(model).map((p) => [p.index, p.code]));
            const hasEnd = model.cues.some((c) => c.end !== null);
            ui.endHead.classList.toggle('hidden', !hasEnd);
            for (let i = page * PAGE; i < Math.min(model.cues.length, (page + 1) * PAGE); i++) {
                const cue = model.cues[i];
                const row = el('tr', { className: bad.has(i) ? 'sub-bad' : '' });
                row.dataset.index = String(i);
                const cell = (cls, node) => el('td', { className: cls }, [node]);
                const start = el('input', { type: 'text', value: Core.formatTime(cue.start), autocomplete: 'off', spellcheck: false });
                start.dataset.field = 'start';
                start.setAttribute('aria-label', t('Start of cue {n}', { n: String(i + 1) }));
                const end = el('input', { type: 'text', value: cue.end === null ? '' : Core.formatTime(cue.end), autocomplete: 'off', spellcheck: false, disabled: cue.end === null });
                end.dataset.field = 'end';
                end.setAttribute('aria-label', t('End of cue {n}', { n: String(i + 1) }));
                const text = el('input', { type: 'text', value: model.format === 'ass' ? cue.text : cue.text.replace(/\n/g, '\\n'), autocomplete: 'off', spellcheck: false });
                text.dataset.field = 'text';
                text.setAttribute('aria-label', t('Text of cue {n}', { n: String(i + 1) }));
                const del = button(t('Delete'), '');
                del.dataset.field = 'delete';
                del.setAttribute('aria-label', t('Delete cue {n}', { n: String(i + 1) }));
                row.append(cell('sub-n', el('span', { textContent: String(i + 1) })), cell('sub-time', start), cell('sub-time' + (hasEnd ? '' : ' hidden'), end), cell('sub-text', text), cell('sub-problem', el('span', { textContent: bad.has(i) ? t(PROBLEM[bad.get(i)]) : '' })), cell('sub-act', del));
                ui.body.append(row);
            }
            ui.pageLabel.textContent = t('Cues {from} to {to} of {total}', { from: String(model.cues.length ? page * PAGE + 1 : 0), to: String(Math.min(model.cues.length, (page + 1) * PAGE)), total: String(model.cues.length) });
            ui.prev.disabled = page <= 0;
            ui.next.disabled = page >= pages - 1;
            refreshState();
        }

        function run(action, message) {
            try {
                const result = action();
                snapshot();
                drawRows();
                say(typeof message === 'function' ? message(result) : message);
            } catch (error) {
                fail(error);
                drawRows();
            }
        }

        function readNumber(field) {
            const v = field.value.trim();
            if (v === '') return null;
            const n = Number(v);
            if (!Number.isInteger(n) || n < 1 || n > model.cues.length) throw new Core.SubtitleEditError('Cue numbers must be whole numbers inside the file.');
            return n;
        }
        function shiftCues() {
            const offset = Core.parseOffset(ui.offset.value);
            if (!Number.isFinite(offset)) { say(t('Type an offset such as +1.5, -0.25 or 250ms.')); return; }
            let indexes = null;
            let first;
            let last;
            try { first = readNumber(ui.from); last = readNumber(ui.to); } catch (error) { fail(error); return; }
            if (first !== null || last !== null) {
                const a = (first || 1) - 1;
                const b = (last || model.cues.length) - 1;
                if (b < a) { say(t('The last cue comes before the first cue.')); return; }
                indexes = Array.from({ length: b - a + 1 }, (_, k) => a + k);
            }
            run(() => Core.shift(model, offset, indexes), (r) => (r.clamped ? t('Moved {n} cues. {c} could not go below zero and stopped at 0:00:00.', { n: String(r.moved), c: String(r.clamped) }) : t('Moved {n} cues.', { n: String(r.moved) })));
        }
        function scaleCues() {
            const text = ui.factor.value.trim();
            const m = /^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/.exec(text);
            const factor = m ? Number(m[1]) / Number(m[2]) : Number(text);
            if (!text || !Number.isFinite(factor)) { say(t('Type a factor such as 1.0427, or two frame rates such as 25/23.976.')); return; }
            run(() => Core.scale(model, factor), (r) => t('Scaled {n} cues.', { n: String(r.moved) }));
        }

        function onCommit(event) {
            const target = event.target;
            const row = target.closest ? target.closest('tr[data-index]') : null;
            if (!row || !target.dataset.field) return;
            const index = Number(row.dataset.index);
            const field = target.dataset.field;
            if (field === 'delete') { if (event.type === 'click') run(() => Core.remove(model, index), t('Deleted cue {n}.', { n: String(index + 1) })); return; }
            if (event.type !== 'change') return;
            const cue = model.cues[index];
            if (field === 'text') { run(() => Core.setText(model, index, model.format === 'ass' ? target.value : target.value.replace(/\\n/g, '\n')), t('Changed the text of cue {n}.', { n: String(index + 1) })); return; }
            const ms = Core.parseClock(target.value);
            if (!Number.isFinite(ms)) { say(t('"{value}" is not a time. Use h:mm:ss.mmm.', { value: target.value })); target.value = Core.formatTime(field === 'start' ? cue.start : cue.end); return; }
            run(() => (field === 'start' ? Core.setStart(model, index, ms) : Core.setEnd(model, index, ms)), t('Changed the {field} of cue {n}.', { field: field === 'start' ? t('start') : t('end'), n: String(index + 1) }));
        }

        function restore(index) {
            at = index;
            load(history[at]);
            drawRows();
        }
        function save() {
            if (!model) { ctx.postSave(fileData.bytes); return; }
            const text = Core.serialize(model);
            if (text === savedText) { ctx.postSave(fileData.bytes); return; }
            const bytes = Codec.encode(text, format);
            ctx.postSave(bytes);
            fileData.bytes = bytes;
            savedText = text;
            refreshState();
            say(t('Saved the subtitle file.'));
        }

        // ---- layout ---------------------------------------------------------------------------------
        ui.toggle = button(t('Edit timing'), 'subedit-toggle');
        ui.toggle.setAttribute('aria-pressed', 'false');
        ui.toggle.setAttribute('aria-controls', 'subedit');
        const offset = input('subedit-offset', t('Offset'), { className: 'sub-narrow', placeholder: '+1.5' });
        const from = input('subedit-from', t('From cue'), { className: 'sub-narrow', inputMode: 'numeric' });
        const to = input('subedit-to', t('To cue'), { className: 'sub-narrow', inputMode: 'numeric' });
        const factor = input('subedit-factor', t('Factor'), { className: 'sub-narrow', placeholder: '25/23.976' });
        Object.assign(ui, { offset: offset.field, from: from.field, to: to.field, factor: factor.field });
        ui.shift = button(t('Shift'), 'subedit-shift');
        ui.scale = button(t('Scale'), 'subedit-scale');
        ui.renumber = button(t('Renumber'), 'subedit-renumber');
        ui.undo = button(t('Undo'), 'subedit-undo');
        ui.redo = button(t('Redo'), 'subedit-redo');
        ui.reset = button(t('Reset'), 'subedit-reset');
        ui.save = button(t('Save'), 'subedit-save');
        ui.save.classList.add('tb-primary');
        ui.back = button(t('Back to the viewer'), 'subedit-back');
        ui.dirty = el('span', { className: 'subedit-note', id: 'subedit-dirty' });
        ui.status = el('p', { className: 'subedit-status', id: 'subedit-status' });
        ui.status.setAttribute('role', 'status');
        ui.prev = button(t('Previous'), 'subedit-prev');
        ui.next = button(t('Next'), 'subedit-next');
        ui.pageLabel = el('span', { className: 'subedit-note', id: 'subedit-page' });
        ui.pageLabel.setAttribute('aria-live', 'polite');
        ui.body = el('tbody');
        ui.endHead = el('th', { scope: 'col', textContent: t('End') });
        const head = el('tr', {}, [el('th', { scope: 'col', textContent: '#' }), el('th', { scope: 'col', textContent: t('Start') }), ui.endHead, el('th', { scope: 'col', textContent: t('Text') }), el('th', { scope: 'col', textContent: t('Timing') }), el('th', { scope: 'col', textContent: t('Action') })]);
        const table = el('table', { className: 'subedit-table' }, [el('caption', { className: 'hidden', textContent: t('Subtitle cues') }), el('thead', {}, [head]), ui.body]);
        const scroll = el('div', { className: 'subedit-scroll', tabIndex: 0 }, [table]);
        scroll.setAttribute('role', 'region');
        scroll.setAttribute('aria-label', t('Subtitle cues'));
        const group = (legend, children) => el('fieldset', {}, [el('legend', { textContent: t(legend) })].concat(children));
        ui.panel = el('div', { className: 'subedit hidden', id: 'subedit' }, [
            el('p', { className: 'subedit-note', textContent: t('Times are shown as h:mm:ss.mmm. A line break in a cue shows as \\n. Saving writes this file; undo the edit with Ctrl+Z in the editor or restore it from the editor history.') }),
            group('Shift', [offset.label, from.label, to.label, ui.shift]),
            group('Scale', [factor.label, ui.scale]),
            group('Cues', [ui.renumber, ui.undo, ui.redo, ui.reset, ui.dirty]),
            group('File', [ui.save, ui.back]),
            ui.status, el('div', { className: 'subedit-bar' }, [ui.prev, ui.pageLabel, ui.next]), scroll,
        ]);
        ui.panel.setAttribute('role', 'group');
        ui.panel.setAttribute('aria-label', t('Subtitle timing editor'));

        const listeners = [];
        const on = (node, type, fn) => { node.addEventListener(type, fn); listeners.push([node, type, fn]); };
        on(ui.toggle, 'click', () => setOpen(ui.panel.classList.contains('hidden')));
        on(ui.back, 'click', () => setOpen(false));
        on(ui.shift, 'click', shiftCues);
        on(ui.scale, 'click', scaleCues);
        on(ui.renumber, 'click', () => run(() => Core.renumber(model), (n) => t('Numbered {n} cues.', { n: String(n) })));
        on(ui.undo, 'click', () => { if (at > 0) restore(at - 1); });
        on(ui.redo, 'click', () => { if (at < history.length - 1) restore(at + 1); });
        on(ui.reset, 'click', () => { load(split.text); savedText = Core.serialize(model); history = []; at = -1; snapshot(); drawRows(); say(t('Back to the file as it was opened.')); });
        on(ui.save, 'click', save);
        on(ui.prev, 'click', () => { page = Math.max(0, page - 1); drawRows(); });
        on(ui.next, 'click', () => { page += 1; drawRows(); });
        on(ui.body, 'change', onCommit);
        on(ui.body, 'click', onCommit);

        function setOpen(show) {
            if (show && !model) {
                try { load(split.text); } catch (error) { fail(error); ui.panel.classList.remove('hidden'); return; }
                savedText = Core.serialize(model);
                snapshot();
                drawRows();
            }
            sections.forEach((node) => node.classList.toggle('hidden', show));
            ui.panel.classList.toggle('hidden', !show);
            ui.toggle.setAttribute('aria-pressed', String(show));
            ui.toggle.classList.toggle('hidden', show);
            if (show) ui.offset.focus(); else ui.toggle.focus();
        }

        host.prepend(ui.toggle);
        host.append(ui.panel);
        return {
            save,
            destroy() {
                for (const [node, type, fn] of listeners) node.removeEventListener(type, fn);
                listeners.length = 0;
                ui.toggle.remove();
                ui.panel.remove();
                model = null;
            },
        };
    }

    return { mount };
});
