/* Reads the central directory of a .docx (zip) and replaces one part without touching any other byte.
 * Every other entry is copied as it is in the original file: same compressed bytes, order, timestamps, extra
 * fields and comments. Only the replaced part gets a new local header, and the central directory and end record
 * get the new offsets. JSZip is used for one thing only: compressing the single new part.
 * Loaded as a classic script (window.UVDocxZip) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVDocxZip = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** Same budgets the other zip based viewers use. */
    const LIMITS = { entries: 5000, xmlPart: 50 * 1024 * 1024, input: 200 * 1024 * 1024 };

    const SIG_EOCD = 0x06054b50;
    const SIG_CENTRAL = 0x02014b50;
    const SIG_LOCAL = 0x04034b50;

    class DocxZipError extends Error {}

    const fail = (message) => { throw new DocxZipError(message); };

    /**
     * Parses the central directory. Zip64, split archives and encrypted entries are refused: they cannot be
     * rewritten safely here, and the viewer then opens the file read-only.
     * @param {Uint8Array} bytes
     * @returns {{entries: Array<object>, cdOffset: number, cdSize: number, eocd: number}}
     */
    function readDirectory(bytes) {
        if (bytes.length > LIMITS.input) fail('The file is too large to edit.');
        if (bytes.length < 22) fail('Not a zip file.');
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        let eocd = -1;
        for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
            if (view.getUint32(i, true) === SIG_EOCD) { eocd = i; break; }
        }
        if (eocd < 0) fail('Zip end record not found.');
        const disk = view.getUint16(eocd + 4, true);
        const cdDisk = view.getUint16(eocd + 6, true);
        const total = view.getUint16(eocd + 10, true);
        const cdSize = view.getUint32(eocd + 12, true);
        const cdOffset = view.getUint32(eocd + 16, true);
        if (disk !== 0 || cdDisk !== 0) fail('Split zip files are not supported.');
        if (total === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) fail('Zip64 files are not supported.');
        if (total > LIMITS.entries) fail('The file has too many entries.');
        if (cdOffset + cdSize > eocd) fail('The zip directory is damaged.');

        const entries = [];
        let pos = cdOffset;
        for (let n = 0; n < total; n++) {
            if (pos + 46 > bytes.length || view.getUint32(pos, true) !== SIG_CENTRAL) fail('The zip directory is damaged.');
            const nameLen = view.getUint16(pos + 28, true);
            const extraLen = view.getUint16(pos + 30, true);
            const commentLen = view.getUint16(pos + 32, true);
            const len = 46 + nameLen + extraLen + commentLen;
            if (pos + len > cdOffset + cdSize) fail('The zip directory is damaged.');
            const entry = {
                cdStart: pos, cdLen: len, nameLen,
                flags: view.getUint16(pos + 8, true), method: view.getUint16(pos + 10, true),
                crc: view.getUint32(pos + 16, true), csize: view.getUint32(pos + 20, true), usize: view.getUint32(pos + 24, true),
                lho: view.getUint32(pos + 42, true),
                name: new TextDecoder('utf-8').decode(bytes.subarray(pos + 46, pos + 46 + nameLen)),
            };
            if (entry.csize === 0xffffffff || entry.usize === 0xffffffff || entry.lho === 0xffffffff) fail('Zip64 entries are not supported.');
            entries.push(entry);
            pos += len;
        }
        if (pos !== cdOffset + cdSize) fail('The zip directory is damaged.');
        return { entries, cdOffset, cdSize, eocd };
    }

    /** The directory entry named `name`, or null. A name that appears twice is refused. */
    function findEntry(directory, name) {
        const found = directory.entries.filter((e) => e.name === name);
        if (found.length > 1) fail('The file has two entries named ' + name + '.');
        return found[0] || null;
    }

    /** Compresses `data` as one zip entry with JSZip and returns its crc, sizes and compressed bytes. */
    async function compressPart(JSZipLib, data, method) {
        const zip = new JSZipLib();
        zip.file('p', data, { compression: method === 0 ? 'STORE' : 'DEFLATE', compressionOptions: { level: 6 }, date: new Date(Date.UTC(1980, 0, 1)) });
        const out = await zip.generateAsync({ type: 'uint8array' });
        const dir = readDirectory(out);
        const e = dir.entries[0];
        const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
        const start = e.lho + 30 + view.getUint16(e.lho + 26, true) + view.getUint16(e.lho + 28, true);
        return { crc: e.crc, csize: e.csize, usize: e.usize, data: out.subarray(start, start + e.csize) };
    }

    /**
     * Returns a copy of `bytes` with the entry `name` replaced by `newData`. All other entries are copied verbatim.
     * @param {Uint8Array} bytes the original package
     * @param {string} name the part to replace, for example "word/document.xml"
     * @param {Uint8Array} newData the new uncompressed content
     * @param {Function} JSZipLib the JSZip constructor
     * @returns {Promise<Uint8Array>}
     */
    async function replaceEntry(bytes, name, newData, JSZipLib) {
        const dir = readDirectory(bytes);
        const target = findEntry(dir, name);
        if (!target) fail('The part ' + name + ' is missing.');
        if (target.flags & 1) fail('The part ' + name + ' is encrypted.');
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

        const sorted = dir.entries.slice().sort((a, b) => a.lho - b.lho);
        for (let i = 0; i < sorted.length; i++) {
            const e = sorted[i];
            if (e.lho + 30 > dir.cdOffset || view.getUint32(e.lho, true) !== SIG_LOCAL) fail('A zip entry header is damaged.');
            if (i > 0 && sorted[i - 1].lho === e.lho) fail('Two zip entries share one header.');
        }

        const method = target.method === 0 ? 0 : 8;
        const part = await compressPart(JSZipLib, newData, method);
        const nameBytes = bytes.subarray(target.cdStart + 46, target.cdStart + 46 + target.nameLen);
        const local = new Uint8Array(30 + target.nameLen + part.csize);
        const lv = new DataView(local.buffer);
        const flags = target.flags & 0x0800;
        const time = view.getUint16(target.cdStart + 12, true);
        const date = view.getUint16(target.cdStart + 14, true);
        lv.setUint32(0, SIG_LOCAL, true); lv.setUint16(4, 20, true); lv.setUint16(6, flags, true); lv.setUint16(8, method, true);
        lv.setUint16(10, time, true); lv.setUint16(12, date, true); lv.setUint32(14, part.crc, true);
        lv.setUint32(18, part.csize, true); lv.setUint32(22, part.usize, true); lv.setUint16(26, target.nameLen, true); lv.setUint16(28, 0, true);
        local.set(nameBytes, 30);
        local.set(part.data, 30 + target.nameLen);

        const pieces = [bytes.subarray(0, sorted[0].lho)];
        const newLho = new Map();
        let offset = pieces[0].length;
        for (let i = 0; i < sorted.length; i++) {
            const e = sorted[i];
            const end = i + 1 < sorted.length ? sorted[i + 1].lho : dir.cdOffset;
            const piece = e === target ? local : bytes.subarray(e.lho, end);
            newLho.set(e, offset);
            pieces.push(piece);
            offset += piece.length;
        }
        const newCdOffset = offset;
        const tail = bytes.subarray(dir.cdOffset + dir.cdSize);
        const total = newCdOffset + dir.cdSize + tail.length;
        const out = new Uint8Array(total);
        let at = 0;
        for (const piece of pieces) { out.set(piece, at); at += piece.length; }
        const ov = new DataView(out.buffer);
        for (const e of dir.entries) {
            out.set(bytes.subarray(e.cdStart, e.cdStart + e.cdLen), at);
            ov.setUint32(at + 42, newLho.get(e), true);
            if (e === target) {
                ov.setUint16(at + 6, 20, true); ov.setUint16(at + 8, flags, true); ov.setUint16(at + 10, method, true);
                ov.setUint32(at + 16, part.crc, true); ov.setUint32(at + 20, part.csize, true); ov.setUint32(at + 24, part.usize, true);
            }
            at += e.cdLen;
        }
        out.set(tail, at);
        ov.setUint32(at + (dir.eocd - (dir.cdOffset + dir.cdSize)) + 16, newCdOffset, true);
        return out;
    }

    return { LIMITS, DocxZipError, readDirectory, findEntry, replaceEntry };
});
