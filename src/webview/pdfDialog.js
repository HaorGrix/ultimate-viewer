/* A small modal dialog for the PDF viewer's own panels (document properties, page tools).
 *
 *   const dialog = UVPdfDialog.open({ doc, host, t, title, idPrefix, build, wide });
 *   dialog.body        the element the panel fills
 *   dialog.close()     removes it and returns focus to the control that opened it
 *
 * The dialog is labelled by its heading, keeps keyboard focus inside while open, closes on Escape and on the Close
 * button, and fills the pane from 320 px wide up. Classic script (window.UVPdfDialog). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVPdfDialog = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

    /**
     * @param {{ doc: Document, host: Element, t: Function, title: string, idPrefix: string, wide?: boolean, onClose?: () => void }} options
     *   `host` is a positioned element (the PDF pane). `title` is an English key, translated here.
     */
    function open(options) {
        const { doc, host, t } = options;
        const opener = doc.activeElement;
        const el = (tag, props) => Object.assign(doc.createElement(tag), props);
        const layer = el('div', { className: 'uv-pdf-dialog' });
        const card = el('div', { className: 'uv-pdf-dialog-card' + (options.wide ? ' uv-pdf-dialog-wide' : '') });
        card.setAttribute('role', 'dialog');
        card.setAttribute('aria-modal', 'true');
        card.setAttribute('aria-labelledby', options.idPrefix + '-title');
        const head = el('div', { className: 'uv-pdf-dialog-head' });
        const heading = el('h2', { id: options.idPrefix + '-title', textContent: t(options.title) });
        const closeButton = el('button', { type: 'button', className: 'tb-btn', textContent: t('Close') });
        head.append(heading, closeButton);
        const body = el('div', { className: 'uv-pdf-dialog-body' });
        card.append(head, body);
        layer.append(card);
        host.append(layer);

        let closed = false;
        function close() {
            if (closed) return;
            closed = true;
            doc.removeEventListener('keydown', onKey, true);
            layer.remove();
            if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus();
            if (options.onClose) options.onClose();
        }

        function onKey(event) {
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                close();
                return;
            }
            if (event.key !== 'Tab') return;
            const items = [...card.querySelectorAll(FOCUSABLE)].filter((node) => !node.hidden && node.offsetParent !== null);
            if (items.length === 0) { event.preventDefault(); return; }
            const first = items[0];
            const last = items[items.length - 1];
            if (event.shiftKey && (doc.activeElement === first || !card.contains(doc.activeElement))) { event.preventDefault(); last.focus(); }
            else if (!event.shiftKey && (doc.activeElement === last || !card.contains(doc.activeElement))) { event.preventDefault(); first.focus(); }
        }

        closeButton.addEventListener('click', close);
        doc.addEventListener('keydown', onKey, true);
        // Focus moves into the dialog once its content is built.
        function focusFirst() {
            const target = body.querySelector(FOCUSABLE) || closeButton;
            target.focus();
        }
        return { body, card, close, focusFirst, isOpen: () => !closed };
    }

    return { open };
});
