/* Version skew guard.
 *
 * The page's scripts are read from disk when a viewer opens, but the extension host that opened it keeps running the
 * code it started with. When the extension is updated on disk while a window is open (same version installed over the
 * top, auto-update before a restart), a script can call a global that only newer or older files define. Without this
 * guard the person sees a raw "Cannot read properties of undefined". With it they see one plain sentence and a Reload
 * button.
 *
 * Two parts:
 *   need(scope, names)  throws a SkewError naming the missing globals; call it before the first use of another script's global.
 *   banner(post)        shows a slim bar when the host reports that the files changed after it started.
 *
 * Classic script (window.UVSkew) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(root);
    else root.UVSkew = factory(root);
})(typeof self !== 'undefined' ? self : this, function (root) {
    'use strict';

    const MESSAGE = 'Ultimate Viewer was updated and this window still has the old version. Reload the window and try again.';
    const BANNER = 'Ultimate Viewer was updated on disk. Reload the window to finish updating.';

    class SkewError extends Error {
        /** @param {string[]} missing  names of the globals that are not there */
        constructor(missing) {
            super(MESSAGE);
            this.name = 'SkewError';
            this.code = 'stale-window';
            this.missing = missing;
        }
    }

    /** Throws a SkewError when any of the named globals is missing from `scope`. */
    function need(scope, names) {
        const missing = names.filter((name) => scope[name] === undefined || scope[name] === null);
        if (missing.length) throw new SkewError(missing);
    }

    const isSkew = (error) => error instanceof SkewError || Boolean(error && error.code === 'stale-window');

    const translate = (text, vars) => (root.UVI18n ? root.UVI18n.t(text, vars) : text);

    /** A Reload button that asks the host to reload the window. */
    function reloadButton(doc, post) {
        const button = doc.createElement('button');
        button.type = 'button';
        button.className = 'tb-btn uv-skew-reload';
        button.textContent = translate('Reload Window');
        button.addEventListener('click', () => post({ type: 'reloadWindow' }));
        return button;
    }

    /** Shows the slim "updated on disk" bar above the viewer. Safe to call more than once. */
    function banner(doc, post) {
        if (doc.getElementById('uv-skew-banner')) return;
        const bar = doc.createElement('div');
        bar.id = 'uv-skew-banner';
        bar.className = 'uv-skew-banner';
        bar.setAttribute('role', 'status');
        const text = doc.createElement('span');
        text.textContent = translate(BANNER);
        bar.append(text, reloadButton(doc, post));
        doc.body.insertBefore(bar, doc.body.firstChild);
    }

    /** Listens for the host's report that the files on disk changed after it started. */
    function watch(win, post) {
        win.addEventListener('message', (event) => {
            if (event.data && event.data.type === 'updatedOnDisk') banner(win.document, post);
        });
    }

    return { MESSAGE, BANNER, SkewError, need, isSkew, reloadButton, banner, watch };
});
