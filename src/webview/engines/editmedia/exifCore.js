/* JPEG metadata: lists every EXIF tag (camera, exposure, GPS, thumbnail), edits text tags, removes the GPS block or all
 * metadata (EXIF, XMP, IPTC and comments), and returns a new file. The picture itself is never re-encoded: every byte from the
 * start of the scan (the SOS marker) to the end of the file is copied unchanged. When EXIF is rewritten the camera MakerNote is
 * dropped, because its offsets cannot be moved safely; the result says so.
 * Loaded as a classic script (window.UVExifCore) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./tagsBytes.js'));
    else root.UVExifCore = factory(root.UVTagsBytes);
})(typeof self !== 'undefined' ? self : this, function (B) {
    'use strict';

    const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 };
    const MAX_VALUE = 4 * 1024 * 1024;
    const MAX_ENTRIES = 2000;
    const MAX_SEGMENTS = 4000;
    const EXIF_ID = 'Exif\u0000\u0000';
    const XMP_ID = 'http://ns.adobe.com/xap/1.0/\u0000';

    const NAMES = {
        ifd0: { 0x0100: 'ImageWidth', 0x0101: 'ImageLength', 0x0102: 'BitsPerSample', 0x0103: 'Compression', 0x0106: 'PhotometricInterpretation', 0x010e: 'ImageDescription', 0x010f: 'Make', 0x0110: 'Model', 0x0112: 'Orientation', 0x0115: 'SamplesPerPixel', 0x011a: 'XResolution', 0x011b: 'YResolution', 0x011c: 'PlanarConfiguration', 0x0128: 'ResolutionUnit', 0x0131: 'Software', 0x0132: 'DateTime', 0x013b: 'Artist', 0x0213: 'YCbCrPositioning', 0x8298: 'Copyright' },
        exif: { 0x829a: 'ExposureTime', 0x829d: 'FNumber', 0x8822: 'ExposureProgram', 0x8827: 'ISO', 0x9000: 'ExifVersion', 0x9003: 'DateTimeOriginal', 0x9004: 'DateTimeDigitized', 0x9010: 'OffsetTime', 0x9201: 'ShutterSpeedValue', 0x9202: 'ApertureValue', 0x9204: 'ExposureBiasValue', 0x9207: 'MeteringMode', 0x9209: 'Flash', 0x920a: 'FocalLength', 0x927c: 'MakerNote', 0x9286: 'UserComment', 0xa001: 'ColorSpace', 0xa002: 'PixelXDimension', 0xa003: 'PixelYDimension', 0xa402: 'ExposureMode', 0xa403: 'WhiteBalance', 0xa405: 'FocalLengthIn35mmFilm', 0xa406: 'SceneCaptureType', 0xa430: 'CameraOwnerName', 0xa431: 'BodySerialNumber', 0xa433: 'LensMake', 0xa434: 'LensModel' },
        gps: { 0: 'GPSVersionID', 1: 'GPSLatitudeRef', 2: 'GPSLatitude', 3: 'GPSLongitudeRef', 4: 'GPSLongitude', 5: 'GPSAltitudeRef', 6: 'GPSAltitude', 7: 'GPSTimeStamp', 12: 'GPSSpeedRef', 13: 'GPSSpeed', 16: 'GPSImgDirectionRef', 17: 'GPSImgDirection', 29: 'GPSDateStamp' },
        interop: { 1: 'InteroperabilityIndex', 2: 'InteroperabilityVersion' },
        ifd1: { 0x0103: 'Compression', 0x011a: 'XResolution', 0x011b: 'YResolution', 0x0128: 'ResolutionUnit' },
    };
    const IFD_LABEL = { ifd0: 'Main', exif: 'Exif', gps: 'GPS', interop: 'Interoperability', ifd1: 'Thumbnail' };
    /** Tags a person may change: name -> where it lives and how it is checked. */
    const EDITABLE = {
        ImageDescription: { ifd: 'ifd0', tag: 0x010e, kind: 'text' }, Make: { ifd: 'ifd0', tag: 0x010f, kind: 'text' }, Model: { ifd: 'ifd0', tag: 0x0110, kind: 'text' },
        Software: { ifd: 'ifd0', tag: 0x0131, kind: 'text' }, Artist: { ifd: 'ifd0', tag: 0x013b, kind: 'text' }, Copyright: { ifd: 'ifd0', tag: 0x8298, kind: 'text' },
        DateTime: { ifd: 'ifd0', tag: 0x0132, kind: 'date' }, DateTimeOriginal: { ifd: 'exif', tag: 0x9003, kind: 'date' }, DateTimeDigitized: { ifd: 'exif', tag: 0x9004, kind: 'date' },
        UserComment: { ifd: 'exif', tag: 0x9286, kind: 'comment' },
    };

    // ---- TIFF structure ------------------------------------------------------------------------
    function parseTiff(buf) {
        if (buf.length < 8) throw new B.TagError('The EXIF block is too short.');
        const order = B.latin1(buf.subarray(0, 2));
        if (order !== 'II' && order !== 'MM') throw new B.TagError('The EXIF block has no byte order mark.');
        const little = order === 'II';
        const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
        const u16 = (o) => dv.getUint16(o, little);
        const u32 = (o) => dv.getUint32(o, little);
        if (u16(2) !== 42) throw new B.TagError('The EXIF block has a wrong TIFF marker.');
        const notes = [];
        const seen = new Set();
        function readIfd(off, name) {
            if (off < 8 || off + 2 > buf.length) { notes.push('The ' + name + ' list points outside the EXIF block and was skipped.'); return null; }
            if (seen.has(off)) { notes.push('The ' + name + ' list points back to an earlier list and was skipped.'); return null; }
            seen.add(off);
            const count = u16(off);
            if (count > MAX_ENTRIES || off + 2 + count * 12 + 4 > buf.length) { notes.push('The ' + name + ' list is cut off or too long and was skipped.'); return null; }
            const entries = [];
            for (let i = 0; i < count; i++) {
                const p = off + 2 + i * 12;
                const tag = u16(p);
                const type = u16(p + 2);
                const n = u32(p + 4);
                const size = (TYPE_SIZE[type] || 1) * n;
                if (size > MAX_VALUE) { notes.push('Tag ' + tag + ' in the ' + name + ' list is larger than 4 MB and was skipped.'); continue; }
                const at = size <= 4 ? p + 8 : u32(p + 8);
                if (at + size > buf.length) { notes.push('Tag ' + tag + ' in the ' + name + ' list points outside the EXIF block and was skipped.'); continue; }
                entries.push({ tag, type, count: n, raw: buf.slice(at, at + size) });
            }
            return { entries, next: u32(off + 2 + count * 12) };
        }
        const pointer = (entries, tag) => {
            const i = entries.findIndex((e) => e.tag === tag && e.type === 4 && e.raw.length === 4);
            if (i < 0) return 0;
            const value = new DataView(entries[i].raw.buffer, entries[i].raw.byteOffset, 4).getUint32(0, little);
            entries.splice(i, 1);
            return value;
        };
        const first = readIfd(u32(4), 'main');
        const model = { little, ifd0: first ? first.entries : [], exif: null, gps: null, interop: null, ifd1: null, thumb: null, notes };
        const exifPtr = pointer(model.ifd0, 0x8769);
        const gpsPtr = pointer(model.ifd0, 0x8825);
        if (exifPtr) { const r = readIfd(exifPtr, 'Exif'); if (r) { model.exif = r.entries; const ip = pointer(model.exif, 0xa005); if (ip) { const q = readIfd(ip, 'interoperability'); if (q) model.interop = q.entries; } } }
        if (gpsPtr) { const r = readIfd(gpsPtr, 'GPS'); if (r) model.gps = r.entries; }
        if (first && first.next) {
            const r = readIfd(first.next, 'thumbnail');
            if (r) {
                model.ifd1 = r.entries;
                const off = pointer(model.ifd1, 0x0201);
                const len = pointer(model.ifd1, 0x0202);
                if (off && len && off + len <= buf.length) model.thumb = buf.slice(off, off + len);
                else if (off || len) notes.push('The thumbnail picture is cut off and was dropped.');
            }
        }
        return model;
    }

    const dataSize = (e) => (e.raw.length > 4 ? e.raw.length + (e.raw.length & 1) : 0);
    const ifdSize = (entries) => 2 + entries.length * 12 + 4 + entries.reduce((n, e) => n + dataSize(e), 0);
    const pointerEntry = (tag) => ({ tag, type: 4, count: 1, raw: new Uint8Array(4) });

    function serializeTiff(model) {
        const little = model.little;
        const slots = [];
        const ifd0 = model.ifd0.slice();
        const exif = model.exif ? model.exif.slice() : null;
        const interop = model.interop && exif ? model.interop.slice() : null;
        const gps = model.gps && model.gps.length ? model.gps.slice() : null;
        const ifd1 = model.ifd1 || model.thumb ? (model.ifd1 || []).slice() : null;
        if (exif && interop) exif.push(pointerEntry(0xa005));
        if (exif) ifd0.push(pointerEntry(0x8769));
        if (gps) ifd0.push(pointerEntry(0x8825));
        if (ifd1 && model.thumb) ifd1.push({ tag: 0x0201, type: 4, count: 1, raw: new Uint8Array(4) }, { tag: 0x0202, type: 4, count: 1, raw: new Uint8Array(4) });
        slots.push({ name: 'ifd0', entries: ifd0 });
        if (exif) slots.push({ name: 'exif', entries: exif });
        if (interop) slots.push({ name: 'interop', entries: interop });
        if (gps) slots.push({ name: 'gps', entries: gps });
        if (ifd1) slots.push({ name: 'ifd1', entries: ifd1 });
        let off = 8;
        for (const s of slots) { s.entries.sort((a, b) => a.tag - b.tag); s.offset = off; off += ifdSize(s.entries); }
        const thumbAt = off;
        if (model.thumb) off += model.thumb.length + (model.thumb.length & 1);
        const at = (name) => (slots.find((s) => s.name === name) || {}).offset || 0;
        const out = new Uint8Array(off);
        const dv = new DataView(out.buffer);
        out.set(B.ascii(little ? 'II' : 'MM'), 0);
        dv.setUint16(2, 42, little);
        dv.setUint32(4, 8, little);
        const setPointer = (entries, tag, value) => { const e = entries.find((x) => x.tag === tag); new DataView(e.raw.buffer).setUint32(0, value, little); };
        if (exif) setPointer(ifd0, 0x8769, at('exif'));
        if (gps) setPointer(ifd0, 0x8825, at('gps'));
        if (exif && interop) setPointer(exif, 0xa005, at('interop'));
        if (ifd1 && model.thumb) { setPointer(ifd1, 0x0201, thumbAt); setPointer(ifd1, 0x0202, model.thumb.length); }
        for (const s of slots) {
            dv.setUint16(s.offset, s.entries.length, little);
            let cursor = s.offset + 2 + s.entries.length * 12 + 4;
            s.entries.forEach((e, i) => {
                const p = s.offset + 2 + i * 12;
                dv.setUint16(p, e.tag, little);
                dv.setUint16(p + 2, e.type, little);
                dv.setUint32(p + 4, e.count, little);
                if (e.raw.length <= 4) out.set(e.raw, p + 8);
                else { dv.setUint32(p + 8, cursor, little); out.set(e.raw, cursor); cursor += e.raw.length + (e.raw.length & 1); }
            });
            dv.setUint32(s.offset + 2 + s.entries.length * 12, s.name === 'ifd0' && ifd1 ? at('ifd1') : 0, little);
        }
        if (model.thumb) out.set(model.thumb, thumbAt);
        return out;
    }

    // ---- showing values ------------------------------------------------------------------------
    function formatValue(e, little) {
        const dv = new DataView(e.raw.buffer, e.raw.byteOffset, e.raw.byteLength);
        const size = TYPE_SIZE[e.type] || 1;
        const n = Math.min(Math.floor(e.raw.length / size), 24);
        const more = Math.floor(e.raw.length / size) > n ? ' ...' : '';
        const items = [];
        for (let i = 0; i < n; i++) {
            const o = i * size;
            switch (e.type) {
            case 3: items.push(String(dv.getUint16(o, little))); break;
            case 4: items.push(String(dv.getUint32(o, little))); break;
            case 8: items.push(String(dv.getInt16(o, little))); break;
            case 9: items.push(String(dv.getInt32(o, little))); break;
            case 5: case 10: {
                const num = e.type === 5 ? dv.getUint32(o, little) : dv.getInt32(o, little);
                const den = e.type === 5 ? dv.getUint32(o + 4, little) : dv.getInt32(o + 4, little);
                items.push(den === 0 ? num + '/0' : num + '/' + den + (den === 1 ? '' : ' (' + Number((num / den).toFixed(4)) + ')'));
                break;
            }
            case 11: items.push(String(Number(dv.getFloat32(o, little).toFixed(5)))); break;
            case 12: items.push(String(Number(dv.getFloat64(o, little).toFixed(6)))); break;
            case 6: items.push(String(dv.getInt8(o))); break;
            case 1: items.push(String(e.raw[o])); break;
            default: break;
            }
        }
        // eslint-disable-next-line no-control-regex
        if (e.type === 2) return B.stripNul(B.utf8OrLatin1(e.raw)).replace(/[\u0000-\u0008\u000b-\u001f]/g, '');
        if (e.type === 7) {
            if (e.tag === 0x9000 || e.tag === 0xa000) return B.latin1(e.raw);
            if (e.tag === 0x9286 && e.raw.length >= 8) return decodeComment(e.raw, little);
            if (e.raw.length > 32) return '(' + e.raw.length + ' bytes, not decoded)';
            return Array.from(e.raw, (b) => b.toString(16).padStart(2, '0')).join(' ');
        }
        return items.join(', ') + more;
    }
    function decodeComment(raw, little) {
        const code = B.latin1(raw.subarray(0, 8));
        const body = raw.subarray(8);
        if (code.startsWith('ASCII')) return B.stripNul(B.latin1(body));
        if (code.startsWith('UNICODE')) return B.stripNul(B.utf16(body, little));
        if (code.startsWith('JIS')) return '(JIS text, not decoded)';
        return B.stripNul(B.utf8OrLatin1(body));
    }

    // ---- JPEG segments -------------------------------------------------------------------------
    function segments(bytes) {
        if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new B.TagError('This is not a JPEG file (no start-of-image marker).');
        const segs = [];
        let pos = 2;
        let scanStart = bytes.length;
        while (pos + 2 <= bytes.length) {
            if (bytes[pos] !== 0xff) throw new B.TagError('The JPEG is damaged: a marker was expected at byte ' + pos + '.');
            while (pos + 1 < bytes.length && bytes[pos + 1] === 0xff) pos++;
            const marker = bytes[pos + 1];
            if (marker === 0xda || marker === 0xd9) { scanStart = pos; break; }
            if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { segs.push({ marker, start: pos, end: pos + 2, dataStart: pos + 2 }); pos += 2; continue; }
            B.need(bytes, pos, 4, 'A JPEG segment header');
            const length = B.be16(bytes, pos + 2);
            if (length < 2) throw new B.TagError('A JPEG segment has an impossible length.');
            B.need(bytes, pos, 2 + length, 'A JPEG segment');
            if (segs.length >= MAX_SEGMENTS) throw new B.TagError('The JPEG has too many segments.');
            segs.push({ marker, start: pos, end: pos + 2 + length, dataStart: pos + 4 });
            pos += 2 + length;
        }
        if (scanStart === bytes.length && pos + 2 > bytes.length && segs.length === 0) throw new B.TagError('The JPEG has no image data.');
        return { segs, scanStart };
    }
    const hasId = (bytes, seg, id) => seg.end - seg.dataStart >= id.length && B.latin1(bytes.subarray(seg.dataStart, seg.dataStart + id.length)) === id;
    const isExif = (bytes, seg) => seg.marker === 0xe1 && hasId(bytes, seg, EXIF_ID);
    const isXmp = (bytes, seg) => seg.marker === 0xe1 && hasId(bytes, seg, XMP_ID);
    const isIptc = (bytes, seg) => seg.marker === 0xed && hasId(bytes, seg, 'Photoshop 3.0\u0000');
    const isComment = (seg) => seg.marker === 0xfe;

    function tagRows(model) {
        const rows = [];
        const add = (key, entries) => {
            if (!entries) return;
            for (const e of entries) {
                const name = NAMES[key][e.tag] || 'Tag 0x' + e.tag.toString(16).padStart(4, '0');
                const editable = Object.keys(EDITABLE).find((k) => EDITABLE[k].ifd === key && EDITABLE[k].tag === e.tag) || '';
                rows.push({ group: IFD_LABEL[key], name, tag: e.tag, value: formatValue(e, model.little), editable });
            }
        };
        add('ifd0', model.ifd0); add('exif', model.exif); add('interop', model.interop); add('gps', model.gps); add('ifd1', model.ifd1);
        return rows;
    }

    /** Everything a person can see about the file's metadata. */
    function read(bytes) {
        if (!(bytes instanceof Uint8Array) || bytes.length > B.MAX_FILE_BYTES) throw new B.TagError('The file is larger than 256 MB, which is the most this editor rewrites.');
        const { segs } = segments(bytes);
        const out = { rows: [], notes: [], hasExif: false, hasGps: false, hasXmp: false, xmpHasGps: false, hasIptc: false, comments: [], thumbnailBytes: 0, editable: Object.keys(EDITABLE) };
        const exif = segs.find((s) => isExif(bytes, s));
        if (exif) {
            out.hasExif = true;
            try {
                const model = parseTiff(bytes.subarray(exif.dataStart + 6, exif.end));
                out.rows = tagRows(model);
                out.notes.push(...model.notes);
                out.hasGps = Boolean(model.gps && model.gps.length);
                out.thumbnailBytes = model.thumb ? model.thumb.length : 0;
                out.hasMakerNote = Boolean(model.exif && model.exif.some((e) => e.tag === 0x927c));
            } catch (error) {
                if (!(error instanceof B.TagError)) throw error;
                out.notes.push('The EXIF block could not be read: ' + error.message);
            }
        }
        const xmp = segs.find((s) => isXmp(bytes, s));
        if (xmp) { out.hasXmp = true; out.xmpHasGps = B.latin1(bytes.subarray(xmp.dataStart, xmp.end)).indexOf('exif:GPS') >= 0; }
        out.hasIptc = segs.some((s) => isIptc(bytes, s));
        out.comments = segs.filter(isComment).slice(0, 8).map((s) => B.utf8OrLatin1(bytes.subarray(s.dataStart, s.end)).slice(0, 500));
        return out;
    }

    function cleanValue(name, spec, value) {
        const text = String(value === undefined || value === null ? '' : value);
        if (text.length > 4096) throw new B.TagError(name + ' is too long (the limit is 4096 characters).');
        if (spec.kind === 'date') {
            if (text !== '' && !/^\d{4}:(0[1-9]|1[0-2]):(0[1-9]|[12]\d|3[01]) ([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(text)) throw new B.TagError(name + ' must look like 2024:05:17 14:30:00, or be empty.');
        } else if (spec.kind === 'text' && !/^[\n\t -~]*$/.test(text)) {
            throw new B.TagError(name + ' can only hold plain English letters, digits and punctuation. EXIF text tags do not store other characters.');
        }
        return text;
    }
    function entryFor(spec, text, little) {
        if (spec.kind === 'comment') {
            const ascii = /^[ -~\n\t]*$/.test(text);
            const raw = ascii ? B.concat([B.ascii('ASCII\u0000\u0000\u0000'), B.ascii(text)]) : B.concat([B.ascii('UNICODE\u0000'), B.utf16Bytes(text, little)]);
            return { tag: spec.tag, type: 7, count: raw.length, raw };
        }
        const raw = B.concat([B.ascii(text), Uint8Array.of(0)]);
        return { tag: spec.tag, type: 2, count: raw.length, raw };
    }

    /**
     * Applies edits and returns { bytes, notes }. edits: { set: { Artist: 'text', ... } (empty text removes the tag),
     * removeGps: boolean, removeAll: boolean }.
     */
    function write(bytes, edits) {
        const { segs, scanStart } = segments(bytes);
        if (bytes.length > B.MAX_FILE_BYTES) throw new B.TagError('The file is larger than 256 MB, which is the most this editor rewrites.');
        const e = edits || {};
        const notes = [];
        const parts = [bytes.subarray(0, 2)];
        const exifSeg = segs.find((s) => isExif(bytes, s));
        let replacement = null;
        let dropXmp = false;
        const setKeys = Object.keys(e.set || {});
        if (!e.removeAll && (setKeys.length || e.removeGps)) {
            let model;
            if (exifSeg) {
                try { model = parseTiff(bytes.subarray(exifSeg.dataStart + 6, exifSeg.end)); } catch (error) {
                    if (error instanceof B.TagError) throw new B.TagError('The EXIF block is damaged (' + error.message + '), so it cannot be edited. Remove all metadata instead.');
                    throw error;
                }
                if (model.notes.length) throw new B.TagError('The EXIF block is damaged (' + model.notes[0] + '), so it cannot be rewritten without losing data. Remove all metadata instead.');
            } else model = { little: false, ifd0: [], exif: null, gps: null, interop: null, ifd1: null, thumb: null, notes: [] };
            for (const key of setKeys) {
                const spec = EDITABLE[key];
                if (!spec) throw new B.TagError('"' + key + '" is not a tag this editor changes.');
                const text = cleanValue(key, spec, e.set[key]);
                if (spec.ifd === 'exif' && !model.exif) model.exif = [];
                const list = model[spec.ifd];
                const at = list.findIndex((x) => x.tag === spec.tag);
                if (at >= 0) list.splice(at, 1);
                if (text !== '') list.push(entryFor(spec, text, model.little));
            }
            if (e.removeGps && model.gps) {
                model.gps = null;
                notes.push('The GPS block was removed.');
            }
            if (model.exif) {
                const mn = model.exif.findIndex((x) => x.tag === 0x927c);
                if (mn >= 0) { model.exif.splice(mn, 1); notes.push('The camera MakerNote was dropped because its internal offsets cannot be moved.'); }
            }
            const tiff = serializeTiff(model);
            const body = B.concat([B.ascii(EXIF_ID), tiff]);
            if (body.length + 2 > 0xffff) throw new B.TagError('The EXIF block would be larger than a JPEG segment can hold (64 KB). Shorten the text.');
            replacement = B.concat([Uint8Array.of(0xff, 0xe1), B.put16be(body.length + 2), body]);
            if (e.removeGps) {
                const xmp = segs.find((s) => isXmp(bytes, s));
                if (xmp && B.latin1(bytes.subarray(xmp.dataStart, xmp.end)).indexOf('exif:GPS') >= 0) { dropXmp = true; notes.push('The XMP block also held GPS data, so it was removed too.'); }
            }
        }
        let inserted = false;
        const insertNew = () => { if (replacement && !inserted) { parts.push(replacement); inserted = true; } };
        for (const seg of segs) {
            const raw = bytes.subarray(seg.start, seg.end);
            if (e.removeAll && (isExif(bytes, seg) || isXmp(bytes, seg) || isIptc(bytes, seg) || isComment(seg))) continue;
            if (isExif(bytes, seg)) { if (replacement && !inserted) { parts.push(replacement); inserted = true; } else if (!replacement) parts.push(raw); continue; }
            if (isXmp(bytes, seg) && dropXmp) continue;
            if (!exifSeg && replacement && !inserted && seg.marker !== 0xe0) insertNew();
            parts.push(raw);
        }
        insertNew();
        if (e.removeAll) notes.push('EXIF, XMP, IPTC and comments were removed. The colour profile, if any, was kept so the colours do not change.');
        parts.push(bytes.subarray(scanStart));
        return { bytes: B.concat(parts), notes, scanStart };
    }

    function saveName(name, ext) {
        // eslint-disable-next-line no-control-regex
        const base = String(name || 'picture').replace(/\.[^.]*$/, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '') || 'picture';
        return base.slice(0, 180) + '-clean.' + ext;
    }

    return { read, write, parseTiff, serializeTiff, segments, formatValue, saveName, EDITABLE, NAMES };
});
