/* Tar editor controls for tar, tgz and the other tarball types the archive viewer reads: rename, delete, add a file,
 * reset, and save as a new tar or gzip tar after a confirmation that lists every change. Opt-in through the allowEditing
 * setting (the host sets fileData.copyEditing). The original is never changed: the result goes through the export dialog.
 * Logic lives in tarEditCore.js. Loaded as a classic script (window.UVTarEditUi). */
(function (root, factory) {
    root.UVTarEditUi = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /**
     * Wires the editor to the archive viewer. `hooks`:
     *   level()          the open outermost level ({ tarBytes?, backend?, zipLike }), or null
     *   editable()       true when that level is a tarball the editor may change
     *   selected()       stored name of the picked tree row, or null
     *   setZip(zipLike)  shows an edited list in the tree
     *   readEntry(entry, maxBytes)  capped read of one entry (for archives read through a backend)
     *   reload()         opens the file again from the original bytes (Reset)
     */
    function create(ctx, win, hooks) {
        const core = win.UVTarEditCore;
        const doc = win.document;
        const t = (key, vars) => ctx.t(key, vars);
        const { fileData } = ctx;
        const ui = {};
        let built = false;
        let shown = null;
        let entries = null;
        let loadNote = { droppedRecords: 0, defaultsUsed: false };
        let log = [];
        let busy = false;
        let awaiting = null;
        let formMode = null;
        let pendingAdd = null;
        let pendingFormat = 'tar';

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

        function setBusy(value) {
            busy = value;
            [ui.rename, ui.remove, ui.add, ui.reset, ui.saveTar, ui.saveTgz].forEach((node) => { node.disabled = value; });
            if (value) ui.root.setAttribute('aria-busy', 'true'); else ui.root.removeAttribute('aria-busy');
        }

        function build() {
            built = true;
            ui.root = el('div', { className: 'zip-edit hidden', id: 'tar-edit' });
            ui.root.setAttribute('role', 'group');
            ui.root.setAttribute('aria-label', t('Edit tar archive'));
            ui.note = el('p', { className: 'zip-edit-note', textContent: t('Edits are saved as a new tar or gzip tar. The original file is not changed.') });
            ui.rename = button('Rename', 'tar-edit-rename');
            ui.remove = button('Delete', 'tar-edit-delete');
            ui.add = button('Add file', 'tar-edit-add');
            ui.reset = button('Reset', 'tar-edit-reset');
            ui.saveTar = button('Save as new tar', 'tar-edit-save-tar');
            ui.saveTgz = button('Save as new tgz', 'tar-edit-save-tgz');
            ui.saveTar.classList.add('tb-primary');
            ui.buttons = el('div', { className: 'zip-tool-buttons' }, [ui.rename, ui.remove, ui.add, ui.reset, ui.saveTar, ui.saveTgz]);
            ui.label = el('label', { htmlFor: 'tar-edit-name', id: 'tar-edit-label' });
            ui.input = el('input', { type: 'text', id: 'tar-edit-name', className: 'zip-search', autocomplete: 'off', spellcheck: false });
            ui.ok = el('button', { type: 'submit', className: 'tb-btn tb-primary', textContent: t('OK') });
            ui.cancel = button('Cancel', 'tar-edit-form-cancel');
            ui.form = el('form', { className: 'zip-edit-form hidden', id: 'tar-edit-form' }, [ui.label, ui.input, el('div', { className: 'zip-tool-buttons' }, [ui.ok, ui.cancel])]);
            ui.status = el('p', { className: 'zip-extract-status hidden', id: 'tar-edit-status' });
            ui.status.setAttribute('role', 'status');
            ui.root.append(ui.note, ui.buttons, ui.form, ui.status);

            ui.confirm = el('div', { className: 'zip-edit-confirm hidden', id: 'tar-edit-confirm' });
            ui.confirm.setAttribute('role', 'dialog');
            ui.confirm.setAttribute('aria-modal', 'true');
            ui.confirm.setAttribute('aria-labelledby', 'tar-edit-confirm-title');
            ui.confirmTitle = el('h2', { id: 'tar-edit-confirm-title' });
            ui.confirmList = el('ul', { className: 'zip-edit-changes', tabIndex: 0 });
            ui.confirmList.setAttribute('aria-label', t('Changes'));
            ui.confirmNotes = el('div', { className: 'zip-edit-notes' });
            ui.confirmYes = el('button', { type: 'button', className: 'tb-btn tb-primary', textContent: t('Choose where to save') });
            ui.confirmNo = el('button', { type: 'button', className: 'tb-btn', textContent: t('Cancel') });
            ui.confirm.append(ui.confirmTitle, ui.confirmList, ui.confirmNotes, el('div', { className: 'zip-tool-buttons' }, [ui.confirmYes, ui.confirmNo]));

            doc.querySelector('#zip-sidebar .zip-tools').append(ui.root);
            doc.getElementById('zip-viewer').append(ui.confirm);

            ui.rename.addEventListener('click', () => openForm('rename'));
            ui.add.addEventListener('click', requestAdd);
            ui.remove.addEventListener('click', removeSelected);
            ui.reset.addEventListener('click', () => void reset());
            ui.saveTar.addEventListener('click', () => openConfirm('tar'));
            ui.saveTgz.addEventListener('click', () => openConfirm('tgz'));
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
                event.preventDefault();
                order[(at + (event.shiftKey ? order.length - 1 : 1)) % order.length].focus();
            });
            win.addEventListener('message', onHostMessage);
        }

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
            (ui.rename.disabled ? ui.saveTar : ui.rename).focus();
        }

        function submitForm() {
            if (busy || !entries) return;
            const mode = formMode;
            const value = ui.input.value;
            try {
                if (mode === 'rename') {
                    const result = core.renameEntry(entries, hooks.selected(), value);
                    apply(result, 'Renamed. Nothing is written until you save.');
                } else {
                    if (!pendingAdd) throw new core.EditError('missing', 'No file is waiting to be added.');
                    const result = core.addEntry(entries, value, pendingAdd.data, Math.floor(Date.now() / 1000));
                    apply(result, 'Added. Nothing is written until you save.');
                }
                closeForm();
            } catch (error) {
                fail(error);
            }
        }

        function apply(result, message) {
            entries = result.entries;
            log.push(result.change);
            hooks.setZip(core.toZipLike(entries));
            say(t(message));
        }

        function removeSelected() {
            const name = hooks.selected();
            if (!name) { say(t('Pick an item in the list first.')); return; }
            if (!entries) return;
            try {
                apply(core.deleteEntry(entries, name), 'Deleted. Nothing is written until you save.');
            } catch (error) {
                fail(error);
            }
        }

        function requestAdd() {
            awaiting = 'add';
            ctx.postMessage({ type: 'pickFileToAdd' });
            say(t('Choose a file in the dialog...'));
        }

        function onHostMessage(event) {
            const message = event.data;
            if (!message || typeof message !== 'object' || !awaiting) return;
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

        function translateLine(line) {
            const rename = /^Rename (.*) to (.*)$/.exec(line);
            if (rename) return t('Rename {from} to {to}', { from: rename[1], to: rename[2] });
            const del = /^Delete (.*)$/.exec(line);
            if (del) return t('Delete {name}', { name: del[1] });
            const add = /^Add (.*) \((\d+) bytes\)$/.exec(line);
            return add ? t('Add {name} ({size} bytes)', { name: add[1], size: add[2] }) : line;
        }

        function openConfirm(format) {
            if (log.length === 0) { say(t('There are no changes to save.')); return; }
            pendingFormat = format;
            const { lines } = core.describeChanges(log, {});
            ui.confirmTitle.textContent = format === 'tgz' ? t('Save these changes as a new tgz?') : t('Save these changes as a new tar?');
            ui.confirmList.textContent = '';
            lines.forEach((line) => ui.confirmList.append(el('li', { textContent: translateLine(line) })));
            ui.confirmNotes.textContent = '';
            core.notesFor(fileData.ext, loadNote).forEach((note) => ui.confirmNotes.append(el('p', { textContent: t(note) })));
            ui.confirmNotes.append(el('p', { textContent: t('The original is not changed.') }));
            ui.confirm.classList.remove('hidden');
            ui.confirmYes.focus();
        }

        function closeConfirm() {
            ui.confirm.classList.add('hidden');
            (pendingFormat === 'tgz' ? ui.saveTgz : ui.saveTar).focus();
        }

        /** The compression library, loaded when a tgz is saved. */
        function loadFflate() {
            if (win.fflate) return Promise.resolve();
            return new Promise((resolve, reject) => {
                const script = doc.createElement('script');
                script.src = new win.URL((win.__uvLibBase || 'libs/') + 'fflate.min.js', win.location.href).href;
                script.onload = () => resolve();
                script.onerror = () => reject(new Error(t('The compression library could not be loaded.')));
                doc.head.appendChild(script);
            });
        }

        async function saveCopy() {
            closeConfirm();
            if (busy || !entries) return;
            setBusy(true);
            say(t('Writing the new archive...'));
            try {
                if (pendingFormat === 'tgz') await loadFflate();
                const result = core.buildCopy(entries, pendingFormat, win.fflate);
                const buffer = result.bytes.buffer.slice(result.bytes.byteOffset, result.bytes.byteOffset + result.bytes.byteLength);
                awaiting = 'export';
                ctx.postMessage({ type: 'exportFile', name: core.copyName(fileData.name, result.format), format: result.format, data: buffer }, [buffer]);
                say(t('Choose where to save the new archive...'));
            } catch (error) {
                awaiting = null;
                fail(error);
            } finally {
                setBusy(false);
            }
        }

        /** Reads the open archive into the editable list. */
        async function load(level) {
            setBusy(true);
            say(t('Reading the archive for editing...'));
            try {
                let loaded;
                if (level.tarBytes) {
                    const parsed = core.parseTar(level.tarBytes);
                    loaded = parsed.entries;
                    loadNote = { droppedRecords: parsed.droppedRecords, defaultsUsed: false };
                } else {
                    loaded = await core.fromZipLike(level.zipLike, hooks.readEntry);
                    loadNote = { droppedRecords: 0, defaultsUsed: true };
                }
                if (shown !== level) return;
                entries = loaded;
                say('');
            } catch (error) {
                if (shown === level) { entries = null; ui.root.classList.add('hidden'); }
                fail(error);
                ctx.say(error instanceof core.EditError ? t(error.message) : String(error && error.message));
            } finally {
                setBusy(false);
            }
        }

        return {
            /** Shows or hides the controls for the open level, and starts reading it when a different archive is shown. */
            sync() {
                if (!built) build();
                const on = fileData.copyEditing === true && !fileData.decrypted && hooks.editable();
                const level = on ? hooks.level() : null;
                ui.root.classList.toggle('hidden', !on);
                if (!on) {
                    ui.confirm.classList.add('hidden');
                    shown = null;
                    return;
                }
                if (level !== shown) {
                    shown = level;
                    entries = null;
                    log = [];
                    awaiting = null;
                    pendingAdd = null;
                    say('');
                    ui.confirm.classList.add('hidden');
                    ui.form.classList.add('hidden');
                    void load(level);
                }
            },
            changes: () => log.slice(),
        };
    }

    return { create };
});
