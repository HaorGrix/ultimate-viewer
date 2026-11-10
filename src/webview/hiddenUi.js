/* Hidden-content inspector in the page: the toolbar button with its count, the optional banner, and the side panel that lists what was found.
 *
 * The scanners (webview/hidden/*) read the bytes of the file, never run anything from it and never use the network; the report stays on this computer
 * until the person chooses to save it (through the same exportFile message as every other export).
 *
 * The scan starts after the file is drawn, in small slices, and can be cancelled. The panel keeps its own copy of the bytes for files up to 64 MB,
 * because a viewer can take the original buffer away (pdf.js moves it to its worker).
 *
 * Needs UVHidden, UVHiddenModel, UVHiddenReport, UVHiddenCore, UVI18n and UVSkew. Classic script (window.UVHiddenUi). */
(function (root) {
    'use strict';

    const NEEDS = ['UVHidden', 'UVHiddenModel', 'UVHiddenReport', 'UVHiddenCore'];
    const RENDER_SLICE = 40;

    /** A yield that is not slowed down while the page is in a background tab (setTimeout can wait a whole second there). */
    function makeYield() {
        if (typeof root.MessageChannel !== 'function') return () => new Promise((resolve) => setTimeout(resolve, 0));
        const channel = new root.MessageChannel();
        const waiting = [];
        channel.port1.onmessage = () => { const next = waiting.shift(); if (next) next(); };
        return () => new Promise((resolve) => { waiting.push(resolve); channel.port2.postMessage(0); });
    }

    function create(options) {
        const doc = options.doc || root.document;
        const t = options.t;
        const $ = (id) => doc.getElementById(id);
        const button = $('global-tb-hidden');
        const badgeEl = $('global-tb-hidden-count');
        const nameEl = $('global-tb-hidden-name');
        const panel = $('uv-hidden-panel');
        const titleEl = $('uv-hidden-title');
        const statusEl = $('uv-hidden-status');
        const listEl = $('uv-hidden-list');
        const coverageEl = $('uv-hidden-coverage');
        const coverageBody = $('uv-hidden-coverage-body');
        const banner = $('uv-hidden-banner');
        const bannerText = $('uv-hidden-banner-text');
        const copyReport = $('uv-hidden-copy-report');
        const saveReport = $('uv-hidden-save-report');
        const scanAgain = $('uv-hidden-scan');
        const cancelScan = $('uv-hidden-cancel');
        const yieldNow = makeYield();

        let renderSeq = 0;
        const state = { epoch: 0, status: 'idle', result: null, snapshot: null, mode: 'badge', cancel: null, dismissed: false, message: '', saving: false, size: 0, tooLarge: false };

        const lib = () => {
            root.UVSkew.need(root, NEEDS);
            return { H: root.UVHidden, M: root.UVHiddenModel, R: root.UVHiddenReport, C: root.UVHiddenCore };
        };

        // ---- the button ------------------------------------------------------------------

        function paintButton() {
            const { M } = lib();
            const result = state.status === 'done' ? state.result : null;
            const info = M.badge(result);
            // The name comes from the button's own text (the visible word plus the spoken count), so the visible label is part of it.
            const name = M.buttonName(t, state.status === 'scanning' ? 'scanning' : state.status === 'done' ? 'done' : 'idle', result);
            nameEl.textContent = name.slice(t('Hidden').length).trim();
            button.title = name;
            badgeEl.className = 'uv-hidden-badge sev-' + info.severity + (state.status === 'scanning' ? ' scanning' : '');
            badgeEl.textContent = state.status === 'scanning' ? '...' : info.text;
            badgeEl.classList.toggle('hidden', state.status !== 'scanning' && !info.text);
        }

        function paintBanner() {
            const result = state.result;
            const show = state.mode === 'banner' && state.status === 'done' && result && result.counts.suspicious > 0 && !state.dismissed;
            banner.classList.toggle('hidden', !show);
            if (show) bannerText.textContent = t('This file has {count} suspicious hidden items, such as text a person cannot see that is worded as an instruction to an AI agent.', { count: result.counts.suspicious });
            else bannerText.textContent = '';
        }

        // ---- the panel -------------------------------------------------------------------

        function el(tag, className, text) {
            const node = doc.createElement(tag);
            if (className) node.className = className;
            if (text !== undefined) node.textContent = text;
            return node;
        }

        function copyText(text) {
            if (root.navigator && root.navigator.clipboard && root.navigator.clipboard.writeText) {
                return root.navigator.clipboard.writeText(text).catch(() => legacyCopy(text));
            }
            return Promise.resolve(legacyCopy(text));
        }

        function legacyCopy(text) {
            const area = doc.createElement('textarea');
            area.value = text;
            area.setAttribute('readonly', '');
            area.style.cssText = 'position:fixed;left:-9999px;top:0;';
            doc.body.appendChild(area);
            area.select();
            try {
                if (!doc.execCommand('copy')) throw new Error('copy failed');
            } finally {
                area.remove();
            }
        }

        function say(text) { statusEl.textContent = text; }

        function canGoTo() {
            if (typeof root.UVRegistry.goTo === 'function') return true;
            const active = options.getActive();
            return Boolean(active && typeof active.goTo === 'function');
        }

        /** Asks the viewer to show a location through the registry's goTo hook. Returns false when no viewer can. */
        function goTo(finding) {
            const ctx = options.getCtx();
            try {
                if (typeof root.UVRegistry.goTo === 'function') { Promise.resolve(root.UVRegistry.goTo(ctx, finding.location)).catch((e) => say(t('Could not go to this location: {reason}', { reason: String(e && e.message || e) }))); return true; }
                const active = options.getActive();
                if (active && typeof active.goTo === 'function') { Promise.resolve(active.goTo(ctx, finding.location)).catch((e) => say(t('Could not go to this location: {reason}', { reason: String(e && e.message || e) }))); return true; }
            } catch (error) {
                say(t('Could not go to this location: {reason}', { reason: String(error && error.message || error) }));
            }
            return false;
        }

        function findingText(finding) {
            const { C } = lib();
            return [t(C.CATEGORIES[finding.category] || finding.category) + ' (' + t(lib().M.SEVERITY_LABEL[finding.severity]) + ')', finding.where, finding.summary, finding.excerpt ? '"' + finding.excerpt + '"' : '', finding.detail || ''].filter(Boolean).join('\n');
        }

        function itemElement(finding, goAvailable) {
            const li = el('li', 'uv-hidden-item');
            li.appendChild(el('p', 'uv-hidden-where', finding.where || t('Document')));
            li.appendChild(el('p', 'uv-hidden-text', finding.summary));
            if (finding.excerpt) li.appendChild(el('code', 'uv-hidden-excerpt', finding.excerpt));
            if (finding.detail) {
                const details = el('details', 'uv-hidden-detail');
                details.appendChild(el('summary', '', t('More about this')));
                details.appendChild(el('p', '', finding.detail));
                li.appendChild(details);
            }
            const row = el('div', 'uv-hidden-buttons');
            if (goAvailable) {
                const go = el('button', 'tb-btn', t('Go to'));
                go.type = 'button';
                go.setAttribute('aria-label', t('Go to {place}', { place: finding.where }));
                go.addEventListener('click', () => { if (!goTo(finding)) say(t('This viewer cannot jump to {place}.', { place: finding.where })); });
                row.appendChild(go);
            }
            const copy = el('button', 'tb-btn', t('Copy'));
            copy.type = 'button';
            copy.setAttribute('aria-label', t('Copy this finding'));
            copy.addEventListener('click', () => { copyText(findingText(finding)).then(() => say(t('Copied')), () => say(t('Could not copy'))); });
            row.appendChild(copy);
            li.appendChild(row);
            return li;
        }

        function renderEmpty(result) {
            const { M } = lib();
            const box = el('div', 'uv-hidden-empty');
            box.appendChild(el('p', '', t('No hidden content found.')));
            const covered = M.coveredList(result);
            if (covered.length) {
                box.appendChild(el('p', '', t('This check covers:')));
                const ul = el('ul');
                covered.forEach((c) => ul.appendChild(el('li', '', c)));
                box.appendChild(ul);
            }
            box.appendChild(el('p', '', t('This is a list of what was looked for, not proof that a file is safe. Open "What this check covers and what it cannot see" below.')));
            listEl.appendChild(box);
        }

        function renderCoverage(result) {
            coverageBody.textContent = '';
            for (const entry of result.coverage || []) {
                coverageBody.appendChild(el('p', 'uv-hidden-cov-title', entry.scanner));
                for (const [label, items] of [[t('Checked'), entry.checked], [t('Not checked'), entry.notChecked]]) {
                    if (!items.length) continue;
                    coverageBody.appendChild(el('p', '', label + ':'));
                    const ul = el('ul');
                    items.forEach((x) => ul.appendChild(el('li', '', x)));
                    coverageBody.appendChild(ul);
                }
            }
            if (result.skipped) coverageBody.appendChild(el('p', '', result.skipped));
        }

        async function renderList(seq) {
            const { M, C } = lib();
            const result = state.result;
            listEl.textContent = '';
            coverageEl.classList.toggle('hidden', !result);
            if (!result) return;
            renderCoverage(result);
            if (!result.counts.total) { renderEmpty(result); return; }
            const goAvailable = canGoTo();
            let made = 0;
            for (const group of M.groupFindings(result.findings)) {
                const section = el('section', 'uv-hidden-group sev-' + group.severity);
                section.appendChild(el('h3', '', t(M.SEVERITY_LABEL[group.severity]) + ' (' + group.count + ')'));
                listEl.appendChild(section);
                for (const cat of group.categories) {
                    section.appendChild(el('h4', '', t(C.CATEGORIES[cat.category] || cat.category) + ' (' + cat.items.length + ')'));
                    const ul = el('ul');
                    section.appendChild(ul);
                    for (const finding of cat.items) {
                        ul.appendChild(itemElement(finding, goAvailable));
                        if (++made % RENDER_SLICE === 0) { await yieldNow(); if (seq !== renderSeq) return; }
                    }
                }
            }
        }

        function paintPanel() {
            const { M } = lib();
            const seq = ++renderSeq;
            const scanning = state.status === 'scanning';
            cancelScan.classList.toggle('hidden', !scanning);
            scanAgain.classList.toggle('hidden', scanning);
            scanAgain.disabled = false;
            scanAgain.textContent = state.status === 'idle' || state.status === 'skipped' ? t('Scan this file') : t('Scan again');
            copyReport.disabled = state.status !== 'done';
            saveReport.disabled = state.status !== 'done';
            if (scanning) say(t('Scanning for hidden content...'));
            else if (state.status === 'done') say(M.summaryText(t, state.result, options.getFile().sensitive === true));
            else if (state.status === 'skipped') say(state.message);
            else say(state.message || t('This file has not been scanned yet.'));
            if (state.status !== 'done') { listEl.textContent = ''; coverageEl.classList.add('hidden'); if (state.result) { coverageEl.classList.remove('hidden'); renderCoverage(state.result); } }
            else void renderList(seq);
        }

        function refresh() {
            paintButton();
            paintBanner();
            if (!panel.classList.contains('hidden')) paintPanel();
        }

        function openPanel() {
            panel.style.top = ($('viewer-header').offsetHeight + (banner.classList.contains('hidden') ? 0 : banner.offsetHeight)) + 'px';
            panel.classList.remove('hidden');
            button.setAttribute('aria-expanded', 'true');
            paintPanel();
            titleEl.focus();
        }

        function closePanel(restoreFocus) {
            panel.classList.add('hidden');
            button.setAttribute('aria-expanded', 'false');
            if (restoreFocus) button.focus();
        }

        // ---- scanning --------------------------------------------------------------------

        function loadFflate() {
            if (root.fflate) return Promise.resolve();
            return new Promise((resolve) => {
                const s = doc.createElement('script');
                s.src = new root.URL((root.__uvLibBase || 'libs/') + 'fflate.min.js', root.location.href).href;
                s.onload = () => resolve();
                s.onerror = () => resolve();
                doc.head.appendChild(s);
            });
        }

        function bytesToScan() {
            if (state.snapshot) return state.snapshot;
            const file = options.getFile();
            return file.bytes && file.bytes.byteLength > 0 ? file.bytes : null;
        }

        async function runScan() {
            const { H } = lib();
            const epoch = state.epoch;
            const file = options.getFile();
            const bytes = bytesToScan();
            if (!bytes) {
                state.status = 'skipped';
                state.result = null;
                state.message = file.resourceUri ? t('This file is streamed from disk, so it was not scanned.') : t('The file is no longer in memory. Use Refresh to load it again, then scan.');
                refresh();
                return;
            }
            const token = { cancelled: false };
            state.cancel = token;
            state.status = 'scanning';
            state.result = null;
            state.dismissed = false;
            refresh();
            let result;
            try {
                await loadFflate();
                result = await H.scan(
                    { bytes, name: file.originalName || file.name, ext: file.originalExt, libs: { JSZip: root.JSZip, fflate: root.fflate, XLSX: root.XLSX } },
                    { isCancelled: () => token.cancelled || epoch !== state.epoch, yieldFn: yieldNow, sliceMs: 12 },
                );
            } catch (error) {
                if (epoch !== state.epoch) return;
                state.status = 'skipped';
                state.result = null;
                state.message = t('The scan could not finish: {reason}', { reason: String(error && error.message || error) });
                if (root.console) root.console.warn('Hidden-content scan failed:', error);
                refresh();
                return;
            }
            if (epoch !== state.epoch) return;
            state.cancel = null;
            state.status = 'done';
            state.result = result;
            refresh();
        }

        function scheduleScan(epoch) {
            setTimeout(() => { if (epoch === state.epoch && state.status === 'idle') void runScan(); }, 0);
        }

        // ---- events from the shell ---------------------------------------------------------

        /** A new document is arriving: forget the last one and take a private copy of the bytes before any viewer can take them. */
        function documentStarted(file, mode) {
            const { M } = lib();
            state.epoch++;
            if (state.cancel) state.cancel.cancelled = true;
            state.cancel = null;
            state.status = 'idle';
            state.result = null;
            state.dismissed = false;
            state.message = '';
            state.mode = M.parseMode(mode);
            state.size = file.bytes ? file.bytes.byteLength : 0;
            state.tooLarge = false;
            state.snapshot = file.bytes && file.bytes.byteLength <= M.SNAPSHOT_MAX_BYTES ? file.bytes.slice() : null;
            button.classList.add('hidden');
            banner.classList.add('hidden');
            closePanel(false);
            listEl.textContent = '';
            paintButton();
        }

        /** The file is on screen: show the button and, depending on the setting and the size, start the scan. */
        function documentReady() {
            const { M } = lib();
            const file = options.getFile();
            button.classList.remove('hidden');
            const decision = M.autoScanDecision({ mode: state.mode, size: state.size, hasBytes: Boolean(state.snapshot || (file.bytes && file.bytes.byteLength > 0)) });
            if (decision === 'streamed') {
                state.status = 'skipped';
                state.message = t('This file is streamed from disk, so it was not scanned.');
            } else if (decision === 'wait-large') {
                state.tooLarge = true;
                state.message = t('This file is larger than {mb} MB, so it was not scanned automatically. Press Scan this file to scan it.', { mb: Math.round(M.AUTO_SCAN_MAX_BYTES / 1048576) });
            } else if (decision === 'off') {
                state.message = t('Automatic scanning is off. Press Scan this file to scan it.');
            } else scheduleScan(state.epoch);
            refresh();
        }

        // ---- wiring ------------------------------------------------------------------------

        button.addEventListener('click', () => { if (panel.classList.contains('hidden')) openPanel(); else closePanel(true); });
        $('uv-hidden-close').addEventListener('click', () => closePanel(true));
        panel.addEventListener('keydown', (event) => { if (event.key === 'Escape') { event.stopPropagation(); closePanel(true); } });
        scanAgain.addEventListener('click', () => { if (state.status !== 'scanning') { state.status = 'idle'; void runScan(); } });
        cancelScan.addEventListener('click', () => { if (state.cancel) state.cancel.cancelled = true; });
        $('uv-hidden-banner-open').addEventListener('click', () => openPanel());
        $('uv-hidden-banner-dismiss').addEventListener('click', () => { state.dismissed = true; paintBanner(); button.focus(); });
        copyReport.addEventListener('click', () => {
            const { R } = lib();
            if (!state.result) return;
            copyText(R.toMarkdown(state.result)).then(() => say(t('Report copied as Markdown.')), () => say(t('Could not copy')));
        });
        saveReport.addEventListener('click', () => {
            const { R, M } = lib();
            if (!state.result) return;
            const file = options.getFile();
            const data = new TextEncoder().encode(R.toMarkdown(state.result));
            const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
            state.saving = true;
            options.post({ type: 'exportFile', name: M.reportFileName(file.originalName || file.name), format: 'md', data: buffer }, [buffer]);
        });
        root.addEventListener('message', (event) => {
            const m = event.data;
            if (!m || typeof m !== 'object' || !state.saving) return;
            if (m.type === 'exportSaved') { state.saving = false; say(t('Saved {name}', { name: String(m.name || '') })); } else if (m.type === 'exportCancelled') { state.saving = false; say(t('Export cancelled.')); }
        });

        return {
            documentStarted, documentReady,
            /** For tests and for other features: the last result, or null. */
            get result() { return state.result; },
            get status() { return state.status; },
            scan: runScan,
            open: openPanel,
            close: closePanel,
        };
    }

    root.UVHiddenUi = { create };
})(typeof self !== 'undefined' ? self : this);
