/* AIFF and AIFC (uncompressed) to WAV. The editor's audio player does not decode AIFF, but it plays WAV, so the sound data is copied
 * with the byte order and the 8-bit sign changed. Compressed AIFC (ima4, ulaw and others) is refused with a plain sentence.
 * A file that ends early plays what it holds. Loaded as a classic script (window.UVAiffCore) and in Node tests via module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVAiffCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MAX_OUTPUT = 512 * 1048576;
    const ascii = (b, at, n) => String.fromCharCode.apply(null, Array.from(b.subarray(at, at + n)));

    /** The 80-bit IEEE extended sample rate of the COMM chunk. */
    function extendedToNumber(b, at) {
        const exponent = ((b[at] & 0x7f) << 8) | b[at + 1];
        const hi = ((b[at + 2] << 24) | (b[at + 3] << 16) | (b[at + 4] << 8) | b[at + 5]) >>> 0;
        const lo = ((b[at + 6] << 24) | (b[at + 7] << 16) | (b[at + 8] << 8) | b[at + 9]) >>> 0;
        if (exponent === 0 && hi === 0 && lo === 0) return 0;
        return (hi * 4294967296 + lo) * Math.pow(2, exponent - 16383 - 63);
    }

    /**
     * @param {Uint8Array} bytes an AIFF or AIFC file
     * @returns {Uint8Array} a WAV file
     */
    function toWav(bytes) {
        if (!bytes || bytes.length < 12 || ascii(bytes, 0, 4) !== 'FORM' || !/^AIF[FC]$/.test(ascii(bytes, 8, 4))) throw new Error('This is not an AIFF file.');
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const isAifc = ascii(bytes, 8, 4) === 'AIFC';
        let comm = null;
        let sound = null;
        let at = 12;
        while (at + 8 <= bytes.length) {
            const id = ascii(bytes, at, 4);
            const size = view.getUint32(at + 4, false);
            const body = at + 8;
            if (id === 'COMM' && body + 18 <= bytes.length) {
                comm = { channels: view.getUint16(body, false), frames: view.getUint32(body + 2, false), bits: view.getUint16(body + 6, false), rate: extendedToNumber(bytes, body + 8), compression: isAifc && body + 22 <= bytes.length ? ascii(bytes, body + 18, 4) : 'NONE' };
            } else if (id === 'SSND' && body + 8 <= bytes.length) {
                const start = body + 8 + view.getUint32(body, false);
                sound = { start, end: Math.min(bytes.length, body + size) };
            }
            at = body + size + (size & 1);
        }
        if (!comm) throw new Error('This AIFF file has no format chunk.');
        if (!sound) throw new Error('This AIFF file has no sound data.');
        if (!['NONE', 'twos', 'sowt', 'in24', 'in32'].includes(comm.compression)) throw new Error('This AIFF file uses a compression (' + comm.compression.trim() + ') that the player cannot decode.');
        const { channels, bits } = comm;
        const rate = Math.round(comm.rate);
        if (!channels || channels > 8 || ![8, 16, 24, 32].includes(bits) || !(rate >= 1000 && rate <= 768000)) throw new Error('This AIFF file has a sound format that the player cannot decode.');
        const width = bits / 8;
        const frameBytes = width * channels;
        const available = Math.floor(Math.max(0, sound.end - sound.start) / frameBytes);
        const frames = Math.min(comm.frames, available);
        const dataBytes = frames * frameBytes;
        if (!frames) throw new Error('This AIFF file holds no sound data.');
        if (44 + dataBytes > MAX_OUTPUT) throw new Error('This AIFF file is too large to play here.');
        const out = new Uint8Array(44 + dataBytes);
        const o = new DataView(out.buffer);
        const put = (pos, text) => { for (let i = 0; i < text.length; i++) out[pos + i] = text.charCodeAt(i); };
        put(0, 'RIFF'); o.setUint32(4, 36 + dataBytes, true); put(8, 'WAVEfmt ');
        o.setUint32(16, 16, true); o.setUint16(20, 1, true); o.setUint16(22, channels, true); o.setUint32(24, rate, true);
        o.setUint32(28, rate * frameBytes, true); o.setUint16(32, frameBytes, true); o.setUint16(34, bits, true);
        put(36, 'data'); o.setUint32(40, dataBytes, true);
        const littleEndian = comm.compression === 'sowt';
        for (let i = 0; i < dataBytes; i += width) {
            const src = sound.start + i;
            if (width === 1) out[44 + i] = (bytes[src] + 128) & 0xff;
            else for (let k = 0; k < width; k++) out[44 + i + k] = bytes[src + (littleEndian ? k : width - 1 - k)];
        }
        return out;
    }

    return { toWav };
});
