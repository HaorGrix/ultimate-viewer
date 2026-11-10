/* Disk image readers (read only): iso (ISO 9660 with Joliet names), img (raw ISO, FAT boot sector, MBR and GPT partition
 * tables), dmg (the UDIF trailer and partition list, or the HFS+ volume header of a raw image) and snap (the SquashFS
 * superblock). Nothing is mounted or executed and file contents are never extracted; a part that is not read says so.
 * Loaded as a classic script (window.UVPkgDisk) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./pkgUtil.js'));
    else root.UVPkgDisk = factory(root.UVPkgUtil);
})(typeof self !== 'undefined' ? self : this, function (U) {
    'use strict';

    const SECTOR = 2048;
    const ISO_START = 16 * SECTOR;
    /** Most directory records followed in one image. */
    const MAX_ENTRIES = 20000;

    const hasIsoSignature = (bytes) => bytes.length >= ISO_START + 7 && U.latin1(bytes.subarray(ISO_START + 1, ISO_START + 6)) === 'CD001';

    function isoDate(text) {
        const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})/.exec(text);
        return m && m[1] !== '0000' ? m[1] + '-' + m[2] + '-' + m[3] + ' ' + m[4] + ':' + m[5] + ':' + m[6] : '';
    }

    /** Volume descriptors from sector 16: the primary one and, when present, the Joliet one. */
    function readDescriptors(r) {
        let primary = null;
        let joliet = null;
        const boot = [];
        for (let i = 0; i < 32; i++) {
            const at = ISO_START + i * SECTOR;
            if (at + SECTOR > r.length) break;
            const type = r.u8(at);
            if (U.latin1(r.slice(at + 1, 5)) !== 'CD001') break;
            if (type === 255) break;
            if (type === 0) boot.push(U.cstr(r.slice(at + 7, 32)));
            if (type === 1 && !primary) primary = at;
            if (type === 2) {
                const esc = U.latin1(r.slice(at + 88, 3));
                if (esc === '%/@' || esc === '%/C' || esc === '%/E') joliet = at;
            }
        }
        return { primary, joliet, boot };
    }

    function walkIso(r, rootAt, blockSize, ucs2) {
        const rows = [];
        const seen = new Set();
        const stack = [{ lba: r.u32(rootAt + 2), size: r.u32(rootAt + 10), path: '', depth: 0 }];
        let truncated = false;
        let skipped = 0;
        while (stack.length) {
            const dir = stack.pop();
            if (seen.has(dir.lba) || dir.depth > U.MAX_DEPTH) continue;
            seen.add(dir.lba);
            const start = dir.lba * blockSize;
            if (dir.size > 64 * 1024 * 1024 || start + dir.size > r.length) { skipped++; continue; }
            let pos = 0;
            while (pos < dir.size) {
                const len = r.u8(start + pos);
                if (len === 0) { pos = Math.floor(pos / blockSize + 1) * blockSize; continue; }
                if (len < 34 || pos + len > dir.size) break;
                const at = start + pos;
                pos += len;
                const nameLen = r.u8(at + 32);
                if (33 + nameLen > len) continue;
                const raw = r.slice(at + 33, nameLen);
                if (nameLen === 1 && (raw[0] === 0 || raw[0] === 1)) continue;
                let name = ucs2 ? U.utf16(raw, false) : U.latin1(raw);
                name = U.clean(name.replace(/;\d+$/, '').replace(/\.$/, ''));
                const isDir = (r.u8(at + 25) & 2) !== 0;
                const size = r.u32(at + 10);
                const date = r.slice(at + 18, 7);
                const stamp = date[0] ? (1900 + date[0]) + '-' + String(date[1]).padStart(2, '0') + '-' + String(date[2]).padStart(2, '0') + ' ' + String(date[3]).padStart(2, '0') + ':' + String(date[4]).padStart(2, '0') : '';
                const path = dir.path + name + (isDir ? '/' : '');
                if (rows.length >= MAX_ENTRIES) { truncated = true; stack.length = 0; break; }
                rows.push([path, isDir ? 'Folder' : 'File', isDir ? '' : U.formatSize(size), stamp]);
                if (isDir) stack.push({ lba: r.u32(at + 2), size, path, depth: dir.depth + 1 });
            }
        }
        rows.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
        return { rows, truncated, skipped };
    }

    function parseIso(bytes) {
        if (!hasIsoSignature(bytes)) U.fail('No ISO 9660 volume descriptor was found at sector 16.');
        const r = U.reader(bytes, true);
        const res = U.result('ISO 9660', 'Disc image');
        const d = readDescriptors(r);
        if (d.primary === null) U.fail('The image has no primary volume descriptor.');
        const p = d.primary;
        const blockSize = r.u16(p + 128) || SECTOR;
        const blocks = r.u32(p + 80);
        U.addInfo(res, 'Volume name', U.cstr(r.slice(p + 40, 32)));
        U.addInfo(res, 'System', U.cstr(r.slice(p + 8, 32)));
        U.addInfo(res, 'Publisher', U.cstr(r.slice(p + 318, 128)));
        U.addInfo(res, 'Data preparer', U.cstr(r.slice(p + 446, 128)));
        U.addInfo(res, 'Application', U.cstr(r.slice(p + 574, 128)));
        U.addInfo(res, 'Created', isoDate(U.latin1(r.slice(p + 813, 17))));
        U.addInfo(res, 'Modified', isoDate(U.latin1(r.slice(p + 830, 17))));
        U.addInfo(res, 'Volume size', U.formatSize(blocks * blockSize) + ' (' + blocks + ' blocks of ' + blockSize + ' bytes)');
        U.addInfo(res, 'Names', d.joliet !== null ? 'Joliet (long Unicode names)' : 'ISO 9660 (8.3 style names)');
        if (d.boot.length) U.addInfo(res, 'Boot record', d.boot.filter(Boolean).join(', ') || 'present');
        const from = d.joliet !== null ? d.joliet : p;
        const tree = walkIso(r, from + 156, blockSize, d.joliet !== null);
        U.addTable(res, 'Files and folders', ['Path', 'Type', 'Size', 'Modified'], tree.rows);
        if (tree.truncated) res.notes.push('The listing stopped at ' + MAX_ENTRIES + ' entries.');
        if (tree.skipped) res.notes.push(tree.skipped + ' folder(s) lie outside this file (a partial or damaged image) and are not listed.');
        res.notes.push('File contents are not extracted. Rock Ridge and El Torito boot details are not decoded.');
        return res;
    }

    const MBR_TYPES = { 0x01: 'FAT12', 0x04: 'FAT16', 0x06: 'FAT16', 0x07: 'NTFS or exFAT', 0x0b: 'FAT32', 0x0c: 'FAT32 (LBA)', 0x0e: 'FAT16 (LBA)', 0x0f: 'Extended (LBA)', 0x05: 'Extended', 0x82: 'Linux swap', 0x83: 'Linux', 0x8e: 'Linux LVM', 0xa5: 'FreeBSD', 0xaf: 'HFS+', 0xee: 'GPT protective', 0xef: 'EFI system', 0xfd: 'Linux RAID' };

    function guid(b) {
        const h = (a, z, rev) => { let s = ''; const part = Array.from(b.subarray(a, z)); (rev ? part.reverse() : part).forEach((x) => { s += x.toString(16).padStart(2, '0'); }); return s; };
        return (h(0, 4, true) + '-' + h(4, 6, true) + '-' + h(6, 8, true) + '-' + h(8, 10, false) + '-' + h(10, 16, false)).toUpperCase();
    }

    const GPT_TYPES = { 'C12A7328-F81F-11D2-BA4B-00A0C93EC93B': 'EFI system', 'EBD0A0A2-B9E5-4433-87C0-68B6B72699C7': 'Basic data (FAT or NTFS)', '0FC63DAF-8483-4772-8E79-3D69D8477DE4': 'Linux filesystem', '0657FD6D-A4AB-43C4-84E5-0933C84B4F4F': 'Linux swap', '48465300-0000-11AA-AA11-00306543ECC1': 'Apple HFS+', '7C3457EF-0000-11AA-AA11-00306543ECC1': 'Apple APFS', '21686148-6449-6E6F-744E-656564454649': 'BIOS boot' };

    function readGpt(r, res) {
        const h = 512;
        if (r.length < h + 92 || U.latin1(r.slice(h, 8)) !== 'EFI PART') { res.notes.push('The protective MBR announces GPT but no GPT header was found at sector 1.'); return; }
        const entriesLba = r.u64(h + 72);
        const count = Math.min(r.u32(h + 80), 128);
        const size = r.u32(h + 84);
        if (size < 128 || size > 4096) { res.notes.push('The GPT entry size is not valid.'); return; }
        const rows = [];
        for (let i = 0; i < count; i++) {
            const at = entriesLba * 512 + i * size;
            if (at + 128 > r.length) { res.notes.push('The GPT entry table extends past the end of this file.'); break; }
            const type = r.slice(at, 16);
            if (type.every((x) => x === 0)) continue;
            const g = guid(type);
            rows.push([String(i + 1), U.clean(U.utf16(r.slice(at + 56, 72), true).replace(/\u0000.*$/, '')), GPT_TYPES[g] || g, String(r.u64(at + 32)), U.formatSize((r.u64(at + 40) - r.u64(at + 32) + 1) * 512)]);
        }
        U.addInfo(res, 'Disk GUID', guid(r.slice(h + 56, 16)));
        U.addTable(res, 'GPT partitions', ['#', 'Name', 'Type', 'First sector', 'Size'], rows);
    }

    function readFat(r, res) {
        const bps = r.u16(11);
        const spc = r.u8(13);
        if (![512, 1024, 2048, 4096].includes(bps) || spc === 0 || (spc & (spc - 1)) !== 0) return false;
        const fatSize16 = r.u16(22);
        const fat32 = fatSize16 === 0;
        const label = U.latin1(r.slice(fat32 ? 82 : 54, 8)).trim();
        if (!/^FAT/.test(label) && !fat32) return false;
        const fatSize = fat32 ? r.u32(36) : fatSize16;
        const total = r.u16(19) || r.u32(32);
        const reserved = r.u16(14);
        const fats = r.u8(16);
        const rootEntries = r.u16(17);
        U.addInfo(res, 'Filesystem', label || (fat32 ? 'FAT32' : 'FAT'));
        U.addInfo(res, 'Volume label', U.cstr(r.slice(fat32 ? 71 : 43, 11)));
        U.addInfo(res, 'OEM name', U.cstr(r.slice(3, 8)));
        U.addInfo(res, 'Bytes per sector', String(bps));
        U.addInfo(res, 'Sectors per cluster', String(spc));
        U.addInfo(res, 'Volume size', U.formatSize(total * bps));
        if (!fat32 && rootEntries > 0) {
            const rootStart = (reserved + fats * fatSize) * bps;
            const rows = [];
            for (let i = 0; i < Math.min(rootEntries, U.MAX_ROWS); i++) {
                const at = rootStart + i * 32;
                if (at + 32 > r.length) { res.notes.push('The root directory extends past the end of this file.'); break; }
                const first = r.u8(at);
                if (first === 0) break;
                const attr = r.u8(at + 11);
                if (first === 0xe5 || attr === 0x0f || (attr & 0x08)) continue;
                const base = U.latin1(r.slice(at, 8)).trim();
                const ext = U.latin1(r.slice(at + 8, 3)).trim();
                const dir = (attr & 0x10) !== 0;
                rows.push([U.clean(base + (ext ? '.' + ext : '')) + (dir ? '/' : ''), dir ? 'Folder' : 'File', dir ? '' : U.formatSize(r.u32(at + 28))]);
            }
            U.addTable(res, 'Root directory (short names)', ['Name', 'Type', 'Size'], rows);
        } else {
            res.notes.push('The FAT32 directory tree is stored in clusters and is not decoded.');
        }
        return true;
    }

    function parseImg(bytes) {
        if (hasIsoSignature(bytes)) return Object.assign(parseIso(bytes), { title: 'Raw disc image' });
        if (bytes.length < 512) U.fail('The image is smaller than one 512 byte sector.');
        const r = U.reader(bytes, true);
        const res = U.result('Raw disk image', 'Raw disk image');
        if (r.u8(510) !== 0x55 || r.u8(511) !== 0xaa) U.fail('No boot sector signature (55 AA) was found; the image format is not recognised.');
        const isFat = readFat(r, res);
        const rows = [];
        let gpt = false;
        for (let i = 0; i < 4; i++) {
            const at = 446 + i * 16;
            const type = r.u8(at + 4);
            if (type === 0) continue;
            if (type === 0xee) gpt = true;
            rows.push([String(i + 1), (r.u8(at) & 0x80) ? 'Yes' : 'No', '0x' + type.toString(16).padStart(2, '0') + ' ' + (MBR_TYPES[type] || 'unknown'), String(r.u32(at + 8)), U.formatSize(r.u32(at + 12) * 512)]);
        }
        if (!isFat || rows.length) U.addTable(res, 'MBR partitions', ['#', 'Bootable', 'Type', 'First sector', 'Size'], rows);
        if (gpt) readGpt(r, res);
        if (!isFat && !rows.length) res.notes.push('The boot sector holds no recognised filesystem or partition entries.');
        res.notes.push('Files inside partitions are not listed except the FAT12/FAT16 root directory.');
        return res;
    }

    function plistValue(xml, key) {
        const m = new RegExp('<key>' + key + '</key>\\s*<(?:string|integer)>([^<]*)</(?:string|integer)>').exec(xml);
        return m ? m[1] : '';
    }

    function readBlkx(xml, res) {
        const at = xml.indexOf('<key>blkx</key>');
        if (at < 0) { res.notes.push('The image has no partition map (blkx) entry.'); return; }
        const end = xml.indexOf('</array>', at);
        const section = xml.slice(at, end < 0 ? xml.length : end);
        const rows = [];
        const dicts = section.split('<dict>').slice(2);
        for (const d of dicts) {
            if (rows.length >= 256) break;
            const name = plistValue(d, 'Name');
            const id = plistValue(d, 'ID');
            let sectors = '';
            const data = /<key>Data<\/key>\s*<data>([^<]*)<\/data>/.exec(d);
            if (data && data[1].length < 1024 * 1024) {
                try {
                    const bin = Uint8Array.from(atob(data[1].replace(/\s+/g, '')), (c) => c.charCodeAt(0));
                    if (bin.length >= 200 && U.latin1(bin.subarray(0, 4)) === 'mish') sectors = String(U.reader(bin, false).u64(16));
                } catch (error) {
                    sectors = '';
                }
            }
            rows.push([id, U.clean(name), sectors, sectors ? U.formatSize(Number(sectors) * 512) : '']);
        }
        U.addTable(res, 'Partitions', ['ID', 'Name', 'Sectors', 'Size'], rows);
    }

    function parseDmg(bytes) {
        const res = U.result('Apple disk image', 'Disk image');
        if (bytes.length >= 1024 + 512) {
            const sig = U.latin1(bytes.subarray(1024, 1026));
            if ((sig === 'H+' || sig === 'HX') && U.latin1(bytes.subarray(bytes.length - 512, bytes.length - 508)) !== 'koly') {
                const r = U.reader(bytes, false);
                res.format = 'Raw HFS+ volume';
                U.addInfo(res, 'Volume header', sig === 'HX' ? 'HFSX (case sensitive)' : 'HFS+');
                U.addInfo(res, 'Created', U.formatDate(r.u32(1024 + 16) - 2082844800));
                U.addInfo(res, 'Modified', U.formatDate(r.u32(1024 + 20) - 2082844800));
                U.addInfo(res, 'Files', String(r.u32(1024 + 32)));
                U.addInfo(res, 'Folders', String(r.u32(1024 + 36)));
                U.addInfo(res, 'Block size', String(r.u32(1024 + 40)));
                U.addInfo(res, 'Volume size', U.formatSize(r.u32(1024 + 40) * r.u32(1024 + 44)));
                res.notes.push('The HFS+ catalog is not decoded, so files are not listed.');
                return res;
            }
        }
        if (bytes.length < 512) U.fail('The file is smaller than the 512 byte UDIF trailer.');
        const r = U.reader(bytes, false);
        const t = bytes.length - 512;
        if (U.latin1(r.slice(t, 4)) !== 'koly') U.fail('No UDIF trailer (koly) was found in the last 512 bytes, and no HFS+ volume header at offset 1024.');
        U.addInfo(res, 'Format', 'UDIF version ' + r.u32(t + 4));
        U.addInfo(res, 'Data fork', U.formatSize(r.u64(t + 32)) + ' at offset ' + r.u64(t + 24));
        U.addInfo(res, 'Segments', r.u32(t + 56) + ' of ' + r.u32(t + 60));
        U.addInfo(res, 'Uncompressed size', U.formatSize(r.u64(t + 492) * 512) + ' (' + r.u64(t + 492) + ' sectors)');
        U.addInfo(res, 'Flags', '0x' + r.u32(t + 12).toString(16));
        U.addInfo(res, 'Variant', ({ 1: 'device', 2: 'partition' })[r.u32(t + 488)] || String(r.u32(t + 488)));
        const xmlAt = r.u64(t + 216);
        const xmlLen = r.u64(t + 224);
        if (xmlLen > 0 && xmlLen <= 8 * 1024 * 1024 && xmlAt + xmlLen <= t) readBlkx(U.utf8(r.slice(xmlAt, xmlLen)), res);
        else res.notes.push('The partition map (property list) is missing, empty or larger than 8 MB.');
        res.notes.push('Files are not listed: partition data is stored in compressed chunks (zlib, bzip2, LZFSE or ADC) that this viewer does not decode.');
        return res;
    }

    const SQUASH_COMPRESSION = { 1: 'gzip', 2: 'lzma', 3: 'lzo', 4: 'xz', 5: 'lz4', 6: 'zstd' };

    function parseSnap(bytes) {
        if (bytes.length < 96) U.fail('The file is smaller than a SquashFS superblock (96 bytes).');
        const r = U.reader(bytes, true);
        if (U.latin1(r.slice(0, 4)) !== 'hsqs') U.fail('No SquashFS signature (hsqs) at the start of the file.');
        const res = U.result('SquashFS', 'Snap package');
        const major = r.u16(28);
        U.addInfo(res, 'Version', major + '.' + r.u16(30));
        U.addInfo(res, 'Compression', SQUASH_COMPRESSION[r.u16(20)] || 'unknown (' + r.u16(20) + ')');
        U.addInfo(res, 'Block size', U.formatSize(r.u32(12)));
        U.addInfo(res, 'Inodes', String(r.u32(4)));
        U.addInfo(res, 'Fragments', String(r.u32(16)));
        U.addInfo(res, 'Created', U.formatDate(r.u32(8)));
        U.addInfo(res, 'Filesystem size', U.formatSize(r.u64(40)));
        U.addInfo(res, 'Extended attributes', r.u64(56) === Number.MAX_SAFE_INTEGER ? 'none' : 'present');
        res.notes.push('The superblock is read. The file listing is not decoded: the inode and directory tables are compressed with ' + (SQUASH_COMPRESSION[r.u16(20)] || 'an unknown method') + '.');
        return res;
    }

    return { parseIso, parseImg, parseDmg, parseSnap };
});
