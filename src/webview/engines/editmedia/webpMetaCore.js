/* WebP metadata: shows the EXIF and XMP blocks and returns a copy without them. The picture chunks (VP8, VP8L, ALPH, ANIM and
 * ANMF) and the colour profile are copied byte for byte; only the RIFF size and the feature flags in the VP8X chunk change.
 * Loaded as a classic script (window.UVWebpMeta) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./tagsBytes.js'), require('./exifCore.js'));
    else root.UVWebpMeta = factory(root.UVTagsBytes, root.UVExifCore);
})(typeof self !== 'undefined' ? self : this, function (B, Exif) {
    'use strict';

    const MAX_CHUNKS = 100000;

    function chunks(bytes) {
        if (!(bytes instanceof Uint8Array) || bytes.length < 20 || B.tag4(bytes, 0) !== 'RIFF' || B.tag4(bytes, 8) !== 'WEBP') throw new B.TagError('This is not a WebP file (no RIFF/WEBP header).');
        if (bytes.length > B.MAX_FILE_BYTES) throw new B.TagError('The file is larger than 256 MB, which is the most this editor rewrites.');
        const declared = B.le32(bytes, 4) + 8;
        if (declared > bytes.length) throw new B.TagError('The file is cut off: its header says it is larger than it is.');
        const list = [];
        let pos = 12;
        while (pos + 8 <= declared) {
            if (list.length >= MAX_CHUNKS) throw new B.TagError('The WebP has too many chunks.');
            const size = B.le32(bytes, pos + 4);
            if (pos + 8 + size > declared) throw new B.TagError('A WebP chunk is larger than the file.');
            list.push({ id: B.tag4(bytes, pos), start: pos, dataStart: pos + 8, dataEnd: pos + 8 + size, end: Math.min(pos + 8 + size + (size & 1), declared) });
            pos = Math.min(pos + 8 + size + (size & 1), declared);
        }
        return { list, declared };
    }

    function read(bytes) {
        const { list } = chunks(bytes);
        const out = { chunks: list.map((c) => ({ id: c.id, size: c.dataEnd - c.dataStart })), rows: [], notes: [], hasExif: false, hasXmp: false, xmpPreview: '' };
        const exif = list.find((c) => c.id === 'EXIF');
        const xmp = list.find((c) => c.id === 'XMP ');
        if (exif) {
            out.hasExif = true;
            let data = bytes.subarray(exif.dataStart, exif.dataEnd);
            if (B.tag4(data, 0) === 'Exif') data = data.subarray(6);
            try {
                const model = Exif.parseTiff(data);
                out.rows = Exif.read(wrapForExif(data)).rows;
                out.notes.push(...model.notes);
            } catch (error) {
                if (!(error instanceof B.TagError)) throw error;
                out.notes.push('The EXIF block could not be read: ' + error.message);
            }
        }
        if (xmp) { out.hasXmp = true; out.xmpPreview = B.utf8OrLatin1(bytes.subarray(xmp.dataStart, Math.min(xmp.dataEnd, xmp.dataStart + 4096))); }
        return out;
    }
    /** exifCore.read wants a JPEG, so the TIFF block is wrapped in a minimal one. */
    function wrapForExif(tiff) {
        const body = B.concat([B.ascii('Exif\u0000\u0000'), tiff]);
        return B.concat([Uint8Array.of(0xff, 0xd8, 0xff, 0xe1), B.put16be(body.length + 2), body, Uint8Array.of(0xff, 0xda, 0, 2, 0xff, 0xd9)]);
    }

    /** edits: { removeExif, removeXmp }. Returns a new file. */
    function write(bytes, edits) {
        const { list } = chunks(bytes);
        const e = edits || {};
        const drop = (c) => (e.removeExif && c.id === 'EXIF') || (e.removeXmp && c.id === 'XMP ');
        const parts = [bytes.subarray(0, 12)];
        for (const c of list) {
            if (drop(c)) continue;
            let part = bytes.subarray(c.start, c.end);
            if (c.id === 'VP8X' && c.dataEnd - c.dataStart >= 10) {
                part = part.slice();
                if (e.removeExif) part[8] &= ~0x08;
                if (e.removeXmp) part[8] &= ~0x04;
            }
            parts.push(part);
        }
        const out = B.concat(parts);
        out.set(B.put32le(out.length - 8), 4);
        return out;
    }

    function saveName(name) {
        // eslint-disable-next-line no-control-regex
        const base = String(name || 'picture').replace(/\.[^.]*$/, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '') || 'picture';
        return base.slice(0, 180) + '-clean.webp';
    }

    return { read, write, chunks, saveName };
});
