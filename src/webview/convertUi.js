/* The Convert button in the viewer header: a keyboard-operable menu of the conversions the open file offers
 * (UVConvert), the status line for the answer, and the hand-off to the extension host, which owns every write
 * through the Save dialog. Document conversion to Markdown or text runs in the host; nothing is written silently.
 * Classic script (window.UVConvertUi). Needs UVConvert and UVSkew. */
(function (root) {
    'use strict';

    /**
     * @param {object} o
     * @param {HTMLElement} o.button   the header button
     * @param {() => string} o.getExt  extension of the open file, lower case
     * @param {(extra?: object) => Array<{label: string, run: () => void}>} [o.extraItems]  conversions other scripts add for the open file
     * @param {(message: object, transfer?: Transferable[]) => void} o.post
     * @param {(key: string, vars?: object) => string} o.t
     * @param {(message: string) => void} o.say  calm status line under the header
     */
    function create(o) {
        const doc = root.document;
        const { button, t } = o;
        let current = [];

        const menu = doc.createElement('div');
        menu.className = 'uv-menu uv-convert-menu hidden';
        menu.setAttribute('role', 'menu');
        menu.setAttribute('aria-label', t('Convert'));
        button.parentElement.appendChild(menu);
        button.setAttribute('aria-haspopup', 'menu');
        button.setAttribute('aria-expanded', 'false');

        const buttons = () => Array.from(menu.querySelectorAll('[role="menuitem"]'));

        function itemsFor(ext) {
            root.UVSkew.need(root, ['UVConvert']);
            const items = root.UVConvert.documentItems(ext).map((item) => ({
                label: t(item.label),
                run: () => o.post({ type: 'convertDocument', target: item.target, destination: item.destination }),
            }));
            return items.concat(o.extraItems ? o.extraItems(ext) : []);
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
            menu.style.top = Math.round(box.bottom + 2) + 'px';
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

        return { refresh, onHostMessage };
    }

    root.UVConvertUi = { create };
})(typeof self !== 'undefined' ? self : this);
