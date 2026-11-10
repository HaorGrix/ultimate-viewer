/* Shared pure helpers for the medical and 3D scene viewers: grey-scale window and level mapping, percentile ranges, and a gzip reader
 * that stops as soon as its output would pass a cap. No DOM. Loaded as a classic script (window.UVMedCore) and in Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVMedCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** Largest picture the viewers draw, in pixels per slice. */
    const MAX_PIXELS = 50 * 1024 * 1024;
    /** Largest decompressed size accepted for a gzip file. */
    const MAX_INFLATED = 256 * 1024 * 1024;

    /** Maps values to grey RGBA. `center` and `width` are the window; `invert` flips black and white. Non-finite values draw black. */
    function windowToRgba(values, center, width, invert) {
        const out = new Uint8ClampedArray(values.length * 4);
        const w = Math.max(Number.isFinite(width) ? width : 1, 1e-9);
        const low = center - w / 2;
        for (let i = 0; i < values.length; i++) {
            const v = values[i];
            let g = Number.isFinite(v) ? ((v - low) / w) * 255 : 0;
            if (g < 0) g = 0; else if (g > 255) g = 255;
            if (invert) g = 255 - g;
            const o = i * 4;
            out[o] = g; out[o + 1] = g; out[o + 2] = g; out[o + 3] = 255;
        }
        return out;
    }

    /** The value range between two percentiles of a sample of the values (at most 65536 values are looked at). */
    function percentileRange(values, lowFraction, highFraction) {
        const step = Math.max(1, Math.floor(values.length / 65536));
        const sample = [];
        for (let i = 0; i < values.length; i += step) if (Number.isFinite(values[i])) sample.push(values[i]);
        if (!sample.length) return { min: 0, max: 1 };
        sample.sort((a, b) => a - b);
        const at = (f) => sample[Math.min(sample.length - 1, Math.max(0, Math.floor(f * (sample.length - 1))))];
        let min = at(lowFraction);
        let max = at(highFraction);
        if (!(max > min)) { min = sample[0]; max = sample[sample.length - 1]; }
        if (!(max > min)) max = min + 1;
        return { min, max };
    }

    /** Window centre and width that cover a value range. */
    function windowFromRange(range) {
        return { center: (range.min + range.max) / 2, width: Math.max(range.max - range.min, 1e-9) };
    }

    /** Decompresses a gzip stream with the fflate library, refusing output beyond `cap` bytes. Input is fed in small slices so no step expands far past the cap. */
    function gunzipCapped(fflate, data, cap) {
        const limit = cap || MAX_INFLATED;
        const chunks = [];
        let total = 0;
        let failure = null;
        const stream = new fflate.Gunzip((chunk) => {
            if (failure) return;
            total += chunk.length;
            if (total > limit) { failure = new Error('The compressed file expands to more than ' + Math.round(limit / 1048576) + ' MB.'); return; }
            chunks.push(chunk);
        });
        const slice = 16384;
        try {
            for (let i = 0; i < data.length && !failure; i += slice) stream.push(data.subarray(i, Math.min(data.length, i + slice)), i + slice >= data.length);
        } catch (error) {
            throw new Error('The gzip data is damaged: ' + (error && error.message ? error.message : String(error)), { cause: error });
        }
        if (failure) throw failure;
        const out = new Uint8Array(total);
        let at = 0;
        for (const c of chunks) { out.set(c, at); at += c.length; }
        return out;
    }

    const isGzip = (b) => !!b && b.length > 18 && b[0] === 0x1f && b[1] === 0x8b && b[2] === 8;

    /** Text from bytes with control characters other than tab and newline replaced, cut to `max` characters. */
    function cleanText(bytes, max) {
        let s = '';
        const n = Math.min(bytes.length, max || 256);
        for (let i = 0; i < n; i++) {
            const c = bytes[i];
            if (c === 0) break;
            s += c < 32 || c === 127 ? ' ' : String.fromCharCode(c);
        }
        return s.trim();
    }

    return { windowToRgba, percentileRange, windowFromRange, gunzipCapped, isGzip, cleanText, MAX_PIXELS, MAX_INFLATED };
});
