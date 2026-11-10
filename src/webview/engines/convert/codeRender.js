/* Code and config converters, part 2: a source file as a standalone highlighted HTML page, or as a Markdown file with one fenced block.
 * Everything from the file is escaped. The page forbids scripts and network access with a Content-Security-Policy and carries
 * its own light and dark colours. Colours come from highlight.js when the page has it loaded; otherwise the code is plain.
 * Classic script (window.UVCodeRender) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./codeCore.js'), () => globalThis.hljs);
    else root.UVCodeRender = factory(root.UVCodeCore, () => root.hljs);
})(typeof self !== 'undefined' ? self : this, function (Core, getHljs) {
    'use strict';

    const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);
    const LANG_NAME = /^[a-z0-9+-]{1,30}$/;

    const CSS = ':root{color-scheme:light dark;--bg:#fff;--panel:#f6f8fa;--fg:#1f2328;--muted:#57606a;--line:#d0d7de;--kw:#cf222e;--title:#8250df;--str:#0a3069;--num:#0550ae;--builtin:#953800;--add:#116329;--del:#82071e}'
        + '@media (prefers-color-scheme:dark){:root{--bg:#0d1117;--panel:#161b22;--fg:#e6edf3;--muted:#8b949e;--line:#30363d;--kw:#ff7b72;--title:#d2a8ff;--str:#a5d6ff;--num:#79c0ff;--builtin:#ffa657;--add:#7ee787;--del:#ffa198}}'
        + 'body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,sans-serif}'
        + 'header{padding:.75rem 1rem;border-bottom:1px solid var(--line);color:var(--muted);font-size:.9rem}'
        + 'pre{margin:0;padding:1rem;background:var(--panel);overflow:auto;tab-size:4}'
        + 'code{font:13px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;white-space:pre}'
        + '.hljs-comment,.hljs-quote{color:var(--muted);font-style:italic}'
        + '.hljs-keyword,.hljs-selector-tag,.hljs-doctag,.hljs-meta .hljs-keyword{color:var(--kw)}'
        + '.hljs-title,.hljs-section,.hljs-selector-id,.hljs-selector-class{color:var(--title)}'
        + '.hljs-string,.hljs-regexp,.hljs-meta .hljs-string{color:var(--str)}'
        + '.hljs-number,.hljs-literal,.hljs-attr,.hljs-attribute,.hljs-variable,.hljs-template-variable,.hljs-symbol,.hljs-bullet{color:var(--num)}'
        + '.hljs-built_in,.hljs-type,.hljs-name,.hljs-tag,.hljs-meta{color:var(--builtin)}'
        + '.hljs-addition{color:var(--add)}.hljs-deletion{color:var(--del)}.hljs-emphasis{font-style:italic}.hljs-strong{font-weight:700}';

    /** Highlighted markup for the text, or null when colours are unavailable, too large, or the library returned anything but spans. */
    function colour(text, lang, notes) {
        if (lang === 'plaintext') return null;
        if (text.length > Core.LIMITS.highlightChars) { notes.push('Syntax colours are off for files over 2 MB. The code is shown without colours.'); return null; }
        const hljs = getHljs();
        if (!hljs || typeof hljs.getLanguage !== 'function' || !hljs.getLanguage(lang)) { notes.push('Syntax colours were not available for this file type, so the code is shown without colours.'); return null; }
        try {
            const html = hljs.highlight(text, { language: lang, ignoreIllegals: true }).value;
            if (/<(?!\/?span\b)/.test(html)) return null;
            return html;
        } catch {
            notes.push('Syntax colouring failed, so the code is shown without colours.');
            return null;
        }
    }

    /** Returns { html, warnings } for a standalone page. */
    function toHtml(text, ext, lang) {
        const notes = [];
        const body = colour(text, lang, notes) || esc(text);
        const label = esc(String(ext || '').replace(/[^a-z0-9._-]/gi, '').slice(0, 30));
        const html = '<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8">'
            + '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'">'
            + '<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark">'
            + '<title>Source listing (.' + label + ')</title><style>' + CSS + '</style></head><body>'
            + '<header>Source listing (.' + label + ')</header>'
            + '<pre><code class="hljs language-' + esc(LANG_NAME.test(lang) ? lang : 'plaintext') + '">' + body + '</code></pre></body></html>\n';
        notes.push('The page uses its own built-in colours for light and dark mode. Scripts cannot run in it, and it loads nothing from the network.');
        return { html, warnings: notes };
    }

    /** Markdown with one fenced block. The fence is longer than any run of backticks inside, so the source cannot end it early. */
    function toMarkdown(text, lang) {
        let longest = 0;
        for (const run of text.match(/`+/g) || []) if (run.length > longest) longest = run.length;
        const fence = '`'.repeat(Math.max(3, longest + 1));
        const tag = lang !== 'plaintext' && LANG_NAME.test(lang) ? lang : '';
        const safe = text.split(String.fromCharCode(0)).join('\ufffd');
        return fence + tag + '\n' + safe + (safe.endsWith('\n') ? '' : '\n') + fence + '\n';
    }

    return { toHtml, toMarkdown, esc };
});
