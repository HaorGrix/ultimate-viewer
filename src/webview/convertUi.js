/* The Convert button in the viewer header: a keyboard-operable menu of the conversions the open file offers
 * (UVConvert), the status line for the answer, and the hand-off to the extension host, which owns every write
 * through the Save dialog. Document conversion to Markdown or text runs in the host; nothing is written silently.
 * Classic script (window.UVConvertUi). Needs UVConvert (and structConvert.js behind it) and UVSkew. */
(function (root) {
    'use strict';

    /**
     * @param {object} o
     * @param {HTMLElement} o.button   the header button
     * @param {() => string} o.getExt  extension of the open file, lower case
     * @param {() => {name: string, bytes: Uint8Array | null}} o.getFile  the open file's name and bytes
     * @param {(ext: string, api: {deliver: Function, say: Function, getFile: Function}) => Array<{label: string, run: () => void}>} [o.extraItems]  conversions other scripts add for the open file; api.deliver(result) shows the loss dialog and hands the bytes to the Save dialog
     * @param {(message: object, transfer?: Transferable[]) => void} o.post
     * @param {(key: string, vars?: object) => string} o.t
     * @param {(message: string) => void} o.say  calm status line under the header
     */
    function create(o) {
        const doc = root.document;
        const { button, t } = o;
        let current = [];
        let exporting = false;

        const menu = doc.createElement('div');
        menu.className = 'uv-menu uv-convert-menu hidden';
        menu.setAttribute('role', 'menu');
        menu.setAttribute('aria-label', t('Convert'));
        button.parentElement.appendChild(menu);
        button.setAttribute('aria-haspopup', 'menu');
        button.setAttribute('aria-expanded', 'false');

        const buttons = () => Array.from(menu.querySelectorAll('[role="menuitem"]'));

        // ---- the answer to "what is lost", asked before anything is saved ----
        function confirm(title, notes, accept) {
            return new Promise((resolve) => {
                const before = doc.activeElement;
                const backdrop = doc.createElement('div');
                backdrop.className = 'uv-cv-backdrop';
                const box = doc.createElement('div');
                box.className = 'uv-cv-dialog';
                box.setAttribute('role', 'dialog');
                box.setAttribute('aria-modal', 'true');
                box.setAttribute('aria-labelledby', 'uv-cv-title');
                const h = doc.createElement('h2');
                h.id = 'uv-cv-title';
                h.className = 'uv-cv-title';
                h.textContent = title;
                const list = doc.createElement('ul');
                list.className = 'uv-cv-notes';
                for (const n of notes) { const li = doc.createElement('li'); li.textContent = n; list.appendChild(li); }
                const actions = doc.createElement('div');
                actions.className = 'uv-cv-actions';
                const cancel = doc.createElement('button');
                cancel.type = 'button'; cancel.className = 'tb-btn'; cancel.textContent = t('Cancel');
                const go = doc.createElement('button');
                go.type = 'button'; go.className = 'tb-btn tb-primary'; go.textContent = accept;
                actions.append(cancel, go);
                box.append(h, list, actions);
                backdrop.appendChild(box);
                doc.body.appendChild(backdrop);
                const done = (value) => { doc.removeEventListener('keydown', onKey, true); backdrop.remove(); if (before && before.focus) before.focus(); resolve(value); };
                function onKey(event) {
                    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); done(false); } else if (event.key === 'Tab') {
                        const order = [cancel, go];
                        const at = order.indexOf(doc.activeElement);
                        event.preventDefault();
                        order[(at + (event.shiftKey ? -1 : 1) + order.length) % order.length].focus();
                    }
                }
                doc.addEventListener('keydown', onKey, true);
                cancel.addEventListener('click', () => done(false));
                go.addEventListener('click', () => done(true));
                go.focus();
            });
        }

        /**
         * Runs a conversion with a Cancel button. A box with Cancel appears when the work takes longer than a moment. Cancel (or Escape) answers at once:
         * the result of the abandoned work is dropped and nothing reaches the Save dialog. The signal is given to the work so a converter that checks it can stop early.
         * @param {string} label  name of the target, for the box
         * @param {(signal: AbortSignal) => Promise<any>} work
         * @returns {Promise<{cancelled: boolean, value?: any}>}
         */
        async function run(label, work) {
            const controller = new root.AbortController();
            let box = null;
            let cancel;
            const cancelled = new Promise((resolve) => { cancel = () => resolve(true); });
            const onKey = (event) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancel(); } };
            const timer = root.setTimeout(() => {
                box = doc.createElement('div');
                box.className = 'uv-cv-backdrop';
                const dialog = doc.createElement('div');
                dialog.className = 'uv-cv-dialog';
                dialog.setAttribute('role', 'alertdialog');
                dialog.setAttribute('aria-modal', 'true');
                dialog.setAttribute('aria-labelledby', 'uv-cv-busy-title');
                const h = doc.createElement('h2');
                h.id = 'uv-cv-busy-title'; h.className = 'uv-cv-title'; h.textContent = t('Converting to {format}...', { format: label });
                const stop = doc.createElement('button');
                stop.type = 'button'; stop.className = 'tb-btn tb-primary'; stop.textContent = t('Cancel');
                stop.addEventListener('click', cancel);
                const actions = doc.createElement('div');
                actions.className = 'uv-cv-actions';
                actions.appendChild(stop);
                dialog.append(h, actions);
                box.appendChild(dialog);
                doc.body.appendChild(box);
                doc.addEventListener('keydown', onKey, true);
                stop.focus();
            }, 300);
            try {
                const outcome = await Promise.race([Promise.resolve().then(() => work(controller.signal)).then((value) => ({ value })), cancelled.then(() => ({ cancelled: true }))]);
                if (outcome.cancelled) { controller.abort(); o.say(t('The conversion was cancelled.')); return { cancelled: true }; }
                return { cancelled: false, value: outcome.value };
            } finally {
                root.clearTimeout(timer);
                doc.removeEventListener('keydown', onKey, true);
                if (box) box.remove();
            }
        }

        // The host refuses an export whose whole name is over 200 characters and says nothing, so the base name is cut at 150 UTF-16 units without splitting a pair.
        function baseName(name) {
            // eslint-disable-next-line no-control-regex -- control characters are removed from the suggested file name on purpose
            const clean = String(name).replace(/\.[^./\\]*$/, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '');
            let cut = '';
            for (const ch of clean) { if (cut.length + ch.length > 150) break; cut += ch; }
            return cut.replace(/[ .]+$/, '') || 'converted';
        }

        /** Converts the open file's text and sends the result to the Save dialog, after showing any loss. */
        async function runData(ext, option) {
            const file = o.getFile();
            if (!file.bytes) { o.say(t('The file is not loaded yet.')); return; }
            let text;
            try { text = new TextDecoder('utf-8', { fatal: true }).decode(file.bytes); } catch {
                o.say(t('This file is not valid UTF-8 text, so it cannot be converted here.'));
                return;
            }
            const result = root.UVConvert.run(ext, option.format, text);
            if (!result.ok) { o.say(t('The conversion failed: {reason}', { reason: result.error.message })); return; }
            await deliver({ label: option.label, warnings: result.warnings, ext: result.ext, data: new TextEncoder().encode(result.text) });
        }

        /**
         * The last step of every converter: shows what is lost (when anything is), then sends the bytes to the Save dialog.
         * @param {{label: string, warnings: string[], ext: string, data: Uint8Array}} result
         */
        async function deliver(result) {
            const file = o.getFile();
            const notes = result.warnings.map((w) => t(w));
            if (notes.length && !(await confirm(t('Convert to {format}? Some things change.', { format: result.label }), notes, t('Save...')))) { o.say(t('The conversion was cancelled.')); return; }
            exportBytes(baseName(file.name) + '.' + result.ext, result.ext, result.data);
        }

        /** Sends converted bytes to the host's Save dialog; the status line reports the answer. Other scripts (convertMedia.js) use this. */
        function exportBytes(name, format, bytes) {
            const data = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes : bytes.slice();
            exporting = true;
            o.post({ type: 'exportFile', name, format, data: data.buffer }, [data.buffer]);
        }

        function itemsFor(ext) {
            root.UVSkew.need(root, ['UVConvert']);
            const items = root.UVConvert.documentItems(ext).map((item) => ({
                label: t(item.label),
                run: () => o.post({ type: 'convertDocument', target: item.target, destination: item.destination }),
            }));
            if (root.UVConvert.DATA_MENU_EXTENSIONS.includes(ext)) {
                for (const option of root.UVConvert.options(ext)) items.push({ label: t('Convert to {format}...', { format: option.label }), run: () => { void runData(ext, option); } });
            }
            return items.concat(o.extraItems ? o.extraItems(ext, { deliver, run, say: o.say, getFile: o.getFile }) : []);
        }

        /** Shows or hides the button for the open file and rebuilds the menu. */
        function refresh() {
            closeMenu(false);
            current = itemsFor(o.getExt());
            button.classList.toggle('hidden', current.length === 0);
            menu.textContent = '';
            for (const item of current) {
                const el = doc.createElement('button');
                el.type = 'button';
                el.className = 'uv-menu-item';
                el.setAttribute('role', 'menuitem');
                el.tabIndex = -1;
                el.textContent = item.label;
                el.addEventListener('click', () => { closeMenu(true); item.run(); });
                menu.appendChild(el);
            }
        }

        function openMenu() {
            const box = button.getBoundingClientRect();
            const top = Math.round(box.bottom + 2);
            menu.style.top = top + 'px';
            menu.style.maxHeight = Math.max(120, root.innerHeight - top - 8) + 'px';
            menu.style.left = Math.max(4, Math.round(Math.min(box.left, root.innerWidth - 240))) + 'px';
            menu.classList.remove('hidden');
            button.setAttribute('aria-expanded', 'true');
            const first = buttons()[0];
            if (first) first.focus();
        }

        function closeMenu(restoreFocus) {
            if (menu.classList.contains('hidden')) return;
            menu.classList.add('hidden');
            button.setAttribute('aria-expanded', 'false');
            if (restoreFocus) button.focus();
        }

        button.addEventListener('click', () => (menu.classList.contains('hidden') ? openMenu() : closeMenu(true)));
        button.addEventListener('keydown', (event) => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); openMenu(); }
        });
        menu.addEventListener('keydown', (event) => {
            const items = buttons();
            const at = items.indexOf(doc.activeElement);
            const move = (to) => { event.preventDefault(); items[(to + items.length) % items.length].focus(); };
            if (event.key === 'ArrowDown') move(at + 1);
            else if (event.key === 'ArrowUp') move(at - 1);
            else if (event.key === 'Home') move(0);
            else if (event.key === 'End') move(items.length - 1);
            else if (event.key === 'Escape') { event.preventDefault(); closeMenu(true); }
            else if (event.key === 'Tab') closeMenu(false);
        });
        doc.addEventListener('mousedown', (event) => {
            if (!menu.classList.contains('hidden') && !menu.contains(event.target) && event.target !== button) closeMenu(false);
        });

        /** The host's answer to a conversion request. */
        function onHostMessage(message) {
            if (message.type === 'convertDone') o.say(message.destination === 'open' ? t('Converted. Opened {name} as a new document.', { name: message.name }) : t('Converted. Saved as {name}.', { name: message.name }));
            else if (message.type === 'convertFailed') o.say(t('The conversion failed: {reason}', { reason: message.message }));
            else if (message.type === 'convertCancelled') o.say(t('The conversion was cancelled.'));
            else return false;
            return true;
        }

        // The Save dialog's answer to an export this script asked for (other scripts answer their own).
        root.addEventListener('message', (event) => {
            const message = event.data;
            if (!exporting || !message || (message.type !== 'exportSaved' && message.type !== 'exportCancelled' && message.type !== 'exportFailed')) return;
            exporting = false;
            if (message.type === 'exportFailed') o.say(String(message.message || t('The file could not be saved. Nothing was written.')));
            else o.say(message.type === 'exportSaved' ? t('Saved {name}', { name: String(message.name || '') }) : t('The conversion was cancelled.'));
        });

        return { refresh, onHostMessage, confirm, exportBytes, run };
    }

    root.UVConvertUi = { create };
})(typeof self !== 'undefined' ? self : this);
