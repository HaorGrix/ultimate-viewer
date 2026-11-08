/* Printing in the page: draws a print layout page by page, builds the PDF, hands it to the extension host and tells the
 * person what happened.
 *
 * A webview cannot open the system print dialog (window.print() is blocked in the editor's sandboxed frame, see
 * documentation/Architecture.md, "Printing"), so Print makes a print-ready PDF here and the host opens it in the
 * operating system's PDF app, where the native dialog is available. In the browser build the host offers a Save dialog.
 *
 * A viewer's print source resolves to one of:
 *   { kind: 'pdf', bytes }                           the PDF itself (original or annotated bytes)
 *   { kind: 'flow', root, css?, scopeClass?, orientation?, notice? }
 *       content that flows over pages: `root` is a detached element whose children are the blocks
 *   { kind: 'pages', pages: [{ el, orientation?, fit? }], css?, cleanup? }
 *       ready-made pages (Word pages, an image): `fit` scales the element down to the page, otherwise it is placed at the margin; `cleanup` frees what the pages used
 *
 * Classic script (window.UVPrintUi). Needs UVPrintCore, UVI18n and html2pdf. */
(function (root) {
    'use strict';

    const Core = root.UVPrintCore;
    const doc = document;

    class PrintError extends Error {
        /** @param {string} code  'empty' | 'too-large' */
        constructor(code, message) {
            super(message);
            this.code = code;
        }
    }

    const pause = () => new Promise((resolve) => setTimeout(resolve, 0));

    // ---- keeping the print copy inert and light ----------------------------------------

    const DROP_TAGS = 'script,iframe,object,embed,form,link,meta,base,video,audio,source,track,input,button,textarea,select,foreignObject';
    const SAFE_SRC = /^(?:data:|blob:|#)/i;

    /**
     * Removes anything that could run code or fetch from a clone before it is drawn: scripts, frames, event attributes,
     * javascript links and every image that is not a data or blob URL. The viewers already show sanitised content; this
     * is the second wall, so a print copy never behaves differently from the page it came from.
     */
    function makeInert(element) {
        element.querySelectorAll(DROP_TAGS).forEach((el) => el.remove());
        [element, ...element.querySelectorAll('*')].forEach((el) => {
            Array.from(el.attributes).forEach((attr) => {
                const name = attr.name.toLowerCase();
                const value = attr.value;
                if (name.startsWith('on') || name === 'contenteditable' || name === 'srcdoc' || name === 'ping') el.removeAttribute(attr.name);
                else if ((name === 'href' || name === 'xlink:href' || name === 'action' || name === 'formaction') && /^\s*(?:javascript|vbscript|data:text\/html)/i.test(value)) el.removeAttribute(attr.name);
                else if ((name === 'src' || name === 'srcset' || name === 'poster') && !SAFE_SRC.test(value.trim())) el.removeAttribute(attr.name);
                else if (name === 'style' && /url\(\s*(?!['"]?(?:data:|blob:|#))|expression\(|@import|javascript:/i.test(value)) el.removeAttribute(attr.name);
            });
        });
        return element;
    }

    const COLOR_PROPERTIES = ['color', 'background-color', 'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color', 'outline-color', 'text-decoration-color'];

    /** html2canvas stops at the color() values Chromium computes for color-mix(): rewrite each as rgb(), or `fallback`. */
    function flattenColors(element, fallback) {
        const view = element.ownerDocument.defaultView;
        [element, ...element.querySelectorAll('*')].forEach((el) => {
            const computed = view.getComputedStyle(el);
            COLOR_PROPERTIES.forEach((property) => {
                const value = computed.getPropertyValue(property);
                if (!/color\(/i.test(value)) return;
                const converted = Core.srgbToRgb(value);
                el.style.setProperty(property, /color\(/i.test(converted) ? fallback : converted);
            });
        });
    }

    // ---- laying out ----------------------------------------------------------------------

    function styleElement(css) {
        const style = doc.createElement('style');
        style.textContent = Core.pageCss() + '\n' + (css || '');
        return style;
    }

    function offscreenHost(width) {
        const host = doc.createElement('div');
        host.className = 'uv-print-scope uv-print-measure';
        host.setAttribute('aria-hidden', 'true');
        host.style.cssText = 'position:fixed;left:-100000px;top:0;visibility:hidden;pointer-events:none;width:' + width + 'px;';
        return host;
    }

    function innerElement(layout, width) {
        const inner = doc.createElement('div');
        inner.className = ('uv-print-inner ' + (layout.scopeClass || '')).trim();
        inner.style.width = width + 'px';
        inner.style.display = 'flow-root';
        return inner;
    }

    /** The blocks of a flow: top-level elements, with each table row a block of its own so a long table can continue on the next page. */
    function collectItems(inner) {
        const items = [];
        Array.from(inner.children).forEach((el) => {
            if (el.tagName === 'TABLE' && el.tBodies.length) {
                const rows = Array.from(el.tBodies).flatMap((body) => Array.from(body.rows));
                if (rows.length) {
                    rows.forEach((row, index) => items.push({ el: row, table: el, first: index === 0 }));
                    return;
                }
            }
            items.push({ el });
        });
        return items;
    }

    /** Measures every block: its height from its top to the next block's top, so margins between blocks are counted once. */
    function measure(items, inner) {
        const view = doc.defaultView;
        const end = inner.getBoundingClientRect().bottom;
        const tops = items.map((item) => (item.first ? item.table : item.el).getBoundingClientRect().top);
        return items.map((item, index) => {
            const bottom = index + 1 < items.length ? tops[index + 1] : end;
            const block = { height: Math.max(0, bottom - tops[index]) };
            if (!item.table && /^H[1-6]$/.test(item.el.tagName)) block.keepWithNext = true;
            if (item.el.tagName === 'PRE') {
                const style = view.getComputedStyle(item.el);
                const line = parseFloat(style.lineHeight);
                if (line > 0) { block.snap = line; block.snapBase = parseFloat(style.paddingTop) + parseFloat(style.borderTopWidth); }
            }
            if (item.table) {
                block.firstRow = item.first;
                if (item.table.tHead) {
                    const firstBody = item.table.tBodies[0].rows[0];
                    const head = firstBody.getBoundingClientRect().top - item.table.getBoundingClientRect().top;
                    if (head > 0) block.repeatHeader = head;
                }
            }
            return block;
        });
    }

    function pageElement(orientation, css) {
        const size = Core.PAGE_PX[orientation];
        const page = doc.createElement('div');
        page.className = 'uv-print-page uv-print-scope';
        page.style.width = size.width + 'px';
        page.style.height = size.height + 'px';
        page.style.padding = Core.MARGIN_PX + 'px';
        page.appendChild(styleElement(css));
        return page;
    }

    /** The content of one page of a flow: clones of the blocks placed on it, with a table's header drawn again when its rows continue. */
    function fillFlowPage(page, layout, entries, items, blocks, orientation) {
        const size = Core.contentSize(orientation);
        const inner = innerElement(layout, size.width);
        let open = null;
        entries.forEach((entry, position) => {
            const item = items[entry.block];
            const block = blocks[entry.block];
            const sliced = entry.offset > 0 || entry.height < block.height - 0.5;
            let unit;
            if (item.table) {
                if (!open || open.table !== item.table) {
                    const shell = item.table.cloneNode(false);
                    Array.from(item.table.children).forEach((child) => {
                        if (child.tagName === 'COLGROUP' || child.tagName === 'CAPTION' && item.first) shell.appendChild(child.cloneNode(true));
                    });
                    if (item.table.tHead && (item.first || entry.header)) shell.appendChild(item.table.tHead.cloneNode(true));
                    const body = item.el.parentElement.cloneNode(false);
                    shell.appendChild(body);
                    open = { table: item.table, shell, body };
                    unit = shell;
                    if (position === 0) shell.style.marginTop = '0';
                }
                open.body.appendChild(item.el.cloneNode(true));
                if (!unit) return;
            } else {
                open = null;
                unit = item.el.cloneNode(true);
                if (position === 0) unit.style.marginTop = '0';
            }
            if (sliced && !item.table) {
                const viewport = doc.createElement('div');
                viewport.style.cssText = 'display:flow-root;overflow:hidden;height:' + entry.height + 'px;';
                const shifted = doc.createElement('div');
                shifted.style.marginTop = '-' + entry.offset + 'px';
                unit.style.marginTop = '0';
                shifted.appendChild(unit);
                viewport.appendChild(shifted);
                inner.appendChild(viewport);
            } else {
                inner.appendChild(unit);
            }
        });
        page.appendChild(inner);
    }

    /** Draws one page element to a JPEG. html2pdf draws it in its own overlay and removes the overlay afterwards. */
    async function pageToJpeg(page, orientation) {
        const canvas = await root.html2pdf().set({
            margin: 0,
            // html2canvas copies the whole document for every call; skipping the viewer's own panes keeps each page quick on a big document.
            html2canvas: { scale: Core.LIMITS.scale, useCORS: true, logging: false, backgroundColor: '#ffffff', ignoreElements: (el) => el.id === 'app-container' },
            jsPDF: { unit: 'mm', format: 'a4', orientation },
        }).from(page).toCanvas().get('canvas');
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', Core.LIMITS.jpegQuality));
        if (!blob) throw new Error('The browser could not draw a page.');
        const jpeg = new Uint8Array(await blob.arrayBuffer());
        const result = { jpeg, width: canvas.width, height: canvas.height, orientation };
        canvas.width = 0;
        canvas.height = 0;
        return result;
    }

    /**
     * Turns a print source into PDF bytes, one page at a time so memory stays bounded.
     * @param {object} layout  a 'flow' or 'pages' source (see the top of this file)
     * @param {{ title?: string, onProgress?: (done: number, total: number) => void }} [options]
     * @returns {Promise<{ bytes: Uint8Array, pages: number, truncated: boolean }>}
     */
    async function renderLayout(layout, options) {
        const onProgress = (options && options.onProgress) || (() => {});
        const pageImages = [];
        let truncated = false;

        if (layout.kind === 'pages') {
            let list = layout.pages;
            if (list.length > Core.LIMITS.maxPages) { list = list.slice(0, Core.LIMITS.maxPages); truncated = true; }
            for (let i = 0; i < list.length; i++) {
                onProgress(i, list.length);
                const orientation = list[i].orientation === 'landscape' ? 'landscape' : 'portrait';
                const page = pageElement(orientation, layout.css);
                const size = Core.PAGE_PX[orientation];
                const content = Core.contentSize(orientation);
                const holder = doc.createElement('div');
                holder.style.cssText = 'position:absolute;left:0;top:0;transform-origin:0 0;';
                holder.appendChild(list[i].el);
                // Mounted off screen first: the natural size is measured and theme colours are made drawable only on a live element.
                const measureHost = offscreenHost(size.width);
                measureHost.append(styleElement(layout.css), holder);
                doc.body.appendChild(measureHost);
                try {
                    const natural = { width: list[i].el.offsetWidth || size.width, height: list[i].el.offsetHeight || size.height };
                    flattenColors(holder, '#1f2328');
                    if (list[i].fit) {
                        const scale = Math.min(2, size.width / natural.width, size.height / natural.height);
                        holder.style.transform = 'scale(' + scale + ')';
                        holder.style.left = Math.max(0, (size.width - natural.width * scale) / 2) + 'px';
                        page.style.padding = '0';
                    } else {
                        holder.style.left = Core.MARGIN_PX + 'px';
                        holder.style.top = Core.MARGIN_PX + 'px';
                        holder.style.width = content.width + 'px';
                        holder.style.height = content.height + 'px';
                    }
                } finally {
                    holder.remove();
                    measureHost.remove();
                }
                page.appendChild(holder);
                pageImages.push(await pageToJpeg(page, orientation));
                await pause();
            }
        } else {
            const orientation = layout.orientation === 'landscape' ? 'landscape' : 'portrait';
            const size = Core.contentSize(orientation);
            const host = offscreenHost(size.width);
            const inner = innerElement(layout, size.width);
            Array.from(layout.root.childNodes).forEach((node) => inner.appendChild(node));
            host.append(styleElement(layout.css), inner);
            doc.body.appendChild(host);
            let items;
            let blocks;
            let split;
            try {
                flattenColors(inner, '#1f2328');
                items = collectItems(inner);
                if (!items.length) throw new PrintError('empty', 'There is nothing to print.');
                blocks = measure(items, inner);
                split = Core.paginate(blocks, size.height);
                truncated = split.truncated;
                const total = split.pages.length;
                for (let i = 0; i < total; i++) {
                    onProgress(i, total);
                    const page = pageElement(orientation, layout.css);
                    fillFlowPage(page, layout, split.pages[i], items, blocks, orientation);
                    pageImages.push(await pageToJpeg(page, orientation));
                    await pause();
                }
            } finally {
                host.remove();
            }
        }
        if (!pageImages.length) throw new PrintError('empty', 'There is nothing to print.');
        onProgress(pageImages.length, pageImages.length);
        return { bytes: Core.buildPdf(pageImages, { title: options && options.title }), pages: pageImages.length, truncated };
    }

    // ---- the Print control -------------------------------------------------------------------

    /**
     * Wires the Print button, the Ctrl+P / Cmd+P shortcut and the host's print request.
     * @param {{
     *   button: HTMLButtonElement, getName: () => string,
     *   source: () => (null | (() => Promise<object|null>)),
     *   post: (message: object, transfer?: Transferable[]) => void
     * }} options
     */
    function create(options) {
        const t = (key, vars) => root.UVI18n.t(key, vars);
        const button = options.button;
        let busy = false;

        const status = doc.createElement('div');
        status.className = 'uv-print-status hidden';
        status.setAttribute('role', 'status');
        status.setAttribute('aria-live', 'polite');
        const statusText = doc.createElement('span');
        const meter = doc.createElement('progress');
        meter.max = 100;
        meter.setAttribute('aria-label', t('Print progress'));
        status.append(statusText, meter);
        doc.body.appendChild(status);
        let hideTimer = 0;

        function say(message, fraction, keepMs) {
            clearTimeout(hideTimer);
            status.classList.remove('hidden');
            statusText.textContent = message;
            if (typeof fraction === 'number') { meter.hidden = false; meter.value = Math.round(fraction * 100); } else { meter.hidden = true; }
            if (keepMs) hideTimer = setTimeout(() => status.classList.add('hidden'), keepMs);
        }

        /** Said after the host answers, so a cut print copy is still announced. */
        let note = '';

        function deliver(bytes) {
            const name = Core.printFileName(options.getName());
            const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
            options.post({ type: 'printFile', name, data: buffer }, [buffer]);
            say(t('Opening {name}...', { name }), undefined, 20000);
        }

        const MESSAGES = () => ({
            empty: t('There is nothing to print here.'),
            'too-large': t('This file is too large to print.'),
        });

        async function run() {
            if (busy) { say(t('A print job is already running.'), undefined, 4000); return; }
            const resolve = options.source();
            if (!resolve) { say(t('This kind of file cannot be printed.'), undefined, 5000); return; }
            busy = true;
            note = '';
            let cleanup = null;
            button.setAttribute('aria-busy', 'true');
            try {
                say(t('Preparing the print copy...'), 0.02);
                const source = await resolve();
                if (!source) throw new PrintError('empty', 'Nothing to print.');
                cleanup = source.cleanup || null;
                if (source.kind === 'pdf') {
                    if (!Core.looksLikePdf(source.bytes)) throw new Error('The file is not a readable PDF.');
                    deliver(source.bytes);
                    return;
                }
                const result = await renderLayout(source, {
                    title: options.getName(),
                    onProgress: (done, total) => say(t('Drawing page {page} of {total}...', { page: Math.min(done + 1, total), total }), (done + 0.5) / Math.max(1, total)),
                });
                if (result.truncated) note = ' ' + t('Printing stopped after {count} pages.', { count: result.pages });
                deliver(result.bytes);
            } catch (error) {
                const known = error instanceof PrintError;
                const text = known && MESSAGES()[error.code] ? MESSAGES()[error.code] : t('Print failed.') + ' ' + String((error && error.message) || error);
                say(text, undefined, 20000);
                if (!known) options.post({ type: 'error', message: 'Print failed: ' + String((error && error.message) || error) });
            } finally {
                busy = false;
                if (cleanup) cleanup();
                button.removeAttribute('aria-busy');
            }
        }

        button.addEventListener('click', () => { void run(); });
        // Ctrl+P / Cmd+P while the viewer has focus. The editor also binds the keys to a command (package.json), so this
        // covers the browser build and a webview that receives the key first.
        doc.addEventListener('keydown', (event) => {
            if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && String(event.key).toLowerCase() === 'p') {
                event.preventDefault();
                void run();
            }
        });
        root.addEventListener('message', (event) => {
            const message = event.data;
            if (!message || typeof message !== 'object') return;
            switch (message.type) {
                case 'print': void run(); break;
                case 'printOpened': say(t('Opened {name} in your PDF app. Print it from there.', { name: String(message.name || '') }) + note, undefined, 10000); break;
                case 'printSaved': say(t('Saved {name}. Open it to print.', { name: String(message.name || '') }) + note, undefined, 10000); break;
                case 'printCancelled': say(t('Print cancelled.'), undefined, 4000); break;
                case 'printFailed': say(t('Print failed.') + ' ' + String(message.message || ''), undefined, 15000); break;
                default: break;
            }
        });

        return { run, say };
    }

    root.UVPrintUi = { create, renderLayout, makeInert, flattenColors, PrintError };
})(window);
