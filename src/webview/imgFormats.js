/* Pure logic for the TIFF, PSD and ICNS viewers: format detection, size and pixel caps, a bounds-checked TIFF tag
 * reader, a PSD header reader, the ICNS parser and decoder, and the text shown in the details panel.
 * No DOM. Loaded as a classic script (window.UVImgFormats) and in Node tests through module.exports.
 * Every reader treats the file as hostile: all offsets are checked, loops are counted and sizes are capped. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVImgFormats = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** Largest decoded TIFF page, in pixels. A page of this size needs 400 MB as RGBA. */
    const MAX_TIFF_PIXELS = 100 * 1000 * 1000;
    /** Largest composite PSD image. Lower than TIFF because the reader holds channel planes and the RGBA copy together. */
    const MAX_PSD_PIXELS = 50 * 1000 * 1000;
    /** Files above these sizes are refused before any decoding. */
    const MAX_TIFF_BYTES = 256 * 1024 * 1024;
    const MAX_PSD_BYTES = 256 * 1024 * 1024;
    const MAX_ICNS_BYTES = 64 * 1024 * 1024;
    const MAX_TIFF_PAGES = 2000;
    const MAX_IFD_ENTRIES = 4096;
    const MAX_ICNS_CHUNKS = 256;
    const MAX_ICNS_PNG_SIDE = 4096;
    /** A decode that runs longer than this is stopped (the worker is terminated). */
    const DECODE_TIMEOUT_MS = 60000;

    const ascii = (bytes, start, end) => {
        let out = '';
        for (let i = start; i < end && i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
        return out;
    };

    function formatBytes(n) {
        if (n < 1024) return n + ' B';
        if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
        return (n / 1048576).toFixed(1) + ' MB';
    }

    /** Pixel count check shared by all three formats. Returns null when fine, otherwise a short English reason. */
    function checkPixels(width, height, limit) {
        if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) return 'The image size in the file is not valid.';
        if (width * height > limit) {
            return `The image is ${width} x ${height} pixels (${(width * height / 1e6).toFixed(0)} megapixels). The viewer decodes at most ${limit / 1e6} megapixels to protect memory.`;
        }
        return null;
    }

    // ---- detection -------------------------------------------------------

    function isTiff(bytes) {
        if (bytes.length < 8) return false;
        const little = bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0;
        const big = bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0 && bytes[3] === 0x2a;
        const bigTiffLittle = bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2b && bytes[3] === 0;
        const bigTiffBig = bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0 && bytes[3] === 0x2b;
        return little || big || bigTiffLittle || bigTiffBig;
    }
    const isPsd = (bytes) => bytes.length >= 26 && ascii(bytes, 0, 4) === '8BPS';
    const isIcns = (bytes) => bytes.length >= 8 && ascii(bytes, 0, 4) === 'icns';

    // ---- TIFF ------------------------------------------------------------

    const TIFF_TAG_NAMES = {
        254: 'NewSubfileType', 256: 'ImageWidth', 257: 'ImageLength', 258: 'BitsPerSample', 259: 'Compression', 262: 'PhotometricInterpretation',
        270: 'ImageDescription', 271: 'Make', 272: 'Model', 274: 'Orientation', 277: 'SamplesPerPixel', 278: 'RowsPerStrip',
        282: 'XResolution', 283: 'YResolution', 284: 'PlanarConfiguration', 296: 'ResolutionUnit', 305: 'Software', 306: 'DateTime',
        315: 'Artist', 316: 'HostComputer', 317: 'Predictor', 320: 'ColorMap', 322: 'TileWidth', 323: 'TileLength', 338: 'ExtraSamples',
        339: 'SampleFormat', 33432: 'Copyright',
    };
    const TIFF_COMPRESSION = {
        1: 'Uncompressed', 2: 'CCITT RLE', 3: 'CCITT Group 3', 4: 'CCITT Group 4', 5: 'LZW', 6: 'JPEG (old style)', 7: 'JPEG', 8: 'Deflate',
        32773: 'PackBits', 32946: 'Deflate', 34712: 'JPEG 2000', 34925: 'LZMA', 50000: 'Zstandard', 50001: 'WebP', 34887: 'LERC',
    };
    /** Compressions utif2 can decode. Anything else gets a clear message instead of garbage. */
    const TIFF_DECODABLE = new Set([1, 5, 6, 7, 8, 32773, 32946, 2, 3, 4]);
    const TIFF_PHOTOMETRIC = {
        0: 'White is zero', 1: 'Black is zero', 2: 'RGB', 3: 'Palette', 4: 'Transparency mask', 5: 'CMYK', 6: 'YCbCr', 8: 'CIE Lab',
    };
    const TIFF_TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 16: 8 };

    /**
     * Reads the chain of image file directories (pages) without decoding any pixels.
     * Returns { little, bigTiff, pages: [{ width, height, compression, bitsPerSample, samples, photometric, tags: [[name, text]] }], truncated, error }.
     */
    function scanTiff(bytes) {
        const result = { little: true, bigTiff: false, pages: [], truncated: false, error: null, lastNextAt: 0 };
        if (!isTiff(bytes)) { result.error = 'This is not a TIFF file.'; return result; }
        const little = bytes[0] === 0x49;
        result.little = little;
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        if (view.getUint16(2, little) === 43) { result.bigTiff = true; result.error = 'BigTIFF files (over 4 GB addressing) are not supported by the viewer.'; return result; }
        let offset = view.getUint32(4, little);
        const seen = new Set();
        while (offset > 0 && offset + 2 <= bytes.length) {
            if (seen.has(offset)) break;
            seen.add(offset);
            if (result.pages.length >= MAX_TIFF_PAGES) { result.truncated = true; break; }
            let count = view.getUint16(offset, little);
            if (count > MAX_IFD_ENTRIES) count = MAX_IFD_ENTRIES;
            const values = new Map();
            const tags = [];
            for (let i = 0; i < count; i++) {
                const entry = offset + 2 + i * 12;
                if (entry + 12 > bytes.length) break;
                const tag = view.getUint16(entry, little);
                const type = view.getUint16(entry + 2, little);
                const n = view.getUint32(entry + 4, little);
                const size = (TIFF_TYPE_SIZE[type] || 0) * n;
                if (!size) continue;
                const at = size <= 4 ? entry + 8 : view.getUint32(entry + 8, little);
                if (at + size > bytes.length) continue;
                const value = readTiffValue(view, bytes, at, type, Math.min(n, 64), little);
                values.set(tag, value);
                const name = TIFF_TAG_NAMES[tag];
                if (name && tag !== 320) tags.push([name, formatTiffTag(tag, value, n)]);
            }
            const first = (tag, fallback) => { const v = values.get(tag); return Array.isArray(v) ? Number(v[0]) : (typeof v === 'number' ? v : fallback); };
            const bits = values.get(258);
            result.pages.push({
                width: first(256, 0), height: first(257, 0),
                compression: first(259, 1), photometric: first(262, -1), samples: first(277, 1),
                bitsPerSample: Array.isArray(bits) ? Number(bits[0]) : (typeof bits === 'number' ? bits : 1),
                tags,
            });
            const next = offset + 2 + count * 12;
            if (next + 4 > bytes.length) break;
            result.lastNextAt = next;
            offset = view.getUint32(next, little);
        }
        if (!result.pages.length) result.error = 'No image directory was found. The file is damaged or truncated.';
        return result;
    }

    function readTiffValue(view, bytes, at, type, n, little) {
        // eslint-disable-next-line no-control-regex
        if (type === 2) return ascii(bytes, at, at + n).replace(/\0+$/, '').replace(/[\u0000-\u0008\u000b-\u001f]/g, '');
        const out = [];
        for (let i = 0; i < n; i++) {
            const p = at + i * TIFF_TYPE_SIZE[type];
            if (type === 1 || type === 7) out.push(view.getUint8(p));
            else if (type === 6) out.push(view.getInt8(p));
            else if (type === 3) out.push(view.getUint16(p, little));
            else if (type === 8) out.push(view.getInt16(p, little));
            else if (type === 4) out.push(view.getUint32(p, little));
            else if (type === 9) out.push(view.getInt32(p, little));
            else if (type === 5) { const d = view.getUint32(p + 4, little); out.push(d ? view.getUint32(p, little) / d : 0); }
            else if (type === 10) { const d = view.getInt32(p + 4, little); out.push(d ? view.getInt32(p, little) / d : 0); }
            else if (type === 11) out.push(view.getFloat32(p, little));
            else if (type === 12) out.push(view.getFloat64(p, little));
            else out.push(0);
        }
        return out.length === 1 ? out[0] : out;
    }

    function formatTiffTag(tag, value, count) {
        if (tag === 259) return `${TIFF_COMPRESSION[value] || 'Unknown'} (${value})`;
        if (tag === 262) return `${TIFF_PHOTOMETRIC[value] || 'Unknown'} (${value})`;
        if (tag === 296) return { 1: 'None', 2: 'Inch', 3: 'Centimetre' }[value] || String(value);
        if (tag === 274) return { 1: 'Normal', 3: 'Rotated 180', 6: 'Rotated 90 clockwise', 8: 'Rotated 90 counter-clockwise' }[value] || String(value);
        if (tag === 284) return value === 2 ? 'Planar' : 'Chunky';
        if (typeof value === 'string') return value.slice(0, 500);
        if (Array.isArray(value)) return value.map((v) => (Number.isInteger(v) ? v : Number(v.toFixed(3)))).join(', ') + (count > value.length ? ', ...' : '');
        return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(3)));
    }

    /** Why a page cannot be drawn, or null when it can. */
    function tiffPageProblem(page) {
        const pixels = checkPixels(page.width, page.height, MAX_TIFF_PIXELS);
        if (pixels) return pixels;
        if (!TIFF_DECODABLE.has(page.compression)) {
            return `This page uses ${TIFF_COMPRESSION[page.compression] || 'unknown'} compression (code ${page.compression}), which the viewer cannot decode.`;
        }
        if (page.bitsPerSample > 32) return `${page.bitsPerSample} bits per sample is not supported.`;
        return null;
    }

    function tiffSummary(page) {
        const rows = [
            ['Dimensions', `${page.width} x ${page.height}`],
            ['Colour', `${TIFF_PHOTOMETRIC[page.photometric] || 'Unknown'}, ${page.samples} sample${page.samples === 1 ? '' : 's'}`],
            ['Bit depth', String(page.bitsPerSample)],
            ['Compression', TIFF_COMPRESSION[page.compression] || String(page.compression)],
        ];
        return rows;
    }

    // ---- PSD -------------------------------------------------------------

    const PSD_MODES = { 0: 'Bitmap', 1: 'Greyscale', 2: 'Indexed', 3: 'RGB', 4: 'CMYK', 7: 'Multichannel', 8: 'Duotone', 9: 'Lab' };

    /** Reads the fixed 26-byte PSD header. Returns { error } or { version, channels, width, height, depth, mode, modeName }. */
    function readPsdHeader(bytes) {
        if (!isPsd(bytes)) return { error: 'This is not a Photoshop file.' };
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const version = view.getUint16(4);
        if (version !== 1 && version !== 2) return { error: `Unsupported Photoshop file version ${version}.` };
        const header = {
            version, channels: view.getUint16(12), height: view.getUint32(14), width: view.getUint32(18), depth: view.getUint16(22), mode: view.getUint16(24),
        };
        header.modeName = PSD_MODES[header.mode] || `Mode ${header.mode}`;
        const maxSide = version === 1 ? 30000 : 300000;
        if (header.width > maxSide || header.height > maxSide || !header.width || !header.height) return { error: `The image size ${header.width} x ${header.height} in the header is not valid for this file version.` };
        if (![1, 8, 16, 32].includes(header.depth)) return { error: `${header.depth} bits per channel is not valid.` };
        if (header.channels < 1 || header.channels > 56) return { error: 'The channel count in the header is not valid.' };
        const pixels = checkPixels(header.width, header.height, MAX_PSD_PIXELS);
        if (pixels) return { error: pixels };
        return header;
    }

    /** Flattens the layer tree from the decoder into rows of plain strings: depth, name, visible, blend, opacity. */
    function flattenLayers(children, depth = 0, out = []) {
        for (const layer of children || []) {
            if (out.length >= 5000) break;
            out.push({
                depth,
                name: String(layer.name || '').slice(0, 200),
                visible: !layer.hidden,
                blend: String(layer.blendMode || 'normal'),
                opacity: Math.round((typeof layer.opacity === 'number' ? layer.opacity : 1) * 100),
                group: Array.isArray(layer.children),
            });
            if (Array.isArray(layer.children)) flattenLayers(layer.children, depth + 1, out);
        }
        return out;
    }

    function layerLine(layer) {
        const parts = [layer.visible ? 'visible' : 'hidden', layer.blend, layer.opacity + '%'];
        return `${'  '.repeat(layer.depth)}${layer.group ? '[group] ' : ''}${layer.name || '(unnamed)'}  (${parts.join(', ')})`;
    }

    // ---- ICNS ------------------------------------------------------------

    /** type: [pixel size, role]. Roles: png (PNG or JPEG 2000), argb (RLE ARGB), rgb (RLE RGB, mask in a separate chunk), mask, other. */
    const ICNS_TYPES = {
        icp4: [16, 'png'], icp5: [32, 'png'], icp6: [64, 'png'], ic07: [128, 'png'], ic08: [256, 'png'], ic09: [512, 'png'], ic10: [1024, 'png'],
        ic11: [32, 'png'], ic12: [64, 'png'], ic13: [256, 'png'], ic14: [512, 'png'],
        ic04: [16, 'argb'], ic05: [32, 'argb'],
        is32: [16, 'rgb'], il32: [32, 'rgb'], ih32: [48, 'rgb'], it32: [128, 'rgb'],
        s8mk: [16, 'mask'], l8mk: [32, 'mask'], h8mk: [48, 'mask'], t8mk: [128, 'mask'],
    };
    const ICNS_MASK_FOR = { is32: 's8mk', il32: 'l8mk', ih32: 'h8mk', it32: 't8mk' };
    const ICNS_RETINA = new Set(['ic10', 'ic11', 'ic12', 'ic13', 'ic14']);

    /** Splits an ICNS file into its chunks. Returns { chunks: [{ type, offset, length }], error, truncated }. */
    function parseIcns(bytes) {
        const out = { chunks: [], error: null, truncated: false };
        if (!isIcns(bytes)) { out.error = 'This is not an ICNS file.'; return out; }
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const total = Math.min(view.getUint32(4), bytes.length);
        let pos = 8;
        while (pos + 8 <= total) {
            if (out.chunks.length >= MAX_ICNS_CHUNKS) { out.truncated = true; break; }
            const length = view.getUint32(pos + 4);
            if (length < 8 || pos + length > total) { out.truncated = true; break; }
            out.chunks.push({ type: ascii(bytes, pos, pos + 4), offset: pos + 8, length: length - 8 });
            pos += length;
        }
        if (!out.chunks.length) out.error = 'No icons were found. The file is damaged or truncated.';
        return out;
    }

    function startsWith(bytes, at, sig) {
        for (let i = 0; i < sig.length; i++) if (bytes[at + i] !== sig[i]) return false;
        return true;
    }

    /** The picture entries of an ICNS file, largest first, each with how it will be decoded. */
    function icnsEntries(bytes, parsed) {
        const byType = new Map(parsed.chunks.map((c) => [c.type, c]));
        const entries = [];
        for (const chunk of parsed.chunks) {
            const meta = ICNS_TYPES[chunk.type];
            if (!meta || meta[1] === 'mask') continue;
            const [size, role] = meta;
            let format = role;
            let problem = null;
            if (role === 'png') {
                if (startsWith(bytes, chunk.offset, [0x89, 0x50, 0x4e, 0x47])) {
                    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
                    const w = chunk.length >= 24 ? view.getUint32(chunk.offset + 16) : 0;
                    const h = chunk.length >= 24 ? view.getUint32(chunk.offset + 20) : 0;
                    format = 'png';
                    if (!w || !h || w > MAX_ICNS_PNG_SIDE || h > MAX_ICNS_PNG_SIDE) problem = 'The PNG inside this icon has an invalid size.';
                } else if (startsWith(bytes, chunk.offset, [0, 0, 0, 0x0c, 0x6a, 0x50, 0x20, 0x20]) || startsWith(bytes, chunk.offset, [0xff, 0x4f, 0xff, 0x51])) {
                    format = 'jp2';
                    problem = 'This icon is stored as JPEG 2000, which this browser engine cannot draw.';
                } else problem = 'The icon data is in an unknown format.';
            } else if (role === 'argb' && !startsWith(bytes, chunk.offset, [0x41, 0x52, 0x47, 0x42])) {
                problem = 'The icon data is in an unknown format.';
            }
            entries.push({ type: chunk.type, size, scale: ICNS_RETINA.has(chunk.type) ? 2 : 1, format, role, chunk, mask: byType.get(ICNS_MASK_FOR[chunk.type]) || null, problem });
        }
        entries.sort((a, b) => b.size - a.size || (a.problem ? 1 : 0) - (b.problem ? 1 : 0));
        return entries;
    }

    /** Unpacks the ICNS run-length scheme into `count` bytes. Returns { data, next } or null when the data runs out. */
    function unpackIcnsRle(bytes, start, end, count) {
        const out = new Uint8Array(count);
        let src = start;
        let dst = 0;
        while (dst < count) {
            if (src >= end) return null;
            const code = bytes[src++];
            if (code < 128) {
                const n = code + 1;
                if (src + n > end || dst + n > count) return null;
                out.set(bytes.subarray(src, src + n), dst);
                src += n;
                dst += n;
            } else {
                const n = code - 125;
                if (src >= end || dst + n > count) return null;
                out.fill(bytes[src++], dst, dst + n);
                dst += n;
            }
        }
        return { data: out, next: src };
    }

    /**
     * Decodes a raw (non-PNG) ICNS entry to RGBA. Returns { width, height, rgba } or throws an Error with a plain message.
     */
    function decodeIcnsRaw(bytes, entry) {
        const size = entry.size;
        const count = size * size;
        const rgba = new Uint8ClampedArray(count * 4);
        const { offset, length } = entry.chunk;
        const end = offset + length;
        if (entry.role === 'argb') {
            let pos = offset + 4;
            const planes = [];
            for (let c = 0; c < 4; c++) {
                const plane = unpackIcnsRle(bytes, pos, end, count);
                if (!plane) throw new Error('The icon data is damaged.');
                planes.push(plane.data);
                pos = plane.next;
            }
            for (let i = 0; i < count; i++) {
                rgba[i * 4] = planes[1][i]; rgba[i * 4 + 1] = planes[2][i]; rgba[i * 4 + 2] = planes[3][i]; rgba[i * 4 + 3] = planes[0][i];
            }
            return { width: size, height: size, rgba };
        }
        let pos = offset + (entry.type === 'it32' ? 4 : 0);
        const planes = [];
        for (let c = 0; c < 3; c++) {
            const plane = unpackIcnsRle(bytes, pos, end, count);
            if (!plane) throw new Error('The icon data is damaged.');
            planes.push(plane.data);
            pos = plane.next;
        }
        const mask = entry.mask && entry.mask.length >= count ? bytes.subarray(entry.mask.offset, entry.mask.offset + count) : null;
        for (let i = 0; i < count; i++) {
            rgba[i * 4] = planes[0][i]; rgba[i * 4 + 1] = planes[1][i]; rgba[i * 4 + 2] = planes[2][i]; rgba[i * 4 + 3] = mask ? mask[i] : 255;
        }
        return { width: size, height: size, rgba };
    }

    function icnsLabel(entry) {
        return `${entry.size} x ${entry.size}${entry.scale === 2 ? ' @2x' : ''} (${entry.type})`;
    }

    return {
        MAX_TIFF_PIXELS, MAX_PSD_PIXELS, MAX_TIFF_BYTES, MAX_PSD_BYTES, MAX_ICNS_BYTES, MAX_TIFF_PAGES, DECODE_TIMEOUT_MS,
        formatBytes, checkPixels, isTiff, isPsd, isIcns,
        scanTiff, tiffPageProblem, tiffSummary, TIFF_COMPRESSION,
        readPsdHeader, flattenLayers, layerLine,
        parseIcns, icnsEntries, decodeIcnsRaw, icnsLabel, unpackIcnsRle,
    };
});
