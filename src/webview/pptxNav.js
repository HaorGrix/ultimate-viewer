/* Slide navigation for the PowerPoint viewer: previous and next buttons, a slide number box, keyboard keys and zoom.
 * The maths is pure (Node tested); attach() builds the small toolbar and binds the keys.
 * Loaded as a classic script (window.UVPptxNav) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVPptxNav = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2];
    const BASE_WIDTH_PX = 960;

    /** A slide number kept inside 1..count; text that is not a whole number gives null. */
    function clampSlide(value, count) {
        const n = typeof value === 'number' ? value : String(value).trim() === '' ? NaN : Number(String(value).trim());
        if (!Number.isInteger(n) || count < 1) return null;
        return Math.min(Math.max(n, 1), count);
    }

    /** The next zoom step in a direction (+1 or -1), or the same zoom at either end. */
    function stepZoom(current, direction) {
        const at = ZOOM_STEPS.findIndex((z) => z >= current - 1e-9);
        const index = at < 0 ? ZOOM_STEPS.length - 1 : at;
        if (direction > 0) return ZOOM_STEPS[Math.min(ZOOM_STEPS.length - 1, ZOOM_STEPS[index] > current + 1e-9 ? index : index + 1)];
        return ZOOM_STEPS[Math.max(0, index - 1)];
    }

    /** The slide a key moves to, or null when the key is not a navigation key. */
    function targetForKey(key, current, count) {
        if (key === 'PageDown') return clampSlide(current + 1, count);
        if (key === 'PageUp') return clampSlide(current - 1, count);
        if (key === 'Home') return 1;
        if (key === 'End') return count;
        return null;
    }

    /**
     * Adds the navigation bar above the slides and binds keys on the viewer pane.
     * @param {{ doc: Document, pane: HTMLElement, rootEl: HTMLElement, handle: object, t: Function }} opts
     * @returns {{ destroy: () => void, setZoom: (z: number) => void }}
     */
    function attach(opts) {
        const { doc, pane, rootEl, handle, t } = opts;
        const count = handle.slideCount;
        let zoom = 1;
        const el = (tag, props) => {
            const node = doc.createElement(tag);
            for (const [k, v] of Object.entries(props || {})) { if (k === 'text') node.textContent = v; else node.setAttribute(k, v); }
            return node;
        };
        const bar = el('div', { class: 'uv-pptx-nav', role: 'toolbar', 'aria-label': t('Slide navigation') });
        const prev = el('button', { type: 'button', class: 'tb-btn', text: t('Previous slide') });
        const next = el('button', { type: 'button', class: 'tb-btn', text: t('Next slide') });
        const label = el('label', { for: 'uv-pptx-jump', text: t('Slide') });
        const jump = el('input', { id: 'uv-pptx-jump', class: 'tb-input', type: 'number', min: '1', max: String(count), value: '1', 'aria-describedby': 'uv-pptx-total' });
        const total = el('span', { id: 'uv-pptx-total', text: t('of {total}', { total: count }) });
        const out = el('button', { type: 'button', class: 'tb-btn', text: t('Zoom out') });
        const reset = el('button', { type: 'button', class: 'tb-btn', id: 'uv-pptx-zoom-level', 'aria-label': '100%, ' + t('Reset zoom'), text: '100%' });
        const zin = el('button', { type: 'button', class: 'tb-btn', text: t('Zoom in') });
        bar.append(prev, next, label, jump, total, out, reset, zin);
        rootEl.parentElement.insertBefore(bar, rootEl);

        const go = (n) => { if (n !== null) { handle.goToSlide(n); jump.value = String(n); } };
        const step = (d) => go(clampSlide((handle.currentSlide() || 1) + d, count));
        const setZoom = (z) => {
            zoom = z;
            rootEl.querySelectorAll('.uv-pptx-item').forEach((item) => { item.style.maxWidth = Math.round(BASE_WIDTH_PX * zoom) + 'px'; });
            reset.textContent = Math.round(zoom * 100) + '%';
            reset.setAttribute('aria-label', reset.textContent + ', ' + t('Reset zoom'));
        };
        prev.addEventListener('click', () => step(-1));
        next.addEventListener('click', () => step(1));
        out.addEventListener('click', () => setZoom(stepZoom(zoom, -1)));
        zin.addEventListener('click', () => setZoom(stepZoom(zoom, 1)));
        reset.addEventListener('click', () => setZoom(1));
        jump.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); go(clampSlide(jump.value, count)); } });
        jump.addEventListener('change', () => go(clampSlide(jump.value, count)));
        const onKey = (e) => {
            if (e.target && e.target.tagName === 'INPUT') return;
            if ((e.ctrlKey || e.metaKey) && (e.key === '+' || e.key === '=')) { e.preventDefault(); setZoom(stepZoom(zoom, 1)); return; }
            if ((e.ctrlKey || e.metaKey) && e.key === '-') { e.preventDefault(); setZoom(stepZoom(zoom, -1)); return; }
            if ((e.ctrlKey || e.metaKey) && e.key === '0') { e.preventDefault(); setZoom(1); return; }
            const target = targetForKey(e.key, handle.currentSlide() || 1, count);
            if (target !== null && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); go(target); }
        };
        pane.addEventListener('keydown', onKey);
        return {
            setZoom,
            destroy() { pane.removeEventListener('keydown', onKey); bar.remove(); },
        };
    }

    return { ZOOM_STEPS, clampSlide, stepZoom, targetForKey, attach };
});
