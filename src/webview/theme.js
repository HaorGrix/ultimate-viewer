/* Dynamic theming with an accessibility guard.
 *
 * Colours come from the editor's own theme (--vscode-* variables), so every theme in every editor works.
 * Themes are written for the editor, not for this viewer, so a few combinations can fall below WCAG
 * contrast limits. This module measures each important pair and, only when one fails, nudges the
 * foreground toward black or white until it passes. It re-runs whenever the editor changes theme.
 *
 * Loaded as a classic script (window.UVTheme) and in Node tests via module.exports.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVTheme = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    // ---- colour maths (pure) ---------------------------------------------

    /** Parses "#rgb", "#rrggbb", "#rrggbbaa", "rgb()", "rgba()" and "color(srgb r g b / a)" into {r,g,b,a}. */
    function parseColor(input) {
        if (!input) return null;
        const text = String(input).trim().toLowerCase();
        let m = text.match(/^#([0-9a-f]{3,8})$/);
        if (m) {
            let h = m[1];
            if (h.length === 3 || h.length === 4) h = h.split('').map((c) => c + c).join('');
            if (h.length !== 6 && h.length !== 8) return null;
            return {
                r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16),
                a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1,
            };
        }
        m = text.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+)(%?))?\s*\)$/);
        if (m) {
            const alpha = m[4] === undefined ? 1 : m[5] ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
            return { r: +m[1], g: +m[2], b: +m[3], a: alpha };
        }
        m = text.match(/^color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\)$/);
        if (m) return { r: +m[1] * 255, g: +m[2] * 255, b: +m[3] * 255, a: m[4] === undefined ? 1 : +m[4] };
        return null;
    }

    function toCss(c) {
        const r = Math.round(c.r), g = Math.round(c.g), b = Math.round(c.b);
        return c.a < 1 ? `rgba(${r}, ${g}, ${b}, ${Number(c.a.toFixed(3))})` : `rgb(${r}, ${g}, ${b})`;
    }

    /** Alpha-composites `fg` over an opaque `bg`. */
    function over(fg, bg) {
        const a = fg.a === undefined ? 1 : fg.a;
        if (a >= 1) return { r: fg.r, g: fg.g, b: fg.b, a: 1 };
        return { r: fg.r * a + bg.r * (1 - a), g: fg.g * a + bg.g * (1 - a), b: fg.b * a + bg.b * (1 - a), a: 1 };
    }

    function channel(v) {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    }

    /** WCAG relative luminance. */
    function luminance(c) {
        return 0.2126 * channel(c.r) + 0.7152 * channel(c.g) + 0.0722 * channel(c.b);
    }

    /** WCAG contrast ratio between two colours (the foreground is composited over the background first). */
    function contrast(fg, bg) {
        const f = over(fg, bg);
        const l1 = luminance(f), l2 = luminance(bg);
        return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    }

    function mix(a, b, t) {
        return { r: a.r + (b.r - a.r) * t, g: a.g + (b.g - a.g) * t, b: a.b + (b.b - a.b) * t, a: 1 };
    }

    const BLACK = { r: 0, g: 0, b: 0, a: 1 };
    const WHITE = { r: 255, g: 255, b: 255, a: 1 };

    /** Black or white, whichever reads better on `bg`. */
    function readableOn(bg) {
        return contrast(BLACK, bg) >= contrast(WHITE, bg) ? BLACK : WHITE;
    }

    /**
     * Returns `fg` unchanged when it already reaches `min` contrast on `bg`. Otherwise mixes it toward
     * black or white by the smallest amount that passes, keeping its hue as far as possible.
     */
    function ensureContrast(fg, bg, min) {
        const flat = over(fg, bg);
        if (contrast(flat, bg) >= min) return fg;
        const target = readableOn(bg);
        // Aim slightly above the limit and test the colour as it will really be painted (whole-number
        // channels), so rounding can never leave the result a hair under the minimum.
        const goal = min + 0.05;
        const painted = (t) => {
            const c = mix(flat, target, t);
            return { r: Math.round(c.r), g: Math.round(c.g), b: Math.round(c.b), a: 1 };
        };
        let lo = 0, hi = 1;
        for (let i = 0; i < 20; i++) {
            const mid = (lo + hi) / 2;
            if (contrast(painted(mid), bg) >= goal) hi = mid; else lo = mid;
        }
        return painted(hi);
    }

    // ---- the guard ---------------------------------------------------------

    /** Foreground token, the token it sits on, and the WCAG minimum it must reach. */
    // Order matters: a colour used as a background is fixed before the text that sits on it.
    const PAIRS = [
        ['--uv-accent', '--uv-surface', 3],
        ['--uv-fg', '--uv-bg', 4.5],
        ['--uv-fg-muted', '--uv-bg', 4.5],
        ['--uv-fg', '--uv-surface', 4.5],
        ['--uv-fg-muted', '--uv-surface', 4.5],
        ['--uv-header-fg', '--uv-header-bg', 4.5],
        // Toolbar buttons in the header take this colour and change background on hover.
        ['--uv-header-fg', '--uv-hover', 4.5],
        ['--uv-footer-fg', '--uv-footer-bg', 4.5],
        ['--uv-on-accent', '--uv-accent', 4.5],
        ['--uv-link', '--uv-bg', 4.5],
        ['--uv-link', '--uv-surface', 4.5],
        ['--uv-input-fg', '--uv-input-bg', 4.5],
        ['--uv-error', '--uv-bg', 4.5],
        ['--uv-fg', '--uv-hover', 4.5],
        // Muted text such as null markers sits on the hovered or active row.
        ['--uv-fg-muted', '--uv-hover', 4.5],
        ['--uv-on-selected', '--uv-selected', 4.5],
        // The active cell is a tint that sits on the active or hovered row, which is a tint too.
        ['--uv-on-selected', '--uv-selected+--uv-hover', 4.5],
        // Tab and toolbar labels use the muted colour on the header.
        ['--uv-fg-muted', '--uv-header-bg', 4.5],
        // Non-text parts of the interface need 3:1 (WCAG 1.4.11).
        ['--uv-border', '--uv-bg', 3],
        ['--uv-focus', '--uv-bg', 3],
        // Ask AI toolbar: a bordered surface with a focus ring, and an error stripe on its status line.
        ['--uv-border', '--uv-surface', 3],
        ['--uv-focus', '--uv-surface', 3],
        ['--uv-error', '--uv-surface', 3],
        // Hidden-content panel: text on a finding card and the severity colours that sit on the panel, the cards and the header badge.
        ['--uv-fg', '--uv-code-bg', 4.5],
        ['--uv-error', '--uv-surface', 4.5],
        ['--uv-error', '--uv-header-bg', 3],
        ['--uv-focus', '--uv-header-bg', 3],
    ];

    const TOKENS = Array.from(new Set(PAIRS.flat().filter((p) => typeof p === 'string').flatMap((p) => p.split('+'))));

    function resolve(doc, probe, value) {
        probe.style.color = '';
        probe.style.color = value;
        return parseColor(doc.defaultView.getComputedStyle(probe).color);
    }

    /**
     * Measures the tokens on `doc.body`, fixes any failing pair, and publishes `--uv-scheme` ("light" or "dark").
     * Returns the list of adjustments made (empty when the theme already passes), which the tests inspect.
     */
    function apply(doc) {
        const body = doc.body;
        const view = doc.defaultView;
        const probe = doc.createElement('span');
        probe.style.display = 'none';
        body.appendChild(probe);
        try {
            // Start from the theme's own values: drop our earlier corrections before measuring.
            TOKENS.forEach((t) => body.style.removeProperty(t));
            const styles = view.getComputedStyle(body);
            const read = (token) => resolve(doc, probe, styles.getPropertyValue(token).trim() || 'transparent');

            const bg = over(read('--uv-bg') || WHITE, WHITE);
            // The code block colour is a mix of the background and the text colour in the stylesheet. Fix it at the colour the theme
            // gives it now, so correcting the text colour below does not move the surface it is measured against.
            const codeBg = read('--uv-code-bg');
            if (codeBg) body.style.setProperty('--uv-code-bg', toCss(over(codeBg, bg)));
            const adjustments = [];
            const cache = new Map();
            const get = (token) => {
                if (!cache.has(token)) cache.set(token, read(token));
                return cache.get(token);
            };

            for (const [fgToken, bgToken, min] of PAIRS) {
                const fg = get(fgToken);
                // A background may name several layers, top first and joined by "+", for a tint that sits on another tint.
                const base = bgToken.split('+').reduceRight((under, layer) => (layer === '--uv-bg' ? bg : over(get(layer) || under, under)), bg);
                if (!fg) continue;
                const fixed = ensureContrast(fg, base, min);
                if (fixed !== fg) {
                    const css = toCss(fixed);
                    body.style.setProperty(fgToken, css);
                    cache.set(fgToken, fixed);
                    adjustments.push({ token: fgToken, against: bgToken, from: toCss(fg), to: css, min });
                }
            }
            body.style.setProperty('--uv-scheme', luminance(bg) > 0.4 ? 'light' : 'dark');
            body.dataset.uvScheme = luminance(bg) > 0.4 ? 'light' : 'dark';
            return adjustments;
        } finally {
            probe.remove();
        }
    }

    /** Resolves a token (for example "--uv-bg") to a colour after the guard has run. */
    function readToken(doc, token) {
        const probe = doc.createElement('span');
        probe.style.display = 'none';
        doc.body.appendChild(probe);
        try {
            return resolve(doc, probe, doc.defaultView.getComputedStyle(doc.body).getPropertyValue(token).trim() || 'transparent');
        } finally {
            probe.remove();
        }
    }

    /**
     * Text colour for a spreadsheet cell. A cell with a fill but no text colour gets black or white to suit
     * the fill. A text colour chosen by the author is kept unless it cannot be read on the background it
     * will sit on (the cell's fill, or the current theme when the cell has none), in which case it is moved
     * toward black or white by the smallest amount that reaches WCAG AA (4.5:1).
     */
    function cellTextColor(fontColor, fillColor, themeBg) {
        const bg = fillColor ? over(fillColor, themeBg) : themeBg;
        if (!fontColor) return fillColor ? readableOn(bg) : null;
        return ensureContrast(fontColor, bg, 4.5);
    }

    /** Applies the guard now and again whenever the editor swaps theme (it rewrites body class and style). */
    function watch(doc, onChange) {
        let busy = false;
        const run = () => {
            if (busy) return;
            busy = true;
            try {
                apply(doc);
                if (onChange) onChange();
            } finally { Promise.resolve().then(() => { busy = false; }); }
        };
        run();
        const observer = new doc.defaultView.MutationObserver((records) => {
            // Ignore the attribute writes this module makes itself.
            if (records.every((r) => r.attributeName === 'data-uv-scheme')) return;
            run();
        });
        observer.observe(doc.body, { attributes: true, attributeFilter: ['class'] });
        observer.observe(doc.documentElement, { attributes: true, attributeFilter: ['style', 'class'] });
        return observer;
    }

    return { parseColor, toCss, over, luminance, contrast, mix, readableOn, ensureContrast, cellTextColor, readToken, apply, watch, PAIRS, BLACK, WHITE };
});
