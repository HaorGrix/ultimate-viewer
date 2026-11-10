/* Pixel decoders for the extra image formats: TGA, DDS (uncompressed and DXT1/3/5), PPM/PGM/PBM/PNM, Radiance HDR and OpenEXR
 * (uncompressed, ZIP and ZIPS; PIZ and the rest show the header only). Each decoder returns
 * { width, height, rgba: Uint8ClampedArray, info: [[label, value]] } or { error: 'plain sentence' } and never throws on a bad file.
 * No DOM. Loaded as a classic script (window.UVImgDecode) and in Node tests through module.exports.
 * Every file is hostile: sizes are checked before any allocation, every read is bounds-checked and loops are counted. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVImgDecode = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** Largest decoded picture, in pixels (RGBA output is four bytes per pixel). */
    const MAX_PIXELS = 50 * 1000 * 1000;
    /** Files above this size are refused before decoding. */
    const MAX_BYTES = 256 * 1024 * 1024;

    const ascii = (bytes, start, end) => {
        let out = '';
        for (let i = start; i < end && i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
        return out;
    };
    const u16 = (b, o) => b[o] | (b[o + 1] << 8);
    const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
    const fail = (error) => ({ error });

    /** Null when the size is acceptable, otherwise a plain sentence. */
    function checkSize(width, height) {
        if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) return 'The image size in the file is not valid.';
        if (width * height > MAX_PIXELS) return `The image is ${width} x ${height} pixels. The viewer decodes at most ${MAX_PIXELS / 1e6} megapixels to protect memory.`;
        return null;
    }

    // ---- detection -----------------------------------------------------------

    /** Content kind of the extra raster formats, or null. TGA has no magic number, so it is only accepted with the extension. */
    function sniff(bytes, ext) {
        if (!bytes || bytes.length < 4) return null;
        if (ascii(bytes, 0, 4) === 'DDS ') return 'dds';
        if (ascii(bytes, 0, 2) === '#?') return ascii(bytes, 0, 10) === '#?RADIANCE' || ascii(bytes, 0, 6) === '#?RGBE' ? 'hdr' : null;
        if (bytes[0] === 0x76 && bytes[1] === 0x2f && bytes[2] === 0x31 && bytes[3] === 0x01) return 'exr';
        if (bytes[0] === 0x50 && bytes[1] >= 0x31 && bytes[1] <= 0x36 && (bytes[2] === 0x0a || bytes[2] === 0x20 || bytes[2] === 0x0d || bytes[2] === 0x09 || bytes[2] === 0x23)) return 'pnm';
        if (ext === 'tga' && bytes.length >= 18 && [1, 2, 3, 9, 10, 11].includes(bytes[2])) return 'tga';
        return null;
    }

    // ---- TGA -------------------------------------------------------------------

    function decodeTga(bytes) {
        if (bytes.length < 18) return fail('The file is too short to be a TGA image.');
        const idLen = bytes[0];
        const cmapType = bytes[1];
        const type = bytes[2];
        const cmapFirst = u16(bytes, 3);
        const cmapLen = u16(bytes, 5);
        const cmapDepth = bytes[7];
        const width = u16(bytes, 12);
        const height = u16(bytes, 14);
        const bpp = bytes[16];
        const desc = bytes[17];
        const problem = checkSize(width, height);
        if (problem) return fail(problem);
        const indexed = type === 1 || type === 9;
        const grey = type === 3 || type === 11;
        const rle = type >= 9;
        if (![1, 2, 3, 9, 10, 11].includes(type)) return fail('This TGA image type is not supported.');
        if (indexed ? bpp !== 8 && bpp !== 16 : grey ? bpp !== 8 && bpp !== 16 : ![15, 16, 24, 32].includes(bpp)) return fail(`A TGA image with ${bpp} bits per pixel is not supported.`);
        let pos = 18 + idLen;
        let palette = null;
        if (cmapType === 1) {
            if (![15, 16, 24, 32].includes(cmapDepth)) return fail('The TGA colour map format is not supported.');
            const entry = (cmapDepth + 7) >> 3;
            if (pos + cmapLen * entry > bytes.length) return fail('The TGA colour map is cut off.');
            palette = new Uint8ClampedArray((cmapFirst + cmapLen) * 4);
            for (let i = 0; i < cmapLen; i++) {
                const o = pos + i * entry;
                palette.set(pixelToRgba(bytes, o, cmapDepth, false), (cmapFirst + i) * 4);
            }
            pos += cmapLen * entry;
        } else if (indexed) return fail('The TGA image needs a colour map and has none.');
        const px = (bpp + 7) >> 3;
        const total = width * height;
        const raw = new Uint8Array(total * px);
        if (!rle) {
            if (pos + raw.length > bytes.length) return fail('The TGA pixel data is cut off.');
            raw.set(bytes.subarray(pos, pos + raw.length));
        } else {
            let out = 0;
            while (out < raw.length) {
                if (pos >= bytes.length) return fail('The TGA pixel data is cut off.');
                const head = bytes[pos++];
                const count = (head & 0x7f) + 1;
                const n = Math.min(count * px, raw.length - out);
                if (head & 0x80) {
                    if (pos + px > bytes.length) return fail('The TGA pixel data is cut off.');
                    for (let k = 0; k < n; k += px) raw.set(bytes.subarray(pos, pos + px), out + k);
                    pos += px;
                } else {
                    if (pos + n > bytes.length) return fail('The TGA pixel data is cut off.');
                    raw.set(bytes.subarray(pos, pos + n), out);
                    pos += n;
                }
                out += n;
            }
        }
        const rgba = new Uint8ClampedArray(total * 4);
        const alphaBits = desc & 15;
        let anyAlpha = false;
        const topDown = (desc & 0x20) !== 0;
        const rightToLeft = (desc & 0x10) !== 0;
        for (let y = 0; y < height; y++) {
            const srcRow = topDown ? y : height - 1 - y;
            for (let x = 0; x < width; x++) {
                const srcCol = rightToLeft ? width - 1 - x : x;
                const o = (srcRow * width + srcCol) * px;
                let c;
                if (indexed) {
                    const index = px === 1 ? raw[o] : raw[o] | (raw[o + 1] << 8);
                    c = palette && index * 4 + 3 < palette.length ? palette.subarray(index * 4, index * 4 + 4) : [0, 0, 0, 255];
                } else if (grey) {
                    c = [raw[o], raw[o], raw[o], px === 2 ? raw[o + 1] : 255];
                } else c = pixelToRgba(raw, o, bpp, alphaBits > 0);
                const d = (y * width + x) * 4;
                rgba[d] = c[0]; rgba[d + 1] = c[1]; rgba[d + 2] = c[2]; rgba[d + 3] = c[3];
                if (c[3] !== 0) anyAlpha = true;
            }
        }
        if (!anyAlpha) for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255;
        const kind = indexed ? 'Colour mapped' : grey ? 'Grey' : 'True colour';
        return { width, height, rgba, info: [['Format', 'TGA'], ['Type', kind + (rle ? ', run-length compressed' : '')], ['Bits per pixel', String(bpp)], ['Origin', topDown ? 'Top left' : 'Bottom left']] };
    }

    /** One TGA pixel (15, 16, 24 or 32 bits, stored blue first) as [r, g, b, a]. */
    function pixelToRgba(b, o, depth, hasAlpha) {
        if (depth === 24) return [b[o + 2], b[o + 1], b[o], 255];
        if (depth === 32) return [b[o + 2], b[o + 1], b[o], b[o + 3]];
        const v = b[o] | (b[o + 1] << 8);
        const e = (n) => (n << 3) | (n >> 2);
        return [e((v >> 10) & 31), e((v >> 5) & 31), e(v & 31), depth === 16 && hasAlpha ? ((v & 0x8000) ? 255 : 0) : 255];
    }

    // ---- DDS ---------------------------------------------------------------------

    const FOURCC = { DXT1: 'dxt1', DXT3: 'dxt3', DXT5: 'dxt5' };
    const DXGI = { 71: 'dxt1', 72: 'dxt1', 74: 'dxt3', 75: 'dxt3', 77: 'dxt5', 78: 'dxt5', 28: 'rgba', 29: 'rgba', 87: 'bgra', 91: 'bgra' };

    function decodeDds(bytes) {
        if (bytes.length < 128) return fail('The file is too short to be a DDS image.');
        if (u32(bytes, 4) !== 124) return fail('The DDS header is not valid.');
        const height = u32(bytes, 12);
        const width = u32(bytes, 16);
        const mips = u32(bytes, 28);
        const pfFlags = u32(bytes, 80);
        const fourcc = ascii(bytes, 84, 88);
        const bitCount = u32(bytes, 88);
        const masks = [u32(bytes, 92), u32(bytes, 96), u32(bytes, 100), u32(bytes, 104)];
        const caps2 = u32(bytes, 112);
        const problem = checkSize(width, height);
        if (problem) return fail(problem);
        let pos = 128;
        let mode = null;
        let label = fourcc;
        if (pfFlags & 4) {
            if (fourcc === 'DX10') {
                if (bytes.length < 148) return fail('The DDS extended header is cut off.');
                const dxgi = u32(bytes, 128);
                pos = 148;
                mode = DXGI[dxgi] || null;
                label = 'DXGI ' + dxgi;
            } else mode = FOURCC[fourcc] || null;
            if (!mode) return fail(`The DDS compression ${label.trim() || 'format'} is not decoded. Only DXT1, DXT3, DXT5 and plain pixel data are supported.`);
        } else if (pfFlags & 0x40 || pfFlags & 0x20000 || pfFlags & 0x2) {
            if (![8, 16, 24, 32].includes(bitCount)) return fail('This DDS pixel size is not supported.');
            mode = 'masks';
            label = 'Uncompressed ' + bitCount + ' bit';
        } else return fail('This DDS pixel format is not supported.');
        const rgba = new Uint8ClampedArray(width * height * 4);
        if (mode.startsWith('dxt')) {
            const bw = (width + 3) >> 2;
            const bh = (height + 3) >> 2;
            const size = mode === 'dxt1' ? 8 : 16;
            if (pos + bw * bh * size > bytes.length) return fail('The DDS pixel data is cut off.');
            for (let by = 0; by < bh; by++) {
                for (let bx = 0; bx < bw; bx++) decodeBlock(bytes, pos + (by * bw + bx) * size, mode, rgba, bx * 4, by * 4, width, height);
            }
        } else {
            const px = mode === 'masks' ? bitCount >> 3 : 4;
            if (pos + width * height * px > bytes.length) return fail('The DDS pixel data is cut off.');
            const shifts = masks.map(maskShift);
            for (let i = 0; i < width * height; i++) {
                const o = pos + i * px;
                let v = 0;
                for (let k = 0; k < px; k++) v += bytes[o + k] * 2 ** (8 * k);
                const d = i * 4;
                if (mode === 'rgba') { rgba[d] = bytes[o]; rgba[d + 1] = bytes[o + 1]; rgba[d + 2] = bytes[o + 2]; rgba[d + 3] = bytes[o + 3]; } else if (mode === 'bgra') { rgba[d] = bytes[o + 2]; rgba[d + 1] = bytes[o + 1]; rgba[d + 2] = bytes[o]; rgba[d + 3] = bytes[o + 3]; } else if (pfFlags & 0x20000) { const l = extract(v, shifts[0]); rgba[d] = rgba[d + 1] = rgba[d + 2] = l; rgba[d + 3] = 255; } else {
                    rgba[d] = extract(v, shifts[0]); rgba[d + 1] = extract(v, shifts[1]); rgba[d + 2] = extract(v, shifts[2]);
                    rgba[d + 3] = pfFlags & 1 ? extract(v, shifts[3]) : 255;
                }
            }
        }
        return { width, height, rgba, info: [['Format', 'DDS'], ['Pixel format', mode.startsWith('dxt') ? mode.toUpperCase() : label], ['Mip levels', String(Math.max(1, mips))], ['Cube map', caps2 & 0x200 ? 'Yes (first face shown)' : 'No']] };
    }

    function maskShift(mask) {
        if (!mask) return { shift: 0, max: 0 };
        let shift = 0;
        while (((mask >>> shift) & 1) === 0) shift++;
        let bits = 0;
        while (((mask >>> (shift + bits)) & 1) === 1 && bits < 32) bits++;
        return { shift, max: 2 ** bits - 1 };
    }
    const extract = (value, s) => (s.max ? Math.round((Math.floor(value / 2 ** s.shift) % (s.max + 1)) * 255 / s.max) : 0);

    const c565 = (v) => [((v >> 11) & 31) * 255 / 31, ((v >> 5) & 63) * 255 / 63, (v & 31) * 255 / 31];

    function decodeBlock(b, o, mode, out, x0, y0, width, height) {
        const colorAt = mode === 'dxt1' ? o : o + 8;
        const c0 = u16(b, colorAt);
        const c1 = u16(b, colorAt + 2);
        const p0 = c565(c0);
        const p1 = c565(c1);
        const palette = [p0, p1];
        let punch = false;
        if (c0 > c1 || mode !== 'dxt1') {
            palette.push(p0.map((v, i) => (2 * v + p1[i]) / 3), p0.map((v, i) => (v + 2 * p1[i]) / 3));
        } else {
            palette.push(p0.map((v, i) => (v + p1[i]) / 2), [0, 0, 0]);
            punch = true;
        }
        const bits = u32(b, colorAt + 4);
        const alpha = new Array(16).fill(255);
        if (mode === 'dxt3') {
            for (let i = 0; i < 16; i++) alpha[i] = ((b[o + (i >> 1)] >> ((i & 1) * 4)) & 15) * 17;
        } else if (mode === 'dxt5') {
            const a0 = b[o];
            const a1 = b[o + 1];
            const table = [a0, a1];
            if (a0 > a1) for (let i = 1; i <= 6; i++) table.push(((7 - i) * a0 + i * a1) / 7);
            else { for (let i = 1; i <= 4; i++) table.push(((5 - i) * a0 + i * a1) / 5); table.push(0, 255); }
            const lo = u32(b, o + 2);
            const hi = u16(b, o + 6);
            // The 48-bit index field spans two words, so it is read bit by bit.
            const bitAt = (n) => (n < 32 ? (lo >>> n) & 1 : (hi >>> (n - 32)) & 1);
            for (let i = 0; i < 16; i++) alpha[i] = table[bitAt(3 * i) | (bitAt(3 * i + 1) << 1) | (bitAt(3 * i + 2) << 2)];
        }
        for (let i = 0; i < 16; i++) {
            const x = x0 + (i & 3);
            const y = y0 + (i >> 2);
            if (x >= width || y >= height) continue;
            const index = (bits >>> (2 * i)) & 3;
            const d = (y * width + x) * 4;
            out[d] = palette[index][0]; out[d + 1] = palette[index][1]; out[d + 2] = palette[index][2];
            out[d + 3] = punch && index === 3 ? 0 : alpha[i];
        }
    }

    // ---- PNM -----------------------------------------------------------------------

    function decodePnm(bytes) {
        const type = bytes[1] - 0x30;
        let pos = 2;
        const token = () => {
            for (;;) {
                while (pos < bytes.length && (bytes[pos] === 0x20 || bytes[pos] === 0x0a || bytes[pos] === 0x0d || bytes[pos] === 0x09)) pos++;
                if (bytes[pos] === 0x23) { while (pos < bytes.length && bytes[pos] !== 0x0a) pos++; continue; }
                break;
            }
            let s = '';
            while (pos < bytes.length && s.length < 12 && !(bytes[pos] === 0x20 || bytes[pos] === 0x0a || bytes[pos] === 0x0d || bytes[pos] === 0x09)) s += String.fromCharCode(bytes[pos++]);
            return s;
        };
        const width = Number(token());
        const height = Number(token());
        const problem = checkSize(width, height);
        if (problem) return fail(problem);
        const bitmap = type === 1 || type === 4;
        const maxval = bitmap ? 1 : Number(token());
        if (!Number.isInteger(maxval) || maxval < 1 || maxval > 65535) return fail('The PNM maximum value is not valid.');
        const binary = type >= 4;
        const grey = type === 1 || type === 2 || type === 4 || type === 5;
        const channels = grey ? 1 : 3;
        const rgba = new Uint8ClampedArray(width * height * 4);
        let sample;
        if (binary) {
            pos++;
            const wide = maxval > 255;
            if (bitmap) {
                const rowBytes = (width + 7) >> 3;
                if (pos + rowBytes * height > bytes.length) return fail('The PNM pixel data is cut off.');
                sample = (i) => ((bytes[pos + Math.floor(i / width) * rowBytes + ((i % width) >> 3)] >> (7 - ((i % width) & 7))) & 1);
            } else {
                if (pos + width * height * channels * (wide ? 2 : 1) > bytes.length) return fail('The PNM pixel data is cut off.');
                sample = wide ? (i) => (bytes[pos + 2 * i] << 8) | bytes[pos + 2 * i + 1] : (i) => bytes[pos + i];
            }
        } else {
            const values = new Uint16Array(width * height * channels);
            for (let i = 0; i < values.length; i++) {
                if (bitmap) {
                    while (pos < bytes.length && (bytes[pos] === 0x20 || bytes[pos] === 0x0a || bytes[pos] === 0x0d || bytes[pos] === 0x09)) pos++;
                    if (pos >= bytes.length) return fail('The PNM pixel data is cut off.');
                    values[i] = bytes[pos++] === 0x31 ? 1 : 0;
                } else {
                    const s = token();
                    if (s === '') return fail('The PNM pixel data is cut off.');
                    values[i] = Number(s) || 0;
                }
            }
            sample = (i) => values[i];
        }
        for (let i = 0; i < width * height; i++) {
            const d = i * 4;
            if (bitmap) {
                const v = sample(i) ? 0 : 255;
                rgba[d] = rgba[d + 1] = rgba[d + 2] = v;
            } else if (grey) {
                rgba[d] = rgba[d + 1] = rgba[d + 2] = sample(i) * 255 / maxval;
            } else {
                rgba[d] = sample(i * 3) * 255 / maxval; rgba[d + 1] = sample(i * 3 + 1) * 255 / maxval; rgba[d + 2] = sample(i * 3 + 2) * 255 / maxval;
            }
            rgba[d + 3] = 255;
        }
        const names = { 1: 'PBM (bitmap, text)', 2: 'PGM (grey, text)', 3: 'PPM (colour, text)', 4: 'PBM (bitmap)', 5: 'PGM (grey)', 6: 'PPM (colour)' };
        return { width, height, rgba, info: [['Format', 'Portable anymap'], ['Variant', names[type]], ['Maximum value', String(maxval)]] };
    }

    // ---- tone mapping (HDR and EXR) -----------------------------------------------

    /** Maps linear float RGB (three floats per pixel) to 8-bit sRGB with a simple automatic exposure and the Reynolds operator. */
    function toneMap(linear, count, alpha) {
        let sum = 0;
        let n = 0;
        for (let i = 0; i < count; i++) {
            const l = 0.2126 * linear[i * 3] + 0.7152 * linear[i * 3 + 1] + 0.0722 * linear[i * 3 + 2];
            if (Number.isFinite(l) && l > 0) { sum += Math.log(l + 1e-6); n++; }
        }
        const average = n ? Math.exp(sum / n) : 1;
        const scale = 0.18 / average;
        const out = new Uint8ClampedArray(count * 4);
        for (let i = 0; i < count; i++) {
            for (let c = 0; c < 3; c++) {
                const v = Math.max(0, linear[i * 3 + c] * scale);
                const mapped = Number.isFinite(v) ? v / (1 + v) : 1;
                out[i * 4 + c] = 255 * Math.pow(mapped, 1 / 2.2);
            }
            out[i * 4 + 3] = alpha ? Math.max(0, Math.min(1, alpha[i])) * 255 : 255;
        }
        return { rgba: out, exposureMid: average };
    }

    // ---- Radiance HDR ---------------------------------------------------------------

    function decodeHdr(bytes) {
        let pos = 0;
        const line = () => {
            let s = '';
            while (pos < bytes.length && bytes[pos] !== 0x0a && s.length < 512) s += String.fromCharCode(bytes[pos++]);
            pos++;
            return s;
        };
        let header = 0;
        let format = '';
        let exposure = '';
        for (let l = line(); l !== ''; l = line()) {
            if (++header > 64 || pos >= bytes.length) return fail('The HDR header is not valid.');
            if (l.startsWith('FORMAT=')) format = l.slice(7);
            if (l.startsWith('EXPOSURE=')) exposure = l.slice(9);
        }
        if (format && format !== '32-bit_rle_rgbe') return fail('Only the 32-bit RGBE form of Radiance HDR is supported.');
        const res = /^([-+])Y (\d+) ([-+])X (\d+)$/.exec(line().trim());
        if (!res) return fail('The HDR image size line is not valid or uses an unsupported layout.');
        const height = Number(res[2]);
        const width = Number(res[4]);
        const problem = checkSize(width, height);
        if (problem) return fail(problem);
        const rgbe = new Uint8Array(width * height * 4);
        for (let y = 0; y < height; y++) {
            const row = y * width * 4;
            if (width >= 8 && width < 32768 && bytes[pos] === 2 && bytes[pos + 1] === 2 && ((bytes[pos + 2] << 8) | bytes[pos + 3]) === width) {
                pos += 4;
                for (let ch = 0; ch < 4; ch++) {
                    let x = 0;
                    while (x < width) {
                        if (pos >= bytes.length) return fail('The HDR pixel data is cut off.');
                        let count = bytes[pos++];
                        if (count > 128) {
                            count -= 128;
                            if (pos >= bytes.length || x + count > width) return fail('The HDR pixel data is not valid.');
                            const v = bytes[pos++];
                            for (let k = 0; k < count; k++) rgbe[row + (x++) * 4 + ch] = v;
                        } else {
                            if (count === 0 || pos + count > bytes.length || x + count > width) return fail('The HDR pixel data is not valid.');
                            for (let k = 0; k < count; k++) rgbe[row + (x++) * 4 + ch] = bytes[pos++];
                        }
                    }
                }
            } else {
                if (pos + width * 4 > bytes.length) return fail('The HDR pixel data is cut off.');
                rgbe.set(bytes.subarray(pos, pos + width * 4), row);
                pos += width * 4;
            }
        }
        const linear = new Float32Array(width * height * 3);
        for (let i = 0; i < width * height; i++) {
            const e = rgbe[i * 4 + 3];
            const f = e === 0 ? 0 : Math.pow(2, e - 136);
            linear[i * 3] = rgbe[i * 4] * f; linear[i * 3 + 1] = rgbe[i * 4 + 1] * f; linear[i * 3 + 2] = rgbe[i * 4 + 2] * f;
        }
        const mapped = toneMap(linear, width * height, null);
        const flipY = res[1] === '+';
        if (flipY) flipRows(mapped.rgba, width, height);
        if (res[3] === '-') flipColumns(mapped.rgba, width, height);
        return { width, height, rgba: mapped.rgba, info: [['Format', 'Radiance HDR (RGBE)'], ['Display', 'Tone mapped with automatic exposure'], ['Average luminance', mapped.exposureMid.toPrecision(3)]].concat(exposure ? [['Exposure', exposure]] : []) };
    }

    function flipRows(rgba, width, height) {
        const row = width * 4;
        const tmp = new Uint8ClampedArray(row);
        for (let y = 0; y < height >> 1; y++) {
            tmp.set(rgba.subarray(y * row, (y + 1) * row));
            rgba.copyWithin(y * row, (height - 1 - y) * row, (height - y) * row);
            rgba.set(tmp, (height - 1 - y) * row);
        }
    }
    function flipColumns(rgba, width, height) {
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width >> 1; x++) {
                const a = (y * width + x) * 4;
                const b = (y * width + width - 1 - x) * 4;
                for (let c = 0; c < 4; c++) { const t = rgba[a + c]; rgba[a + c] = rgba[b + c]; rgba[b + c] = t; }
            }
        }
    }

    // ---- OpenEXR ----------------------------------------------------------------------

    const EXR_COMPRESSION = ['None', 'RLE', 'ZIPS (one line)', 'ZIP (16 lines)', 'PIZ', 'PXR24', 'B44', 'B44A', 'DWAA', 'DWAB'];
    const MAX_EXR_ATTRIBUTES = 256;

    function halfToFloat(h) {
        const s = h & 0x8000 ? -1 : 1;
        const e = (h >> 10) & 31;
        const m = h & 1023;
        if (e === 0) return s * m * 5.960464477539063e-8;
        if (e === 31) return m ? NaN : s * Infinity;
        return s * Math.pow(2, e - 15) * (1 + m / 1024);
    }

    /** Reads the header only. Returns { error } or { attributes, channels, compression, dataWindow, version, pos }. */
    function readExrHeader(bytes) {
        if (bytes.length < 12) return { error: 'The file is too short to be an OpenEXR image.' };
        const version = u32(bytes, 4);
        const flags = version >>> 8;
        const attributes = {};
        let pos = 8;
        const cstr = () => {
            const start = pos;
            while (pos < bytes.length && bytes[pos] !== 0 && pos - start < 256) pos++;
            if (pos >= bytes.length || bytes[pos] !== 0) return null;
            const s = ascii(bytes, start, pos);
            pos++;
            return s;
        };
        const i32 = (o) => u32(bytes, o) | 0;
        for (let n = 0; n < MAX_EXR_ATTRIBUTES; n++) {
            if (pos >= bytes.length) return { error: 'The OpenEXR header is cut off.' };
            if (bytes[pos] === 0) { pos++; break; }
            const name = cstr();
            const type = cstr();
            if (name === null || type === null || pos + 4 > bytes.length) return { error: 'The OpenEXR header is not valid.' };
            const size = u32(bytes, pos);
            pos += 4;
            if (pos + size > bytes.length) return { error: 'The OpenEXR header is cut off.' };
            const at = pos;
            if (type === 'chlist') {
                const list = [];
                let p = at;
                while (p < at + size && bytes[p] !== 0 && list.length < 64) {
                    let e = p;
                    while (e < at + size && bytes[e] !== 0) e++;
                    if (e + 17 > at + size) break;
                    list.push({ name: ascii(bytes, p, e), pixelType: i32(e + 1), xs: i32(e + 9), ys: i32(e + 13) });
                    p = e + 18;
                }
                attributes[name] = list;
            } else if (type === 'compression') attributes[name] = bytes[at];
            else if (type === 'box2i' && size >= 16) attributes[name] = { x0: i32(at), y0: i32(at + 4), x1: i32(at + 8), y1: i32(at + 12) };
            else if (type === 'string' || type === 'text') attributes[name] = ascii(bytes, at, at + Math.min(size, 200));
            else if (type === 'float' && size === 4) attributes[name] = new DataView(bytes.buffer, bytes.byteOffset + at, 4).getFloat32(0, true);
            else if (type === 'int' && size === 4) attributes[name] = i32(at);
            else if (type === 'lineOrder') attributes[name] = bytes[at];
            pos += size;
        }
        if (!attributes.channels || !attributes.dataWindow || attributes.compression === undefined) return { error: 'The OpenEXR header lacks required attributes.' };
        const w = attributes.dataWindow;
        const width = w.x1 - w.x0 + 1;
        const height = w.y1 - w.y0 + 1;
        return { attributes, channels: attributes.channels, compression: attributes.compression, dataWindow: w, width, height, tiled: !!(flags & 2), longNames: !!(flags & 4), deep: !!(flags & 8), multipart: !!(flags & 16), pos };
    }

    /** `options.inflate(bytes) -> Promise<Uint8Array>` decompresses a zlib stream; ZIP files need it. */
    async function decodeExr(bytes, options) {
        const h = readExrHeader(bytes);
        if (h.error) return fail(h.error);
        const info = [['Format', 'OpenEXR'], ['Size', `${h.width} x ${h.height}`], ['Compression', EXR_COMPRESSION[h.compression] || String(h.compression)], ['Channels', h.channels.map((c) => `${c.name} (${['uint', 'half', 'float'][c.pixelType] || '?'})`).join(', ')]];
        const stats = (extra) => Object.assign({ info, header: true }, extra);
        const problem = checkSize(h.width, h.height);
        if (problem) return stats({ error: problem });
        if (h.deep || h.multipart || h.tiled) return stats({ error: 'This OpenEXR file is tiled, deep or has several parts. Only the header is shown.' });
        if (h.compression !== 0 && h.compression !== 2 && h.compression !== 3) return stats({ error: `OpenEXR ${EXR_COMPRESSION[h.compression] || 'unknown'} compression is not decoded. Only the header is shown.` });
        if (h.channels.some((c) => c.xs !== 1 || c.ys !== 1 || c.pixelType > 2)) return stats({ error: 'This OpenEXR file uses subsampled channels. Only the header is shown.' });
        const names = h.channels.map((c) => c.name);
        const index = (n) => names.findIndex((x) => x === n || x.endsWith('.' + n));
        const ir = index('R'); const ig = index('G'); const ib = index('B'); const ia = index('A'); const iy = index('Y');
        if ((ir < 0 || ig < 0 || ib < 0) && iy < 0) return stats({ error: 'This OpenEXR file has no R, G, B or Y channel. Only the header is shown.' });
        const sizes = h.channels.map((c) => (c.pixelType === 1 ? 2 : 4));
        const lineBytes = sizes.reduce((s, n) => s + n * h.width, 0);
        const perBlock = h.compression === 3 ? 16 : 1;
        const blocks = Math.ceil(h.height / perBlock);
        let pos = h.pos + blocks * 8;
        if (pos > bytes.length) return stats({ error: 'The OpenEXR offset table is cut off.' });
        const linear = new Float32Array(h.width * h.height * 3);
        const alpha = ia >= 0 ? new Float32Array(h.width * h.height) : null;
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const read = (data, o, ch) => {
            const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
            if (h.channels[ch].pixelType === 1) return halfToFloat(dv.getUint16(o, true));
            if (h.channels[ch].pixelType === 2) return dv.getFloat32(o, true);
            return dv.getUint32(o, true);
        };
        for (let b = 0; b < blocks; b++) {
            const at = Number(view.getBigUint64(h.pos + b * 8, true));
            if (at < h.pos || at + 8 > bytes.length) return stats({ error: 'An OpenEXR scanline block is missing or cut off.' });
            const y0 = view.getInt32(at, true) - h.dataWindow.y0;
            const size = view.getUint32(at + 4, true);
            if (at + 8 + size > bytes.length || y0 < 0 || y0 >= h.height) return stats({ error: 'An OpenEXR scanline block is not valid.' });
            const rows = Math.min(perBlock, h.height - y0);
            let data = bytes.subarray(at + 8, at + 8 + size);
            const expected = lineBytes * rows;
            if (h.compression !== 0 && size < expected) {
                if (!options || !options.inflate) return stats({ error: 'This OpenEXR file needs a decompressor that is not available here. Only the header is shown.' });
                let inflated;
                try { inflated = await options.inflate(data); } catch { return stats({ error: 'An OpenEXR block could not be decompressed.' }); }
                if (inflated.length !== expected) return stats({ error: 'An OpenEXR block has the wrong size after decompression.' });
                const t = new Uint8Array(expected);
                for (let i = 0; i < expected; i++) t[i] = i === 0 ? inflated[0] : (t[i - 1] + inflated[i] - 128) & 255;
                const half = (expected + 1) >> 1;
                data = new Uint8Array(expected);
                for (let i = 0; i < half; i++) { data[2 * i] = t[i]; if (2 * i + 1 < expected) data[2 * i + 1] = t[i + half]; }
            } else if (data.length < expected) return stats({ error: 'An OpenEXR block is cut off.' });
            for (let r = 0; r < rows; r++) {
                const y = y0 + r;
                let offset = r * lineBytes;
                const chanOffset = [];
                for (let c = 0; c < h.channels.length; c++) { chanOffset.push(offset); offset += sizes[c] * h.width; }
                for (let x = 0; x < h.width; x++) {
                    const p = y * h.width + x;
                    if (iy >= 0 && ir < 0) { const v = read(data, chanOffset[iy] + x * sizes[iy], iy); linear[p * 3] = linear[p * 3 + 1] = linear[p * 3 + 2] = v; } else {
                        linear[p * 3] = read(data, chanOffset[ir] + x * sizes[ir], ir);
                        linear[p * 3 + 1] = read(data, chanOffset[ig] + x * sizes[ig], ig);
                        linear[p * 3 + 2] = read(data, chanOffset[ib] + x * sizes[ib], ib);
                    }
                    if (alpha) alpha[p] = read(data, chanOffset[ia] + x * sizes[ia], ia);
                }
            }
        }
        const mapped = toneMap(linear, h.width * h.height, alpha);
        return { width: h.width, height: h.height, rgba: mapped.rgba, info: info.concat([['Display', 'Tone mapped with automatic exposure']]) };
    }

    /** Decodes by kind. Always resolves; a failure is { error }. */
    async function decode(kind, bytes, options) {
        if (!bytes || bytes.length > MAX_BYTES) return fail('This file is larger than the 256 MB the viewer decodes.');
        try {
            if (kind === 'tga') return decodeTga(bytes);
            if (kind === 'dds') return decodeDds(bytes);
            if (kind === 'pnm') return decodePnm(bytes);
            if (kind === 'hdr') return decodeHdr(bytes);
            if (kind === 'exr') return await decodeExr(bytes, options);
        } catch {
            return fail('The image data is damaged and could not be decoded.');
        }
        return fail('This image format is not supported.');
    }

    return { sniff, decode, decodeTga, decodeDds, decodePnm, decodeHdr, decodeExr, readExrHeader, halfToFloat, toneMap, MAX_PIXELS, MAX_BYTES };
});
