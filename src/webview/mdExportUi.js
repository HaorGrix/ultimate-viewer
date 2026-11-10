/* The Export menu and the Slides button for Markdown pages: keyboard-operable menu, progress status, and the three
 * export pipelines (HTML, PDF, Word). Results go to the extension host as an `exportFile` message, because a webview
 * cannot download files; the host shows a Save dialog and answers `exportSaved` or `exportCancelled`.
 * Classic script (window.UVMdExportUi). Needs UVMdExport, UVMdPdf, UVMarkdownToc, UVMdSlides, UVI18n, UVSkew and DOMPurify. */
(function (root) {
    'use strict';

    const MAX_PNG_SIDE = 4096;
    const scriptUrl = document.currentScript ? document.currentScript.src : '';
    const libUrl = (name) => scriptUrl.replace(/[^/]*$/, '') + 'libs/' + name;

    let writer = null;
    let writerLoading = null;
    /**
     * Loads the vendored Word writer the first time it is needed and returns its API.
     * The writer's build declares the global `docx`, which docx-preview (the Word viewer) also uses. The script's
     * load event fires in the same task that runs it, so the previous global is put back before anything else runs.
     */
    function loadDocx() {
        if (writer) return Promise.resolve(writer);
        if (!writerLoading) {
            writerLoading = new Promise((resolve, reject) => {
                const previous = root.docx;
                const script = document.createElement('script');
                script.src = libUrl('docx.iife.js');
                script.onload = () => {
                    const loaded = root.docx;
                    root.docx = previous;
                    if (loaded && loaded.Packer && loaded.Document) { writer = loaded; resolve(loaded); } else { writerLoading = null; reject(new Error('The Word writer did not load.')); }
                };
                script.onerror = () => { root.docx = previous; writerLoading = null; reject(new Error('The Word writer could not be loaded.')); };
                document.head.appendChild(script);
            });
        }
        return writerLoading;
    }

    /** Draws an SVG to a PNG with a canvas. Resolves null when the browser cannot decode it. */
    function rasterize(svg) {
        const normalized = root.UVMdExport.normalizeSvg(svg);
        const size = root.UVMdExport.svgDimensions(normalized);
        const scale = Math.min(2, MAX_PNG_SIDE / Math.max(size.width, size.height));
        return new Promise((resolve) => {
            const image = new Image();
            image.onload = () => {
                const canvas = document.createElement('canvas');
                canvas.width = Math.max(1, Math.round(size.width * scale));
                canvas.height = Math.max(1, Math.round(size.height * scale));
                const context = canvas.getContext('2d');
                context.fillStyle = '#ffffff';
                context.fillRect(0, 0, canvas.width, canvas.height);
                context.drawImage(image, 0, 0, canvas.width, canvas.height);
                canvas.toBlob((blob) => {
                    if (!blob) { resolve(null); return; }
                    blob.arrayBuffer().then((buffer) => resolve({ data: new Uint8Array(buffer), width: size.width, height: size.height }), () => resolve(null));
                }, 'image/png');
            };
            image.onerror = () => resolve(null);
            image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(normalized);
        });
    }

    /**
     * Wires the Export menu and the Slides button.
     * @param {{
     *   exportButton: HTMLButtonElement, slidesButton: HTMLButtonElement,
     *   getName: () => string, getSource: () => string,
     *   rich: { render: Function, enhance: Function, renderForExport: Function } | null,
     *   post: (message: object, transfer?: Transferable[]) => void, language?: () => string
     * }} ctx
     * @returns {{ flowLayout: () => Promise<object> }} the document as a print layout, for Print
     */
    function init(ctx) {
        const t = (key, vars) => root.UVI18n.t(key, vars);
        const button = ctx.exportButton;
        let busy = false;
        let cancelRequested = false;

        // ---- status and progress ----
        const status = document.createElement('div');
        status.className = 'uv-export-status hidden';
        status.setAttribute('role', 'status');
        status.setAttribute('aria-live', 'polite');
        const statusText = document.createElement('span');
        const meter = document.createElement('progress');
        meter.max = 100;
        meter.setAttribute('aria-label', t('Export progress'));
        const cancelButton = document.createElement('button');
        cancelButton.type = 'button';
        cancelButton.className = 'uv-export-cancel';
        cancelButton.textContent = t('Cancel');
        cancelButton.hidden = true;
        cancelButton.addEventListener('click', () => { cancelRequested = true; cancelButton.hidden = true; });
        status.append(statusText, meter, cancelButton);
        button.parentElement.appendChild(status);
        let hideTimer = 0;

        const SCRIPTS = ['UVMdExport', 'UVMdPdf', 'UVMarkdownToc', 'UVMdSlides', 'UVContentFont'];
        let action = null;

        /** `extra` is an optional element (a Reload button) shown after the text. */
        function say(message, fraction, keepMs, extra) {
            clearTimeout(hideTimer);
            status.classList.remove('hidden');
            statusText.textContent = message;
            if (action) action.remove();
            action = extra || null;
            if (action) status.insertBefore(action, meter);
            if (typeof fraction === 'number') { meter.hidden = false; meter.value = Math.round(fraction * 100); } else { meter.hidden = true; }
            if (keepMs) hideTimer = setTimeout(() => status.classList.add('hidden'), keepMs);
        }

        // ---- menu ----
        const menu = document.createElement('div');
        menu.className = 'uv-menu hidden';
        menu.setAttribute('role', 'menu');
        menu.setAttribute('aria-label', t('Export'));
        const ITEMS = [
            { id: 'html', label: t('HTML page (.html)') },
            { id: 'pdf', label: t('PDF document (.pdf)') },
            { id: 'docx', label: t('Word document (.docx)') },
        ];
        const items = ITEMS.map((item) => {
            const el = document.createElement('button');
            el.type = 'button';
            el.className = 'uv-menu-item';
            el.setAttribute('role', 'menuitem');
            el.tabIndex = -1;
            el.textContent = item.label;
            el.addEventListener('click', () => { closeMenu(true); void run(item.id); });
            menu.appendChild(el);
            return el;
        });
        button.parentElement.appendChild(menu);
        button.setAttribute('aria-haspopup', 'menu');
        button.setAttribute('aria-expanded', 'false');

        function openMenu() {
            const box = button.getBoundingClientRect();
            menu.style.top = Math.round(box.bottom + 2) + 'px';
            menu.style.left = Math.max(4, Math.round(Math.min(box.left, window.innerWidth - 240))) + 'px';
            menu.classList.remove('hidden');
            button.setAttribute('aria-expanded', 'true');
            items[0].focus();
        }
        function closeMenu(restoreFocus) {
            if (menu.classList.contains('hidden')) return;
            menu.classList.add('hidden');
            button.setAttribute('aria-expanded', 'false');
            if (restoreFocus) button.focus();
        }
        button.addEventListener('click', () => (menu.classList.contains('hidden') ? openMenu() : closeMenu(true)));
        button.addEventListener('keydown', (event) => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); openMenu(); }
        });
        menu.addEventListener('keydown', (event) => {
            const at = items.indexOf(document.activeElement);
            const move = (to) => { event.preventDefault(); items[(to + items.length) % items.length].focus(); };
            if (event.key === 'ArrowDown') move(at + 1);
            else if (event.key === 'ArrowUp') move(at - 1);
            else if (event.key === 'Home') move(0);
            else if (event.key === 'End') move(items.length - 1);
            else if (event.key === 'Escape') { event.preventDefault(); closeMenu(true); }
            else if (event.key === 'Tab') closeMenu(false);
        });
        document.addEventListener('mousedown', (event) => {
            if (!menu.classList.contains('hidden') && !menu.contains(event.target) && event.target !== button) closeMenu(false);
        });

        // ---- the rendered content ----
        /** The document rendered again from its current text (saved or not), with diagrams drawn in a light palette for a white page. */
        async function content() {
            if (ctx.rich) return ctx.rich.renderForExport(ctx.getSource(), document);
            const host = document.createElement('div');
            host.textContent = ctx.getSource();
            return host;
        }

        function deliver(format, bytes) {
            const name = root.UVMdExport.safeFileName(ctx.getName(), format);
            const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
            ctx.post({ type: 'exportFile', name, format, data: buffer }, [buffer]);
            say(t('Choose where to save {name}', { name }), undefined, 15000);
        }

        async function exportHtml() {
            say(t('Building the HTML page...'), 0.2);
            const clone = await content();
            const meta = metaFor();
            const fontFace = root.UVContentFont.needsBundledFont(clone.textContent || '') ? await root.UVContentFont.embeddedFontFace(root) : '';
            const html = root.UVMdExport.buildHtmlDocument(clone, {
                purifier: root.DOMPurify, title: meta.title, author: meta.author, lang: ctx.language ? ctx.language() : 'en', fontFace,
            });
            deliver('html', new TextEncoder().encode(html));
        }

        async function exportDocx() {
            say(t('Reading the document...'), 0.05);
            const [clone, docx] = await Promise.all([content(), loadDocx()]);
            const progress = (from, span) => (fraction) => say(t('Building the Word document...'), from + span * fraction);
            const meta = metaFor();
            const model = await root.UVMdExport.htmlToModel(clone, { onProgress: progress(0.05, 0.35) });
            const bytes = await root.UVMdExport.buildDocx(docx, model, {
                title: meta.title, author: meta.author, rasterize, onProgress: progress(0.4, 0.55),
            });
            deliver('docx', bytes);
        }

        /** Title and author for the output files: front matter when it has them, otherwise the file name. */
        function metaFor() {
            const front = root.UVMarkdownToc.parseFrontMatter(ctx.getSource());
            return root.UVMdPdf.documentMeta(front.data, ctx.getName().replace(/\.(md|markdown)$/i, ''));
        }

        /**
         * The rendered document as a print layout (see printUi.js): sanitised again, headings kept with what follows,
         * always white paper. Print draws it page by page. PDF export uses the same sanitised copy but plans its own page breaks (mdPdf.js).
         */
        async function flowLayout(keepHeadings = true) {
            const clone = await content();
            const page = document.createElement('div');
            page.innerHTML = root.UVMdExport.sanitizeExport(root.DOMPurify, clone.innerHTML);
            page.querySelectorAll('.uv-frontmatter, .uv-toc').forEach((el) => el.remove());
            root.UVMdExport.fixAnchorLinks(page, 'user-content-');
            if (keepHeadings) root.UVMdExport.keepHeadingsWithNext(page);
            return {
                kind: 'flow',
                root: page,
                scopeClass: 'uv-export uv-pdf-root',
                css: root.UVMdExport.exportCss('.uv-pdf-root', true) + '\n.uv-print-inner.uv-pdf-root{padding:0;margin:0;max-width:none;}',
            };
        }

        async function exportPdf() {
            say(t('Preparing the PDF...'), 0.05);
            const page = (await flowLayout(false)).root;
            const meta = metaFor();
            const bytes = await root.UVMdPdf.composePdf({
                win: window,
                content: page,
                css: root.UVMdExport.exportCss('.uv-pdf-root', true),
                paper: root.UVMdPdf.paperForLanguage(ctx.language ? ctx.language() : navigator.language),
                title: meta.title,
                author: meta.author,
                isCancelled: () => cancelRequested,
                makeError: (code, message) => new root.UVMdExport.ExportError(code, message),
                onProgress: (state) => {
                    if (state.phase === 'layout') { say(t('Laying out the pages...'), 0.1); return; }
                    say(t('Page {page} of {pages}', { page: state.page, pages: state.pages }), 0.15 + 0.85 * ((state.page - 1) / state.pages));
                },
            });
            deliver('pdf', bytes);
        }

        const RUNNERS = { html: exportHtml, pdf: exportPdf, docx: exportDocx };

        async function run(format) {
            if (busy) { say(t('An export is already running.'), undefined, 4000); return; }
            busy = true;
            cancelRequested = false;
            cancelButton.hidden = format !== 'pdf';
            button.setAttribute('aria-busy', 'true');
            try {
                root.UVSkew.need(root, SCRIPTS);
                await RUNNERS[format]();
            } catch (error) {
                if (root.UVSkew.isSkew(error)) { say(t(root.UVSkew.MESSAGE), undefined, 60000, root.UVSkew.reloadButton(document, ctx.post)); return; }
                const known = error instanceof root.UVMdExport.ExportError;
                if (known && error.code === 'cancelled') { say(t('Export cancelled.'), undefined, 4000); return; }
                const messages = {
                    'too-large': t('This document is too large to export. Split it and try again.'),
                    'too-many-pages': t('This document needs more than {max} pages, the limit for PDF export. Export it as HTML or Word instead.', { max: root.UVMdPdf.LIMITS.maxPages }),
                    'too-big': t('The PDF would be larger than {max} MB, the limit for PDF export. Export it as HTML or Word instead.', { max: Math.round(root.UVMdPdf.LIMITS.maxOutputBytes / 1048576) }),
                    'images-too-large': t('The images in this document are too large to export.'),
                };
                const text = known && messages[error.code] ? messages[error.code] : t('Export failed.') + ' ' + String((error && error.message) || error);
                say(text, undefined, 20000);
                if (!known) ctx.post({ type: 'error', message: 'Export failed: ' + String((error && error.message) || error) });
            } finally {
                busy = false;
                cancelButton.hidden = true;
                button.removeAttribute('aria-busy');
            }
        }

        window.addEventListener('message', (event) => {
            const message = event.data;
            if (!message || typeof message !== 'object') return;
            if (message.type === 'exportSaved') say(t('Saved {name}', { name: String(message.name || '') }), undefined, 8000);
            else if (message.type === 'exportCancelled') say(t('Export cancelled.'), undefined, 4000);
        });

        // ---- slides ----
        const slides = ctx.slidesButton;
        slides.setAttribute('aria-haspopup', 'dialog');
        function syncSlides() { slides.classList.toggle('hidden', button.classList.contains('hidden')); }
        syncSlides();
        new MutationObserver(syncSlides).observe(button, { attributes: true, attributeFilter: ['class'] });
        slides.addEventListener('click', () => {
            if (!ctx.rich) { say(t('Slides need the rich Markdown renderer.'), undefined, 5000); return; }
            try {
                root.UVSkew.need(root, SCRIPTS);
            } catch {
                say(t(root.UVSkew.MESSAGE), undefined, 60000, root.UVSkew.reloadButton(document, ctx.post));
                return;
            }
            const front = root.UVMarkdownToc.parseFrontMatter(ctx.getSource());
            const split = root.UVMdSlides.splitSlides(front.body);
            if (!split.slides.length) { say(t('There is nothing to show as slides.'), undefined, 5000); return; }
            root.UVMdSlides.openSlideshow(document, {
                slides: split.slides.map((slide) => ({ html: ctx.rich.render(slide.source).html })),
                truncated: split.truncated,
                t,
                enhance: (el) => ctx.rich.enhance(el),
            });
        });

        return { flowLayout };
    }

    root.UVMdExportUi = { init, loadDocx, rasterize };
})(window);
