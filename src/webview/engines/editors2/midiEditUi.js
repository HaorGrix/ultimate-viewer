/* MIDI note editor controls for the MIDI details page: a table of notes (track, start, length, pitch, velocity) with editable
 * cells, transpose, one tempo for the piece, quantise to a grid, delete, undo, redo, Reset and Save as a new MIDI file after a
 * confirmation that lists every change. Opt-in through the allowEditing setting (the host sets fileData.copyEditing). The
 * original is never changed: the result goes through the export dialog. The logic is in midiEditCore.js.
 * Loaded as a classic script (window.UVMidiEditUi). */
(function (root, factory) {
    root.UVMidiEditUi = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MAX_ROWS = 1000;
    const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
    const noteName = (n) => NOTE_NAMES[n % 12] + (Math.floor(n / 12) - 1);

    /** Builds the editor. `win` is the page's global object. Returns { build(bytes) -> element or null, destroy }. */
    function create(ctx, win) {
        const core = win.UVMidiEditCore;
        const doc = win.document;
        const t = (key, vars) => ctx.t(key, vars);
        const { fileData } = ctx;
        let base = null;
        let history = null;
        let picked = new Set();
        let awaitingExport = false;
        let hostListener = null;
        const ui = {};

        function el(tag, props, children) {
            const node = Object.assign(doc.createElement(tag), props || {});
            (children || []).forEach((child) => node.append(child));
            return node;
        }
        const button = (key, id) => el('button', { type: 'button', className: 'tb-btn', id, textContent: t(key) });
        function field(id, label, props) {
            const input = el('input', Object.assign({ id, className: 'midi-edit-field' }, props));
            return { input, label: el('label', { htmlFor: id }, [el('span', { textContent: t(label) }), input]) };
        }

        const say = (text) => { ui.status.textContent = text; };
        function fail(error) {
            say(error instanceof core.MidiEditError ? t(error.message) : t('The change could not be made: {reason}', { reason: error && error.message ? error.message : String(error) }));
        }

        const state = () => history.state;
        const modified = () => history.canUndo();

        function commit(next) {
            history.push(next);
            refresh();
        }

        function refresh() {
            ui.undo.disabled = !history.canUndo();
            ui.redo.disabled = !history.canRedo();
            ui.reset.disabled = !modified();
            ui.save.disabled = !modified();
            ui.del.disabled = picked.size === 0;
            ui.scope.textContent = picked.size ? t('{count} notes selected. Transpose and quantise apply to them.', { count: picked.size }) : t('No notes selected. Transpose and quantise apply to every note.');
        }

        function scope() { return picked.size ? picked : null; }

        // ---- the table ---------------------------------------------------------------------------------------------------

        function cell(note, name, label, min, max) {
            const input = el('input', { type: 'number', className: 'midi-edit-cell', value: String(note[name]), min: String(min), max: String(max), step: '1', inputMode: 'numeric' });
            input.setAttribute('aria-label', t(label) + ' ' + (note.id + 1));
            input.addEventListener('change', () => {
                try {
                    commit({ notes: core.update(state().notes, note.id, name, input.value), tempoUs: state().tempoUs });
                    say('');
                    if (name === 'key') input.closest('tr').querySelector('.midi-edit-name').textContent = noteName(Number(input.value));
                } catch (error) {
                    input.value = String(state().notes.find((n) => n.id === note.id)[name]);
                    fail(error);
                }
            });
            return el('td', null, [input]);
        }

        function drawTable() {
            const notes = state().notes;
            ui.body.textContent = '';
            notes.slice(0, MAX_ROWS).forEach((note) => {
                const check = el('input', { type: 'checkbox', checked: picked.has(note.id) });
                check.setAttribute('aria-label', t('Select note') + ' ' + (note.id + 1));
                check.addEventListener('change', () => { if (check.checked) picked.add(note.id); else picked.delete(note.id); refresh(); });
                ui.body.append(el('tr', null, [
                    el('td', null, [check]),
                    el('td', { textContent: String(note.track + 1) }),
                    cell(note, 'start', 'Start (ticks)', 0, core.LIMITS.maxTick),
                    cell(note, 'duration', 'Length (ticks)', 1, core.LIMITS.maxTick),
                    cell(note, 'key', 'Pitch', 0, 127),
                    el('td', { className: 'midi-edit-name', textContent: noteName(note.key) }),
                    cell(note, 'velocity', 'Velocity', 1, 127),
                ]));
            });
            ui.more.textContent = notes.length > MAX_ROWS ? t('Showing the first {shown} of {count} notes. Transpose, quantise and tempo still apply to all of them.', { shown: MAX_ROWS, count: notes.length }) : (notes.length ? '' : t('There are no notes left.'));
            ui.all.checked = false;
        }

        function redraw() { picked = new Set([...picked].filter((id) => state().notes.some((n) => n.id === id))); drawTable(); refresh(); }

        // ---- actions -----------------------------------------------------------------------------------------------------

        function run(action) {
            try {
                action();
                say('');
            } catch (error) {
                fail(error);
            }
        }

        function onTranspose() {
            run(() => {
                const { notes, moved } = core.transpose(state().notes, ui.semis.input.value, scope());
                if (moved === 0) { say(t('No notes were moved. Drum notes (channel 10) are never transposed.')); return; }
                commit({ notes, tempoUs: state().tempoUs });
                redraw();
                say(t('{count} notes moved.', { count: moved }));
            });
        }

        function onQuantise() {
            run(() => {
                const grid = core.gridTicks(base.division, ui.grid.value);
                const { notes, moved } = core.quantise(state().notes, grid, scope());
                if (moved === 0) { say(t('Every note is already on the grid.')); return; }
                commit({ notes, tempoUs: state().tempoUs });
                redraw();
                say(t('{count} notes moved to the grid.', { count: moved }));
            });
        }

        function onTempo() {
            run(() => {
                commit({ notes: state().notes, tempoUs: core.tempoFromBpm(ui.tempo.input.value) });
                say(t('Tempo set. Every other tempo change will be removed from the copy.'));
            });
        }

        function onDelete() {
            run(() => {
                const ids = new Set(picked);
                commit({ notes: core.remove(state().notes, ids), tempoUs: state().tempoUs });
                picked = new Set();
                redraw();
                say(t('{count} notes deleted.', { count: ids.size }));
            });
        }

        function step(direction) {
            if (!(direction < 0 ? history.undo() : history.redo())) return;
            redraw();
        }

        function onReset() {
            history.reset();
            picked = new Set();
            ui.tempo.input.value = String(core.bpmOf(base.tempoUs));
            redraw();
            say(t('Back to the original notes.'));
        }

        // ---- saving ------------------------------------------------------------------------------------------------------

        function openConfirm() {
            const { lines, notes } = core.describeChanges(base, state());
            if (lines.length === 0) { say(t('There are no changes to save.')); return; }
            ui.confirmList.textContent = '';
            lines.forEach((line) => ui.confirmList.append(el('li', { textContent: t(line) })));
            ui.confirmNotes.textContent = '';
            notes.forEach((note) => ui.confirmNotes.append(el('p', { textContent: t(note) })));
            ui.confirm.classList.remove('hidden');
            ui.confirmYes.focus();
        }

        function closeConfirm() {
            ui.confirm.classList.add('hidden');
            ui.save.focus();
        }

        function saveCopy() {
            if (awaitingExport) return;
            try {
                const bytes = core.write(base, state());
                const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
                awaitingExport = true;
                ctx.postMessage({ type: 'exportFile', name: core.copyName(fileData.name), format: 'mid', data: buffer }, [buffer]);
                say(t('Choose where to save the new file...'));
            } catch (error) {
                fail(error);
            }
            closeConfirm();
        }

        function onHostMessage(event) {
            const message = event.data;
            if (!awaitingExport || !message || typeof message !== 'object') return;
            if (message.type === 'exportSaved') { awaitingExport = false; say(t('Saved {name}', { name: String(message.name || '') })); }
            else if (message.type === 'exportCancelled') { awaitingExport = false; say(t('Export cancelled.')); }
        }

        // ---- building ----------------------------------------------------------------------------------------------------

        function build(bytes) {
            destroy();
            if (fileData.copyEditing !== true || fileData.decrypted) return null;
            try {
                base = core.parse(bytes);
            } catch (error) {
                return el('p', { className: 'xinfo-note', id: 'midi-edit-refused', textContent: error instanceof core.MidiEditError ? t(error.message) : t('The notes could not be read for editing.') });
            }
            history = core.createHistory({ notes: base.notes, tempoUs: null });
            picked = new Set();
            ui.root = el('div', { className: 'midi-edit', id: 'midi-edit' });
            ui.root.setAttribute('role', 'group');
            ui.root.setAttribute('aria-label', t('Edit notes'));
            ui.note = el('p', { className: 'xinfo-note', textContent: t('Edits are saved as a new MIDI file. The original is not changed. Times are in ticks; one quarter note is {division} ticks.', { division: base.division }) });
            ui.semis = field('midi-edit-semis', 'Semitones', { type: 'number', value: '12', min: '-127', max: '127', step: '1', inputMode: 'numeric' });
            ui.transpose = button('Transpose', 'midi-edit-transpose');
            ui.grid = el('select', { id: 'midi-edit-grid', className: 'midi-edit-field' }, [['quarter', 'Quarter note'], ['eighth', 'Eighth note'], ['sixteenth', 'Sixteenth note'], ['thirtysecond', 'Thirty-second note']].map(([value, label]) => el('option', { value, textContent: t(label) })));
            ui.gridLabel = el('label', { htmlFor: 'midi-edit-grid' }, [el('span', { textContent: t('Grid') }), ui.grid]);
            ui.quantise = button('Quantise', 'midi-edit-quantise');
            ui.tempo = field('midi-edit-tempo', 'Beats per minute', { type: 'number', value: String(core.bpmOf(base.tempoUs)), min: String(core.TEMPO_BPM.min), max: String(core.TEMPO_BPM.max), step: '1', inputMode: 'decimal' });
            ui.setTempo = button('Set tempo', 'midi-edit-set-tempo');
            ui.del = button('Delete selected', 'midi-edit-delete');
            ui.undo = button('Undo', 'midi-edit-undo');
            ui.redo = button('Redo', 'midi-edit-redo');
            ui.reset = button('Reset', 'midi-edit-reset');
            ui.save = button('Save as new MIDI file', 'midi-edit-save');
            ui.save.classList.add('tb-primary');
            const bar = (...children) => el('div', { className: 'midi-edit-row' }, children);
            ui.scope = el('p', { className: 'xinfo-note', id: 'midi-edit-scope' });
            ui.status = el('p', { className: 'zip-extract-status', id: 'midi-edit-status' });
            ui.status.setAttribute('role', 'status');
            ui.all = el('input', { type: 'checkbox' });
            ui.all.setAttribute('aria-label', t('Select all shown notes'));
            ui.all.addEventListener('change', () => {
                state().notes.slice(0, MAX_ROWS).forEach((n) => { if (ui.all.checked) picked.add(n.id); else picked.delete(n.id); });
                ui.body.querySelectorAll('input[type="checkbox"]').forEach((box) => { box.checked = ui.all.checked; });
                refresh();
            });
            ui.body = el('tbody');
            const head = el('tr', null, [el('th', { scope: 'col' }, [ui.all])].concat(['Track', 'Start (ticks)', 'Length (ticks)', 'Pitch', 'Note', 'Velocity'].map((h) => el('th', { scope: 'col', textContent: t(h) }))));
            ui.more = el('p', { className: 'xinfo-note' });
            const table = el('table', { className: 'xinfo-table', id: 'midi-edit-table' }, [el('thead', null, [head]), ui.body]);
            table.setAttribute('aria-label', t('Notes'));
            ui.confirm = el('div', { className: 'midi-edit-confirm hidden', id: 'midi-edit-confirm' });
            ui.confirm.setAttribute('role', 'dialog');
            ui.confirm.setAttribute('aria-modal', 'true');
            ui.confirm.setAttribute('aria-labelledby', 'midi-edit-confirm-title');
            ui.confirmList = el('ul', { className: 'zip-edit-changes', tabIndex: 0 });
            ui.confirmList.setAttribute('aria-label', t('Changes'));
            ui.confirmNotes = el('div', { className: 'zip-edit-notes' });
            ui.confirmYes = el('button', { type: 'button', className: 'tb-btn tb-primary', textContent: t('Choose where to save') });
            ui.confirmNo = el('button', { type: 'button', className: 'tb-btn', textContent: t('Cancel') });
            ui.confirm.append(el('h3', { id: 'midi-edit-confirm-title', textContent: t('Save these changes as a new MIDI file?') }), ui.confirmList, ui.confirmNotes, el('div', { className: 'midi-edit-row' }, [ui.confirmYes, ui.confirmNo]));
            ui.root.append(ui.note, bar(ui.semis.label, ui.transpose, ui.gridLabel, ui.quantise), bar(ui.tempo.label, ui.setTempo, ui.del), bar(ui.undo, ui.redo, ui.reset, ui.save), ui.scope, ui.status, el('div', { className: 'xinfo-scroll', tabindex: '0', role: 'region', 'aria-label': t('Notes') }, [table]), ui.more, ui.confirm);
            ui.transpose.addEventListener('click', onTranspose);
            ui.quantise.addEventListener('click', onQuantise);
            ui.setTempo.addEventListener('click', onTempo);
            ui.del.addEventListener('click', onDelete);
            ui.undo.addEventListener('click', () => step(-1));
            ui.redo.addEventListener('click', () => step(1));
            ui.reset.addEventListener('click', onReset);
            ui.save.addEventListener('click', openConfirm);
            ui.confirmNo.addEventListener('click', closeConfirm);
            ui.confirmYes.addEventListener('click', saveCopy);
            ui.confirm.addEventListener('keydown', (event) => {
                if (event.key === 'Escape') { event.preventDefault(); closeConfirm(); }
            });
            hostListener = onHostMessage;
            win.addEventListener('message', hostListener);
            if (base.unmatched > 0) say(t('{count} notes have no end in the file and will be given one.', { count: base.unmatched }));
            drawTable();
            refresh();
            return ui.root;
        }

        function destroy() {
            if (hostListener) { win.removeEventListener('message', hostListener); hostListener = null; }
            base = null;
            history = null;
            awaitingExport = false;
        }

        return { build, destroy };
    }

    return { create };
});
