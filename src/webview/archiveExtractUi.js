/* The tools of the archive tree: a search box, a checkbox on every row, and Extract selected / Extract all. The
 * archive viewer (zipView.js) owns the tree and hands this file the rows and a way to read an entry. Entries are read
 * here, under the limits of archiveExtractCore.js, and sent to the host in one `extractArchive` message; the host
 * checks every name again, asks where to save (a Save dialog for one file, a folder picker for several), asks merge
 * or replace when the folder exists, and answers `extractResult`.
 * Loaded as a classic script (window.UVArchiveExtractUi) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./archiveExtractCore.js'));
    else root.UVArchiveExtractUi = factory(root.UVArchiveExtract);
})(typeof self !== 'undefined' ? self : this, function (Extract) {
    'use strict';

    /**
     * @param {{ t: (key: string, vars?: object) => string, postMessage: (message: object) => void }} ctx
     * @param {Window} win
     * @param {{ files: () => Record<string, object>, readEntry: (path: string, maxBytes: number) => Promise<Uint8Array>, archiveName: () => string, picked: () => string|null, rows: () => Map<string, { li: Element }> }} hooks
     */
    function createExtractUi(ctx, win, hooks) {
        const doc = win.document;
        const $ = (id) => doc.getElementById(id);
        const t = (key, vars) => ctx.t(key, vars);
        const checked = new Set();
        let busy = false;
        let cancelled = false;
        let waiting = null;
        let bound = false;

        const say = (text) => {
            const status = $('zip-extract-status');
            if (!status) return;
            status.textContent = text;
            status.classList.toggle('hidden', text === '');
        };

        function selectionCount() {
            return checked.size > 0 ? checked.size : (hooks.picked() ? 1 : 0);
        }

        function updateButtons() {
            const selected = $('zip-extract-selected');
            const all = $('zip-extract-all');
            const cancel = $('zip-extract-cancel');
            if (!selected || !all) return;
            const count = selectionCount();
            selected.disabled = busy || count === 0;
            all.disabled = busy;
            selected.title = selected.disabled ? (busy ? t('An extraction is already running.') : t('Tick the files to extract, or select one in the tree.')) : '';
            const hint = $('zip-extract-hint');
            if (hint) { hint.textContent = selected.disabled && !busy ? t('Tick files in the tree to extract them.') : ''; hint.classList.toggle('hidden', !hint.textContent); }
            selected.textContent = count > 0 ? t('Extract selected ({count})', { count }) : t('Extract selected');
            if (cancel) cancel.classList.toggle('hidden', !busy);
        }

        /** The checkbox of one tree row. It stays in step with the set of checked entries. */
        function checkbox(name, label) {
            const box = doc.createElement('input');
            box.type = 'checkbox';
            box.className = 'tree-check';
            box.setAttribute('aria-label', t('Select {name}', { name: label }));
            box.checked = checked.has(name);
            box.addEventListener('change', () => {
                if (box.checked) checked.add(name); else checked.delete(name);
                updateButtons();
            });
            return box;
        }

        function reset() {
            checked.clear();
            const search = $('zip-search');
            if (search) search.value = '';
            say('');
            updateButtons();
        }

        /** Shows only the rows that match the search text, with the folders above each match. */
        function applyFilter() {
            const search = $('zip-search');
            const rows = hooks.rows();
            const keep = Extract.visibleNames(Array.from(rows.keys()), search ? search.value : '');
            let matches = 0;
            rows.forEach((row, name) => {
                const show = keep.has(name);
                row.li.classList.toggle('hidden', !show);
                if (show && !name.endsWith('/')) matches += 1;
            });
            const text = search && search.value.trim() !== '' ? t('{count} matching file(s)', { count: matches }) : '';
            say(text);
        }

        function describeSkipped(skipped) {
            if (!skipped.length) return '';
            const first = skipped.slice(0, 3).map((s) => s.path + ' (' + s.reason + ')').join('; ');
            return ' ' + t('Skipped: {list}', { list: first + (skipped.length > 3 ? '; ...' : '') });
        }

        function resultText(outcome, localSkipped) {
            const total = (outcome.skipped || 0) + localSkipped.length;
            const detail = describeSkipped(localSkipped.concat(outcome.skippedDetail || []));
            if (outcome.status === 'done') {
                return t('Extracted {written} file(s) to {where}.', { written: outcome.written, where: outcome.destination || '' }) + (total > 0 ? ' ' + t('{count} skipped.', { count: total }) : '') + detail;
            }
            if (outcome.status === 'cancelled') return t('Extraction was cancelled. Nothing was written.');
            return (outcome.message ? outcome.message : t('Nothing was extracted.')) + detail;
        }

        /** Waits for the host's answer to the request that was just sent. */
        function waitForResult() {
            return new Promise((resolve) => {
                const listener = (event) => {
                    const message = event.data;
                    if (!message || message.type !== 'extractResult') return;
                    win.removeEventListener('message', listener);
                    waiting = null;
                    resolve(message);
                };
                waiting = listener;
                win.addEventListener('message', listener);
            });
        }

        async function extract(all) {
            if (busy) return;
            const files = hooks.files();
            const wanted = all ? [] : (checked.size > 0 ? Array.from(checked) : [hooks.picked()].filter(Boolean));
            const { paths, skipped } = Extract.selectEntries(files, wanted, all);
            if (paths.length === 0) {
                say(t('Nothing to extract: no file is selected, or the selected items cannot be extracted.') + describeSkipped(skipped));
                return;
            }
            busy = true;
            cancelled = false;
            updateButtons();
            try {
                say(t('Reading {count} file(s)...', { count: paths.length }));
                const read = await Extract.readEntries(paths, {
                    read: (path, max) => hooks.readEntry(path, max),
                    sizeOf: (path) => (typeof files[path].size === 'number' ? files[path].size : null),
                    isCancelled: () => cancelled,
                    onProgress: (done, total) => say(t('Reading {done} of {total}...', { done, total })),
                    yieldNow: () => new Promise((resolve) => win.setTimeout(resolve, 0)),
                });
                const unreadable = skipped.concat(read.skipped);
                if (read.cancelled) { say(t('Extraction was cancelled. Nothing was written.')); return; }
                if (read.items.length === 0) { say(t('Nothing could be read from the selection.') + describeSkipped(unreadable)); return; }
                say(t('Waiting for the place to save...'));
                const answer = waitForResult();
                ctx.postMessage({ type: 'extractArchive', archiveName: hooks.archiveName(), entries: read.items });
                const outcome = await answer;
                say(resultText(outcome, unreadable));
            } catch (error) {
                say(t('Extraction failed: {reason}', { reason: String((error && error.message) || error) }));
            } finally {
                if (waiting) { win.removeEventListener('message', waiting); waiting = null; }
                busy = false;
                updateButtons();
            }
        }

        /** Connects the buttons and the search box. Safe to call on every render: it binds once. */
        function bind() {
            if (bound) return;
            bound = true;
            $('zip-search').addEventListener('input', applyFilter);
            $('zip-extract-selected').addEventListener('click', () => { void extract(false); });
            $('zip-extract-all').addEventListener('click', () => { void extract(true); });
            $('zip-extract-cancel').addEventListener('click', () => { cancelled = true; });
        }

        return { bind, reset, checkbox, applyFilter, updateButtons, say, extract, checked: () => checked };
    }

    return { createExtractUi };
});
