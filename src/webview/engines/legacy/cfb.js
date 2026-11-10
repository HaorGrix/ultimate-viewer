/* Compound file (CFB, "OLE2") reader: the container of Word 97 .doc, PowerPoint 97 .ppt and Outlook .msg files.
 * Hostile-input safe: the header, the FAT (sector allocation table) and DIFAT (table of FAT sectors) chains are walked with a
 * visited counter so a loop ends, the sector count, directory entry count and stream size are capped, and every read is bounds
 * checked. Nothing is executed. Loaded as a classic script (window.UVCfb) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVCfb = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
    const LIMITS = { maxSectors: 4194304, maxEntries: 20000, maxStreamBytes: 128 * 1024 * 1024, maxNameDepth: 64 };
    const ENDOFCHAIN = 0xfffffffe;
    const FREESECT = 0xffffffff;
    const MAXREGSECT = 0xfffffffa;

    const fail = (message) => { throw new Error(message); };

    function isCfb(bytes) {
        return Boolean(bytes) && bytes.length >= 8 && SIGNATURE.every((b, i) => bytes[i] === b);
    }

    /** Opens a compound file. Throws a plain-sentence Error when the file is damaged or over a limit. */
    function open(input, limits) {
        const lim = Object.assign({}, LIMITS, limits || {});
        const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
        if (!isCfb(bytes)) fail('This is not a compound file (the signature is missing).');
        if (bytes.length < 512) fail('The compound file is shorter than its header.');
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const sectorShift = view.getUint16(30, true);
        const miniShift = view.getUint16(32, true);
        if (sectorShift !== 9 && sectorShift !== 12) fail('The compound file has an unsupported sector size.');
        if (miniShift !== 6) fail('The compound file has an unsupported mini sector size.');
        const sectorSize = 1 << sectorShift;
        const miniSize = 1 << miniShift;
        const headerSize = sectorSize;
        const sectorCount = Math.ceil((bytes.length - headerSize) / sectorSize);
        if (sectorCount > lim.maxSectors) fail('The compound file has too many sectors to read safely.');
        const sectorOffset = (n) => headerSize + n * sectorSize;
        const sectorValid = (n) => n <= MAXREGSECT && sectorOffset(n) + 1 <= bytes.length;
        const readSector = (n) => {
            if (!sectorValid(n)) fail('A sector in the compound file lies outside the file.');
            const start = sectorOffset(n);
            return bytes.subarray(start, Math.min(bytes.length, start + sectorSize));
        };

        const fatSectorCount = view.getUint32(44, true);
        const dirStart = view.getUint32(48, true);
        const miniCutoff = view.getUint32(56, true);
        const miniFatStart = view.getUint32(60, true);
        const miniFatCount = view.getUint32(64, true);
        let difatStart = view.getUint32(68, true);
        const difatCount = view.getUint32(72, true);
        if (fatSectorCount > lim.maxSectors || difatCount > lim.maxSectors) fail('The compound file lists too many allocation sectors.');

        // The FAT sector numbers: 109 in the header, then the DIFAT chain.
        const fatSectors = [];
        for (let i = 0; i < 109 && fatSectors.length < fatSectorCount; i++) {
            const n = view.getUint32(76 + i * 4, true);
            if (n !== FREESECT) fatSectors.push(n);
        }
        const perDifat = sectorSize / 4 - 1;
        for (let hops = 0; fatSectors.length < fatSectorCount && difatStart <= MAXREGSECT; hops++) {
            if (hops >= difatCount || hops > lim.maxSectors) fail('The compound file has a looping or oversized DIFAT chain.');
            const sector = readSector(difatStart);
            const sv = new DataView(sector.buffer, sector.byteOffset, sector.byteLength);
            for (let i = 0; i < perDifat && fatSectors.length < fatSectorCount; i++) {
                if ((i + 1) * 4 > sector.length) break;
                const n = sv.getUint32(i * 4, true);
                if (n !== FREESECT) fatSectors.push(n);
            }
            difatStart = (perDifat + 1) * 4 <= sector.length ? sv.getUint32(perDifat * 4, true) : ENDOFCHAIN;
        }
        const perFat = sectorSize / 4;
        const fat = new Uint32Array(fatSectors.length * perFat);
        fatSectors.forEach((n, index) => {
            const sector = readSector(n);
            const sv = new DataView(sector.buffer, sector.byteOffset, sector.byteLength);
            for (let i = 0; i < perFat && (i + 1) * 4 <= sector.length; i++) fat[index * perFat + i] = sv.getUint32(i * 4, true);
        });

        /** Follows a chain in a FAT-like table; stops at the end marker, fails on a loop or a bad link. */
        function chain(table, start, maxLength) {
            const out = [];
            let n = start;
            const seen = new Set();
            while (n <= MAXREGSECT) {
                if (seen.has(n)) fail('The compound file has a looping sector chain.');
                if (n >= table.length) fail('A sector chain in the compound file points outside its table.');
                seen.add(n);
                out.push(n);
                if (out.length > maxLength) fail('A sector chain in the compound file is longer than the file.');
                n = table[n];
            }
            return out;
        }
        const maxChain = Math.max(sectorCount, 1) + 1;

        function readChainBytes(start, sizeLimit) {
            const list = chain(fat, start, maxChain);
            if (list.length * sectorSize > Math.max(sizeLimit, sectorSize) + sectorSize) fail('A stream in the compound file is larger than its entry says.');
            const out = new Uint8Array(list.length * sectorSize);
            list.forEach((n, i) => out.set(readSector(n), i * sectorSize));
            return out;
        }

        // Directory.
        const dirBytes = readChainBytes(dirStart, lim.maxEntries * 128);
        const entryCount = Math.min(Math.floor(dirBytes.length / 128), lim.maxEntries);
        const dv = new DataView(dirBytes.buffer, dirBytes.byteOffset, dirBytes.byteLength);
        const entries = [];
        for (let i = 0; i < entryCount; i++) {
            const base = i * 128;
            const type = dirBytes[base + 66];
            if (type === 0) { entries.push(null); continue; }
            const nameLength = Math.min(dv.getUint16(base + 64, true), 64);
            let name = '';
            for (let c = 0; c < nameLength - 2; c += 2) {
                const code = dv.getUint16(base + c, true);
                if (code === 0) break;
                name += String.fromCharCode(code);
            }
            const size = dv.getUint32(base + 120, true);
            entries.push({
                index: i, name, type, left: dv.getUint32(base + 68, true), right: dv.getUint32(base + 72, true), child: dv.getUint32(base + 76, true),
                start: dv.getUint32(base + 116, true), size,
            });
        }
        const rootEntry = entries[0];
        if (!rootEntry || rootEntry.type !== 5) fail('The compound file has no root entry.');

        // Mini stream.
        let miniFat = null;
        let miniStream = null;
        function ensureMini() {
            if (miniFat) return;
            const fatBytes = miniFatCount > 0 && miniFatStart <= MAXREGSECT ? readChainBytes(miniFatStart, miniFatCount * sectorSize) : new Uint8Array(0);
            const mv = new DataView(fatBytes.buffer, fatBytes.byteOffset, fatBytes.byteLength);
            miniFat = new Uint32Array(Math.floor(fatBytes.length / 4));
            for (let i = 0; i < miniFat.length; i++) miniFat[i] = mv.getUint32(i * 4, true);
            miniStream = rootEntry.size > 0 ? readChainBytes(rootEntry.start, rootEntry.size).subarray(0, rootEntry.size) : new Uint8Array(0);
        }

        function read(entry) {
            if (!entry || entry.type !== 2) fail('That compound file entry is not a stream.');
            if (entry.size > lim.maxStreamBytes) fail('A stream in the compound file is too large to read safely.');
            if (entry.size === 0) return new Uint8Array(0);
            if (entry.size < miniCutoff) {
                ensureMini();
                const list = chain(miniFat, entry.start, Math.floor(miniStream.length / miniSize) + 1);
                const out = new Uint8Array(list.length * miniSize);
                list.forEach((n, i) => {
                    const from = n * miniSize;
                    if (from >= miniStream.length) fail('A mini sector lies outside the mini stream.');
                    out.set(miniStream.subarray(from, from + miniSize), i * miniSize);
                });
                if (out.length < entry.size) fail('A short stream is cut off.');
                return out.subarray(0, entry.size);
            }
            const data = readChainBytes(entry.start, entry.size);
            if (data.length < entry.size) fail('A stream is cut off.');
            return data.subarray(0, entry.size);
        }

        /** Children of a storage (the red-black tree is walked with an explicit stack and a visit cap). */
        function children(storage) {
            const out = [];
            if (!storage || storage.child > entries.length || storage.child === FREESECT) return out;
            const stack = [storage.child];
            const seen = new Set();
            while (stack.length > 0) {
                const id = stack.pop();
                if (id >= entries.length || seen.has(id) || !entries[id]) continue;
                seen.add(id);
                if (seen.size > lim.maxEntries) fail('The compound file directory is too large.');
                out.push(entries[id]);
                stack.push(entries[id].left, entries[id].right);
            }
            return out;
        }

        const all = () => entries.filter(Boolean);
        /** Finds a stream or storage by name below a storage (default the root). */
        const find = (name, storage) => children(storage || rootEntry).find((e) => e.name === name) || null;
        const readByName = (name, storage) => {
            const entry = find(name, storage);
            return entry && entry.type === 2 ? read(entry) : null;
        };
        return { root: rootEntry, entries: all, children, find, read, readByName, sectorSize };
    }

    return { open, isCfb, LIMITS };
});
