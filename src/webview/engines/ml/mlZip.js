/* A small ZIP reader for the machine-learning formats that are zip files (npz, pth, pt, ckpt). It reads the central
 * directory only and gives the first bytes of an entry on request; nothing is extracted to disk and every size is
 * capped. Deflated entries are opened through an `inflate(bytes, maxOut)` function supplied by the caller (the page
 * uses DecompressionStream), so this file stays free of the browser. Classic script (window.UVMlZip) and CommonJS. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./mlBytes.js'));
    else root.UVMlZip = factory(root.UVMlBytes);
})(typeof self !== 'undefined' ? self : this, function (B) {
    'use strict';

    const EOCD = 0x06054b50;
    const EOCD64_LOCATOR = 0x07064b50;
    const EOCD64 = 0x06064b50;
    const CENTRAL = 0x02014b50;
    const LOCAL = 0x04034b50;

    function isZip(bytes) {
        return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 3 || bytes[2] === 5) && (bytes[3] === 4 || bytes[3] === 6);
    }

    function findEocd(bytes) {
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const stop = Math.max(0, bytes.length - 22 - 65535);
        for (let i = bytes.length - 22; i >= stop; i--) {
            if (view.getUint32(i, true) === EOCD) return i;
        }
        throw new B.MlParseError('This is not a complete zip archive: the end-of-archive record is missing.');
    }

    /** Lists the entries of a zip archive from its central directory. */
    function listZip(bytes) {
        const eocd = findEocd(bytes);
        const c = new B.Cursor(bytes, eocd + 4);
        c.skip(2 + 2 + 2);
        let total = c.u16();
        let dirSize = c.u32();
        let dirOffset = c.u32();
        if (eocd >= 20 && new DataView(bytes.buffer, bytes.byteOffset + eocd - 20, 4).getUint32(0, true) === EOCD64_LOCATOR) {
            const loc = new B.Cursor(bytes, eocd - 20 + 8);
            const off64 = loc.u64();
            const z = new B.Cursor(bytes, off64);
            if (z.u32() === EOCD64) {
                z.skip(8 + 2 + 2 + 4 + 4);
                total = z.u64();
                z.skip(8);
                dirSize = z.u64();
                dirOffset = z.u64();
            }
        }
        if (dirOffset + dirSize > bytes.length) throw new B.MlParseError('The zip directory points outside the file.');
        const entries = [];
        const d = new B.Cursor(bytes, dirOffset, dirOffset + dirSize);
        const seen = Math.min(total, B.LIMITS.zipEntries);
        for (let i = 0; i < seen; i++) {
            if (d.remaining() < 46 || d.u32() !== CENTRAL) throw new B.MlParseError('The zip directory is damaged.');
            d.skip(2);
            d.skip(2);
            const flags = d.u16();
            const method = d.u16();
            d.skip(4 + 4);
            let compressed = d.u32();
            let size = d.u32();
            const nameLen = d.u16();
            const extraLen = d.u16();
            const commentLen = d.u16();
            d.skip(2 + 2 + 4);
            let offset = d.u32();
            const name = d.text(nameLen, 300);
            const extra = new B.Cursor(bytes, d.pos, d.pos + extraLen);
            d.skip(extraLen);
            d.skip(commentLen);
            while (extra.remaining() >= 4) {
                const id = extra.u16();
                const len = extra.u16();
                const next = extra.pos + len;
                if (id === 1) {
                    if (size === 0xffffffff) size = extra.u64();
                    if (compressed === 0xffffffff) compressed = extra.u64();
                    if (offset === 0xffffffff) offset = extra.u64();
                }
                extra.pos = next;
            }
            entries.push({ name, method, compressed, size, offset, encrypted: (flags & 1) === 1 });
        }
        return { entries, total, truncated: total > seen };
    }

    /**
     * The first `maxOut` bytes of an entry. A stored entry is sliced; a deflated one goes through `inflate`.
     * Returns null for an encrypted entry or an unsupported method.
     */
    async function readEntry(bytes, entry, maxOut, inflate) {
        if (entry.encrypted) return null;
        const c = new B.Cursor(bytes, entry.offset);
        if (c.u32() !== LOCAL) throw new B.MlParseError('A zip entry header is damaged.');
        c.skip(22);
        const nameLen = c.u16();
        const extraLen = c.u16();
        c.skip(nameLen + extraLen);
        if (entry.method === 0) return c.take(Math.min(entry.size, entry.compressed, maxOut));
        if (entry.method === 8) {
            if (typeof inflate !== 'function') return null;
            return inflate(c.take(Math.min(entry.compressed, Math.max(maxOut, 65536))), maxOut);
        }
        return null;
    }

    return { isZip, listZip, readEntry };
});
