/* Picture, PDF page and font conversions for the Convert menu. Pictures (png, jpg, webp, bmp, gif first frame, tga, ppm,
 * pgm, svg, svgz, ico) become PNG, JPEG or WebP through canvas encoding; PDF pages become PNG or JPEG pictures (several
 * pages as one zip); TrueType and OpenType fonts become WOFF and back. Every result goes through the loss dialog and the
 * editor's Save dialog (convertUi.js); nothing is written silently and nothing uses the network.
 * Rules and caps live in convertMediaCore.js and fontConvertCore.js. Classic script (window.UVConvertMedia).
 * Needs UVConvertMediaCore, UVFontConvertCore and UVSkew. UVImgDecode (TGA, PNM) and JSZip are used when present. */
(function (root) {
    'use strict';

    const READ_CAP = 16 * 1024 * 1024;

    /**
     * @param {object} o
     * @param {() => {confirm: Function, exportBytes: Function}} o.ui  convertUi's confirm and exportBytes
     * @param {() => {name: string, bytes: Uint8Array | null}} o.getFile
     * @param {(key: string, vars?: object) => string} o.t
     * @param {(message: string) => void} o.say
     */
    function create(o) {
        root.UVSkew.need(root, ['UVConvertMediaCore', 'UVFontConvertCore']);
        const Core = root.UVConvertMediaCore;
        const Fonts = root.UVFontConvertCore;
        const doc = root.document;
        const { t } = o;
        let pdf = null;
        let busy = false;

        // ---- a small form dialog: fields in, values out (null when cancelled) ----
        function ask(title, fields, accept, errorText) {
            return new Promise((resolve) => {
                const before = doc.activeElement;
                const backdrop = doc.createElement('div');
                backdrop.className = 'uv-cv-backdrop';
                const box = doc.createElement('div');
                box.className = 'uv-cv-dialog';
                box.setAttribute('role', 'dialog');
                box.setAttribute('aria-modal', 'true');
                box.setAttribute('aria-labelledby', 'uv-cm-title');
                const h = doc.createElement('h2');
                h.id = 'uv-cm-title'; h.className = 'uv-cv-title'; h.textContent = title;
                box.appendChild(h);
                const error = doc.createElement('p');
                error.className = 'uv-cv-error'; error.setAttribute('role', 'alert'); error.textContent = errorText || '';
                const form = doc.createElement('div');
                form.className = 'uv-cv-fields';
                const inputs = {};
                fields.forEach((f, i) => {
                    const wrap = doc.createElement('div');
                    wrap.className = 'uv-cv-field';
                    const id = 'uv-cm-' + i;
                    const label = doc.createElement('label');
                    label.htmlFor = id; label.textContent = f.label;
                    let input;
                    if (f.options) {
                        input = doc.createElement('select');
                        for (const opt of f.options) { const e = doc.createElement('option'); e.value = opt.value; e.textContent = opt.label; if (opt.value === f.value) e.selected = true; input.appendChild(e); }
                    } else {
                        input = doc.createElement('input');
                        input.type = f.type || 'text'; input.value = f.value === undefined ? '' : String(f.value);
                        if (f.min !== undefined) input.min = String(f.min);
                        if (f.max !== undefined) input.max = String(f.max);
                        if (f.placeholder) input.placeholder = f.placeholder;
                    }
                    input.id = id;
                    inputs[f.name] = input;
                    wrap.append(label, input);
                    if (f.hint) { const hint = doc.createElement('p'); hint.className = 'uv-cv-hint'; hint.id = id + '-hint'; hint.textContent = f.hint; input.setAttribute('aria-describedby', hint.id); wrap.appendChild(hint); }
                    form.appendChild(wrap);
                });
                const actions = doc.createElement('div');
                actions.className = 'uv-cv-actions';
                const cancel = doc.createElement('button');
                cancel.type = 'button'; cancel.className = 'tb-btn'; cancel.textContent = t('Cancel');
                const go = doc.createElement('button');
                go.type = 'button'; go.className = 'tb-btn tb-primary'; go.textContent = accept;
                actions.append(cancel, go);
                box.append(error, form, actions);
                backdrop.appendChild(box);
                doc.body.appendChild(backdrop);
                const focusable = () => Array.from(box.querySelectorAll('input, select, button'));
                const done = (value) => { doc.removeEventListener('keydown', onKey, true); backdrop.remove(); if (before && before.focus) before.focus(); resolve(value); };
                function onKey(event) {
                    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); done(null); } else if (event.key === 'Tab') {
                        const order = focusable();
                        const at = order.indexOf(doc.activeElement);
                        event.preventDefault();
                        order[(at + (event.shiftKey ? -1 : 1) + order.length) % order.length].focus();
                    } else if (event.key === 'Enter' && doc.activeElement && doc.activeElement.tagName === 'INPUT') { event.preventDefault(); go.click(); }
                }
                doc.addEventListener('keydown', onKey, true);
                cancel.addEventListener('click', () => done(null));
                go.addEventListener('click', () => { const values = {}; for (const f of fields) values[f.name] = inputs[f.name].value; done(values); });
                (focusable()[0] || go).focus();
            });
        }

        // ---- encoding ----
        function newCanvas(width, height) {
            const canvas = doc.createElement('canvas');
            canvas.width = width; canvas.height = height;
            return canvas;
        }

        async function encode(canvas, target, quality) {
            const blob = await new Promise((resolve) => canvas.toBlob(resolve, target.mime, target.lossy ? quality : undefined));
            if (!blob) throw new Error(t('The picture could not be encoded.'));
            if (blob.type !== target.mime) throw new Error(t('This editor cannot write {format} pictures.', { format: target.label }));
            return new Uint8Array(await blob.arrayBuffer());
        }

        /** Draws onto a canvas, over white for formats without transparency. */
        function flatten(source, width, height, target) {
            const canvas = newCanvas(width, height);
            const g = canvas.getContext('2d');
            if (!g) throw new Error(t('A picture canvas is not available.'));
            if (target.format === 'jpg') { g.fillStyle = '#ffffff'; g.fillRect(0, 0, width, height); }
            g.drawImage(source, 0, 0, width, height);
            return canvas;
        }

        async function gunzipText(bytes) {
            if (typeof root.DecompressionStream !== 'function') throw new Error(t('This editor cannot unpack the file.'));
            const reader = new root.Blob([bytes]).stream().pipeThrough(new root.DecompressionStream('gzip')).getReader();
            const parts = [];
            let total = 0;
            for (;;) {
                const { done, value } = await reader.read();
                if (done) break;
                total += value.length;
                if (total > READ_CAP) { await reader.cancel(); throw new Error(t('The unpacked drawing is larger than 16 MB.')); }
                parts.push(value);
            }
            return new TextDecoder('utf-8').decode(await new root.Blob(parts).arrayBuffer());
        }

        function loadImage(url) {
            return new Promise((resolve, reject) => {
                const img = new root.Image();
                img.onload = () => resolve(img);
                img.onerror = () => reject(new Error(t('The picture could not be read.')));
                img.src = url;
            });
        }

        /** A decoded source: { width, height, draw(width, height, target) -> canvas }, size caps already checked. */
        async function openSource(ext, bytes, svgText) {
            const e = ext.toLowerCase();
            if (svgText !== undefined) {
                const url = root.URL.createObjectURL(new root.Blob([svgText], { type: 'image/svg+xml' }));
                try {
                    const img = await loadImage(url);
                    return { image: img, release: () => root.URL.revokeObjectURL(url) };
                } catch (error) { root.URL.revokeObjectURL(url); throw error; }
            }
            if (['tga', 'ppm', 'pgm', 'pnm'].includes(e)) {
                root.UVSkew.need(root, ['UVImgDecode']);
                const kind = root.UVImgDecode.sniff(bytes, e);
                const result = kind ? await root.UVImgDecode.decode(kind, bytes) : { error: t('The picture could not be read.') };
                if (result.error) throw new Error(result.error);
                const check = Core.checkPixels(result.width, result.height);
                if (!check.ok) throw new Error(t(check.error));
                const canvas = newCanvas(result.width, result.height);
                canvas.getContext('2d').putImageData(new root.ImageData(result.rgba, result.width, result.height), 0, 0);
                return { image: canvas, release: () => {} };
            }
            const limit = Core.checkBytes(bytes);
            if (!limit.ok) throw new Error(t(limit.error));
            const mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', bmp: 'image/bmp', gif: 'image/gif', ico: 'image/x-icon', cur: 'image/x-icon' }[e] || 'application/octet-stream';
            const bitmap = await root.createImageBitmap(new root.Blob([bytes], { type: mime }));
            return { image: bitmap, release: () => bitmap.close() };
        }

        // ---- pictures ----
        async function convertImage(ext, target) {
            const file = o.getFile();
            if (!file.bytes) { o.say(t('The file is not loaded yet.')); return; }
            let source = null;
            try {
                const vector = Core.isVector(ext);
                const svgText = vector ? (ext === 'svgz' ? await gunzipText(file.bytes) : new TextDecoder('utf-8').decode(file.bytes.subarray(0, READ_CAP))) : undefined;
                const natural = vector ? Core.svgSize(svgText) : null;
                const fields = [];
                if (vector) fields.push({ name: 'width', label: t('Width in pixels'), type: 'number', min: 1, max: Core.MAX_SIDE, value: natural.width, hint: t('The height follows the drawing. The picture is {w} x {h} pixels by default.', { w: natural.width, h: natural.height }) });
                if (target.lossy) fields.push({ name: 'quality', label: t('Quality (1 to 100)'), type: 'number', min: 1, max: 100, value: 90, hint: t('Higher keeps more detail and makes a larger file.') });
                let values = {};
                if (fields.length) {
                    let problem = '';
                    for (;;) {
                        values = await ask(t('Convert to {format}', { format: target.label }), fields.map((f) => ({ ...f, value: values[f.name] !== undefined ? values[f.name] : f.value })), t('Continue'), problem);
                        if (!values) { o.say(t('The conversion was cancelled.')); return; }
                        if (!vector) break;
                        const size = Core.sizeForWidth(natural, values.width);
                        const check = size ? Core.checkPixels(size.width, size.height) : { ok: false, error: 'The width must be a whole number of pixels.' };
                        if (check.ok) break;
                        problem = t(check.error);
                    }
                }
                if (!(await o.ui().confirm(t('Convert to {format}? Some things change.', { format: target.label }), Core.imageLoss(ext, target.format).map((n) => t(n)), t('Save...')))) { o.say(t('The conversion was cancelled.')); return; }
                busy = true;
                o.say(t('Converting...'));
                source = await openSource(ext, file.bytes, svgText);
                const size = vector ? Core.sizeForWidth(natural, values.width) : { width: source.image.width, height: source.image.height };
                const check = Core.checkPixels(size.width, size.height);
                if (!check.ok) throw new Error(t(check.error));
                const canvas = flatten(source.image, size.width, size.height, target);
                const bytes = await encode(canvas, target, Core.clampQuality(values.quality));
                canvas.width = 0;
                o.ui().exportBytes(Core.imageFileName(file.name, target.ext), target.format, bytes);
            } catch (error) {
                o.say(t('The conversion failed: {reason}', { reason: error instanceof Error ? error.message : String(error) }));
            } finally {
                if (source) source.release();
                busy = false;
            }
        }

        // ---- PDF pages ----
        async function convertPdfPages(scope) {
            const file = o.getFile();
            const handle = pdf;
            if (!handle) { o.say(t('The PDF is not ready yet.')); return; }
            const count = handle.pageCount;
            const fields = [
                { name: 'format', label: t('Picture format'), options: [{ value: 'png', label: 'PNG' }, { value: 'jpg', label: 'JPEG' }], value: 'png' },
                { name: 'scale', label: t('Scale'), options: Core.SCALES.map((s) => ({ value: String(s), label: s + 'x' })), value: '2', hint: t('1x is 96 pixels per inch of page; 2x and 3x are sharper and larger.') },
                { name: 'quality', label: t('JPEG quality (1 to 100)'), type: 'number', min: 1, max: 100, value: 90 },
            ];
            if (scope === 'range') fields.splice(1, 0, { name: 'range', label: t('Pages'), placeholder: t('All pages'), hint: t('For example 1-3, 5. Leave empty for all {n} pages. At most {max} pages at once.', { n: count, max: Core.MAX_PDF_PAGES }) });
            let values = {};
            let problem = '';
            let plan;
            for (;;) {
                values = await ask(scope === 'range' ? t('Save pages as pictures') : t('Save this page as a picture'), fields.map((f) => ({ ...f, value: values[f.name] !== undefined ? values[f.name] : f.value })), t('Continue'), problem);
                if (!values) { o.say(t('The conversion was cancelled.')); return; }
                const parsed = scope === 'range' ? Core.parseRange(values.range, count) : { ok: true, pages: [handle.currentPage()] };
                if (!parsed.ok) { problem = t(parsed.error); continue; }
                const sizes = new Map();
                try { for (const n of parsed.pages) sizes.set(n, await handle.pageSize(n)); } catch (error) { o.say(t('The conversion failed: {reason}', { reason: error instanceof Error ? error.message : String(error) })); return; }
                plan = Core.planPages(parsed.pages, Number(values.scale), (n) => sizes.get(n));
                if (plan.ok) break;
                problem = t(plan.error);
            }
            if (!(await o.ui().confirm(t('Save as {format} pictures? Some things change.', { format: values.format === 'jpg' ? 'JPEG' : 'PNG' }), Core.pdfLoss(values.format, plan.pages.length).map((n) => t(n)), t('Save...')))) { o.say(t('The conversion was cancelled.')); return; }
            const target = Core.TARGETS[values.format];
            const quality = Core.clampQuality(values.quality);
            busy = true;
            try {
                const total = count;
                const zip = plan.pages.length > 1 ? new root.JSZip() : null;
                let bytesSoFar = 0;
                let single = null;
                for (let i = 0; i < plan.pages.length; i++) {
                    const num = plan.pages[i];
                    o.say(t('Converting page {n} of {total}...', { n: i + 1, total: plan.pages.length }));
                    const canvas = await handle.renderPage(num, plan.scale, target.format === 'jpg');
                    const bytes = await encode(canvas, target, quality);
                    canvas.width = 0;
                    bytesSoFar += bytes.length;
                    if (bytesSoFar > Core.MAX_TOTAL_BYTES) throw new Error(t('The pictures are larger than 200 MB together. Choose fewer pages or a lower scale.'));
                    if (zip) zip.file(Core.pageFileName(file.name, num, total, target.ext), bytes, { binary: true });
                    else single = bytes;
                }
                if (zip) {
                    const packed = await zip.generateAsync({ type: 'uint8array', compression: 'STORE' });
                    o.ui().exportBytes(Core.zipFileName(file.name), 'zip', packed);
                } else o.ui().exportBytes(Core.pageFileName(file.name, plan.pages[0], total, target.ext), target.format, single);
            } catch (error) {
                o.say(t('The conversion failed: {reason}', { reason: error instanceof Error ? error.message : String(error) }));
            } finally { busy = false; }
        }

        // ---- fonts ----
        function loadFflate() {
            if (root.fflate) return Promise.resolve();
            return new Promise((resolve, reject) => {
                const s = doc.createElement('script');
                s.src = new root.URL((root.__uvLibBase || 'libs/') + 'fflate.min.js', root.location.href).href;
                s.onload = () => resolve();
                s.onerror = () => reject(new Error(t('The compression library could not be loaded.')));
                doc.head.appendChild(s);
            });
        }

        async function convertFont(ext, item) {
            const file = o.getFile();
            if (!file.bytes) { o.say(t('The file is not loaded yet.')); return; }
            busy = true;
            try {
                await loadFflate();
                const zlib = { deflate: (b) => root.fflate.zlibSync(b, { level: 9 }), inflate: (b, size) => root.fflate.unzlibSync(b, { out: new Uint8Array(size) }) };
                let bytes;
                let outExt;
                if (item.target === 'woff') { bytes = Fonts.sfntToWoff(file.bytes, zlib); outExt = 'woff'; } else { const r = Fonts.woffToSfnt(file.bytes, zlib); bytes = r.bytes; outExt = r.ext; }
                const label = outExt === 'woff' ? 'WOFF' : outExt.toUpperCase();
                if (!(await o.ui().confirm(t('Convert to {format}? Some things change.', { format: label }), Fonts.lossNotes(ext).map((n) => t(n)), t('Save...')))) { o.say(t('The conversion was cancelled.')); return; }
                o.ui().exportBytes(Core.baseName(file.name) + '.' + outExt, outExt, bytes);
            } catch (error) {
                o.say(t('The conversion failed: {reason}', { reason: error instanceof Error ? error.message : String(error) }));
            } finally { busy = false; }
        }

        /** The menu items for the open file: [{ label, run }]. */
        function items(ext) {
            const e = String(ext).toLowerCase();
            const guard = (fn) => () => { if (busy) { o.say(t('A conversion is already running.')); return; } void fn(); };
            const out = [];
            for (const target of Core.imageTargets(e)) out.push({ label: t('Convert to {format}...', { format: target.label }), run: guard(() => convertImage(e, target)) });
            if (e === 'pdf') {
                out.push({ label: t('Save this page as a picture...'), run: guard(() => convertPdfPages('current')) });
                out.push({ label: t('Save pages as pictures...'), run: guard(() => convertPdfPages('range')) });
            }
            for (const item of Fonts.targetsFor(e)) out.push({ label: t('Convert to {format}...', { format: item.label }), run: guard(() => convertFont(e, item)) });
            return out;
        }

        /** The PDF viewer registers its handle here while a PDF is open (null when it closes). */
        function setPdf(handle) { pdf = handle; }

        const api = { items, setPdf };
        root.UVConvertMedia.active = api;
        return api;
    }

    root.UVConvertMedia = { create, active: null };
})(typeof self !== 'undefined' ? self : this);
