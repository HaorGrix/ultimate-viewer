/* Markdown viewer and editor: preview (plain or rich), source editing with a toolbar, PDF export and save.
 * Rendering itself lives in md.js and mdRich.js; this file wires it to the page and registers it with UVRegistry.
 * Loaded as a classic script (window.UVMarkdownView). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('./textHistory.js'));
    } else {
        root.UVMarkdownView = factory(root.UVTextHistory);
        if (root.UVRegistry) root.UVMarkdownView.registerWith(root.UVRegistry, () => root);
    }
})(typeof self !== 'undefined' ? self : this, function (TextHistory) {
    'use strict';

    /** Text sizes a table that does not fit is tried at, as a share of its fluid size, first with whole words and then with long words broken. */
    const DENSE_SCALES = [1, 0.92, 0.85, 0.78, 0.72];
    const CRUSH_SCALES = [0.85, 0.8, 0.75];

    const TOOLBAR_FORMATS = {
        'md-tb-bold': ['**', '**'], 'md-tb-italic': ['*', '*'], 'md-tb-strike': ['~~', '~~'], 'md-tb-code': ['`', '`'],
        'md-tb-h1': ['# ', ''], 'md-tb-h2': ['## ', ''], 'md-tb-h3': ['### ', ''], 'md-tb-link': ['[', '](url)'],
        'md-tb-quote': ['> ', ''], 'md-tb-list-bullet': ['- ', ''], 'md-tb-list-num': ['1. ', ''],
        'md-tb-table': ['\n| Column 1 | Column 2 |\n| -------- | -------- |\n| Cell 1   | Cell 2   |\n', ''],
    };

    /** Builds the Markdown viewer bound to the shared viewer context (see registry.js). `win` is the page's global object. */
    function createMarkdownView(ctx, win) {
        const { fileData } = ctx;
        const doc = win.document;
        const $ = (id) => doc.getElementById(id);
        const history = TextHistory.createTextHistory();
        let editing = false;
        let rawText = '';
        let containerEl = null;
        let toc = null;
        let tableWatch = null;
        let bound = false;

        // The rich renderer needs libraries that only Markdown pages load (see html.ts); other pages use the plain one.
        const rich = typeof win.hljs !== 'undefined' && typeof win.katex !== 'undefined' && typeof win.mermaid !== 'undefined' && win.UVMarkdownRich
            ? win.UVMarkdown.createRichRenderer(
                { marked: win.marked, DOMPurify: win.DOMPurify, hljs: win.hljs, katex: win.katex, mermaid: win.mermaid },
                { openLink: (url) => ctx.postMessage({ type: 'openLink', url }) })
            : null;
        const renderPlain = win.UVMarkdown.createRenderer(win.marked, win.DOMPurify);

        /**
         * Makes every table fit the window, so none needs a scrollbar. A table that does not fit at its normal size is
         * marked dense: its text and padding shrink with the width of the page and its cells wrap anywhere. It is
         * measured again whenever the page changes size, so a wider window gives the table its normal size back.
         */
        function watchTables(container) {
            stopTableWatch();
            let frame = 0;
            const overflows = (table) => table.scrollWidth > table.clientWidth + 1;
            /**
             * For each column of a plain table: the longest word and a typical word (both in px, with every word on one line)
             * and the amount of text. Null for a table with merged cells.
             */
            const measureColumns = (table) => {
                const rows = Array.from(table.rows);
                const count = rows.length ? rows[0].cells.length : 0;
                if (!count || table.querySelector('[colspan], [rowspan]') || rows.some((row) => row.cells.length !== count)) return null;
                const words = Array.from({ length: count }, () => []);
                const text = new Array(count).fill(1);
                table.style.whiteSpace = 'nowrap';
                for (const row of rows) {
                    Array.from(row.cells).forEach((cell, index) => {
                        text[index] += cell.textContent.trim().length;
                        const walker = doc.createTreeWalker(cell, win.NodeFilter.SHOW_TEXT);
                        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
                            // Text inside inline code or bold has its own side padding, which a word's own box does not include.
                            const owner = getComputedStyle(node.parentElement);
                            const inset = node.parentElement === cell ? 0 : parseFloat(owner.paddingLeft) + parseFloat(owner.paddingRight);
                            for (const word of node.data.matchAll(/[^\s-]+-?/g)) {
                                const range = doc.createRange();
                                range.setStart(node, word.index);
                                range.setEnd(node, word.index + word[0].length);
                                words[index].push(range.getBoundingClientRect().width + inset);
                            }
                        }
                    });
                }
                table.style.whiteSpace = '';
                const sorted = words.map((list) => list.sort((p, q) => p - q));
                return {
                    longest: sorted.map((list) => list[list.length - 1] || 0),
                    typical: sorted.map((list) => list[Math.floor(0.85 * (list.length - 1))] || 0),
                    text,
                };
            };
            /**
             * Chooses the text size and the column widths. Each column gets at least its longest word and the rest of the
             * width is shared by the amount of text. If whole words cannot fit even at the smallest size, the columns that
             * gain most from it are allowed to break their rare long words, but stay as wide as their typical words, so only
             * those long words wrap inside themselves.
             */
            const planColumns = (table, measured, fontPx, available) => {
                const first = getComputedStyle(table.rows[0].cells[0]);
                const pad = parseFloat(first.paddingLeft) + parseFloat(first.paddingRight) + 1;
                const count = measured.longest.length;
                const share = measured.text.reduce((sum, amount) => sum + amount, 0);
                const result = (scale, min, broken) => {
                    const extra = Math.max(0, available - min.reduce((sum, width) => sum + width, 0));
                    const raw = min.map((width, index) => width + extra * measured.text[index] / share);
                    const sum = raw.reduce((total, width) => total + width, 0);
                    return { scale, broken, widths: raw.map((width) => width / sum * 100) };
                };
                for (const [scales, mayBreak] of [[DENSE_SCALES, false], [CRUSH_SCALES, true]]) {
                    for (const scale of scales) {
                        const min = measured.longest.map((word) => word * scale + pad);
                        const typical = measured.typical.map((word) => word * scale + pad);
                        const broken = new Set();
                        let total = min.reduce((sum, width) => sum + width, 0);
                        while (mayBreak && total > available && broken.size < count) {
                            let best = -1;
                            min.forEach((width, index) => { if (!broken.has(index) && (best < 0 || width - typical[index] > min[best] - typical[best])) best = index; });
                            broken.add(best);
                            total -= min[best] - typical[best];
                            min[best] = typical[best];
                        }
                        if (total <= available) return result(scale, min, broken);
                        if (mayBreak && scale === scales[scales.length - 1]) {
                            // Not even typical words fit: every column shrinks in proportion and words wrap wherever they must.
                            const floor = pad + 1.8 * fontPx * scale;
                            const squeezed = min.map((width) => Math.max(floor, width * available / total));
                            return result(scale, squeezed, new Set(min.keys()));
                        }
                    }
                }
                return null;
            };
            const fit = () => {
                frame = 0;
                for (const table of container.querySelectorAll('table')) {
                    table.classList.remove('uv-table-dense', 'uv-table-crush');
                    table.style.removeProperty('--uv-dense');
                    table.style.removeProperty('table-layout');
                    table.querySelectorAll('.uv-cell-break').forEach((cell) => cell.classList.remove('uv-cell-break'));
                    if (table.rows.length) Array.from(table.rows[0].cells).forEach((cell) => cell.style.removeProperty('width'));
                    if (!overflows(table)) continue;
                    table.classList.add('uv-table-dense');
                    table.style.setProperty('--uv-dense', '1');
                    const measured = measureColumns(table);
                    // A table cannot be narrower than its content, so its own width says nothing: the room is the text column's.
                    const column = getComputedStyle(container);
                    const room = container.clientWidth - parseFloat(column.paddingLeft) - parseFloat(column.paddingRight);
                    const plan = measured && planColumns(table, measured, parseFloat(getComputedStyle(table).fontSize), room);
                    if (!plan) {
                        // A table with merged cells: smaller text, then breaking inside words.
                        if (!DENSE_SCALES.concat(CRUSH_SCALES).some((scale) => { table.style.setProperty('--uv-dense', String(scale)); return !overflows(table); })) table.classList.add('uv-table-crush');
                        continue;
                    }
                    table.style.setProperty('--uv-dense', String(plan.scale));
                    table.style.setProperty('table-layout', 'fixed');
                    Array.from(table.rows[0].cells).forEach((cell, index) => { cell.style.setProperty('width', plan.widths[index] + '%'); });
                    for (const row of table.rows) {
                        Array.from(row.cells).forEach((cell, index) => { if (plan.broken.has(index)) cell.classList.add('uv-cell-break'); });
                    }
                }
            };
            const schedule = () => { if (!frame) frame = win.requestAnimationFrame(fit); };
            const observer = typeof win.ResizeObserver === 'function' ? new win.ResizeObserver(schedule) : null;
            if (observer) observer.observe(container);
            fit();
            tableWatch = {
                stop() {
                    if (frame) win.cancelAnimationFrame(frame);
                    if (observer) observer.disconnect();
                },
            };
        }

        function stopTableWatch() {
            if (tableWatch) tableWatch.stop();
            tableWatch = null;
        }

        /** Draws the preview: highlighting, maths, diagrams and a contents sidebar when the rich libraries are loaded. */
        async function paint(text) {
            const container = $('markdown-container');
            containerEl = container;
            if (!rich) {
                container.innerHTML = renderPlain(text);
                watchTables(container);
                return;
            }
            let layout = container.parentElement;
            if (!layout.classList.contains('uv-md-layout')) {
                layout = doc.createElement('div');
                layout.className = 'uv-md-layout';
                container.parentElement.insertBefore(layout, container);
                layout.appendChild(container);
                container.classList.add('uv-md-content');
            }
            if (toc) {
                toc.destroy();
                toc.element.remove();
                toc = null;
            }
            const result = rich.render(text);
            container.innerHTML = result.html;
            if (result.headings.length > 1) {
                toc = win.UVMarkdownToc.createToc(doc, result.headings, { container, scrollRoot: $('markdown-body-wrapper') });
                layout.prepend(toc.element);
            }
            await rich.enhance(container);
            watchTables(container);
        }

        function insertFormat(before, after) {
            const textarea = $('markdown-editor');
            if (!textarea) return;
            const start = textarea.selectionStart;
            const end = textarea.selectionEnd;
            const text = textarea.value;
            const selected = text.substring(start, end);
            history.push(textarea.value);
            textarea.value = text.substring(0, start) + before + selected + after + text.substring(end);
            textarea.focus();
            textarea.selectionStart = start + before.length;
            textarea.selectionEnd = start + before.length + selected.length;
            history.push(textarea.value);
            ctx.postMessage({ type: 'contentChanged' });
        }

        function undo() {
            const text = history.undo();
            if (text !== null) $('markdown-editor').value = text;
        }

        function redo() {
            const text = history.redo();
            if (text !== null) $('markdown-editor').value = text;
        }

        /** One-time wiring of the toolbar, the editor and the keyboard shortcuts. */
        function bind() {
            if (bound) return;
            bound = true;
            const click = (id, fn) => {
                const el = $(id);
                if (el) el.onclick = (e) => { e.preventDefault(); fn(); };
            };
            click('md-tb-undo', undo);
            click('md-tb-redo', redo);
            Object.keys(TOOLBAR_FORMATS).forEach((id) => click(id, () => insertFormat(TOOLBAR_FORMATS[id][0], TOOLBAR_FORMATS[id][1])));

            const editor = $('markdown-editor');
            let timer = null;
            editor.addEventListener('input', () => {
                ctx.postMessage({ type: 'contentChanged' });
                win.clearTimeout(timer);
                timer = win.setTimeout(() => history.push(editor.value), 800);
            });
            doc.addEventListener('keydown', (e) => {
                if ($('markdown-viewer').classList.contains('hidden')) return;
                if (editor.classList.contains('hidden') || doc.activeElement !== editor) return;
                if (!(e.ctrlKey || e.metaKey)) return;
                const key = e.key.toLowerCase();
                if (key === 'z') { e.preventDefault(); undo(); }
                else if (key === 'y') { e.preventDefault(); redo(); }
            });
        }

        async function render() {
            bind();
            try {
                if (!fileData.bytes) throw new Error('No file content loaded');
                const decoded = win.UVFormats.decodeTextFile(fileData.bytes);
                fileData.textFormat = { bom: decoded.bom, eol: decoded.eol };
                const container = $('markdown-container');
                // A .mmd or .mermaid file is one diagram: it is shown as a Markdown file holding a single Mermaid block.
                rawText = win.UVDiagramFile.isDiagramExtension(fileData.originalExt) ? win.UVDiagramFile.asMarkdown(decoded.text) : decoded.text;
                $('markdown-editor').value = rawText;
                if (!container.dataset.anchorsBound) {
                    win.UVMarkdown.bindAnchorLinks(container);
                    container.dataset.anchorsBound = '1';
                }
                ctx.showPane('markdown-viewer');
                await paint(rawText);
            } catch (err) {
                console.error('Markdown load error:', err);
                throw new Error('Failed to render Markdown: ' + err.message, { cause: err });
            }
        }

        function toggleEdit() {
            const btn = $('global-tb-edit');
            const editor = $('markdown-editor');
            const container = $('markdown-container');
            const toolbar = $('markdown-toolbar');
            editing = !editing;
            if (editing) {
                container.classList.add('hidden');
                editor.classList.remove('hidden');
                if (toolbar) toolbar.classList.remove('hidden');
                btn.textContent = ctx.t('Preview');
                btn.classList.add('tb-primary');
                btn.setAttribute('aria-pressed', 'true');
                history.seed(editor.value);
                editor.focus();
            } else {
                rawText = editor.value;
                void paint(rawText);
                editor.classList.add('hidden');
                container.classList.remove('hidden');
                if (toolbar) toolbar.classList.add('hidden');
                btn.textContent = ctx.t('Edit');
                btn.classList.remove('tb-primary');
                btn.setAttribute('aria-pressed', 'false');
            }
        }

        function exportPdf() {
            if (editing) $('global-tb-edit').click();
            const btn = $('global-tb-pdf');
            const label = btn.textContent;
            btn.textContent = ctx.t('Exporting...');
            const options = {
                margin: 10,
                filename: fileData.name.replace(/\.(md|markdown)$/i, '.pdf'),
                image: { type: 'jpeg', quality: 0.98 },
                html2canvas: { scale: 2 },
                jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
            };
            win.html2pdf().set(options).from($('markdown-container')).save().catch((error) => {
                ctx.postMessage({ type: 'error', message: 'PDF export failed: ' + (error && error.message ? error.message : String(error)) });
            }).finally(() => { btn.textContent = label; });
        }

        function save() {
            const text = editing ? $('markdown-editor').value : rawText;
            ctx.postSave(win.UVFormats.encodeTextFile(text, fileData.textFormat));
        }

        // The Export menu (HTML, PDF, Word) and the Slides button replace the single PDF button; see mdExportUi.js.
        // Only Markdown pages load that module, so the old PDF export stays as the fallback.
        const exportUi = win.UVMdExportUi || null;
        let exportHandle = null;
        if (exportUi) {
            exportHandle = exportUi.init({
                exportButton: $('global-tb-pdf'),
                slidesButton: $('global-tb-slides'),
                rich,
                getName: () => fileData.name,
                getSource: () => (editing ? $('markdown-editor').value : rawText),
                post: (message, transfer) => ctx.postMessage(message, transfer),
            });
        }

        // ---- going to a place -----------------------------------------------------------------

        const textNow = () => (editing ? $('markdown-editor').value : rawText);

        /** The top-level blocks of the source with their lines, and the elements the page drew for them when the two lists line up. */
        function mapBlocks() {
            win.UVSkew.need(win, ['UVMdLocate']);
            const blocks = win.UVMdLocate.blockLines(win.marked.lexer(rawText));
            const elements = containerEl ? Array.from(containerEl.children) : [];
            return { blocks, elements, exact: blocks.length === elements.length && blocks.length > 0 };
        }

        /** Brings an element to the top and marks it for a moment. The mark is a plain outline when the person asked for less motion. */
        function reveal(element) {
            element.scrollIntoView({ block: 'start' });
            element.classList.add('uv-cite-flash');
            win.setTimeout(() => element.classList.remove('uv-cite-flash'), 2200);
        }

        function selectInEditor(line, endLine) {
            const editor = $('markdown-editor');
            const range = win.UVMdLocate.lineRange(editor.value, line, endLine);
            if (!range) return false;
            editor.focus();
            editor.setSelectionRange(range.start, range.end);
            const lineHeight = parseFloat(win.getComputedStyle(editor).lineHeight) || 20;
            editor.scrollTop = Math.max(0, (line - 3) * lineHeight);
            return true;
        }

        function goTo(location) {
            win.UVSkew.need(win, ['UVMdLocate']);
            const locate = win.UVMdLocate;
            if (location.heading !== undefined) {
                if (editing) {
                    const at = locate.findHeadingLine(textNow(), location.heading);
                    if (at > 0 && selectInEditor(at)) return true;
                } else {
                    const wanted = locate.normaliseHeading(location.heading);
                    const slug = win.UVMarkdown.ID_PREFIX + win.UVMarkdown.slugify(location.heading);
                    const found = Array.from(containerEl.querySelectorAll('h1, h2, h3, h4, h5, h6')).find((h) => locate.normaliseHeading(h.textContent) === wanted || h.id === slug);
                    if (found) {
                        reveal(found);
                        return true;
                    }
                }
                ctx.say(ctx.t('Could not find the heading {name}.', { name: location.heading }));
                return false;
            }
            const total = locate.lineCount(textNow());
            if (location.line > total) {
                ctx.say(ctx.t('Could not find line {line}. The file has {total} lines.', { line: location.line, total }));
                return false;
            }
            if (editing) return selectInEditor(location.line, location.endLine);
            const map = mapBlocks();
            const wrapper = $('markdown-body-wrapper');
            if (map.exact) {
                reveal(map.elements[Math.max(0, locate.blockForLine(map.blocks, location.line))]);
            } else {
                wrapper.scrollTop = Math.max(0, (location.line - 1) / total * (wrapper.scrollHeight - wrapper.clientHeight));
            }
            return true;
        }

        /** The line at the top of the screen (or the caret line while editing) as a Location, or null when it cannot be worked out. */
        function currentLocation() {
            win.UVSkew.need(win, ['UVMdLocate']);
            if (editing) {
                const editor = $('markdown-editor');
                return { line: win.UVMdLocate.lineOfOffset(editor.value, editor.selectionStart) };
            }
            const map = mapBlocks();
            if (!map.exact) return null;
            const top = $('markdown-body-wrapper').getBoundingClientRect().top;
            const index = map.elements.findIndex((el) => el.getBoundingClientRect().bottom > top + 1);
            return { line: map.blocks[Math.max(0, index)].startLine };
        }

        return {
            goTo, currentLocation,
            render, save, toggleEdit, exportPdf: exportUi ? () => {} : exportPdf,
            /** The document as it is now (saved or not) as a print layout; null on a page without the rich renderer. */
            printLayout: () => (exportHandle ? exportHandle.flowLayout() : null),
            undoRedo: (kind) => { const btn = $(kind === 'undo' ? 'md-tb-undo' : 'md-tb-redo'); if (btn) btn.click(); },
            reset: () => history.reset(),
            themeChanged: () => { if (rich && containerEl) void rich.rerenderDiagrams(containerEl); },
            destroy() {
                stopTableWatch();
                if (toc) { toc.destroy(); toc.element.remove(); toc = null; }
            },
        };
    }

    /** Registers Markdown with a registry. `getWin` returns the page's global object, looked up when first needed. */
    function registerWith(registry, getWin) {
        let view = null;
        const get = (ctx) => {
            if (!view) view = createMarkdownView(ctx, getWin());
            return view;
        };
        return registry.register({
            id: 'markdown',
            extensions: ['md', 'markdown'],
            kinds: ['md'],
            paneId: 'markdown-viewer',
            toolbar: ['edit', 'save', 'pdf'],
            extensionFor: (kind, current) => (current === 'markdown' ? 'markdown' : 'md'),
            render: (ctx) => get(ctx).render(),
            save: (ctx) => get(ctx).save(),
            toggleEdit: (ctx) => get(ctx).toggleEdit(),
            exportPdf: (ctx) => get(ctx).exportPdf(),
            locations: ['line', 'heading'],
            goTo: (ctx, location) => get(ctx).goTo(location),
            currentLocation: () => (view ? view.currentLocation() : null),
            print: (ctx) => get(ctx).printLayout(),
            undoRedo: (kind, ctx) => get(ctx).undoRedo(kind),
            reset: () => view && view.reset(),
            themeChanged: () => view && view.themeChanged(),
            destroy: () => view && view.destroy(),
        });
    }

    return { createMarkdownView, registerWith, TOOLBAR_FORMATS };
});
