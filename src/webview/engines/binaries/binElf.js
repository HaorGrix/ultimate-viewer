/* ELF (so, elf, o, core, and extensionless executables): header, program headers, section headers, symbols, dynamic
 * libraries and a summary of core file notes. Nothing is executed or disassembled. Pure; window.UVBinElf or require. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./binUtil.js'));
    else root.UVBinElf = factory(root.UVBinUtil);
})(typeof self !== 'undefined' ? self : this, function (U) {
    'use strict';

    const TYPES = { 0: 'none', 1: 'relocatable object', 2: 'executable', 3: 'shared object or PIE executable', 4: 'core dump' };
    const MACHINES = {
        0: 'none', 2: 'SPARC', 3: 'x86', 8: 'MIPS', 20: 'PowerPC', 21: 'PowerPC 64', 22: 'S390', 40: 'ARM', 42: 'SuperH', 43: 'SPARC V9', 50: 'IA-64',
        62: 'x86-64', 183: 'AArch64', 243: 'RISC-V', 247: 'eBPF', 258: 'LoongArch',
    };
    const OSABI = { 0: 'System V', 1: 'HP-UX', 2: 'NetBSD', 3: 'GNU/Linux', 6: 'Solaris', 9: 'FreeBSD', 12: 'OpenBSD', 97: 'ARM EABI', 255: 'standalone' };
    const PT = { 0: 'NULL', 1: 'LOAD', 2: 'DYNAMIC', 3: 'INTERP', 4: 'NOTE', 5: 'SHLIB', 6: 'PHDR', 7: 'TLS', 0x6474e550: 'GNU_EH_FRAME', 0x6474e551: 'GNU_STACK', 0x6474e552: 'GNU_RELRO', 0x6474e553: 'GNU_PROPERTY' };
    const PF = [[4, 'R'], [2, 'W'], [1, 'X']];
    const SHT = { 0: 'NULL', 1: 'PROGBITS', 2: 'SYMTAB', 3: 'STRTAB', 4: 'RELA', 5: 'HASH', 6: 'DYNAMIC', 7: 'NOTE', 8: 'NOBITS', 9: 'REL', 11: 'DYNSYM', 14: 'INIT_ARRAY', 15: 'FINI_ARRAY', 0x6ffffff6: 'GNU_HASH', 0x6ffffffd: 'VERDEF', 0x6ffffffe: 'VERNEED', 0x6fffffff: 'VERSYM' };
    const SHF = [[1, 'write'], [2, 'alloc'], [4, 'exec'], [0x10, 'merge'], [0x20, 'strings'], [0x200, 'tls']];
    const SYM_TYPES = { 0: 'NOTYPE', 1: 'OBJECT', 2: 'FUNC', 3: 'SECTION', 4: 'FILE', 5: 'COMMON', 6: 'TLS', 10: 'GNU_IFUNC' };
    const SYM_BIND = { 0: 'LOCAL', 1: 'GLOBAL', 2: 'WEAK', 10: 'GNU_UNIQUE' };
    const SYM_VIS = { 0: 'default', 1: 'internal', 2: 'hidden', 3: 'protected' };
    const DT_NAMES = { 1: 'Needed library', 14: 'Shared object name', 15: 'Search path (RPATH)', 29: 'Search path (RUNPATH)' };
    const LIMITS = { phdrs: 512, shdrs: 4096, symbols: 20000, dynamic: 4096, notes: 4096, files: 4000 };

    function isElf(bytes) {
        return bytes.length >= 20 && bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46;
    }

    function parse(bytes) {
        const m = U.newModel('ELF');
        if (!isElf(bytes)) throw new U.BinError('This is not an ELF file: the "\\x7fELF" signature is missing.');
        const is64 = bytes[4] === 2;
        const le = bytes[5] !== 2;
        const r = U.reader(bytes, le);
        const type = r.u16(16);
        const machine = r.u16(18);
        let o = 24;
        const entry = r.addr(o, is64); o += is64 ? 8 : 4;
        const phoff = r.word(o, is64); o += is64 ? 8 : 4;
        const shoff = r.word(o, is64); o += is64 ? 8 : 4;
        const flags = r.u32(o); o += 4;
        o += 2;
        const phentsize = r.u16(o); const phnum = r.u16(o + 2); const shentsize = r.u16(o + 4); const shnum = r.u16(o + 6); const shstrndx = r.u16(o + 8);
        U.addSummary(m, 'Class', is64 ? '64-bit' : bytes[4] === 1 ? '32-bit' : 'unknown (' + bytes[4] + ')');
        U.addSummary(m, 'Byte order', le ? 'little endian' : 'big endian');
        U.addSummary(m, 'Type', (TYPES[type] || 'unknown') + ' (' + type + ')');
        U.addSummary(m, 'Machine', (MACHINES[machine] || 'unknown') + ' (' + machine + ')');
        U.addSummary(m, 'OS ABI', (OSABI[bytes[7]] || 'unknown') + ' (' + bytes[7] + '), ABI version ' + bytes[8]);
        U.addSummary(m, 'Entry point', entry);
        U.addSummary(m, 'Flags', U.hex(flags));
        U.addSummary(m, 'Program headers', phnum + ' at offset ' + U.hex(phoff));
        U.addSummary(m, 'Section headers', shnum + ' at offset ' + U.hex(shoff));

        const phdrs = [];
        U.guarded(m, 'The program headers', () => {
            const minSize = is64 ? 56 : 32;
            if (phnum && phentsize < minSize) throw new U.BinError('the program header size ' + phentsize + ' is too small.');
            for (let i = 0; i < Math.min(phnum, LIMITS.phdrs); i++) {
                const b = phoff + i * phentsize;
                const p = is64
                    ? { type: r.u32(b), flags: r.u32(b + 4), offset: r.u64(b + 8), vaddr: r.addr(b + 16, true), paddr: r.addr(b + 24, true), filesz: r.u64(b + 32), memsz: r.u64(b + 40), align: r.u64(b + 48) }
                    : { type: r.u32(b), offset: r.u32(b + 4), vaddr: r.addr(b + 8, false), paddr: r.addr(b + 12, false), filesz: r.u32(b + 16), memsz: r.u32(b + 20), flags: r.u32(b + 24), align: r.u32(b + 28) };
                phdrs.push(p);
            }
        });
        U.addTable(m, 'segments', 'Program headers (segments)', ['Type', 'Flags', 'Offset', 'Virtual address', 'File size', 'Memory size', 'Align'],
            phdrs.map((p) => [PT[p.type] || U.hex(p.type), U.flagNames(p.flags, PF).replace(/ \| /g, ''), U.hex(p.offset), p.vaddr, U.hex(p.filesz), U.hex(p.memsz), U.hex(p.align)]));
        const interp = phdrs.find((p) => p.type === 3);
        if (interp && r.has(interp.offset, 1)) U.addSummary(m, 'Interpreter', r.cstr(interp.offset, 256));

        const sections = [];
        U.guarded(m, 'The section headers', () => {
            const minSize = is64 ? 64 : 40;
            if (!shoff || !shnum) return;
            if (shentsize < minSize) throw new U.BinError('the section header size ' + shentsize + ' is too small.');
            for (let i = 0; i < Math.min(shnum, LIMITS.shdrs); i++) {
                const b = shoff + i * shentsize;
                sections.push(is64
                    ? { nameOff: r.u32(b), type: r.u32(b + 4), flags: r.u64(b + 8), addr: r.addr(b + 16, true), offset: r.u64(b + 24), size: r.u64(b + 32), link: r.u32(b + 40), info: r.u32(b + 44), entsize: r.u64(b + 56) }
                    : { nameOff: r.u32(b), type: r.u32(b + 4), flags: r.u32(b + 8), addr: r.addr(b + 12, false), offset: r.u32(b + 16), size: r.u32(b + 20), link: r.u32(b + 24), info: r.u32(b + 28), entsize: r.u32(b + 36) });
            }
        });
        const strAt = (sec, index) => (sec && sec.type !== 8 && r.has(sec.offset + index, 1) && index < sec.size ? r.cstr(sec.offset + index, 256) : '');
        const shstr = sections[shstrndx];
        sections.forEach((s) => { s.name = strAt(shstr, s.nameOff); });
        U.addTable(m, 'sections', 'Section headers', ['#', 'Name', 'Type', 'Flags', 'Address', 'Offset', 'Size', 'Link', 'Entry size'],
            sections.map((s, i) => [String(i), s.name || '(none)', SHT[s.type] || U.hex(s.type), U.flagNames(s.flags > 0xffffffff ? 0 : s.flags, SHF), s.addr, U.hex(s.offset), U.hex(s.size), String(s.link), String(s.entsize)]));
        const buildId = [];
        U.guarded(m, 'The symbol tables', () => {
            for (const s of sections) {
                if (s.type !== 2 && s.type !== 11) continue;
                const strtab = sections[s.link];
                const entsize = s.entsize || (is64 ? 24 : 16);
                const count = Math.min(Math.floor(s.size / entsize), LIMITS.symbols);
                const rows = [];
                for (let i = 0; i < count; i++) {
                    const b = s.offset + i * entsize;
                    const nameOff = r.u32(b);
                    const info = is64 ? r.u8(b + 4) : r.u8(b + 12);
                    const other = is64 ? r.u8(b + 5) : r.u8(b + 13);
                    const shndx = is64 ? r.u16(b + 6) : r.u16(b + 14);
                    const value = is64 ? r.addr(b + 8, true) : r.addr(b + 4, false);
                    const size = is64 ? r.u64(b + 16) : r.u32(b + 8);
                    rows.push([strAt(strtab, nameOff) || '(none)', value, String(size), SYM_TYPES[info & 15] || String(info & 15), SYM_BIND[info >> 4] || String(info >> 4), SYM_VIS[other & 3] || '-', shndx === 0 ? 'undefined' : shndx === 0xfff1 ? 'absolute' : String(shndx)]);
                }
                U.addTable(m, s.type === 2 ? 'symbols' : 'dynsyms', s.type === 2 ? 'Symbols' : 'Dynamic symbols', ['Name', 'Value', 'Size', 'Type', 'Binding', 'Visibility', 'Section'], rows);
                if (Math.floor(s.size / entsize) > LIMITS.symbols) m.notes.push('Only the first ' + LIMITS.symbols + ' symbols of ' + (s.type === 2 ? 'the symbol table' : 'the dynamic symbol table') + ' are read.');
            }
        });

        U.guarded(m, 'The dynamic section', () => {
            const dyn = sections.find((s) => s.type === 6);
            let at = dyn ? dyn.offset : -1;
            let size = dyn ? dyn.size : 0;
            let strtab = dyn ? sections[dyn.link] : null;
            if (!dyn) {
                const p = phdrs.find((x) => x.type === 2);
                if (!p) return;
                at = p.offset; size = p.filesz;
                strtab = sections.find((s) => s.type === 3 && s.name === '.dynstr') || null;
            }
            if (!strtab) { m.notes.push('Dynamic library names need section headers, which this file does not have.'); return; }
            const rows = [];
            const step = is64 ? 16 : 8;
            for (let i = 0; i < Math.min(Math.floor(size / step), LIMITS.dynamic); i++) {
                const tag = is64 ? r.u64(at + i * step) : r.u32(at + i * step);
                if (tag === 0) break;
                if (DT_NAMES[tag]) rows.push([DT_NAMES[tag], strAt(strtab, is64 ? r.u64(at + i * step + 8) : r.u32(at + i * step + 4))]);
            }
            U.addTable(m, 'libraries', 'Dynamic libraries and search paths', ['Kind', 'Value'], rows);
            const needed = rows.filter((x) => x[0] === 'Needed library').map((x) => x[1]);
            U.addSummary(m, 'Needed libraries', needed.length ? needed.length + ': ' + needed.join(', ') : 'none');
        });

        U.guarded(m, 'The notes', () => notes(m, r, phdrs, sections, is64, type === 4, buildId));
        if (buildId.length) U.addSummary(m, 'Build ID', buildId[0]);
        if (!sections.length && type !== 4) m.notes.push('This file has no section headers (stripped or truncated), so symbol and library lists may be missing.');
        return m;
    }

    function notes(m, r, phdrs, sections, is64, isCore, buildId) {
        const rows = [];
        const ranges = phdrs.filter((p) => p.type === 4).map((p) => [p.offset, p.filesz]);
        if (!ranges.length) sections.filter((s) => s.type === 7).forEach((s) => ranges.push([s.offset, s.size]));
        let threads = 0;
        const files = [];
        let procName = '';
        let signal = '';
        for (const [start, length] of ranges) {
            let at = start;
            const end = Math.min(start + length, r.size);
            while (at + 12 <= end && rows.length < LIMITS.notes) {
                const namesz = r.u32(at); const descsz = r.u32(at + 4); const type = r.u32(at + 8);
                const nameAt = at + 12;
                const descAt = nameAt + ((namesz + 3) & ~3);
                if (descAt + descsz > end) break;
                const name = r.cstr(nameAt, Math.min(namesz, 64));
                rows.push([name || '(none)', U.hex(type), String(descsz)]);
                if (name === 'GNU' && type === 3) buildId.push(Array.from(r.slice(descAt, Math.min(descsz, 64))).map((b) => b.toString(16).padStart(2, '0')).join(''));
                if (isCore && name === 'CORE') {
                    if (type === 1) {
                        threads++;
                        if (is64 && descsz >= 36 && !signal) signal = String(r.u16(descAt + 12));
                    } else if (type === 3 && !procName) {
                        const fname = is64 ? descAt + 40 : descAt + 28;
                        if (descsz >= (is64 ? 56 : 44)) procName = r.cstr(fname, 16) + (r.cstr(fname + 16, 80) ? ' (' + r.cstr(fname + 16, 80) + ')' : '');
                    } else if (type === 0x46494c45 && descsz >= 16) {
                        const w = is64 ? 8 : 4;
                        const count = Math.min(r.word(descAt, is64), LIMITS.files);
                        let p = descAt + 2 * w + count * 3 * w;
                        for (let i = 0; i < count && p < descAt + descsz; i++) {
                            const s = r.cstr(p, 512);
                            files.push([s, r.addr(descAt + 2 * w + i * 3 * w, is64), r.addr(descAt + 2 * w + i * 3 * w + w, is64)]);
                            p += s.length + 1;
                        }
                    }
                }
                at = descAt + ((descsz + 3) & ~3);
            }
        }
        U.addTable(m, 'notes', 'Notes', ['Owner', 'Type', 'Data size'], rows);
        if (isCore) {
            U.addSummary(m, 'Core: threads', threads ? String(threads) : 'no thread notes found');
            if (procName) U.addSummary(m, 'Core: process', procName);
            if (signal) U.addSummary(m, 'Core: signal of first thread', signal);
            U.addTable(m, 'mappedfiles', 'Core: mapped files', ['File', 'Start', 'End'], files);
            m.notes.push('Memory contents and registers of a core file are not decoded.');
        }
    }

    return { isElf, parse };
});
