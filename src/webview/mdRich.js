/* Rich Markdown rendering: syntax highlighting, KaTeX maths, Mermaid diagrams, front matter, placeholders for
 * images that cannot load, and safe external links. Everything passes through DOMPurify with a narrow allow-list.
 * Loaded in the webview as a classic script (window.UVMarkdownRich) and in Node tests through module.exports.
 * Applications use it through UVMarkdown.createRichRenderer. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(
            () => require('./md.js'), () => require('./mdToc.js'), () => require('./theme.js'), () => require('./i18n.js'), () => require('./mdGraphviz.js'));
    } else {
        root.UVMarkdownRich = factory(() => root.UVMarkdown, () => root.UVMarkdownToc, () => root.UVTheme, () => root.UVI18n, () => root.UVGraphviz);
    }
})(typeof self !== 'undefined' ? self : this, function (markdown, toc, theme, i18n, graphvizModule) {
    'use strict';

    const MATH_OPTIONS = { output: 'htmlAndMathml', trust: false, throwOnError: false, strict: 'ignore', maxSize: 50, maxExpand: 200 };
    const DIAGRAM_CLASS = 'uv-mermaid';
    const GRAPH_CLASS = 'uv-graphviz';
    const DIAGRAM_ID_PREFIX = 'user-content-uv-mmd-';
    const HIGHLIGHT_TOKENS = ['keyword', 'string', 'number', 'comment', 'title'];
    // Properties KaTeX writes into style attributes for spacing and rules; nothing else survives sanitising.
    const MATH_STYLE_PROPERTIES = new Set([
        'height', 'width', 'min-width', 'vertical-align', 'margin-left', 'margin-right', 'margin-top', 'top', 'left',
        'bottom', 'padding-left', 'padding-right', 'border-bottom-width', 'border-top-width', 'border-right-width', 'border-left-width',
    ]);
    const MATH_STYLE_VALUE = /^-?\d*\.?\d+(?:em|ex|px|%)?$/;
    const DIAGRAM_STYLE_UNSAFE = /url\(|expression\(|@import|\\|javascript:/i;
    const REMOTE_URL = /^https?:\/\//i;
    const INLINE_MATH = /^\$(?![\s$])((?:\\.|[^$\\\n])+?)(?<![\s\\])\$(?![\d$])/;
    const DISPLAY_MATH_INLINE = /^\$\$((?:\\.|[^$\\\n])+?)\$\$/;
    const DISPLAY_MATH_BLOCK = /^ {0,3}\$\$[ \t]*\n?([\s\S]+?)\n?[ \t]*\$\$[ \t]*(?:\n|$)/;

    /** Escapes text for use inside HTML. */
    function escapeHtml(text) {
        return String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    }

    /** Builds the narrow allow-list: the base viewer rules plus KaTeX MathML, its spacing spans and stretchy SVG. */
    function richOptions() {
        return Object.assign({}, markdown().SANITIZE_OPTIONS, {
            USE_PROFILES: { html: true, mathMl: true },
            ADD_TAGS: ['svg', 'path', 'annotation'],
            ADD_ATTR: ['id', 'viewBox', 'preserveAspectRatio', 'd', 'encoding'],
            RETURN_DOM_FRAGMENT: true,
        });
    }

    /** Keeps only the spacing declarations KaTeX produces, and only on elements inside a formula. */
    function mathStyleHook(node, data) {
        if (data.attrName !== 'style') return;
        if (!node.closest || !node.closest('.katex')) return;
        const kept = data.attrValue.split(';').map((declaration) => {
            const colon = declaration.indexOf(':');
            return colon === -1 ? null : [declaration.slice(0, colon).trim().toLowerCase(), declaration.slice(colon + 1).trim()];
        }).filter((pair) => pair && MATH_STYLE_PROPERTIES.has(pair[0]) && MATH_STYLE_VALUE.test(pair[1]));
        if (!kept.length) return;
        data.attrValue = kept.map((pair) => pair[0] + ':' + pair[1]).join(';');
        data.forceKeepAttr = true;
    }

    /** Sanitises `html` with `options`, applying `hooks` ({ entryPoint: fn }) for this call only. */
    function sanitizeWith(purifier, html, options, hooks) {
        const entries = Object.entries(hooks);
        entries.forEach(([entry, fn]) => purifier.addHook(entry, fn));
        try {
            return purifier.sanitize(html, options);
        } finally {
            entries.forEach(([entry, fn]) => purifier.removeHook(entry, fn));
        }
    }

    /** Builds the placeholder shown instead of an image that the webview cannot load. */
    function imagePlaceholder(doc, alt, path) {
        const t = i18n().t;
        const box = doc.createElement('span');
        box.className = 'uv-image-placeholder';
        box.setAttribute('role', 'img');
        box.setAttribute('aria-label', t('Image not shown') + (alt ? ': ' + alt : '') + (path ? ' (' + path + ')' : ''));
        const label = doc.createElement('span');
        label.className = 'uv-image-label';
        label.textContent = t('Image not shown');
        box.appendChild(label);
        if (alt) {
            const text = doc.createElement('span');
            text.className = 'uv-image-alt';
            text.textContent = alt;
            box.appendChild(text);
        }
        if (path) {
            const code = doc.createElement('code');
            code.className = 'uv-image-path';
            code.textContent = path;
            box.appendChild(code);
        }
        return box;
    }

    /** Swaps images that cannot load for placeholders, and marks external links. Operates on sanitised nodes only. */
    function decorate(host) {
        const doc = host.ownerDocument;
        for (const img of Array.from(host.querySelectorAll('img'))) {
            const src = img.getAttribute('src') || '';
            if (/^data:image\//i.test(src)) continue;
            img.replaceWith(imagePlaceholder(doc, img.getAttribute('alt') || '', src));
        }
        for (const link of Array.from(host.querySelectorAll('a[href]'))) {
            if (!REMOTE_URL.test(link.getAttribute('href'))) continue;
            link.setAttribute('rel', 'noopener noreferrer');
            link.classList.add('uv-external');
            const hint = doc.createElement('span');
            hint.className = 'uv-visually-hidden';
            hint.textContent = ' (' + i18n().t('Opens in your browser') + ')';
            link.appendChild(hint);
        }
    }

    /** Reads the heading list from sanitised nodes. Formula text is taken from the visible part, not the MathML copy. */
    function collectHeadings(host) {
        const prefix = markdown().ID_PREFIX;
        return Array.from(host.querySelectorAll('h1[id], h2[id], h3[id], h4[id], h5[id], h6[id]')).map((node) => {
            const copy = node.cloneNode(true);
            copy.querySelectorAll('.katex-mathml, .uv-visually-hidden').forEach((part) => part.remove());
            return { id: node.id.slice(prefix.length), text: copy.textContent.trim(), depth: Number(node.tagName[1]) };
        });
    }

    /** Renders the front matter as a collapsed key/value table. */
    function frontMatterHtml(data) {
        const rows = Object.keys(data).map((key) => {
            const value = data[key];
            const cell = Array.isArray(value)
                ? '<ul>' + value.map((item) => '<li>' + escapeHtml(item) + '</li>').join('') + '</ul>'
                : escapeHtml(value);
            return '<tr><th scope="row">' + escapeHtml(key) + '</th><td>' + cell + '</td></tr>';
        });
        return '<details class="uv-frontmatter"><summary>' + escapeHtml(i18n().t('Front matter')) + '</summary>' +
            '<table><tbody>' + rows.join('') + '</tbody></table></details>\n';
    }

    // ---- theme-derived colours -----------------------------------------------

    /**
     * Resolves the highlight colour tokens against the code background and corrects any that fall under 4.5:1.
     * Tokens are defined in mdrich.css from the theme; the corrected values are written to the body so they win.
     * Call again after a theme change.
     * @param {Document} doc
     */
    function adaptCodeColors(doc) {
        const UVTheme = theme();
        const style = doc.body.style;
        const names = ['--uv-hl-base'].concat(HIGHLIGHT_TOKENS.map((token) => '--uv-hl-' + token));
        names.forEach((name) => style.removeProperty(name));
        const page = UVTheme.over(UVTheme.readToken(doc, '--uv-bg'), UVTheme.WHITE);
        const background = UVTheme.over(UVTheme.readToken(doc, '--uv-code-bg'), page);
        for (const name of names) {
            const colour = UVTheme.readToken(doc, name);
            if (!colour) continue;
            // A little above 4.5: a colour that is a mix is painted rounded to whole channels, which can land a hair under the limit.
            const fixed = UVTheme.ensureContrast(colour, background, 4.6);
            if (fixed !== colour) style.setProperty(name, UVTheme.toCss(fixed));
        }
    }

    /** Mermaid theme variables built from the viewer's colour tokens, so diagrams follow the editor theme. */
    function diagramTheme(doc) {
        const UVTheme = theme();
        const read = (token) => UVTheme.over(UVTheme.readToken(doc, token), UVTheme.WHITE);
        const bg = read('--uv-bg');
        const surface = UVTheme.over(UVTheme.readToken(doc, '--uv-surface'), bg);
        const css = UVTheme.toCss;
        const text = css(UVTheme.ensureContrast(read('--uv-fg'), surface, 4.5));
        const pageText = css(UVTheme.ensureContrast(read('--uv-fg'), bg, 4.5));
        const border = css(UVTheme.ensureContrast(read('--uv-border'), bg, 3));
        const line = css(UVTheme.ensureContrast(read('--uv-fg-muted'), bg, 3));
        const accent = UVTheme.over(UVTheme.readToken(doc, '--uv-accent'), bg);
        const onAccent = css(UVTheme.ensureContrast(read('--uv-on-accent'), accent, 4.5));
        const family = doc.defaultView.getComputedStyle(doc.body).fontFamily;
        return {
            background: css(bg), fontFamily: family,
            primaryColor: css(surface), primaryTextColor: text, primaryBorderColor: border,
            secondaryColor: css(surface), secondaryTextColor: text, secondaryBorderColor: border,
            tertiaryColor: css(bg), tertiaryTextColor: pageText, tertiaryBorderColor: border,
            mainBkg: css(surface), nodeBorder: border, nodeTextColor: text,
            clusterBkg: css(bg), clusterBorder: border, titleColor: pageText, textColor: pageText,
            lineColor: line, edgeLabelBackground: css(bg),
            noteBkgColor: css(surface), noteTextColor: text, noteBorderColor: border,
            actorBkg: css(surface), actorBorder: border, actorTextColor: text, actorLineColor: line,
            signalColor: line, signalTextColor: pageText,
            labelBoxBkgColor: css(surface), labelBoxBorderColor: border, labelTextColor: text, loopTextColor: pageText,
            activationBkgColor: css(surface), activationBorderColor: border,
            sequenceNumberColor: onAccent,
        };
    }

    // ---- the renderer --------------------------------------------------------------

    /**
     * Creates the marked extensions that turn $inline$, $$display$$ and $$ blocks into KaTeX markup.
     * @param {{ renderToString: (tex: string, options: object) => string }} katex
     */
    function mathExtensions(katex) {
        const renderMath = (tex, displayMode) => {
            try {
                return katex.renderToString(tex, Object.assign({ displayMode }, MATH_OPTIONS));
            } catch {
                return '<code>' + escapeHtml(tex) + '</code>';
            }
        };
        return {
            renderMath,
            extensions: [
                {
                    name: 'mathBlock', level: 'block',
                    start: (src) => src.indexOf('$$'),
                    tokenizer(src) {
                        const match = DISPLAY_MATH_BLOCK.exec(src);
                        return match ? { type: 'mathBlock', raw: match[0], text: match[1].trim() } : undefined;
                    },
                    renderer: (token) => '<div class="uv-math">' + renderMath(token.text, true) + '</div>\n',
                },
                {
                    name: 'mathInline', level: 'inline',
                    start: (src) => src.indexOf('$'),
                    tokenizer(src) {
                        const display = DISPLAY_MATH_INLINE.exec(src);
                        if (display) return { type: 'mathInline', raw: display[0], text: display[1].trim(), display: true };
                        const inline = INLINE_MATH.exec(src);
                        return inline ? { type: 'mathInline', raw: inline[0], text: inline[1], display: false } : undefined;
                    },
                    renderer: (token) => renderMath(token.text, token.display),
                },
            ],
        };
    }

    /**
     * Creates the rich Markdown renderer.
     * @param {{ marked: object, DOMPurify: object, hljs?: object, katex?: object, mermaid?: object, graphviz?: { render: (dot: string) => Promise<string> } }} libs the browser libraries; a missing optional one turns its feature into plain code
     * @param {{ openLink?: (url: string) => void }} [deps] `openLink` receives external http(s) URLs the user clicked
     * @returns {{
     *   render: (markdown: string) => { html: string, headings: { id: string, text: string, depth: number }[], frontMatter: object | null, hasMermaid: boolean },
     *   enhance: (container: HTMLElement) => Promise<void>,
     *   rerenderDiagrams: (container: HTMLElement) => Promise<void>
     * }}
     */
    function createRichRenderer(libs, deps) {
        const { marked, DOMPurify: purifier, hljs, katex, mermaid } = libs;
        // The DOT engine is optional: an explicit one from the caller, else the shared one the page loaded (mdGraphviz.js).
        const dotModule = graphvizModule();
        const dotEngine = libs.graphviz || (dotModule && dotModule.shared) || null;
        const options = deps || {};
        const sources = new WeakMap();
        const bound = new WeakSet();
        const math = katex ? mathExtensions(katex) : null;
        let diagramCount = 0;

        function highlight(code, lang) {
            const name = (lang || '').trim().split(/\s+/)[0].toLowerCase();
            if (!hljs || !name || !hljs.getLanguage(name)) return null;
            const html = hljs.highlight(code, { language: name, ignoreIllegals: true }).value;
            return '<pre><code class="hljs language-' + escapeHtml(name.replace(/[^\w-]/g, '')) + '">' + html + '</code></pre>\n';
        }

        function renderer(slug) {
            return {
                heading(token) {
                    const inner = this.parser.parseInline(token.tokens);
                    return '<h' + token.depth + ' id="' + slug(markdown().headingText(token)) + '">' + inner + '</h' + token.depth + '>\n';
                },
                image: (token) => '<img src="' + escapeHtml(token.href) + '" alt="' + escapeHtml(token.text) + '">',
                code(token) {
                    const name = (token.lang || '').trim().split(/\s+/)[0].toLowerCase();
                    if (name === 'math' && math) return '<div class="uv-math">' + math.renderMath(token.text, true) + '</div>\n';
                    if (name === 'mermaid' && mermaid) {
                        return '<div class="' + DIAGRAM_CLASS + '"><pre><code>' + escapeHtml(token.text) + '</code></pre></div>\n';
                    }
                    if (dotEngine && dotModule && dotModule.isGraphvizLanguage(name)) {
                        return '<div class="' + GRAPH_CLASS + '"><pre><code>' + escapeHtml(token.text) + '</code></pre></div>\n';
                    }
                    if (name === 'plantuml' || name === 'puml') {
                        return '<div class="uv-plantuml uv-unsupported" role="note"><p>' + escapeHtml(i18n().t('PlantUML diagrams are not drawn: PlantUML needs Java or a server, and this viewer never uses the network.')) +
                            '</p><pre><code>' + escapeHtml(token.text) + '</code></pre></div>\n';
                    }
                    return highlight(token.text, token.lang) || false;
                },
            };
        }

        function render(source) {
            const parts = toc().parseFrontMatter(String(source));
            const instance = new marked.Marked({
                gfm: true,
                renderer: renderer(markdown().createSlugger()),
                extensions: math ? math.extensions : [],
            });
            const raw = (parts.data ? frontMatterHtml(parts.data) : '') + instance.parse(parts.body);
            const fragment = sanitizeWith(purifier, raw, richOptions(), { uponSanitizeAttribute: mathStyleHook });
            const host = fragment.ownerDocument.createElement('div');
            host.appendChild(fragment);
            decorate(host);
            return {
                html: host.innerHTML,
                headings: collectHeadings(host),
                frontMatter: parts.data,
                hasMermaid: host.querySelector('.' + DIAGRAM_CLASS) !== null,
            };
        }

        // ---- diagrams ----

        /** Removes style declarations and style elements that could fetch or inject anything beyond painting. */
        function diagramHooks() {
            return {
                uponSanitizeAttribute(node, data) {
                    if (data.attrName !== 'style') return;
                    if (DIAGRAM_STYLE_UNSAFE.test(data.attrValue)) {
                        data.keepAttr = false;
                    } else {
                        data.forceKeepAttr = true;
                    }
                },
                uponSanitizeElement(node, data) {
                    if (data.tagName === 'style' && /@import|url\(\s*(?!['"]?#)/i.test(node.textContent)) node.remove();
                },
            };
        }

        function sanitizeDiagram(svg) {
            return sanitizeWith(purifier, svg, {
                USE_PROFILES: { svg: true, svgFilters: true },
                ADD_TAGS: ['style'],
                FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'input', 'foreignObject'],
                SANITIZE_NAMED_PROPS: true,
                ALLOW_DATA_ATTR: false,
            }, diagramHooks());
        }

        function removeStrays(doc, id) {
            [id, 'd' + id].forEach((strayId) => {
                const stray = doc.getElementById(strayId);
                if (stray) stray.remove();
            });
        }

        function showDiagramError(box, message) {
            const note = box.ownerDocument.createElement('p');
            note.className = 'uv-mermaid-error';
            note.setAttribute('role', 'status');
            note.textContent = i18n().t('Diagram could not be drawn') + ': ' + message;
            box.classList.add('uv-mermaid-failed');
            box.appendChild(note);
        }

        async function drawDiagram(box, source) {
            const doc = box.ownerDocument;
            diagramCount += 1;
            const id = DIAGRAM_ID_PREFIX + diagramCount;
            try {
                const result = await mermaid.render(id, source);
                const wrapper = doc.createElement('div');
                wrapper.className = 'uv-mermaid-figure';
                wrapper.setAttribute('role', 'img');
                wrapper.setAttribute('aria-label', i18n().t('Diagram'));
                wrapper.innerHTML = sanitizeDiagram(result.svg);
                box.classList.remove('uv-mermaid-failed');
                box.replaceChildren(wrapper);
            } catch (error) {
                removeStrays(doc, id);
                const message = error && error.message ? String(error.message) : String(error);
                const code = doc.createElement('pre');
                const inner = doc.createElement('code');
                inner.textContent = source;
                code.appendChild(inner);
                box.replaceChildren(code);
                showDiagramError(box, message);
            }
        }

        // Mermaid keeps global state, so render calls must never overlap (a theme change can arrive mid-draw).
        let drawQueue = Promise.resolve();

        function drawAll(container, forExport) {
            const run = drawQueue.then(() => drawNow(container, forExport));
            drawQueue = run.catch(() => undefined);
            return run;
        }

        async function drawGraph(box, source) {
            const doc = box.ownerDocument;
            try {
                const svg = await dotEngine.render(source);
                const wrapper = doc.createElement('div');
                wrapper.className = 'uv-graphviz-figure';
                wrapper.setAttribute('role', 'img');
                wrapper.setAttribute('aria-label', i18n().t('Diagram'));
                wrapper.innerHTML = dotModule.sanitizeSvg(purifier, svg);
                box.classList.remove('uv-mermaid-failed');
                box.replaceChildren(wrapper);
            } catch (error) {
                const message = error && error.message ? String(error.message) : String(error);
                const code = doc.createElement('pre');
                const inner = doc.createElement('code');
                inner.textContent = source;
                code.appendChild(inner);
                box.replaceChildren(code);
                showDiagramError(box, message);
            }
        }

        async function drawGraphs(container) {
            if (!dotEngine) return;
            for (const box of Array.from(container.querySelectorAll('.' + GRAPH_CLASS))) {
                if (box.querySelector('.uv-graphviz-figure')) continue;
                if (!sources.has(box)) {
                    const code = box.querySelector('pre code');
                    if (!code) continue;
                    sources.set(box, code.textContent);
                }
                await drawGraph(box, sources.get(box));
            }
        }

        async function drawNow(container, forExport) {
            await drawGraphs(container);
            if (!mermaid) return;
            const boxes = Array.from(container.querySelectorAll('.' + DIAGRAM_CLASS));
            if (!boxes.length) return;
            const doc = container.ownerDocument;
            adaptCodeColors(doc);
            mermaid.initialize({
                startOnLoad: false, securityLevel: 'strict', theme: 'base', logLevel: 'fatal',
                suppressErrorRendering: true, htmlLabels: false, flowchart: { htmlLabels: false },
                // Exports go on white pages, so they use Mermaid's own light theme instead of the editor's colours.
                ...(forExport ? { theme: 'default' } : { themeVariables: diagramTheme(doc) }),
            });
            for (const box of boxes) {
                if (!sources.has(box)) {
                    const code = box.querySelector('pre code');
                    if (!code) continue;
                    sources.set(box, code.textContent);
                }
                await drawDiagram(box, sources.get(box));
            }
        }

        function bindLinks(container) {
            if (bound.has(container)) return;
            bound.add(container);
            container.addEventListener('click', function (event) {
                const link = event.target && event.target.closest ? event.target.closest('a[href]') : null;
                if (!link) return;
                const href = link.getAttribute('href');
                if (href.startsWith('#')) return;
                event.preventDefault();
                if (REMOTE_URL.test(href) && typeof options.openLink === 'function') options.openLink(link.href);
            });
        }

        /**
         * Post-processes rendered HTML that has been inserted into the page: draws Mermaid diagrams, corrects the
         * highlight colours for the current theme and keeps link clicks from navigating the webview. Formulas are
         * rendered by `render`, so no maths work remains here.
         */
        async function enhance(container) {
            bindLinks(container);
            adaptCodeColors(container.ownerDocument);
            await drawAll(container);
        }

        /** Draws every diagram in `container` again with the current theme colours. Call it after a theme change. */
        async function rerenderDiagrams(container) {
            adaptCodeColors(container.ownerDocument);
            await drawAll(container);
        }

        /**
         * Renders `source` into a detached element with every diagram drawn in the light palette, for export.
         * @param {string} source Markdown text
         * @param {Document} doc
         * @returns {Promise<HTMLElement>}
         */
        async function renderForExport(source, doc) {
            const host = doc.createElement('div');
            host.className = 'markdown-body';
            host.innerHTML = render(source).html;
            await drawAll(host, true);
            return host;
        }

        return { render, enhance, rerenderDiagrams, renderForExport };
    }

    return { createRichRenderer, adaptCodeColors, diagramTheme };
});
