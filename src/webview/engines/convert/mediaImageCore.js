/* Picture file writers for the converters: BMP (24 or 32 bit), uncompressed baseline TIFF, GIF (first frame, 256 colours), ICO
 * (PNG images inside) and a minimal PDF with one picture per page. They take decoded pixels (RGBA, 4 bytes per pixel) or, for
 * ICO and PDF, ready-made PNG and JPEG bytes from the page. Pure logic, no DOM. Pixel counts are capped before any buffer is
 * made. Classic script (window.UVMediaImageCore) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVMediaImageCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const LIMITS = Object.freeze({ MAX_PIXELS: 50 * 1000 * 1000, MAX_SIDE: 16384, MAX_GIF_SIDE: 65535 });
    const ICO_SIZES = Object.freeze([16, 32, 48, 64, 128, 256]);

    class ImageError extends Error { constructor(code, message) { super(message); this.name = 'ImageError'; this.code = code; } }
    const fail = (message, code) => { throw new ImageError(code || 'invalid', message); };

    function check(img, maxSide) {
        const { width, height, data } = img;
        if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) fail('The picture has no usable size.');
        if (width > (maxSide || LIMITS.MAX_SIDE) || height > (maxSide || LIMITS.MAX_SIDE) || width * height > LIMITS.MAX_PIXELS) fail('The picture is ' + width + ' x ' + height + ' pixels, larger than the conversion limit of ' + LIMITS.MAX_PIXELS / 1e6 + ' megapixels.', 'too-large');
        if (!data || data.length < width * height * 4) fail('The picture data is cut short.');
    }
    const hasAlpha = (img) => { const d = img.data; for (let i = 3; i < img.width * img.height * 4; i += 4) if (d[i] !== 255) return true; return false; };
    const ascii = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
    function concat(parts) {
        let n = 0; for (const p of parts) n += p.length;
        const out = new Uint8Array(n); let at = 0;
        for (const p of parts) { out.set(p, at); at += p.length; }
        return out;
    }

    // ---------------------------------------------------------------- BMP

    /** 24-bit (transparency flattened onto white) or 32-bit (BITMAPV4HEADER, alpha kept) bottom-up BMP. */
    function writeBmp(img, bits) {
        check(img);
        const { width: w, height: h, data } = img;
        const bpp = bits === 32 ? 32 : 24;
        const stride = bpp === 32 ? w * 4 : (w * 3 + 3) & ~3;
        const head = bpp === 32 ? 14 + 108 : 14 + 40;
        const size = head + stride * h;
        if (size > 0xffffffff) fail('The picture is too large for a BMP file.', 'too-large');
        const out = new Uint8Array(size); const dv = new DataView(out.buffer);
        out[0] = 0x42; out[1] = 0x4d; dv.setUint32(2, size, true); dv.setUint32(10, head, true);
        dv.setUint32(14, head - 14, true); dv.setInt32(18, w, true); dv.setInt32(22, h, true); dv.setUint16(26, 1, true); dv.setUint16(28, bpp, true);
        dv.setUint32(34, stride * h, true); dv.setUint32(38, 2835, true); dv.setUint32(42, 2835, true);
        if (bpp === 32) {
            dv.setUint32(30, 3, true); dv.setUint32(54, 0x00ff0000, true); dv.setUint32(58, 0x0000ff00, true); dv.setUint32(62, 0x000000ff, true); dv.setUint32(66, 0xff000000, true);
            dv.setUint32(70, 0x73524742, true);
        }
        for (let y = 0; y < h; y++) {
            let o = head + (h - 1 - y) * stride; let s = y * w * 4;
            for (let x = 0; x < w; x++, s += 4) {
                const a = data[s + 3];
                if (bpp === 32) { out[o++] = data[s + 2]; out[o++] = data[s + 1]; out[o++] = data[s]; out[o++] = a; } else {
                    out[o++] = Math.round((data[s + 2] * a + 255 * (255 - a)) / 255); out[o++] = Math.round((data[s + 1] * a + 255 * (255 - a)) / 255); out[o++] = Math.round((data[s] * a + 255 * (255 - a)) / 255);
                }
            }
        }
        return out;
    }

    // ---------------------------------------------------------------- TIFF

    /** Uncompressed baseline TIFF, little endian, one strip. RGB, or RGBA with unassociated alpha when any pixel is transparent. */
    function writeTiff(img) {
        check(img);
        const { width: w, height: h, data } = img;
        const alpha = hasAlpha(img); const spp = alpha ? 4 : 3;
        const pixels = w * h * spp;
        const tags = alpha ? 13 : 12;
        const ifdAt = 8 + pixels + (pixels & 1);
        const total = ifdAt + 2 + tags * 12 + 4 + 24;
        if (total > 0xffffffff) fail('The picture is too large for a TIFF file.', 'too-large');
        const out = new Uint8Array(total); const dv = new DataView(out.buffer);
        out[0] = 0x49; out[1] = 0x49; dv.setUint16(2, 42, true); dv.setUint32(4, ifdAt, true);
        for (let i = 0, o = 8, s = 0; i < w * h; i++, s += 4) { out[o++] = data[s]; out[o++] = data[s + 1]; out[o++] = data[s + 2]; if (alpha) out[o++] = data[s + 3]; }
        const tail = ifdAt + 2 + tags * 12 + 4;
        const bitsAt = tail; const resAt = tail + 8;
        for (let i = 0; i < spp; i++) dv.setUint16(bitsAt + i * 2, 8, true);
        dv.setUint32(resAt, 72, true); dv.setUint32(resAt + 4, 1, true); dv.setUint32(resAt + 8, 72, true); dv.setUint32(resAt + 12, 1, true);
        let p = ifdAt; dv.setUint16(p, tags, true); p += 2;
        const entry = (tagId, type, count, value) => {
            dv.setUint16(p, tagId, true); dv.setUint16(p + 2, type, true); dv.setUint32(p + 4, count, true);
            if (type === 3 && count === 1) dv.setUint16(p + 8, value, true); else dv.setUint32(p + 8, value, true);
            p += 12;
        };
        entry(256, 4, 1, w); entry(257, 4, 1, h); entry(258, 3, spp, bitsAt); entry(259, 3, 1, 1); entry(262, 3, 1, 2); entry(273, 4, 1, 8);
        entry(277, 3, 1, spp); entry(278, 4, 1, h); entry(279, 4, 1, pixels); entry(282, 5, 1, resAt); entry(283, 5, 1, resAt + 8); entry(296, 3, 1, 2);
        if (alpha) entry(338, 3, 1, 2);
        return out;
    }

    // ---------------------------------------------------------------- GIF

    /** Builds a palette of at most `max` colours from the 15-bit colour histogram by median cut. Returns { palette: [r,g,b][], lookup: Uint8Array(32768) }. */
    function quantize(img, max) {
        const { width: w, height: h, data } = img;
        const hist = new Uint32Array(32768);
        for (let i = 0, s = 0; i < w * h; i++, s += 4) if (data[s + 3] >= 128) hist[((data[s] >> 3) << 10) | ((data[s + 1] >> 3) << 5) | (data[s + 2] >> 3)]++;
        const colours = [];
        for (let k = 0; k < 32768; k++) if (hist[k]) colours.push(k);
        const rgb = (k) => [(k >> 10) << 3 | (k >> 12), ((k >> 5) & 31) << 3 | ((k >> 7) & 7), (k & 31) << 3 | ((k >> 2) & 7)];
        const channel = (k, c) => (c === 0 ? k >> 10 : c === 1 ? (k >> 5) & 31 : k & 31);
        let boxes = [colours];
        while (boxes.length < max) {
            let bestAt = -1; let bestRange = 0; let bestCh = 0;
            boxes.forEach((box, bi) => {
                if (box.length < 2) return;
                for (let c = 0; c < 3; c++) {
                    let lo = 31; let hi = 0;
                    for (const k of box) { const v = channel(k, c); if (v < lo) lo = v; if (v > hi) hi = v; }
                    if (hi - lo > bestRange) { bestRange = hi - lo; bestAt = bi; bestCh = c; }
                }
            });
            if (bestAt < 0) break;
            const box = boxes[bestAt].slice().sort((a, b) => channel(a, bestCh) - channel(b, bestCh));
            let total = 0; for (const k of box) total += hist[k];
            let run = 0; let cut = 1;
            for (let i = 0; i < box.length - 1; i++) { run += hist[box[i]]; if (run >= total / 2) { cut = i + 1; break; } cut = i + 1; }
            boxes.splice(bestAt, 1, box.slice(0, cut), box.slice(cut));
        }
        boxes = boxes.filter((b) => b.length);
        const palette = []; const lookup = new Uint8Array(32768);
        boxes.forEach((box, bi) => {
            let r = 0; let g = 0; let b = 0; let n = 0;
            for (const k of box) { const c = rgb(k); r += c[0] * hist[k]; g += c[1] * hist[k]; b += c[2] * hist[k]; n += hist[k]; lookup[k] = bi; }
            palette.push([Math.round(r / n), Math.round(g / n), Math.round(b / n)]);
        });
        return { palette, lookup };
    }

    function lzw(indices, minCode) {
        const clear = 1 << minCode; const end = clear + 1;
        const out = []; let acc = 0; let nbits = 0; let size = minCode + 1; let next = end + 1;
        const emit = (code) => { acc |= code << nbits; nbits += size; while (nbits >= 8) { out.push(acc & 255); acc >>>= 8; nbits -= 8; } };
        let dict = new Map(); emit(clear);
        let prefix = indices[0];
        for (let i = 1; i < indices.length; i++) {
            const c = indices[i]; const key = (prefix << 8) | c; const hit = dict.get(key);
            if (hit !== undefined) { prefix = hit; continue; }
            emit(prefix);
            if (next < 4096) { dict.set(key, next++); if (next > (1 << size) && size < 12) size++; } else { emit(clear); dict = new Map(); size = minCode + 1; next = end + 1; }
            prefix = c;
        }
        emit(prefix); emit(end);
        if (nbits > 0) out.push(acc & 255);
        return Uint8Array.from(out);
    }

    /** A single-frame GIF89a: up to 255 colours plus one transparent colour when any pixel is at least half transparent. */
    function writeGif(img) {
        check(img, LIMITS.MAX_GIF_SIDE);
        const { width: w, height: h, data } = img;
        const clearly = (() => { for (let i = 3; i < w * h * 4; i += 4) if (data[i] < 128) return true; return false; })();
        const { palette, lookup } = quantize(img, clearly ? 255 : 256);
        const offset = clearly ? 1 : 0;
        let bitsPerPixel = 1; while ((1 << bitsPerPixel) < palette.length + offset) bitsPerPixel++;
        const table = new Uint8Array(3 << bitsPerPixel);
        palette.forEach((c, i) => { table.set(c, (i + offset) * 3); });
        const indices = new Uint8Array(w * h);
        for (let i = 0, s = 0; i < w * h; i++, s += 4) indices[i] = data[s + 3] < 128 ? 0 : lookup[((data[s] >> 3) << 10) | ((data[s + 1] >> 3) << 5) | (data[s + 2] >> 3)] + offset;
        const minCode = Math.max(2, bitsPerPixel);
        const packed = lzw(indices, minCode);
        const head = new Uint8Array(13); const dv = new DataView(head.buffer);
        head.set(ascii('GIF89a')); dv.setUint16(6, w, true); dv.setUint16(8, h, true); head[10] = 0x80 | ((bitsPerPixel - 1) << 4) | (bitsPerPixel - 1);
        const parts = [head, table];
        if (clearly) parts.push(Uint8Array.from([0x21, 0xf9, 4, 1, 0, 0, 0, 0]));
        const desc = new Uint8Array(10); const dd = new DataView(desc.buffer);
        desc[0] = 0x2c; dd.setUint16(5, w, true); dd.setUint16(7, h, true); parts.push(desc, Uint8Array.from([minCode]));
        for (let i = 0; i < packed.length; i += 255) { const n = Math.min(255, packed.length - i); parts.push(Uint8Array.from([n]), packed.subarray(i, i + n)); }
        parts.push(Uint8Array.from([0, 0x3b]));
        return { data: concat(parts), transparent: clearly, colours: palette.length };
    }

    // ---------------------------------------------------------------- ICO

    /** An ICO holding PNG images. entries: [{ size, png }] with sizes from ICO_SIZES. */
    function writeIco(entries) {
        if (!entries.length) fail('No icon sizes were chosen.');
        const head = new Uint8Array(6 + entries.length * 16); const dv = new DataView(head.buffer);
        dv.setUint16(2, 1, true); dv.setUint16(4, entries.length, true);
        let at = head.length;
        entries.forEach((e, i) => {
            if (!ICO_SIZES.includes(e.size)) fail('Icon size ' + e.size + ' is not allowed.');
            const o = 6 + i * 16;
            head[o] = e.size === 256 ? 0 : e.size; head[o + 1] = e.size === 256 ? 0 : e.size; dv.setUint16(o + 4, 1, true); dv.setUint16(o + 6, 32, true);
            dv.setUint32(o + 8, e.png.length, true); dv.setUint32(o + 12, at, true); at += e.png.length;
        });
        return concat([head].concat(entries.map((e) => e.png)));
    }

    // ---------------------------------------------------------------- PDF

    /** Reads colour components and size from a JPEG's start-of-frame marker. Null when the file is not a plain baseline or progressive JPEG PDF can embed as is. */
    function jpegInfo(bytes) {
        if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
        let at = 2;
        for (let guard = 0; guard < 4096 && at + 4 <= bytes.length; guard++) {
            if (bytes[at] !== 0xff) return null;
            const m = bytes[at + 1];
            if (m === 0xff) { at++; continue; }
            if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { at += 2; continue; }
            const len = (bytes[at + 2] << 8) | bytes[at + 3];
            if (len < 2) return null;
            if (m >= 0xc0 && m <= 0xc2) {
                if (at + 10 > bytes.length) return null;
                const comps = bytes[at + 9];
                if (bytes[at + 4] !== 8 || (comps !== 1 && comps !== 3)) return null;
                return { height: (bytes[at + 5] << 8) | bytes[at + 6], width: (bytes[at + 7] << 8) | bytes[at + 8], components: comps };
            }
            if (m === 0xda) return null;
            at += 2 + len;
        }
        return null;
    }

    /** EXIF orientation (1 to 8) of a JPEG, or 1 when there is none. A picture viewer applies it; a PDF would not. */
    function jpegOrientation(bytes) {
        let at = 2;
        for (let guard = 0; guard < 64 && at + 4 <= bytes.length; guard++) {
            if (bytes[at] !== 0xff) return 1;
            const m = bytes[at + 1]; const len = (bytes[at + 2] << 8) | bytes[at + 3];
            if (m === 0xda || len < 2) return 1;
            if (m === 0xe1 && len >= 14 && at + 4 + 14 <= bytes.length && bytes[at + 4] === 0x45 && bytes[at + 5] === 0x78) {
                const t = at + 10; const le = bytes[t] === 0x49;
                const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
                const u16 = (o) => dv.getUint16(o, le);
                const ifd = t + dv.getUint32(t + 4, le);
                if (ifd + 2 > bytes.length) return 1;
                const n = u16(ifd);
                for (let i = 0; i < n && ifd + 2 + i * 12 + 12 <= bytes.length; i++) if (u16(ifd + 2 + i * 12) === 0x0112) return u16(ifd + 2 + i * 12 + 8);
                return 1;
            }
            at += 2 + len;
        }
        return 1;
    }

    async function deflate(bytes) {
        if (typeof globalThis.CompressionStream !== 'function') fail('This editor cannot compress data for a PDF.', 'unsupported');
        const stream = new Blob([bytes]).stream().pipeThrough(new globalThis.CompressionStream('deflate'));
        return new Uint8Array(await new globalThis.Response(stream).arrayBuffer());
    }

    /**
     * A PDF with one page per image. pages: [{ width, height, jpeg: Uint8Array } or { width, height, rgba }]. A page is as many points as
     * the picture has pixels. JPEG bytes are embedded unchanged (DCTDecode); pixels are written as Flate-compressed RGB, with a Flate gray
     * soft mask when any pixel is transparent.
     */
    async function writePdf(pages) {
        if (!pages.length) fail('There is nothing to put in the PDF.');
        const objects = []; // index n holds object n + 1
        const add = (parts) => { objects.push(parts); return objects.length; };
        const enc = (s) => ascii(s);
        const stream = (dict, body) => [enc(dict + '\n/Length ' + body.length + ' >>\nstream\n'), body, enc('\nendstream')];
        const pageIds = [];
        add(null); add(null); // 1 catalog, 2 page tree (filled below)
        for (const page of pages) {
            const w = page.width; const h = page.height;
            let image;
            if (page.jpeg) {
                const info = jpegInfo(page.jpeg);
                if (!info) fail('A JPEG cannot be embedded as it is.');
                image = add(stream('<< /Type /XObject /Subtype /Image /Width ' + info.width + ' /Height ' + info.height + ' /ColorSpace /' + (info.components === 1 ? 'DeviceGray' : 'DeviceRGB') + ' /BitsPerComponent 8 /Filter /DCTDecode', page.jpeg));
            } else {
                check({ width: w, height: h, data: page.rgba });
                const rgb = new Uint8Array(w * h * 3); const a = new Uint8Array(w * h); let seen = false;
                for (let i = 0, s = 0, o = 0; i < w * h; i++, s += 4, o += 3) { rgb[o] = page.rgba[s]; rgb[o + 1] = page.rgba[s + 1]; rgb[o + 2] = page.rgba[s + 2]; a[i] = page.rgba[s + 3]; if (a[i] !== 255) seen = true; }
                let mask = '';
                if (seen) mask = ' /SMask ' + add(stream('<< /Type /XObject /Subtype /Image /Width ' + w + ' /Height ' + h + ' /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode', await deflate(a))) + ' 0 R';
                image = add(stream('<< /Type /XObject /Subtype /Image /Width ' + w + ' /Height ' + h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode' + mask, await deflate(rgb)));
            }
            const content = add(stream('<<', enc('q ' + w + ' 0 0 ' + h + ' 0 0 cm /Im0 Do Q')));
            pageIds.push(add([enc('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + w + ' ' + h + '] /Resources << /XObject << /Im0 ' + image + ' 0 R >> >> /Contents ' + content + ' 0 R >>')]));
        }
        objects[0] = [enc('<< /Type /Catalog /Pages 2 0 R >>')];
        objects[1] = [enc('<< /Type /Pages /Count ' + pageIds.length + ' /Kids [' + pageIds.map((i) => i + ' 0 R').join(' ') + '] >>')];
        const parts = [enc('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n')]; const offsets = []; let at = parts[0].length;
        objects.forEach((o, i) => {
            offsets.push(at);
            const piece = concat([enc((i + 1) + ' 0 obj\n')].concat(o, [enc('\nendobj\n')]));
            parts.push(piece); at += piece.length;
        });
        let xref = 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n';
        for (const o of offsets) xref += String(o).padStart(10, '0') + ' 00000 n \n';
        parts.push(enc(xref + 'trailer\n<< /Size ' + (objects.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + at + '\n%%EOF\n'));
        return concat(parts);
    }

    return { LIMITS, ICO_SIZES, ImageError, writeBmp, writeTiff, writeGif, writeIco, writePdf, jpegInfo, jpegOrientation, quantize };
});
