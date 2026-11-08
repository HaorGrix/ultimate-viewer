/* Pure helpers for PDF annotation: limits, the colour palette, the event bus pdf.js needs, and the check that a
 * saved PDF still contains the original bytes. No DOM and no pdf.js, so Vitest can load it. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVPdfAnnotateCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** A PDF larger than this opens read-only: annotating copies the file and the worker holds another copy. */
    const MAX_EDIT_BYTES = 100 * 1024 * 1024;
    /** A stamp image larger than this is refused (it is decoded in memory and embedded in the PDF). */
    const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
    const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
    /** The verification of a save compares this many bytes, then yields, so the page never freezes. */
    const VERIFY_CHUNK = 4 * 1024 * 1024;

    /** Names match the ids pdf.js uses for its colour picker. Every colour keeps black text at 7:1 or better. */
    const PALETTE = [
        { name: 'yellow', label: 'Yellow', value: '#FFFF98' },
        { name: 'green', label: 'Green', value: '#53FFBC' },
        { name: 'blue', label: 'Blue', value: '#80EBFF' },
        { name: 'pink', label: 'Pink', value: '#FFCBE6' },
        { name: 'red', label: 'Red', value: '#FF6F7B' },
    ];

    /** The string pdf.js reads for its highlight colour list ("name=#hex,name=#hex"). */
    function highlightColorString() {
        return PALETTE.map((c) => `${c.name}=${c.value}`).join(',');
    }

    function luminance(hex) {
        const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
        const [r, g, b] = channels.map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }

    /** WCAG contrast ratio between two #rrggbb colours. */
    function contrastRatio(a, b) {
        const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
        return (high + 0.05) / (low + 0.05);
    }

    /**
     * Decides whether a PDF may be edited.
     * @param {{ requested: boolean, size: number | null, limit?: number, blocked?: string | null }} input
     *   `requested` is the host's say (allowEditing on, not read-only). `size` is the byte length, or null when
     *   the file is streamed and therefore not editable. `blocked` is a reason the host already gave.
     * @returns {{ editable: boolean, reason: string | null }} reason is 'too-large', 'streamed' or null.
     */
    function decideEditing(input) {
        const limit = input.limit || MAX_EDIT_BYTES;
        if (input.blocked === 'too-large') return { editable: false, reason: 'too-large' };
        if (!input.requested) return { editable: false, reason: null };
        if (input.size === null || input.size === undefined) return { editable: false, reason: 'streamed' };
        if (input.size > limit) return { editable: false, reason: 'too-large' };
        return { editable: true, reason: null };
    }

    /** Checks a stamp image the user picked. Returns null when it is acceptable, otherwise a reason key. */
    function checkImageFile(file) {
        if (!file || !IMAGE_TYPES.includes(file.type)) return 'type';
        if (file.size > MAX_IMAGE_BYTES) return 'size';
        if (file.size === 0) return 'empty';
        return null;
    }

    /**
     * pdf.js builds its editors against an event bus. This one covers what the annotation code uses:
     * on/off with `signal` and `once`, and dispatch in registration order.
     */
    function createEventBus() {
        const listeners = new Map();
        function off(name, listener) {
            const set = listeners.get(name);
            if (!set) return;
            for (const entry of set) {
                if (entry.listener === listener) { set.delete(entry); entry.release(); break; }
            }
        }
        return {
            on(name, listener, options) {
                const signal = options && options.signal;
                if (signal && signal.aborted) return;
                const entry = { listener, once: Boolean(options && options.once), release: () => {} };
                if (signal) {
                    const abort = () => off(name, listener);
                    signal.addEventListener('abort', abort);
                    entry.release = () => signal.removeEventListener('abort', abort);
                }
                if (!listeners.has(name)) listeners.set(name, new Set());
                listeners.get(name).add(entry);
            },
            off,
            dispatch(name, data) {
                const set = listeners.get(name);
                if (!set || set.size === 0) return;
                for (const entry of Array.from(set)) {
                    if (entry.once) { set.delete(entry); entry.release(); }
                    entry.listener(data);
                }
            },
        };
    }

    /**
     * Confirms that `saved` is `original` plus appended data: an incremental update keeps every original byte,
     * so the pages, outline and existing annotations cannot have been dropped. Also needs an end-of-file marker.
     * @returns {Promise<{ ok: boolean, reason: string | null }>}
     */
    async function verifyIncrementalSave(original, saved, yieldFn) {
        if (saved.length < original.length) return { ok: false, reason: 'shorter' };
        for (let from = 0; from < original.length; from += VERIFY_CHUNK) {
            const to = Math.min(original.length, from + VERIFY_CHUNK);
            for (let i = from; i < to; i++) {
                if (saved[i] !== original[i]) return { ok: false, reason: 'changed' };
            }
            if (yieldFn && to < original.length) await yieldFn();
        }
        const tail = new TextDecoder('latin1').decode(saved.subarray(Math.max(0, saved.length - 1024)));
        if (!/%%EOF\s*$/.test(tail)) return { ok: false, reason: 'no-eof' };
        return { ok: true, reason: null };
    }

    return {
        MAX_EDIT_BYTES, MAX_IMAGE_BYTES, IMAGE_TYPES, VERIFY_CHUNK, PALETTE,
        highlightColorString, contrastRatio, decideEditing, checkImageFile, createEventBus, verifyIncrementalSave,
    };
});
