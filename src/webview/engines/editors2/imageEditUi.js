/* Basic image editor for png, jpg, jpeg, webp, bmp and gif (first frame): rotate, flip, crop, resize, brightness and
 * contrast, with an undo history, Reset, and Save as a new file in the same format or as png, jpg, webp or bmp.
 * Opt-in through the allowEditing setting (the host sets fileData.copyEditing). The original is never changed: the result
 * goes through the export dialog. The maths lives in imageEditCore.js; this file draws with a canvas and wires the controls.
 * Loaded as a classic script (window.UVImageEditUi). */
(function (root, factory) {
    root.UVImageEditUi = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', bmp: 'image/bmp', gif: 'image/gif' };
    const QUALITY = 0.92;

    /** Builds the editor for the image pane. `win` is the page's global object. Returns { sync, destroy }. */
    function create(ctx, win) {
        const core = win.UVImageEditCore;
        const doc = win.document;
        const t = (key, vars) => ctx.t(key, vars);
        const { fileData } = ctx;
        const $ = (id) => doc.getElementById(id);
        const ui = {};
        let built = false;
        let open = false;
        let source = null;
        let loading = 0;
        let history = null;
        let live = null;
        let size = { width: 0, height: 0 };
        let cropRect = null;
        let awaitingExport = false;
        let frame = 0;

        function el(tag, props, children) {
            const node = Object.assign(doc.createElement(tag), props || {});
            (children || []).forEach((child) => node.append(child));
            return node;
        }
        const button = (key, id) => el('button', { type: 'button', className: 'tb-btn', id, textContent: t(key) });
        function number(id, label, min) {
            const input = el('input', { type: 'number', id, min: String(min), step: '1', inputMode: 'numeric' });
            return { input, label: el('label', { htmlFor: id }, [el('span', { textContent: t(label) }), input]) };
        }
        function range(id, label) {
            const input = el('input', { type: 'range', id, min: '-100', max: '100', step: '1', value: '0' });
            return { input, label: el('label', { htmlFor: id }, [el('span', { textContent: t(label) }), input]) };
        }
        const group = (legend, children) => el('fieldset', null, [el('legend', { textContent: t(legend) })].concat(children));

        function say(text) {
            ui.status.textContent = text;
        }
        function fail(error) {
            say(error instanceof core.ImageEditError ? t(error.message) : t('The edit could not be made: {reason}', { reason: error && error.message ? error.message : String(error) }));
        }

        function build() {
            built = true;
            ui.toggle = el('button', { type: 'button', className: 'tb-btn', id: 'img-edit-toggle', textContent: t('Edit') });
            ui.toggle.setAttribute('aria-pressed', 'false');
            ui.toggle.setAttribute('aria-controls', 'img-edit');
            ui.toggle.title = t('Edit this picture and save the result as a new file');
            $('img-details-toggle').after(ui.toggle);

            ui.rotateL = button('Rotate left', 'img-edit-rotate-left');
            ui.rotateR = button('Rotate right', 'img-edit-rotate-right');
            ui.rotate180 = button('Rotate 180', 'img-edit-rotate-180');
            ui.flipH = button('Flip horizontally', 'img-edit-flip-h');
            ui.flipV = button('Flip vertically', 'img-edit-flip-v');
            const cx = number('img-edit-crop-x', 'Left', 0);
            const cy = number('img-edit-crop-y', 'Top', 0);
            const cw = number('img-edit-crop-w', 'Width', 1);
            const ch = number('img-edit-crop-h', 'Height', 1);
            Object.assign(ui, { cx: cx.input, cy: cy.input, cw: cw.input, ch: ch.input });
            ui.cropAll = button('Select all', 'img-edit-crop-all');
            ui.cropApply = button('Apply crop', 'img-edit-crop-apply');
            const rw = number('img-edit-resize-w', 'Width', 1);
            const rh = number('img-edit-resize-h', 'Height', 1);
            Object.assign(ui, { rw: rw.input, rh: rh.input });
            ui.lock = el('input', { type: 'checkbox', id: 'img-edit-lock', checked: true });
            ui.resizeApply = button('Apply resize', 'img-edit-resize-apply');
            const br = range('img-edit-brightness', 'Brightness');
            const co = range('img-edit-contrast', 'Contrast');
            Object.assign(ui, { br: br.input, co: co.input });
            ui.undo = button('Undo', 'img-edit-undo');
            ui.redo = button('Redo', 'img-edit-redo');
            ui.reset = button('Reset', 'img-edit-reset');
            ui.format = el('select', { id: 'img-edit-format' });
            ui.save = button('Save as new file', 'img-edit-save');
            ui.save.classList.add('tb-primary');
            ui.note = el('p', { className: 'img-edit-note' });
            ui.status = el('p', { className: 'img-edit-status', id: 'img-edit-status' });
            ui.status.setAttribute('role', 'status');
            ui.steps = el('span', { className: 'pdf-total', id: 'img-edit-steps' });

            ui.panel = el('div', { className: 'img-edit hidden', id: 'img-edit' }, [
                ui.note,
                group('Rotate and flip', [ui.rotateL, ui.rotateR, ui.rotate180, ui.flipH, ui.flipV]),
                group('Crop', [cx.label, cy.label, cw.label, ch.label, ui.cropAll, ui.cropApply,
                    el('span', { className: 'img-edit-note', textContent: t('Drag on the picture to choose an area, or type the numbers. With the area focused, arrow keys move it and Alt plus arrows resize it.') })]),
                group('Resize', [rw.label, rh.label, el('label', { htmlFor: 'img-edit-lock' }, [ui.lock, el('span', { textContent: t('Keep proportions') })]), ui.resizeApply]),
                group('Light', [br.label, co.label]),
                group('History', [ui.undo, ui.redo, ui.reset, ui.steps]),
                group('Save', [el('label', { htmlFor: 'img-edit-format' }, [el('span', { textContent: t('Format') }), ui.format]), ui.save]),
                ui.status,
            ]);
            ui.panel.setAttribute('role', 'group');
            ui.panel.setAttribute('aria-label', t('Edit image'));
            $('image-viewer').querySelector('.pdf-controls').after(ui.panel);

            ui.canvas = el('canvas', { id: 'img-edit-canvas' });
            ui.canvas.setAttribute('role', 'img');
            ui.canvas.setAttribute('aria-label', t('Image being edited'));
            ui.crop = el('div', { id: 'img-edit-crop', className: 'hidden', tabIndex: 0 });
            ui.crop.setAttribute('role', 'group');
            ui.crop.setAttribute('aria-label', t('Crop area. Arrow keys move it, Alt plus arrow keys resize it.'));
            ui.wrap = el('div', { id: 'img-edit-wrap', className: 'hidden' }, [ui.canvas, ui.crop]);
            $('image-preview').after(ui.wrap);

            ui.toggle.addEventListener('click', () => void (open ? close() : openEditor()));
            ui.rotateL.addEventListener('click', () => apply({ type: 'rotate', degrees: 270 }));
            ui.rotateR.addEventListener('click', () => apply({ type: 'rotate', degrees: 90 }));
            ui.rotate180.addEventListener('click', () => apply({ type: 'rotate', degrees: 180 }));
            ui.flipH.addEventListener('click', () => apply({ type: 'flip', axis: 'h' }));
            ui.flipV.addEventListener('click', () => apply({ type: 'flip', axis: 'v' }));
            ui.cropAll.addEventListener('click', () => setCrop({ x: 0, y: 0, w: size.width, h: size.height }));
            ui.cropApply.addEventListener('click', () => {
                if (!cropRect) { say(t('Choose a crop area first.')); return; }
                apply({ type: 'crop', rect: cropRect });
            });
            [ui.cx, ui.cy, ui.cw, ui.ch].forEach((input) => input.addEventListener('input', readCropFields));
            ui.rw.addEventListener('input', () => syncResize('width'));
            ui.rh.addEventListener('input', () => syncResize('height'));
            ui.resizeApply.addEventListener('click', () => {
                try {
                    const next = core.resizeDims(size.width, size.height, { width: ui.rw.value, height: ui.rh.value }, 'width', false);
                    apply({ type: 'resize', width: next.width, height: next.height });
                } catch (error) { fail(error); }
            });
            [ui.br, ui.co].forEach((input) => {
                input.addEventListener('input', () => { live = core.withAdjust(history.current(), ui.br.value, ui.co.value); schedule(); });
                input.addEventListener('change', () => { history.push(core.withAdjust(history.current(), ui.br.value, ui.co.value)); live = null; refresh(); });
            });
            ui.undo.addEventListener('click', () => { history.undo(); refresh(); });
            ui.redo.addEventListener('click', () => { history.redo(); refresh(); });
            ui.reset.addEventListener('click', () => { history.reset(); refresh(); say(t('Reset to the original picture.')); });
            ui.save.addEventListener('click', () => void saveCopy());
            wireCropPointer();
            ui.crop.addEventListener('keydown', onCropKey);
            win.addEventListener('message', onHostMessage);
        }

        // ---- drawing -------------------------------------------------------------------------------------------

        /** Draws the original through every step and the light adjustment onto the visible canvas. */
        function paint(state) {
            let current = source;
            let w = source.width;
            let h = source.height;
            for (const step of state.steps) {
                const plan = core.stepPlan(step, w, h);
                const next = doc.createElement('canvas');
                next.width = plan.width;
                next.height = plan.height;
                const c = next.getContext('2d');
                c.imageSmoothingQuality = 'high';
                c.setTransform(...plan.matrix);
                c.drawImage(current, plan.source.sx, plan.source.sy, plan.source.sw, plan.source.sh, 0, 0, plan.draw.w, plan.draw.h);
                if (current !== source) current.width = 0;
                current = next;
                w = plan.width;
                h = plan.height;
            }
            core.checkSize(w, h);
            ui.canvas.width = w;
            ui.canvas.height = h;
            const out = ui.canvas.getContext('2d');
            out.clearRect(0, 0, w, h);
            out.drawImage(current, 0, 0);
            if (current !== source) current.width = 0;
            if (state.brightness !== 0 || state.contrast !== 0) {
                const data = out.getImageData(0, 0, w, h);
                core.adjustPixels(data.data, state.brightness, state.contrast);
                out.putImageData(data, 0, 0);
            }
            size = { width: w, height: h };
        }

        function schedule() {
            if (frame) return;
            frame = win.requestAnimationFrame(() => {
                frame = 0;
                if (!live || !source) return;
                try { paint(live); } catch (error) { fail(error); }
            });
        }

        function refresh() {
            const state = history.current();
            try {
                paint(state);
            } catch (error) {
                fail(error);
                history.undo();
                return;
            }
            live = null;
            ui.br.value = String(state.brightness);
            ui.co.value = String(state.contrast);
            ui.rw.value = String(size.width);
            ui.rh.value = String(size.height);
            setCrop(null);
            ui.undo.disabled = !history.canUndo();
            ui.redo.disabled = !history.canRedo();
            ui.reset.disabled = !core.isChanged(state);
            ui.steps.textContent = t('Step {n} of {max}', { n: history.depth(), max: core.HISTORY_LIMIT });
            ui.canvas.setAttribute('aria-label', t('Image being edited, {width} by {height} pixels', { width: size.width, height: size.height }));
            $('img-size').textContent = size.width + ' x ' + size.height;
        }

        function apply(step) {
            try {
                const state = history.current();
                core.validateStep(step, size.width, size.height);
                core.finalSize(size.width, size.height, [step]);
                history.push(core.withStep(state, step));
                say('');
                refresh();
            } catch (error) {
                fail(error);
            }
        }

        // ---- crop ----------------------------------------------------------------------------------------------

        function setCrop(rect) {
            cropRect = rect ? core.clampRect(rect, size.width, size.height) : null;
            ui.crop.classList.toggle('hidden', !cropRect);
            if (!cropRect) {
                [ui.cx, ui.cy, ui.cw, ui.ch].forEach((input) => { input.value = ''; });
                return;
            }
            ui.cx.value = String(cropRect.x);
            ui.cy.value = String(cropRect.y);
            ui.cw.value = String(cropRect.w);
            ui.ch.value = String(cropRect.h);
            Object.assign(ui.crop.style, {
                left: (cropRect.x / size.width) * 100 + '%',
                top: (cropRect.y / size.height) * 100 + '%',
                width: (cropRect.w / size.width) * 100 + '%',
                height: (cropRect.h / size.height) * 100 + '%',
            });
        }

        function readCropFields() {
            if (![ui.cx, ui.cy, ui.cw, ui.ch].every((input) => input.value !== '')) return;
            setCrop({ x: Number(ui.cx.value), y: Number(ui.cy.value), w: Number(ui.cw.value), h: Number(ui.ch.value) });
        }

        function onCropKey(event) {
            if (!cropRect) return;
            const next = core.rectForKey(cropRect, event.key, event.shiftKey, event.altKey, size.width, size.height);
            if (!next) return;
            event.preventDefault();
            event.stopPropagation();
            setCrop(next);
        }

        /** Pointer position in picture pixels. */
        function pointOf(event) {
            const box = ui.canvas.getBoundingClientRect();
            return { x: ((event.clientX - box.left) * ui.canvas.width) / (box.width || 1), y: ((event.clientY - box.top) * ui.canvas.height) / (box.height || 1) };
        }

        function wireCropPointer() {
            let drag = null;
            const down = (event) => {
                event.stopPropagation();
                if (event.button !== undefined && event.button !== 0) return;
                const start = pointOf(event);
                const moving = event.currentTarget === ui.crop && cropRect;
                drag = moving ? { mode: 'move', start, rect: cropRect } : { mode: 'draw', start };
                event.currentTarget.setPointerCapture(event.pointerId);
                event.preventDefault();
            };
            const move = (event) => {
                if (!drag) return;
                const point = pointOf(event);
                if (drag.mode === 'draw') setCrop(core.rectFromPoints(drag.start, point, size.width, size.height));
                else setCrop(core.moveRect(drag.rect, Math.round(point.x - drag.start.x), Math.round(point.y - drag.start.y), size.width, size.height));
            };
            const up = (event) => {
                if (drag && event.currentTarget.hasPointerCapture && event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
                drag = null;
            };
            [ui.canvas, ui.crop].forEach((node) => {
                node.addEventListener('pointerdown', down);
                node.addEventListener('pointermove', move);
                node.addEventListener('pointerup', up);
                node.addEventListener('pointercancel', up);
            });
        }

        function syncResize(changed) {
            try {
                const next = core.resizeDims(size.width, size.height, { width: ui.rw.value, height: ui.rh.value }, changed, ui.lock.checked);
                if (changed === 'width') ui.rh.value = String(next.height); else ui.rw.value = String(next.width);
            } catch (error) { fail(error); }
        }

        // ---- opening, closing -------------------------------------------------------------------------------

        function fillFormats() {
            const own = core.sameFormat(fileData.ext);
            ui.format.textContent = '';
            if (own) ui.format.append(el('option', { value: own, textContent: t('Same format ({format})', { format: own.toUpperCase() }) }));
            core.SAVE_FORMATS.filter((format) => format !== own).forEach((format) => ui.format.append(el('option', { value: format, textContent: format.toUpperCase() })));
        }

        function describeNotes() {
            const ext = String(fileData.ext).toLowerCase();
            const parts = [t('Edits are saved as a new file. The original is not changed. Saving drops metadata such as EXIF (camera, location and colour profile).')];
            if (ext === 'gif') parts.push(t('Only the first frame of a GIF is edited. Saving writes a still picture, not an animation, and cannot write GIF.'));
            else if (ext === 'webp') parts.push(t('If this WebP is animated, only the first frame is edited.'));
            if (core.isDecoded(ext)) core.decodedNotes(ext).forEach((note) => parts.push(t(note)));
            const exif = win.UVImage && !core.isDecoded(ext) && ext !== 'png' ? win.UVImage.readExif(fileData.bytes) : {};
            if (Object.keys(exif).length > 0) parts.push(t('This picture has EXIF details. They will not be in the saved copy.'));
            ui.note.textContent = parts.join(' ');
        }

        async function openEditor() {
            const preview = $('image-preview');
            try {
                if (!fileData.bytes) throw new core.ImageEditError('data', 'This picture is streamed and too large to edit here.');
                core.checkSize(preview.naturalWidth, preview.naturalHeight);
            } catch (error) {
                ui.panel.classList.remove('hidden');
                fail(error);
                return;
            }
            const token = ++loading;
            say(t('Loading the picture for editing...'));
            ui.panel.classList.remove('hidden');
            try {
                const bitmap = core.isDecoded(fileData.ext)
                    ? await win.createImageBitmap(preview)
                    : await win.createImageBitmap(new win.Blob([fileData.bytes], { type: MIME[String(fileData.ext).toLowerCase()] || 'image/png' }));
                if (token !== loading) { bitmap.close(); return; }
                core.checkSize(bitmap.width, bitmap.height);
                if (source) source.close();
                source = bitmap;
            } catch (error) {
                if (token === loading) fail(error);
                return;
            }
            open = true;
            ui.toggle.setAttribute('aria-pressed', 'true');
            history = core.createHistory();
            fillFormats();
            describeNotes();
            preview.classList.add('hidden');
            ui.wrap.classList.remove('hidden');
            say('');
            refresh();
            ui.rotateR.focus();
        }

        function close() {
            loading += 1;
            open = false;
            ui.toggle.setAttribute('aria-pressed', 'false');
            ui.panel.classList.add('hidden');
            ui.wrap.classList.add('hidden');
            $('image-preview').classList.remove('hidden');
            $('img-size').textContent = $('image-preview').naturalWidth + ' x ' + $('image-preview').naturalHeight;
            if (source) { source.close(); source = null; }
            history = null;
            ui.toggle.focus();
        }

        // ---- saving ---------------------------------------------------------------------------------------------

        function encode(format) {
            const flat = core.needsFlatten(format);
            let canvas = ui.canvas;
            if (flat) {
                canvas = doc.createElement('canvas');
                canvas.width = size.width;
                canvas.height = size.height;
                const c = canvas.getContext('2d');
                c.fillStyle = '#ffffff';
                c.fillRect(0, 0, canvas.width, canvas.height);
                c.drawImage(ui.canvas, 0, 0);
            }
            if (format === 'bmp') {
                const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
                return Promise.resolve(core.encodeBmp(pixels, canvas.width, canvas.height));
            }
            const mime = core.mimeFor(format);
            return new Promise((resolve, reject) => {
                canvas.toBlob((blob) => {
                    if (!blob || blob.type !== mime) { reject(new core.ImageEditError('encode', 'The editor cannot write ' + format.toUpperCase() + ' here. Pick another format.')); return; }
                    blob.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer)), reject);
                }, mime, QUALITY);
            });
        }

        async function saveCopy() {
            if (!open || awaitingExport) return;
            const format = ui.format.value;
            ui.save.disabled = true;
            say(t('Writing the picture...'));
            try {
                const bytes = await encode(format);
                const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
                awaitingExport = true;
                ctx.postMessage({ type: 'exportFile', name: core.saveName(fileData.name, format), format, data: buffer }, [buffer]);
                say(t('Choose where to save the new file...'));
            } catch (error) {
                fail(error);
            } finally {
                ui.save.disabled = false;
            }
        }

        function onHostMessage(event) {
            const message = event.data;
            if (!awaitingExport || !message || typeof message !== 'object') return;
            if (message.type === 'exportSaved') { awaitingExport = false; say(t('Saved {name}', { name: String(message.name || '') })); }
            else if (message.type === 'exportCancelled') { awaitingExport = false; say(t('Export cancelled.')); }
        }

        return {
            /** Shows the Edit button for an editable picture and puts the pane back to the plain preview. Called each time an image is drawn. */
            sync() {
                if (!built) build();
                if (open) close();
                loading += 1;
                const token = loading;
                const preview = $('image-preview');
                const base = fileData.copyEditing === true && !fileData.decrypted && core.EDITABLE_EXTENSIONS.includes(String(fileData.ext).toLowerCase()) && Boolean(fileData.bytes) && !fileData.resourceUri;
                const drawn = () => preview.complete && preview.naturalWidth > 0;
                // A decoded type is edited from the picture on screen, so the button waits until that picture has loaded.
                const on = base && (!core.isDecoded(fileData.ext) || drawn());
                ui.toggle.classList.toggle('hidden', !on);
                if (!on) ui.panel.classList.add('hidden');
                if (base && !on) preview.addEventListener('load', () => { if (token === loading && drawn()) ui.toggle.classList.remove('hidden'); }, { once: true });
            },
            destroy() {
                if (!built) return;
                loading += 1;
                if (frame) { win.cancelAnimationFrame(frame); frame = 0; }
                if (source) { source.close(); source = null; }
                open = false;
                ui.panel.classList.add('hidden');
                ui.wrap.classList.add('hidden');
                $('image-preview').classList.remove('hidden');
            },
        };
    }

    return { create };
});
