/* Compressed stream headers for gzip, raw deflate (or zlib) and legacy LZMA files. gzip is read fully: header fields, the
 * trailer (CRC-32 and size) and, when the caller supplies the decompressed bytes, a check of both against the content. Raw
 * deflate and raw LZMA are only identified by their first bytes; their content is "not decoded" here and is offered as
 * bytes. Returns the small-format viewer model { title, rows, tables, notes }. No DOM. Loaded as a classic script
 * (window.UVStreamCompressed) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('../misc/miscBytes.js'));
    else root.UVStreamCompressed = factory(root.UVMiscBytes);
})(typeof self !== 'undefined' ? self : this, function (B) {
    'use strict';

    const OS = { 0: 'FAT', 1: 'Amiga', 2: 'VMS', 3: 'Unix', 4: 'VM/CMS', 5: 'Atari TOS', 6: 'HPFS', 7: 'Macintosh', 8: 'Z-System', 9: 'CP/M', 10: 'TOPS-20', 11: 'NTFS', 12: 'QDOS', 13: 'Acorn RISCOS', 255: 'unknown' };
    const XFL = { 2: 'slowest compression', 4: 'fastest compression' };

    let table = null;
    /** CRC-32 (the checksum gzip uses), as an unsigned number. */
    function crc32(bytes) {
        if (!table) {
            table = new Uint32Array(256);
            for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; }
        }
        let crc = 0xffffffff;
        for (let i = 0; i < bytes.length; i++) crc = table[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
        return (crc ^ 0xffffffff) >>> 0;
    }

    /** Zero-terminated Latin-1 text starting at `at`; returns { text, next }. */
    function cString(bytes, at) {
        let end = at;
        while (end < bytes.length && bytes[end] !== 0) end++;
        if (end >= bytes.length) throw new RangeError('truncated');
        return { text: B.clean(B.ascii(bytes, at, end), 255), next: end + 1 };
    }

    /** The gzip header of the first member: fields plus the offset where the compressed data starts. */
    function gzipHeader(bytes) {
        if (bytes.length < 10 || bytes[0] !== 0x1f || bytes[1] !== 0x8b) throw new Error('The file does not start with the gzip signature (1F 8B).');
        if (bytes[2] !== 8) throw new Error('The gzip compression method ' + bytes[2] + ' is not defined (only 8, deflate, is).');
        const flags = bytes[3];
        const dv = B.view(bytes);
        const h = { flags, mtime: dv.getUint32(4, true), xfl: bytes[8], os: bytes[9], name: '', comment: '', extra: 0, headerCrc: null };
        let at = 10;
        if (flags & 4) { if (at + 2 > bytes.length) throw new RangeError('truncated'); h.extra = dv.getUint16(at, true); at += 2 + h.extra; if (at > bytes.length) throw new RangeError('truncated'); }
        if (flags & 8) { const s = cString(bytes, at); h.name = s.text; at = s.next; }
        if (flags & 16) { const s = cString(bytes, at); h.comment = s.text; at = s.next; }
        if (flags & 2) { if (at + 2 > bytes.length) throw new RangeError('truncated'); h.headerCrc = dv.getUint16(at, true); at += 2; }
        h.dataAt = at;
        return h;
    }

    const hex8 = (n) => '0x' + (n >>> 0).toString(16).toUpperCase().padStart(8, '0');

    /** Model for a gzip file. `inflated` is the decompressed bytes, or null with `problem` saying why they are not available. */
    function gzipModel(bytes, inflated, problem) {
        const m = B.model('gzip file');
        const h = gzipHeader(bytes);
        const flagNames = [[1, 'text'], [2, 'header checksum'], [4, 'extra field'], [8, 'file name'], [16, 'comment']].filter(([bit]) => h.flags & bit).map(([, n]) => n);
        m.rows.push(['Size', B.formatBytes(bytes.length)], ['Compression method', 'deflate'], ['Flags', flagNames.length ? flagNames.join(', ') : 'none'],
            ['Modified', h.mtime ? B.isoDate(h.mtime * 1000) || 'seconds ' + h.mtime : 'not recorded'], ['Made on', OS[h.os] || 'code ' + h.os],
            ['Compression level', XFL[h.xfl] || 'not stated']);
        if (h.name) m.rows.push(['Stored file name', h.name]);
        if (h.comment) m.rows.push(['Comment', h.comment]);
        if (h.extra) m.rows.push(['Extra field', h.extra + ' bytes (not decoded)']);
        if (bytes.length >= h.dataAt + 8) {
            const dv = B.view(bytes);
            const crc = dv.getUint32(bytes.length - 8, true);
            const isize = dv.getUint32(bytes.length - 4, true);
            m.rows.push(['Stored CRC-32', hex8(crc)], ['Stored uncompressed size', B.formatBytes(isize) + ' (modulo 4 GiB)']);
            if (inflated) {
                const actual = crc32(inflated);
                m.rows.push(['Uncompressed size found', B.formatBytes(inflated.length)], ['CRC-32 found', hex8(actual)],
                    ['CRC-32 check', actual === crc ? 'matches' : 'does not match'], ['Size check', inflated.length % 4294967296 === isize ? 'matches' : 'does not match']);
                if (actual !== crc || inflated.length % 4294967296 !== isize) m.notes.push('The check values describe the last member of the file. A file made of several gzip members, joined end to end, can mismatch here although it is intact.');
            }
        } else m.notes.push('The file is too short to hold the 8-byte trailer (CRC-32 and size).');
        if (!inflated) m.notes.push(problem || 'The content was not decompressed.');
        else m.notes.push('The decompressed bytes can be viewed as text or hex below. Decompression stops at 100 MB.');
        return m;
    }

    /** Model for a raw deflate or zlib file: what the first bytes say. The stream is not decoded. */
    function deflateModel(bytes) {
        const m = B.model('Deflate stream');
        if (!bytes.length) throw new Error('The file is empty.');
        m.rows.push(['Size', B.formatBytes(bytes.length)]);
        const cmf = bytes[0]; const flg = bytes.length > 1 ? bytes[1] : 0;
        if (bytes.length > 1 && (cmf & 0x0f) === 8 && ((cmf << 8) | flg) % 31 === 0 && cmf >> 4 <= 7) {
            const levels = ['fastest', 'fast', 'default', 'maximum'];
            m.rows.push(['Looks like', 'zlib stream (RFC 1950)'], ['Window size', (1 << ((cmf >> 4) + 8)) + ' bytes'], ['Compression level', levels[flg >> 6]], ['Preset dictionary', flg & 0x20 ? 'yes (needed to decode)' : 'no']);
            if (bytes.length >= 6) m.rows.push(['Stored Adler-32', hex8(B.view(bytes).getUint32(bytes.length - 4, false))]);
        } else {
            const type = (cmf >> 1) & 3;
            m.rows.push(['Looks like', 'raw deflate stream (RFC 1951) with no header'], ['First block is the last', cmf & 1 ? 'yes' : 'no'],
                ['First block type', ['stored (uncompressed)', 'fixed Huffman codes', 'dynamic Huffman codes', 'invalid (reserved)'][type]]);
            if (type === 3) m.notes.push('Block type 3 is reserved, so these bytes are probably not a deflate stream.');
        }
        m.notes.push('The compressed content is not decoded here. The first bytes are available as hex below.');
        return m;
    }

    /** Model for a legacy .lzma file (the LZMA-alone format: 13-byte header, then the stream). */
    function lzmaModel(bytes) {
        const m = B.model('LZMA stream');
        if (!bytes.length) throw new Error('The file is empty.');
        m.rows.push(['Size', B.formatBytes(bytes.length)]);
        if (bytes.length >= 13 && bytes[0] < 225) {
            const dv = B.view(bytes);
            const props = bytes[0];
            const lc = props % 9; const lp = Math.floor(props / 9) % 5; const pb = Math.floor(props / 45);
            const dict = dv.getUint32(1, true);
            const size = dv.getBigUint64(5, true);
            m.rows.push(['Looks like', 'LZMA-alone file (13-byte header)'], ['Literal context bits (lc)', String(lc)], ['Literal position bits (lp)', String(lp)], ['Position bits (pb)', String(pb)],
                ['Dictionary size', B.formatBytes(dict)], ['Uncompressed size', size === 0xffffffffffffffffn ? 'unknown (the stream has an end marker)' : B.formatBytes(Number(size)) + (size > 9007199254740991n ? ' (too large to be plausible)' : '')]);
        } else m.rows.push(['Looks like', 'raw LZMA data or another format: the 13-byte LZMA-alone header is not valid']);
        m.notes.push('The compressed content is not decoded here. The first bytes are available as hex below.');
        return m;
    }

    return { gzipModel, gzipHeader, deflateModel, lzmaModel, crc32 };
});
