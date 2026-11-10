/* Print sources for the formats that can be printed (see printUi.js for what a source is): Word pages, documents
 * (RTF, OpenDocument, EPUB, EML), images, spreadsheets and the plain text and code preview. PDF and Markdown give
 * their source through their own registry entry (`print`), because they hold what is needed.
 * Everything is built from what the viewer shows, so a print copy never differs from the page.
 * Classic script (window.UVPrintProviders). Needs UVPrintCore, UVPrintUi, UVFallback, UVCells and UVI18n. */
(function (root) {
    'use strict';

    const Core = root.UVPrintCore;
    const Ui = root.UVPrintUi;
    const $ = (id) => document.getElementById(id);
    const TEXT_LINES_PER_BLOCK = 60;
    const MAX_IMAGE_SIDE = 4096;

    // ---- Word pages ----------------------------------------------------------------------

    /** Each page the Word viewer drew becomes a print page, with the styles the renderer wrote beside them. */
    function docx() {
        const container = $('docx-container');
        const sections = container ? Array.from(container.querySelectorAll('section.docx')) : [];
        if (!sections.length) throw new Ui.PrintError('empty', 'No pages');
        const css = Array.from(container.querySelectorAll('style')).map((style) => style.textContent).join('\n');
        return {
            kind: 'pages',
            css,
            pages: sections.slice(0, Core.LIMITS.maxPages + 1).map((section) => {
                const el = Ui.makeInert(section.cloneNode(true));
                const width = parseFloat(section.style.width) || section.offsetWidth;
                const height = parseFloat(section.style.minHeight) || parseFloat(section.style.height) || section.offsetHeight;
                return { el, fit: true, orientation: width > height * 1.05 ? 'landscape' : 'portrait' };
            }),
        };
    }

    // ---- documents (RTF, OpenDocument, EPUB, EML) ------------------------------------------

    function documents() {
        const body = $('doc-body');
        if (!body || !body.childNodes.length) throw new Ui.PrintError('empty', 'No content');
        const host = document.createElement('div');
        host.className = 'uv-print-doc';
        Array.from(body.childNodes).forEach((node) => host.appendChild(Ui.makeInert(node.cloneNode(true))));
        return { kind: 'flow', root: host };
    }

    // ---- images --------------------------------------------------------------------------

    /** A URL the page may draw from: data and blob URLs as they are, anything else (a streamed file) read into a blob first. */
    async function drawableUrl(src, created) {
        if (/^(?:data|blob):/i.test(src)) return src;
        const response = await fetch(src);
        if (!response.ok) throw new Error('The image could not be read.');
        const url = URL.createObjectURL(await response.blob());
        created.push(url);
        return url;
    }

    async function canvasUrl(canvas, created) {
        const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(canvas.width, canvas.height));
        const copy = document.createElement('canvas');
        copy.width = Math.max(1, Math.round(canvas.width * scale));
        copy.height = Math.max(1, Math.round(canvas.height * scale));
        copy.getContext('2d').drawImage(canvas, 0, 0, copy.width, copy.height);
        const blob = await new Promise((resolve) => copy.toBlob(resolve, 'image/png'));
        copy.width = 0;
        copy.height = 0;
        if (!blob) throw new Error('The browser cannot draw an image this large.');
        const url = URL.createObjectURL(blob);
        created.push(url);
        return url;
    }

    /** The picture on screen, one page, scaled down to fit and never up past its own size; wide pictures print on a landscape page. */
    async function image() {
        const created = [];
        const preview = $('image-preview');
        const stageCanvas = document.querySelector('#img-stage canvas');
        let url = null;
        try {
            if (preview && !preview.classList.contains('hidden') && preview.getAttribute('src')) url = await drawableUrl(preview.getAttribute('src'), created);
            else if (stageCanvas) url = await canvasUrl(stageCanvas, created);
            if (!url) throw new Ui.PrintError('empty', 'No image');
            const picture = new Image();
            picture.src = url;
            await picture.decode();
            const landscape = picture.naturalWidth > picture.naturalHeight * 1.15;
            const orientation = landscape ? 'landscape' : 'portrait';
            const size = Core.contentSize(orientation);
            const figure = document.createElement('figure');
            figure.className = 'uv-print-figure';
            figure.style.width = size.width + 'px';
            figure.style.height = size.height + 'px';
            const scale = Math.min(1, size.width / picture.naturalWidth, size.height / picture.naturalHeight);
            picture.style.width = Math.round(picture.naturalWidth * scale) + 'px';
            picture.style.height = Math.round(picture.naturalHeight * scale) + 'px';
            picture.alt = '';
            figure.appendChild(picture);
            return { kind: 'pages', pages: [{ el: figure, orientation, fit: false }], cleanup: () => created.forEach((u) => URL.revokeObjectURL(u)) };
        } catch (error) {
            created.forEach((u) => URL.revokeObjectURL(u));
            throw error;
        }
    }

    // ---- spreadsheet ---------------------------------------------------------------------

    const NUMBER = /^[-+(]?[$€£৳]?\s?[\d.,]+%?\)?$/;

    /**
     * The sheet on screen (in its current sort and filter) as a table with column letters and row numbers.
     * @param {{ name: string, rows: Array<{ number: number, cells: string[] }>, columns: number, truncated: boolean }} data
     */
    function sheet(data, t) {
        const host = document.createElement('div');
        const title = document.createElement('p');
        title.className = 'uv-print-title';
        title.textContent = data.name;
        const table = document.createElement('table');
        table.className = 'uv-print-sheet';
        const head = table.createTHead().insertRow();
        const corner = document.createElement('th');
        head.appendChild(corner);
        for (let c = 0; c < data.columns; c++) {
            const th = document.createElement('th');
            th.textContent = root.UVCells.getColLetter(c);
            head.appendChild(th);
        }
        const body = table.createTBody();
        data.rows.forEach((row) => {
            const tr = body.insertRow();
            const number = document.createElement('th');
            number.textContent = String(row.number);
            tr.appendChild(number);
            row.cells.forEach((text) => {
                const td = tr.insertCell();
                td.textContent = text;
                if (NUMBER.test(text)) td.className = 'uv-num';
            });
        });
        host.append(title, table);
        if (data.truncated) {
            const note = document.createElement('p');
            note.className = 'uv-print-title';
            note.textContent = t('The rest of this sheet is not printed.');
            host.appendChild(note);
        }
        return { kind: 'flow', root: host, orientation: data.columns > 8 ? 'landscape' : 'portrait' };
    }

    // ---- plain text and code ---------------------------------------------------------------

    /** The text of the file in blocks of a few dozen lines, so a long file is many small blocks and never one huge one. */
    function text(ctx) {
        const bytes = ctx.fileData.bytes;
        if (!bytes || !bytes.byteLength) throw new Ui.PrintError('empty', 'No text');
        let content = root.UVFallback.decodeText(bytes, 0, bytes.length);
        if (ctx.fileData.ext === 'json') content = root.UVFallback.prettyJson(content);
        let truncated = false;
        if (content.length > Core.LIMITS.maxTextChars) { content = content.slice(0, Core.LIMITS.maxTextChars); truncated = true; }
        const host = document.createElement('div');
        const lines = content.split(/\r\n|\r|\n/);
        for (let i = 0; i < lines.length; i += TEXT_LINES_PER_BLOCK) {
            const pre = document.createElement('pre');
            pre.className = 'uv-print-text';
            pre.textContent = lines.slice(i, i + TEXT_LINES_PER_BLOCK).join('\n');
            host.appendChild(pre);
        }
        if (truncated) {
            const note = document.createElement('p');
            note.className = 'uv-print-title';
            note.textContent = ctx.t('The rest of this file is not printed.');
            host.appendChild(note);
        }
        return { kind: 'flow', root: host };
    }

    const BY_ENTRY = { docx, documents, image, tiff: image, psd: image, icns: image, code: text };

    /** The print source for the viewer that drew the file, or null when that viewer has nothing to print. */
    function forEntry(entry, ctx) {
        if (!entry) return null;
        if (typeof entry.print === 'function') return () => entry.print(ctx);
        if (typeof entry.printData === 'function') {
            return async () => {
                const data = await entry.printData(ctx, Core.LIMITS);
                if (!data || !data.rows.length) throw new Ui.PrintError('empty', 'No rows');
                return sheet(data, ctx.t);
            };
        }
        return BY_ENTRY[entry.id] ? () => BY_ENTRY[entry.id](ctx) : null;
    }

    root.UVPrintProviders = { forEntry, text, sheet, docx, documents, image };
})(window);
