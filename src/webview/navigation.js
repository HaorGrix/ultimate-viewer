/* Navigation to a place inside the open file: the shell side of the viewer contract's goTo and currentLocation hooks.
 *
 * The extension host sends { type: 'goTo', location } (from a link, a command or a URI fragment). This module checks the
 * location, asks the viewer that drew the file to go there, says in plain words when it could not, and tells the host
 * how it went. It also builds the "Copy link to this place" request from the viewer's current place.
 * A place that cannot be reached is a calm status message, never an error page.
 * Classic script (window.UVNavigation) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVNavigation = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const FAILURE_MS = 9000;
    const SUCCESS_MS = 4000;

    /**
     * @param {object} deps
     * @param {Document} deps.doc
     * @param {HTMLElement} deps.statusEl      the live region that shows the message
     * @param {(key: string, vars?: object) => string} deps.t
     * @param {() => (object|null)} deps.active  the registry entry that drew the file, or null
     * @param {object} deps.ctx                 the viewer context handed to goTo
     * @param {(message: object) => void} deps.post  sends a message to the host
     * @param {() => Promise<boolean>} deps.openHex  switches the open file to the hex view; resolves true when it is showing
     * @param {object} deps.location            the UVLocation module
     * @param {object} deps.fallback            the UVFallback module (goToLine, topLine)
     */
    function create(deps) {
        const { doc, statusEl, t, ctx, post } = deps;
        const win = doc.defaultView;
        let timer = 0;
        let said = false;
        let pending = null;
        let ready = false;

        function say(message, ok) {
            said = true;
            statusEl.textContent = message;
            statusEl.classList.toggle('hidden', !message);
            statusEl.classList.toggle('uv-nav-ok', Boolean(ok));
            win.clearTimeout(timer);
            if (message) timer = win.setTimeout(() => { statusEl.classList.add('hidden'); statusEl.textContent = ''; }, ok ? SUCCESS_MS : FAILURE_MS);
        }

        const fallbackText = () => deps.fallback.topLine(doc) > 0;

        /** True when the page in front can tell where the person is, so "Copy link" makes sense. */
        function canCopy(entry, paneId) {
            if (entry) return typeof entry.currentLocation === 'function';
            return paneId === 'fallback-viewer' && fallbackText();
        }

        /** A short description of a location for the "Went to" message. */
        function describe(location) {
            if (location.page !== undefined) return t('page {n}', { n: location.page });
            if (location.cell !== undefined) return location.sheet + '!' + location.cell;
            if (location.line !== undefined) return t('line {n}', { n: location.line });
            if (location.heading !== undefined) return location.heading;
            if (location.slide !== undefined) return t('slide {n}', { n: location.slide });
            if (location.offset !== undefined) return '0x' + location.offset.toString(16).toUpperCase();
            if (location.entry !== undefined) return location.entry;
            if (location.table !== undefined) return location.table + (location.row !== undefined ? ' ' + t('row {n}', { n: location.row }) : '');
            if (location.paragraph !== undefined) return t('paragraph {n}', { n: location.paragraph });
            return t('row {row}, column {column}', { row: location.row, column: location.column });
        }

        async function attempt(location, kind) {
            const entry = deps.active();
            if (kind === 'offset' && !(entry && entry.id === 'hex')) {
                if (!(await deps.openHex())) return false;
                return attempt(location, kind);
            }
            const current = deps.active();
            if (current && typeof current.goTo === 'function') return current.locations.includes(kind) ? Boolean(await current.goTo(ctx, location)) : false;
            if (!current && kind === 'line') {
                const result = deps.fallback.goToLine(doc, location);
                if (!result.ok && result.total > 0) say(t('Could not find line {line}. The file has {total} lines.', { line: location.line, total: result.total }));
                return result.ok;
            }
            return false;
        }

        /** Goes to a place. Resolves true when the viewer got there. Before the first render the request waits. */
        async function go(rawLocation, id) {
            const location = deps.location.validate(rawLocation);
            if (!location) {
                say(t('This place in the file is not valid.'));
                post({ type: 'navigated', ok: false, id });
                return false;
            }
            if (!ready) {
                pending = { location, id };
                return false;
            }
            said = false;
            let ok = false;
            try {
                ok = await attempt(location, deps.location.kindOf(location));
            } catch (error) {
                win.console.warn('Could not go to the place:', error);
            }
            if (ok) say(t('Went to {place}', { place: describe(location) }), true);
            else if (!said) say(t('This view cannot jump to {place}.', { place: describe(location) }));
            post({ type: 'navigated', ok, id, place: ok ? currentPlace() : undefined });
            return ok;
        }

        /** Where the viewer says it is now, or undefined. Reported with each answer so the host (and the tests) can see where it landed. */
        function currentPlace() {
            const entry = deps.active();
            try {
                const place = entry && typeof entry.currentLocation === 'function' ? entry.currentLocation() : null;
                return place ? deps.location.validate(place) || undefined : undefined;
            } catch (error) {
                win.console.warn('Could not read the current place:', error);
                return undefined;
            }
        }

        /** Called by the shell after a document is drawn: runs the request that arrived early, if any. */
        function markReady() {
            ready = true;
            const waiting = pending;
            pending = null;
            if (waiting) void go(waiting.location, waiting.id);
        }

        /** Called when a new document starts loading. */
        function markLoading() {
            ready = false;
        }

        /** Asks the viewer where the person is and sends it to the host to copy as a link. */
        function requestCopy() {
            const entry = deps.active();
            let location = null;
            if (entry && typeof entry.currentLocation === 'function') location = entry.currentLocation();
            else if (!entry && fallbackText()) location = { line: deps.fallback.topLine(doc) };
            const clean = location ? deps.location.validate(location) : null;
            if (!clean) {
                say(t('Could not work out where you are in this file.'));
                return false;
            }
            post({ type: 'copyLink', location: clean });
            return true;
        }

        return { go, say, canCopy, requestCopy, markReady, markLoading, describe };
    }

    return { create };
});
