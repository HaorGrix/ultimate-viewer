/* Unix and Windows archives (a, lib; also the members of static libraries) and PDB debug files. Archives: the member
 * list with sizes, dates and modes, the symbol index when present, and Windows import library entries. PDB: the MSF
 * container header, stream list and the identity in the PDB info stream, or the streams of a Portable PDB.
 * Member contents are never decoded or run. Pure; window.UVBinArchive or require. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./binUtil.js'));
    else root.UVBinArchive = factory(root.UVBinUtil);
})(typeof self !== 'undefined' ? self : this, function (U) {
    'use strict';

        const MSF2 = 'Microsoft C/C++ program database 2.00';
    const STREAMS = { 0: 'Old directory', 1: 'PDB info', 2: 'Type info (TPI)', 3: 'Debug info (DBI)', 4: 'Type ids (IPI)' };
    const LIMITS = { members: 20000, symbols: 20000, streams: 20000, directoryBytes: 64 * 1024 * 1024 };
    const IMPORT_TYPES = { 0: 'code', 1: 'data', 2: 'constant' };
    const NAME_TYPES = { 0: 'by ordinal', 1: 'by name', 2: 'by name without prefix', 3: 'by undecorated name' };

    const isArchive = (bytes) => U.startsWith(bytes, '!<arch>\n') || U.startsWith(bytes, '!<thin>\n');

    function parseArchive(bytes) {
        const r = U.reader(bytes);
        const thin = U.startsWith(bytes, '!<thin>\n');
        const m = U.newModel(thin ? 'Thin archive (ar)' : 'Archive (ar)');
        const members = [];
        let longNames = null;
        let symbolIndex = null;
        let at = 8;
        U.guarded(m, 'The member list', () => {
            while (at + 60 <= bytes.length && members.length < LIMITS.members) {
                if (!U.startsWith(bytes, '`\n', at + 58)) throw new U.BinError('the header at offset ' + at + ' is not valid.');
                let name = r.ascii(at, 16).trim();
                const size = parseInt(r.ascii(at + 48, 10).trim(), 10);
                if (!Number.isFinite(size) || size < 0) throw new U.BinError('the size field at offset ' + at + ' is not a number.');
                const date = parseInt(r.ascii(at + 16, 12).trim(), 10);
                const mode = r.ascii(at + 40, 8).trim();
                let data = at + 60;
                let dataSize = size;
                if (/^#1\/\d+$/.test(name)) {
                    const n = parseInt(name.slice(3), 10);
                    name = n <= dataSize && r.has(data, n) ? r.cstr(data, n) : '?';
                    data += n; dataSize -= n;
                }
                const member = { name, size: dataSize, date, mode, offset: at, data };
                if ((name === '/' || name === '//' || name === '/SYM64/' || name === '__.SYMDEF' || name === '__.SYMDEF SORTED' || name === '__.SYMDEF_64')) member.special = name;
                members.push(member);
                if (name === '//') longNames = { at: data, size: dataSize };
                else if (name === '/' && !symbolIndex) symbolIndex = member;
                else if ((name === '__.SYMDEF' || name === '__.SYMDEF SORTED') && !symbolIndex) symbolIndex = member;
                at = data + dataSize;
                if (at % 2) at++;
                if (thin && !member.special) at = data;
            }
        });
        for (const mem of members) {
            const ref = /^\/(\d+)$/.exec(mem.name);
            if (ref && longNames) {
                const o = longNames.at + parseInt(ref[1], 10);
                if (parseInt(ref[1], 10) < longNames.size && r.has(o, 1)) mem.name = r.cstr(o, 512).replace(/\/$/, '');
            } else if (mem.name.endsWith('/') && mem.name.length > 1) mem.name = mem.name.slice(0, -1);
        }
        const real = members.filter((x) => !x.special);
        U.addSummary(m, 'Members', String(real.length));
        U.addSummary(m, 'Total member data', U.formatSize(real.reduce((a, x) => a + x.size, 0)));
        U.addTable(m, 'members', 'Members', ['Name', 'Size', 'Modified', 'Mode', 'Header offset'],
            real.map((x) => [x.name, String(x.size), Number.isFinite(x.date) && x.date > 0 ? U.isoTime(x.date) : '-', x.mode || '-', U.hex(x.offset)]));
        const imports = [];
        for (const mem of real.slice(0, 5000)) {
            try { if (mem.size >= 20 && r.u16(mem.data) === 0 && r.u16(mem.data + 2) === 0xffff) imports.push(importMember(r, mem)); } catch { /* a damaged member is skipped; the member list above still shows it */ }
        }
        if (imports.length) {
            U.addSummary(m, 'Windows import entries', String(imports.length));
            U.addTable(m, 'imports', 'Import library entries', ['Symbol', 'DLL', 'Kind', 'Name type', 'Hint or ordinal'], imports);
        }
        if (symbolIndex) U.guarded(m, 'The symbol index', () => symbols(m, r, symbolIndex, real));
        else if (!imports.length) m.notes.push('This archive has no symbol index.');
        if (thin) m.notes.push('A thin archive stores only member names; the contents are separate files.');
        return m;
    }

    function importMember(r, mem) {
        const o = mem.data;
        const flags = r.u16(o + 18);
        const strings = r.cstr(o + 20, 512);
        const dll = r.cstr(o + 20 + strings.length + 1, 256);
        return [strings, dll, IMPORT_TYPES[flags & 3] || '?', NAME_TYPES[(flags >> 2) & 7] || '?', String(r.u16(o + 16))];
    }

    function symbols(m, r, idx, real) {
        const rows = [];
        const owner = new Map(real.map((x) => [x.offset, x.name]));
        const o = idx.data;
        if (idx.name === '/' || idx.name === '/SYM64/') {
            const big = r.withEndian(false);
            const count = big.u32(o);
            let p = o + 4 + count * 4;
            for (let i = 0; i < Math.min(count, LIMITS.symbols) && p < o + idx.size; i++) {
                const name = r.cstr(p, 512);
                rows.push([name, owner.get(big.u32(o + 4 + i * 4)) || '?']);
                p += name.length + 1;
            }
        } else {
            const bytesLen = r.u32(o);
            const count = Math.floor(bytesLen / 8);
            const strBase = o + 4 + bytesLen + 4;
            for (let i = 0; i < Math.min(count, LIMITS.symbols); i++) {
                const strx = r.u32(o + 4 + i * 8);
                rows.push([r.cstr(strBase + strx, 512), owner.get(r.u32(o + 8 + i * 8)) || '?']);
            }
        }
        U.addSummary(m, 'Symbols in index', String(rows.length));
        U.addTable(m, 'symbols', 'Symbol index', ['Symbol', 'Member'], rows);
    }

    const isPdb = (bytes) => U.startsWith(bytes, 'Microsoft C/C++ MSF 7.00') || U.startsWith(bytes, MSF2) || U.startsWith(bytes, 'BSJB');

    function parsePdb(bytes) {
        const r = U.reader(bytes);
        if (U.startsWith(bytes, 'BSJB')) return portable(bytes);
        if (U.startsWith(bytes, MSF2)) {
            const m = U.newModel('PDB (old MSF 2.00 container)');
            U.addSummary(m, 'Format', 'Microsoft program database 2.00 (Visual C++ 4 and older)');
            m.notes.push('The streams of this old format are not decoded.');
            return m;
        }
        const m = U.newModel('PDB (MSF 7.00 container)');
        if (bytes.length < 56 || !U.startsWith(bytes, 'Microsoft C/C++ MSF 7.00')) throw new U.BinError('This is not a PDB file: the MSF signature is missing.');
        const blockSize = r.u32(32);
        const numBlocks = r.u32(40);
        const dirBytes = r.u32(44);
        const mapAddr = r.u32(52);
        U.addSummary(m, 'Block size', blockSize + ' bytes');
        U.addSummary(m, 'Blocks', numBlocks + ' (' + U.formatSize(numBlocks * blockSize) + ' expected)');
        if (numBlocks * blockSize !== bytes.length) m.notes.push('The file is ' + bytes.length + ' bytes but the header describes ' + numBlocks * blockSize + ' bytes; it may be truncated or only partly read.');
        if (![512, 1024, 2048, 4096, 8192].includes(blockSize)) throw new U.BinError('the block size ' + blockSize + ' is not valid.');
        if (dirBytes > LIMITS.directoryBytes) throw new U.BinError('the stream directory claims ' + dirBytes + ' bytes, more than the safety limit.');
        if (dirBytes < 4) {
            m.notes.push('The header lists no stream directory (' + dirBytes + ' bytes), so there are no streams to show.');
            return m;
        }
        const dirBlocks = Math.ceil(dirBytes / blockSize);
        const dir = new Uint8Array(dirBlocks * blockSize);
        const readBlocks = (list, into) => {
            list.forEach((b, i) => { into.set(r.slice(b * blockSize, blockSize), i * blockSize); });
        };
        U.guarded(m, 'The stream directory', () => {
            const map = [];
            for (let i = 0; i < dirBlocks; i++) map.push(r.u32(mapAddr * blockSize + i * 4));
            readBlocks(map, dir);
            const d = U.reader(dir.subarray(0, dirBytes));
            const count = d.u32(0);
            if (count > LIMITS.streams) throw new U.BinError('the file claims ' + count + ' streams.');
            const sizes = [];
            for (let i = 0; i < count; i++) { const s = d.u32(4 + i * 4); sizes.push(s === 0xffffffff ? -1 : s); }
            let p = 4 + count * 4;
            const blocks = [];
            for (let i = 0; i < count; i++) {
                const n = sizes[i] < 0 ? 0 : Math.ceil(sizes[i] / blockSize);
                const list = [];
                for (let k = 0; k < n; k++) list.push(d.u32(p + k * 4));
                blocks.push(list);
                p += n * 4;
            }
            U.addSummary(m, 'Streams', String(count));
            U.addTable(m, 'streams', 'Streams', ['#', 'Role', 'Size', 'Blocks'], sizes.map((s, i) => [String(i), STREAMS[i] || '(named stream, not decoded)', s < 0 ? 'deleted' : String(s), String(blocks[i].length)]));
            if (sizes[1] >= 28) {
                const info = new Uint8Array(sizes[1]);
                readBlocks(blocks[1].slice(0, Math.ceil(sizes[1] / blockSize)), info.subarray(0, Math.min(info.length, blocks[1].length * blockSize)));
                const pi = U.reader(info);
                const g = Array.from(info.subarray(12, 28)).map((b) => b.toString(16).padStart(2, '0'));
                const guid = [g.slice(0, 4).reverse().join(''), g.slice(4, 6).reverse().join(''), g.slice(6, 8).reverse().join(''), g.slice(8, 10).join(''), g.slice(10).join('')].join('-');
                U.addSummary(m, 'PDB version', String(pi.u32(0)));
                U.addSummary(m, 'Signature (time)', U.isoTime(pi.u32(4)));
                U.addSummary(m, 'Age', String(pi.u32(8)));
                U.addSummary(m, 'GUID', guid);
            }
        });
        m.notes.push('Symbols, types and source line data inside the streams are not decoded.');
        return m;
    }

    function portable(bytes) {
        const m = U.newModel('Portable PDB (.NET metadata)');
        const r = U.reader(bytes);
        U.addSummary(m, 'Metadata version', r.u16(4) + '.' + r.u16(6));
        const vlen = r.u32(12);
        U.addSummary(m, 'Version string', r.cstr(16, Math.min(vlen, 256)));
        const base = 16 + vlen;
        const n = r.u16(base + 2);
        const rows = [];
        let p = base + 4;
        for (let i = 0; i < Math.min(n, 32); i++) {
            const name = r.cstr(p + 8, 32);
            rows.push([name, U.hex(r.u32(p)), String(r.u32(p + 4))]);
            p += 8 + ((name.length + 1 + 3) & ~3);
        }
        U.addTable(m, 'streams', 'Metadata streams', ['Name', 'Offset', 'Size'], rows);
        m.notes.push('Tables inside the metadata streams are not decoded.');
        return m;
    }

    return { isArchive, isPdb, parseArchive, parsePdb };
});
