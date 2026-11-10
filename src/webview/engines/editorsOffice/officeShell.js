/* Shared frame for the Office copy editors: a full-page panel with a title, a toolbar, a status line, a body, the
 * confirmation that lists every change and what is lost, and the hand-off to the Save dialog through the export message.
 * No file logic here. Loaded as a classic script (window.UVOfficeShell). */
(function (root, factory) {
    root.UVOfficeShell = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /**
     * @param {object} ctx  the viewer context (t, postMessage)
     * @param {Window} win
     * @param {{ title: string, label: string }} options  title shown in the header, accessible name of the panel
     */
    function create(ctx, win, options) {
        const doc = win.document;
        const t = (key, vars) => ctx.t(key, vars);
        let awaiting = false;
        let opener = null;

        function el(tag, props, children) {
            const node = Object.assign(doc.createElement(tag), props || {});
            (children || []).forEach((child) => node.append(child));
            return node;
        }

        const root = el('div', { className: 'office-edit hidden' });
        root.setAttribute('role', 'region');
        root.setAttribute('aria-label', options.label);
        const title = el('h2', { className: 'office-edit-title', textContent: options.title });
        const close = el('button', { type: 'button', className: 'tb-btn', textContent: t('Close') });
        const head = el('div', { className: 'office-edit-head' }, [title, close]);
        const note = el('p', { className: 'office-edit-note' });
        const toolbar = el('div', { className: 'office-edit-tools' });
        toolbar.setAttribute('role', 'toolbar');
        toolbar.setAttribute('aria-label', options.label);
        const status = el('p', { className: 'office-edit-status', textContent: '' });
        status.setAttribute('role', 'status');
        const body = el('div', { className: 'office-edit-body' });
        root.append(head, note, toolbar, status, body);

        const dialog = el('div', { className: 'office-edit-confirm hidden' });
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-modal', 'true');
        const dialogTitle = el('h2', { id: 'office-edit-confirm-title' });
        dialog.setAttribute('aria-labelledby', 'office-edit-confirm-title');
        const dialogList = el('ul', { className: 'office-edit-changes', tabIndex: 0 });
        dialogList.setAttribute('aria-label', t('Changes'));
        const dialogNotes = el('ul', { className: 'office-edit-notes' });
        dialogNotes.setAttribute('aria-label', t('What is lost'));
        const yes = el('button', { type: 'button', className: 'tb-btn tb-primary' });
        const no = el('button', { type: 'button', className: 'tb-btn', textContent: t('Cancel') });
        dialog.append(dialogTitle, dialogList, dialogNotes, el('div', { className: 'office-edit-buttons' }, [yes, no]));
        // The dialog lives in its own layer so it can show while the panel is hidden (the spreadsheet only needs the confirmation).
        const layer = el('div', { className: 'office-edit-layer' }, [dialog]);
        doc.getElementById('app-container').append(layer);

        let resolveConfirm = null;
        function finishConfirm(value) {
            dialog.classList.add('hidden');
            const done = resolveConfirm;
            resolveConfirm = null;
            if (opener && opener.focus) opener.focus();
            if (done) done(value);
        }
        yes.addEventListener('click', () => finishConfirm(true));
        no.addEventListener('click', () => finishConfirm(false));
        dialog.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') { event.stopPropagation(); finishConfirm(false); return; }
            if (event.key !== 'Tab') return;
            const order = [dialogList, yes, no];
            const at = order.indexOf(doc.activeElement);
            event.preventDefault();
            order[(at + (event.shiftKey ? order.length - 1 : 1)) % order.length].focus();
        });

        function onHostMessage(event) {
            const message = event.data;
            if (!awaiting || !message || typeof message !== 'object') return;
            if (message.type === 'exportSaved') { awaiting = false; shell.say(t('Saved {name}', { name: String(message.name || '') })); } else if (message.type === 'exportCancelled') { awaiting = false; shell.say(t('Nothing was saved.')); }
        }
        win.addEventListener('message', onHostMessage);

        const shell = {
            root, body, toolbar, status, note,
            /** Adds a toolbar button and returns it. */
            button(label, onClick, primary) {
                const node = el('button', { type: 'button', className: 'tb-btn' + (primary ? ' tb-primary' : ''), textContent: label });
                node.addEventListener('click', onClick);
                toolbar.append(node);
                return node;
            },
            say(text) { status.textContent = text; if (options.mirror) ctx.say(text); },
            /** Shows the changes and losses; resolves true when the person accepts. */
            confirm(heading, changes, losses, acceptLabel) {
                opener = doc.activeElement;
                dialogTitle.textContent = heading;
                dialogList.textContent = '';
                (changes.length ? changes : [t('No changes. The copy has the same content as the original.')]).forEach((line) => dialogList.append(el('li', { textContent: line })));
                dialogNotes.textContent = '';
                losses.forEach((line) => dialogNotes.append(el('li', { textContent: line })));
                yes.textContent = acceptLabel;
                dialog.classList.remove('hidden');
                yes.focus();
                return new Promise((resolve) => { resolveConfirm = resolve; });
            },
            /** Sends the new file to the Save dialog. The original file is never written. */
            exportCopy(name, format, bytes) {
                const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
                awaiting = true;
                ctx.postMessage({ type: 'exportFile', name, format, data: buffer }, [buffer]);
                shell.say(t('Choose where to save the new file...'));
            },
            show() { root.classList.remove('hidden'); },
            hide() { root.classList.add('hidden'); dialog.classList.add('hidden'); },
            onClose(handler) { close.addEventListener('click', handler); },
            destroy() { win.removeEventListener('message', onHostMessage); root.remove(); layer.remove(); },
        };
        return shell;
    }

    return { create };
});
