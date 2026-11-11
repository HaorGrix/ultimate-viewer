/* Hex view: a windowed hex dump of any file (read-only unless the opt-in editor in engines/editors2/hexEditUi.js is on). Only the visible rows are in the page, and scrolling is
 * scaled so files of hundreds of megabytes stay reachable. It has go to offset, search with progress, a data
 * inspector, selection by mouse and keyboard, and copy as hex, text or a C array. The logic lives in hexCore.js.
 * The viewer id is 'hex' and it is never chosen by extension or content: the fallback page, the "Open as Hex"
 * command or a saved view mode select it explicitly (kind 'hex').
 * Loaded as a classic script (window.UVHexView). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(() => require('./hexCore.js'));
    } else {
        root.UVHexView = factory(() => root.UVHexCore);
        if (root.UVRegistry) root.UVHexView.registerWith(root.UVRegistry, () => root);
    }
})(typeof self !== 'undefined' ? self : this, function (coreOf) {
    'use strict';

    const ROW_HEIGHT = 20;
    const HEADER_HEIGHT = 24;
    const SEARCH_ERRORS = {
        'not-hex': 'Hex bytes use the digits 0 to 9 and A to F.',
        'odd-hex': 'Enter whole bytes: two hex digits each.',
        'not-ascii': 'ASCII search cannot hold that character. Use a UTF-8 or UTF-16 search.',
    };

    /** Builds the hex view bound to the shared viewer context (see registry.js). `win` is the page's global object. */
    function createHexView(ctx, win) {
        const core = coreOf();
        const doc = win.document;
        const t = ctx.t;
        const $ = (id) => doc.getElementById(id);
        const fmt = (n) => Number(n).toLocaleString('en');

        const scroller = $('hex-scroll');
        const sizer = $('hex-sizer');
        const grid = $('hex-grid');
        const statusEl = $('hex-status');
        const searchStatus = $('hex-search-status');

        // A page needs one level-one heading; this one is hidden so the layout does not change.
        const host = $('hex-viewer');
        if (!host.querySelector('h1')) {
            const heading = doc.createElement('h1');
            heading.className = 'uv-visually-hidden';
            heading.textContent = t('Hex view');
            host.insertBefore(heading, host.firstChild);
        }

        let bytes = new Uint8Array(0);
        let perRow = 16;
        let lay = null;
        let firstRow = 0;
        let anchor = 0;
        let cursor = 0;
        let width = 8;
        let programmaticTop = null;
        let frame = 0;
        let observer = null;
        let dragging = false;
        let search = null;
        let searchTimer = 0;
        let debounceTimer = 0;
        let searchTick = 0;
        let pendingGo = null;
        let currentMatch = null;
        let searchKey = '';
        let rowsEl = null;
        let editUi = null;
        const cleanups = [];

        const listen = (target, name, handler, options) => {
            target.addEventListener(name, handler, options);
            cleanups.push(() => target.removeEventListener(name, handler, options));
        };

        // ---- loading ----

        async function loadBytes() {
            const { fileData } = ctx;
            let data = fileData.bytes;
            if (!data && fileData.resourceUri) {
                const response = await win.fetch(fileData.resourceUri);
                const declared = Number(response.headers.get('content-length'));
                if (declared > core.MAX_BYTES) throw new Error(t('This file is larger than {mb} MB, the limit of the hex view.', { mb: core.MAX_BYTES / (1024 * 1024) }));
                data = new Uint8Array(await response.arrayBuffer());
            }
            if (!data) throw new Error('No file content loaded');
            if (data.length > core.MAX_BYTES) throw new Error(t('This file is larger than {mb} MB, the limit of the hex view.', { mb: core.MAX_BYTES / (1024 * 1024) }));
            return data;
        }

        // ---- selection ----

        const selStart = () => Math.min(anchor, cursor);
        const selEnd = () => Math.max(anchor, cursor);
        const clampOffset = (n) => Math.min(Math.max(0, n), Math.max(0, bytes.length - 1));

        function measure() {
            const viewport = Math.max(ROW_HEIGHT, scroller.clientHeight - HEADER_HEIGHT);
            lay = core.layout({ total: bytes.length, perRow, rowHeight: ROW_HEIGHT, viewport, maxHeight: core.MAX_VIRTUAL_HEIGHT });
            sizer.style.height = (lay.virtualHeight + HEADER_HEIGHT) + 'px';
            grid.style.height = scroller.clientHeight + 'px';
            firstRow = Math.min(firstRow, lay.maxFirstRow);
        }

        function setScrollForRow(row) {
            firstRow = Math.min(Math.max(0, row), lay.maxFirstRow);
            scroller.scrollTop = core.scrollForRow(lay, firstRow);
            programmaticTop = scroller.scrollTop;
        }

        function reveal(offset) {
            const row = core.rowToReveal(lay, offset, firstRow);
            if (row !== firstRow) setScrollForRow(row);
        }

        function select(newAnchor, newCursor, options) {
            anchor = clampOffset(newAnchor);
            cursor = clampOffset(newCursor);
            if (editUi) editUi.moved();
            if (!options || options.reveal !== false) reveal(cursor);
            render();
            updateInspector();
            announce();
        }

        function announce() {
            const start = selStart();
            const length = selEnd() - start + 1;
            statusEl.textContent = bytes.length === 0
                ? t('This file is empty.')
                : t('Offset {offset}, {count} selected, value {value}', { offset: '0x' + core.formatOffset(cursor, width), count: fmt(length), value: '0x' + core.hexByte(bytes[cursor]) });
        }

        // ---- drawing ----

        function headerRow() {
            const row = doc.createElement('div');
            row.className = 'hex-row hex-head';
            row.setAttribute('role', 'row');
            row.setAttribute('aria-rowindex', '1');
            const cell = (text, role, cls, col) => {
                const el = doc.createElement('span');
                el.className = cls;
                el.setAttribute('role', role);
                el.setAttribute('aria-colindex', String(col));
                el.textContent = text;
                return el;
            };
            row.appendChild(cell(t('Offset'), 'columnheader', 'hex-off', 1));
            for (let i = 0; i < perRow; i++) row.appendChild(cell(core.hexByte(i), 'columnheader', 'hex-b', i + 2));
            row.appendChild(cell(t('Text'), 'columnheader', 'hex-txt', perRow + 2));
            return row;
        }

        function buildGrid() {
            grid.textContent = '';
            grid.style.setProperty('--hex-per-row', String(perRow));
            grid.setAttribute('aria-rowcount', String(lay.totalRows + 1));
            grid.setAttribute('aria-colcount', String(perRow + 2));
            grid.appendChild(headerRow());
            rowsEl = doc.createElement('div');
            rowsEl.className = 'hex-rows';
            rowsEl.setAttribute('role', 'rowgroup');
            grid.appendChild(rowsEl);
        }

        function renderRow(row, hits, hitLength) {
            const data = core.formatRow(bytes, row, perRow);
            const el = doc.createElement('div');
            el.className = 'hex-row';
            el.setAttribute('role', 'row');
            el.setAttribute('aria-rowindex', String(row + 2));
            const off = doc.createElement('span');
            off.className = 'hex-off';
            off.setAttribute('role', 'rowheader');
            off.setAttribute('aria-colindex', '1');
            off.textContent = core.formatOffset(data.start, width);
            el.appendChild(off);
            const start = selStart();
            const end = selEnd();
            const mark = (node, at) => {
                if (at >= start && at <= end) { node.classList.add('hex-sel'); }
                if (at === cursor) node.classList.add('hex-cur');
                if (hits) {
                    for (const h of hits) {
                        if (at >= h && at < h + hitLength) { node.classList.add(h === currentMatch ? 'hex-hit-cur' : 'hex-hit'); break; }
                    }
                }
            };
            const text = doc.createElement('span');
            text.className = 'hex-txt';
            text.setAttribute('role', 'gridcell');
            text.setAttribute('aria-colindex', String(perRow + 2));
            for (let i = 0; i < perRow; i++) {
                const at = data.start + i;
                const cell = doc.createElement('span');
                cell.className = 'hex-b';
                cell.setAttribute('role', 'gridcell');
                cell.setAttribute('aria-colindex', String(i + 2));
                const ch = doc.createElement('span');
                ch.className = 'hex-c';
                if (data.hex[i] === null) {
                    cell.classList.add('hex-empty');
                    cell.setAttribute('aria-hidden', 'true');
                } else {
                    cell.id = 'hexb-' + at;
                    cell.dataset.o = String(at);
                    cell.textContent = data.hex[i];
                    cell.setAttribute('aria-selected', at >= start && at <= end ? 'true' : 'false');
                    ch.dataset.o = String(at);
                    ch.textContent = data.text[i];
                    mark(cell, at);
                    mark(ch, at);
                }
                el.appendChild(cell);
                text.appendChild(ch);
            }
            el.appendChild(text);
            return el;
        }

        function visibleHits(firstOffset, lastOffset) {
            if (!search || search.matches.length === 0) return null;
            const from = Math.max(0, firstOffset - search.length + 1);
            const i = core.lowerBound(search.matches, from);
            const out = [];
            for (let k = i; k < search.matches.length && search.matches[k] <= lastOffset; k++) out.push(search.matches[k]);
            return out;
        }

        function render() {
            frame = 0;
            if (!lay || bytes.length === 0) return;
            const rows = Math.min(lay.visibleRows + 1, lay.totalRows - firstRow);
            const hits = visibleHits(firstRow * perRow, (firstRow + rows) * perRow - 1);
            const fragment = doc.createDocumentFragment();
            for (let r = 0; r < rows; r++) fragment.appendChild(renderRow(firstRow + r, hits, search ? search.length : 0));
            rowsEl.textContent = '';
            rowsEl.appendChild(fragment);
            if (doc.getElementById('hexb-' + cursor)) grid.setAttribute('aria-activedescendant', 'hexb-' + cursor);
            else grid.removeAttribute('aria-activedescendant');
        }

        function scheduleRender() {
            if (frame) return;
            frame = win.requestAnimationFrame ? win.requestAnimationFrame(render) : win.setTimeout(render, 16);
        }

        function onScroll() {
            if (programmaticTop !== null && Math.abs(scroller.scrollTop - programmaticTop) < 1) {
                scheduleRender();
                return;
            }
            programmaticTop = null;
            firstRow = core.firstRowForScroll(lay, scroller.scrollTop);
            scheduleRender();
        }

        // ---- inspector ----

        function updateInspector() {
            const table = $('hex-inspector-table');
            table.textContent = '';
            if (bytes.length === 0) return;
            const info = core.inspect(bytes, cursor);
            const num = core.formatNumber;
            const add = (parent, tag, text, attrs) => {
                const el = doc.createElement(tag);
                el.textContent = text === null || text === undefined ? '' : String(text);
                if (attrs) Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
                parent.appendChild(el);
                return el;
            };
            const head = add(table, 'thead', '');
            const headRow = add(head, 'tr', '');
            add(headRow, 'th', t('Type'), { scope: 'col' });
            add(headRow, 'th', t('Little endian'), { scope: 'col' });
            add(headRow, 'th', t('Big endian'), { scope: 'col' });
            const body = add(table, 'tbody', '');
            const single = (label, value) => {
                const tr = add(body, 'tr', '');
                add(tr, 'th', label, { scope: 'row' });
                add(tr, 'td', value, { colspan: '2' });
            };
            const both = (label, key, fmtFn) => {
                const tr = add(body, 'tr', '');
                add(tr, 'th', label, { scope: 'row' });
                add(tr, 'td', fmtFn ? fmtFn(info.le[key]) : info.le[key]);
                add(tr, 'td', fmtFn ? fmtFn(info.be[key]) : info.be[key]);
            };
            single('int8', info.int8);
            single('uint8', info.uint8);
            single(t('Bits'), info.bits);
            single(t('UTF-8 character'), info.utf8 === null ? '' : JSON.stringify(info.utf8).slice(1, -1));
            both('int16', 'int16');
            both('uint16', 'uint16');
            both('int32', 'int32');
            both('uint32', 'uint32');
            both('int64', 'int64');
            both('uint64', 'uint64');
            both('float32', 'float32', num);
            both('float64', 'float64', num);
            both(t('Unix time (UTC)'), 'unix');
            win.UVSkew.need(win, ['UVHexExtra']);
            for (const row of win.UVHexExtra.inspectExtra(bytes, cursor)) {
                if (row.kind === 'single') {
                    single(t(row.label), row.value);
                } else {
                    const tr = add(body, 'tr', '');
                    add(tr, 'th', t(row.label), { scope: 'row' });
                    add(tr, 'td', row.le);
                    add(tr, 'td', row.be);
                }
            }
        }

        // ---- navigation and keyboard ----

        function onKey(event) {
            if (bytes.length === 0) return;
            if (editUi && editUi.onKey(event)) return;
            const ctrl = event.ctrlKey || event.metaKey;
            const full = Math.max(1, Math.floor(lay.viewport / ROW_HEIGHT));
            let target = null;
            switch (event.key) {
                case 'ArrowLeft': target = cursor - 1; break;
                case 'ArrowRight': target = cursor + 1; break;
                case 'ArrowUp': target = cursor - perRow; break;
                case 'ArrowDown': target = cursor + perRow; break;
                case 'PageUp': target = cursor - full * perRow; break;
                case 'PageDown': target = cursor + full * perRow; break;
                case 'Home': target = ctrl ? 0 : cursor - (cursor % perRow); break;
                case 'End': target = ctrl ? bytes.length - 1 : cursor - (cursor % perRow) + perRow - 1; break;
                default: break;
            }
            if (target !== null) {
                event.preventDefault();
                currentMatch = null;
                const next = clampOffset(target);
                select(event.shiftKey ? anchor : next, next);
                return;
            }
            if (ctrl && event.key.toLowerCase() === 'a') { event.preventDefault(); select(0, bytes.length - 1, { reveal: false }); return; }
            if (ctrl && event.key.toLowerCase() === 'c') { event.preventDefault(); void copy('hex'); return; }
            if (ctrl && event.key.toLowerCase() === 'g') { event.preventDefault(); $('hex-goto').focus(); return; }
            if (ctrl && event.key.toLowerCase() === 'f') { event.preventDefault(); $('hex-search').focus(); return; }
            if (event.key === 'F3') { event.preventDefault(); go(event.shiftKey ? 'prev' : 'next'); }
        }

        function onPointerDown(event) {
            const target = event.target.closest ? event.target.closest('[data-o]') : null;
            if (!target) return;
            event.preventDefault();
            grid.focus({ preventScroll: true });
            const at = Number(target.dataset.o);
            currentMatch = null;
            if (editUi) editUi.noteColumn(target.classList.contains('hex-c') ? 'text' : 'hex');
            select(event.shiftKey ? anchor : at, at, { reveal: false });
            dragging = true;
        }

        function onPointerMove(event) {
            if (!dragging) return;
            const target = event.target.closest ? event.target.closest('[data-o]') : null;
            if (!target) return;
            const at = Number(target.dataset.o);
            if (at !== cursor) select(anchor, at, { reveal: false });
        }

        const onPointerUp = () => { dragging = false; };

        function goToOffset() {
            const input = $('hex-goto');
            const value = core.parseOffset(input.value, cursor);
            if (value === null || value < 0 || value >= bytes.length) {
                input.setAttribute('aria-invalid', 'true');
                statusEl.textContent = bytes.length === 0 ? t('This file is empty.') : t('Enter an offset from 0 to {max}, for example 0x1F or 31.', { max: fmt(bytes.length - 1) });
                return;
            }
            input.removeAttribute('aria-invalid');
            currentMatch = null;
            select(value, value);
            grid.focus({ preventScroll: true });
        }

        // ---- search ----

        /** The search status: the match position while one is selected, else the progress or the result. */
        function refreshSearchStatus() {
            if (!search) return;
            const p = search.progress();
            if (currentMatch === null) { searchStatus.textContent = describeProgress(p); return; }
            const n = fmt(p.count) + (!p.done || p.capped ? '+' : '');
            const text = t('Match {i} of {n}', { i: fmt(search.indexOf(currentMatch) + 1), n });
            searchStatus.textContent = p.done ? text : text + ' ' + t('(scanning {percent}%)', { percent: Math.floor((p.scanned / Math.max(1, p.total)) * 100) });
        }

        function describeProgress(p) {
            const n = fmt(p.count) + (p.capped ? '+' : '');
            if (!p.done) return t('Scanning {percent}%, {count} found', { percent: Math.floor((p.scanned / Math.max(1, p.total)) * 100), count: n });
            return p.count === 0 ? t('No matches') : t('{count} matches', { count: n });
        }

        function stopSearch() {
            win.clearTimeout(debounceTimer);
            win.clearTimeout(searchTimer);
            searchTimer = 0;
            searchTick++;
        }

        const typedKey = () => $('hex-search-mode').value + '|' + ($('hex-case').checked ? 'c' : 'i') + '|' + $('hex-search').value;

        function resetSearch(clearStatus) {
            stopSearch();
            search = null;
            searchKey = '';
            currentMatch = null;
            pendingGo = null;
            if (clearStatus) searchStatus.textContent = '';
        }

        /** Starts counting matches for what is typed. Returns false (with a message) when it is not a valid pattern. */
        function startSearch() {
            resetSearch(false);
            const value = $('hex-search').value;
            if (!value) { searchStatus.textContent = ''; render(); return false; }
            const result = core.buildPattern(value, $('hex-search-mode').value, $('hex-case').checked);
            if (!result.ok) {
                searchStatus.textContent = SEARCH_ERRORS[result.error] ? t(SEARCH_ERRORS[result.error]) : '';
                render();
                return false;
            }
            search = core.createSearch(bytes, result);
            searchKey = typedKey();
            const tick = ++searchTick;
            const run = () => {
                if (tick !== searchTick) return;
                const progress = search.step(core.SLICE_MS);
                resolvePending();
                refreshSearchStatus();
                if (!progress.done) searchTimer = win.setTimeout(run, 0);
                else render();
            };
            run();
            return true;
        }

        function jumpToMatch(offset) {
            currentMatch = offset;
            select(offset, offset + search.length - 1);
            refreshSearchStatus();
        }

        function tryGo(direction) {
            const p = search.progress();
            if (direction === 'next') {
                const from = currentMatch !== null ? currentMatch + 1 : selStart();
                const found = search.nextFrom(from);
                if (found !== null) { jumpToMatch(found); return true; }
                if (!p.done) return false;
                if (search.matches.length) { jumpToMatch(search.matches[0]); return true; }
            } else {
                const from = currentMatch !== null ? currentMatch : selStart();
                if (!p.done && p.scanned < from) return false;
                const found = search.previousBefore(from);
                if (found !== null) { jumpToMatch(found); return true; }
                if (!p.done) return false;
                if (search.matches.length) { jumpToMatch(search.matches[search.matches.length - 1]); return true; }
            }
            searchStatus.textContent = t('No matches');
            return true;
        }

        function resolvePending() {
            if (!pendingGo || !search) return;
            const direction = pendingGo;
            pendingGo = null;
            if (!tryGo(direction)) pendingGo = direction;
        }

        function go(direction) {
            // What is typed may have changed since the last scan (the typing delay has not run yet).
            if ((!search || searchKey !== typedKey()) && !startSearch()) return;
            pendingGo = direction;
            resolvePending();
        }

        function onSearchInput() {
            win.clearTimeout(debounceTimer);
            debounceTimer = win.setTimeout(startSearch, 250);
        }

        // ---- copy ----

        async function writeClipboard(text) {
            try {
                await win.navigator.clipboard.writeText(text);
                return true;
            } catch {
                const area = doc.createElement('textarea');
                area.value = text;
                area.setAttribute('aria-hidden', 'true');
                area.style.position = 'fixed';
                area.style.opacity = '0';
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

        async function copy(format) {
            if (bytes.length === 0) return;
            const start = selStart();
            const selected = bytes.subarray(start, selEnd() + 1);
            if (selected.length > core.MAX_COPY_BYTES) {
                statusEl.textContent = t('The selection is larger than {mb} MB. Select less to copy it.', { mb: core.MAX_COPY_BYTES / (1024 * 1024) });
                return;
            }
            const name = ctx.fileData.name.replace(/\.[^.]*$/, '');
            const text = format === 'text' ? core.toText(selected) : format === 'c' ? core.toCArray(selected, name) : core.toHex(selected);
            const done = format === 'text' ? 'Copied {count} bytes as text.' : format === 'c' ? 'Copied {count} bytes as a C array.' : 'Copied {count} bytes as hex.';
            const ok = await writeClipboard(text);
            statusEl.textContent = ok ? t(done, { count: fmt(selected.length) }) : t('Copying was blocked by the editor.');
            grid.focus({ preventScroll: true });
        }

        /** Copies the selection in one of the extra formats (Base64, Go, Java, JSON, string literal, Intel HEX). */
        async function copyExtra(id) {
            if (bytes.length === 0) return;
            win.UVSkew.need(win, ['UVHexExtra']);
            const start = selStart();
            const selected = bytes.subarray(start, selEnd() + 1);
            if (selected.length > core.MAX_COPY_BYTES) {
                statusEl.textContent = t('The selection is larger than {mb} MB. Select less to copy it.', { mb: core.MAX_COPY_BYTES / (1024 * 1024) });
                return;
            }
            const format = win.UVHexExtra.COPY_FORMATS.find((f) => f.id === id);
            let text;
            try {
                text = format ? win.UVHexExtra.copyAs(id, selected, start) : null;
            } catch (error) {
                console.warn('Could not format the selection:', error);
                statusEl.textContent = t('This selection cannot be written in that format.');
                return;
            }
            if (text === null) return;
            const ok = await writeClipboard(text);
            statusEl.textContent = ok ? t('Copied {count} bytes as {format}.', { count: fmt(selected.length), format: t(format.label) }) : t('Copying was blocked by the editor.');
            grid.focus({ preventScroll: true });
        }

        // ---- bytes per row ----

        function changeRowSize(size) {
            if (!core.ROW_SIZES.includes(size) || size === perRow) return;
            const keepOffset = firstRow * perRow;
            perRow = size;
            measure();
            buildGrid();
            setScrollForRow(Math.floor(keepOffset / perRow));
            reveal(cursor);
            render();
        }

        // ---- editing (hexEditUi.js) ----

        /** What the edit controls may do to the view: read the bytes and selection, show new bytes, and talk to the status line. */
        const editApi = {
            bytes: () => bytes,
            selection: () => ({ start: selStart(), end: selEnd(), cursor }),
            replace(next, newAnchor, newCursor) {
                const resized = next.length !== bytes.length;
                bytes = next;
                resetSearch(true);
                if (resized) {
                    width = core.offsetWidth(bytes.length);
                    measure();
                    buildGrid();
                }
                select(newAnchor, newCursor);
            },
            say: (text) => { statusEl.textContent = text; },
            focusGrid: () => grid.focus({ preventScroll: true }),
            setEditing: (on) => { grid.setAttribute('aria-readonly', on ? 'false' : 'true'); },
        };

        function onPaste(event) {
            if (!editUi || !editUi.active()) return;
            const text = event.clipboardData ? event.clipboardData.getData('text/plain') : '';
            event.preventDefault();
            editUi.onPaste(text);
        }

        // ---- lifecycle ----

        async function open() {
            bytes = await loadBytes();
            anchor = 0;
            cursor = 0;
            firstRow = 0;
            resetSearch(true);
            ctx.postMessage({ type: 'viewMode', mode: 'hex' });
            width = core.offsetWidth(bytes.length);
            ctx.showPane('hex-viewer');
            const empty = bytes.length === 0;
            grid.classList.toggle('hidden', empty);
            measure();
            buildGrid();
            if (!empty) {
                scroller.scrollTop = 0;
                render();
                updateInspector();
            }
            announce();
            wire();
            if (win.UVHexEditUi && win.UVHexEditCore) {
                if (!editUi) editUi = win.UVHexEditUi.create(ctx, win, editApi);
                editUi.sync(bytes);
            }
        }

        let wired = false;
        function wire() {
            if (wired) return;
            wired = true;
            listen(scroller, 'scroll', onScroll);
            listen(grid, 'keydown', onKey);
            listen(grid, 'paste', onPaste);
            listen(grid, 'mousedown', onPointerDown);
            listen(doc, 'mousemove', onPointerMove);
            listen(doc, 'mouseup', onPointerUp);
            listen($('hex-goto'), 'keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); goToOffset(); } });
            listen($('hex-goto-btn'), 'click', goToOffset);
            listen($('hex-search'), 'input', onSearchInput);
            listen($('hex-search'), 'keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(e.shiftKey ? 'prev' : 'next'); } });
            listen($('hex-search-mode'), 'change', () => { startSearch(); });
            listen($('hex-case'), 'change', () => { startSearch(); });
            listen($('hex-search-next'), 'click', () => go('next'));
            listen($('hex-search-prev'), 'click', () => go('prev'));
            listen($('hex-bpr'), 'change', (e) => changeRowSize(Number(e.target.value)));
            listen($('hex-copy-hex'), 'click', () => { void copy('hex'); });
            listen($('hex-copy-text'), 'click', () => { void copy('text'); });
            listen($('hex-copy-c'), 'click', () => { void copy('c'); });
            listen($('hex-copy-more'), 'click', () => { void copyExtra($('hex-copy-as').value); });
            listen($('hex-normal'), 'click', async () => {
                ctx.postMessage({ type: 'viewMode', mode: 'auto' });
                try { await ctx.renderAs(await ctx.detectKind()); } catch (error) {
                    ctx.postMessage({ type: 'viewMode', mode: 'hex' });
                    ctx.say(t('This file cannot be shown in the normal view: {reason}', { reason: String((error && error.message) || error) }));
                }
            });
            if (typeof win.ResizeObserver === 'function') {
                observer = new win.ResizeObserver(() => { if (bytes.length && lay) { measure(); render(); } });
                observer.observe(scroller);
            }
        }

        function destroy() {
            stopSearch();
            if (frame && win.cancelAnimationFrame) win.cancelAnimationFrame(frame);
            frame = 0;
            if (observer) observer.disconnect();
            observer = null;
            cleanups.splice(0).forEach((fn) => fn());
            if (editUi) editUi.destroy();
            editUi = null;
            wired = false;
            dragging = false;
            search = null;
            currentMatch = null;
            pendingGo = null;
            bytes = new Uint8Array(0);
            lay = null;
            grid.textContent = '';
            $('hex-inspector-table').textContent = '';
            $('hex-search').value = '';
            searchStatus.textContent = '';
            perRow = 16;
            $('hex-bpr').value = '16';
        }

        /** Ask AI: the selected bytes as hex and ASCII, with their offsets. A single byte is sent only when asked for with the shortcut. */
        function getAiSelection(options) {
            const Ai = win.UVAiContext;
            if (!Ai || !lay || bytes.length === 0) return null;
            const start = selStart();
            const end = selEnd();
            const length = end - start + 1;
            if (length < 2 && !(options && options.explicit)) return null;
            const shown = Math.min(length, 65536);
            return {
                text: Ai.hexDump(bytes.subarray(start, start + shown), start),
                kind: 'hex',
                location: { startOffset: start, endOffset: end, length },
                anchorEl: grid.querySelector('.hex-cur'),
            };
        }

        /** Selects bytes at an offset (and an optional length) and scrolls to them. Says why and returns false when the file is too short. */
        function goToLocation(location) {
            if (bytes.length === 0 || location.offset >= bytes.length) {
                ctx.say(t('Could not find offset 0x{offset}. The file has {size} bytes.', { offset: location.offset.toString(16).toUpperCase(), size: fmt(bytes.length) }));
                return false;
            }
            currentMatch = null;
            const length = Math.min(location.length === undefined ? 1 : location.length, bytes.length - location.offset);
            select(location.offset, location.offset + length - 1);
            return true;
        }

        return {
            render: open,
            destroy,
            getAiSelection,
            goToLocation,
            currentLocation: () => (lay && bytes.length ? { offset: selStart(), ...(selEnd() > selStart() ? { length: selEnd() - selStart() + 1 } : {}) } : null),
            captureState: () => (lay ? { top: firstRow * perRow, anchor, cursor, perRow } : null),
            restoreState(state) {
                const num = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : 0);
                if (!lay || bytes.length === 0) return;
                if (core.ROW_SIZES.includes(state.perRow)) { $('hex-bpr').value = String(state.perRow); changeRowSize(state.perRow); }
                anchor = clampOffset(num(state.anchor));
                cursor = clampOffset(num(state.cursor));
                setScrollForRow(Math.floor(num(state.top) / perRow));
                render();
                updateInspector();
                announce();
            },
        };
    }

    /** Registers the hex view. It has no extensions and no sniffed kind: only kind 'hex', chosen explicitly. */
    function registerWith(registry, getWin) {
        let view = null;
        return registry.register({
            id: 'hex',
            extensions: [],
            kinds: ['hex'],
            paneId: 'hex-viewer',
            // The file keeps its own extension: the hex view is a way of looking at it, not a conversion.
            extensionFor: (kind, current) => current,
            render: (ctx) => {
                if (!view) view = createHexView(ctx, getWin());
                return view.render();
            },
            destroy: () => { if (view) view.destroy(); },
            getAiSelection: (ctx, options) => (view ? view.getAiSelection(options) : null),
            locations: ['offset'],
            goTo: (ctx, location) => (view ? view.goToLocation(location) : false),
            currentLocation: () => (view ? view.currentLocation() : null),
            captureState: () => (view ? view.captureState() : null),
            restoreState: (state) => { if (view) view.restoreState(state); },
        });
    }

    return { createHexView, registerWith, ROW_HEIGHT, HEADER_HEIGHT };
});
