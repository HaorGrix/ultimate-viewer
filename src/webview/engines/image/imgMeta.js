/* Metadata readers for the image formats the viewer cannot draw itself or draws from an embedded preview: HEIC/HEIF/AVIF-style
 * ISO boxes, JPEG 2000, JPEG XL, GIMP XCF, camera RAW (TIFF based: DNG, CR2, NEF, ARW and others), EPS/PostScript and the design
 * files that are zip archives (Sketch, Adobe XD, older Figma exports). Every reader returns plain rows for the details panel and,
 * where a bitmap is embedded, the bytes of it. No DOM, no decoding of codec data (HEVC, JPEG 2000 and JPEG XL pixels are not decoded).
 * Loaded as a classic script (window.UVImgMeta) and in Node tests through module.exports. The file is hostile: every read is
 * bounds-checked, boxes and IFDs are counted and sizes are capped. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVImgMeta = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MAX_BOXES = 4000;
    const MAX_IFDS = 32;
    const MAX_IFD_ENTRIES = 512;
    const MAX_JPEG_CANDIDATES = 16;
    const MAX_ZIP_ENTRIES = 5000;
    const MAX_JSON_BYTES = 8 * 1024 * 1024;
    const MAX_PREVIEW_BYTES = 32 * 1024 * 1024;
    const MAX_PAGES = 200;
    const MAX_LIST = 500;

    const ascii = (b, s, e) => { let out = ''; for (let i = s; i < e && i < b.length; i++) out += String.fromCharCode(b[i]); return out; };
    const be32 = (b, o) => (o + 4 <= b.length ? ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0 : 0);
    const be16 = (b, o) => (o + 2 <= b.length ? (b[o] << 8) | b[o + 1] : 0);
    const clean = (s) => { let out = ''; for (const ch of String(s)) { const c = ch.charCodeAt(0); out += c < 32 || c === 127 ? ' ' : ch; } return out.trim().slice(0, 300); };
    const formatBytes = (n) => (n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(1) + ' MB');

    // ---- ISO base media boxes (HEIC, HEIF, JPEG 2000 boxes) ---------------------------------------------

    /** Calls fn(type, start, end, header) for each box in [start, end); header is the size of the box header. Returns the count seen. */
    function eachBox(b, start, end, fn, budget) {
        let pos = start;
        let n = 0;
        while (pos + 8 <= end && n < (budget || MAX_BOXES)) {
            let size = be32(b, pos);
            const type = ascii(b, pos + 4, pos + 8);
            let header = 8;
            if (size === 1) { size = be32(b, pos + 8) * 4294967296 + be32(b, pos + 12); header = 16; } else if (size === 0) size = end - pos;
            if (size < header || pos + size > end) size = Math.max(header, Math.min(size, end - pos));
            if (size < header) break;
            n++;
            if (fn(type, pos + header, pos + size, header) === false) break;
            pos += size;
        }
        return n;
    }

    function readUint(b, o, size) {
        let v = 0;
        for (let i = 0; i < size; i++) v = v * 256 + (b[o + i] || 0);
        return v;
    }

    function parseIloc(b, s, e) {
        const version = b[s];
        let p = s + 4;
        const sizes = b[p];
        const offsetSize = sizes >> 4;
        const lengthSize = sizes & 15;
        const baseSize = b[p + 1] >> 4;
        const indexSize = version === 1 || version === 2 ? b[p + 1] & 15 : 0;
        p += 2;
        let count;
        if (version < 2) { count = be16(b, p); p += 2; } else { count = be32(b, p); p += 4; }
        const items = new Map();
        for (let i = 0; i < Math.min(count, 4096) && p < e; i++) {
            let id;
            if (version < 2) { id = be16(b, p); p += 2; } else { id = be32(b, p); p += 4; }
            let method = 0;
            if (version === 1 || version === 2) { method = be16(b, p) & 15; p += 2; }
            p += 2;
            const base = readUint(b, p, baseSize);
            p += baseSize;
            const extents = be16(b, p);
            p += 2;
            const list = [];
            for (let k = 0; k < Math.min(extents, 16); k++) {
                p += indexSize;
                list.push({ offset: base + readUint(b, p, offsetSize), length: readUint(b, p + offsetSize, lengthSize) });
                p += offsetSize + lengthSize;
            }
            items.set(id, { method, extents: list });
        }
        return items;
    }

    function parseInfe(b, s) {
        const version = b[s];
        if (version < 2) return null;
        let p = s + 4;
        let id;
        if (version === 2) { id = be16(b, p); p += 2; } else { id = be32(b, p); p += 4; }
        p += 2;
        return { id, type: ascii(b, p, p + 4) };
    }

    const HEIF_BRANDS = { heic: 'HEIC (HEVC)', heix: 'HEIC (HEVC, extended)', hevc: 'HEIC (HEVC sequence)', mif1: 'HEIF', msf1: 'HEIF sequence', avif: 'AVIF', avis: 'AVIF sequence', heim: 'HEIC (multiview)', heis: 'HEIC (scalable)' };

    /** HEIC and HEIF: brands, image sizes, item types and the embedded EXIF preview. Pixels are not decoded. */
    function scanHeif(b) {
        const out = { rows: [], images: [], previewJpeg: null, exif: null };
        let major = '';
        let compatible = [];
        let primary = null;
        const props = [];
        const itemTypes = new Map();
        let iloc = null;
        eachBox(b, 0, b.length, (type, s, e) => {
            if (type === 'ftyp') {
                major = ascii(b, s, s + 4);
                for (let p = s + 8; p + 4 <= e && compatible.length < 16; p += 4) compatible.push(ascii(b, p, p + 4));
            } else if (type === 'meta') {
                eachBox(b, s + 4, e, (t2, s2, e2) => {
                    if (t2 === 'pitm') primary = b[s2] === 0 ? be16(b, s2 + 4) : be32(b, s2 + 4);
                    else if (t2 === 'iinf') {
                        const first = b[s2] === 0 ? s2 + 6 : s2 + 8;
                        eachBox(b, first, e2, (t3, s3, e3) => { if (t3 === 'infe') { const it = parseInfe(b, s3); if (it) itemTypes.set(it.id, it.type); } });
                    } else if (t2 === 'iloc') iloc = parseIloc(b, s2, e2);
                    else if (t2 === 'iprp') {
                        eachBox(b, s2, e2, (t3, s3, e3) => {
                            if (t3 !== 'ipco') return;
                            eachBox(b, s3, e3, (t4, s4) => {
                                if (t4 === 'ispe') props.push({ w: be32(b, s4 + 4), h: be32(b, s4 + 8) });
                                else if (t4 === 'pixi') props.push({ bits: b[s4 + 5] });
                            });
                        });
                    }
                });
            }
        });
        const sizes = props.filter((p) => p.w);
        const types = [...itemTypes.values()];
        out.rows.push(['Format', HEIF_BRANDS[major.trim()] || `ISO image (${major.trim()})`]);
        if (compatible.length) out.rows.push(['Compatible brands', compatible.join(', ')]);
        if (sizes.length) {
            const biggest = sizes.reduce((m, p) => (p.w * p.h > m.w * m.h ? p : m), sizes[0]);
            out.rows.push(['Largest image', `${biggest.w} x ${biggest.h}`]);
            out.width = biggest.w; out.height = biggest.h;
            if (sizes.length > 1) out.rows.push(['Image sizes', sizes.slice(0, 8).map((p) => `${p.w} x ${p.h}`).join(', ')]);
        }
        const bits = props.find((p) => p.bits);
        if (bits) out.rows.push(['Bits per channel', String(bits.bits)]);
        out.rows.push(['Items', String(itemTypes.size) + (types.length ? ' (' + [...new Set(types)].slice(0, 8).join(', ') + ')' : '')]);
        if (primary !== null) out.rows.push(['Primary item', String(primary)]);
        if (iloc) {
            for (const [id, type] of itemTypes) {
                if (type !== 'Exif') continue;
                const item = iloc.get(id);
                if (!item || item.method !== 0 || !item.extents.length) continue;
                const ex = item.extents[0];
                if (ex.length < 12 || ex.offset + ex.length > b.length || ex.length > MAX_JSON_BYTES) continue;
                const skip = be32(b, ex.offset);
                const tiff = b.subarray(ex.offset + 4 + skip, ex.offset + ex.length);
                const parsed = scanTiffContainer(tiff);
                if (parsed.ok) { out.exif = parsed; out.previewJpeg = parsed.previews.length ? parsed.previews[0].bytes : null; }
                break;
            }
        }
        out.rows.push(['Pixels', 'Not decoded (HEVC and AV1 codecs are not shipped)']);
        return out;
    }

    // ---- JPEG 2000 -------------------------------------------------------------------------------------

    const JP2_COLOUR = { 16: 'sRGB', 17: 'Greyscale', 18: 'sYCC', 12: 'CMYK' };

    function scanJp2(b) {
        const rows = [['Format', 'JPEG 2000']];
        let found = false;
        let width = 0;
        let height = 0;
        const isBox = b.length >= 12 && be32(b, 0) === 12 && ascii(b, 4, 8) === 'jP  ';
        if (isBox) {
            eachBox(b, 0, b.length, (type, s, e) => {
                if (type === 'ftyp') rows.push(['Brand', clean(ascii(b, s, s + 4))]);
                if (type === 'jp2h') {
                    eachBox(b, s, e, (t2, s2) => {
                        if (t2 === 'ihdr') { height = be32(b, s2); width = be32(b, s2 + 4); rows.push(['Components', String(be16(b, s2 + 8))], ['Bits per component', String((b[s2 + 10] & 0x7f) + 1)]); found = true; }
                        if (t2 === 'colr' && b[s2] === 1) rows.push(['Colour space', JP2_COLOUR[be32(b, s2 + 3)] || 'Code ' + be32(b, s2 + 3)]);
                    });
                }
                if (type === 'jp2c') {
                    rows.push(['Codestream', formatBytes(e - s)]);
                    if (!found) { const siz = readSiz(b, s); if (siz) { width = siz.width; height = siz.height; found = true; } }
                }
            });
        } else if (b[0] === 0xff && b[1] === 0x4f) {
            const siz = readSiz(b, 0);
            if (siz) { width = siz.width; height = siz.height; found = true; rows.push(['Components', String(siz.components)]); }
            rows[0][1] = 'JPEG 2000 codestream';
        } else return { ok: false, rows: [], error: 'This does not look like a JPEG 2000 file.' };
        if (found) rows.splice(1, 0, ['Size', `${width} x ${height}`]);
        rows.push(['Pixels', 'Not decoded (no JPEG 2000 decoder is shipped)']);
        return { ok: true, rows, width, height };
    }

    function readSiz(b, start) {
        let p = start;
        if (b[p] === 0xff && b[p + 1] === 0x4f) p += 2;
        if (b[p] !== 0xff || b[p + 1] !== 0x51) return null;
        return { width: be32(b, p + 6) - be32(b, p + 14), height: be32(b, p + 10) - be32(b, p + 18), components: be16(b, p + 38) };
    }

    // ---- JPEG XL -----------------------------------------------------------------------------------------

    /** Reads the image size from the codestream header (a small LSB-first bit reader). */
    function jxlSize(b, start) {
        if (b[start] !== 0xff || b[start + 1] !== 0x0a) return null;
        let bit = (start + 2) * 8;
        const read = (n) => {
            let v = 0;
            for (let i = 0; i < n; i++) { const byte = b[(bit + i) >> 3]; if (byte === undefined) throw new RangeError('end'); v += ((byte >> ((bit + i) & 7)) & 1) * 2 ** i; }
            bit += n;
            return v;
        };
        const dim = () => { const widths = [9, 13, 18, 30]; return read(widths[read(2)]) + 1; };
        try {
            const small = read(1);
            const height = small ? (read(5) + 1) * 8 : dim();
            const ratio = read(3);
            const ratios = [null, [1, 1], [12, 10], [4, 3], [3, 2], [16, 9], [5, 4], [2, 1]];
            const width = ratio ? Math.floor(height * ratios[ratio][0] / ratios[ratio][1]) : small ? (read(5) + 1) * 8 : dim();
            return { width, height };
        } catch { return null; }
    }

    function scanJxl(b) {
        const rows = [['Format', 'JPEG XL']];
        let size = null;
        if (b[0] === 0xff && b[1] === 0x0a) {
            size = jxlSize(b, 0);
            rows[0][1] = 'JPEG XL codestream';
        } else if (be32(b, 0) === 12 && ascii(b, 4, 8) === 'JXL ') {
            const boxes = [];
            eachBox(b, 0, b.length, (type, s, e) => {
                boxes.push(type);
                if (type === 'jxlc' && !size) size = jxlSize(b, s);
                if (type === 'jxlp' && !size) size = jxlSize(b, s + 4);
            });
            rows.push(['Container boxes', [...new Set(boxes)].slice(0, 12).join(', ')]);
        } else return { ok: false, rows: [], error: 'This does not look like a JPEG XL file.' };
        if (size) rows.splice(1, 0, ['Size', `${size.width} x ${size.height}`]);
        rows.push(['Pixels', 'Not decoded (no JPEG XL decoder is shipped)']);
        return { ok: true, rows, width: size ? size.width : 0, height: size ? size.height : 0 };
    }

    // ---- GIMP XCF -------------------------------------------------------------------------------------------

    const XCF_BASE = ['RGB', 'Greyscale', 'Indexed'];

    function scanXcf(b) {
        if (b.length < 26 || ascii(b, 0, 9) !== 'gimp xcf ') return { ok: false, rows: [], layers: [], error: 'This does not look like a GIMP XCF file.' };
        const tag = ascii(b, 9, 13);
        const version = tag === 'file' ? 0 : Number(tag.slice(1)) || 0;
        const wide = version >= 11;
        let p = 14;
        const width = be32(b, p); const height = be32(b, p + 4); const base = be32(b, p + 8);
        p += 12;
        if (version >= 4) p += 4;
        const rows = [['Format', 'GIMP XCF'], ['Version', version === 0 ? '0' : String(version)], ['Size', `${width} x ${height}`], ['Colour mode', XCF_BASE[base] || String(base)]];
        for (let n = 0; n < 256 && p + 8 <= b.length; n++) {
            const id = be32(b, p);
            const len = be32(b, p + 4);
            p += 8;
            if (id === 0) break;
            if (id === 17 && len >= 4) rows.push(['Compression', ['None', 'RLE', 'Zlib', 'Fractal'][b[p + 3]] || String(b[p + 3])]);
            if (id === 11 && len >= 4) {
                const strLen = be32(b, p);
                rows.push(['Comment', clean(ascii(b, p + 4, p + 4 + Math.min(strLen, 400)))]);
            }
            p += len;
        }
        const layers = [];
        const step = wide ? 8 : 4;
        for (let n = 0; n < MAX_LIST && p + step <= b.length; n++, p += step) {
            const ptr = wide ? be32(b, p) * 4294967296 + be32(b, p + 4) : be32(b, p);
            if (ptr === 0) break;
            if (ptr + 16 > b.length) continue;
            const lw = be32(b, ptr); const lh = be32(b, ptr + 4);
            const nameLen = be32(b, ptr + 12);
            if (nameLen < 1 || nameLen > 1024) continue;
            layers.push({ name: clean(ascii(b, ptr + 16, ptr + 16 + nameLen - 1)), width: lw, height: lh });
        }
        rows.push(['Layers', String(layers.length)]);
        rows.push(['Merged preview', 'XCF stores layers only, so no merged image is available']);
        return { ok: true, rows, layers, width, height };
    }

    // ---- TIFF containers (camera RAW) ---------------------------------------------------------------------------

    const TIFF_TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 13: 4, 16: 8 };
    const ORIENTATION = { 1: 'Normal', 3: 'Rotated 180', 6: 'Rotated 90 clockwise', 8: 'Rotated 90 counter-clockwise' };

    /** JPEG start-of-frame check: returns { width, height, lossless } for a plain JPEG at the start of `bytes`, otherwise null. */
    function jpegInfo(b) {
        if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
        let p = 2;
        for (let n = 0; n < 200 && p + 4 <= b.length; n++) {
            if (b[p] !== 0xff) return null;
            const marker = b[p + 1];
            if (marker === 0xff) { p++; continue; }
            if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { p += 2; continue; }
            const len = be16(b, p + 2);
            if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
                return { height: be16(b, p + 5), width: be16(b, p + 7), lossless: marker === 0xc3 || marker >= 0xc5 };
            }
            if (marker === 0xda || marker === 0xd9) return null;
            p += 2 + len;
        }
        return null;
    }

    /**
     * Reads the TIFF structure of a camera file: camera and exposure tags and any embedded JPEG previews.
     * Returns { ok, rows, previews: [{ width, height, bytes, source }] }.
     */
    function scanTiffContainer(b) {
        const result = { ok: false, rows: [], previews: [], width: 0, height: 0 };
        if (b.length < 8 || !((b[0] === 0x49 && b[1] === 0x49) || (b[0] === 0x4d && b[1] === 0x4d))) return result;
        const little = b[0] === 0x49;
        const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
        const u16 = (o) => (o + 2 <= b.length ? dv.getUint16(o, little) : 0);
        const u32 = (o) => (o + 4 <= b.length ? dv.getUint32(o, little) : 0);
        const magic = u16(2);
        if (magic !== 42 && magic !== 0x4f52 && magic !== 0x55 && magic !== 0x4352) return result;
        const tags = {};
        const queue = [{ offset: u32(4), name: 'IFD0' }];
        const seen = new Set();
        const jpegCandidates = [];
        let visited = 0;
        const readValues = (entry, type, count) => {
            const size = (TIFF_TYPE_SIZE[type] || 1) * count;
            const at = size <= 4 ? entry + 8 : u32(entry + 8);
            if (at + size > b.length) return null;
            if (type === 2) return ascii(b, at, at + Math.min(count, 200)).split('\0')[0].trim();
            const values = [];
            for (let i = 0; i < Math.min(count, 64); i++) {
                if (type === 3) values.push(u16(at + i * 2));
                else if (type === 4 || type === 13) values.push(u32(at + i * 4));
                else if (type === 5) { const d = u32(at + i * 8 + 4); values.push(d ? u32(at + i * 8) / d : 0); } else if (type === 1 || type === 7) values.push(b[at + i]);
                else if (type === 16) values.push(u32(at + i * 8 + (little ? 0 : 4)));
                else return null;
            }
            return values;
        };
        while (queue.length && visited < MAX_IFDS) {
            const { offset, name } = queue.shift();
            if (!offset || offset + 2 > b.length || seen.has(offset)) continue;
            seen.add(offset);
            visited++;
            const count = Math.min(u16(offset), MAX_IFD_ENTRIES);
            const local = {};
            for (let i = 0; i < count; i++) {
                const entry = offset + 2 + i * 12;
                if (entry + 12 > b.length) break;
                const tag = u16(entry);
                const type = u16(entry + 2);
                const n = u32(entry + 4);
                if (n > 1e6 || n === 0) continue;
                const v = readValues(entry, type, n);
                if (v === null) continue;
                local[tag] = v;
                if (tag === 0x014a || tag === 0x8769 || tag === 0x8825) (Array.isArray(v) ? v : []).slice(0, 8).forEach((o) => queue.push({ offset: o, name: 'sub' }));
            }
            const first = (x) => (Array.isArray(x) ? x[0] : x);
            if (name === 'IFD0') {
                for (const [tag, label] of [[0x010f, 'Make'], [0x0110, 'Model'], [0x0131, 'Software'], [0x0132, 'Date taken'], [0x013b, 'Artist'], [0x8298, 'Copyright']]) if (local[tag]) tags[label] = clean(first(local[tag]));
                if (local[0x0112]) tags.Orientation = ORIENTATION[first(local[0x0112])] || String(first(local[0x0112]));
            }
            if (local[0x829a]) tags.Exposure = (first(local[0x829a]) < 1 ? '1/' + Math.round(1 / first(local[0x829a])) : first(local[0x829a])) + ' s';
            if (local[0x829d]) tags.Aperture = 'f/' + Number(first(local[0x829d])).toFixed(1);
            if (local[0x8827]) tags.ISO = String(first(local[0x8827]));
            if (local[0x920a]) tags['Focal length'] = Number(first(local[0x920a])).toFixed(0) + ' mm';
            if (local[0xa434]) tags.Lens = clean(first(local[0xa434]));
            if (local[0x9003]) tags['Date taken'] = clean(first(local[0x9003]));
            if (local[0x0100] && local[0x0101] && !result.width) { result.width = first(local[0x0100]); result.height = first(local[0x0101]); }
            if (local[0xa002] && local[0xa003]) { tags['Pixel size'] = `${first(local[0xa002])} x ${first(local[0xa003])}`; }
            if (local[0x0201] && local[0x0202]) jpegCandidates.push({ offset: first(local[0x0201]), length: first(local[0x0202]), source: name + ' thumbnail' });
            if (local[0x0111] && local[0x0117] && (first(local[0x0103]) === 6 || first(local[0x0103]) === 7) && local[0x0111].length === 1) {
                jpegCandidates.push({ offset: first(local[0x0111]), length: first(local[0x0117]), source: name + ' preview' });
            }
            const nextOffset = u32(offset + 2 + count * 12);
            if (name === 'IFD0' && nextOffset) queue.push({ offset: nextOffset, name: 'IFD1' });
        }
        for (const c of jpegCandidates.slice(0, MAX_JPEG_CANDIDATES)) {
            if (c.offset + c.length > b.length || c.length < 4 || c.length > MAX_PREVIEW_BYTES) continue;
            const bytes = b.subarray(c.offset, c.offset + c.length);
            const info = jpegInfo(bytes);
            if (info && !info.lossless) result.previews.push({ width: info.width, height: info.height, bytes, source: c.source });
        }
        result.previews.sort((x, y) => y.width * y.height - x.width * x.height);
        result.tags = tags;
        result.rows = Object.entries(tags).map(([k, v]) => [k, v]);
        result.ok = true;
        return result;
    }

    /** Finds JPEG pictures inside any file by their start-of-image and end-of-image markers. Bounded to a few candidates. */
    function scanEmbeddedJpegs(b) {
        const found = [];
        for (let i = 0; i + 3 < b.length && found.length < MAX_JPEG_CANDIDATES; i++) {
            if (b[i] !== 0xff || b[i + 1] !== 0xd8 || b[i + 2] !== 0xff) continue;
            let end = i + 4;
            while (end + 1 < b.length) {
                if (b[end] === 0xff && b[end + 1] === 0xd9) { end += 2; break; }
                end++;
            }
            const bytes = b.subarray(i, Math.min(end, b.length));
            const info = bytes.length > 2048 && bytes.length <= MAX_PREVIEW_BYTES ? jpegInfo(bytes) : null;
            if (info && !info.lossless) { found.push({ width: info.width, height: info.height, bytes, source: 'Embedded JPEG' }); i = end - 1; }
        }
        found.sort((x, y) => y.width * y.height - x.width * x.height);
        return found;
    }

    const RAW_NAMES = { dng: 'Adobe DNG', cr2: 'Canon CR2', nef: 'Nikon NEF', arw: 'Sony ARW', raw: 'RAW image' };

    /** Camera RAW: EXIF rows plus the largest embedded JPEG preview. The raw sensor data is never decoded. */
    function scanRaw(b, ext) {
        const tiff = scanTiffContainer(b);
        const rows = [['Format', RAW_NAMES[ext] || 'Camera RAW']];
        let previews = tiff.previews;
        if (tiff.ok) {
            rows.push(...tiff.rows);
            if (tiff.width) rows.push(['Raw size', `${tiff.width} x ${tiff.height}`]);
        }
        if (!previews.length) previews = scanEmbeddedJpegs(b);
        const best = previews.length ? previews[0] : null;
        rows.push(['Preview', best ? `${best.width} x ${best.height} JPEG (${best.source}, ${formatBytes(best.bytes.length)})` : 'No embedded JPEG preview found']);
        rows.push(['Sensor data', 'Not decoded']);
        return { ok: true, rows, preview: best ? best.bytes : null, previews: previews.length };
    }

    // ---- EPS and PostScript ---------------------------------------------------------------------------------------

    /** Header comments, the PostScript text range and an embedded preview bitmap of an EPS or PS file. */
    function scanPostScript(b) {
        let textStart = 0;
        let textEnd = b.length;
        const rows = [];
        let tiff = null;
        if (b.length >= 30 && b[0] === 0xc5 && b[1] === 0xd0 && b[2] === 0xd3 && b[3] === 0xc6) {
            const le32 = (o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
            const psOff = le32(4); const psLen = le32(8); const wmfLen = le32(16); const tiffOff = le32(20); const tiffLen = le32(24);
            if (psOff < b.length && psLen > 0) { textStart = psOff; textEnd = Math.min(b.length, psOff + psLen); }
            if (tiffLen > 0 && tiffOff + tiffLen <= b.length) tiff = { offset: tiffOff, length: tiffLen };
            rows.push(['Wrapper', 'DOS EPS binary header' + (tiff ? ', TIFF preview' : '') + (wmfLen ? ', WMF preview' : '')]);
        }
        const head = ascii(b, textStart, Math.min(textEnd, textStart + 65536));
        const lines = head.split(/\r\n|\r|\n/);
        const first = lines[0] || '';
        if (!first.startsWith('%!PS')) rows.push(['Note', 'The file does not start with a PostScript header']);
        else rows.push(['Header', clean(first)]);
        const pick = { '%%Title:': 'Title', '%%Creator:': 'Creator', '%%CreationDate:': 'Created', '%%BoundingBox:': 'Bounding box', '%%Pages:': 'Pages', '%%LanguageLevel:': 'Language level', '%%For:': 'For', '%%DocumentData:': 'Data' };
        for (const line of lines.slice(1, 400)) {
            if (line.startsWith('%%EndComments')) break;
            for (const key of Object.keys(pick)) if (line.startsWith(key)) rows.push([pick[key], clean(line.slice(key.length))]);
        }
        const preview = decodeAsciiPreview(lines);
        if (preview) rows.push(['Preview', `${preview.width} x ${preview.height} bitmap, ${preview.depth} bit (from %%BeginPreview)`]);
        else if (tiff) rows.push(['Preview', `TIFF preview of ${formatBytes(tiff.length)} is embedded and not decoded`]);
        else rows.push(['Preview', 'No embedded preview bitmap']);
        return { ok: true, rows, textStart, textEnd, preview, tiff, isEps: first.includes('EPSF') };
    }

    function decodeAsciiPreview(lines) {
        const at = lines.findIndex((l) => l.startsWith('%%BeginPreview:'));
        if (at < 0) return null;
        const [w, h, depth, rowCount] = lines[at].slice(15).trim().split(/\s+/).map(Number);
        if (!(w > 0 && h > 0 && w * h <= 4e6 && [1, 2, 4, 8].includes(depth) && rowCount > 0)) return null;
        const bytesPerRow = Math.ceil(w * depth / 8);
        const data = [];
        for (let i = at + 1; i < lines.length; i++) {
            if (lines[i].startsWith('%%EndPreview')) break;
            const hex = lines[i].replace(/^%\s*/, '').replace(/[^0-9a-fA-F]/g, '');
            for (let k = 0; k + 1 < hex.length; k += 2) data.push(parseInt(hex.slice(k, k + 2), 16));
        }
        if (data.length < bytesPerRow * h) return null;
        const rgba = new Uint8ClampedArray(w * h * 4);
        const max = 2 ** depth - 1;
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const bit = x * depth;
                const v = (data[y * bytesPerRow + (bit >> 3)] >> (8 - depth - (bit & 7))) & max;
                const g = Math.round(v * 255 / max);
                const d = (y * w + x) * 4;
                rgba[d] = rgba[d + 1] = rgba[d + 2] = g;
                rgba[d + 3] = 255;
            }
        }
        return { width: w, height: h, depth, rgba };
    }

    // ---- design files (zip based) -----------------------------------------------------------------------------------

    const PREVIEW_NAMES = ['previews/preview.png', 'preview.png', 'thumbnail.png', 'renditions/preview.png', 'preview.jpg', 'thumbnail.jpg'];

    /**
     * Opens a Sketch, Adobe XD or older Figma archive and lists pages, artboards or frames and the preview image.
     * `JSZip` is passed in so the module has no dependency. Resolves to { ok, rows, items: [{ group, name, detail }], preview, error }.
     */
    async function readDesignZip(JSZip, bytes, kind) {
        let zip;
        try { zip = await JSZip.loadAsync(bytes); } catch { return { ok: false, rows: [], items: [], preview: null, error: 'The file is not a readable design archive.' }; }
        const names = Object.keys(zip.files);
        if (names.length > MAX_ZIP_ENTRIES) return { ok: false, rows: [], items: [], preview: null, error: `The archive has more than ${MAX_ZIP_ENTRIES} entries and is not opened.` };
        const safeSize = (entry) => { const d = entry && entry._data; return d && typeof d.uncompressedSize === 'number' ? d.uncompressedSize : Infinity; };
        const readJson = async (name, cap) => {
            const entry = zip.file(name);
            if (!entry || safeSize(entry) > (cap || MAX_JSON_BYTES)) return null;
            try { return JSON.parse(await entry.async('string')); } catch { return null; }
        };
        let preview = null;
        for (const name of PREVIEW_NAMES) {
            const entry = zip.file(name);
            if (entry && safeSize(entry) <= MAX_PREVIEW_BYTES) {
                try { preview = await entry.async('uint8array'); break; } catch { preview = null; }
            }
        }
        const rows = [['Archive entries', String(names.length)]];
        const items = [];
        if (kind === 'sketch') {
            const meta = await readJson('meta.json');
            if (meta) {
                if (meta.appVersion) rows.push(['Sketch version', clean(meta.appVersion)]);
                if (meta.version !== undefined) rows.push(['File version', clean(meta.version)]);
                if (meta.app) rows.push(['Created with', clean(meta.app)]);
            }
            const pageNames = names.filter((n) => /^pages\/[^/]+\.json$/.test(n)).slice(0, MAX_PAGES);
            for (const name of pageNames) {
                const page = await readJson(name);
                if (!page) continue;
                const layers = Array.isArray(page.layers) ? page.layers : [];
                items.push({ group: 'Page', name: clean(page.name || name), detail: `${layers.length} top-level layers` });
                for (const layer of layers.slice(0, 200)) {
                    if (layer && (layer._class === 'artboard' || layer._class === 'symbolMaster') && items.length < MAX_LIST) {
                        const f = layer.frame || {};
                        items.push({ group: layer._class === 'artboard' ? 'Artboard' : 'Symbol', name: clean(layer.name || ''), detail: f.width ? `${Math.round(f.width)} x ${Math.round(f.height)}` : '' });
                    }
                }
            }
            rows.push(['Pages', String(items.filter((i) => i.group === 'Page').length)], ['Artboards', String(items.filter((i) => i.group === 'Artboard').length)]);
        } else if (kind === 'xd') {
            const manifest = await readJson('manifest');
            if (manifest) {
                if (manifest['component-type']) rows.push(['Type', clean(manifest['component-type'])]);
                const artwork = (manifest.children || []).find((c) => c && c.name === 'artwork');
                for (const child of ((artwork && artwork.children) || []).slice(0, MAX_LIST)) {
                    if (child && typeof child.name === 'string') items.push({ group: 'Artboard', name: clean(child.name), detail: clean(child.path || '') });
                }
                const resources = (manifest.children || []).find((c) => c && c.name === 'resources');
                if (resources) rows.push(['Resources', 'Present (not read)']);
            }
            rows.push(['Artboards', String(items.length)]);
        } else {
            const meta = await readJson('meta.json');
            if (meta) {
                if (meta.file_name) rows.push(['File name', clean(meta.file_name)]);
                if (meta.version) rows.push(['Version', clean(meta.version)]);
                if (meta.exported_at) rows.push(['Exported', clean(meta.exported_at)]);
            }
            const images = names.filter((n) => n.startsWith('images/') && !n.endsWith('/'));
            rows.push(['Images', String(images.length)], ['Frames', 'Not decoded (the canvas is in Figma\'s binary format)']);
        }
        return { ok: true, rows, items, preview };
    }

    /** The outer structure of a modern .fig file (the "fig-kiwi" format): version and chunk sizes. Frames are not decoded. */
    function scanFigKiwi(b) {
        if (b.length < 12 || ascii(b, 0, 8) !== 'fig-kiwi') return null;
        const version = (b[8] | (b[9] << 8) | (b[10] << 16) | (b[11] << 24)) >>> 0;
        const chunks = [];
        let p = 12;
        while (p + 4 <= b.length && chunks.length < 16) {
            const len = (b[p] | (b[p + 1] << 8) | (b[p + 2] << 16) | (b[p + 3] << 24)) >>> 0;
            if (p + 4 + len > b.length) break;
            chunks.push(len);
            p += 4 + len;
        }
        return { rows: [['Format', 'Figma file (fig-kiwi)'], ['Version', String(version)], ['Chunks', chunks.map(formatBytes).join(', ') || 'none readable'], ['Frames and pages', 'Not decoded (compressed binary schema)']] };
    }

    return {
        scanHeif, scanJp2, scanJxl, jxlSize, scanXcf, scanTiffContainer, scanEmbeddedJpegs, scanRaw, jpegInfo,
        scanPostScript, decodeAsciiPreview, readDesignZip, scanFigKiwi, eachBox, formatBytes,
        MAX_ZIP_ENTRIES, MAX_JSON_BYTES, MAX_PREVIEW_BYTES,
    };
});
