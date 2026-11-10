/* DICOM reader: parses the file meta group and the data set (explicit or implicit VR, little or big endian), keeps the tags worth showing,
 * hides patient identifying fields behind a flag, and decodes uncompressed 8 and 16 bit monochrome and RGB pixel data. Compressed transfer
 * syntaxes (JPEG, JPEG 2000, RLE, deflate) are reported as "not decoded". Every offset is bounds checked; nesting depth, element count and
 * picture size are capped. No DOM. Loaded as a classic script (window.UVDicomCore) and in Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./medCore.js'));
    else root.UVDicomCore = factory(root.UVMedCore);
})(typeof self !== 'undefined' ? self : this, function (Med) {
    'use strict';

    const MAX_DEPTH = 16;
    const MAX_ELEMENTS = 400000;
    const MAX_LISTED = 3000;
    const UNDEFINED = 0xffffffff;
    const LONG_VRS = new Set(['OB', 'OD', 'OF', 'OL', 'OV', 'OW', 'SQ', 'SV', 'UC', 'UN', 'UR', 'UT', 'UV']);
    const TEXT_VRS = new Set(['AE', 'AS', 'CS', 'DA', 'DS', 'DT', 'IS', 'LO', 'LT', 'PN', 'SH', 'ST', 'TM', 'UC', 'UI', 'UR', 'UT']);
    const SYNTAX = {
        '1.2.840.10008.1.2': { name: 'Implicit VR Little Endian', explicit: false, little: true },
        '1.2.840.10008.1.2.1': { name: 'Explicit VR Little Endian', explicit: true, little: true },
        '1.2.840.10008.1.2.2': { name: 'Explicit VR Big Endian', explicit: true, little: false },
    };

    /** Tags that name or locate a person. They are listed only when the viewer is asked to show identifying fields. */
    const IDENTIFYING = new Set(['00100010', '00100020', '00100030', '00100032', '00101000', '00101001', '00101040', '00102154', '00080090', '00080080', '00081048', '00081050', '00081070']);

    const NAMES = {
        '00020002': 'Media Storage SOP Class', '00020003': 'Media Storage SOP Instance', '00020010': 'Transfer Syntax', '00020012': 'Implementation Class', '00020013': 'Implementation Version',
        '00080005': 'Specific Character Set', '00080008': 'Image Type', '00080016': 'SOP Class', '00080018': 'SOP Instance', '00080020': 'Study Date', '00080021': 'Series Date', '00080022': 'Acquisition Date', '00080023': 'Content Date',
        '00080030': 'Study Time', '00080031': 'Series Time', '00080033': 'Content Time', '00080050': 'Accession Number', '00080060': 'Modality', '00080070': 'Manufacturer', '00080080': 'Institution Name', '00080090': 'Referring Physician',
        '00081030': 'Study Description', '0008103e': 'Series Description', '00081048': 'Physician of Record', '00081050': 'Performing Physician', '00081070': 'Operator', '00081090': 'Manufacturer Model',
        '00100010': 'Patient Name', '00100020': 'Patient ID', '00100030': 'Patient Birth Date', '00100032': 'Patient Birth Time', '00100040': 'Patient Sex', '00101000': 'Other Patient IDs', '00101001': 'Other Patient Names',
        '00101010': 'Patient Age', '00101020': 'Patient Size', '00101030': 'Patient Weight', '00101040': 'Patient Address', '00102154': 'Patient Telephone',
        '00180015': 'Body Part Examined', '00180050': 'Slice Thickness', '00180060': 'KVP', '00180088': 'Spacing Between Slices', '00181030': 'Protocol Name', '00185100': 'Patient Position',
        '0020000d': 'Study Instance UID', '0020000e': 'Series Instance UID', '00200010': 'Study ID', '00200011': 'Series Number', '00200013': 'Instance Number', '00200032': 'Image Position', '00200037': 'Image Orientation',
        '00280002': 'Samples per Pixel', '00280004': 'Photometric Interpretation', '00280006': 'Planar Configuration', '00280008': 'Number of Frames', '00280010': 'Rows', '00280011': 'Columns', '00280030': 'Pixel Spacing',
        '00280100': 'Bits Allocated', '00280101': 'Bits Stored', '00280102': 'High Bit', '00280103': 'Pixel Representation', '00281050': 'Window Center', '00281051': 'Window Width', '00281052': 'Rescale Intercept',
        '00281053': 'Rescale Slope', '00281054': 'Rescale Type', '7fe00010': 'Pixel Data',
    };
    /** Value representations for implicit VR files, for the tags the viewer reads as numbers. */
    const IMPLICIT_VR = {
        '00280002': 'US', '00280006': 'US', '00280008': 'IS', '00280010': 'US', '00280011': 'US', '00280100': 'US', '00280101': 'US', '00280102': 'US', '00280103': 'US',
        '00281050': 'DS', '00281051': 'DS', '00281052': 'DS', '00281053': 'DS', '00280004': 'CS', '00280030': 'DS', '00080060': 'CS', '00100010': 'PN', '00100020': 'LO', '00100030': 'DA',
        '00100040': 'CS', '00080020': 'DA', '00080070': 'LO', '00081030': 'LO', '0008103e': 'LO', '00200013': 'IS', '00200011': 'IS', '00180050': 'DS', '00020010': 'UI', '00080005': 'CS', '00101010': 'AS',
    };

    const hex4 = (n) => n.toString(16).padStart(4, '0');
    const keyOf = (g, e) => hex4(g) + hex4(e);

    class DicomError extends Error {}

    function readHeader(dv, bytes, pos, end, explicit, little) {
        if (pos + 8 > end) return null;
        const group = dv.getUint16(pos, little);
        const element = dv.getUint16(pos + 2, little);
        if (group === 0xfffe) return { group, element, vr: '', length: dv.getUint32(pos + 4, little), headerLen: 8 };
        const key = keyOf(group, element);
        if (!explicit) return { group, element, vr: IMPLICIT_VR[key] || (element === 0 ? 'UL' : 'UN'), length: dv.getUint32(pos + 4, little), headerLen: 8 };
        const a = bytes[pos + 4];
        const b = bytes[pos + 5];
        if (!(a >= 65 && a <= 90 && b >= 65 && b <= 90)) throw new DicomError('An element has an invalid value representation, so the data set is damaged here.');
        const vr = String.fromCharCode(a, b);
        if (LONG_VRS.has(vr)) {
            if (pos + 12 > end) return null;
            return { group, element, vr, length: dv.getUint32(pos + 8, little), headerLen: 12 };
        }
        return { group, element, vr, length: dv.getUint16(pos + 6, little), headerLen: 8 };
    }

    /** Skips the items of a sequence of undefined length; returns the position after its delimiter. */
    function skipUndefined(dv, bytes, pos, end, explicit, little, depth, budget) {
        if (depth > MAX_DEPTH) throw new DicomError('Sequences are nested deeper than the viewer reads.');
        for (;;) {
            if (++budget.n > MAX_ELEMENTS) throw new DicomError('The file has more elements than the viewer reads.');
            const h = readHeader(dv, bytes, pos, end, explicit, little);
            if (!h) throw new DicomError('The file ends inside a sequence.');
            pos += 8;
            if (h.group !== 0xfffe) throw new DicomError('A sequence holds something other than items.');
            if (h.element === 0xe0dd) return pos;
            if (h.element !== 0xe000) throw new DicomError('A sequence holds an unexpected delimiter.');
            if (h.length === UNDEFINED) {
                for (;;) {
                    if (++budget.n > MAX_ELEMENTS) throw new DicomError('The file has more elements than the viewer reads.');
                    const e = readHeader(dv, bytes, pos, end, explicit, little);
                    if (!e) throw new DicomError('The file ends inside a sequence item.');
                    if (e.group === 0xfffe) {
                        if (e.element === 0xe00d) { pos += 8; break; }
                        throw new DicomError('A sequence item holds an unexpected delimiter.');
                    }
                    pos += e.headerLen;
                    if (e.length === UNDEFINED) pos = skipUndefined(dv, bytes, pos, end, e.vr === 'UN' ? false : explicit, little, depth + 1, budget);
                    else { pos += e.length; if (pos > end) throw new DicomError('An element in a sequence runs past the end of the file.'); }
                }
            } else {
                pos += h.length;
                if (pos > end) throw new DicomError('A sequence item runs past the end of the file.');
            }
        }
    }

    const latin1 = (bytes, start, end, max) => {
        let s = '';
        const stop = Math.min(end, start + max);
        for (let i = start; i < stop; i++) { const c = bytes[i]; if (c === 0) break; s += String.fromCharCode(c < 32 && c !== 9 ? 32 : c); }
        return s.replace(/\s+$/, '').replace(/^\s+/, '');
    };

    /** A short text for the value of one element. */
    function describeValue(dv, bytes, vr, start, length, little) {
        if (vr === 'SQ') return '(sequence)';
        if (TEXT_VRS.has(vr)) {
            const s = latin1(bytes, start, start + length, 256);
            return vr === 'PN' ? s.replace(/\^/g, ' ').replace(/=/g, ' / ') : s;
        }
        const widths = { US: 2, SS: 2, UL: 4, SL: 4, FL: 4, FD: 8, AT: 4 };
        const w = widths[vr];
        if (w && length >= w) {
            const out = [];
            for (let i = 0; i < Math.min(8, Math.floor(length / w)); i++) {
                const p = start + i * w;
                if (vr === 'US') out.push(dv.getUint16(p, little));
                else if (vr === 'SS') out.push(dv.getInt16(p, little));
                else if (vr === 'UL') out.push(dv.getUint32(p, little));
                else if (vr === 'SL') out.push(dv.getInt32(p, little));
                else if (vr === 'FL') out.push(Math.round(dv.getFloat32(p, little) * 1e4) / 1e4);
                else if (vr === 'FD') out.push(Math.round(dv.getFloat64(p, little) * 1e6) / 1e6);
                else out.push('(' + hex4(dv.getUint16(p, little)) + ',' + hex4(dv.getUint16(p + 2, little)) + ')');
            }
            return out.join(' \\ ') + (length / w > 8 ? ' ...' : '');
        }
        return '(' + length + ' bytes)';
    }

    /** True when the bytes start like a DICOM file. */
    function looksLikeDicom(bytes) {
        if (!bytes || bytes.length < 16) return false;
        if (bytes.length >= 132 && bytes[128] === 0x44 && bytes[129] === 0x49 && bytes[130] === 0x43 && bytes[131] === 0x4d) return true;
        return bytes[1] === 0 && (bytes[0] === 0x02 || bytes[0] === 0x08) && bytes[2] <= 0x20 && bytes[3] === 0;
    }

    function syntaxKind(uid) {
        if (SYNTAX[uid]) return { name: SYNTAX[uid].name, compressed: null };
        if (uid === '1.2.840.10008.1.2.1.99') return { name: 'Deflated Explicit VR Little Endian', compressed: 'deflate' };
        if (uid === '1.2.840.10008.1.2.5') return { name: 'RLE Lossless', compressed: 'RLE' };
        if (/^1\.2\.840\.10008\.1\.2\.4\.(5\d|6\d|70)$/.test(uid)) return { name: 'JPEG (' + uid + ')', compressed: 'JPEG' };
        if (/^1\.2\.840\.10008\.1\.2\.4\.(8[01])$/.test(uid)) return { name: 'JPEG-LS (' + uid + ')', compressed: 'JPEG-LS' };
        if (/^1\.2\.840\.10008\.1\.2\.4\.(9\d)$/.test(uid)) return { name: 'JPEG 2000 (' + uid + ')', compressed: 'JPEG 2000' };
        return { name: uid || 'unknown', compressed: 'unknown' };
    }

    function intOf(values, key, fallback) {
        const v = values[key];
        if (v === undefined) return fallback;
        const n = parseInt(String(v).split('\\')[0], 10);
        return Number.isFinite(n) ? n : fallback;
    }
    function floatOf(values, key, fallback) {
        const v = values[key];
        if (v === undefined) return fallback;
        const n = parseFloat(String(v).split('\\')[0]);
        return Number.isFinite(n) ? n : fallback;
    }

    /**
     * Parses a DICOM file. Returns { ok:true, tags, syntax, image, pixel, notes, little } or { ok:false, error }.
     * tags: [{ key, group, element, vr, name, value, identifying, length }] for top level elements (sequences are listed, not opened).
     */
    function parseDicom(bytes) {
        try {
            if (!looksLikeDicom(bytes)) return { ok: false, error: 'This is not a DICOM file: the DICM marker is missing.' };
            const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
            const end = bytes.length;
            const notes = [];
            const tags = [];
            const values = {};
            const budget = { n: 0 };
            let pos = bytes.length >= 132 && bytes[128] === 0x44 ? 132 : 0;
            let uid = '';
            if (pos === 0) notes.push('The file has no DICOM preamble. It was read as a raw data set.');
            // File meta group: always explicit VR little endian.
            while (pos + 8 <= end && dv.getUint16(pos, true) === 0x0002) {
                const h = readHeader(dv, bytes, pos, end, true, true);
                if (!h || h.length === UNDEFINED || pos + h.headerLen + h.length > end) throw new DicomError('The file meta information is cut off.');
                const key = keyOf(h.group, h.element);
                const start = pos + h.headerLen;
                const value = describeValue(dv, bytes, h.vr, start, h.length, true);
                if (key === '00020010') uid = latin1(bytes, start, start + h.length, 64);
                if (tags.length < MAX_LISTED) tags.push({ key, group: h.group, element: h.element, vr: h.vr, name: NAMES[key] || '', value, identifying: false, length: h.length });
                pos = start + h.length;
            }
            let explicit;
            let little = true;
            let kind;
            if (uid) {
                kind = syntaxKind(uid);
                const known = SYNTAX[uid];
                explicit = known ? known.explicit : true;
                little = known ? known.little : true;
            } else {
                kind = { name: 'Not stated (guessed)', compressed: null };
                explicit = pos + 6 <= end && bytes[pos + 4] >= 65 && bytes[pos + 4] <= 90 && bytes[pos + 5] >= 65 && bytes[pos + 5] <= 90;
                notes.push('The file does not state its transfer syntax, so ' + (explicit ? 'explicit' : 'implicit') + ' VR little endian was assumed.');
            }
            const syntax = { uid, name: kind.name, compressed: kind.compressed, explicit, little };
            if (kind.compressed === 'deflate') {
                return { ok: true, tags, syntax, image: null, pixel: null, notes: notes.concat(['The data set is deflate compressed and is not decoded, so only the file meta information is shown.']), little };
            }
            let pixel = null;
            while (pos < end) {
                if (++budget.n > MAX_ELEMENTS) throw new DicomError('The file has more elements than the viewer reads.');
                const h = readHeader(dv, bytes, pos, end, explicit, little);
                if (!h) { notes.push('The file ends in the middle of an element.'); break; }
                if (h.group === 0xfffe) throw new DicomError('Items appear outside a sequence, so the data set is damaged.');
                const key = keyOf(h.group, h.element);
                const start = pos + h.headerLen;
                if (key === '7fe00010') {
                    const undefinedLength = h.length === UNDEFINED;
                    const available = end - start;
                    pixel = { offset: start, length: undefinedLength ? null : Math.min(h.length, available), declared: undefinedLength ? null : h.length, encapsulated: undefinedLength, vr: h.vr };
                    if (!undefinedLength && h.length > available) notes.push('The pixel data is shorter than the file says: the file is cut off.');
                    if (tags.length < MAX_LISTED) tags.push({ key, group: h.group, element: h.element, vr: h.vr, name: NAMES[key], value: undefinedLength ? '(compressed fragments)' : '(' + h.length + ' bytes)', identifying: false, length: undefinedLength ? 0 : h.length });
                    break;
                }
                let value;
                let next;
                if (h.length === UNDEFINED) {
                    next = skipUndefined(dv, bytes, start, end, h.vr === 'UN' ? false : explicit, little, 1, budget);
                    value = '(sequence)';
                } else {
                    if (start + h.length > end) { notes.push('An element runs past the end of the file, so reading stopped there.'); break; }
                    next = start + h.length;
                    value = describeValue(dv, bytes, h.vr, start, h.length, little);
                }
                if (h.group === 0x0028) values[key] = value;
                if (tags.length < MAX_LISTED) tags.push({ key, group: h.group, element: h.element, vr: h.vr, name: NAMES[key] || '', value, identifying: IDENTIFYING.has(key), length: h.length === UNDEFINED ? 0 : h.length });
                pos = next;
            }
            if (tags.length >= MAX_LISTED) notes.push('Only the first ' + MAX_LISTED + ' elements are listed.');
            const image = imageInfo(values, pixel, kind.compressed);
            return { ok: true, tags, syntax, image, pixel, notes, little };
        } catch (error) {
            return { ok: false, error: error instanceof DicomError ? error.message : 'The DICOM file could not be read: ' + (error && error.message ? error.message : String(error)) };
        }
    }

    function imageInfo(values, pixel, compressed) {
        if (values['00280010'] === undefined || values['00280011'] === undefined) return null;
        return {
            rows: intOf(values, '00280010', 0),
            columns: intOf(values, '00280011', 0),
            samples: intOf(values, '00280002', 1),
            photometric: String(values['00280004'] || 'MONOCHROME2').trim(),
            planar: intOf(values, '00280006', 0),
            bitsAllocated: intOf(values, '00280100', 0),
            bitsStored: intOf(values, '00280101', 0),
            signed: intOf(values, '00280103', 0) === 1,
            frames: Math.max(1, intOf(values, '00280008', 1)),
            slope: floatOf(values, '00281053', 1) || 1,
            intercept: floatOf(values, '00281052', 0),
            windowCenter: floatOf(values, '00281050', null),
            windowWidth: floatOf(values, '00281051', null),
            compressed: compressed || (pixel && pixel.encapsulated ? 'compressed' : null),
        };
    }

    /**
     * Checks that the picture can be drawn and returns { ok, frameBytes, frames, kind:'mono'|'rgb' } or { ok:false, reason }.
     * The size is validated against the data actually present before anything is allocated.
     */
    function frameLayout(image, pixel) {
        if (!image) return { ok: false, reason: 'The file has no rows and columns, so there is no picture to draw.' };
        if (image.compressed) return { ok: false, reason: 'The pixel data is ' + image.compressed + ' compressed and is not decoded.' };
        if (!pixel || pixel.length === null) return { ok: false, reason: 'The file has no pixel data.' };
        const { rows, columns, samples } = image;
        if (!(rows >= 1 && rows <= 65535 && columns >= 1 && columns <= 65535)) return { ok: false, reason: 'The picture size is outside the supported range.' };
        if (rows * columns > Med.MAX_PIXELS) return { ok: false, reason: 'The picture is larger than the viewer draws (' + Math.round(Med.MAX_PIXELS / 1048576) + ' megapixels).' };
        if (image.bitsAllocated !== 8 && image.bitsAllocated !== 16) return { ok: false, reason: image.bitsAllocated + ' bit pixels are not drawn. The viewer draws 8 and 16 bit data.' };
        if (!(image.bitsStored >= 1 && image.bitsStored <= image.bitsAllocated)) return { ok: false, reason: 'The bits stored value is not valid.' };
        let kind;
        if (samples === 1 && (image.photometric === 'MONOCHROME1' || image.photometric === 'MONOCHROME2')) kind = 'mono';
        else if (samples === 3 && (image.photometric === 'RGB' || image.photometric === 'YBR_FULL')) kind = 'rgb';
        else return { ok: false, reason: 'The photometric interpretation ' + image.photometric + ' with ' + samples + ' sample(s) per pixel is not drawn.' };
        if (kind === 'rgb' && image.bitsAllocated !== 8) return { ok: false, reason: 'Colour pictures are drawn only with 8 bits per sample.' };
        const frameBytes = rows * columns * samples * (image.bitsAllocated / 8);
        const frames = Math.min(image.frames, Math.floor(pixel.length / frameBytes));
        if (frames < 1) return { ok: false, reason: 'The pixel data is shorter than one picture.' };
        return { ok: true, frameBytes, frames, declaredFrames: image.frames, kind };
    }

    /** Modality values of one monochrome frame (stored value times slope plus intercept). */
    function monoValues(bytes, image, pixel, layout, frame, little) {
        const count = image.rows * image.columns;
        const out = new Float32Array(count);
        const base = pixel.offset + frame * layout.frameBytes;
        const bits = image.bitsStored;
        const mask = bits >= 16 ? 0xffff : (1 << bits) - 1;
        const signBit = 1 << (bits - 1);
        const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const wide = image.bitsAllocated === 16;
        for (let i = 0; i < count; i++) {
            let raw = wide ? dv.getUint16(base + i * 2, little) : bytes[base + i];
            raw &= mask;
            if (image.signed && raw & signBit) raw -= mask + 1;
            out[i] = raw * image.slope + image.intercept;
        }
        return out;
    }

    /** RGBA of one colour frame. */
    function rgbaOf(bytes, image, pixel, layout, frame) {
        const count = image.rows * image.columns;
        const out = new Uint8ClampedArray(count * 4);
        const base = pixel.offset + frame * layout.frameBytes;
        const planar = image.planar === 1;
        const ycc = image.photometric === 'YBR_FULL';
        for (let i = 0; i < count; i++) {
            let a; let b; let c;
            if (planar) { a = bytes[base + i]; b = bytes[base + count + i]; c = bytes[base + 2 * count + i]; } else { a = bytes[base + i * 3]; b = bytes[base + i * 3 + 1]; c = bytes[base + i * 3 + 2]; }
            if (ycc) { const r = a + 1.402 * (c - 128); const g = a - 0.344136 * (b - 128) - 0.714136 * (c - 128); const bl = a + 1.772 * (b - 128); a = r; b = g; c = bl; }
            const o = i * 4;
            out[o] = a; out[o + 1] = b; out[o + 2] = c; out[o + 3] = 255;
        }
        return out;
    }

    return { parseDicom, frameLayout, monoValues, rgbaOf, looksLikeDicom, IDENTIFYING, NAMES, MAX_ELEMENTS };
});
