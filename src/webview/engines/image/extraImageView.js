/* Viewer for the extra bitmap formats: TGA, DDS, PPM/PGM/PNM, Radiance HDR, OpenEXR and gzip-compressed SVG (svgz). It draws into the
 * shared image pane (zoom, fit, details) the way the TIFF viewer does. The decoders are in imgDecode.js; this file only connects them to
 * the page. An SVG is drawn through an <img> element, so scripts inside it never run. Loaded as a classic script (window.UVExtraImageView). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.UVExtraImageView = factory();
        if (root.UVRegistry) root.UVExtraImageView.registerWith(root.UVRegistry, () => root);
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const EXTENSIONS = { tga: 'tga', dds: 'dds', ppm: 'pnm', pgm: 'pnm', pnm: 'pnm', hdr: 'hdr', exr: 'exr', svgz: 'svgz' };
    const MAX_SVGZ_BYTES = 32 * 1024 * 1024;
    const MAX_INFLATE_BYTES = 256 * 1024 * 1024;

    /** Decompresses a gzip or zlib stream with the browser's own decompressor, stopping at `limit` output bytes. */
    async function inflateStream(bytes, format, limit, win) {
        if (typeof win.DecompressionStream !== 'function') throw new Error('This browser cannot decompress the file.');
        const stream = new win.Blob([bytes]).stream().pipeThrough(new win.DecompressionStream(format));
        const reader = stream.getReader();
        const chunks = [];
        let total = 0;
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            total += value.length;
            if (total > limit) { await reader.cancel(); throw new Error('The decompressed data is larger than the viewer allows.'); }
            chunks.push(value);
        }
        const out = new Uint8Array(total);
        let at = 0;
        for (const c of chunks) { out.set(c, at); at += c.length; }
        return out;
    }

    function createExtraImageView(ctx, win) {
        const D = win.UVImgDecode;
        const doc = win.document;
        const $ = (id) => doc.getElementById(id);
        const t = ctx.t;
        const urls = [];
        let controls = null;
        let epoch = 0;
        let details = [];
        /** Rotate, crop, resize and save-as-new-file controls; absent when the editor scripts are not loaded (older cached pages). */
        const imageEdit = win.UVImageEditUi && win.UVImageEditCore ? win.UVImageEditUi.create(ctx, win) : null;

        const blobUrl = (blob) => { const u = win.URL.createObjectURL(blob); urls.push(u); return u; };

        function destroy() {
            epoch++;
            if (imageEdit) imageEdit.destroy();
            if (controls) { controls.destroy(); controls = null; }
            for (const u of urls.splice(0)) win.URL.revokeObjectURL(u);
            const message = $('xraster-message');
            if (message) message.remove();
            const img = $('image-preview');
            if (img) { img.onload = null; img.onerror = null; img.classList.remove('hidden'); }
            const panel = $('img-details');
            if (panel) panel.textContent = '';
            details = [];
        }

        function showMessage(text) {
            let el = $('xraster-message');
            if (!el) {
                el = doc.createElement('p');
                el.id = 'xraster-message';
                el.className = 'raster-message';
                el.setAttribute('role', 'alert');
                $('img-stage').appendChild(el);
            }
            el.textContent = text;
            $('image-preview').classList.add('hidden');
        }

        function fillDetails() {
            const panel = $('img-details');
            panel.textContent = '';
            const list = doc.createElement('dl');
            for (const [k, v] of details) {
                const dt = doc.createElement('dt');
                dt.textContent = t(k);
                const dd = doc.createElement('dd');
                dd.textContent = v;
                list.append(dt, dd);
            }
            panel.appendChild(list);
        }

        function preparePane() {
            win.UVSkew.need(win, ['UVImgDecode', 'UVImage']);
            ctx.showPane('image-viewer');
            const img = $('image-preview');
            img.removeAttribute('src');
            img.classList.remove('hidden');
            const old = $('xraster-message');
            if (old) old.remove();
            const zoomLabel = $('img-zoom-level');
            controls = win.UVImage.attach($('img-stage'), img, (zoom) => { zoomLabel.textContent = Math.round(zoom * 100) + '%'; });
            $('img-zoom-in').onclick = () => controls.zoomIn();
            $('img-zoom-out').onclick = () => controls.zoomOut();
            $('img-fit').onclick = () => controls.fit();
            $('img-actual').onclick = () => controls.actual();
            const toggle = $('img-details-toggle');
            const panel = $('img-details');
            panel.classList.add('hidden');
            toggle.setAttribute('aria-pressed', 'false');
            toggle.onclick = () => {
                const show = panel.classList.contains('hidden');
                panel.classList.toggle('hidden', !show);
                toggle.setAttribute('aria-pressed', String(show));
                if (show) fillDetails();
            };
            $('img-size').textContent = '';
            $('img-stage').focus({ preventScroll: true });
        }

        function show(url, width, height) {
            const img = $('image-preview');
            img.onload = () => { $('img-size').textContent = `${width || img.naturalWidth} x ${height || img.naturalHeight}`; controls.fit(); if (imageEdit) imageEdit.sync(); };
            img.onerror = () => showMessage(t('The browser could not draw this image.'));
            img.src = url;
        }

        function rgbaToBlob(width, height, rgba) {
            const canvas = doc.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const g = canvas.getContext('2d');
            if (!g) throw new Error(t('The browser cannot draw an image this large.'));
            g.putImageData(new win.ImageData(rgba, width, height), 0, 0);
            return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error(t('The browser cannot draw an image this large.')))), 'image/png'));
        }

        async function renderBitmap(kind) {
            destroy();
            const bytes = ctx.fileData.bytes;
            if (!bytes) throw new Error('No file content loaded');
            preparePane();
            const mine = ++epoch;
            const result = await D.decode(kind, bytes, { inflate: (data) => inflateStream(data, 'deflate', MAX_INFLATE_BYTES, win) });
            if (mine !== epoch) return;
            details = (result.info || [['Format', kind.toUpperCase()]]).concat([['File size', win.UVImgMeta ? win.UVImgMeta.formatBytes(bytes.length) : String(bytes.length) + ' B']]);
            if (result.error) {
                showMessage(t(result.error));
                $('img-details-toggle').click();
                return;
            }
            try {
                const blob = await rgbaToBlob(result.width, result.height, result.rgba);
                if (mine !== epoch) return;
                show(blobUrl(blob), result.width, result.height);
            } catch (err) {
                showMessage(err.message);
            }
        }

        async function renderSvgz() {
            destroy();
            const bytes = ctx.fileData.bytes;
            if (!bytes) throw new Error('No file content loaded');
            preparePane();
            const mine = ++epoch;
            if (bytes.length > MAX_SVGZ_BYTES) { showMessage(t('This file is larger than the viewer opens.')); return; }
            let svg;
            try { svg = await inflateStream(bytes, 'gzip', MAX_SVGZ_BYTES, win); } catch (err) { showMessage(t(err.message)); return; }
            if (mine !== epoch) return;
            const head = new win.TextDecoder('utf-8').decode(svg.subarray(0, 4096));
            if (!/<svg[\s>]/i.test(head)) { showMessage(t('The decompressed data is not an SVG image.')); return; }
            details = [['Format', 'SVG, gzip compressed'], ['File size', String(bytes.length) + ' B'], ['Decompressed size', String(svg.length) + ' B']];
            show(blobUrl(new win.Blob([svg], { type: 'image/svg+xml' })), '', '');
        }

        return { renderBitmap, renderSvgz, destroy, capture: () => (controls ? { zoom: controls.getZoom() } : null) };
    }

    function registerWith(registry, getWin) {
        let view = null;
        const get = (ctx) => {
            if (!view) view = createExtraImageView(ctx, getWin());
            return view;
        };
        const common = {
            paneId: 'image-viewer',
            destroy: () => view && view.destroy(),
            extensionFor: (kind, current) => current,
            /** A picture has no places to go to: a link to one simply opens it. */
            locations: getWin().UVLocation.KINDS,
            goTo: () => true,
        };
        const bytesOf = (ctx) => ctx.fileData.bytes || null;
        const claimBy = (wanted) => (ctx) => {
            const b = bytesOf(ctx);
            if (!b || EXTENSIONS[ctx.fileData.ext] !== wanted) return null;
            return wanted === 'svgz' ? (b[0] === 0x1f && b[1] === 0x8b ? 'svgz' : null) : getWin().UVImgDecode.sniff(b, ctx.fileData.ext) === wanted ? wanted : null;
        };
        const kinds = ['tga', 'dds', 'pnm', 'hdr', 'exr'];
        for (const kind of kinds) {
            registry.register(Object.assign({
                id: 'x-' + kind,
                extensions: Object.keys(EXTENSIONS).filter((e) => EXTENSIONS[e] === kind),
                kinds: [kind],
                claim: claimBy(kind),
                detect: (ctx) => claimBy(kind)(ctx),
                render: (ctx) => get(ctx).renderBitmap(kind),
            }, common));
        }
        registry.register(Object.assign({
            id: 'x-svgz', extensions: ['svgz'], kinds: ['svgz'], claim: claimBy('svgz'), detect: claimBy('svgz'),
            render: (ctx) => get(ctx).renderSvgz(),
        }, common));
    }

    return { createExtraImageView, registerWith, inflateStream, EXTENSIONS };
});
