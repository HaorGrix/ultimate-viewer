/* The password dialog shared by every viewer that can open a protected file (PDF, Office, OpenDocument, zip).
 *
 *   const dialog = UVPasswordPrompt.create({ doc, host, t, title, help, className, idPrefix });
 *   const password = await dialog.ask();             // string, or null when the person cancels
 *   dialog.busy('Checking the password...');          // while the file is being checked
 *   const again = await dialog.ask('The password is incorrect. Try again.');
 *   dialog.close();
 *
 * It is a modal dialog inside `host` (a positioned element): labelled, described, focus kept inside, Escape cancels,
 * Enter submits, the status line is announced. The password is only ever in the input field, which is cleared when
 * the dialog is submitted or closed. Nothing is stored or logged. Loaded as a classic script (window.UVPasswordPrompt).
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVPasswordPrompt = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /**
     * @param {{ doc: Document, host: Element, t: (key: string, vars?: object) => string, title?: string, titleText?: string,
     *           help?: string, className?: string, idPrefix?: string }} options (titleText is already translated)
     */
    function create(options) {
        const { doc, host, t } = options;
        const className = options.className || 'uv-password';
        const idPrefix = options.idPrefix || className;
        const el = (tag, props) => Object.assign(doc.createElement(tag), props);

        const dialogEl = el('div', { className });
        dialogEl.setAttribute('role', 'dialog');
        dialogEl.setAttribute('aria-modal', 'true');
        dialogEl.setAttribute('aria-labelledby', idPrefix + '-title');
        dialogEl.setAttribute('aria-describedby', idPrefix + '-help');
        const form = el('form', { className: className + '-form' });
        form.noValidate = true;
        const card = el('div', { className: className + '-card' });
        const title = el('h2', { id: idPrefix + '-title', textContent: options.titleText || t(options.title) });
        const help = el('p', { id: idPrefix + '-help', textContent: t(options.help || 'Enter the password to open it. It is used only to open this file and is never stored.') });
        const label = el('label', { textContent: t('Password') });
        label.setAttribute('for', idPrefix + '-input');
        const input = el('input', { id: idPrefix + '-input', type: 'password', autocomplete: 'off', spellcheck: false });
        input.setAttribute('autocapitalize', 'off');
        const status = el('p', { className: className + '-status' });
        status.setAttribute('role', 'alert');
        const actions = el('div', { className: className + '-actions' });
        const open = el('button', { type: 'submit', className: 'tb-btn tb-primary', textContent: t('Open') });
        const cancel = el('button', { type: 'button', className: 'tb-btn', textContent: t('Cancel') });
        actions.append(open, cancel);
        card.append(title, help, label, input, status, actions);
        form.append(card);
        dialogEl.append(form);
        host.append(dialogEl);

        let pending = null;
        let working = false;
        let cancelled = false;
        let closed = false;

        function settle(value) {
            input.value = '';
            const resolve = pending;
            pending = null;
            if (resolve) resolve(value);
        }

        function close() {
            if (closed) return;
            closed = true;
            input.value = '';
            dialogEl.remove();
            if (pending) settle(null);
        }

        function cancelDialog() {
            cancelled = true;
            close();
        }

        form.addEventListener('submit', (event) => {
            event.preventDefault();
            if (working || !pending) return;
            if (input.value.length === 0) {
                status.textContent = t('Enter a password.');
                input.focus();
                return;
            }
            settle(input.value);
        });
        cancel.addEventListener('click', cancelDialog);
        dialogEl.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                cancelDialog();
            } else if (event.key === 'Tab') {
                const order = [input, open, cancel];
                const at = order.indexOf(doc.activeElement);
                const next = order[(at + (event.shiftKey ? order.length - 1 : 1) + order.length) % order.length];
                event.preventDefault();
                next.focus();
            }
        });
        input.focus();

        return {
            /** Waits for the person to submit. `message` (for example the wrong-password line) is shown first. */
            ask(message) {
                if (closed) return Promise.resolve(null);
                working = false;
                open.disabled = false;
                input.readOnly = false;
                input.value = '';
                dialogEl.removeAttribute('aria-busy');
                status.textContent = message ? t(message) : '';
                input.focus();
                return new Promise((resolve) => { pending = resolve; });
            },
            /** Shows that the file is being checked and ignores further submits until the next ask(). */
            busy(text) {
                working = true;
                open.disabled = true;
                input.readOnly = true;
                dialogEl.setAttribute('aria-busy', 'true');
                status.textContent = t(text);
            },
            /** Updates the status line while busy (for example with a percentage). */
            progress(text) {
                if (working && !closed) status.textContent = text;
            },
            /** True when the person pressed Cancel or Escape. */
            get cancelled() { return cancelled; },
            close,
        };
    }

    return { create };
});
