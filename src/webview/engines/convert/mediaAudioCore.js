/* Audio file parsing and writing for the converters: WAV (PCM 8/16/24/32 bit and 32-bit float) and AIFF (big-endian PCM, plus
 * the little-endian "sowt" variant), a mixdown, a resampler, trimming and a 16-bit PCM WAV and AIFF writer. Pure logic, no DOM and
 * no Web Audio: the other formats (mp3, m4a and so on) are decoded by the page and handed in as channel arrays. The input is
 * hostile: byte and sample caps apply, chunk sizes are bounds checked and nothing is read past the end of the file.
 * Classic script (window.UVMediaAudioCore) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVMediaAudioCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const LIMITS = Object.freeze({ MAX_BYTES: 256 * 1024 * 1024, MAX_SAMPLES: 80 * 1000 * 1000, MAX_CHANNELS: 8, MAX_RATE: 384000 });
    const RATES = Object.freeze([8000, 16000, 22050, 44100, 48000]);

    class AudioError extends Error { constructor(code, message) { super(message); this.name = 'AudioError'; this.code = code; } }
    const fail = (message, code) => { throw new AudioError(code || 'invalid', message); };

    const tag = (b, at) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);
    const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);

    function checkShape(channels, frames, rate) {
        if (!Number.isInteger(channels) || channels < 1 || channels > LIMITS.MAX_CHANNELS) fail('The audio has ' + channels + ' channels; 1 to ' + LIMITS.MAX_CHANNELS + ' are supported.', 'unsupported');
        if (!Number.isFinite(rate) || rate < 1 || rate > LIMITS.MAX_RATE) fail('The audio has an unusable sample rate.');
        if (frames * channels > LIMITS.MAX_SAMPLES) fail('The audio is longer than the ' + Math.round(LIMITS.MAX_SAMPLES / 1e6) + ' million sample conversion limit. Trim it first.', 'too-large');
    }

    /** Reads integer or float PCM samples of one frame layout into per-channel Float32Arrays in the range -1 to 1. */
    function readPcm(bytes, start, frames, channels, bits, bigEndian, isFloat) {
        const step = bits / 8;
        if (start + frames * channels * step > bytes.length) fail('The audio data is cut short.');
        const dv = view(bytes);
        const out = [];
        for (let c = 0; c < channels; c++) out.push(new Float32Array(frames));
        let p = start;
        for (let i = 0; i < frames; i++) {
            for (let c = 0; c < channels; c++) {
                let v;
                if (isFloat) v = dv.getFloat32(p, !bigEndian);
                else if (bits === 8) v = bigEndian ? (bytes[p] << 24 >> 24) / 128 : (bytes[p] - 128) / 128;
                else if (bits === 16) v = dv.getInt16(p, !bigEndian) / 32768;
                else if (bits === 24) {
                    const raw = bigEndian ? (bytes[p] << 16) | (bytes[p + 1] << 8) | bytes[p + 2] : bytes[p] | (bytes[p + 1] << 8) | (bytes[p + 2] << 16);
                    v = ((raw << 8) >> 8) / 8388608;
                } else v = dv.getInt32(p, !bigEndian) / 2147483648;
                out[c][i] = Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0;
                p += step;
            }
        }
        return out;
    }

    /** Parses a RIFF WAV file. Returns { sampleRate, channels: Float32Array[] }. */
    function parseWav(bytes) {
        if (bytes.length < 12 || tag(bytes, 0) !== 'RIFF' || tag(bytes, 8) !== 'WAVE') fail('This is not a WAV file: the RIFF and WAVE markers are missing.');
        if (bytes.length > LIMITS.MAX_BYTES) fail('The file is larger than the ' + Math.round(LIMITS.MAX_BYTES / 1048576) + ' MB conversion limit.', 'too-large');
        const dv = view(bytes);
        let fmt = null; let data = null; let pos = 12;
        while (pos + 8 <= bytes.length) {
            const id = tag(bytes, pos); const len = dv.getUint32(pos + 4, true);
            const body = pos + 8;
            if (id === 'fmt ' && !fmt) {
                if (len < 16 || body + 16 > bytes.length) fail('The WAV format chunk is too short.');
                let format = dv.getUint16(body, true);
                if (format === 0xfffe && len >= 26 && body + 26 <= bytes.length) format = dv.getUint16(body + 24, true);
                fmt = { format, channels: dv.getUint16(body + 2, true), rate: dv.getUint32(body + 4, true), bits: dv.getUint16(body + 14, true) };
            } else if (id === 'data' && !data) {
                data = { start: body, len: Math.min(len, bytes.length - body) };
            }
            if (fmt && data) break;
            pos = body + len + (len & 1);
        }
        if (!fmt) fail('The WAV file has no format chunk.');
        if (!data) fail('The WAV file has no audio data.');
        const isFloat = fmt.format === 3;
        if (fmt.format !== 1 && !isFloat) fail('This WAV file uses compression (format ' + fmt.format + '), which is not decoded here.', 'unsupported');
        if (isFloat ? fmt.bits !== 32 : ![8, 16, 24, 32].includes(fmt.bits)) fail('A ' + fmt.bits + '-bit WAV file is not supported.', 'unsupported');
        const frames = Math.floor(data.len / (fmt.channels * (fmt.bits / 8)));
        checkShape(fmt.channels, frames, fmt.rate);
        return { sampleRate: fmt.rate, channels: readPcm(bytes, data.start, frames, fmt.channels, fmt.bits, false, isFloat) };
    }

    /** Reads an 80-bit IEEE extended number (the AIFF sample rate) at the given offset. */
    function readExtended(dv, at) {
        const exp = dv.getUint16(at) & 0x7fff;
        const hi = dv.getUint32(at + 2); const lo = dv.getUint32(at + 6);
        if (exp === 0 && hi === 0 && lo === 0) return 0;
        if (exp === 0x7fff) return NaN;
        return (hi * 4294967296 + lo) * Math.pow(2, exp - 16383 - 63);
    }

    function writeExtended(dv, at, value) {
        if (value > 0) {
            let exp = Math.floor(Math.log2(value));
            let mant = value / Math.pow(2, exp);
            if (mant >= 2) { mant /= 2; exp++; }
            const m = Math.round(mant * Math.pow(2, 63));
            const hi = Math.floor(m / 4294967296); const lo = m % 4294967296;
            dv.setUint16(at, exp + 16383); dv.setUint32(at + 2, hi >>> 0); dv.setUint32(at + 6, lo >>> 0);
        }
    }

    /** Parses an AIFF or AIFF-C file (uncompressed PCM only). Returns { sampleRate, channels }. */
    function parseAiff(bytes) {
        if (bytes.length < 12 || tag(bytes, 0) !== 'FORM') fail('This is not an AIFF file: the FORM marker is missing.');
        const form = tag(bytes, 8);
        if (form !== 'AIFF' && form !== 'AIFC') fail('This is not an AIFF file: the AIFF marker is missing.');
        if (bytes.length > LIMITS.MAX_BYTES) fail('The file is larger than the ' + Math.round(LIMITS.MAX_BYTES / 1048576) + ' MB conversion limit.', 'too-large');
        const dv = view(bytes);
        let comm = null; let sound = null; let pos = 12;
        while (pos + 8 <= bytes.length) {
            const id = tag(bytes, pos); const len = dv.getUint32(pos + 4);
            const body = pos + 8;
            if (id === 'COMM' && !comm) {
                if (len < 18 || body + 18 > bytes.length) fail('The AIFF format chunk is too short.');
                comm = { channels: dv.getInt16(body), frames: dv.getUint32(body + 2), bits: dv.getInt16(body + 6), rate: readExtended(dv, body + 8), codec: 'NONE' };
                if (form === 'AIFC') {
                    if (len < 22 || body + 22 > bytes.length) fail('The AIFF-C format chunk is too short.');
                    comm.codec = tag(bytes, body + 18);
                }
            } else if (id === 'SSND' && !sound) {
                if (len < 8 || body + 8 > bytes.length) fail('The AIFF sound chunk is too short.');
                sound = { start: body + 8 + dv.getUint32(body), len: Math.min(len - 8, bytes.length - (body + 8)) };
            }
            if (comm && sound) break;
            pos = body + len + (len & 1);
        }
        if (!comm) fail('The AIFF file has no format chunk.');
        if (!sound) fail('The AIFF file has no audio data.');
        if (comm.codec !== 'NONE' && comm.codec !== 'sowt') fail('This AIFF-C file uses the "' + comm.codec + '" codec, which is not decoded here.', 'unsupported');
        if (![8, 16, 24, 32].includes(comm.bits)) fail('A ' + comm.bits + '-bit AIFF file is not supported.', 'unsupported');
        checkShape(comm.channels, comm.frames, comm.rate);
        const fits = Math.floor(Math.max(0, bytes.length - sound.start) / (comm.channels * comm.bits / 8));
        if (comm.frames > fits) fail('The audio data is cut short.');
        return { sampleRate: Math.round(comm.rate), channels: readPcm(bytes, sound.start, comm.frames, comm.channels, comm.bits, comm.codec !== 'sowt', false) };
    }

    const toInt16 = (v) => { const x = Math.round((Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0) * 32767); return x; };

    /** 16-bit PCM WAV bytes from channel arrays. */
    function writeWav(channels, sampleRate) {
        const frames = channels[0].length; const n = channels.length;
        checkShape(n, frames, sampleRate);
        const dataLen = frames * n * 2;
        if (dataLen + 44 > 0xffffffff) fail('The audio is too long for a WAV file.', 'too-large');
        const out = new Uint8Array(44 + dataLen); const dv = view(out);
        const put = (at, s) => { for (let i = 0; i < 4; i++) out[at + i] = s.charCodeAt(i); };
        put(0, 'RIFF'); dv.setUint32(4, 36 + dataLen, true); put(8, 'WAVE'); put(12, 'fmt ');
        dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, n, true); dv.setUint32(24, sampleRate, true);
        dv.setUint32(28, sampleRate * n * 2, true); dv.setUint16(32, n * 2, true); dv.setUint16(34, 16, true); put(36, 'data'); dv.setUint32(40, dataLen, true);
        let p = 44;
        for (let i = 0; i < frames; i++) for (let c = 0; c < n; c++) { dv.setInt16(p, toInt16(channels[c][i]), true); p += 2; }
        return out;
    }

    /** 16-bit big-endian AIFF bytes from channel arrays. */
    function writeAiff(channels, sampleRate) {
        const frames = channels[0].length; const n = channels.length;
        checkShape(n, frames, sampleRate);
        const dataLen = frames * n * 2;
        if (dataLen + 54 > 0x7fffffff) fail('The audio is too long for an AIFF file.', 'too-large');
        const pad = dataLen & 1;
        const out = new Uint8Array(12 + 26 + 16 + dataLen + pad); const dv = view(out);
        const put = (at, s) => { for (let i = 0; i < 4; i++) out[at + i] = s.charCodeAt(i); };
        put(0, 'FORM'); dv.setUint32(4, out.length - 8); put(8, 'AIFF');
        put(12, 'COMM'); dv.setUint32(16, 18); dv.setInt16(20, n); dv.setUint32(22, frames); dv.setInt16(26, 16); writeExtended(dv, 28, sampleRate);
        put(38, 'SSND'); dv.setUint32(42, dataLen + 8); dv.setUint32(46, 0); dv.setUint32(50, 0);
        let p = 54;
        for (let i = 0; i < frames; i++) for (let c = 0; c < n; c++) { dv.setInt16(p, toInt16(channels[c][i])); p += 2; }
        return out;
    }

    /** Average of all channels as one channel. */
    function mixdown(channels) {
        if (channels.length === 1) return channels;
        const out = new Float32Array(channels[0].length);
        for (const ch of channels) for (let i = 0; i < out.length; i++) out[i] += ch[i];
        for (let i = 0; i < out.length; i++) out[i] /= channels.length;
        return [out];
    }

    /** Keeps the part between start and end seconds (end optional). Returns channel arrays. */
    function trim(channels, sampleRate, startSec, endSec) {
        const total = channels[0].length;
        const from = Math.max(0, Math.min(total, Math.round((startSec || 0) * sampleRate)));
        const to = endSec === undefined || endSec === null ? total : Math.max(from, Math.min(total, Math.round(endSec * sampleRate)));
        if (to <= from) fail('The trim range is empty: nothing is left between the start and end times.', 'invalid');
        return from === 0 && to === total ? channels : channels.map((c) => c.slice(from, to));
    }

    /** Resamples one channel: window average when making the rate lower, linear interpolation when higher. */
    function resampleChannel(input, from, to) {
        const ratio = from / to;
        const frames = Math.max(1, Math.round(input.length / ratio));
        const out = new Float32Array(frames);
        for (let i = 0; i < frames; i++) {
            if (ratio > 1) {
                const a = Math.floor(i * ratio); const b = Math.min(input.length, Math.max(a + 1, Math.floor((i + 1) * ratio)));
                let sum = 0; for (let k = a; k < b; k++) sum += input[k];
                out[i] = sum / (b - a);
            } else {
                const pos = i * ratio; const k = Math.floor(pos); const frac = pos - k;
                const next = input[Math.min(input.length - 1, k + 1)];
                out[i] = input[Math.min(input.length - 1, k)] * (1 - frac) + next * frac;
            }
        }
        return out;
    }

    function resample(channels, from, to) {
        if (from === to) return channels;
        checkShape(channels.length, Math.ceil(channels[0].length * to / from), to);
        return channels.map((c) => resampleChannel(c, from, to));
    }

    /** Parses the option suffix of a format key, e.g. "wav:rate=16000,mono=1,start=1.5,end=4". */
    function parseOptions(text) {
        const opts = {};
        for (const part of String(text || '').split(',').filter(Boolean)) {
            const [k, v] = part.split('=');
            if (k === 'mono') opts.mono = v === '1';
            else if (k === 'rate') { const n = Number(v); if (!RATES.includes(n)) fail('The sample rate must be one of ' + RATES.join(', ') + '.'); opts.rate = n; }
            else if (k === 'start' || k === 'end') { const n = Number(v); if (!Number.isFinite(n) || n < 0) fail('The ' + k + ' time must be a number of seconds, zero or more.'); opts[k] = n; }
            else fail('Unknown audio option "' + String(k).slice(0, 20) + '".');
        }
        return opts;
    }

    /** Applies trim, mixdown and resampling in that order. Returns { channels, sampleRate }. */
    function process(audio, opts) {
        let channels = audio.channels; let rate = audio.sampleRate;
        if (opts.start !== undefined || opts.end !== undefined) channels = trim(channels, rate, opts.start, opts.end);
        if (opts.mono) channels = mixdown(channels);
        if (opts.rate && opts.rate !== rate) { channels = resample(channels, rate, opts.rate); rate = opts.rate; }
        return { channels, sampleRate: rate };
    }

    return { LIMITS, RATES, AudioError, parseWav, parseAiff, writeWav, writeAiff, mixdown, trim, resample, parseOptions, process };
});
