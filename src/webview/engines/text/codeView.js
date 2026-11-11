/* Text and code viewer with a light editor: line numbers, syntax colours, find with a match count, go to line, wrap,
 * hidden-character marks, copy, encoding and line-ending report, problem messages for JSON, YAML, TOML, XML and INI,
 * and plain-text editing that saves with the file's own encoding, byte order mark and line endings.
 *
 * Big files: only the lines on screen exist in the page (a window of at most UVTextLines.MAX_PAINTED rows). A line over
 * MAX_LINE_CHARS is cut on screen. Colours are drawn only for text up to HIGHLIGHT_MAX characters. Wrapping needs every
 * line in the page, so it is offered up to WRAP_MAX_LINES lines. Editing is offered up to EDIT_MAX_CHARS characters.
 * Binary content and unreadable encodings are not opened here: the shell shows the preview page for them.
 *
 * Pure logic lives in textCodec.js, textLines.js, textValidate.js, textTypes.js and treeParse.js. Loaded as a classic script (window.UVCodeView). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.UVCodeView = factory();
        if (root.UVRegistry) root.UVCodeView.registerWith(root.UVRegistry, () => root);
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** Text over this many characters is drawn without syntax colours. */
    const HIGHLIGHT_MAX = 300000;
    /** Wrapping puts every line in the page, so it is limited to this many lines. */
    const WRAP_MAX_LINES = 4000;
    /** Text over this many characters opens read-only. */
    const EDIT_MAX_CHARS = 3000000;
    /** Tallest scroll area used; taller files map the scroll bar onto the lines. */
    const MAX_SCROLL_HEIGHT = 8000000;
    /** Snapshots kept for undo. */
    const UNDO_STEPS = 30;
    const DEBOUNCE_FIND_MS = 150;
    const DEBOUNCE_CHECK_MS = 500;
    const REQUIRED = ['UVTextTypes', 'UVTextCodec', 'UVTextLines', 'UVTextValidate', 'UVTextInfo', 'UVTextHistory', 'UVTreeCore', 'UVTreeParse', 'UVTreeView', 'UVTreeEdit', 'UVTreeEditFormats', 'UVTreeEditUi'];

    const LANGUAGE_LABELS = {
        plaintext: 'Plain text', json: 'JSON', yaml: 'YAML', ini: 'INI', properties: 'Properties', xml: 'XML', graphql: 'GraphQL', protobuf: 'Protocol Buffers',
        thrift: 'Thrift', markdown: 'Markdown', asciidoc: 'AsciiDoc', latex: 'LaTeX', gcode: 'G-code', smali: 'Smali',
        typescript: 'TypeScript', javascript: 'JavaScript', css: 'CSS', scss: 'SCSS', java: 'Java', go: 'Go', php: 'PHP', cpp: 'C++', c: 'C', kotlin: 'Kotlin',
        lua: 'Lua', perl: 'Perl', powershell: 'PowerShell', bash: 'Shell', dos: 'Batch', sql: 'SQL', erb: 'ERB', handlebars: 'Handlebars', django: 'Jinja',
        cmake: 'CMake', dockerfile: 'Dockerfile', python: 'Python', ruby: 'Ruby', rust: 'Rust', swift: 'Swift', coffeescript: 'CoffeeScript', fortran: 'Fortran',
        applescript: 'AppleScript', bnf: 'BNF',
    };

    function createCodeView(ctx, win) {
        const doc = win.document;
        const t = ctx.t;
        const { fileData } = ctx;
        win.UVSkew.need(win, REQUIRED);
        const Types = win.UVTextTypes;
        const Codec = win.UVTextCodec;
        const Lines = win.UVTextLines;
        const Validate = win.UVTextValidate;
        const Info = win.UVTextInfo;
        const Tree = win.UVTreeParse;

        const rootEl = () => doc.getElementById('code-root');
        let listeners = [];
        let epoch = 0;
        let timers = [];
        let resizeObserver = null;

        /** Everything about the open file. */
        let model = null;
        const view = {
            wrap: false, showHidden: false, editing: false, editable: false,
            query: '', matchCase: false, matches: [], truncated: false, current: -1,
            selection: null, rowHeight: 20, charWidth: 8, mode: 'code', editOffByTree: false,
        };
        let history = null;
        let dom = null;
        let treeView = null;
        let treeEditUi = null;

        const el = (tag, props, ...children) => {
            const node = doc.createElement(tag);
            Object.entries(props || {}).forEach(([k, v]) => {
                if (k === 'class') node.className = v;
                else if (k === 'text') node.textContent = v;
                else if (k.startsWith('on')) { node.addEventListener(k.slice(2), v); listeners.push([node, k.slice(2), v]); } else node.setAttribute(k, v);
            });
            children.forEach((c) => node.append(c));
            return node;
        };
        const listen = (node, type, fn, options) => { node.addEventListener(type, fn, options); listeners.push([node, type, fn, options]); };
        const later = (fn, ms) => { const id = win.setTimeout(fn, ms); timers.push(id); return id; };
        const debounced = (fn, ms) => { let id = 0; return () => { win.clearTimeout(id); id = later(fn, ms); }; };
        const fmt = (n) => Number(n).toLocaleString('en-US');

        // ---- loading the highlight library -------------------------------------------------------

        function loadScript(url) {
            return new Promise((resolve, reject) => {
                const s = doc.createElement('script');
                s.src = url;
                s.onload = resolve;
                s.onerror = () => reject(new Error('The syntax colour library could not be loaded.'));
                doc.head.appendChild(s);
            });
        }
        const libUrl = (name) => new win.URL((win.__uvLibBase || 'libs/') + name, win.location.href).href;

        async function ensureHighlighter() {
            if (win.hljs && win.hljs.getLanguage('powershell')) return win.hljs;
            if (!win.hljs) await loadScript(libUrl('highlight.min.js'));
            if (!win.hljs.getLanguage('powershell')) await loadScript(libUrl('highlight-extra.min.js'));
            return win.hljs;
        }

        // ---- model -------------------------------------------------------------------------------

        function longestLine(starts, length) {
            let longest = 0;
            for (let i = 0; i < starts.length; i++) {
                const end = i + 1 < starts.length ? starts[i + 1] - 1 : length;
                if (end - starts[i] > longest) longest = end - starts[i];
            }
            return longest;
        }

        /** Rebuilds what depends on the text: line index, longest line, language and hidden-character counts. */
        function indexText(text) {
            model.text = text;
            model.starts = Lines.buildIndex(text);
            model.longest = longestLine(model.starts, text.length);
            model.hiddenCount = Lines.countHidden(text);
            model.pieces = null;
            model.highlighted = false;
            model.tree = null;
        }

        async function highlight() {
            const lang = model.language;
            model.pieces = null;
            model.highlighted = false;
            model.colourNote = '';
            if (lang === 'plaintext') return;
            if (model.text.length > HIGHLIGHT_MAX) { model.colourNote = t('Syntax colours are off for files over {n} KB.', { n: Math.round(HIGHLIGHT_MAX / 1000) }); return; }
            if (model.longest > Lines.MAX_LINE_CHARS) { model.colourNote = t('Syntax colours are off because a line is very long.'); return; }
            const stamp = epoch;
            try {
                const hljs = await ensureHighlighter();
                if (stamp !== epoch) return;
                if (!hljs.getLanguage(lang)) return;
                const pieces = Lines.splitHighlighted(hljs.highlight(model.text, { language: lang, ignoreIllegals: true }).value);
                if (pieces.length === model.starts.length) { model.pieces = pieces; model.highlighted = true; }
            } catch (error) {
                console.warn('Syntax colours are not available:', error);
                model.colourNote = t('Syntax colours are not available.');
            }
        }

        // ---- the page ----------------------------------------------------------------------------

        function button(text, onClick, extra) {
            const b = el('button', Object.assign({ type: 'button', class: 'tb-btn', text }, extra || {}));
            listen(b, 'click', onClick);
            return b;
        }
        function toggle(text, onClick, title) {
            const b = button(text, () => { b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') === 'true' ? 'false' : 'true'); onClick(b.getAttribute('aria-pressed') === 'true'); }, Object.assign({ 'aria-pressed': 'false' }, title ? { title } : {}));
            return b;
        }

        /** A summary above the code for Lottie, solution and MSBuild project files, or null. Read from the text as opened. */
        function buildInfo() {
            const summary = Info.infoFor(fileData.originalExt, model.text);
            if (!summary) return null;
            const box = el('details', { class: 'code-info', open: '' }, el('summary', { class: 'code-info-summary', text: t(summary.title) }));
            if (summary.facts.length) {
                const list = el('dl', { class: 'code-info-facts' });
                for (const fact of summary.facts) list.append(el('dt', { text: t(fact.label) }), el('dd', { text: fact.value }));
                box.append(list);
            }
            for (const table of summary.tables) {
                const head = el('tr', {}, ...table.columns.map((c) => el('th', { scope: 'col', text: t(c) })));
                const body = table.rows.map((row) => el('tr', {}, ...row.map((cell) => el('td', { text: cell }))));
                const grid = el('table', { class: 'code-info-table', 'aria-label': t(table.title) }, el('thead', {}, head), el('tbody', {}, ...body));
                box.append(el('div', { class: 'code-info-scroll', role: 'region', tabindex: '0', 'aria-label': t(table.title) }, grid));
                if (table.more > 0) box.append(el('p', { class: 'code-info-more', text: t('{n} more not shown', { n: fmt(table.more) }) }));
            }
            return box;
        }

        function buildPage() {
            const r = rootEl();
            r.textContent = '';
            r.className = 'code-root';
            const find = el('input', { class: 'tb-input code-find', type: 'search', autocomplete: 'off', spellcheck: 'false', 'aria-label': t('Find in file'), placeholder: t('Find'), size: '16' });
            const count = el('span', { class: 'code-count', role: 'status', 'aria-live': 'polite' });
            const prev = button(t('Previous'), () => step(-1), { title: t('Previous match (Shift+F3)') });
            const next = button(t('Next'), () => step(1), { title: t('Next match (F3)') });
            const matchCase = toggle(t('Match case'), (on) => { view.matchCase = on; runSearch(true); });
            const gotoInput = el('input', { class: 'tb-input code-goto', type: 'number', min: '1', inputmode: 'numeric', 'aria-label': t('Go to line'), placeholder: t('Line'), size: '6' });
            const gotoButton = button(t('Go'), () => submitGoto());
            const wrap = toggle(t('Wrap'), (on) => setWrap(on), t('Wrap long lines'));
            const hidden = toggle(t('Hidden characters'), (on) => { view.showHidden = on; repaint(); }, t('Show spaces, tabs, line endings and control characters'));
            const copy = button(t('Copy'), () => void copyText(), { title: t('Copy the selected lines, or the whole file') });
            const undo = button(t('Undo'), () => undoRedo('undo'));
            const redo = button(t('Redo'), () => undoRedo('redo'));
            undo.classList.add('hidden');
            redo.classList.add('hidden');

            const modeCode = toggle(t('Code'), () => void setMode('code'), t('Show the file as text'));
            const modeTree = toggle(t('Tree'), () => void setMode('tree'), t('Show the file as a collapsible tree'));
            modeCode.setAttribute('aria-pressed', 'true');
            const modes = el('div', { class: 'code-group code-modes', role: 'group', 'aria-label': t('View mode') }, modeCode, modeTree);
            if (!model.treeInfo) modes.classList.add('hidden');

            const bar = el('div', { class: 'code-bar', role: 'toolbar', 'aria-label': t('Text tools') }, modes,
                el('div', { class: 'code-group' }, find, prev, next, matchCase, count),
                el('div', { class: 'code-group' }, gotoInput, gotoButton),
                el('div', { class: 'code-group' }, wrap, hidden, copy, undo, redo));

            const issuesSummary = el('summary', { class: 'code-issues-summary' });
            const issuesList = el('ul', { class: 'code-issues-list' });
            const issues = el('details', { class: 'code-issues hidden', open: '' }, issuesSummary, issuesList);

            const rows = el('div', { class: 'code-rows' });
            const sizer = el('div', { class: 'code-sizer' }, rows);
            const scroller = el('div', { class: 'code-scroll', role: 'region', tabindex: '0', 'aria-label': t('File contents') }, sizer);
            const editor = el('textarea', { class: 'code-editor hidden', spellcheck: 'false', autocomplete: 'off', autocapitalize: 'off', 'aria-label': t('Edit file contents'), wrap: 'off' });
            const treePanel = el('div', { class: 'code-tree hidden' });
            const info = buildInfo();
            const body = el('div', { class: 'code-body' }, scroller, editor, treePanel);

            const status = el('p', { class: 'code-status' });
            const note = el('p', { class: 'code-note', role: 'status' });
            r.append(bar, ...(info ? [info] : []), issues, body, note, status);

            dom = { modeCode, modeTree, treePanel, find, count, prev, next, matchCase, gotoInput, gotoButton, wrap, hidden, copy, undo, redo, issues, issuesSummary, issuesList, rows, sizer, scroller, editor, status, note };

            listen(find, 'input', debounced(() => { view.query = find.value; runSearch(true); }, DEBOUNCE_FIND_MS));
            listen(find, 'keydown', (event) => {
                if (event.key === 'Enter') { event.preventDefault(); if (view.query !== find.value) { view.query = find.value; runSearch(true); } else step(event.shiftKey ? -1 : 1); }
                if (event.key === 'Escape') { find.value = ''; view.query = ''; runSearch(false); (view.editing ? editor : scroller).focus(); }
            });
            listen(gotoInput, 'keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); submitGoto(); } });
            listen(scroller, 'scroll', () => { if (!view.wrap) schedulePaint(); updateStatus(); });
            listen(editor, 'input', onEditorInput);
            listen(editor, 'keydown', onEditorKey);
            listen(r, 'keydown', onPaneKey);
            if (win.ResizeObserver) {
                resizeObserver = new win.ResizeObserver(() => schedulePaint());
                resizeObserver.observe(scroller);
            }
            measure();
        }

        function measure() {
            const probe = el('div', { class: 'code-row code-probe', 'aria-hidden': 'true' }, el('span', { class: 'code-tx', text: 'MMMMMMMMMMMMMMMMMMMM' }));
            dom.rows.append(probe);
            const style = win.getComputedStyle(probe);
            const size = parseFloat(style.fontSize) || 13;
            view.rowHeight = Math.max(16, Math.round(size * 1.5));
            dom.sizer.style.setProperty('--code-row', view.rowHeight + 'px');
            const text = probe.querySelector('.code-tx');
            const width = text.getBoundingClientRect().width;
            view.charWidth = width > 0 ? width / 20 : size * 0.6;
            probe.remove();
        }

        // ---- painting ----------------------------------------------------------------------------

        let paintQueued = false;
        function schedulePaint() {
            if (paintQueued || !model) return;
            paintQueued = true;
            win.requestAnimationFrame(() => { paintQueued = false; if (model && !view.editing) paint(); });
        }

        const flowMode = () => view.wrap && model.starts.length <= WRAP_MAX_LINES;

        function repaint() {
            if (!model) return;
            if (view.editing) { dom.editor.setAttribute('wrap', view.wrap ? 'soft' : 'off'); return; }
            paint();
        }

        function rowPieces(n) {
            const from = model.starts[n - 1];
            const to = n < model.starts.length ? model.starts[n] - 1 : model.text.length;
            if (model.pieces) return { pieces: model.pieces[n - 1], hidden: 0, from, to };
            const take = Math.min(to - from, Lines.MAX_LINE_CHARS);
            return { pieces: Lines.plainPieces(model.text.slice(from, from + take)), hidden: to - from - take, from, to };
        }

        function rangesFor(from, to) {
            if (view.matches.length === 0) return [];
            const length = view.query.length;
            let lo = 0;
            let hi = view.matches.length;
            while (lo < hi) { const mid = (lo + hi) >> 1; if (view.matches[mid] + length <= from) lo = mid + 1; else hi = mid; }
            const out = [];
            for (let i = lo; i < view.matches.length && view.matches[i] < to; i++) out.push({ from: view.matches[i] - from, to: view.matches[i] - from + length, current: i === view.current });
            return out;
        }

        const BREAK_MARKS = ['\u21b5', '\u240d\u240a', '\u240d'];

        function buildRow(n) {
            const { pieces, hidden, from, to } = rowPieces(n);
            const text = el('span', { class: 'code-tx' });
            const clipped = Lines.clipPieces(pieces);
            for (const part of Lines.decorate(clipped.pieces, rangesFor(from, to))) {
                const pieceNodes = view.showHidden ? Lines.markHidden(part.text) : [{ text: part.text, mark: '' }];
                for (const sub of pieceNodes) {
                    const classes = [part.cls, part.hit ? 'code-hit' + (part.hit === 'current' ? ' code-hit-cur' : '') : '', sub.mark ? 'code-mark code-mark-' + sub.mark : ''].filter(Boolean).join(' ');
                    if (classes === '') text.append(doc.createTextNode(sub.text));
                    else text.append(el('span', { class: classes, text: sub.text }));
                }
            }
            if (hidden + clipped.hidden > 0) text.append(el('span', { class: 'code-cut', text: t(' ... {n} more characters not shown', { n: fmt(hidden + clipped.hidden) }) }));
            if (view.showHidden && n <= model.format.breaks.length) text.append(el('span', { class: 'code-mark code-mark-eol', text: BREAK_MARKS[model.format.breaks[n - 1]] }));
            const selected = view.selection && n >= view.selection.from && n <= view.selection.to;
            return el('div', { class: 'code-row' + (selected ? ' code-row-selected' : ''), 'data-n': String(n) }, el('span', { class: 'code-ln', 'data-n': String(n), 'aria-hidden': 'true' }), text);
        }

        function paint() {
            if (!model || view.editing) return;
            const { scroller, rows, sizer } = dom;
            const count = model.starts.length;
            const digits = String(count).length;
            dom.sizer.style.setProperty('--code-ln-w', digits + 2 + 'ch');
            dom.scroller.classList.toggle('code-flow', flowMode());
            rows.textContent = '';
            if (flowMode()) {
                sizer.style.height = '';
                sizer.style.minWidth = '';
                rows.style.top = '';
                const fragment = doc.createDocumentFragment();
                for (let n = 1; n <= count; n++) fragment.append(buildRow(n));
                rows.append(fragment);
                return;
            }
            const total = count * view.rowHeight;
            const capped = Math.min(total, MAX_SCROLL_HEIGHT);
            sizer.style.height = capped + 'px';
            const chars = Math.min(model.longest, Lines.MAX_LINE_CHARS + 40);
            sizer.style.minWidth = 'calc(' + (digits + 4) + 'ch + ' + Math.ceil(chars * view.charWidth) + 'px)';
            const viewport = scroller.clientHeight || 400;
            const maxScroll = Math.max(0, capped - viewport);
            const ratio = maxScroll > 0 ? scroller.scrollTop / maxScroll : 0;
            const virtualTop = ratio * Math.max(0, total - viewport);
            const { first, last } = Lines.windowRange(virtualTop, viewport, view.rowHeight, count);
            rows.style.top = scroller.scrollTop + (first - 1) * view.rowHeight - virtualTop + 'px';
            const fragment = doc.createDocumentFragment();
            for (let n = first; n <= last; n++) fragment.append(buildRow(n));
            rows.append(fragment);
        }

        /** The first line a person sees. */
        function topLine() {
            if (flowMode()) {
                const rows = dom.rows.children;
                const top = dom.scroller.scrollTop;
                let lo = 0;
                let hi = rows.length - 1;
                while (lo < hi) {
                    const mid = (lo + hi) >> 1;
                    if (rows[mid].offsetTop + rows[mid].offsetHeight > top) hi = mid; else lo = mid + 1;
                }
                return lo + 1;
            }
            const count = model.starts.length;
            const total = count * view.rowHeight;
            const capped = Math.min(total, MAX_SCROLL_HEIGHT);
            const viewport = dom.scroller.clientHeight || 400;
            const maxScroll = Math.max(0, capped - viewport);
            const ratio = maxScroll > 0 ? dom.scroller.scrollTop / maxScroll : 0;
            return Math.min(count, Math.floor(ratio * Math.max(0, total - viewport) / view.rowHeight) + 1);
        }

        /** Scrolls so a line is near the middle of the screen (viewing mode). */
        function revealLine(n, column) {
            const count = model.starts.length;
            const line = Math.min(Math.max(1, n), count);
            if (flowMode()) {
                const row = dom.rows.children[line - 1];
                if (row) row.scrollIntoView({ block: 'center' });
            } else {
                const total = count * view.rowHeight;
                const capped = Math.min(total, MAX_SCROLL_HEIGHT);
                const viewport = dom.scroller.clientHeight || 400;
                const maxScroll = Math.max(0, capped - viewport);
                const virtualRange = Math.max(1, total - viewport);
                const virtualTarget = Math.min(virtualRange, Math.max(0, (line - 1) * view.rowHeight - (viewport - view.rowHeight) / 2));
                dom.scroller.scrollTop = total <= capped ? virtualTarget : virtualTarget / virtualRange * maxScroll;
                paint();
            }
            if (column !== undefined) {
                const x = column * view.charWidth;
                const left = dom.scroller.scrollLeft;
                const width = dom.scroller.clientWidth;
                if (x < left || x > left + width - 80) dom.scroller.scrollLeft = Math.max(0, x - width / 2);
            }
        }

        // ---- status ------------------------------------------------------------------------------

        function updateStatus() {
            if (!model) return;
            const parts = [Codec.label(model.format), Codec.eolLabel(model.format.breaks), t('{n} lines', { n: fmt(model.starts.length) }), t(LANGUAGE_LABELS[model.language] || 'Plain text')];
            if (!view.editing) parts.push(t('Line {line}', { line: fmt(topLine()) }));
            dom.status.textContent = parts.join('  |  ');
            const notes = [];
            if (model.format.lossy) notes.push(t('This file is not valid UTF-8. It is shown as Windows-1252, and saving keeps that encoding.'));
            if (model.hiddenCount.bidi > 0) notes.push(t('{n} characters can change the order text is shown in. Turn on "Hidden characters" to see them.', { n: fmt(model.hiddenCount.bidi) }));
            else if (model.hiddenCount.hidden > 0 && !view.showHidden) notes.push(t('{n} hidden or control characters. Turn on "Hidden characters" to see them.', { n: fmt(model.hiddenCount.hidden) }));
            if (model.colourNote) notes.push(model.colourNote);
            if (model.readOnlyReason) notes.push(model.readOnlyReason);
            dom.note.textContent = notes.join(' ');
            dom.note.classList.toggle('hidden', notes.length === 0);
        }

        function say(message) { dom.note.textContent = message; dom.note.classList.remove('hidden'); }

        // ---- search ------------------------------------------------------------------------------

        const currentText = () => (view.editing ? dom.editor.value : model.text);

        function runSearch(jump) {
            if (!model) return;
            const result = Lines.findMatches(currentText(), view.query, view.matchCase);
            view.matches = result.matches;
            view.truncated = result.truncated;
            view.current = -1;
            if (jump && view.matches.length) {
                const origin = view.editing ? dom.editor.selectionStart : model.starts[topLine() - 1];
                view.current = Lines.matchFrom(view.matches, origin);
                showMatch();
            } else if (!view.editing) paint();
            updateCount();
        }

        function updateCount() {
            if (!view.query) dom.count.textContent = '';
            else if (view.matches.length === 0) dom.count.textContent = t('No matches');
            else dom.count.textContent = t('{current} of {total}', { current: fmt(view.current + 1), total: fmt(view.matches.length) + (view.truncated ? '+' : '') });
        }

        function step(direction) {
            if (!dom.find.value) { dom.count.textContent = t('Type text to find'); dom.find.focus(); return; }
            if (view.query !== dom.find.value) { view.query = dom.find.value; runSearch(true); return; }
            if (view.matches.length === 0) { updateCount(); return; }
            view.current = Lines.stepMatch(view.matches, view.current, direction);
            showMatch();
            updateCount();
        }

        function showMatch() {
            const offset = view.matches[view.current];
            if (view.editing) {
                scrollEditorTo(offset, offset + view.query.length);
                return;
            }
            const line = Lines.lineOfOffset(model.starts, offset);
            if (flowMode()) paint();
            revealLine(line, offset - model.starts[line - 1]);
            updateStatus();
        }

        // ---- editing -----------------------------------------------------------------------------

        /** The line (1-based) that holds an offset of a text with "\n" breaks. */
        function lineAt(text, offset) {
            let line = 1;
            for (let i = text.indexOf('\n'); i >= 0 && i < offset; i = text.indexOf('\n', i + 1)) line++;
            return line;
        }
        function lineCountOf(text) { return lineAt(text, text.length + 1); }
        function offsetOfLine(text, line) {
            let at = 0;
            for (let i = 1; i < line; i++) { const next = text.indexOf('\n', at); if (next < 0) return text.length; at = next + 1; }
            return at;
        }
        function endOf(text, start) {
            const end = text.indexOf('\n', start);
            return end < 0 ? text.length : end;
        }
        /** Wrapping needs every line in the page: switch it off when an edit made the file longer than the limit. */
        function syncWrapAvailability() {
            const tooLong = model.starts.length > WRAP_MAX_LINES;
            dom.wrap.disabled = tooLong;
            if (tooLong) {
                dom.wrap.title = t('Wrapping is available for files up to {n} lines.', { n: fmt(WRAP_MAX_LINES) });
                if (view.wrap) { view.wrap = false; dom.wrap.setAttribute('aria-pressed', 'false'); }
            }
        }

        function scrollEditorTo(start, end) {
            const editor = dom.editor;
            const full = editor.value;
            editor.value = full.slice(0, start);
            const top = editor.scrollHeight;
            editor.value = full;
            editor.scrollTop = Math.max(0, top - editor.clientHeight / 2);
            editor.setSelectionRange(start, end === undefined ? start : end);
        }

        function onEditorInput() {
            ctx.postMessage({ type: 'contentChanged' });
            scheduleSnapshot();
            scheduleCheck();
        }

        const scheduleSnapshot = debounced(() => { if (history) history.push(dom.editor.value); }, 400);
        const scheduleCheck = debounced(() => { if (view.editing) showIssues(dom.editor.value); }, DEBOUNCE_CHECK_MS);

        function undoRedo(kind) {
            if (!view.editing || !history) return;
            history.push(dom.editor.value);
            const text = kind === 'undo' ? history.undo() : history.redo();
            if (text === null) { dom.count.textContent = t(kind === 'undo' ? 'Nothing to undo' : 'Nothing to redo'); return; }
            const caret = Math.min(dom.editor.selectionStart, text.length);
            dom.editor.value = text;
            dom.editor.setSelectionRange(caret, caret);
            ctx.postMessage({ type: 'contentChanged' });
            showIssues(text);
        }

        function onEditorKey(event) {
            if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
            const key = event.key.toLowerCase();
            if (key === 'z') { event.preventDefault(); undoRedo(event.shiftKey ? 'redo' : 'undo'); } else if (key === 'y') { event.preventDefault(); undoRedo('redo'); }
        }

        function onPaneKey(event) {
            if (view.mode === 'tree') return;
            const mod = event.ctrlKey || event.metaKey;
            if (mod && !event.altKey && event.key.toLowerCase() === 'f') { event.preventDefault(); dom.find.focus(); dom.find.select(); return; }
            if (mod && !event.altKey && event.key.toLowerCase() === 'g') { event.preventDefault(); dom.gotoInput.focus(); dom.gotoInput.select(); return; }
            if (event.key === 'F3') { event.preventDefault(); step(event.shiftKey ? -1 : 1); }
        }

        function enterEdit() {
            view.editing = true;
            history = win.UVTextHistory.createTextHistory(UNDO_STEPS);
            const editor = dom.editor;
            const line = topLine();
            const at = view.selection ? model.starts[view.selection.from - 1] : model.starts[line - 1];
            editor.value = model.text;
            history.seed(model.text);
            editor.setAttribute('wrap', view.wrap ? 'soft' : 'off');
            dom.scroller.classList.add('hidden');
            editor.classList.remove('hidden');
            dom.undo.classList.remove('hidden');
            dom.redo.classList.remove('hidden');
            dom.hidden.disabled = true;
            editor.focus();
            scrollEditorTo(at);
            if (view.query) runSearch(false);
            updateStatus();
        }

        async function leaveEdit() {
            const editor = dom.editor;
            const text = editor.value;
            const caretLine = lineAt(text, editor.selectionStart);
            view.editing = false;
            editor.classList.add('hidden');
            dom.scroller.classList.remove('hidden');
            dom.undo.classList.add('hidden');
            dom.redo.classList.add('hidden');
            dom.hidden.disabled = false;
            if (text !== model.text) {
                indexText(text);
                await highlight();
            }
            syncWrapAvailability();
            if (view.query) runSearch(false);
            paint();
            revealLine(caretLine);
            updateStatus();
            showIssues(text);
        }

        // ---- problems ----------------------------------------------------------------------------

        function showIssues(text) {
            const { issues, issuesSummary, issuesList } = dom;
            if (!model.validator) { issues.classList.add('hidden'); return; }
            const result = Validate.validate(model.validator, text);
            issuesList.textContent = '';
            issues.classList.remove('hidden');
            if (result.skipped) {
                issuesSummary.textContent = t('The file is too large to check for problems.');
                return;
            }
            if (result.issues.length === 0) {
                issuesSummary.textContent = t('No problems found');
                return;
            }
            const errors = result.issues.filter((i) => i.severity === 'error').length;
            issuesSummary.textContent = t('{n} problems found', { n: result.issues.length }) + (errors ? '' : ' (' + t('warnings only') + ')');
            for (const issue of result.issues) {
                const label = (issue.severity === 'error' ? t('Error') : t('Warning')) + ' ' + t('line {line}, column {column}', { line: fmt(issue.line), column: fmt(issue.column) }) + ': ' + issue.message;
                const item = el('li', {});
                const b = el('button', { type: 'button', class: 'code-issue', text: label });
                listen(b, 'click', () => goToLine(issue.line, issue.column));
                item.append(b);
                issuesList.append(item);
            }
        }

        // ---- going to a place --------------------------------------------------------------------

        function goToLine(line, column, endLine) {
            const total = view.editing ? lineCountOf(dom.editor.value) : model.starts.length;
            if (line > total) {
                ctx.say(t('Could not find line {line}. The file has {total} lines.', { line: fmt(line), total: fmt(total) }));
                return false;
            }
            if (view.editing) {
                const text = dom.editor.value;
                const start = offsetOfLine(text, line);
                const end = endOf(text, offsetOfLine(text, Math.min(endLine || line, total)));
                dom.editor.focus();
                scrollEditorTo(column ? Math.min(start + column - 1, endOf(text, start)) : start, column ? undefined : end);
                return true;
            }
            view.selection = { from: line, to: Math.min(endLine || line, total) };
            if (flowMode()) paint();
            revealLine(line, column ? column - 1 : undefined);
            updateStatus();
            return true;
        }

        function submitGoto() {
            const value = Number.parseInt(dom.gotoInput.value, 10);
            if (!Number.isInteger(value) || value < 1) {
                say(t('Type a line number of 1 or more.'));
                return;
            }
            goToLine(value);
        }

        function currentLocation() {
            if (!model) return null;
            if (view.editing) {
                return { line: lineAt(dom.editor.value, dom.editor.selectionStart) };
            }
            if (view.selection) return view.selection.to > view.selection.from ? { line: view.selection.from, endLine: view.selection.to } : { line: view.selection.from };
            return { line: topLine() };
        }

        // ---- wrap, copy --------------------------------------------------------------------------

        function setWrap(on) {
            if (on && model.starts.length > WRAP_MAX_LINES) {
                view.wrap = false;
                dom.wrap.setAttribute('aria-pressed', 'false');
                say(t('Wrapping is available for files up to {n} lines.', { n: fmt(WRAP_MAX_LINES) }));
                return;
            }
            const line = view.editing ? 1 : topLine();
            view.wrap = on;
            repaint();
            if (!view.editing) revealLine(line);
        }

        async function writeClipboard(text) {
            try {
                await win.navigator.clipboard.writeText(text);
                return true;
            } catch {
                const area = doc.createElement('textarea');
                area.value = text;
                area.setAttribute('readonly', '');
                area.style.cssText = 'position:fixed;left:-9999px;top:0;';
                doc.body.appendChild(area);
                area.select();
                try {
                    return doc.execCommand('copy');
                } catch {
                    return false;
                } finally {
                    area.remove();
                }
            }
        }

        async function copyText() {
            let text = currentText();
            let what = t('the file');
            if (!view.editing && view.selection) {
                const from = model.starts[view.selection.from - 1];
                const toLine = view.selection.to;
                const to = toLine < model.starts.length ? model.starts[toLine] - 1 : model.text.length;
                text = model.text.slice(from, to);
                what = view.selection.to > view.selection.from ? t('lines {from} to {to}', { from: view.selection.from, to: view.selection.to }) : t('line {line}', { line: view.selection.from });
            } else if (view.editing && dom.editor.selectionEnd > dom.editor.selectionStart) {
                text = dom.editor.value.slice(dom.editor.selectionStart, dom.editor.selectionEnd);
                what = t('the selected text');
            }
            const ok = await writeClipboard(text);
            say(ok ? t('Copied {what}.', { what }) : t('Copying was not allowed here. Select the text and copy it instead.'));
        }


        // ---- tree mode ---------------------------------------------------------------------------

        /** Shows the pane for the current mode: the text, or the tree. The edit button is off in tree mode (the tree is read-only). */
        function applyMode() {
            const tree = view.mode === 'tree';
            rootEl().classList.toggle('code-tree-mode', tree);
            dom.modeCode.setAttribute('aria-pressed', tree ? 'false' : 'true');
            dom.modeTree.setAttribute('aria-pressed', tree ? 'true' : 'false');
            dom.scroller.classList.toggle('hidden', tree);
            dom.treePanel.classList.toggle('hidden', !tree);
            const editButton = doc.getElementById('global-tb-edit');
            if (tree && !editButton.disabled) { editButton.disabled = true; view.editOffByTree = true; } else if (!tree && view.editOffByTree) { editButton.disabled = false; view.editOffByTree = false; }
        }

        function treeMessage(text) {
            dom.treePanel.textContent = '';
            dom.treePanel.append(el('p', { class: 'tree-note', role: 'status', text }));
        }

        async function setMode(mode) {
            if (!model || !dom) return;
            if (mode === view.mode || (mode === 'tree' && (!model.treeInfo || view.editing))) { applyMode(); return; }
            if (mode === 'code') {
                view.mode = 'code';
                if (treeEditUi) treeEditUi.destroy();
                if (treeView) treeView.destroy();
                applyMode();
                paint();
                dom.scroller.focus();
                return;
            }
            const stamp = epoch;
            view.mode = 'tree';
            applyMode();
            treeMessage(t('Reading the file...'));
            await new Promise((resolve) => later(resolve, 0));
            if (stamp !== epoch || view.mode !== 'tree') return;
            if (!model.tree) model.tree = Tree.parseTree(model.text, model.treeInfo);
            const result = model.tree;
            if (result.tooLarge) { treeMessage(t('This file is too large for Tree mode. Use Code mode.')); return; }
            if (!result.root) {
                treeMessage(t('The tree could not be built: {message}', { message: result.problem ? result.problem.message : t('the file is empty') }));
                return;
            }
            if (!treeView) treeView = win.UVTreeView.createTreeView(win, { t, pathOf: win.UVTreeCore.pathOf, copy: writeClipboard });
            treeView.mount(dom.treePanel, result);
            mountTreeEdit(result);
            treeView.focus();
        }

        /** Value editing in the tree: for JSON, YAML, TOML, XML, property list, INI, .env and .properties files that can be edited and were
         * read without a problem. */
        function mountTreeEdit(result) {
            if (!view.editable) return;
            const { kind, special } = model.treeInfo;
            const Edit = win.UVTreeEditFormats;
            const supported = Edit.supports(kind) && !result.problem && (special === '' || special === 'geojson' || special === 'topojson');
            if (!supported) return;
            if (!treeEditUi) treeEditUi = win.UVTreeEditUi.create(win, treeEditDeps());
            treeEditUi.mount(dom.treePanel, treeView);
        }

        function treeEditDeps() {
            return { t, Edit: win.UVTreeEditFormats, getText: () => model.text, getMode: () => win.UVTreeEditFormats.effectiveKind(model.treeInfo.kind, model.text), onApply: (text) => void applyTreeEdit(text) };
        }

        /** Takes a change made in the tree into the open text and marks the file changed. Nothing is written until the person saves. */
        async function applyTreeEdit(text) {
            if (!model || text === model.text) return;
            indexText(text);
            ctx.postMessage({ type: 'contentChanged' });
            await highlight();
            showIssues(text);
            view.mode = 'code';
            await setMode('tree');
        }

        // ---- render / save -----------------------------------------------------------------------

        async function render() {
            destroy();
            const stamp = epoch;
            const { bytes } = fileData;
            if (!bytes) throw new Error('No file content loaded');
            const info = Codec.detect(bytes);
            if (info.kind !== 'text') throw new Error(info.note);
            const split = Codec.splitBreaks(Codec.decode(bytes, info));
            const ext = fileData.originalExt;
            model = {
                original: bytes,
                format: { encoding: info.encoding, bom: info.bom, lossy: info.lossy, breaks: split.breaks, dominant: split.dominant },
                language: Types.languageFor(ext, split.text.slice(0, 200)),
                validator: Types.validatorFor(ext, split.text.slice(0, 200)),
                treeInfo: Tree.kindFor(fileData.originalName, ext), tree: null,
                readOnlyReason: fileData.readOnlyReason || '', colourNote: '', savedText: split.text,
            };
            indexText(split.text);
            view.editable = !fileData.readOnly;
            if (view.editable && (model.text.length > EDIT_MAX_CHARS || model.longest > Lines.MAX_LINE_CHARS)) {
                view.editable = false;
                fileData.readOnly = true;
                doc.body.classList.add('read-only');
                model.readOnlyReason = model.longest > Lines.MAX_LINE_CHARS ? t('Opened read-only because a line is very long.') : t('Opened read-only because the file is large.');
            }
            view.wrap = false;
            view.showHidden = false;
            view.editing = false;
            view.mode = 'code';
            view.query = '';
            view.matches = [];
            view.current = -1;
            view.selection = null;
            const editButton = doc.getElementById('global-tb-edit');
            editButton.textContent = t('Edit');
            editButton.classList.remove('tb-primary');
            editButton.setAttribute('aria-pressed', 'false');
            ctx.showPane('code-viewer');
            buildPage();
            syncWrapAvailability();
            await highlight();
            if (stamp !== epoch) return;
            paint();
            updateStatus();
            showIssues(model.text);
        }

        function toggleEdit() {
            if (!model || !view.editable || view.mode === 'tree') return;
            const button = doc.getElementById('global-tb-edit');
            if (!view.editing) {
                enterEdit();
                button.textContent = t('View');
                button.classList.add('tb-primary');
                button.setAttribute('aria-pressed', 'true');
            } else {
                void leaveEdit();
                button.textContent = t('Edit');
                button.classList.remove('tb-primary');
                button.setAttribute('aria-pressed', 'false');
            }
            dom.modeTree.disabled = view.editing;
        }

        function save() {
            if (!model) return;
            const text = view.editing ? dom.editor.value : model.text;
            if (text === model.savedText) {
                ctx.postSave(model.original);
                return;
            }
            const bytes = Codec.encode(text, model.format);
            ctx.postSave(bytes);
            model.original = bytes;
            model.savedText = text;
        }

        function destroy() {
            epoch++;
            for (const [node, type, fn, options] of listeners) node.removeEventListener(type, fn, options);
            listeners = [];
            timers.forEach((id) => win.clearTimeout(id));
            timers = [];
            if (resizeObserver) { resizeObserver.disconnect(); resizeObserver = null; }
            if (treeEditUi) { treeEditUi.destroy(); treeEditUi = null; }
            if (treeView) treeView.destroy();
            if (view.editOffByTree) { const editButton = doc.getElementById('global-tb-edit'); if (editButton) editButton.disabled = false; view.editOffByTree = false; }
            const r = rootEl();
            if (r) r.textContent = '';
            model = null;
            dom = null;
            history = null;
            paintQueued = false;
        }

        return {
            render, save, toggleEdit, destroy,
            goTo: (location) => {
                if (!model) return false;
                if (view.mode === 'tree') void setMode('code');
                return goToLine(location.line, location.column, location.endLine);
            },
            currentLocation,
            undoRedo,
            reset: () => { history = null; },
            capture: () => (model && !view.editing ? { line: topLine(), wrap: view.wrap, mode: view.mode } : null),
            restore: (state) => {
                if (!model || view.editing || !state || !Number.isInteger(state.line)) return;
                if (state.wrap === true && !dom.wrap.disabled) { dom.wrap.setAttribute('aria-pressed', 'true'); setWrap(true); }
                revealLine(state.line);
                updateStatus();
                if (state.mode === 'tree') void setMode('tree');
            },
            themeChanged: () => { if (model && !view.editing && view.mode === 'code') paint(); },
        };
    }

    /** Registers the viewer with a registry. `getWin` returns the page's global object, looked up when first needed. */
    function registerWith(registry, getWin) {
        let view = null;
        const get = (ctx) => {
            if (!view) view = createCodeView(ctx, getWin());
            return view;
        };
        /** The file is ours when its name is on the list and its bytes read as text; anything else gets the preview page. */
        const detect = (ctx) => {
            const win = getWin();
            const bytes = ctx.fileData.bytes;
            if (!bytes || !win.UVTextTypes || !win.UVTextCodec) return null;
            if (!win.UVTextTypes.isTextType(ctx.fileData.originalExt)) return null;
            return win.UVTextCodec.detect(bytes).kind === 'text' ? 'code' : null;
        };
        const types = typeof getWin().UVTextTypes === 'object' ? getWin().UVTextTypes.EXTENSIONS : [];
        registry.register({
            id: 'code',
            extensions: types,
            kinds: ['code'],
            paneId: 'code-viewer',
            toolbar: ['edit', 'save'],
            detect,
            detectText: detect,
            extensionFor: (kind, current) => current,
            render: (ctx) => get(ctx).render(),
            save: (ctx) => get(ctx).save(),
            toggleEdit: (ctx) => get(ctx).toggleEdit(),
            undoRedo: (kind, ctx) => get(ctx).undoRedo(kind),
            locations: ['line'],
            goTo: (ctx, location) => get(ctx).goTo(location),
            currentLocation: () => (view ? view.currentLocation() : null),
            captureState: () => (view ? view.capture() : null),
            restoreState: (state) => view && view.restore(state),
            reset: () => view && view.reset(),
            themeChanged: () => view && view.themeChanged(),
            destroy: () => view && view.destroy(),
        });
        // A binary property list (bplist00, usually a .plist) is shown as the equivalent XML property list, read-only, so the tree and colours work.
        // A refusal is thrown as a plain sentence and ends on the preview page.
        registry.register({
            id: 'bplist',
            extensions: [],
            kinds: ['bplist'],
            paneId: 'code-viewer',
            detect: (ctx) => {
                const win = getWin();
                return win.UVBplist && ctx.fileData.bytes && win.UVBplist.isBplist(ctx.fileData.bytes) ? 'bplist' : null;
            },
            extensionFor: () => 'plist',
            render: (ctx) => {
                const win = getWin();
                const xml = win.UVBplist.toXmlText(ctx.fileData.bytes);
                ctx.fileData.bytes = new TextEncoder().encode(xml);
                ctx.fileData.readOnly = true;
                ctx.fileData.readOnlyReason = ctx.t('Opened read-only: this binary property list is shown as XML.');
                win.document.body.classList.add('read-only');
                return get(ctx).render();
            },
            captureState: () => (view ? view.capture() : null),
            restoreState: (state) => view && view.restore(state),
            reset: () => view && view.reset(),
            themeChanged: () => view && view.themeChanged(),
            destroy: () => view && view.destroy(),
        });
    }

    return { createCodeView, registerWith, HIGHLIGHT_MAX, WRAP_MAX_LINES, EDIT_MAX_CHARS };
});
