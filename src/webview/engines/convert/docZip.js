/* Document converters, part 5: a hostile-input-safe zip reader for Word, OpenDocument and EPUB files.
 * Before any entry is unpacked the central directory is read and checked: entry count, declared sizes, an absurd compression ratio,
 * encryption and Zip64 are refused. Each entry is then unpacked as a stream that is stopped the moment it passes its limit, so a
 * file that lies about its sizes cannot fill memory. Classic script (window.UVDocZip) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./docModel.js'), require('../../libs/jszip.min.js'));
    else root.UVDocZip = factory(root.UVDocModel, root.JSZip);
})(typeof self !== 'undefined' ? self : this, function (M, JSZip) {
    'use strict';

    const MAX_ENTRIES = 5000;
    const MAX_TOTAL = 128 * 1024 * 1024;
    const MAX_ENTRY = 48 * 1024 * 1024;
    const MAX_RATIO = 200;

    /** Reads the central directory and returns the entries, or throws a DocError. */
    function scan(bytes) {
        const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        let eocd = -1;
        for (let k = bytes.length - 22; k >= Math.max(0, bytes.length - 22 - 65535); k--) if (dv.getUint32(k, true) === 0x06054b50) { eocd = k; break; }
        if (eocd < 0) M.fail('This is not a valid zip-based document (no directory found). The file may be damaged or cut short.', 'not-zip');
        const count = dv.getUint16(eocd + 10, true);
        const size = dv.getUint32(eocd + 12, true);
        const offset = dv.getUint32(eocd + 16, true);
        if (count === 0xffff || size === 0xffffffff || offset === 0xffffffff) M.fail('Zip64 documents are not supported.', 'unsupported');
        if (count > MAX_ENTRIES) M.fail('The document holds too many parts (' + count + ') to convert safely.', 'too-large');
        if (offset + size > eocd) M.fail('The zip directory is damaged.', 'not-zip');
        const entries = [];
        let total = 0;
        let p = offset;
        for (let e = 0; e < count; e++) {
            if (p + 46 > bytes.length || dv.getUint32(p, true) !== 0x02014b50) M.fail('The zip directory is damaged.', 'not-zip');
            const flags = dv.getUint16(p + 8, true);
            const comp = dv.getUint32(p + 20, true);
            const uncomp = dv.getUint32(p + 24, true);
            const nameLen = dv.getUint16(p + 28, true);
            const extraLen = dv.getUint16(p + 30, true);
            const commentLen = dv.getUint16(p + 32, true);
            if (p + 46 + nameLen > bytes.length) M.fail('The zip directory is damaged.', 'not-zip');
            const name = new TextDecoder('utf-8').decode(bytes.subarray(p + 46, p + 46 + nameLen));
            if (flags & 1) M.fail('This file is password protected. Open it in the viewer, enter its password when asked, then convert it from there.', 'encrypted');
            if (uncomp > MAX_ENTRY) M.fail('A part of the document ("' + name.slice(0, 60) + '") is too large to convert safely.', 'too-large');
            if (uncomp > 1024 * 1024 && uncomp > comp * MAX_RATIO) M.fail('The document looks like a zip bomb (a part expands more than ' + MAX_RATIO + ' times) and was refused.', 'bomb');
            total += uncomp;
            if (total > MAX_TOTAL) M.fail('The document would unpack to more than ' + (MAX_TOTAL >> 20) + ' MB and was refused.', 'bomb');
            entries.push({ name, size: uncomp });
            p += 46 + nameLen + extraLen + commentLen;
        }
        return entries;
    }

    /** Opens a zip. Returns { names, has(name), bytes(name, limit?), text(name, limit?) }. */
    async function open(bytes, ctx) {
        if (!JSZip) M.fail('The zip reader is not available in this window. Reload the window and try again.', 'unavailable');
        if (bytes.length >= 8 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) M.fail('This file is password protected. Open it in the viewer, enter its password when asked, then convert it from there.', 'encrypted');
        if (bytes.length < 22) M.fail('This is not a valid zip-based document (the file is too short).', 'not-zip');
        const entries = scan(bytes);
        let zip;
        try { zip = await JSZip.loadAsync(bytes); } catch { M.fail('This is not a valid zip-based document. The file may be damaged or cut short.', 'not-zip'); }
        const sizes = new Map(entries.map((e) => [e.name, e.size]));
        const readBytes = (name, limit) => new Promise((resolve, reject) => {
            const file = zip.file(name);
            if (!file) { resolve(null); return; }
            const cap = Math.min(limit || MAX_ENTRY, MAX_ENTRY, (sizes.get(name) || 0) + 1024);
            const chunks = [];
            let got = 0;
            let done = false;
            const stream = file.internalStream('uint8array');
            stream.on('data', (chunk) => {
                if (done) return;
                got += chunk.length;
                ctx.unpacked += chunk.length;
                if (got > cap || ctx.unpacked > MAX_TOTAL) { done = true; stream.pause(); reject(new M.DocError('too-large', 'A part of the document unpacked larger than the file declared and was stopped.')); return; }
                chunks.push(chunk);
            });
            stream.on('error', () => { if (!done) { done = true; reject(new M.DocError('invalid', 'A part of the document is damaged and could not be unpacked.')); } });
            stream.on('end', () => {
                if (done) return;
                done = true;
                const out = new Uint8Array(got);
                let at = 0;
                for (const c of chunks) { out.set(c, at); at += c.length; }
                resolve(out);
            });
            stream.resume();
        });
        return {
            names: entries.map((e) => e.name),
            has: (name) => sizes.has(name),
            bytes: readBytes,
            async text(name, limit) { const b = await readBytes(name, limit); return b ? M.decodeText(b) : null; },
        };
    }

    return { open, scan, MAX_ENTRIES, MAX_TOTAL, MAX_ENTRY };
});
