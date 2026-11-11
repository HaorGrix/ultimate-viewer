/* Jupyter notebook viewer (.ipynb). Notebooks are drawn, never run: Markdown cells go through the sanitised rich
 * Markdown renderer, code cells are highlighted, and outputs are drawn from their richest safe form. HTML is
 * sanitised, SVG is sanitised and shown as an image, raster images are checked and shown as data URLs, ANSI colour
 * is built as text nodes, and JavaScript, widgets and scripts are never run. The logic lives in notebookCore.js.
 * Loaded as a classic script (window.UVNotebookView). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(() => require('./notebookCore.js'));
    } else {
        root.UVNotebookView = factory(() => root.UVNotebookCore);
        if (root.UVRegistry) root.UVNotebookView.registerWith(root.UVRegistry, () => root);
    }
})(typeof self !== 'undefined' ? self : this, function (coreOf) {
    'use strict';

    const LANGUAGE_ALIASES = { ir: 'r', 'c++': 'cpp', node: 'javascript', nodejs: 'javascript', 'node.js': 'javascript', ipython: 'python', python3: 'python', 'c#': 'csharp', 'f#': 'fsharp', sh: 'bash', zsh: 'bash' };
    const IMAGE_FAILURES = {
        'too-large': 'Image not shown: it is larger than {mb} MB.',
        invalid: 'Image not shown: its data is not a valid image.',
        'too-many-pixels': 'Image not shown: it claims more pixels than the viewer will draw.',
        unsupported: 'Image not shown: this image type is not supported.',
        budget: 'Image not shown: the notebook already holds {total} MB of images.',
    };
    const HTML_FORBID = ['style', 'form', 'input', 'button', 'textarea', 'select', 'iframe', 'object', 'embed', 'script', 'link', 'meta', 'base', 'audio', 'video', 'source', 'track', 'svg', 'math', 'template', 'noscript'];
    const SAFE_DATA_IMAGE = /^data:image\/(?:png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=\s]*$/i;
    const SAFE_LINK = /^(?:https?:|mailto:|#)/i;
    const SLICE_MS = 40;
    const JSON_ARRAY_PREVIEW = 100;
    const JSON_STRING_PREVIEW = 500;

    /** Builds the notebook viewer bound to the shared viewer context (see registry.js). `win` is the page's global object. */
    function createNotebookView(ctx, win) {
        const core = coreOf();
        const doc = win.document;
        const t = ctx.t;
        const $ = (id) => doc.getElementById(id);
        const fmt = (n) => Number(n).toLocaleString('en');
        const theme = win.UVTheme;

        const cellsEl = $('nb-cells');
        const outlineEl = $('nb-outline');
        const summaryEl = $('nb-summary');
        const noticeEl = $('nb-notice');

        const rich = win.UVMarkdownRich && win.hljs && win.katex && win.marked && win.DOMPurify
            ? win.UVMarkdown.createRichRenderer(
                { marked: win.marked, DOMPurify: win.DOMPurify, hljs: win.hljs, katex: win.katex },
                { openLink: (url) => ctx.postMessage({ type: 'openLink', url }) })
            : null;
        const plain = win.marked && win.DOMPurify ? win.UVMarkdown.createRenderer(win.marked, win.DOMPurify) : null;

        let token = 0;
        let language = '';
        let imageBytes = 0;
        let colours = null;
        let coloured = [];
        let outline = [];
        let wired = false;
        const cleanups = [];
        const toggles = [];

        const listen = (target, name, handler, options) => {
            target.addEventListener(name, handler, options);
            cleanups.push(() => target.removeEventListener(name, handler, options));
        };
        const el = (tag, className, text) => {
            const node = doc.createElement(tag);
            if (className) node.className = className;
            if (text !== undefined) node.textContent = text;
            return node;
        };

        // ---- colour ----

        /** The page colours the ANSI colours must read against. Read again after a theme change. */
        function readColours() {
            const page = theme.over(theme.readToken(doc, '--uv-bg') || theme.WHITE, theme.WHITE);
            const fg = theme.over(theme.readToken(doc, '--uv-fg') || theme.BLACK, page);
            colours = { page, fg };
        }

        const swatch = (spec) => (spec.i !== undefined
            ? { r: core.ANSI16[spec.i][0], g: core.ANSI16[spec.i][1], b: core.ANSI16[spec.i][2], a: 1 }
            : { r: spec.rgb[0], g: spec.rgb[1], b: spec.rgb[2], a: 1 });

        /** Paints one span of ANSI text. Every colour is moved until it reaches WCAG AA on what it sits on. */
        function paint(node, style) {
            node.style.color = '';
            node.style.backgroundColor = '';
            if (style.inverse) {
                node.style.backgroundColor = theme.toCss(colours.fg);
                node.style.color = theme.toCss(colours.page);
                return;
            }
            const bg = style.bg ? swatch(style.bg) : null;
            if (bg) {
                node.style.backgroundColor = theme.toCss(bg);
                node.style.color = theme.toCss(theme.ensureContrast(style.fg ? swatch(style.fg) : colours.fg, bg, 4.5));
            } else if (style.fg) {
                node.style.color = theme.toCss(theme.ensureContrast(swatch(style.fg), colours.page, 4.5));
            }
        }

        /** Appends text with ANSI colour as text nodes: plain runs as they are, styled runs in a span. */
        function appendAnsi(parent, text) {
            for (const span of core.parseAnsi(core.applyCarriageReturns(text))) {
                const s = span.style;
                if (!s.fg && !s.bg && !s.bold && !s.italic && !s.underline && !s.strike && !s.inverse) {
                    parent.appendChild(doc.createTextNode(span.text));
                    continue;
                }
                const node = el('span', 'nb-a' + (s.bold ? ' nb-a-bold' : '') + (s.italic ? ' nb-a-italic' : '') + (s.underline ? ' nb-a-underline' : '') + (s.strike ? ' nb-a-strike' : ''), span.text);
                if (s.fg || s.bg || s.inverse) {
                    paint(node, s);
                    coloured.push({ node, style: s });
                }
                parent.appendChild(node);
            }
        }

        // ---- text, with an expand control for long output ----

        function textBlock(text, label, className) {
            const wrap = el('div', 'nb-textwrap');
            const pre = el('pre', 'nb-text' + (className ? ' ' + className : ''));
            pre.tabIndex = 0;
            pre.setAttribute('role', 'group');
            pre.setAttribute('aria-label', label);
            wrap.appendChild(pre);
            let limit = core.TEXT_PREVIEW_CHARS;
            const draw = () => {
                const cut = core.truncate(text, limit);
                pre.textContent = '';
                appendAnsi(pre, cut.text);
                const old = wrap.querySelector('.nb-more');
                if (old) old.remove();
                if (cut.omitted > 0) {
                    if (limit >= core.TEXT_HARD_CHARS) {
                        wrap.appendChild(el('p', 'nb-note nb-more', t('Output cut at {n} characters.', { n: fmt(core.TEXT_HARD_CHARS) })));
                        return;
                    }
                    const more = el('button', 'tb-btn nb-more', t('Show all ({n} more characters)', { n: fmt(cut.omitted) }));
                    more.type = 'button';
                    more.addEventListener('click', () => {
                        limit = core.TEXT_HARD_CHARS;
                        draw();
                    });
                    wrap.appendChild(more);
                }
            };
            draw();
            return wrap;
        }

        // ---- Markdown and highlighting ----

        function markdownInto(host, source) {
            if (rich) {
                const result = rich.render(source);
                host.innerHTML = result.html; // already sanitised by DOMPurify inside the renderer
                return result.headings;
            }
            if (plain) {
                host.innerHTML = plain(source); // sanitised by DOMPurify inside the renderer
                return [];
            }
            host.textContent = source;
            return [];
        }

        function hljsName(name) {
            const key = String(name || '').toLowerCase();
            const wanted = LANGUAGE_ALIASES[key] || key;
            return win.hljs && wanted && win.hljs.getLanguage(wanted) ? wanted : null;
        }

        function codeBlock(source, label) {
            const pre = el('pre', 'nb-code');
            pre.tabIndex = 0;
            pre.setAttribute('role', 'group');
            pre.setAttribute('aria-label', label);
            const code = el('code', 'hljs');
            const name = hljsName(language);
            if (name && source.length <= 200000) {
                code.classList.add('language-' + name);
                const html = win.hljs.highlight(source, { language: name, ignoreIllegals: true }).value;
                code.appendChild(win.DOMPurify.sanitize(html, { ALLOWED_TAGS: ['span'], ALLOWED_ATTR: ['class'], RETURN_DOM_FRAGMENT: true }));
            } else {
                code.textContent = source;
            }
            pre.appendChild(code);
            return pre;
        }

        // ---- output representations ----

        function sanitiseHtml(html) {
            const options = Object.assign({}, win.UVMarkdown.SANITIZE_OPTIONS, { RETURN_DOM_FRAGMENT: true, FORBID_TAGS: HTML_FORBID, FORBID_ATTR: ['style', 'srcset', 'poster', 'formaction'] });
            const fragment = win.DOMPurify.sanitize(html, options);
            for (const img of Array.from(fragment.querySelectorAll('img'))) {
                const src = img.getAttribute('src') || '';
                if (SAFE_DATA_IMAGE.test(src) && src.length <= core.MAX_IMAGE_BYTES * 1.4) continue;
                img.replaceWith(el('span', 'nb-note', t('Image not shown') + (img.getAttribute('alt') ? ': ' + img.getAttribute('alt') : '')));
            }
            // An empty header cell (pandas leaves the corner of the index empty) has no name for a screen reader.
            for (const th of Array.from(fragment.querySelectorAll('th'))) {
                if (th.textContent.trim() !== '' || th.querySelector('img')) continue;
                const cell = doc.createElement('td');
                cell.setAttribute('aria-hidden', 'true');
                th.replaceWith(cell);
            }
            for (const link of Array.from(fragment.querySelectorAll('a[href]'))) {
                const href = link.getAttribute('href') || '';
                if (!SAFE_LINK.test(href)) { link.removeAttribute('href'); continue; }
                link.setAttribute('rel', 'noopener noreferrer');
                link.removeAttribute('target');
            }
            return fragment;
        }

        function htmlOutput(html) {
            if (html.length > core.MAX_HTML_CHARS) return { note: t('This HTML output is larger than {mb} MB and was not drawn.', { mb: core.MAX_HTML_CHARS / 1000000 }) };
            const fragment = sanitiseHtml(html);
            const meaningful = fragment.textContent.trim() !== '' || fragment.querySelector('img, table, hr, ul, ol, pre');
            if (!meaningful) return { note: t('This HTML output has nothing left to show once scripts are removed.') };
            const box = el('div', 'nb-html');
            box.setAttribute('role', 'group');
            box.setAttribute('aria-label', t('HTML output'));
            box.appendChild(fragment);
            for (const table of Array.from(box.querySelectorAll('table'))) {
                const scroll = el('div', 'nb-table-scroll');
                scroll.tabIndex = 0;
                scroll.setAttribute('role', 'group');
                scroll.setAttribute('aria-label', t('Table output'));
                table.replaceWith(scroll);
                scroll.appendChild(table);
            }
            return { node: box };
        }

        function svgOutput(svg) {
            if (svg.length > core.MAX_HTML_CHARS) return { note: t('This SVG output is larger than {mb} MB and was not drawn.', { mb: core.MAX_HTML_CHARS / 1000000 }) };
            const purifier = win.DOMPurify;
            const elementHook = (node, data) => {
                if (data.tagName === 'style' && /@import|url\(\s*(?!['"]?#)/i.test(node.textContent || '')) node.remove();
            };
            // Only references inside the drawing (#id) survive: Matplotlib markers use them. Nothing points outside.
            const attributeHook = (node, data) => {
                if (data.attrName === 'href' || data.attrName === 'xlink:href') {
                    data.keepAttr = data.attrValue.startsWith('#');
                    data.forceKeepAttr = data.keepAttr;
                }
            };
            purifier.addHook('uponSanitizeElement', elementHook);
            purifier.addHook('uponSanitizeAttribute', attributeHook);
            let clean;
            try {
                clean = purifier.sanitize(svg, {
                    USE_PROFILES: { svg: true, svgFilters: true },
                    ADD_TAGS: ['style'],
                    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'input', 'foreignObject', 'image', 'a'],
                    FORBID_ATTR: ['src'],
                    RETURN_DOM_FRAGMENT: true,
                });
            } finally {
                purifier.removeHook('uponSanitizeElement', elementHook);
                purifier.removeHook('uponSanitizeAttribute', attributeHook);
            }
            const root = clean.querySelector('svg');
            if (!root) return { note: t('This SVG output could not be drawn.') };
            const text = new win.XMLSerializer().serializeToString(root);
            const img = el('img', 'nb-img');
            img.alt = t('Output image');
            img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(text);
            return { node: img };
        }

        function rasterOutput(mime, text) {
            const budget = core.MAX_TOTAL_IMAGE_BYTES - imageBytes;
            const result = core.imageDataUrl(mime, text, { remaining: budget });
            if (!result.ok) {
                const budgetHit = result.reason === 'too-large' && budget < core.MAX_IMAGE_BYTES;
                const key = budgetHit ? 'budget' : result.reason;
                return { note: t(IMAGE_FAILURES[key], { mb: core.MAX_IMAGE_BYTES / (1024 * 1024), total: core.MAX_TOTAL_IMAGE_BYTES / (1024 * 1024) }) };
            }
            imageBytes += result.bytes;
            const img = el('img', 'nb-img');
            img.alt = t('Output image');
            img.decoding = 'async';
            img.addEventListener('error', () => img.replaceWith(el('p', 'nb-note', t('Image not shown: its data is not a valid image.'))));
            img.src = result.url;
            return { node: img };
        }

        function markdownOutput(source, latex) {
            const box = el('div', 'nb-md markdown-body');
            // LaTeX output is a formula: already delimited with $, or bare, in which case it is shown as display maths.
            const body = source.trim();
            markdownInto(box, latex && !body.startsWith('$') ? '$$\n' + body + '\n$$' : body);
            return { node: box };
        }

        function jsonOutput(value) {
            let data = value;
            if (typeof value === 'string') {
                if (value.length > 1000000) return { note: t('This JSON output is too large to show as a tree.') };
                try { data = JSON.parse(value); } catch { return { node: textBlock(value, t('JSON output')) }; }
            }
            const state = { nodes: 0 };
            const box = el('div', 'nb-json');
            box.setAttribute('role', 'group');
            box.setAttribute('aria-label', t('JSON output'));
            const list = el('ul', 'nb-json-list');
            list.appendChild(jsonNode(null, data, 0, state));
            box.appendChild(list);
            return { node: box };
        }

        function jsonLabel(key) {
            return key === null ? '' : String(key) + ': ';
        }

        function jsonNode(key, value, depth, state) {
            const li = el('li', 'nb-json-item');
            state.nodes += 1;
            if (state.nodes > core.MAX_JSON_NODES) {
                li.textContent = t('Showing the first {n} entries only.', { n: fmt(core.MAX_JSON_NODES) });
                li.className = 'nb-note';
                return li;
            }
            if (typeof value !== 'object' || value === null) {
                const text = typeof value === 'string'
                    ? JSON.stringify(value.length > JSON_STRING_PREVIEW ? value.slice(0, JSON_STRING_PREVIEW) + '...' : value)
                    : String(value);
                li.append(el('span', 'nb-json-key', jsonLabel(key)), el('span', 'nb-json-value', text));
                return li;
            }
            const isArray = Array.isArray(value);
            const keys = isArray ? null : Object.keys(value);
            const count = isArray ? value.length : keys.length;
            const details = el('details', 'nb-json-node');
            if (depth < 1) details.open = true;
            const summary = el('summary', '', jsonLabel(key) + (isArray ? t('[{n} items]', { n: fmt(count) }) : t('{n} keys', { n: fmt(count) })));
            details.appendChild(summary);
            const list = el('ul', 'nb-json-list');
            if (depth >= core.MAX_JSON_DEPTH) {
                list.appendChild(el('li', 'nb-note', t('Nested too deeply to show.')));
            } else {
                const shown = Math.min(count, isArray ? JSON_ARRAY_PREVIEW : JSON_ARRAY_PREVIEW);
                for (let i = 0; i < shown; i++) list.appendChild(jsonNode(isArray ? i : keys[i], isArray ? value[i] : value[keys[i]], depth + 1, state));
                if (count > shown) list.appendChild(el('li', 'nb-note', t('and {n} more', { n: fmt(count - shown) })));
            }
            details.appendChild(list);
            li.appendChild(details);
            return li;
        }

        function tryMime(mime, value) {
            if (mime === 'text/html') return htmlOutput(value);
            if (mime === 'image/svg+xml') return svgOutput(value);
            if (mime === 'image/png' || mime === 'image/jpeg' || mime === 'image/gif') return rasterOutput(mime, value);
            if (mime === 'text/markdown') return markdownOutput(value, false);
            if (mime === 'text/latex') return markdownOutput(value, true);
            if (mime === 'text/plain') return { node: textBlock(value, t('Text output')) };
            return jsonOutput(value);
        }

        function bundleOutput(output) {
            const box = el('div', 'nb-out nb-result');
            const { order, executable } = core.candidates(output.data);
            const notes = [];
            let node = null;
            for (const mime of order) {
                const result = tryMime(mime, output.data[mime]);
                if (result.node) { node = result.node; break; }
                if (result.note) notes.push(result.note);
            }
            if (output.executionCount !== null) {
                const prompt = el('span', 'nb-prompt nb-out-prompt', 'Out [' + output.executionCount + ']:');
                prompt.setAttribute('aria-hidden', 'true');
                box.appendChild(prompt);
            }
            const body = el('div', 'nb-out-content');
            if (node) body.appendChild(node);
            else if (!notes.length && !executable) notes.push(t('This output has no form the viewer can show.'));
            for (const note of notes) body.appendChild(el('p', 'nb-note', note));
            if (executable) body.appendChild(el('p', 'nb-note', t('Interactive output (JavaScript or a widget) is not run in this viewer.')));
            box.appendChild(body);
            return box;
        }

        function errorOutput(output) {
            const box = el('div', 'nb-out nb-error');
            box.setAttribute('role', 'group');
            box.setAttribute('aria-label', t('Error output'));
            const title = el('p', 'nb-error-title', [output.ename, output.evalue].filter(Boolean).join(': ') || t('Error'));
            box.appendChild(title);
            if (output.traceback.length) box.appendChild(textBlock(output.traceback.join('\n'), t('Traceback')));
            return box;
        }

        function drawOutput(output) {
            if (output.kind === 'stream') {
                const box = el('div', 'nb-out nb-stream nb-' + output.name);
                const label = output.name === 'stderr' ? t('Error stream output') : t('Stream output');
                box.appendChild(textBlock(output.text, label, output.name === 'stderr' ? 'nb-stderr-text' : ''));
                return box;
            }
            if (output.kind === 'error') return errorOutput(output);
            return bundleOutput(output);
        }

        // ---- cells ----

        let outputCounter = 0;

        function outputsRegion(cell, number) {
            const wrap = el('div', 'nb-outs');
            const id = 'nb-out-' + (++outputCounter);
            const toggle = el('button', 'tb-btn nb-toggle', t('Hide output'));
            toggle.type = 'button';
            toggle.setAttribute('aria-expanded', 'true');
            toggle.setAttribute('aria-controls', id);
            toggle.setAttribute('aria-label', t('Hide output of cell {n}', { n: number }));
            const body = el('div', 'nb-outs-body');
            body.id = id;
            body.setAttribute('role', 'group');
            body.setAttribute('aria-label', t('Output of cell {n}', { n: number }));
            const apply = (open) => {
                body.classList.toggle('hidden', !open);
                toggle.setAttribute('aria-expanded', String(open));
                toggle.textContent = open ? t('Hide output') : t('Show output');
                toggle.setAttribute('aria-label', open ? t('Hide output of cell {n}', { n: number }) : t('Show output of cell {n}', { n: number }));
            };
            toggle.addEventListener('click', () => apply(toggle.getAttribute('aria-expanded') !== 'true'));
            toggles.push(apply);
            for (const output of cell.outputs) body.appendChild(drawOutput(output));
            if (cell.outputsOmitted > 0) body.appendChild(el('p', 'nb-note', t('{n} more outputs are not shown.', { n: fmt(cell.outputsOmitted) })));
            wrap.append(toggle, body);
            return wrap;
        }

        function drawCell(cell, index) {
            const number = index + 1;
            const typeLabel = cell.type === 'markdown' ? t('Markdown cell {n}', { n: number }) : cell.type === 'code' ? t('Code cell {n}', { n: number }) : t('Raw cell {n}', { n: number });
            const box = el('div', 'nb-cell nb-type-' + cell.type);
            box.id = 'nb-cell-' + number;
            box.setAttribute('role', 'listitem');
            box.setAttribute('aria-label', typeLabel);
            if (cell.type === 'markdown') {
                const body = el('div', 'nb-md markdown-body');
                const headings = markdownInto(body, cell.source);
                // Heading ids repeat from cell to cell; give each its own so the page has unique ids.
                let k = 0;
                for (const heading of Array.from(body.querySelectorAll('h1[id], h2[id], h3[id], h4[id], h5[id], h6[id]'))) {
                    heading.setAttribute('data-anchor', heading.id);
                    heading.id = 'nb-h-' + number + '-' + (k++);
                    heading.tabIndex = -1;
                    outline.push({ depth: Number(heading.tagName[1]), text: heading.textContent.trim(), id: heading.id });
                }
                if (!headings.length && !body.firstChild) body.appendChild(el('p', 'nb-note', t('Empty Markdown cell')));
                box.appendChild(body);
            } else if (cell.type === 'code') {
                const input = el('div', 'nb-in');
                const prompt = el('span', 'nb-prompt', 'In [' + (cell.executionCount === null ? ' ' : cell.executionCount) + ']:');
                prompt.setAttribute('aria-hidden', 'true');
                const label = cell.executionCount === null ? t('Input of code cell {n}', { n: number }) : t('Input of code cell {n}, run {count}', { n: number, count: cell.executionCount });
                input.append(prompt, codeBlock(cell.source, label));
                box.appendChild(input);
                if (cell.outputs.length || cell.outputsOmitted) box.appendChild(outputsRegion(cell, number));
            } else {
                const pre = el('pre', 'nb-raw');
                pre.tabIndex = 0;
                pre.setAttribute('role', 'group');
                pre.setAttribute('aria-label', typeLabel);
                pre.textContent = cell.source;
                box.appendChild(pre);
            }
            return box;
        }

        function buildOutline() {
            outlineEl.textContent = '';
            if (!outline.length) {
                outlineEl.appendChild(el('p', 'nb-note', t('This notebook has no headings.')));
                return;
            }
            const list = el('ul', 'nb-outline-list');
            const base = Math.min(...outline.map((h) => h.depth));
            for (const heading of outline) {
                const item = el('li', 'nb-outline-item');
                item.style.paddingLeft = (8 + (heading.depth - base) * 12) + 'px';
                const button = el('button', 'nb-outline-link', heading.text || t('Untitled'));
                button.type = 'button';
                button.addEventListener('click', () => {
                    const target = doc.getElementById(heading.id);
                    if (!target) return;
                    target.scrollIntoView({ block: 'start' });
                    target.focus({ preventScroll: true });
                });
                item.appendChild(button);
                list.appendChild(item);
            }
            outlineEl.appendChild(list);
        }

        function onLinkClick(event) {
            const link = event.target && event.target.closest ? event.target.closest('a[href]') : null;
            if (!link || !cellsEl.contains(link)) return;
            event.preventDefault();
            event.stopPropagation();
            const href = link.getAttribute('href') || '';
            if (/^(?:https?:|mailto:)/i.test(href)) {
                ctx.postMessage({ type: 'openLink', url: link.href });
            } else if (href.startsWith('#')) {
                let name = href.slice(1);
                try { name = decodeURIComponent(name); } catch { /* keep the raw fragment */ }
                const cell = link.closest('.nb-cell');
                const wanted = [win.UVMarkdown.ID_PREFIX + name, win.UVMarkdown.ID_PREFIX + name.toLowerCase()];
                const target = cell ? Array.from(cell.querySelectorAll('[data-anchor]')).find((node) => wanted.includes(node.getAttribute('data-anchor'))) : null;
                if (target) target.scrollIntoView({ block: 'start' });
            }
        }

        function wire() {
            if (wired) return;
            wired = true;
            listen(cellsEl, 'click', onLinkClick, true);
            listen($('nb-collapse-all'), 'click', () => toggles.forEach((apply) => apply(false)));
            listen($('nb-expand-all'), 'click', () => toggles.forEach((apply) => apply(true)));
            const outlineToggle = $('nb-outline-toggle');
            listen(outlineToggle, 'click', () => {
                const open = outlineToggle.getAttribute('aria-pressed') !== 'true';
                outlineToggle.setAttribute('aria-pressed', String(open));
                outlineEl.classList.toggle('hidden', !open);
            });
        }

        const yieldToPage = () => new Promise((resolve) => win.setTimeout(resolve, 0));

        async function open() {
            const { fileData } = ctx;
            if (!fileData.bytes) throw new Error('No file content loaded');
            const mine = ++token;
            let notebook;
            try {
                notebook = core.parseNotebook(fileData.bytes);
            } catch (error) {
                if (error instanceof core.NotebookError) throw new Error(t(error.message, error.vars), { cause: error });
                throw error;
            }
            language = notebook.language;
            imageBytes = 0;
            outputCounter = 0;
            coloured = [];
            outline = [];
            toggles.length = 0;
            cellsEl.textContent = '';
            outlineEl.textContent = '';
            readColours();
            ctx.showPane('notebook-viewer');
            wire();

            const notes = [];
            if (notebook.cellsOmitted > 0) notes.push(t('Only the first {n} cells are shown; {omitted} more are not drawn.', { n: fmt(core.MAX_CELLS), omitted: fmt(notebook.cellsOmitted) }));
            if (notebook.warnings.includes('unknown-format')) notes.push(t('This notebook uses an nbformat version the viewer does not know. It is shown as well as it can be read.'));
            noticeEl.textContent = notes.join(' ');
            noticeEl.classList.toggle('hidden', notes.length === 0);

            const total = notebook.cells.length;
            const codeCells = notebook.cells.filter((c) => c.type === 'code').length;
            const baseSummary = t('{n} cells, {code} code', { n: fmt(total), code: fmt(codeCells) }) + (language ? ', ' + language : '') + ', nbformat ' + notebook.format;
            summaryEl.textContent = baseSummary;

            let sliceStart = win.performance.now();
            for (let i = 0; i < total; i++) {
                if (mine !== token) return;
                cellsEl.appendChild(drawCell(notebook.cells[i], i));
                if (win.performance.now() - sliceStart > SLICE_MS) {
                    summaryEl.textContent = baseSummary + ' (' + t('drawing {i} of {n}', { i: fmt(i + 1), n: fmt(total) }) + ')';
                    await yieldToPage();
                    sliceStart = win.performance.now();
                }
            }
            if (mine !== token) return;
            summaryEl.textContent = baseSummary;
            if (total === 0) cellsEl.appendChild(el('p', 'nb-note', t('This notebook has no cells.')));
            buildOutline();
            adaptCode();
        }

        function adaptCode() {
            if (win.UVMarkdownRich && win.UVMarkdownRich.adaptCodeColors) win.UVMarkdownRich.adaptCodeColors(doc);
        }

        function themeChanged() {
            if (!cellsEl.firstChild) return;
            readColours();
            for (const item of coloured) paint(item.node, item.style);
            adaptCode();
        }

        function destroy() {
            token++;
            cleanups.splice(0).forEach((fn) => fn());
            wired = false;
            cellsEl.textContent = '';
            outlineEl.textContent = '';
            summaryEl.textContent = '';
            noticeEl.textContent = '';
            coloured = [];
            outline = [];
            toggles.length = 0;
        }

        return { render: open, destroy, themeChanged };
    }

    /** Registers the notebook viewer for .ipynb files (kind 'ipynb', set by the shell from the extension). */
    function registerWith(registry, getWin) {
        let view = null;
        return registry.register({
            id: 'notebook',
            extensions: ['ipynb'],
            kinds: ['ipynb'],
            paneId: 'notebook-viewer',
            render: (ctx) => {
                if (!view) view = createNotebookView(ctx, getWin());
                return view.render();
            },
            destroy: () => { if (view) view.destroy(); },
            themeChanged: () => { if (view) view.themeChanged(); },
        });
    }

    return { createNotebookView, registerWith };
});
