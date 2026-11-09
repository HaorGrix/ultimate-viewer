/* Presentation mode for the PDF viewer: one page at a time, fitted to the window, with the controls out of the way.
 * Arrow keys, Page Up and Page Down, Space and Backspace move between pages (or spreads), Home and End jump to the
 * ends, and Escape leaves. It asks the browser for real full screen when it can, and works inside the window when it
 * cannot (an editor webview often refuses full screen). Classic script (window.UVPdfPresent). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVPdfPresent = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** The page a key moves to, or null when the key means nothing here. Pure, so it can be tested without a page. */
    function keyTarget(key, shiftKey, current, last, step) {
        switch (key) {
            case 'ArrowRight': case 'ArrowDown': case 'PageDown': case 'Enter': return step(1);
            case 'ArrowLeft': case 'ArrowUp': case 'PageUp': case 'Backspace': return step(-1);
            case ' ': return step(shiftKey ? -1 : 1);
            case 'Home': return 1;
            case 'End': return last;
            default: return null;
        }
    }

    /**
     * @param {object} o
     * @param {Document} o.doc
     * @param {HTMLElement} o.host the PDF pane
     * @param {Function} o.t translator
     * @param {Function} o.say announces a message
     * @param {object} o.hooks what pdfView does for the mode:
     *   enter() prepares single-page layout and returns a snapshot; exit(snapshot) puts everything back;
     *   fit() fits the page to the window; goTo(n); step(direction) gives the next page number; current(); pageCount()
     */
    function create(o) {
        const { doc, host, t, hooks } = o;
        const button = doc.createElement('button');
        button.type = 'button';
        button.className = 'tb-btn';
        button.id = 'pdf-present';
        const label = t('Presentation mode');
        button.title = label;
        button.setAttribute('aria-label', label);
        // The icon markup is constant, never file content.
        button.innerHTML = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4h18M5 4v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V4M12 15v5M8 20h8"/></svg>';

        let hud = null;
        let position = null;
        let snapshot = null;

        function updatePosition() {
            if (position) position.textContent = t('Page {n} of {total}', { n: hooks.current(), total: hooks.pageCount() });
        }

        function move(target) {
            if (target === null || target === hooks.current()) return;
            hooks.goTo(target);
            updatePosition();
        }

        function onKey(event) {
            if (event.ctrlKey || event.metaKey || event.altKey) return;
            if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); exit(); return; }
            const target = keyTarget(event.key, event.shiftKey, hooks.current(), hooks.pageCount(), hooks.step);
            if (target === null) return;
            // A focused button keeps its own Enter and Space.
            if ((event.key === 'Enter' || event.key === ' ') && event.target instanceof Element && event.target.closest('button')) return;
            event.preventDefault();
            event.stopPropagation();
            move(target);
        }

        function onFullscreenChange() {
            if (!doc.fullscreenElement && snapshot) exit();
        }

        function onResize() {
            if (snapshot) hooks.fit();
        }

        function makeHudButton(text, onClick) {
            const control = doc.createElement('button');
            control.type = 'button';
            control.className = 'tb-btn';
            control.textContent = t(text);
            control.addEventListener('click', onClick);
            return control;
        }

        async function enter() {
            if (snapshot) return;
            snapshot = hooks.enter();
            host.classList.add('uv-presenting');
            hud = doc.createElement('div');
            hud.className = 'uv-present-hud';
            hud.setAttribute('role', 'toolbar');
            hud.setAttribute('aria-label', t('Presentation controls'));
            position = doc.createElement('span');
            position.className = 'uv-present-position';
            position.setAttribute('role', 'status');
            position.setAttribute('aria-live', 'polite');
            hud.append(makeHudButton('Previous', () => move(hooks.step(-1))), position, makeHudButton('Next', () => move(hooks.step(1))), makeHudButton('Exit', exit));
            host.append(hud);
            doc.addEventListener('keydown', onKey, true);
            doc.addEventListener('fullscreenchange', onFullscreenChange);
            doc.defaultView.addEventListener('resize', onResize);
            if (host.requestFullscreen) {
                try {
                    await host.requestFullscreen();
                } catch (error) {
                    // An editor webview often refuses full screen. The mode still works inside the window.
                    console.warn('[UltimateViewer] Full screen was refused, presenting inside the window:', error && error.message);
                }
            }
            hooks.fit();
            updatePosition();
            o.say(t('Presentation mode on. Use the arrow keys to change page and Escape to leave.'));
            hud.querySelector('button').focus();
        }

        function exit() {
            if (!snapshot) return;
            const saved = snapshot;
            snapshot = null;
            doc.removeEventListener('keydown', onKey, true);
            doc.removeEventListener('fullscreenchange', onFullscreenChange);
            doc.defaultView.removeEventListener('resize', onResize);
            if (doc.fullscreenElement) {
                Promise.resolve(doc.exitFullscreen()).catch((error) => console.warn('[UltimateViewer] Leaving full screen failed:', error && error.message));
            }
            host.classList.remove('uv-presenting');
            if (hud) hud.remove();
            hud = null;
            position = null;
            hooks.exit(saved);
            o.say(t('Presentation mode off.'));
            button.focus();
        }

        button.addEventListener('click', () => { void enter(); });
        return { button, enter, exit, isActive: () => snapshot !== null, destroy: exit };
    }

    return { create, keyTarget };
});
