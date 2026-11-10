/* Archive editor controls for zip-family files: rename, delete, add a file, reset, and save as a new zip after a
 * confirmation that lists every change. Opt-in through the allowEditing setting (the host sets fileData.copyEditing).
 * The original file is never changed: the result goes through the export dialog. Logic lives in archiveEditCore.js.
 * Loaded as a classic script (window.UVArchiveEditUi). */
(function (root, factory) {
    root.UVArchiveEditUi = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /**
     * Wires the editor to the archive viewer. `hooks`:
     *   zip()            the open level's JSZip object, or null
     *   editable()       true when the open level is a top-level zip-family archive
     *   selected()       stored name of the picked tree row, or null
     *   refresh()        redraws the tree from zip()
     *   readEntry(entry, maxBytes)  capped read of one entry
     *   sizeOf(entry)    declared size
     *   reload()         opens the file again from the original bytes (Reset)
     */
    function create(ctx, win, hooks) {
        const core = win.UVArchiveEditCore;
        const doc = win.document;
        const t = (key, vars) => ctx.t(key, vars);
        const { fileData } = ctx;
        let log = [];
        let busy = false;
        let built = false;
        let awaiting = null;
        let shown = null;
        const ui = {};

        function el(tag, props, children) {
            const node = Object.assign(doc.createElement(tag), props || {});
            (children || []).forEach((child) => node.append(child));
            return node;
        }
        const button = (key, id) => el('button', { type: 'button', className: 'tb-btn', id, textContent: t(key) });

        function say(text) {
            ui.status.textContent = text;
            ui.status.classList.toggle('hidden', !text);
        }

        function fail(error) {
            say(error instanceof core.EditError ? t(error.message) : t('The change could not be made: {reason}', { reason: error && error.message ? error.message : String(error) }));
        }

        function names() { return Object.keys(hooks.zip().files); }
        function totalBytes() { return Object.values(hooks.zip().files).reduce((sum, entry) => sum + (entry.dir ? 0 : hooks.sizeOf(entry)), 0); }

        function build() {
            built = true;
            ui.root = el('div', { className: 'zip-edit hidden', id: 'zip-edit' });
            ui.root.setAttribute('role', 'group');
            ui.root.setAttribute('aria-label', t('Edit archive'));
            ui.note = el('p', { className: 'zip-edit-note', textContent: t('Edits are saved as a new zip. The original file is not changed.') });
            ui.rename = button('Rename', 'zip-edit-rename');
            ui.remove = button('Delete', 'zip-edit-delete');
            ui.add = button('Add file', 'zip-edit-add');
            ui.reset = button('Reset', 'zip-edit-reset');
            ui.save = button('Save as new zip', 'zip-edit-save');
            ui.save.classList.add('tb-primary');
            ui.buttons = el('div', { className: 'zip-tool-buttons' }, [ui.rename, ui.remove, ui.add, ui.reset, ui.save]);
            ui.label = el('label', { htmlFor: 'zip-edit-name', id: 'zip-edit-label' });
            ui.input = el('input', { type: 'text', id: 'zip-edit-name', className: 'zip-search', autocomplete: 'off', spellcheck: false });
            ui.ok = el('button', { type: 'submit', className: 'tb-btn tb-primary', textContent: t('OK') });
            ui.cancel = button('Cancel', 'zip-edit-form-cancel');
            ui.form = el('form', { className: 'zip-edit-form hidden', id: 'zip-edit-form' }, [ui.label, ui.input, el('div', { className: 'zip-tool-buttons' }, [ui.ok, ui.cancel])]);
            ui.status = el('p', { className: 'zip-extract-status hidden', id: 'zip-edit-status' });
            ui.status.setAttribute('role', 'status');
            ui.root.append(ui.note, ui.buttons, ui.form, ui.status);

            ui.confirm = el('div', { className: 'zip-edit-confirm hidden', id: 'zip-edit-confirm' });
            ui.confirm.setAttribute('role', 'dialog');
            ui.confirm.setAttribute('aria-modal', 'true');
            ui.confirm.setAttribute('aria-labelledby', 'zip-edit-confirm-title');
            ui.confirmTitle = el('h2', { id: 'zip-edit-confirm-title', textContent: t('Save these changes as a new zip?') });
            ui.confirmList = el('ul', { className: 'zip-edit-changes', tabIndex: 0 });
            ui.confirmList.setAttribute('aria-label', t('Changes'));
            ui.confirmNotes = el('div', { className: 'zip-edit-notes' });
            ui.confirmYes = el('button', { type: 'button', className: 'tb-btn tb-primary', textContent: t('Choose where to save') });
            ui.confirmNo = el('button', { type: 'button', className: 'tb-btn', textContent: t('Cancel') });
            ui.confirm.append(ui.confirmTitle, ui.confirmList, ui.confirmNotes, el('div', { className: 'zip-tool-buttons' }, [ui.confirmYes, ui.confirmNo]));

            const tools = doc.querySelector('#zip-sidebar .zip-tools');
            tools.append(ui.root);
            doc.getElementById('zip-viewer').append(ui.confirm);

            ui.rename.addEventListener('click', () => openForm('rename'));
            ui.add.addEventListener('click', requestAdd);
            ui.remove.addEventListener('click', removeSelected);
            ui.reset.addEventListener('click', () => void reset());
            ui.save.addEventListener('click', openConfirm);
            ui.cancel.addEventListener('click', closeForm);
            ui.form.addEventListener('submit', (event) => { event.preventDefault(); submitForm(); });
            ui.form.addEventListener('keydown', (event) => { if (event.key === 'Escape') { event.stopPropagation(); closeForm(); } });
            ui.confirmNo.addEventListener('click', closeConfirm);
            ui.confirmYes.addEventListener('click', () => void saveCopy());
            ui.confirm.addEventListener('keydown', (event) => {
                if (event.key === 'Escape') { event.stopPropagation(); closeConfirm(); return; }
                if (event.key !== 'Tab') return;
                const order = [ui.confirmList, ui.confirmYes, ui.confirmNo];
                const at = order.indexOf(doc.activeElement);
                const next = order[(at + (event.shiftKey ? order.length - 1 : 1)) % order.length];
                event.preventDefault();
                next.focus();
            });
            win.addEventListener('message', onHostMessage);
        }

        function setBusy(value) {
            busy = value;
            [ui.rename, ui.remove, ui.add, ui.reset, ui.save].forEach((node) => { node.disabled = value; });
            if (value) ui.root.setAttribute('aria-busy', 'true'); else ui.root.removeAttribute('aria-busy');
        }

        let formMode = null;
        let pendingAdd = null;
        function openForm(mode, preset) {
            formMode = mode;
            if (mode === 'rename') {
                const from = hooks.selected();
                if (!from) { say(t('Pick an item in the list first.')); return; }
                ui.label.textContent = t('New name or path for {name}', { name: from });
                ui.input.value = from.replace(/\/$/, '');
            } else {
                ui.label.textContent = t('Name inside the archive for {name}', { name: preset });
                ui.input.value = preset;
            }
            say('');
            ui.form.classList.remove('hidden');
            ui.input.focus();
            ui.input.select();
        }
        function closeForm() {
            ui.form.classList.add('hidden');
            formMode = null;
            pendingAdd = null;
            (ui.rename.disabled ? ui.save : ui.rename).focus();
        }

        async function submitForm() {
            const mode = formMode;
            const value = ui.input.value;
            if (busy) return;
            setBusy(true);
            try {
                if (mode === 'rename') await applyRename(hooks.selected(), value);
                else await applyAdd(value);
                closeForm();
            } catch (error) {
                fail(error);
            } finally {
                setBusy(false);
            }
        }

        async function applyRename(from, to) {
            const zip = hooks.zip();
            const moves = core.planRename(names(), from, to);
            const staged = [];
            for (const [oldName, newName] of moves) {
                const entry = zip.files[oldName];
                if (entry.dir) { staged.push({ newName, dir: true, entry }); continue; }
                staged.push({ newName, dir: false, entry, bytes: await hooks.readEntry(entry, core.LIMITS.maxEntryBytes) });
            }
            moves.forEach(([oldName]) => { if (zip.files[oldName]) zip.remove(oldName); });
            staged.forEach((item) => {
                const options = { date: core.dateOf(item.entry), compression: core.methodOf(item.entry), createFolders: true, dir: item.dir };
                if (typeof item.entry.unixPermissions === 'number') options.unixPermissions = item.entry.unixPermissions;
                if (item.entry.comment) options.comment = item.entry.comment;
                zip.file(item.newName, item.dir ? null : item.bytes, options);
            });
            log.push({ kind: 'rename', from: from.replace(/\/$/, ''), to: core.cleanName(to) });
            hooks.refresh();
            say(t('Renamed. Nothing is written until you save.'));
        }

        function removeSelected() {
            const name = hooks.selected();
            if (!name) { say(t('Pick an item in the list first.')); return; }
            try {
                const removed = core.planDelete(names(), name);
                hooks.zip().remove(name);
                log.push({ kind: 'delete', name: name.replace(/\/$/, '') + (removed.length > 1 ? ' (' + removed.length + ' items)' : '') });
                hooks.refresh();
                say(t('Deleted. Nothing is written until you save.'));
            } catch (error) {
                fail(error);
            }
        }

        function requestAdd() {
            say('');
            ctx.postMessage({ type: 'pickFileToAdd' });
            awaiting = 'add';
            say(t('Choose a file in the dialog...'));
        }

        function onHostMessage(event) {
            const message = event.data;
            if (!message || typeof message !== 'object') return;
            if (awaiting === 'add' && message.type === 'fileToAdd') {
                awaiting = null;
                const data = message.data;
                if (typeof message.name !== 'string' || !(data instanceof win.Uint8Array) || data.length > core.LIMITS.maxEntryBytes) { say(t('The chosen file could not be used.')); return; }
                pendingAdd = { name: message.name, data };
                const picked = hooks.selected();
                const folder = picked ? (picked.endsWith('/') ? picked : picked.includes('/') ? picked.slice(0, picked.lastIndexOf('/') + 1) : '') : '';
                openForm('add', folder + message.name.replace(/[\\/]/g, '_'));
            } else if (awaiting === 'add' && message.type === 'fileToAddCancelled') {
                awaiting = null;
                say('');
            } else if (awaiting === 'add' && message.type === 'fileToAddRefused') {
                awaiting = null;
                say(t(String(message.reason || 'The chosen file could not be used.')));
            } else if (awaiting === 'export' && message.type === 'exportSaved') {
                awaiting = null;
                say(t('Saved {name}', { name: String(message.name || '') }));
            } else if (awaiting === 'export' && message.type === 'exportCancelled') {
                awaiting = null;
                say(t('Export cancelled.'));
            }
        }

        async function applyAdd(value) {
            if (!pendingAdd) throw new core.EditError('missing', 'No file is waiting to be added.');
            const path = core.planAdd(names(), value, pendingAdd.data.length, { totalBytes: totalBytes() });
            hooks.zip().file(path, pendingAdd.data, { binary: true, createFolders: true, date: new win.Date(), compression: 'DEFLATE' });
            log.push({ kind: 'add', name: path, size: pendingAdd.data.length });
            pendingAdd = null;
            hooks.refresh();
            say(t('Added. Nothing is written until you save.'));
        }

        async function reset() {
            if (busy) return;
            setBusy(true);
            try {
                await hooks.reload();
                say(t('Reset to the original archive.'));
            } catch (error) {
                fail(error);
            } finally {
                setBusy(false);
            }
        }

        function openConfirm() {
            if (log.length === 0) { say(t('There are no changes to save.')); return; }
            const { lines, notes } = core.describeChanges(log, { signed: core.hasSignatures(names()), ext: fileData.originalExt || fileData.ext });
            ui.confirmList.textContent = '';
            lines.forEach((line) => ui.confirmList.append(el('li', { textContent: translateLine(line) })));
            ui.confirmNotes.textContent = '';
            notes.forEach((note) => ui.confirmNotes.append(el('p', { textContent: t(note) })));
            ui.confirmNotes.append(el('p', { textContent: t('The result is written as a new zip file. The original is not changed. Compression and dates are kept where possible.') }));
            ui.confirm.classList.remove('hidden');
            ui.confirmYes.focus();
        }
        function translateLine(line) {
            const rename = /^Rename (.*) to (.*)$/.exec(line);
            if (rename) return t('Rename {from} to {to}', { from: rename[1], to: rename[2] });
            const del = /^Delete (.*)$/.exec(line);
            if (del) return t('Delete {name}', { name: del[1] });
            const add = /^Add (.*) \((\d+) bytes\)$/.exec(line);
            return add ? t('Add {name} ({size} bytes)', { name: add[1], size: add[2] }) : line;
        }
        function closeConfirm() {
            ui.confirm.classList.add('hidden');
            ui.save.focus();
        }

        async function saveCopy() {
            closeConfirm();
            if (busy) return;
            setBusy(true);
            say(t('Writing the new zip...'));
            try {
                const result = await core.buildZip(win.JSZip, hooks.zip(), hooks.readEntry);
                const buffer = result.bytes.buffer.slice(result.bytes.byteOffset, result.bytes.byteOffset + result.bytes.byteLength);
                awaiting = 'export';
                ctx.postMessage({ type: 'exportFile', name: core.copyName(fileData.name), format: 'zip', data: buffer }, [buffer]);
                say(t('Choose where to save the new zip...'));
            } catch (error) {
                awaiting = null;
                fail(error);
            } finally {
                setBusy(false);
            }
        }

        return {
            /** Shows or hides the controls for the open level, and forgets the change list when a different archive object is shown. */
            sync() {
                if (!built) build();
                const zip = hooks.zip();
                if (zip !== shown) {
                    shown = zip;
                    log = [];
                    awaiting = null;
                    pendingAdd = null;
                    say('');
                    ui.confirm.classList.add('hidden');
                    ui.form.classList.add('hidden');
                }
                const on = fileData.copyEditing === true && !fileData.decrypted && hooks.editable();
                ui.root.classList.toggle('hidden', !on);
                if (!on) ui.confirm.classList.add('hidden');
            },
            changes: () => log.slice(),
        };
    }

    return { create };
});
