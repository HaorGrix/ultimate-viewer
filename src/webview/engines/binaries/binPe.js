/* Portable Executable (exe, dll, sys, ocx, efi): DOS and COFF headers, optional header, data directories, sections with
 * entropy, imports, delay imports, exports, the resource tree, the debug record and whether a signature is present.
 * Nothing is executed or disassembled, and the signature is not verified. Pure; loaded as window.UVBinPe or by require. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./binUtil.js'));
    else root.UVBinPe = factory(root.UVBinUtil);
})(typeof self !== 'undefined' ? self : this, function (U) {
    'use strict';

    const MACHINES = {
        0x0: 'any', 0x14c: 'x86 (i386)', 0x166: 'MIPS R4000', 0x1c0: 'ARM', 0x1c4: 'ARM Thumb-2', 0x200: 'Itanium', 0x8664: 'x86-64 (AMD64)',
        0xaa64: 'ARM64', 0x5032: 'RISC-V 32', 0x5064: 'RISC-V 64', 0xebc: 'EFI byte code', 0x6264: 'LoongArch 64', 0x1c2: 'ARM Thumb',
    };
    const SUBSYSTEMS = {
        0: 'unknown', 1: 'native', 2: 'Windows GUI', 3: 'Windows console', 5: 'OS/2 console', 7: 'POSIX console', 9: 'Windows CE GUI',
        10: 'EFI application', 11: 'EFI boot driver', 12: 'EFI runtime driver', 13: 'EFI ROM', 14: 'Xbox', 16: 'Windows boot application',
    };
    const FILE_FLAGS = [[1, 'relocs stripped'], [2, 'executable'], [4, 'line numbers stripped'], [8, 'symbols stripped'], [0x20, 'large address aware'],
        [0x100, '32-bit machine'], [0x200, 'debug stripped'], [0x1000, 'system file'], [0x2000, 'DLL'], [0x4000, 'uniprocessor only']];
    const DLL_FLAGS = [[0x20, 'high entropy ASLR'], [0x40, 'dynamic base (ASLR)'], [0x80, 'force integrity'], [0x100, 'NX compatible'], [0x200, 'no isolation'],
        [0x400, 'no SEH'], [0x800, 'no bind'], [0x1000, 'app container'], [0x2000, 'WDM driver'], [0x4000, 'control flow guard'], [0x8000, 'terminal server aware']];
    const SECTION_FLAGS = [[0x20, 'code'], [0x40, 'initialised data'], [0x80, 'uninitialised data'], [0x02000000, 'discardable'], [0x04000000, 'not cached'],
        [0x10000000, 'shared'], [0x20000000, 'execute'], [0x40000000, 'read'], [0x80000000, 'write']];
    const DIRECTORIES = ['Export', 'Import', 'Resource', 'Exception', 'Certificate', 'Base relocation', 'Debug', 'Architecture', 'Global pointer', 'TLS',
        'Load config', 'Bound import', 'Import address table', 'Delay import', 'CLR runtime header', 'Reserved'];
    const RESOURCE_TYPES = {
        1: 'cursor', 2: 'bitmap', 3: 'icon', 4: 'menu', 5: 'dialog', 6: 'string table', 7: 'font directory', 8: 'font', 9: 'accelerator', 10: 'RCDATA',
        11: 'message table', 12: 'cursor group', 14: 'icon group', 16: 'version', 17: 'dialog include', 19: 'plug and play', 20: 'VXD', 21: 'animated cursor',
        22: 'animated icon', 23: 'HTML', 24: 'manifest',
    };
    const LIMITS = { dlls: 300, functions: 20000, resources: 3000, depth: 4, sections: 96 };

    function isPe(bytes) {
        if (bytes.length < 0x40 || bytes[0] !== 0x4d || bytes[1] !== 0x5a) return false;
        const r = U.reader(bytes);
        const at = r.u32(0x3c);
        return r.has(at, 4) && r.u32(at) === 0x4550;
    }

    function parse(bytes) {
        const m = U.newModel('Portable Executable (PE)');
        const r = U.reader(bytes);
        if (bytes.length < 0x40 || r.u16(0) !== 0x5a4d) throw new U.BinError('This is not a PE file: the "MZ" signature is missing.');
        const peAt = r.u32(0x3c);
        if (!r.has(peAt, 24) || r.u32(peAt) !== 0x4550) {
            U.addSummary(m, 'Format', 'DOS executable (MZ) without a PE header');
            m.notes.push('No "PE" signature was found where the DOS header points, so this is a plain DOS program or a damaged file.');
            return m;
        }
        const machine = r.u16(peAt + 4);
        const nSections = r.u16(peAt + 6);
        const stamp = r.u32(peAt + 8);
        const optSize = r.u16(peAt + 20);
        const chars = r.u16(peAt + 22);
        const optAt = peAt + 24;
        U.addSummary(m, 'Machine', (MACHINES[machine] || 'unknown') + ' (' + U.hex(machine, 4) + ')');
        U.addSummary(m, 'Type', chars & 0x2000 ? 'DLL (library)' : 'Executable');
        U.addSummary(m, 'Characteristics', U.flagNames(chars, FILE_FLAGS));
        U.addSummary(m, 'Compiled (header timestamp)', U.isoTime(stamp));
        if ((stamp > 0 && stamp < 0x10000000) || stamp >= 0x80000000) m.notes.push('The timestamp looks like a reproducible-build hash, not a real date.');
        if (nSections > LIMITS.sections) m.notes.push('The header claims ' + nSections + ' sections; only the first ' + LIMITS.sections + ' are read.');

        let is64 = false;
        let dirs = [];
        if (optSize >= 2 && r.has(optAt, 2)) {
            const magic = r.u16(optAt);
            is64 = magic === 0x20b;
            if (magic !== 0x10b && magic !== 0x20b && magic !== 0x107) m.notes.push('The optional header magic ' + U.hex(magic, 4) + ' is unknown; its fields are not decoded.');
            else U.guarded(m, 'The optional header', () => { dirs = optional(m, r, optAt, optSize, is64); });
        }

        const sections = [];
        U.guarded(m, 'The section table', () => {
            const at = optAt + optSize;
            for (let i = 0; i < Math.min(nSections, LIMITS.sections); i++) {
                const o = at + i * 40;
                const rawSize = r.u32(o + 16);
                const rawPtr = r.u32(o + 20);
                const entropy = r.has(rawPtr, Math.min(rawSize, 1)) ? U.entropy(bytes.subarray(rawPtr, Math.min(bytes.length, rawPtr + rawSize))) : 0;
                sections.push({ name: r.ascii(o, 8).replace(/\.+$/, ''), vsize: r.u32(o + 8), vaddr: r.u32(o + 12), rawSize, rawPtr, flags: r.u32(o + 36), entropy });
            }
        });
        U.addTable(m, 'sections', 'Sections', ['Name', 'Virtual size', 'Virtual address', 'Raw size', 'Raw offset', 'Entropy (bits per byte)', 'Flags'],
            sections.map((s) => [s.name, U.hex(s.vsize), U.hex(s.vaddr), U.hex(s.rawSize), U.hex(s.rawPtr), s.entropy.toFixed(2), U.flagNames(s.flags, SECTION_FLAGS)]));
        if (sections.some((s) => s.entropy > 7.2 && s.rawSize > 1024)) m.notes.push('A section has entropy above 7.2, which usually means packed or encrypted data.');

        const toOffset = (rva) => {
            for (const s of sections) {
                const span = Math.max(s.vsize, s.rawSize);
                if (rva >= s.vaddr && rva < s.vaddr + span) { const off = s.rawPtr + (rva - s.vaddr); return rva - s.vaddr < s.rawSize ? off : -1; }
            }
            return rva < 0x400 ? rva : -1;
        };
        const str = (rva, max) => { const o = toOffset(rva); return o < 0 ? '' : r.cstr(o, max || 256); };

        const dirTable = dirs.map((d, i) => [DIRECTORIES[i] || 'Directory ' + i, d.rva ? U.hex(d.rva) : '-', d.size ? U.hex(d.size) : '-']).filter((row) => row[1] !== '-' || row[2] !== '-');
        U.addTable(m, 'directories', 'Data directories', ['Directory', 'Address (RVA)', 'Size'], dirTable);

        const dir = (i) => (dirs[i] && dirs[i].rva ? dirs[i] : null);
        if (dirs[4] && dirs[4].size) U.addSummary(m, 'Signature', 'Present (an Authenticode certificate table of ' + dirs[4].size + ' bytes). It is not verified here.');
        else U.addSummary(m, 'Signature', 'Not present');
        if (dir(14)) U.addSummary(m, '.NET', 'Managed assembly (it has a CLR runtime header). Metadata is not decoded.');

        if (dir(1)) U.guarded(m, 'The import table', () => imports(m, r, dir(1), is64, toOffset, str, false));
        if (dir(13)) U.guarded(m, 'The delay import table', () => imports(m, r, dir(13), is64, toOffset, str, true));
        if (dir(0)) U.guarded(m, 'The export table', () => exports_(m, r, dir(0), toOffset, str));
        if (dir(2)) U.guarded(m, 'The resource tree', () => resources(m, r, dir(2), toOffset));
        if (dir(6)) U.guarded(m, 'The debug directory', () => debugInfo(m, r, dir(6), toOffset));
        return m;
    }

    function optional(m, r, at, size, is64) {
        U.addSummary(m, 'Format', is64 ? 'PE32+ (64-bit)' : 'PE32 (32-bit)');
        U.addSummary(m, 'Linker version', r.u8(at + 2) + '.' + r.u8(at + 3));
        U.addSummary(m, 'Entry point (RVA)', U.hex(r.u32(at + 16)));
        const base = is64 ? r.addr(at + 24, true) : r.addr(at + 28, false);
        U.addSummary(m, 'Preferred image base', base);
        const o = at + 32;
        U.addSummary(m, 'Section alignment', U.hex(r.u32(o)));
        U.addSummary(m, 'File alignment', U.hex(r.u32(o + 4)));
        U.addSummary(m, 'OS version', r.u16(o + 8) + '.' + r.u16(o + 10));
        U.addSummary(m, 'Subsystem version', r.u16(o + 16) + '.' + r.u16(o + 18));
        U.addSummary(m, 'Size of image', U.formatSize(r.u32(o + 24)));
        U.addSummary(m, 'Checksum', U.hex(r.u32(o + 32), 8));
        const sub = r.u16(o + 36);
        U.addSummary(m, 'Subsystem', (SUBSYSTEMS[sub] || 'unknown') + ' (' + sub + ')');
        U.addSummary(m, 'DLL characteristics', U.flagNames(r.u16(o + 38), DLL_FLAGS));
        const dirsAt = at + (is64 ? 112 : 96);
        const count = Math.min(r.u32(dirsAt - 4), 16);
        const dirs = [];
        for (let i = 0; i < count && dirsAt + i * 8 + 8 <= at + size; i++) dirs.push({ rva: r.u32(dirsAt + i * 8), size: r.u32(dirsAt + i * 8 + 4) });
        return dirs;
    }

    function imports(m, r, d, is64, toOffset, str, delay) {
        const start = toOffset(d.rva);
        if (start < 0) throw new U.BinError('the table points outside the file.');
        const step = delay ? 32 : 20;
        const rows = [];
        const libs = [];
        let functions = 0;
        for (let i = 0; i < LIMITS.dlls; i++) {
            const o = start + i * step;
            if (!r.has(o, step)) break;
            const nameRva = r.u32(o + (delay ? 4 : 12));
            const thunkRva = delay ? r.u32(o + 16) : (r.u32(o) || r.u32(o + 16));
            if (!nameRva && !thunkRva) break;
            const dll = str(nameRva, 128) || '(unreadable name)';
            libs.push(dll);
            const names = [];
            let t = toOffset(thunkRva);
            const size = is64 ? 8 : 4;
            for (let n = 0; t >= 0 && r.has(t, size) && functions < LIMITS.functions; n++, t += size) {
                const entry = is64 ? r.u64(t) : r.u32(t);
                if (entry === 0) break;
                functions++;
                const byOrdinal = is64 ? entry >= 2 ** 63 : (entry & 0x80000000) !== 0;
                names.push(byOrdinal ? 'ordinal ' + (entry % 65536) : str(entry + 2, 200) || '(unreadable)');
            }
            for (const n of names) rows.push([dll, n]);
            if (!names.length) rows.push([dll, '(no function list)']);
        }
        U.addTable(m, delay ? 'delayimports' : 'imports', delay ? 'Delay-loaded imports' : 'Imports', ['Library', 'Function'], rows);
        U.addSummary(m, delay ? 'Delay-loaded libraries' : 'Imported libraries', libs.length ? libs.length + ': ' + libs.slice(0, 12).join(', ') + (libs.length > 12 ? ', ...' : '') : 'none');
        if (functions >= LIMITS.functions) m.notes.push('Imports stop at ' + LIMITS.functions + ' functions.');
    }

    function exports_(m, r, d, toOffset, str) {
        const o = toOffset(d.rva);
        if (o < 0) throw new U.BinError('the table points outside the file.');
        const nFuncs = r.u32(o + 20);
        const nNames = r.u32(o + 24);
        const funcs = toOffset(r.u32(o + 28));
        const names = toOffset(r.u32(o + 32));
        const ords = toOffset(r.u32(o + 36));
        const base = r.u32(o + 16);
        U.addSummary(m, 'Export name', str(r.u32(o + 12), 128) || 'none');
        U.addSummary(m, 'Exported functions', nFuncs + ' (' + nNames + ' by name)');
        const rows = [];
        const named = new Set();
        for (let i = 0; i < Math.min(nNames, U.MAX_ROWS) && names >= 0 && ords >= 0 && r.has(names + i * 4, 4) && r.has(ords + i * 2, 2); i++) {
            const idx = r.u16(ords + i * 2);
            named.add(idx);
            if (funcs < 0 || !r.has(funcs + idx * 4, 4)) continue;
            const rva = r.u32(funcs + idx * 4);
            const inside = rva >= d.rva && rva < d.rva + d.size;
            rows.push([str(r.u32(names + i * 4), 200), String(base + idx), inside ? 'forwarded to ' + str(rva, 200) : U.hex(rva)]);
        }
        for (let i = 0; i < Math.min(nFuncs, U.MAX_ROWS) && funcs >= 0 && r.has(funcs + i * 4, 4) && rows.length < U.MAX_ROWS; i++) {
            const rva = r.u32(funcs + i * 4);
            if (!named.has(i) && rva) rows.push(['(no name)', String(base + i), U.hex(rva)]);
        }
        U.addTable(m, 'exports', 'Exports', ['Name', 'Ordinal', 'Address (RVA) or forwarder'], rows);
    }

    function resources(m, r, d, toOffset) {
        const root = toOffset(d.rva);
        if (root < 0) throw new U.BinError('the table points outside the file.');
        const rows = [];
        const counts = {};
        const label = (id, depth, offsetBase) => {
            if (id & 0x80000000) {
                const so = offsetBase + (id & 0x7fffffff);
                if (!r.has(so, 2)) return '?';
                const len = Math.min(r.u16(so), 64);
                let s = '';
                for (let i = 0; i < len && r.has(so + 2 + i * 2, 2); i++) s += String.fromCharCode(r.u16(so + 2 + i * 2));
                return s;
            }
            return depth === 0 ? (RESOURCE_TYPES[id] || 'type ' + id) : String(id);
        };
        const walk = (off, depth, trail) => {
            if (depth >= LIMITS.depth || rows.length >= LIMITS.resources || !r.has(off, 16)) return;
            const n = r.u16(off + 12) + r.u16(off + 14);
            for (let i = 0; i < Math.min(n, 1024) && rows.length < LIMITS.resources; i++) {
                const e = off + 16 + i * 8;
                if (!r.has(e, 8)) return;
                const name = r.u32(e);
                const target = r.u32(e + 4);
                const here = trail.concat(label(name, depth, root));
                if (target & 0x80000000) walk(root + (target & 0x7fffffff), depth + 1, here);
                else {
                    const leaf = root + target;
                    if (!r.has(leaf, 16)) return;
                    const type = here[0];
                    counts[type] = (counts[type] || 0) + 1;
                    rows.push([type, here.slice(1, -1).join(' / ') || '-', here[here.length - 1] || '-', U.hex(r.u32(leaf + 4)), U.hex(r.u32(leaf))]);
                }
            }
        };
        walk(root, 0, []);
        U.addSummary(m, 'Resources', rows.length ? Object.entries(counts).map(([k, v]) => k + ' x' + v).join(', ') : 'none');
        U.addTable(m, 'resources', 'Resources (list only, contents not decoded)', ['Type', 'Name or id', 'Language', 'Size', 'Address (RVA)'], rows);
    }

    function debugInfo(m, r, d, toOffset) {
        const o = toOffset(d.rva);
        if (o < 0) return;
        for (let i = 0; i < Math.min(d.size / 28, 16); i++) {
            const e = o + i * 28;
            if (!r.has(e, 28)) break;
            if (r.u32(e + 12) !== 2) continue;
            const data = r.u32(e + 24);
            if (r.has(data, 24) && r.ascii(data, 4) === 'RSDS') {
                const g = r.slice(data + 4, 16);
                const h = (a, b) => Array.from(g.subarray(a, b)).map((x) => x.toString(16).padStart(2, '0'));
                const guid = [h(0, 4).reverse().join(''), h(4, 6).reverse().join(''), h(6, 8).reverse().join(''), h(8, 10).join(''), h(10, 16).join('')].join('-');
                U.addSummary(m, 'Debug symbols (PDB)', r.cstr(data + 24, 260) + ' (GUID ' + guid + ', age ' + r.u32(data + 20) + ')');
            }
            return;
        }
    }

    return { isPe, parse, MACHINES };
});
