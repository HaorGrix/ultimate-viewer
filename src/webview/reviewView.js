/* Review changes: the "Changes" toolbar button with its count chip, and the panel that lists what changed against a
 * chosen earlier version, with Accept, Revert, Undo revert, Copy as unified diff and Copy summary.
 *
 * The host does the comparing (src/review) and sends small capped structures; this file only draws them. For pictures
 * the host sends the baseline file and the page compares pixels on a canvas (UVReviewCore.pixelDiff).
 * Nothing leaves the machine: the only messages are reviewCompare, reviewAccept, reviewRevert, reviewUndoRevert and
 * reviewImage to the host.
 *
 * Classic script (window.UVReviewView). Colours come only from --uv-* tokens (reviewView.css). */
(function (root) {
    'use strict';

    const BASELINES = [
        { kind: 'previous', label: 'Previous version' },
        { kind: 'git', label: 'Git HEAD' },
        { kind: 'saved', label: 'Last saved' },
    ];

    /**
     * @param {object} o  win, doc, t(key, vars), host (element the button goes into), getEntry(), getContext(), post(message)
     */
    function create(o) {
        const { doc, t, post } = o;
        const Core = o.win.UVReviewCore;
        const make = (tag, className, attrs) => {
            const node = doc.createElement(tag);
            if (className) node.className = className;
            Object.keys(attrs || {}).forEach((k) => { if (k === 'text') node.textContent = attrs[k]; else node.setAttribute(k, attrs[k]); });
            return node;
        };

        let state = null;
        let baseline = 'previous';
        let open = false;
        let marksStyle = null;
        let imageState = null;
        let returnFocus = null;
        let chipText = '';

        // ---- toolbar button and live region ---------------------------------------------------
        const button = make('button', 'tb-btn uv-review-btn hidden', { type: 'button', id: 'global-tb-review', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' });
        const buttonLabel = make('span', 'uv-review-label', { text: t('Changes') });
        const chip = make('span', 'uv-review-chip hidden', { id: 'uv-review-chip' });
        button.append(buttonLabel, chip);
        button.title = t('Review what changed in this file');
        o.host.insertBefore(button, o.host.firstChild);
        const live = make('span', 'uv-review-live', { id: 'uv-review-live', role: 'status', 'aria-live': 'polite' });
        o.host.parentNode.appendChild(live);

        // ---- panel ----------------------------------------------------------------------------
        const panel = make('section', 'uv-review hidden', { id: 'uv-review', role: 'dialog', 'aria-label': t('Review changes'), tabindex: '-1' });
        const head = make('div', 'uv-review-head');
        head.appendChild(make('h2', 'uv-review-title', { text: t('Review changes'), id: 'uv-review-title' }));
        const closeBtn = make('button', 'uv-review-btn2', { type: 'button', id: 'uv-review-close', text: t('Close') });
        head.appendChild(closeBtn);
        const chooser = make('div', 'uv-review-row');
        const chooserLabel = make('label', null, { for: 'uv-review-baseline', text: t('Compare with') });
        const select = make('select', 'uv-review-select', { id: 'uv-review-baseline' });
        chooser.append(chooserLabel, select);
        const headline = make('p', 'uv-review-headline', { id: 'uv-review-headline' });
        const notice = make('p', 'uv-review-notice hidden', { id: 'uv-review-notice', role: 'status' });
        const body = make('div', 'uv-review-body', { id: 'uv-review-body' });
        const imageBox = make('div', 'uv-review-image hidden', { id: 'uv-review-image' });
        const actions = make('div', 'uv-review-row uv-review-actions');
        const act = (id, text) => { const b = make('button', 'uv-review-btn2', { type: 'button', id, text: t(text) }); actions.appendChild(b); return b; };
        const acceptBtn = act('uv-review-accept', 'Accept');
        const revertBtn = act('uv-review-revert', 'Revert to baseline');
        const undoBtn = act('uv-review-undo', 'Undo revert');
        const diffBtn = act('uv-review-copy-diff', 'Copy as unified diff');
        const sumBtn = act('uv-review-copy-summary', 'Copy summary');
        const clearBtn = act('uv-review-clear', 'Clear highlights');
        panel.append(head, chooser, headline, notice, body, imageBox, actions);
        doc.body.appendChild(panel);

        const NOTICES = {
            accepted: 'This version is now the baseline.',
            reverted: 'The file was reverted. You can undo this.',
            undone: 'The revert was undone.',
            'unsaved-edits': 'Save or discard your edits first.',
            'baseline-missing': 'That version is not available.',
            'changed-again': 'The file changed on disk meanwhile. Nothing was written.',
            cancelled: 'Nothing was changed.',
            failed: 'This could not be done.',
            'no-backup': 'There is nothing to undo.',
        };

        // ---- helpers --------------------------------------------------------------------------
        const summary = () => (state && state.summary && state.baseline === baseline ? state.summary : null);
        const say = (text) => { live.textContent = ''; live.textContent = text; };

        function clearMarks() {
            if (marksStyle) { marksStyle.remove(); marksStyle = null; }
        }

        function activeSheetName() {
            const tab = doc.querySelector('#sheet-tabs .tab.active');
            return tab ? tab.textContent.trim() : '';
        }

        function applyMarks() {
            clearMarks();
            const s = summary();
            if (!s || !s.marks || !s.marks.length) return;
            const active = activeSheetName();
            const entry = s.marks.find((m) => m.sheet === active) || (s.marks.length === 1 && s.marks[0].sheet === '' ? s.marks[0] : null);
            if (!entry) return;
            const css = Core.markStyle(entry.cells);
            if (!css) return;
            marksStyle = make('style', null, { id: 'uv-review-marks' });
            marksStyle.textContent = css;
            doc.head.appendChild(marksStyle);
        }
        doc.addEventListener('click', (e) => {
            if (e.target && e.target.closest && e.target.closest('#sheet-tabs')) o.win.setTimeout(applyMarks, 0);
        }, true);

        function goTo(place, item) {
            const entry = o.getEntry();
            try {
                if (entry && typeof entry.goTo === 'function') { entry.goTo(o.getContext(), place); return; }
            } catch (error) {
                console.warn('[UltimateViewer] Go to failed:', error);
            }
            say(Core.formatPlace(item));
        }

        function renderOptions() {
            select.textContent = '';
            const infos = (state && state.baselines) || [];
            BASELINES.forEach((b) => {
                const info = infos.find((i) => i.kind === b.kind);
                const available = Boolean(info && info.available);
                const option = make('option', null, { value: b.kind, text: t(b.label) + (available ? '' : ' (' + t('not available') + ')') });
                if (!available) option.disabled = true;
                if (b.kind === baseline) option.selected = true;
                select.appendChild(option);
            });
        }

        function groupHeading(g) {
            const area = { lines: 'Lines', keys: 'Keys', cells: 'Cells', rows: 'Rows', sheets: 'Sheets', pages: 'Pages', slides: 'Slides', paragraphs: 'Paragraphs', entries: 'Entries', tables: 'Tables', schema: 'Schema', bytes: 'Byte ranges', image: 'Picture', file: 'File' }[g.area] || 'Changes';
            return t(area) + (g.label ? ': ' + g.label : '') + ' (' + g.total + ')';
        }

        function renderGroups(s) {
            body.textContent = '';
            if (!s) return;
            s.groups.forEach((g) => {
                const section = make('section', 'uv-review-group');
                section.appendChild(make('h3', 'uv-review-group-title', { text: groupHeading(g) }));
                const list = make('ul', 'uv-review-list');
                g.items.forEach((item) => {
                    const li = make('li', 'uv-review-item uv-review-' + item.change);
                    const mark = { added: '+', removed: '-', changed: '~' }[item.change];
                    const line = make('div', 'uv-review-line');
                    line.appendChild(make('span', 'uv-review-mark', { text: mark, 'aria-label': t(item.change === 'added' ? 'Added' : item.change === 'removed' ? 'Removed' : 'Changed') }));
                    if (item.place) {
                        const go = make('button', 'uv-review-go', { type: 'button', text: item.location });
                        go.title = t('Go to this change');
                        go.addEventListener('click', () => goTo(item.place, item));
                        line.appendChild(go);
                    } else {
                        line.appendChild(make('span', 'uv-review-where', { text: item.location }));
                    }
                    li.appendChild(line);
                    if (item.before !== undefined) li.appendChild(make('pre', 'uv-review-before', { text: item.before, 'aria-label': t('Before') }));
                    if (item.after !== undefined) li.appendChild(make('pre', 'uv-review-after', { text: item.after, 'aria-label': t('After') }));
                    list.appendChild(li);
                });
                section.appendChild(list);
                if (g.total > g.items.length) section.appendChild(make('p', 'uv-review-more', { text: t('Showing {shown} of {total}.', { shown: String(g.items.length), total: String(g.total) }) }));
                body.appendChild(section);
            });
        }

        function render() {
            renderOptions();
            const s = summary();
            const enabled = Boolean(state && state.enabled);
            button.classList.toggle('hidden', !enabled);
            clearMarks();
            if (!enabled) chipText = '';
            notice.classList.add('hidden');
            if (state && state.notice) {
                notice.textContent = t(NOTICES[state.notice.code] || 'This could not be done.') + (state.notice.detail ? ' ' + state.notice.detail : '');
                notice.classList.remove('hidden');
            }
            let text;
            if (!s) text = state && state.summary ? '' : t('Choose a version to compare with.');
            else if (s.status === 'identical') text = t('No changes against this version.');
            else if (s.status === 'too-large') text = t('Too large to compare.') + ' ' + t('Limit: {cap} {unit}.', { cap: String(s.cap), unit: s.capUnit || '' });
            else if (s.status === 'failed' || s.status === 'unsupported') text = t('Could not compare: {reason}', { reason: s.message || '' });
            else text = Core.headlineText(s.headline, t) + (s.partial ? ' ' + t('Only the start of the document was compared.') : '') + (s.trimmed ? ' ' + t('The list is shortened.') : '');
            headline.textContent = text;
            renderGroups(s && s.status === 'changed' ? s : null);
            if (s && s.status === 'changed' && s.message) body.appendChild(make('p', 'uv-review-more', { text: t(s.message) }));
            const changed = Boolean(s && s.status === 'changed');
            diffBtn.classList.toggle('hidden', !(changed && s.unified));
            sumBtn.classList.toggle('hidden', !changed);
            clearBtn.classList.toggle('hidden', !(changed && s.marks && s.marks.length));
            acceptBtn.disabled = !enabled;
            revertBtn.disabled = !(state && (state.baselines || []).some((b) => b.kind === baseline && b.available));
            undoBtn.classList.toggle('hidden', !(state && state.undoRevert));
            if (changed) applyMarks();
            renderChip();
            if (open && changed && s.image) requestImage(); else imageBox.classList.add('hidden');
        }

        /** The chip follows the newest comparison: a count while there are changes, nothing once they are gone or accepted. */
        function renderChip() {
            chip.classList.toggle('hidden', !chipText);
            chip.textContent = chipText;
            button.setAttribute('aria-label', t('Changes') + (chipText ? ': ' + chipText : ''));
        }

        // ---- picture comparison ----------------------------------------------------------------
        function decode(blob) {
            return new Promise((resolve, reject) => {
                const url = o.win.URL.createObjectURL(blob);
                const img = new o.win.Image();
                img.onload = () => { o.win.URL.revokeObjectURL(url); resolve(img); };
                img.onerror = () => { o.win.URL.revokeObjectURL(url); reject(new Error(t('The picture could not be decoded.'))); };
                img.src = url;
            });
        }

        function pixels(img) {
            const c = doc.createElement('canvas');
            c.width = img.naturalWidth;
            c.height = img.naturalHeight;
            const ctx = c.getContext('2d', { willReadFrequently: true });
            ctx.drawImage(img, 0, 0);
            return { canvas: c, data: ctx.getImageData(0, 0, c.width, c.height) };
        }

        async function currentBlob() {
            const f = o.getContext().fileData;
            if (f.bytes) return new o.win.Blob([f.bytes]);
            if (f.resourceUri) return (await o.win.fetch(f.resourceUri)).blob();
            throw new Error(t('The picture is not available.'));
        }

        function requestImage() {
            imageState = { baseline, token: (imageState ? imageState.token : 0) + 1 };
            imageBox.classList.remove('hidden');
            imageBox.textContent = t('Comparing pictures...');
            post({ type: 'reviewImage', baseline });
        }

        async function drawImages(message) {
            if (!imageState || message.baseline !== imageState.baseline) return;
            const token = imageState.token;
            imageBox.textContent = '';
            if (!message.base64) {
                imageBox.textContent = message.reason === 'too-large' ? t('The earlier picture is too large to compare here.') : t('That version is not available.');
                return;
            }
            try {
                const bin = o.win.atob(message.base64);
                const bytes = new Uint8Array(bin.length);
                for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
                const [oldImg, newImg] = await Promise.all([decode(new o.win.Blob([bytes])), currentBlob().then(decode)]);
                if (!imageState || imageState.token !== token) return;
                const a = pixels(oldImg);
                const b = pixels(newImg);
                const diff = Core.pixelDiff(a.data, b.data);
                if (!diff.ok) { imageBox.textContent = t('Too large to compare.') + ' ' + t('Limit: {cap} {unit}.', { cap: String(diff.cap), unit: t('pixels') }); return; }
                showImages(a.canvas, b.canvas, diff);
            } catch (error) {
                imageBox.textContent = t('Could not compare: {reason}', { reason: error instanceof Error ? error.message : String(error) });
            }
        }

        function showImages(oldCanvas, newCanvas, diff) {
            const pct = diff.total ? (diff.changed * 100 / diff.total) : 0;
            imageBox.appendChild(make('p', 'uv-review-stat', { id: 'uv-review-pixels', text: t('Changed pixels: {count} ({percent}%)', { count: String(diff.changed), percent: pct.toFixed(pct < 1 && diff.changed ? 3 : 1) }) }));
            const modes = make('div', 'uv-review-row', { role: 'group', 'aria-label': t('Picture view') });
            const stage = make('div', 'uv-review-stage', { id: 'uv-review-stage' });
            const slider = make('input', 'uv-review-slider', { type: 'range', min: '0', max: '100', value: '50', id: 'uv-review-slider', 'aria-label': t('Swipe position') });
            const heat = doc.createElement('canvas');
            heat.width = diff.width;
            heat.height = diff.height;
            heat.getContext('2d').putImageData(new o.win.ImageData(diff.heat, diff.width, diff.height), 0, 0);
            const copy = (src, label) => { const c = doc.createElement('canvas'); c.width = diff.width; c.height = diff.height; c.getContext('2d').drawImage(src, 0, 0); c.className = 'uv-review-canvas'; c.setAttribute('role', 'img'); c.setAttribute('aria-label', label); return c; };
            const oldC = copy(oldCanvas, t('Earlier picture'));
            const newC = copy(newCanvas, t('Current picture'));
            heat.className = 'uv-review-canvas uv-review-heat';
            heat.setAttribute('role', 'img');
            heat.setAttribute('aria-label', t('Difference heat map'));
            let mode = 'side';
            const draw = () => {
                stage.textContent = '';
                stage.dataset.mode = mode;
                slider.classList.toggle('hidden', mode !== 'swipe');
                if (mode === 'side') {
                    const l = make('figure', 'uv-review-fig'); l.append(oldC, make('figcaption', null, { text: t('Earlier') }));
                    const r = make('figure', 'uv-review-fig'); r.append(newC, make('figcaption', null, { text: t('Current') }));
                    stage.append(l, r);
                } else if (mode === 'swipe') {
                    const box = make('div', 'uv-review-swipe');
                    box.append(newC, oldC);
                    oldC.style.clipPath = 'inset(0 ' + (100 - Number(slider.value)) + '% 0 0)';
                    stage.appendChild(box);
                } else {
                    const box = make('div', 'uv-review-swipe');
                    box.append(newC, heat);
                    stage.appendChild(box);
                }
                modeButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
            };
            const modeButtons = [['side', 'Side by side'], ['swipe', 'Swipe'], ['heat', 'Difference']].map(([m, label]) => {
                const b = make('button', 'uv-review-btn2', { type: 'button', text: t(label), 'aria-pressed': 'false' });
                b.dataset.mode = m;
                b.addEventListener('click', () => { mode = m; draw(); });
                modes.appendChild(b);
                return b;
            });
            slider.addEventListener('input', () => { oldC.style.clipPath = 'inset(0 ' + (100 - Number(slider.value)) + '% 0 0)'; });
            imageBox.append(modes, slider, stage);
            draw();
        }

        // ---- panel open and close ---------------------------------------------------------------
        function openPanel() {
            if (!state || !state.enabled) return;
            returnFocus = doc.activeElement;
            open = true;
            panel.classList.remove('hidden');
            button.setAttribute('aria-expanded', 'true');
            const info = (state.baselines || []).find((b) => b.kind === baseline && b.available) || (state.baselines || []).find((b) => b.available);
            if (info) baseline = info.kind;
            if (!(state.summary && state.baseline === baseline) && info) post({ type: 'reviewCompare', baseline });
            render();
            select.focus();
        }

        function closePanel() {
            open = false;
            panel.classList.add('hidden');
            button.setAttribute('aria-expanded', 'false');
            imageState = null;
            if (returnFocus && returnFocus.focus) returnFocus.focus(); else button.focus();
        }

        button.addEventListener('click', () => (open ? closePanel() : openPanel()));
        closeBtn.addEventListener('click', closePanel);
        panel.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePanel(); return; }
            if (e.key !== 'Tab') return;
            const items = Array.from(panel.querySelectorAll('button:not(.hidden):not(:disabled), select, input:not(.hidden)'));
            if (!items.length) return;
            const first = items[0];
            const last = items[items.length - 1];
            if (e.shiftKey && doc.activeElement === first) { e.preventDefault(); last.focus(); }
            else if (!e.shiftKey && doc.activeElement === last) { e.preventDefault(); first.focus(); }
        });
        select.addEventListener('change', () => { baseline = select.value; post({ type: 'reviewCompare', baseline }); headline.textContent = t('Comparing...'); });
        acceptBtn.addEventListener('click', () => { chipText = ''; renderChip(); post({ type: 'reviewAccept' }); });
        revertBtn.addEventListener('click', () => post({ type: 'reviewRevert', baseline }));
        undoBtn.addEventListener('click', () => post({ type: 'reviewUndoRevert' }));
        clearBtn.addEventListener('click', clearMarks);

        async function copy(text, done) {
            try {
                await o.win.navigator.clipboard.writeText(text);
                notice.textContent = t(done);
            } catch (error) {
                notice.textContent = t('Could not copy: {reason}', { reason: error instanceof Error ? error.message : String(error) });
            }
            notice.classList.remove('hidden');
        }
        diffBtn.addEventListener('click', () => { const s = summary(); if (s && s.unified) void copy(s.unified, 'Copied the unified diff.'); });

        function summaryText(s) {
            const lines = [Core.headlineText(s.headline, t)];
            s.groups.forEach((g) => {
                lines.push('', groupHeading(g));
                g.items.forEach((i) => {
                    lines.push('  ' + ({ added: '+', removed: '-', changed: '~' }[i.change]) + ' ' + i.location + (i.before !== undefined ? ' | ' + i.before.replace(/\s+/g, ' ') : '') + (i.after !== undefined ? ' -> ' + i.after.replace(/\s+/g, ' ') : ''));
                });
            });
            return lines.join('\n');
        }
        sumBtn.addEventListener('click', () => { const s = summary(); if (s) void copy(summaryText(s), 'Copied the summary.'); });

        // ---- messages from the host ---------------------------------------------------------------
        function receive(message) {
            if (message.type === 'reviewImageData') { void drawImages(message); return; }
            state = message;
            if (message.baseline) baseline = message.baseline;
            const s = message.summary;
            if (s) {
                const changed = s.status === 'changed';
                if (!message.auto) chipText = changed && chipText ? Core.headlineText(s.headline, t) : '';
                else chipText = changed && message.autoShowChip ? Core.headlineText(s.headline, t) : '';
            }
            render();
            if (message.auto && chipText) say(t('The file changed.') + ' ' + chipText);
        }

        /** Called when a new document (not a reload) starts: the earlier state belongs to another file. */
        function reset() {
            state = null;
            chipText = '';
            clearMarks();
            if (open) closePanel();
            button.classList.add('hidden');
        }

        return { receive, reset, open: openPanel, close: closePanel, isOpen: () => open };
    }

    root.UVReviewView = { create };
})(typeof self !== 'undefined' ? self : this);
