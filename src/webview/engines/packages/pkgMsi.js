/* Windows Installer (msi) reader, read only: the OLE compound file container, the summary information stream, the table
 * list with column names and the Property table (ProductName, ProductVersion and the rest). Other tables' rows, the cabinet
 * and custom actions are not decoded and no installer logic runs. Loaded as a classic script (window.UVPkgMsi) and in
 * Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./pkgUtil.js'));
    else root.UVPkgMsi = factory(root.UVPkgUtil);
})(typeof self !== 'undefined' ? self : this, function (U) {
    'use strict';

    const END = 0xfffffffe;
    const MAX_DIR_ENTRIES = 20000;
    const MAX_STREAM = 64 * 1024 * 1024;

    /** The compound file: FAT, mini FAT and directory, with every chain walk bounded. */
    function openCompound(bytes) {
        if (bytes.length < 512) U.fail('The file is smaller than a compound file header (512 bytes).');
        const r = U.reader(bytes, true);
        const sig = Array.from(r.slice(0, 8)).map((b) => b.toString(16).padStart(2, '0')).join('');
        if (sig !== 'd0cf11e0a1b11ae1') U.fail('No compound file signature (D0 CF 11 E0) at the start of the file.');
        const shift = r.u16(30);
        const miniShift = r.u16(32);
        if (shift !== 9 && shift !== 12) U.fail('The sector size (2^' + shift + ') is not valid.');
        const sectorSize = 1 << shift;
        const miniSize = 1 << miniShift;
        const sectorAt = (id) => (id + 1) * sectorSize;
        const maxSectors = Math.ceil(bytes.length / sectorSize);
        const fatIds = [];
        for (let i = 0; i < 109; i++) { const id = r.u32(76 + i * 4); if (id < maxSectors) fatIds.push(id); }
        let difat = r.u32(68);
        for (let n = 0; n < r.u32(72) && difat < maxSectors && n < 4096; n++) {
            const at = sectorAt(difat);
            for (let i = 0; i < sectorSize / 4 - 1; i++) { const id = r.u32(at + i * 4); if (id < maxSectors) fatIds.push(id); }
            difat = r.u32(at + sectorSize - 4);
        }
        const fat = [];
        for (const id of fatIds) for (let i = 0; i < sectorSize / 4; i++) fat.push(r.u32(sectorAt(id) + i * 4));
        const chain = (start, table) => {
            const ids = [];
            let id = start;
            while (id !== END && id < table.length && ids.length <= table.length) { ids.push(id); id = table[id]; }
            return ids;
        };
        const readFat = (start, size) => {
            if (size > MAX_STREAM) U.fail('A stream of ' + U.formatSize(size) + ' is larger than the ' + U.formatSize(MAX_STREAM) + ' limit.');
            const out = new Uint8Array(size);
            let at = 0;
            for (const id of chain(start, fat)) {
                if (at >= size) break;
                const part = r.slice(sectorAt(id), Math.min(sectorSize, size - at, Math.max(0, bytes.length - sectorAt(id))));
                out.set(part, at);
                at += part.length;
            }
            return out;
        };
        const dirBytes = readFat(r.u32(48), Math.min(chain(r.u32(48), fat).length * sectorSize, MAX_DIR_ENTRIES * 128));
        const dr = U.reader(dirBytes, true);
        const entries = [];
        for (let i = 0; i + 128 <= dirBytes.length; i += 128) {
            const type = dr.u8(i + 66);
            if (type === 0) continue;
            entries.push({ name: U.utf16(dr.slice(i, Math.max(0, Math.min(64, dr.u16(i + 64) - 2))), true), type, start: dr.u32(i + 116), size: dr.u32(i + 120) });
        }
        const rootEntry = entries.find((e) => e.type === 5);
        let mini = null;
        let miniFat = null;
        const stream = (entry) => {
            if (entry.size < r.u32(56) && rootEntry) {
                if (!mini) {
                    mini = readFat(rootEntry.start, rootEntry.size);
                    const mf = readFat(r.u32(60), Math.min(r.u32(64) * sectorSize, MAX_STREAM));
                    const mr = U.reader(mf, true);
                    miniFat = [];
                    for (let i = 0; i + 4 <= mf.length; i += 4) miniFat.push(mr.u32(i));
                }
                const out = new Uint8Array(entry.size);
                let at = 0;
                for (const id of chain(entry.start, miniFat)) {
                    if (at >= entry.size) break;
                    const part = mini.subarray(id * miniSize, Math.min(id * miniSize + miniSize, mini.length)).subarray(0, entry.size - at);
                    out.set(part, at);
                    at += part.length;
                }
                return out;
            }
            return readFat(entry.start, entry.size);
        };
        return { entries, stream };
    }

    const MIME = (v) => (v < 10 ? String.fromCharCode(48 + v) : v < 36 ? String.fromCharCode(55 + v) : v < 62 ? String.fromCharCode(61 + v) : v === 62 ? '.' : '_');

    /** Decodes the packed stream names of Windows Installer tables. */
    function decodeName(raw) {
        let out = '';
        for (let i = 0; i < raw.length; i++) {
            let c = raw.charCodeAt(i);
            if (c === 0x4840) out += '!';
            else if (c >= 0x3800 && c < 0x4800) { c -= 0x3800; out += MIME(c & 0x3f) + MIME((c >> 6) & 0x3f); } else out += raw[i];
        }
        return out;
    }

    function readStrings(pool, data) {
        const pr = U.reader(pool, true);
        if (pool.length < 4) return { strings: [], width: 2 };
        const header = pr.u32(0);
        const width = header & 0x80000000 ? 3 : 2;
        const cp = header & 0x7fffffff;
        let label = 'windows-1252';
        if (cp === 65001) label = 'utf-8';
        else if (cp > 0) label = 'windows-' + cp;
        let decoder;
        try { decoder = new TextDecoder(label); } catch (error) { decoder = new TextDecoder('windows-1252'); }
        const strings = [''];
        let at = 0;
        for (let i = 4; i + 4 <= pool.length && strings.length < 200000; i += 4) {
            const size = pr.u16(i);
            if (size === 0 && pr.u16(i + 2) !== 0) break;
            strings.push(U.clean(decoder.decode(data.subarray(at, Math.min(at + size, data.length)))));
            at += size;
        }
        return { strings, width };
    }

    function refs(bytes, width, offset, count) {
        const r = U.reader(bytes, true);
        const out = [];
        for (let i = 0; i < count; i++) out.push(width === 3 ? r.u16(offset + i * 3) | (r.u8(offset + i * 3 + 2) << 16) : r.u16(offset + i * 2));
        return out;
    }

    const SUMMARY_LABELS = { 2: 'Title', 3: 'Subject', 4: 'Author', 5: 'Keywords', 6: 'Comments', 7: 'Platform and languages', 8: 'Last saved by', 9: 'Package code' };

    function readSummary(bytes, res) {
        const r = U.reader(bytes, true);
        if (bytes.length < 48) return;
        const section = r.u32(44);
        const count = Math.min(r.u32(section + 4), 64);
        for (let i = 0; i < count; i++) {
            const id = r.u32(section + 8 + i * 8);
            const at = section + r.u32(section + 12 + i * 8);
            if (!SUMMARY_LABELS[id] && id !== 14) continue;
            const type = r.u32(at);
            if (type === 30) U.addInfo(res, SUMMARY_LABELS[id], U.cstr(r.slice(at + 8, Math.min(r.u32(at + 4), 4096))));
            else if (type === 31) U.addInfo(res, SUMMARY_LABELS[id], U.clean(U.utf16(r.slice(at + 8, Math.min(r.u32(at + 4) * 2, 4096)), true)).replace(/\s+$/, ''));
            else if (type === 3 && id === 14) U.addInfo(res, 'Installer version', String(r.u32(at + 4)));
        }
    }

    const KEY_PROPERTIES = ['ProductName', 'ProductVersion', 'Manufacturer', 'ProductCode', 'UpgradeCode', 'ProductLanguage'];

    function parseMsi(bytes) {
        const res = U.result('Windows Installer package', 'Windows Installer package');
        const cf = openCompound(bytes);
        const find = (name) => cf.entries.find((e) => e.type === 2 && decodeName(e.name) === name);
        const summary = cf.entries.find((e) => e.type === 2 && e.name === '\u0005SummaryInformation');
        if (summary) readSummary(cf.stream(summary), res);
        const poolEntry = find('!_StringPool');
        const dataEntry = find('!_StringData');
        const tablesEntry = find('!_Tables');
        if (!poolEntry || !dataEntry || !tablesEntry) {
            res.notes.push('The compound file has no Windows Installer string pool or table list, so the tables are not read. It may be another kind of OLE file.');
            U.addTable(res, 'Streams', ['Name'], cf.entries.filter((e) => e.type === 2).map((e) => [U.clean(decodeName(e.name))]));
            return res;
        }
        const { strings, width } = readStrings(cf.stream(poolEntry), cf.stream(dataEntry));
        const str = (i) => strings[i] || '';
        const tableBytes = cf.stream(tablesEntry);
        const tableNames = refs(tableBytes, width, 0, Math.floor(tableBytes.length / width)).map(str);
        const columns = new Map();
        const colEntry = find('!_Columns');
        if (colEntry) {
            const b = cf.stream(colEntry);
            const rowSize = width * 2 + 4;
            const n = Math.floor(b.length / rowSize);
            const tables = refs(b, width, 0, n);
            const names = refs(b, width, n * (width + 2), n);
            tables.forEach((t, i) => { const list = columns.get(str(t)) || []; list.push(str(names[i])); columns.set(str(t), list); });
        }
        const propEntry = find('!Property');
        if (propEntry) {
            const b = cf.stream(propEntry);
            const n = Math.floor(b.length / (width * 2));
            const keys = refs(b, width, 0, n);
            const vals = refs(b, width, n * width, n);
            const rows = keys.map((k, i) => [str(k), U.clean(U.clip(str(vals[i]), 400))]);
            const map = new Map(rows);
            KEY_PROPERTIES.forEach((k) => U.addInfo(res, k, map.get(k)));
            U.addTable(res, 'Properties', ['Property', 'Value'], rows);
        } else {
            res.notes.push('The package has no Property table.');
        }
        U.addTable(res, 'Tables', ['Table', 'Columns'], tableNames.map((t) => [t, (columns.get(t) || []).join(', ')]));
        res.notes.push('Table names, columns and the Property table are read. Rows of other tables, the cabinet with the files and custom actions are not decoded.');
        return res;
    }

    return { parseMsi, decodeName };
});
