/* Image editor logic: rectangle and resize maths, the edit steps and the canvas plan for each, brightness and contrast,
 * the 20-step undo history, the BMP encoder and the save names. Pure (no page access), so it runs in Node tests.
 * The page code (imageEditUi.js) draws with a canvas using the plans computed here.
 * Loaded as a classic script (window.UVImageEditCore) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVImageEditCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** Largest picture the editor decodes or produces, in pixels (50 megapixels). */
    const MAX_PIXELS = 50 * 1000 * 1000;
    /** Largest side, so one dimension cannot be absurd while the area is still small. */
    const MAX_SIDE = 32767;
    const HISTORY_LIMIT = 20;
    /** Extensions the editor opens. */
    const NATIVE_EXTENSIONS = Object.freeze(['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif']);
    /** Extensions edited from the picture the viewer already decoded and drew (its own decoders or the browser's). The original format is never rewritten. */
    const DECODED_EXTENSIONS = Object.freeze(['ico', 'cur', 'icns', 'tif', 'tiff', 'pgm', 'ppm', 'pnm', 'apng', 'avif', 'heic', 'jxl', 'psd']);
    const EDITABLE_EXTENSIONS = Object.freeze(NATIVE_EXTENSIONS.concat(DECODED_EXTENSIONS));
    /** Formats the editor can write. GIF is not among them: a canvas cannot write GIF. */
    const SAVE_FORMATS = Object.freeze(['png', 'jpg', 'webp', 'bmp']);

    class ImageEditError extends Error {
        constructor(code, message) {
            super(message);
            this.name = 'ImageEditError';
            this.code = code;
        }
    }

    const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
    const whole = (value) => Math.round(Number(value));

    /** Throws when a picture of this size is empty, has a side over the limit, or has more than 50 megapixels. */
    function checkSize(width, height) {
        if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) throw new ImageEditError('empty', 'The picture has no size.');
        if (width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_PIXELS) throw new ImageEditError('too-many-pixels', 'This picture is larger than the 50 megapixel limit for editing.');
    }

    // ---- rectangles ---------------------------------------------------------------------------------------------

    /** Forces a rectangle to whole pixels, at least 1 by 1, fully inside a width by height picture. */
    function clampRect(rect, width, height) {
        const w = clamp(whole(rect.w) || 1, 1, width);
        const h = clamp(whole(rect.h) || 1, 1, height);
        return { x: clamp(whole(rect.x) || 0, 0, width - w), y: clamp(whole(rect.y) || 0, 0, height - h), w, h };
    }

    /** The rectangle between two corner points, in either order, clamped to the picture. */
    function rectFromPoints(a, b, width, height) {
        const x1 = clamp(Math.min(a.x, b.x), 0, width);
        const y1 = clamp(Math.min(a.y, b.y), 0, height);
        const x2 = clamp(Math.max(a.x, b.x), 0, width);
        const y2 = clamp(Math.max(a.y, b.y), 0, height);
        return clampRect({ x: x1, y: y1, w: x2 - x1, h: y2 - y1 }, width, height);
    }

    /** Moves a rectangle by (dx, dy) and keeps it inside the picture. */
    function moveRect(rect, dx, dy, width, height) {
        return clampRect({ x: rect.x + dx, y: rect.y + dy, w: rect.w, h: rect.h }, width, height);
    }

    /** Grows (or shrinks, when negative) a rectangle from its top left corner and keeps it inside the picture. */
    function growRect(rect, dw, dh, width, height) {
        return clampRect({ x: rect.x, y: rect.y, w: clamp(rect.w + dw, 1, width - rect.x), h: clamp(rect.h + dh, 1, height - rect.y) }, width, height);
    }

    /** The key presses of the crop box: arrows move by 1 pixel (10 with Shift), Alt plus arrows resize. Returns the new rectangle or null for other keys. */
    function rectForKey(rect, key, shift, alt, width, height) {
        const step = shift ? 10 : 1;
        const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[key];
        if (!delta) return null;
        return alt ? growRect(rect, delta[0], delta[1], width, height) : moveRect(rect, delta[0], delta[1], width, height);
    }

    // ---- resize -------------------------------------------------------------------------------------------------

    /**
     * New size after the person changed one field. `changed` is 'width' or 'height'; with `lock` the other side follows
     * the original aspect ratio. Sides are whole numbers of at least 1. Throws when the result passes 50 megapixels.
     */
    function resizeDims(width, height, requested, changed, lock) {
        let w = Math.max(1, whole(requested.width) || 1);
        let h = Math.max(1, whole(requested.height) || 1);
        if (lock) {
            if (changed === 'height') w = Math.max(1, Math.round((h * width) / height));
            else h = Math.max(1, Math.round((w * height) / width));
        }
        checkSize(w, h);
        return { width: w, height: h };
    }

    // ---- steps --------------------------------------------------------------------------------------------------

    /** An edit step: { type: 'rotate', degrees: 90|180|270 }, { type: 'flip', axis: 'h'|'v' }, { type: 'crop', rect }, { type: 'resize', width, height }. */
    function validateStep(step, width, height) {
        if (!step || typeof step !== 'object') throw new ImageEditError('step', 'That edit is not valid.');
        if (step.type === 'rotate') {
            if (![90, 180, 270].includes(step.degrees)) throw new ImageEditError('step', 'Rotation must be 90, 180 or 270 degrees.');
            return { type: 'rotate', degrees: step.degrees };
        }
        if (step.type === 'flip') {
            if (step.axis !== 'h' && step.axis !== 'v') throw new ImageEditError('step', 'Flip must be horizontal or vertical.');
            return { type: 'flip', axis: step.axis };
        }
        if (step.type === 'crop') {
            const r = step.rect;
            if (!r || ![r.x, r.y, r.w, r.h].every(Number.isFinite)) throw new ImageEditError('step', 'The crop area is not valid.');
            if (r.x < 0 || r.y < 0 || r.w < 1 || r.h < 1 || r.x + r.w > width || r.y + r.h > height) throw new ImageEditError('step', 'The crop area is outside the picture.');
            return { type: 'crop', rect: { x: whole(r.x), y: whole(r.y), w: whole(r.w), h: whole(r.h) } };
        }
        if (step.type === 'resize') {
            checkSize(whole(step.width), whole(step.height));
            return { type: 'resize', width: whole(step.width), height: whole(step.height) };
        }
        throw new ImageEditError('step', 'That edit is not valid.');
    }

    /**
     * How to draw one step onto a new canvas: its size, the canvas transform matrix [a, b, c, d, e, f] (x' = a*x + c*y + e,
     * y' = b*x + d*y + f), the area of the old picture to read and the size to draw it at.
     */
    function stepPlan(step, width, height) {
        const ok = validateStep(step, width, height);
        const full = { sx: 0, sy: 0, sw: width, sh: height };
        if (ok.type === 'rotate') {
            if (ok.degrees === 90) return { width: height, height: width, matrix: [0, 1, -1, 0, height, 0], source: full, draw: { w: width, h: height } };
            if (ok.degrees === 270) return { width: height, height: width, matrix: [0, -1, 1, 0, 0, width], source: full, draw: { w: width, h: height } };
            return { width, height, matrix: [-1, 0, 0, -1, width, height], source: full, draw: { w: width, h: height } };
        }
        if (ok.type === 'flip') {
            return { width, height, matrix: ok.axis === 'h' ? [-1, 0, 0, 1, width, 0] : [1, 0, 0, -1, 0, height], source: full, draw: { w: width, h: height } };
        }
        if (ok.type === 'crop') {
            const r = ok.rect;
            return { width: r.w, height: r.h, matrix: [1, 0, 0, 1, 0, 0], source: { sx: r.x, sy: r.y, sw: r.w, sh: r.h }, draw: { w: r.w, h: r.h } };
        }
        return { width: ok.width, height: ok.height, matrix: [1, 0, 0, 1, 0, 0], source: full, draw: { w: ok.width, h: ok.height } };
    }

    /** The picture size after a list of steps. Throws when any step is invalid or a result passes the pixel limit. */
    function finalSize(width, height, steps) {
        checkSize(width, height);
        let size = { width, height };
        for (const step of steps) {
            const plan = stepPlan(step, size.width, size.height);
            checkSize(plan.width, plan.height);
            size = { width: plan.width, height: plan.height };
        }
        return size;
    }

    // ---- brightness and contrast ---------------------------------------------------------------------------------

    const levelOf = (value) => clamp(whole(value) || 0, -100, 100);

    /** Changes RGBA pixel data in place: brightness and contrast each from -100 to 100 (0 changes nothing). Alpha is untouched. Returns the data. */
    function adjustPixels(data, brightness, contrast) {
        const b = levelOf(brightness) * 2.55;
        const c = levelOf(contrast) * 2.55;
        if (b === 0 && c === 0) return data;
        const factor = (259 * (c + 255)) / (255 * (259 - c));
        for (let i = 0; i + 3 < data.length; i += 4) {
            data[i] = factor * (data[i] - 128) + 128 + b;
            data[i + 1] = factor * (data[i + 1] - 128) + 128 + b;
            data[i + 2] = factor * (data[i + 2] - 128) + 128 + b;
        }
        return data;
    }

    // ---- state and history ------------------------------------------------------------------------------------

    /** An edit state is { steps, brightness, contrast }. It is small, so the history keeps whole states instead of pictures. */
    const initialState = () => Object.freeze({ steps: Object.freeze([]), brightness: 0, contrast: 0 });
    const withStep = (state, step) => Object.freeze({ steps: Object.freeze(state.steps.concat([step])), brightness: state.brightness, contrast: state.contrast });
    const withAdjust = (state, brightness, contrast) => Object.freeze({ steps: state.steps, brightness: levelOf(brightness), contrast: levelOf(contrast) });
    const isChanged = (state) => state.steps.length > 0 || state.brightness !== 0 || state.contrast !== 0;

    /** Undo history of up to `limit` steps (20 by default). push() forgets anything that was undone. */
    function createHistory(start, limit) {
        const max = limit || HISTORY_LIMIT;
        const first = start || initialState();
        let states = [first];
        let at = 0;
        return {
            current: () => states[at],
            push(state) {
                states = states.slice(0, at + 1);
                states.push(state);
                if (states.length > max + 1) states = states.slice(states.length - (max + 1));
                at = states.length - 1;
                return state;
            },
            undo() { if (at > 0) at -= 1; return states[at]; },
            redo() { if (at < states.length - 1) at += 1; return states[at]; },
            reset() { states = [first]; at = 0; return first; },
            canUndo: () => at > 0,
            canRedo: () => at < states.length - 1,
            depth: () => at,
        };
    }

    // ---- saving -------------------------------------------------------------------------------------------------

    /** The format a file extension is written back as, or null when it cannot be (GIF). jpeg is written as jpg. */
    function sameFormat(extension) {
        const ext = String(extension).toLowerCase();
        if (ext === 'jpeg') return 'jpg';
        return SAVE_FORMATS.includes(ext) ? ext : null;
    }

    /** True for a type edited from the drawn picture (see DECODED_EXTENSIONS). */
    const isDecoded = (extension) => DECODED_EXTENSIONS.includes(String(extension).toLowerCase());

    /** What an edit of a decoded type loses, as plain sentences for the panel. */
    function decodedNotes(extension) {
        const ext = String(extension).toLowerCase();
        const notes = ['The original ' + ext.toUpperCase() + ' file is not rewritten. The edited picture is saved as a new PNG, JPEG, WebP or BMP file.'];
        if (ext === 'apng') notes.push('Only the first frame of an animated PNG is edited. The copy is a still picture.');
        else if (ext === 'psd') notes.push('The flattened picture is edited. Layers, masks and text are not kept.');
        else if (ext === 'tif' || ext === 'tiff') notes.push('Only the page shown is edited. Other pages are not in the copy.');
        else if (ext === 'icns') notes.push('Only the icon size shown is edited. Other sizes are not in the copy.');
        else if (ext === 'ico' || ext === 'cur') notes.push('Only the image shown is edited. A cursor loses its hot spot and other sizes are not in the copy.');
        else if (ext === 'avif' || ext === 'heic' || ext === 'jxl') notes.push('The picture is decoded by this editor\'s browser, so it can be edited only when the browser can show it.');
        return notes;
    }

    /** The name of the saved copy: the original base name, "-edited", and the format. Safe as an export name (no folders). */
    function saveName(fileName, format) {
        if (!SAVE_FORMATS.includes(format)) throw new ImageEditError('format', 'That format cannot be written.');
        // eslint-disable-next-line no-control-regex
        const base = String(fileName || 'image').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '').replace(/\.[^.]*$/, '') || 'image';
        return base.slice(0, 150) + '-edited.' + format;
    }

    /** The MIME type the canvas is asked for. BMP has none the canvas can write, so it is encoded by encodeBmp. */
    const mimeFor = (format) => ({ png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' }[format] || null);

    /** JPEG and BMP have no transparency, so see-through pixels are flattened onto white before they are written. */
    const needsFlatten = (format) => format === 'jpg' || format === 'bmp';

    /** Encodes RGBA pixels as a 24-bit BMP (bottom-up rows, 4-byte padded). Transparent pixels are blended onto white. */
    function encodeBmp(rgba, width, height) {
        checkSize(width, height);
        if (rgba.length < width * height * 4) throw new ImageEditError('data', 'The pixel data is shorter than the picture size.');
        const stride = (width * 3 + 3) & ~3;
        const size = stride * height;
        const out = new Uint8Array(54 + size);
        const view = new DataView(out.buffer);
        out[0] = 0x42; out[1] = 0x4d;
        view.setUint32(2, out.length, true);
        view.setUint32(10, 54, true);
        view.setUint32(14, 40, true);
        view.setInt32(18, width, true);
        view.setInt32(22, height, true);
        view.setUint16(26, 1, true);
        view.setUint16(28, 24, true);
        view.setUint32(34, size, true);
        view.setInt32(38, 2835, true);
        view.setInt32(42, 2835, true);
        for (let y = 0; y < height; y++) {
            let at = 54 + (height - 1 - y) * stride;
            for (let x = 0; x < width; x++) {
                const i = (y * width + x) * 4;
                const a = rgba[i + 3] / 255;
                out[at++] = Math.round(rgba[i + 2] * a + 255 * (1 - a));
                out[at++] = Math.round(rgba[i + 1] * a + 255 * (1 - a));
                out[at++] = Math.round(rgba[i] * a + 255 * (1 - a));
            }
        }
        return out;
    }

    return {
        MAX_PIXELS, MAX_SIDE, HISTORY_LIMIT, EDITABLE_EXTENSIONS, NATIVE_EXTENSIONS, DECODED_EXTENSIONS, isDecoded, decodedNotes, SAVE_FORMATS, ImageEditError,
        checkSize, clampRect, rectFromPoints, moveRect, growRect, rectForKey, resizeDims, validateStep, stepPlan, finalSize,
        adjustPixels, initialState, withStep, withAdjust, isChanged, createHistory, sameFormat, saveName, mimeFor, needsFlatten, encodeBmp,
    };
});
