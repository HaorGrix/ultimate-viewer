/* Hex editor controls: an Edit switch in the hex view's toolbar that adds overwrite (hex digits or text), insert,
 * delete, fill, paste, undo and redo, a change list, and Save as a new file. Opt-in through the allowEditing setting
 * (the host sets fileData.hexEditing). The original file is never changed: the result goes through the export dialog.
 * Logic lives in hexEditCore.js; the view hands in `api` (see createHexView). Loaded as a classic script (window.UVHexEditUi). */
(function (root, factory) {
    root.UVHexEditUi = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /**
     * `api`:
     *   bytes()                          the bytes now shown
     *   selection()                      { start, end, cursor }
     *   replace(next, anchor, cursor)    shows new bytes and selects anchor..cursor
     *   say(text)                        the view's status line
     *   focusGrid()                      puts focus back on the grid
     *   setEditing(on)                   tells the grid whether it is editable (aria-readonly)
     */
    function create(ctx, win, api) {
        const core = win.UVHexEditCore;
        const doc = win.document;
        const t = (key, vars) => ctx.t(key, vars);
        const { fileData } = ctx;
        const ui = {};
        let editor = null;
        let on = false;
        let column = 'hex';
        let nibbleAt = null;
        let formMode = null;
        let awaitingExport = false;
        let originalLength = 0;

        function el(tag, props, children) {
            const node = Object.assign(doc.createElement(tag), props || {});
            (children || []).forEach((child) => node.append(child));
            return node;
        }
        const button = (key, id) => el('button', { type: 'button', className: 'tb-btn', id, textContent: t(key) });
        const hex = (n) => '0x' + n.toString(16).toUpperCase().padStart(8, '0');

        function say(text) { ui.status.textContent = text; }

        function fail(error) {
            api.say(error instanceof core.EditError ? t(error.message) : t('The change could not be made: {reason}', { reason: error && error.message ? error.message : String(error) }));
        }

        /** Shows the editor's bytes and selects a range. */
        function show(anchor, cursor) {
            api.replace(editor.bytes(), anchor, cursor);
            nibbleAt = null;
            refresh();
        }

        function refresh() {
            ui.undo.disabled = !editor.canUndo();
            ui.redo.disabled = !editor.canRedo();
            ui.reset.disabled = !editor.modified();
            ui.save.disabled = !editor.modified();
            ui.changesBtn.textContent = t('Changes ({count})', { count: editor.changes().length });
            if (!ui.changes.classList.contains('hidden')) fillChanges();
        }

        function describe(change) {
            const at = hex(change.offset);
            if (change.kind === 'insert') return t('{n}. Insert at {offset}: {after}', { n: change.n, offset: at, after: change.after });
            if (change.kind === 'delete') return t('{n}. Delete at {offset}: {before}', { n: change.n, offset: at, before: change.before });
            if (change.kind === 'fill') return t('{n}. Fill at {offset}: {before} to {after}', { n: change.n, offset: at, before: change.before, after: change.after });
            return t('{n}. Overwrite at {offset}: {before} to {after}', { n: change.n, offset: at, before: change.before, after: change.after });
        }

        function fillChanges() {
            ui.changesList.textContent = '';
            const list = editor.changes();
            if (editor.dropped > 0) ui.changesList.append(el('li', { textContent: t('{count} older changes are kept in the file but not listed.', { count: editor.dropped }) }));
            if (list.length === 0 && editor.dropped === 0) ui.changesList.append(el('li', { textContent: t('No changes yet.') }));
            list.forEach((change) => ui.changesList.append(el('li', { textContent: describe(change) })));
        }

        function build() {
            const toolbar = doc.getElementById('hex-toolbar');
            ui.toggle = button('Edit', 'hex-edit-toggle');
            ui.toggle.setAttribute('aria-pressed', 'false');
            ui.column = el('select', { className: 'tb-select', id: 'hex-edit-column' }, [
                el('option', { value: 'hex', textContent: t('Hex digits') }),
                el('option', { value: 'text', textContent: t('Text') }),
            ]);
            ui.columnLabel = el('label', { htmlFor: 'hex-edit-column', textContent: t('Typing goes to') });
            ui.insert = button('Insert bytes', 'hex-edit-insert');
            ui.remove = button('Delete selection', 'hex-edit-delete');
            ui.fill = button('Fill selection', 'hex-edit-fill');
            ui.paste = button('Paste hex', 'hex-edit-paste');
            ui.undo = button('Undo', 'hex-edit-undo');
            ui.redo = button('Redo', 'hex-edit-redo');
            ui.reset = button('Reset', 'hex-edit-reset');
            ui.changesBtn = button('Changes', 'hex-edit-changes-btn');
            ui.changesBtn.setAttribute('aria-expanded', 'false');
            ui.changesBtn.setAttribute('aria-controls', 'hex-edit-changes');
            ui.save = button('Save as new file', 'hex-edit-save');
            ui.save.classList.add('tb-primary');
            ui.group = el('div', { className: 'hex-group hex-edit-group hidden', id: 'hex-edit-group' }, [ui.columnLabel, ui.column, ui.insert, ui.remove, ui.fill, ui.paste, ui.undo, ui.redo, ui.reset, ui.changesBtn, ui.save]);
            ui.group.setAttribute('role', 'group');
            ui.group.setAttribute('aria-label', t('Edit bytes'));
            toolbar.append(el('div', { className: 'hex-group' }, [ui.toggle]), ui.group);

            ui.note = el('p', { className: 'hex-edit-note hidden', id: 'hex-edit-note' });
            ui.status = el('p', { className: 'hex-edit-note hidden', id: 'hex-edit-status' });
            ui.status.setAttribute('role', 'status');
            ui.label = el('label', { htmlFor: 'hex-edit-value', id: 'hex-edit-label' });
            ui.input = el('input', { type: 'text', id: 'hex-edit-value', className: 'tb-input', autocomplete: 'off', spellcheck: false, size: 40 });
            ui.ok = el('button', { type: 'submit', className: 'tb-btn tb-primary', textContent: t('OK') });
            ui.cancel = button('Cancel', 'hex-edit-form-cancel');
            ui.form = el('form', { className: 'hex-edit-form hidden', id: 'hex-edit-form' }, [ui.label, ui.input, ui.ok, ui.cancel]);
            ui.changes = el('div', { className: 'hex-edit-changes hidden', id: 'hex-edit-changes' });
            ui.changes.setAttribute('role', 'region');
            ui.changes.setAttribute('aria-label', t('Changes'));
            ui.changesList = el('ol', { tabIndex: 0 });
            ui.changesList.setAttribute('aria-label', t('Changes'));
            ui.changes.append(ui.changesList);
            ui.panel = el('div', { className: 'hex-edit-panel hidden', id: 'hex-edit-panel' }, [ui.note, ui.status, ui.form, ui.changes]);
            doc.getElementById('hex-body').before(ui.panel);

            ui.confirm = el('div', { className: 'hex-edit-confirm hidden', id: 'hex-edit-confirm' });
            ui.confirm.setAttribute('role', 'dialog');
            ui.confirm.setAttribute('aria-modal', 'true');
            ui.confirm.setAttribute('aria-labelledby', 'hex-edit-confirm-title');
            ui.confirmTitle = el('h2', { id: 'hex-edit-confirm-title', textContent: t('Save these changes as a new file?') });
            ui.confirmText = el('p');
            ui.confirmList = el('ol', { className: 'hex-edit-confirm-list', tabIndex: 0 });
            ui.confirmList.setAttribute('aria-label', t('Changes'));
            ui.confirmYes = el('button', { type: 'button', className: 'tb-btn tb-primary', textContent: t('Choose where to save') });
            ui.confirmNo = el('button', { type: 'button', className: 'tb-btn', textContent: t('Cancel') });
            ui.confirm.append(ui.confirmTitle, ui.confirmText, ui.confirmList, el('div', { className: 'hex-group' }, [ui.confirmYes, ui.confirmNo]));
            doc.getElementById('hex-viewer').append(ui.confirm);

            ui.toggle.addEventListener('click', () => setOn(!on));
            ui.column.addEventListener('change', () => { column = ui.column.value; nibbleAt = null; });
            ui.insert.addEventListener('click', () => openForm('insert'));
            ui.fill.addEventListener('click', () => openForm('fill'));
            ui.paste.addEventListener('click', () => openForm('paste'));
            ui.remove.addEventListener('click', removeSelection);
            ui.undo.addEventListener('click', () => step('undo'));
            ui.redo.addEventListener('click', () => step('redo'));
            ui.reset.addEventListener('click', reset);
            ui.changesBtn.addEventListener('click', toggleChanges);
            ui.save.addEventListener('click', openConfirm);
            ui.cancel.addEventListener('click', closeForm);
            ui.form.addEventListener('submit', (event) => { event.preventDefault(); submitForm(); });
            ui.form.addEventListener('keydown', (event) => { if (event.key === 'Escape') { event.stopPropagation(); closeForm(); } });
            ui.confirmNo.addEventListener('click', closeConfirm);
            ui.confirmYes.addEventListener('click', saveCopy);
            ui.confirm.addEventListener('keydown', (event) => {
                if (event.key === 'Escape') { event.stopPropagation(); closeConfirm(); return; }
                if (event.key !== 'Tab') return;
                const order = [ui.confirmList, ui.confirmYes, ui.confirmNo];
                const at = order.indexOf(doc.activeElement);
                event.preventDefault();
                order[(at + (event.shiftKey ? order.length - 1 : 1)) % order.length].focus();
            });
            win.addEventListener('message', onHostMessage);
        }

        function setOn(value, quiet) {
            on = value;
            ui.toggle.setAttribute('aria-pressed', String(on));
            ui.group.classList.toggle('hidden', !on);
            ui.panel.classList.toggle('hidden', !on);
            if (!on) { closeForm(); closeConfirm(); }
            api.setEditing(on);
            if (quiet) return;
            if (on) {
                ui.note.textContent = t('Edits are saved as a new file. The original file is not changed. Type hex digits, or switch typing to text.');
                ui.note.classList.remove('hidden');
                api.say(t('Edit mode is on.'));
                api.focusGrid();
            } else {
                api.say(t('Edit mode is off. Changes are kept until you leave this view.'));
            }
        }

        function selectionRange() {
            const s = api.selection();
            return { offset: s.start, count: s.end - s.start + 1, cursor: s.cursor };
        }

        function openForm(mode) {
            formMode = mode;
            ui.label.textContent = mode === 'fill' ? t('Fill the selection with this byte (hex)')
                : mode === 'insert' ? t('Hex bytes to insert before the selected byte')
                    : t('Hex bytes to write from the selected byte');
            ui.input.value = '';
            ui.input.setAttribute('aria-invalid', 'false');
            ui.form.classList.remove('hidden');
            ui.input.focus();
        }

        function closeForm() {
            ui.form.classList.add('hidden');
            formMode = null;
            if (on) api.focusGrid();
        }

        function submitForm() {
            const mode = formMode;
            try {
                const { offset, count } = selectionRange();
                if (mode === 'fill') {
                    const value = core.parseByteValue(ui.input.value);
                    editor.fill(offset, count, value);
                    show(offset, offset + count - 1);
                    api.say(t('Filled {count} bytes.', { count }));
                } else if (mode === 'insert') {
                    const data = core.parseHexText(ui.input.value);
                    editor.insert(offset, data);
                    show(offset, offset + data.length - 1);
                    api.say(t('Inserted {count} bytes.', { count: data.length }));
                } else {
                    const data = core.parseHexText(ui.input.value);
                    editor.overwrite(offset, data, false);
                    show(offset, offset + data.length - 1);
                    api.say(t('Wrote {count} bytes.', { count: data.length }));
                }
                closeForm();
            } catch (error) {
                ui.input.setAttribute('aria-invalid', 'true');
                fail(error);
            }
        }

        function removeSelection() {
            try {
                const { offset, count } = selectionRange();
                editor.remove(offset, count);
                const next = Math.min(offset, editor.length - 1);
                show(next, next);
                api.say(t('Deleted {count} bytes.', { count }));
            } catch (error) {
                fail(error);
            }
        }

        function step(direction) {
            const range = direction === 'undo' ? editor.undo() : editor.redo();
            if (!range) return;
            const last = Math.min(editor.length - 1, range.offset + Math.max(0, range.length - 1));
            show(Math.min(range.offset, editor.length - 1), last);
            api.say(direction === 'undo' ? t('Undone.') : t('Redone.'));
        }

        function reset() {
            editor.reset();
            show(0, 0);
            api.say(t('Reset to the original file.'));
        }

        function toggleChanges() {
            const open = ui.changes.classList.contains('hidden');
            ui.changes.classList.toggle('hidden', !open);
            ui.changesBtn.setAttribute('aria-expanded', String(open));
            if (open) fillChanges();
        }

        function openConfirm() {
            if (!editor.modified()) { api.say(t('There are no changes to save.')); return; }
            ui.confirmText.textContent = t('The new file has {size} bytes (the original has {original}). The original is not changed.', { size: editor.length, original: originalLength });
            ui.confirmList.textContent = '';
            const list = editor.changes();
            if (editor.dropped > 0) ui.confirmList.append(el('li', { textContent: t('{count} older changes are kept in the file but not listed.', { count: editor.dropped }) }));
            list.forEach((change) => ui.confirmList.append(el('li', { textContent: describe(change) })));
            ui.confirm.classList.remove('hidden');
            ui.confirmYes.focus();
        }

        function closeConfirm() {
            ui.confirm.classList.add('hidden');
            if (on) ui.save.focus();
        }

        function saveCopy() {
            closeConfirm();
            const copy = editor.bytes().slice();
            awaitingExport = true;
            ctx.postMessage({ type: 'exportFile', name: core.copyName(fileData.name), format: 'bin', data: copy.buffer }, [copy.buffer]);
            api.say(t('Choose where to save the new file...'));
        }

        function onHostMessage(event) {
            const message = event.data;
            if (!awaitingExport || !message || typeof message !== 'object') return;
            if (message.type === 'exportSaved') { awaitingExport = false; api.say(t('Saved {name}', { name: String(message.name || '') })); }
            else if (message.type === 'exportCancelled') { awaitingExport = false; api.say(t('Export cancelled.')); }
        }

        /** Types a hex digit: the first digit sets the high half of the byte, the second the low half and moves on. */
        function typeDigit(digit) {
            const { cursor } = api.selection();
            const old = editor.bytes()[cursor];
            if (nibbleAt === cursor) {
                editor.overwrite(cursor, Uint8Array.of((old & 0xf0) | digit), true);
                const next = Math.min(cursor + 1, editor.length - 1);
                show(next, next);
                return;
            }
            editor.overwrite(cursor, Uint8Array.of((digit << 4) | (old & 0x0f)), false);
            show(cursor, cursor);
            nibbleAt = cursor;
        }

        function typeCharacter(code) {
            const { cursor } = api.selection();
            editor.overwrite(cursor, Uint8Array.of(code), false);
            const next = Math.min(cursor + 1, editor.length - 1);
            show(next, next);
        }

        function backspace() {
            const s = api.selection();
            if (s.end > s.start) { removeSelection(); return; }
            if (s.start === 0) return;
            editor.remove(s.start - 1, 1);
            show(s.start - 1, s.start - 1);
            api.say(t('Deleted {count} bytes.', { count: 1 }));
        }

        return {
            /** Shows or hides the Edit switch for the open file and starts a fresh buffer when the bytes change. */
            sync(bytes) {
                if (!ui.toggle) build();
                originalLength = bytes ? bytes.length : 0;
                const allowed = fileData.hexEditing === true && !fileData.decrypted && originalLength > 0;
                const tooBig = allowed && bytes.length > core.LIMITS.maxBytes;
                ui.toggle.parentElement.classList.toggle('hidden', !allowed);
                ui.toggle.disabled = tooBig;
                if (tooBig) {
                    ui.toggle.parentElement.classList.remove('hidden');
                    api.say(t('This file is larger than {mb} MB, so the hex view is read-only for it.', { mb: core.LIMITS.maxBytes / (1024 * 1024) }));
                }
                setOn(false, true);
                editor = allowed && !tooBig ? core.createEditor(bytes) : null;
                if (editor) refresh();
                return editor !== null;
            },
            active: () => on && editor !== null,
            moved() { nibbleAt = null; },
            noteColumn(which) { column = which; if (ui.column) ui.column.value = which; nibbleAt = null; },
            /** Handles a key on the grid in edit mode. Returns true when it was an edit key. */
            onKey(event) {
                if (!on || !editor) return false;
                const ctrl = event.ctrlKey || event.metaKey;
                try {
                    if (ctrl && !event.altKey && event.key.toLowerCase() === 'z') { event.preventDefault(); step(event.shiftKey ? 'redo' : 'undo'); return true; }
                    if (ctrl && !event.altKey && event.key.toLowerCase() === 'y') { event.preventDefault(); step('redo'); return true; }
                    if (event.key === 'Delete') { event.preventDefault(); removeSelection(); return true; }
                    if (event.key === 'Backspace') { event.preventDefault(); backspace(); return true; }
                    if (event.key === 'Escape' && nibbleAt !== null) { event.preventDefault(); nibbleAt = null; return true; }
                    if (ctrl || event.altKey || event.key.length !== 1) return false;
                    if (column === 'hex') {
                        if (!/^[0-9a-f]$/i.test(event.key)) return false;
                        event.preventDefault();
                        typeDigit(parseInt(event.key, 16));
                        return true;
                    }
                    const code = event.key.charCodeAt(0);
                    if (code < 0x20 || code > 0x7e) return false;
                    event.preventDefault();
                    typeCharacter(code);
                    return true;
                } catch (error) {
                    fail(error);
                    return true;
                }
            },
            /** Handles pasted text (hex bytes) written from the cursor. Returns true when edit mode took it. */
            onPaste(text) {
                if (!on || !editor) return false;
                try {
                    const data = core.parseHexText(text);
                    const { offset } = selectionRange();
                    editor.overwrite(offset, data, false);
                    show(offset, offset + data.length - 1);
                    api.say(t('Wrote {count} bytes.', { count: data.length }));
                } catch (error) {
                    fail(error);
                }
                return true;
            },
            destroy() {
                win.removeEventListener('message', onHostMessage);
                if (ui.toggle) {
                    ui.toggle.parentElement.remove();
                    ui.group.remove();
                    ui.panel.remove();
                    ui.confirm.remove();
                    Object.keys(ui).forEach((key) => { delete ui[key]; });
                }
                editor = null;
                on = false;
            },
        };
    }

    return { create };
});
