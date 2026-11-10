/* Pure font container conversion: TrueType or OpenType (sfnt) to WOFF and WOFF back to sfnt. WOFF 1 stores each table
 * zlib compressed (or raw when compression does not help) behind a 44 byte header and a 20 byte directory entry per table.
 * The glyph data is never decoded or changed, only the container. WOFF2 (Brotli) is not offered: no Brotli codec is
 * vendored. TrueType collections (.ttc) are refused.
 *
 * The zlib codec is injected so this file has no dependency: zlib = { deflate(bytes) -> bytes, inflate(bytes, size) -> bytes }
 * (the page passes fflate, tests pass Node's zlib). Every length is range checked before it is used, because the font is
 * hostile input. Classic script (window.UVFontConvertCore) and CommonJS for Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVFontConvertCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MAX_FONT_BYTES = 64 * 1024 * 1024;
    const MAX_TABLES = 128;
    const WOFF_HEADER = 44;
    const WOFF_ENTRY = 20;

    class FontConvertError extends Error {}

    const tag = (view, at) => String.fromCharCode(view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2), view.getUint8(at + 3));
    const pad4 = (n) => (n + 3) & ~3;
    const viewOf = (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

    function writeTag(view, at, text) {
        for (let i = 0; i < 4; i++) view.setUint8(at + i, text.charCodeAt(i));
    }

    /** 'ttf', 'otf', 'woff', 'woff2', 'ttc' or null by the first four bytes. */
    function kindOf(bytes) {
        if (!bytes || bytes.length < 12) return null;
        const view = viewOf(bytes);
        const sig = tag(view, 0);
        if (sig === 'wOFF') return 'woff';
        if (sig === 'wOF2') return 'woff2';
        if (sig === 'ttcf') return 'ttc';
        if (sig === 'OTTO') return 'otf';
        if (sig === 'true' || sig === '\u0000\u0001\u0000\u0000') return 'ttf';
        return null;
    }

    /** The conversions a font extension offers: [{ target, ext, label }]. */
    function targetsFor(ext) {
        const e = String(ext || '').toLowerCase();
        if (e === 'ttf' || e === 'otf') return [{ target: 'woff', ext: 'woff', label: 'WOFF' }];
        if (e === 'woff') return [{ target: 'sfnt', ext: null, label: 'TrueType or OpenType' }];
        return [];
    }

    /** Honest loss notes for a conversion. */
    function lossNotes(from) {
        if (from === 'woff') return ['The WOFF metadata and private data blocks are not kept.', 'Glyphs, tables and hinting are copied unchanged.'];
        return ['Glyphs, tables and hinting are copied unchanged; the tables are compressed.', 'The result is a WOFF 1 file (not WOFF2).'];
    }

    /** sfnt (ttf or otf) bytes to a WOFF 1 file. */
    function sfntToWoff(bytes, zlib) {
        if (!bytes || bytes.length > MAX_FONT_BYTES) throw new FontConvertError('The font is larger than the 64 MB limit.');
        const kind = kindOf(bytes);
        if (kind === 'ttc') throw new FontConvertError('Font collections (.ttc) cannot be converted. Extract one font first.');
        if (kind !== 'ttf' && kind !== 'otf') throw new FontConvertError('This is not a TrueType or OpenType font.');
        const view = viewOf(bytes);
        const count = view.getUint16(4);
        if (count === 0 || count > MAX_TABLES) throw new FontConvertError('The font has an invalid table count.');
        if (12 + count * 16 > bytes.length) throw new FontConvertError('The font table directory is cut off.');
        const tables = [];
        let previous = '';
        for (let i = 0; i < count; i++) {
            const at = 12 + i * 16;
            const name = tag(view, at);
            if (name <= previous && i > 0) throw new FontConvertError('The font table directory is not sorted.');
            previous = name;
            const offset = view.getUint32(at + 8);
            const length = view.getUint32(at + 12);
            if (offset > bytes.length || length > bytes.length - offset) throw new FontConvertError(`The ${name.trim()} table lies outside the file (the font is cut off or damaged).`);
            const raw = bytes.subarray(offset, offset + length);
            const packed = zlib.deflate(raw);
            const compressed = packed.length < raw.length;
            tables.push({ name, checksum: view.getUint32(at + 4), length, data: compressed ? packed : raw });
        }
        let total = WOFF_HEADER + count * WOFF_ENTRY;
        let sfntSize = 12 + count * 16;
        for (const t of tables) { total += pad4(t.data.length); sfntSize += pad4(t.length); }
        const out = new Uint8Array(total);
        const w = viewOf(out);
        writeTag(w, 0, 'wOFF');
        w.setUint32(4, view.getUint32(0));
        w.setUint32(8, total);
        w.setUint16(12, count);
        w.setUint32(16, sfntSize);
        let offset = WOFF_HEADER + count * WOFF_ENTRY;
        tables.forEach((t, i) => {
            const at = WOFF_HEADER + i * WOFF_ENTRY;
            writeTag(w, at, t.name);
            w.setUint32(at + 4, offset);
            w.setUint32(at + 8, t.data.length);
            w.setUint32(at + 12, t.length);
            w.setUint32(at + 16, t.checksum);
            out.set(t.data, offset);
            offset += pad4(t.data.length);
        });
        return out;
    }

    /** A WOFF 1 file to sfnt bytes. Returns { bytes, ext } where ext is 'otf' for CFF outlines and 'ttf' otherwise. */
    function woffToSfnt(bytes, zlib) {
        if (!bytes || bytes.length > MAX_FONT_BYTES) throw new FontConvertError('The font is larger than the 64 MB limit.');
        const kind = kindOf(bytes);
        if (kind === 'woff2') throw new FontConvertError('WOFF2 fonts cannot be converted here: no Brotli decoder is available.');
        if (kind !== 'woff') throw new FontConvertError('This is not a WOFF font.');
        if (bytes.length < WOFF_HEADER) throw new FontConvertError('The WOFF header is cut off.');
        const view = viewOf(bytes);
        const flavor = view.getUint32(4);
        const declared = view.getUint32(8);
        const count = view.getUint16(12);
        const sfntSize = view.getUint32(16);
        if (declared !== bytes.length) throw new FontConvertError('The WOFF length field does not match the file size (the file is cut off or damaged).');
        if (count === 0 || count > MAX_TABLES) throw new FontConvertError('The font has an invalid table count.');
        if (WOFF_HEADER + count * WOFF_ENTRY > bytes.length) throw new FontConvertError('The WOFF table directory is cut off.');
        if (sfntSize > MAX_FONT_BYTES) throw new FontConvertError('The unpacked font would be larger than the 64 MB limit.');
        const entries = [];
        let budget = 0;
        for (let i = 0; i < count; i++) {
            const at = WOFF_HEADER + i * WOFF_ENTRY;
            const entry = { name: tag(view, at), offset: view.getUint32(at + 4), comp: view.getUint32(at + 8), orig: view.getUint32(at + 12), checksum: view.getUint32(at + 16) };
            if (entry.offset > bytes.length || entry.comp > bytes.length - entry.offset) throw new FontConvertError(`The ${entry.name.trim()} table lies outside the file (the font is cut off or damaged).`);
            if (entry.comp > entry.orig) throw new FontConvertError(`The ${entry.name.trim()} table claims to be larger packed than unpacked.`);
            budget += pad4(entry.orig);
            if (budget > MAX_FONT_BYTES) throw new FontConvertError('The unpacked font would be larger than the 64 MB limit.');
            entries.push(entry);
        }
        entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
        const size = 12 + count * 16 + budget;
        const out = new Uint8Array(size);
        const w = viewOf(out);
        w.setUint32(0, flavor);
        w.setUint16(4, count);
        let entrySelector = 0;
        while ((2 << entrySelector) <= count) entrySelector++;
        const searchRange = (1 << entrySelector) * 16;
        w.setUint16(6, searchRange);
        w.setUint16(8, entrySelector);
        w.setUint16(10, count * 16 - searchRange);
        let offset = 12 + count * 16;
        entries.forEach((e, i) => {
            const raw = bytes.subarray(e.offset, e.offset + e.comp);
            let data = raw;
            if (e.comp < e.orig) {
                try { data = zlib.inflate(raw, e.orig); } catch {
                    throw new FontConvertError(`The ${e.name.trim()} table could not be unpacked (damaged data).`);
                }
                if (data.length !== e.orig) throw new FontConvertError(`The ${e.name.trim()} table unpacked to the wrong size.`);
            }
            const at = 12 + i * 16;
            writeTag(w, at, e.name);
            w.setUint32(at + 4, e.checksum);
            w.setUint32(at + 8, offset);
            w.setUint32(at + 12, e.orig);
            out.set(data, offset);
            offset += pad4(e.orig);
        });
        return { bytes: out, ext: flavor === 0x4f54544f ? 'otf' : 'ttf' };
    }

    return { MAX_FONT_BYTES, FontConvertError, kindOf, targetsFor, lossNotes, sfntToWoff, woffToSfnt };
});
