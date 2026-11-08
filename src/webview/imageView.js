/* Image viewer helpers: zoom, pan, fit and a photo details (EXIF) reader.
 * Loaded as a classic script (window.UVImage) and in Node tests via module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVImage = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MIN_ZOOM = 0.05;
    const MAX_ZOOM = 32;

    /** Clamps a zoom factor to the supported range. */
    function clampZoom(value) {
        return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
    }

    /** The zoom that fits an image of `natural` size inside `box` without upscaling past 1:1. */
    function fitZoom(natural, box) {
        if (!natural.width || !natural.height) return 1;
        return Math.min(1, box.width / natural.width, box.height / natural.height);
    }

    /**
     * The smoothing to use for a picture shown at `zoom` (CSS pixels per picture pixel) on a screen with `ratio` device
     * pixels per CSS pixel. When each picture pixel covers two or more device pixels, smoothing only blurs edges, so the
     * picture is drawn pixel by pixel; below that, normal smoothing keeps downscaled photos clean.
     */
    function renderingFor(zoom, ratio) {
        return zoom * (ratio || 1) >= 2 ? 'pixelated' : 'auto';
    }

    // ---- EXIF (JPEG APP1) ------------------------------------------------

    const TAGS = {
        0x010f: 'Make', 0x0110: 'Model', 0x0112: 'Orientation', 0x0131: 'Software', 0x0132: 'DateTime',
        0x829a: 'ExposureTime', 0x829d: 'FNumber', 0x8827: 'ISO', 0x9003: 'DateTimeOriginal',
        0x920a: 'FocalLength', 0xa002: 'PixelXDimension', 0xa003: 'PixelYDimension', 0xa434: 'LensModel',
    };
    const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };

    function readValue(view, tiff, little, type, count, valueOffset, entryOffset) {
        const size = (TYPE_SIZE[type] || 1) * count;
        const at = size <= 4 ? entryOffset + 8 : tiff + valueOffset;
        if (at + size > view.byteLength) return null;
        if (type === 2) {
            let text = '';
            for (let i = 0; i < count; i++) {
                const code = view.getUint8(at + i);
                if (code === 0) break;
                text += String.fromCharCode(code);
            }
            return text.trim();
        }
        if (type === 3) return view.getUint16(at, little);
        if (type === 4) return view.getUint32(at, little);
        if (type === 5) {
            const den = view.getUint32(at + 4, little);
            return den === 0 ? null : view.getUint32(at, little) / den;
        }
        return null;
    }

    function readIfd(view, tiff, offset, little, out, depth) {
        if (depth > 3 || tiff + offset + 2 > view.byteLength) return;
        const count = view.getUint16(tiff + offset, little);
        for (let i = 0; i < Math.min(count, 200); i++) {
            const entry = tiff + offset + 2 + i * 12;
            if (entry + 12 > view.byteLength) return;
            const tag = view.getUint16(entry, little);
            const type = view.getUint16(entry + 2, little);
            const n = view.getUint32(entry + 4, little);
            const valueOffset = view.getUint32(entry + 8, little);
            if (tag === 0x8769) { readIfd(view, tiff, valueOffset, little, out, depth + 1); continue; }
            const name = TAGS[tag];
            if (!name) continue;
            const value = readValue(view, tiff, little, type, n, valueOffset, entry);
            if (value !== null && value !== '') out[name] = value;
        }
    }

    /**
     * Reads camera details from a JPEG. Returns an object of the tags found, empty when the file has no
     * EXIF block or is not a JPEG. Never throws on malformed data.
     */
    function readExif(bytes) {
        const out = {};
        try {
            if (bytes.length < 12 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return out;
            const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
            let offset = 2;
            while (offset + 4 < bytes.length) {
                if (bytes[offset] !== 0xff) break;
                const marker = bytes[offset + 1];
                const length = view.getUint16(offset + 2);
                if (marker === 0xe1 && bytes[offset + 4] === 0x45 && bytes[offset + 5] === 0x78 && bytes[offset + 6] === 0x69 && bytes[offset + 7] === 0x66) {
                    const tiff = offset + 10;
                    const little = view.getUint16(tiff) === 0x4949;
                    readIfd(view, tiff, view.getUint32(tiff + 4, little), little, out, 0);
                    break;
                }
                if (marker === 0xda || length < 2) break;
                offset += 2 + length;
            }
        } catch {
            return out;
        }
        return out;
    }

    /** Turns raw EXIF values into display strings, for example 0.008 -> "1/125 s". */
    function formatExif(exif) {
        const rows = [];
        const add = (label, value) => { if (value !== undefined && value !== '') rows.push([label, String(value)]); };
        add('Camera', [exif.Make, exif.Model].filter(Boolean).join(' '));
        add('Lens', exif.LensModel);
        add('Taken', exif.DateTimeOriginal || exif.DateTime);
        if (exif.ExposureTime) add('Exposure', exif.ExposureTime >= 1 ? `${exif.ExposureTime} s` : `1/${Math.round(1 / exif.ExposureTime)} s`);
        if (exif.FNumber) add('Aperture', `f/${Number(exif.FNumber.toFixed(1))}`);
        if (exif.ISO) add('ISO', exif.ISO);
        if (exif.FocalLength) add('Focal length', `${Number(exif.FocalLength.toFixed(1))} mm`);
        if (exif.PixelXDimension && exif.PixelYDimension) add('Size in file', `${exif.PixelXDimension} x ${exif.PixelYDimension}`);
        add('Software', exif.Software);
        return rows;
    }

    // ---- interactive viewer ----------------------------------------------

    /**
     * Makes `img` zoomable and pannable inside `stage`. Returns { zoomIn, zoomOut, fit, actual, destroy, getZoom }.
     * Mouse wheel with Ctrl or Cmd zooms, dragging pans, and the arrow keys pan when the stage has focus.
     */
    function attach(stage, img, onChange) {
        let zoom = 1;
        let panX = 0;
        let panY = 0;
        let drag = null;

        const apply = () => {
            img.style.transform = `translate(${panX}px, ${panY}px) scale(${zoom})`;
            const view = img.ownerDocument && img.ownerDocument.defaultView;
            img.style.imageRendering = renderingFor(zoom, view && view.devicePixelRatio);
            if (onChange) onChange(zoom);
        };
        const set = (value) => { zoom = clampZoom(value); apply(); };
        const fit = () => {
            panX = 0; panY = 0;
            zoom = fitZoom({ width: img.naturalWidth, height: img.naturalHeight }, { width: stage.clientWidth - 32, height: stage.clientHeight - 32 });
            apply();
        };
        const actual = () => { panX = 0; panY = 0; set(1); };

        const onWheel = (event) => {
            if (!(event.ctrlKey || event.metaKey)) return;
            event.preventDefault();
            set(zoom * (event.deltaY < 0 ? 1.1 : 1 / 1.1));
        };
        const onDown = (event) => {
            drag = { x: event.clientX - panX, y: event.clientY - panY };
            stage.setPointerCapture(event.pointerId);
            stage.classList.add('dragging');
        };
        const onMove = (event) => {
            if (!drag) return;
            panX = event.clientX - drag.x;
            panY = event.clientY - drag.y;
            apply();
        };
        const onUp = () => { drag = null; stage.classList.remove('dragging'); };
        const onKey = (event) => {
            const step = 40;
            if (event.key === 'ArrowLeft') panX += step;
            else if (event.key === 'ArrowRight') panX -= step;
            else if (event.key === 'ArrowUp') panY += step;
            else if (event.key === 'ArrowDown') panY -= step;
            else if (event.key === '+' || event.key === '=') set(zoom * 1.25);
            else if (event.key === '-') set(zoom / 1.25);
            else if (event.key === '0') fit();
            else return;
            event.preventDefault();
            apply();
        };

        stage.addEventListener('wheel', onWheel, { passive: false });
        stage.addEventListener('pointerdown', onDown);
        stage.addEventListener('pointermove', onMove);
        stage.addEventListener('pointerup', onUp);
        stage.addEventListener('pointercancel', onUp);
        stage.addEventListener('keydown', onKey);
        if (img.complete && img.naturalWidth) fit(); else img.addEventListener('load', fit, { once: true });

        return {
            zoomIn: () => set(zoom * 1.25),
            zoomOut: () => set(zoom / 1.25),
            fit,
            actual,
            getZoom: () => zoom,
            setZoom: set,
            destroy() {
                img.removeEventListener('load', fit);
                stage.removeEventListener('wheel', onWheel);
                stage.removeEventListener('pointerdown', onDown);
                stage.removeEventListener('pointermove', onMove);
                stage.removeEventListener('pointerup', onUp);
                stage.removeEventListener('pointercancel', onUp);
                stage.removeEventListener('keydown', onKey);
            },
        };
    }

    return { clampZoom, fitZoom, renderingFor, readExif, formatExif, attach, MIN_ZOOM, MAX_ZOOM };
});
