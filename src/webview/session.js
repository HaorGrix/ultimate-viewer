/* Webview side of the session protocol: receiving a file in chunks, and remembering the reading position.
 *
 * Chunked init. The host sends {type:'initStart', id, total, chunks, ...}, then one {type:'initChunk', id, index,
 * base64} per chunk, then {type:'initEnd', id}. Each chunk is decoded as it arrives straight into one
 * preallocated Uint8Array, so the file is never a single giant string and never exists twice at its peak.
 *
 * State. Scroll positions, zoom, PDF page, sheet and selection are saved through the webview setState/getState
 * API (acquireVsCodeApi), so the host can drop a hidden webview and the user finds the same place on return.
 *
 * Loaded as a classic script (window.UVSession) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVSession = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MAX_TOTAL_BYTES = 1024 * 1024 * 1024;
    const STATE_VERSION = 1;
    const MAX_STATE_KEYS = 24;
    const MAX_STATE_STRING = 256;
    const MAX_SCROLL_ELEMENTS = 16;

    // ---- chunked init -------------------------------------------------------------------------

    /** Decodes base64 into `target` starting at `offset`. Returns the number of bytes written. */
    function decodeBase64Into(target, offset, base64, atobFn) {
        const binary = atobFn(base64);
        if (offset + binary.length > target.length) throw new Error('The file arrived with more data than announced');
        for (let i = 0; i < binary.length; i++) target[offset + i] = binary.charCodeAt(i);
        return binary.length;
    }

    const isCount = (n, max) => Number.isInteger(n) && n >= 0 && n <= max;

    /**
     * Collects one chunked file at a time. A new initStart abandons an unfinished one (the host started over).
     * Messages for an id that is no longer current are ignored, so a late chunk of an abandoned file is harmless.
     * @param {(data: string) => string} [atobFn]
     */
    function createChunkAssembler(atobFn) {
        const decode = atobFn || ((data) => atob(data));
        let current = null;

        return {
            /** @returns {void} */
            start(message) {
                // The host numbers transfers, tests may use strings: compare ids as strings.
                if (!message || message.id === undefined || message.id === null || String(message.id) === '') throw new Error('initStart needs an id');
                if (!isCount(message.total, MAX_TOTAL_BYTES)) throw new Error('initStart has an invalid size');
                if (!isCount(message.chunks, 1_000_000)) throw new Error('initStart has an invalid chunk count');
                if (message.total > 0 && message.chunks === 0) throw new Error('initStart announces bytes but no chunks');
                current = { id: String(message.id), meta: message, bytes: new Uint8Array(message.total), offset: 0, next: 0 };
            },
            /** @returns {boolean} false when the chunk belongs to an abandoned file */
            chunk(message) {
                if (!current || String(message.id) !== current.id) return false;
                if (message.index !== current.next) throw new Error('A chunk of the file arrived out of order');
                if (typeof message.base64 !== 'string') throw new Error('A chunk of the file has no data');
                current.offset += decodeBase64Into(current.bytes, current.offset, message.base64, decode);
                current.next += 1;
                return true;
            },
            /** @returns {{ meta: object, bytes: Uint8Array } | null} null when the end belongs to an abandoned file */
            end(message) {
                if (!current || String(message.id) !== current.id) return null;
                const done = current;
                current = null;
                if (done.next !== done.meta.chunks || done.offset !== done.meta.total) {
                    throw new Error('The file arrived incomplete: ' + done.offset + ' of ' + done.meta.total + ' bytes');
                }
                return { meta: done.meta, bytes: done.bytes };
            },
            abandon() { current = null; },
            isActive: () => current !== null,
        };
    }

    // ---- remembered position ------------------------------------------------------------------

    /** Keeps only plain numbers, booleans and short strings, two levels deep: state comes from storage and is never trusted. */
    function sanitizeValue(value, depth) {
        if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
        if (typeof value === 'boolean') return value;
        if (typeof value === 'string') return value.length <= MAX_STATE_STRING ? value : undefined;
        if (value && typeof value === 'object' && !Array.isArray(value) && depth < 2) {
            const out = {};
            for (const key of Object.keys(value).slice(0, MAX_STATE_KEYS)) {
                const clean = sanitizeValue(value[key], depth + 1);
                if (clean !== undefined) out[key] = clean;
            }
            return out;
        }
        return undefined;
    }

    /**
     * @returns {{ name: string, viewer: object | null, scroll: Record<string, { top: number, left: number }> } | null}
     */
    function sanitizeState(raw) {
        if (!raw || typeof raw !== 'object' || raw.v !== STATE_VERSION || typeof raw.name !== 'string') return null;
        const scroll = {};
        const source = raw.scroll && typeof raw.scroll === 'object' ? raw.scroll : {};
        for (const id of Object.keys(source).slice(0, MAX_SCROLL_ELEMENTS)) {
            const at = source[id];
            if (at && Number.isFinite(at.top) && Number.isFinite(at.left) && at.top >= 0 && at.left >= 0) scroll[id] = { top: at.top, left: at.left };
        }
        const viewer = raw.viewer ? sanitizeValue(raw.viewer, 0) : null;
        return { name: raw.name, viewer: viewer && Object.keys(viewer).length ? viewer : null, scroll };
    }

    /** Scroll offsets of the pane and of every scrolled descendant that has an id. */
    function collectScroll(pane) {
        const out = {};
        const consider = (el) => {
            if (el.id && (el.scrollTop > 0 || el.scrollLeft > 0) && Object.keys(out).length < MAX_SCROLL_ELEMENTS) {
                out[el.id] = { top: el.scrollTop, left: el.scrollLeft };
            }
        };
        if (!pane) return out;
        consider(pane);
        pane.querySelectorAll('[id]').forEach(consider);
        return out;
    }

    function applyScroll(doc, scroll) {
        for (const id of Object.keys(scroll || {})) {
            const el = doc.getElementById(id);
            if (!el) continue;
            el.scrollTop = scroll[id].top;
            el.scrollLeft = scroll[id].left;
        }
    }

    /**
     * Saves the reading position (debounced) and restores it.
     * @param {{
     *   api: { getState: () => unknown, setState: (state: unknown) => void },
     *   doc: Document,
     *   capture: () => ({ name: string, viewer: object | null, scroll: object } | null),
     *   apply: (state: object) => void,
     *   delay?: number,
     *   setTimer?: (fn: () => void, ms: number) => unknown,
     *   clearTimer?: (id: unknown) => void,
     * }} deps
     */
    function createSession(deps) {
        const delay = deps.delay === undefined ? 250 : deps.delay;
        const setTimer = deps.setTimer || ((fn, ms) => setTimeout(fn, ms));
        const clearTimer = deps.clearTimer || ((id) => clearTimeout(id));
        let timer = null;
        let attached = false;

        function flush() {
            if (timer !== null) { clearTimer(timer); timer = null; }
            const snapshot = deps.capture();
            if (!snapshot) return;
            if (typeof deps.api.setState !== 'function') return;
            try {
                deps.api.setState({ v: STATE_VERSION, name: snapshot.name, viewer: snapshot.viewer, scroll: snapshot.scroll });
            } catch (error) {
                console.warn('Could not remember the reading position:', error);
            }
        }

        function notify() {
            if (timer !== null) return;
            timer = setTimer(() => { timer = null; flush(); }, delay);
        }

        return {
            flush, notify,
            /** Listens for scrolling and for the page going away. Safe to call more than once. */
            attach(win) {
                if (attached) return;
                attached = true;
                deps.doc.addEventListener('scroll', notify, { capture: true, passive: true });
                deps.doc.addEventListener('visibilitychange', () => { if (deps.doc.visibilityState === 'hidden') flush(); });
                win.addEventListener('pagehide', flush);
            },
            /**
             * Applies the remembered position when it belongs to this file. The state sent by the host wins over
             * the one the webview kept, because the host knows about reverts and renames.
             * @returns {boolean} whether anything was applied
             */
            restore(hostState, fileName) {
                let stored = null;
                if (typeof deps.api.getState === 'function') {
                    try { stored = deps.api.getState(); } catch (error) { console.warn('Could not read the remembered position:', error); }
                }
                const state = sanitizeState(hostState) || sanitizeState(stored);
                if (!state || state.name !== fileName) return false;
                deps.apply(state);
                return true;
            },
        };
    }

    return { createChunkAssembler, decodeBase64Into, sanitizeState, collectScroll, applyScroll, createSession, STATE_VERSION, MAX_TOTAL_BYTES };
});
