/* Raw PCM audio helper. A .pcm file has no header, so the sample rate, channel count and bit depth are assumptions the
 * person can change. This file turns the bytes into waveform peaks and into an in-memory WAV file for the player. Samples are
 * little-endian; 8-bit is unsigned and 16, 24 and 32 bit are signed integers, as WAV stores them. Only the first 64 MiB is used.
 * No DOM. Loaded as a classic script (window.UVStreamPcm) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVStreamPcm = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MAX_BYTES = 64 * 1048576;
    const RATES = [8000, 11025, 16000, 22050, 32000, 44100, 48000, 88200, 96000];
    const DEFAULTS = { rate: 44100, channels: 1, bits: 16 };

    /** Validated settings: unknown values fall back to the defaults. */
    function normalise(opts) {
        const o = opts || {};
        const rate = Number.isInteger(o.rate) && o.rate >= 1000 && o.rate <= 384000 ? o.rate : DEFAULTS.rate;
        const channels = o.channels >= 1 && o.channels <= 8 && Number.isInteger(o.channels) ? o.channels : DEFAULTS.channels;
        const bits = [8, 16, 24, 32].includes(o.bits) ? o.bits : DEFAULTS.bits;
        return { rate, channels, bits };
    }

    /** Facts about the file under the given assumptions. */
    function describe(length, opts) {
        const s = normalise(opts);
        const used = Math.min(length, MAX_BYTES);
        const frameBytes = (s.bits / 8) * s.channels;
        const frames = Math.floor(used / frameBytes);
        return { settings: s, frameBytes, frames, seconds: frames / s.rate, leftover: used - frames * frameBytes, truncated: length > MAX_BYTES, usedBytes: used };
    }

    /** One sample as a number from -1 to 1. `at` is the byte offset of the sample. */
    function sample(bytes, at, bits) {
        if (bits === 8) return (bytes[at] - 128) / 128;
        if (bits === 16) { const v = bytes[at] | (bytes[at + 1] << 8); return (v > 32767 ? v - 65536 : v) / 32768; }
        if (bits === 24) { const v = bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16); return (v > 8388607 ? v - 16777216 : v) / 8388608; }
        return ((bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16) | (bytes[at + 3] << 24)) | 0) / 2147483648;
    }

    /** Per-column [min, max] of the first channel, `columns` columns wide. */
    function peaks(bytes, opts, columns) {
        const d = describe(bytes.length, opts);
        const cols = Math.max(1, Math.min(Math.floor(columns) || 1, 4096));
        const out = [];
        if (!d.frames) return out;
        for (let c = 0; c < cols; c++) {
            const from = Math.floor((c * d.frames) / cols);
            const to = Math.max(from + 1, Math.floor(((c + 1) * d.frames) / cols));
            const stride = Math.max(1, Math.floor((to - from) / 256));
            let lo = 1; let hi = -1;
            for (let f = from; f < to && f < d.frames; f += stride) {
                const v = sample(bytes, f * d.frameBytes, d.settings.bits);
                if (v < lo) lo = v;
                if (v > hi) hi = v;
            }
            out.push([lo, hi]);
        }
        return out;
    }

    /** A WAV file (header plus the samples) for the player, or null when there is no whole frame. */
    function toWav(bytes, opts) {
        const d = describe(bytes.length, opts);
        if (!d.frames) return null;
        const dataLength = d.frames * d.frameBytes;
        const out = new Uint8Array(44 + dataLength);
        const dv = new DataView(out.buffer);
        const text = (at, s) => { for (let i = 0; i < s.length; i++) out[at + i] = s.charCodeAt(i); };
        text(0, 'RIFF'); dv.setUint32(4, 36 + dataLength, true); text(8, 'WAVE'); text(12, 'fmt ');
        dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, d.settings.channels, true);
        dv.setUint32(24, d.settings.rate, true); dv.setUint32(28, d.settings.rate * d.frameBytes, true);
        dv.setUint16(32, d.frameBytes, true); dv.setUint16(34, d.settings.bits, true);
        text(36, 'data'); dv.setUint32(40, dataLength, true);
        out.set(bytes.subarray(0, dataLength), 44);
        return out;
    }

    return { normalise, describe, peaks, toWav, sample, RATES, DEFAULTS, MAX_BYTES };
});
