/* TIFF, PSD and ICNS viewers. They draw into the same pane as the image viewer (zoom, pan, details), add a page or
 * size picker, and decode off the page thread: TIFF and PSD run in a blob Worker that loads utif2 or ag-psd on demand
 * (no library is loaded for other files). Without Worker support the decode runs on the page thread instead.
 * The pure logic is in imgFormats.js. Loaded as a classic script (window.UVRasterView) and in Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.UVRasterView = factory();
        if (root.UVRegistry) root.UVRasterView.registerWith(root.UVRegistry, () => root);
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const LIBS = { tiff: { file: 'utif2.min.js', global: 'UTIF' }, psd: { file: 'ag-psd.min.js', global: 'AgPsd' } };

    /**
     * Runs one decode step. `scope` holds the library global (`UTIF` or `AgPsd`). Also stringified into the Worker,
     * so it must not use anything from the surrounding file.
     */
    function runOp(scope, m, state) {
        if (m.op === 'tiff-load') {
            state.buffer = m.buffer;
            state.ifds = scope.UTIF.decode(state.buffer);
            return { value: { pages: state.ifds.length } };
        }
        if (m.op === 'tiff-page') {
            const ifd = state.ifds && state.ifds[m.page];
            if (!ifd) throw new Error('That page does not exist.');
            scope.UTIF.decodeImage(state.buffer, ifd);
            const rgba = scope.UTIF.toRGBA8(ifd);
            return { value: { width: ifd.width, height: ifd.height, rgba: rgba.buffer }, transfer: [rgba.buffer] };
        }
        if (m.op === 'psd') {
            if (!state.canvasReady) {
                const make = (w, h) => {
                    if (typeof scope.OffscreenCanvas === 'function') return new scope.OffscreenCanvas(w, h);
                    const c = scope.document.createElement('canvas');
                    c.width = w;
                    c.height = h;
                    return c;
                };
                scope.AgPsd.initializeCanvas(make, undefined, (w, h) => new scope.ImageData(w, h));
                state.canvasReady = true;
            }
            const plain = (list) => (list || []).map((l) => ({ name: l.name, hidden: l.hidden, blendMode: l.blendMode, opacity: l.opacity, children: l.children ? plain(l.children) : undefined }));
            const psd = scope.AgPsd.readPsd(new Uint8Array(m.buffer), { skipLayerImageData: true, skipThumbnail: true, skipLinkedFilesData: true, useImageData: true, logMissingFeatures: false });
            const image = psd.imageData;
            if (!image || !image.data) return { value: { width: psd.width, height: psd.height, rgba: null, layers: plain(psd.children) } };
            const copy = new Uint8ClampedArray(image.data.length);
            copy.set(image.data);
            return { value: { width: image.width, height: image.height, rgba: copy.buffer, layers: plain(psd.children) }, transfer: [copy.buffer] };
        }
        throw new Error('Unknown decode step.');
    }

    function workerSource(libText) {
        return `${libText}
const state = {};
if (typeof window === 'undefined') self.window = self;
const run = ${runOp.toString()};
self.onmessage = (e) => {
  const m = e.data;
  try {
    const r = run(self, m, state);
    self.postMessage({ id: m.id, ok: true, value: r.value }, r.transfer || []);
  } catch (err) {
    self.postMessage({ id: m.id, ok: false, message: String((err && err.message) || err) });
  }
};`;
    }

    function createRasterView(ctx, win) {
        const F = win.UVImgFormats;
        const doc = win.document;
        const $ = (id) => doc.getElementById(id);
        const t = ctx.t;
        const urls = [];
        let worker = null;
        let workerKind = null;
        let local = null;
        let controls = null;
        let extra = null;
        let epoch = 0;
        let messageId = 0;
        let pendingZoom = null;
        let pendingIndex = null;
        let detailsBuilder = null;
        /** Rotate, crop, resize and save-as-new-file controls; absent when the editor scripts are not loaded (older cached pages). */
        const imageEdit = win.UVImageEditUi && win.UVImageEditCore ? win.UVImageEditUi.create(ctx, win) : null;

        const libTexts = new Map();

        function blobUrl(blob) {
            const url = win.URL.createObjectURL(blob);
            urls.push(url);
            return url;
        }
        function releaseUrls() {
            for (const url of urls.splice(0)) win.URL.revokeObjectURL(url);
        }
        function stopWorker() {
            if (worker) worker.terminate();
            worker = null;
            workerKind = null;
            local = null;
        }

        function destroy() {
            epoch++;
            if (imageEdit) imageEdit.destroy();
            stopWorker();
            if (controls) { controls.destroy(); controls = null; }
            if (extra) { extra.remove(); extra = null; }
            const message = $('raster-message');
            if (message) message.remove();
            const img = $('image-preview');
            if (img) { img.onload = null; img.onerror = null; img.classList.remove('hidden'); }
            const panel = $('img-details');
            if (panel) panel.textContent = '';
            detailsBuilder = null;
            releaseUrls();
        }

        function libUrl(name) {
            return new win.URL((win.__uvLibBase || 'libs/') + name, win.location.href).href;
        }

        function loadScript(url) {
            return new Promise((resolve, reject) => {
                const el = doc.createElement('script');
                el.src = url;
                el.onload = resolve;
                el.onerror = () => reject(new Error('A decoder library could not be loaded.'));
                doc.head.appendChild(el);
            });
        }

        /** The page fetches the library itself and builds the worker around it: newer webviews do not serve extension files to workers, and a worker cannot import a blob address under the strict script policy. */
        async function libText(lib) {
            if (!libTexts.has(lib.file)) {
                const res = await win.fetch(libUrl(lib.file));
                if (!res.ok) throw new Error('A decoder library could not be loaded.');
                libTexts.set(lib.file, await res.text());
            }
            return libTexts.get(lib.file);
        }

        /** One decode step in the worker (or on the page when no Worker can be made). Rejects on error or after the time limit. */
        async function step(kind, message, transfer) {
            const lib = LIBS[kind];
            const id = ++messageId;
            if (workerKind !== kind && !local) stopWorker();
            if (!worker && !local) {
                try {
                    const blob = new win.Blob([workerSource(await libText(lib))], { type: 'text/javascript' });
                    const url = win.URL.createObjectURL(blob);
                    worker = new win.Worker(url);
                    workerKind = kind;
                    win.URL.revokeObjectURL(url);
                } catch {
                    local = {};
                }
            }
            if (local) {
                if (!win[lib.global]) await loadScript(libUrl(lib.file));
                const r = runOp(win, message, local);
                return r.value;
            }
            return new Promise((resolve, reject) => {
                const w = worker;
                const timer = win.setTimeout(() => {
                    if (worker === w) stopWorker();
                    reject(new Error(t('Decoding took longer than {n} seconds and was stopped.', { n: F.DECODE_TIMEOUT_MS / 1000 })));
                }, F.DECODE_TIMEOUT_MS);
                w.onmessage = (e) => {
                    win.clearTimeout(timer);
                    if (e.data.id !== id) return;
                    if (e.data.ok) resolve(e.data.value); else reject(new Error(e.data.message));
                };
                w.onerror = (e) => {
                    win.clearTimeout(timer);
                    reject(new Error(e.message || 'The decoder stopped unexpectedly.'));
                };
                w.postMessage(Object.assign({ id, global: lib.global }, message), transfer || []);
            });
        }

        function setStatus(text) {
            const el = $('raster-status');
            if (el) el.textContent = text;
        }

        function showMessage(text) {
            let el = $('raster-message');
            if (!el) {
                el = doc.createElement('p');
                el.id = 'raster-message';
                el.className = 'raster-message';
                el.setAttribute('role', 'alert');
                $('img-stage').appendChild(el);
            }
            el.textContent = text;
            $('image-preview').classList.add('hidden');
        }
        function clearMessage() {
            const el = $('raster-message');
            if (el) el.remove();
            $('image-preview').classList.remove('hidden');
        }

        function rgbaToBlob(width, height, rgba) {
            const canvas = doc.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const g = canvas.getContext('2d');
            if (!g) throw new Error(t('The browser cannot draw an image this large.'));
            g.putImageData(new win.ImageData(new win.Uint8ClampedArray(rgba), width, height), 0, 0);
            return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error(t('The browser cannot draw an image this large.')))), 'image/png'));
        }

        function show(url, width, height) {
            const img = $('image-preview');
            clearMessage();
            img.onload = () => {
                $('img-size').textContent = `${width} x ${height}`;
                controls.fit();
                if (pendingZoom !== null) { controls.setZoom(pendingZoom); pendingZoom = null; }
                if (imageEdit) imageEdit.sync();
            };
            img.onerror = () => showMessage(t('The browser could not draw this image.'));
            img.src = url;
        }

        function dl(rows) {
            const list = doc.createElement('dl');
            rows.forEach(([label, value]) => {
                const dt = doc.createElement('dt');
                dt.textContent = label;
                const dd = doc.createElement('dd');
                dd.textContent = value;
                list.append(dt, dd);
            });
            return list;
        }

        function fillDetails() {
            const panel = $('img-details');
            panel.textContent = '';
            if (detailsBuilder) detailsBuilder(panel);
        }

        /** Sets up the shared image pane: zoom buttons, details toggle, optional picker. */
        function prepare(label, options, onPick) {
            ctx.showPane('image-viewer');
            const img = $('image-preview');
            img.removeAttribute('src');
            clearMessage();
            const stage = $('img-stage');
            const zoomLabel = $('img-zoom-level');
            controls = win.UVImage.attach(stage, img, (zoom) => { zoomLabel.textContent = Math.round(zoom * 100) + '%'; });
            $('img-zoom-in').onclick = () => controls.zoomIn();
            $('img-zoom-out').onclick = () => controls.zoomOut();
            $('img-fit').onclick = () => controls.fit();
            $('img-actual').onclick = () => controls.actual();
            const toggle = $('img-details-toggle');
            const panel = $('img-details');
            panel.classList.add('hidden');
            toggle.setAttribute('aria-pressed', 'false');
            toggle.onclick = () => {
                const showIt = panel.classList.contains('hidden');
                panel.classList.toggle('hidden', !showIt);
                toggle.setAttribute('aria-pressed', String(showIt));
                if (showIt) fillDetails();
            };
            const bar = doc.querySelector('#image-viewer .pdf-controls');
            extra = doc.createElement('span');
            extra.className = 'raster-extra';
            const status = doc.createElement('span');
            status.id = 'raster-status';
            status.className = 'pdf-total';
            status.setAttribute('role', 'status');
            if (options && options.length > 1) {
                const select = doc.createElement('select');
                select.id = 'raster-picker';
                select.className = 'raster-picker';
                select.setAttribute('aria-label', label);
                options.forEach((text, i) => {
                    const o = doc.createElement('option');
                    o.value = String(i);
                    o.textContent = text;
                    select.appendChild(o);
                });
                select.onchange = () => onPick(Number(select.value));
                extra.appendChild(select);
            }
            extra.appendChild(status);
            bar.insertBefore(extra, $('img-details-toggle'));
            stage.focus({ preventScroll: true });
        }

        const guardSize = (bytes, limit, name) => {
            if (!bytes) throw new Error('No file content loaded');
            if (bytes.length > limit) {
                showMessage(t('This {name} file is {size}. The viewer opens files up to {limit}.', { name, size: F.formatBytes(bytes.length), limit: F.formatBytes(limit) }));
                return false;
            }
            return true;
        };

        // ---- TIFF ----
        async function renderTiff() {
            destroy();
            const bytes = ctx.fileData.bytes;
            if (!bytes) throw new Error('No file content loaded');
            const scan = F.scanTiff(bytes);
            const pages = scan.pages;
            const options = pages.map((p, i) => t('Page {n} of {total}', { n: i + 1, total: pages.length }) + (p.width ? ` (${p.width} x ${p.height})` : ''));

            async function showPage(index) {
                const page = pages[index];
                const keep = ++epoch;
                detailsBuilder = (panel) => {
                    panel.appendChild(dl([[t('Format'), 'TIFF'], [t('File size'), F.formatBytes(bytes.length)], [t('Pages'), String(pages.length)]]));
                    panel.appendChild(dl(F.tiffSummary(page).map(([k, v]) => [t(k), v])));
                    panel.appendChild(dl(page.tags.map(([k, v]) => [k, v])));
                };
                if ($('img-details') && !$('img-details').classList.contains('hidden')) fillDetails();
                const problem = F.tiffPageProblem(page);
                if (problem) { showMessage(problem); setStatus(''); return; }
                setStatus(t('Decoding page {n}...', { n: index + 1 }));
                try {
                    const out = await step('tiff', { op: 'tiff-page', page: index });
                    if (keep !== epoch) return;
                    const blob = await rgbaToBlob(out.width, out.height, out.rgba);
                    if (keep !== epoch) return;
                    show(blobUrl(blob), out.width, out.height);
                    setStatus(t('Page {n} of {total}', { n: index + 1, total: pages.length }));
                } catch (error) {
                    if (keep === epoch) { showMessage(t('This page could not be decoded: {reason}', { reason: error.message })); setStatus(''); }
                }
            }

            prepare(t('Page'), options, (i) => { releaseUrls(); void showPage(i); });
            if (!guardSize(bytes, F.MAX_TIFF_BYTES, 'TIFF')) return;
            if (scan.error) {
                detailsBuilder = (panel) => panel.appendChild(dl([[t('Format'), 'TIFF'], [t('File size'), F.formatBytes(bytes.length)]]));
                showMessage(scan.error);
                return;
            }
            try {
                setStatus(t('Reading the file...'));
                const copy = bytes.slice();
                // utif2 follows the next-directory pointers without a loop check, so the last one is cut to zero in the copy it reads.
                if (scan.lastNextAt > 0) new win.DataView(copy.buffer).setUint32(scan.lastNextAt, 0, scan.little);
                await step('tiff', { op: 'tiff-load', buffer: copy.buffer });
            } catch (error) {
                showMessage(t('This page could not be decoded: {reason}', { reason: error.message }));
                setStatus('');
                return;
            }
            const start = pendingIndex !== null && pendingIndex < pages.length ? pendingIndex : 0;
            pendingIndex = null;
            const picker = $('raster-picker');
            if (picker) picker.value = String(start);
            await showPage(start);
        }

        // ---- PSD ----
        async function renderPsd() {
            destroy();
            const bytes = ctx.fileData.bytes;
            if (!bytes) throw new Error('No file content loaded');
            prepare(t('Layers'), null, null);
            const header = F.readPsdHeader(bytes);
            const base = [[t('Format'), 'PSD'], [t('File size'), F.formatBytes(bytes.length)]];
            detailsBuilder = (panel) => {
                panel.appendChild(dl(header.error ? base : base.concat([
                    [t('Dimensions'), `${header.width} x ${header.height}`], [t('Colour mode'), header.modeName],
                    [t('Bit depth'), String(header.depth)], [t('Channels'), String(header.channels)],
                ])));
            };
            if (!guardSize(bytes, F.MAX_PSD_BYTES, 'PSD')) return;
            if (header.error) { showMessage(header.error); return; }
            setStatus(t('Decoding...'));
            const keep = ++epoch;
            try {
                const out = await step('psd', { op: 'psd', buffer: bytes.slice().buffer });
                if (keep !== epoch) return;
                const layers = F.flattenLayers(out.layers);
                detailsBuilder = (panel) => {
                    panel.appendChild(dl(base.concat([
                        [t('Dimensions'), `${header.width} x ${header.height}`], [t('Colour mode'), header.modeName],
                        [t('Bit depth'), String(header.depth)], [t('Channels'), String(header.channels)], [t('Layers'), String(layers.length)],
                    ])));
                    if (layers.length) {
                        const heading = doc.createElement('h3');
                        heading.textContent = t('Layers (read only)');
                        const pre = doc.createElement('pre');
                        pre.className = 'raster-layers';
                        pre.tabIndex = 0;
                        pre.setAttribute('aria-label', t('Layer list'));
                        pre.textContent = layers.map(F.layerLine).join('\n');
                        panel.append(heading, pre);
                    }
                };
                if (!out.rgba) { showMessage(t('This file has no merged image. Save it again in Photoshop with Maximize Compatibility on.')); setStatus(''); return; }
                const blob = await rgbaToBlob(out.width, out.height, out.rgba);
                if (keep !== epoch) return;
                show(blobUrl(blob), out.width, out.height);
                setStatus('');
            } catch (error) {
                if (keep === epoch) { showMessage(t('This file could not be decoded: {reason}', { reason: error.message })); setStatus(''); }
            }
        }

        // ---- ICNS ----
        async function renderIcns() {
            destroy();
            const bytes = ctx.fileData.bytes;
            if (!bytes) throw new Error('No file content loaded');
            const parsed = F.parseIcns(bytes);
            const entries = parsed.error ? [] : F.icnsEntries(bytes, parsed);
            const options = entries.map((e) => F.icnsLabel(e) + (e.problem ? ' - ' + t('not shown') : ''));
            async function showEntry(index) {
                const entry = entries[index];
                // A raw icon decodes asynchronously; a later choice must win even if this decode finishes after it.
                const keep = ++epoch;
                releaseUrls();
                if (entry.problem) { showMessage(entry.problem); return; }
                try {
                    if (entry.format === 'png') {
                        show(blobUrl(new win.Blob([bytes.subarray(entry.chunk.offset, entry.chunk.offset + entry.chunk.length)], { type: 'image/png' })), entry.size, entry.size);
                    } else {
                        const raw = F.decodeIcnsRaw(bytes, entry);
                        const blob = await rgbaToBlob(raw.width, raw.height, raw.rgba);
                        if (keep !== epoch) return;
                        show(blobUrl(blob), raw.width, raw.height);
                    }
                } catch (error) {
                    if (keep === epoch) showMessage(error.message);
                }
            }
            prepare(t('Icon size'), options, (i) => { void showEntry(i); });
            detailsBuilder = (panel) => {
                panel.appendChild(dl([[t('Format'), 'ICNS'], [t('File size'), F.formatBytes(bytes.length)], [t('Icons'), String(entries.length)]]));
                if (entries.length) {
                    const pre = doc.createElement('pre');
                    pre.className = 'raster-layers';
                    pre.tabIndex = 0;
                    pre.setAttribute('aria-label', t('Icon list'));
                    pre.textContent = entries.map((e) => `${F.icnsLabel(e)}  ${e.format.toUpperCase()}${e.problem ? '  ' + e.problem : ''}`).join('\n');
                    panel.appendChild(pre);
                }
            };
            if (!guardSize(bytes, F.MAX_ICNS_BYTES, 'ICNS')) return;
            if (parsed.error) { showMessage(parsed.error); return; }
            let first = entries.findIndex((e) => !e.problem);
            if (pendingIndex !== null && pendingIndex < entries.length) first = pendingIndex;
            pendingIndex = null;
            if (first < 0) first = 0;
            const picker = $('raster-picker');
            if (picker) picker.value = String(first);
            await showEntry(first);
        }

        function capture() {
            const picker = $('raster-picker');
            return controls ? { zoom: controls.getZoom(), index: picker ? Number(picker.value) : 0 } : null;
        }
        function restore(state) {
            if (!state) return;
            if (state.zoom > 0) pendingZoom = state.zoom;
            if (Number.isInteger(state.index) && state.index >= 0) pendingIndex = state.index;
        }

        return { renderTiff, renderPsd, renderIcns, destroy, capture, restore };
    }

    function registerWith(registry, getWin) {
        let view = null;
        const get = (ctx) => {
            if (!view) view = createRasterView(ctx, getWin());
            return view;
        };
        const common = {
            paneId: 'image-viewer',
            destroy: () => view && view.destroy(),
            captureState: () => (view ? view.capture() : null),
            restoreState: (state) => view && view.restore(state),
            extensionFor: (kind, current) => current,
            /** A picture has no places to go to: a link to one simply opens it. */
            locations: getWin().UVLocation.KINDS,
            goTo: () => true,
        };
        const bytesOf = (ctx) => ctx.fileData.bytes || null;
        registry.register(Object.assign({
            id: 'tiff', extensions: ['tif', 'tiff'], kinds: ['tiff'],
            detect: (ctx) => { const b = bytesOf(ctx); return b && getWin().UVImgFormats.isTiff(b) ? 'tiff' : null; },
            render: (ctx) => get(ctx).renderTiff(),
        }, common));
        registry.register(Object.assign({
            id: 'psd', extensions: ['psd'], kinds: ['psd'],
            detect: (ctx) => { const b = bytesOf(ctx); return b && getWin().UVImgFormats.isPsd(b) ? 'psd' : null; },
            render: (ctx) => get(ctx).renderPsd(),
        }, common));
        registry.register(Object.assign({
            id: 'icns', extensions: ['icns'], kinds: ['icns'],
            detect: (ctx) => { const b = bytesOf(ctx); return b && getWin().UVImgFormats.isIcns(b) ? 'icns' : null; },
            render: (ctx) => get(ctx).renderIcns(),
        }, common));
    }

    return { createRasterView, registerWith, runOp };
});
