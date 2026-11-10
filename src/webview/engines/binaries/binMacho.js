/* Mach-O (dylib, o, bundles, executables) and fat (universal) binaries: header, load commands, segments and sections,
 * linked libraries, UUID, build version, entry point, symbols and whether a code signature is present. Nothing is
 * executed or disassembled and the signature is not verified. Pure; window.UVBinMacho or require. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./binUtil.js'));
    else root.UVBinMacho = factory(root.UVBinUtil);
})(typeof self !== 'undefined' ? self : this, function (U) {
    'use strict';

    const CPU = { 7: 'x86', 0x01000007: 'x86-64', 12: 'ARM', 0x0100000c: 'ARM64', 0x0200000c: 'ARM64_32', 18: 'PowerPC', 0x01000012: 'PowerPC 64' };
    const FILETYPE = { 1: 'object file', 2: 'executable', 3: 'fixed VM library', 4: 'core file', 5: 'preloaded executable', 6: 'dynamic library', 7: 'dynamic linker', 8: 'bundle', 9: 'dynamic library stub', 10: 'debug symbols (dSYM)', 11: 'kernel extension' };
    const FLAGS = [[1, 'no undefined references'], [2, 'incremental link'], [4, 'dyld link'], [8, 'bind at load'], [0x10, 'prebound'], [0x80, 'two-level namespace'], [0x2000, 'subsections via symbols'], [0x8000, 'weak definitions'], [0x10000, 'binds to weak'], [0x20000, 'allows stack execution'], [0x200000, 'PIE'], [0x2000000, 'app extension safe']];
    const PLATFORM = { 1: 'macOS', 2: 'iOS', 3: 'tvOS', 4: 'watchOS', 5: 'bridgeOS', 6: 'Mac Catalyst', 7: 'iOS simulator', 8: 'tvOS simulator', 9: 'watchOS simulator', 10: 'DriverKit', 11: 'visionOS', 12: 'visionOS simulator' };
    const LC = {
        1: 'SEGMENT', 2: 'SYMTAB', 3: 'SYMSEG', 4: 'THREAD', 5: 'UNIXTHREAD', 11: 'DYSYMTAB', 12: 'LOAD_DYLIB', 13: 'ID_DYLIB', 14: 'LOAD_DYLINKER', 15: 'ID_DYLINKER',
        0x19: 'SEGMENT_64', 0x1b: 'UUID', 0x1d: 'CODE_SIGNATURE', 0x1e: 'SEGMENT_SPLIT_INFO', 0x20: 'LAZY_LOAD_DYLIB', 0x21: 'ENCRYPTION_INFO', 0x22: 'DYLD_INFO', 0x24: 'VERSION_MIN_MACOSX',
        0x25: 'VERSION_MIN_IPHONEOS', 0x26: 'FUNCTION_STARTS', 0x27: 'DYLD_ENVIRONMENT', 0x29: 'DATA_IN_CODE', 0x2a: 'SOURCE_VERSION', 0x2b: 'DYLIB_CODE_SIGN_DRS', 0x2c: 'ENCRYPTION_INFO_64',
        0x2f: 'VERSION_MIN_TVOS', 0x30: 'VERSION_MIN_WATCHOS', 0x32: 'BUILD_VERSION', 0x80000018: 'LOAD_WEAK_DYLIB', 0x8000001c: 'RPATH', 0x8000001f: 'REEXPORT_DYLIB',
        0x80000022: 'DYLD_INFO_ONLY', 0x80000023: 'LOAD_UPWARD_DYLIB', 0x80000028: 'MAIN', 0x80000033: 'DYLD_EXPORTS_TRIE', 0x80000034: 'DYLD_CHAINED_FIXUPS',
    };
    const LIMITS = { commands: 2048, slices: 8, symbols: 20000, sections: 4000, fat: 64 };
    const DYLIB_CMDS = { 12: 'Linked library', 0x80000018: 'Weak library', 0x8000001f: 'Re-exported library', 0x20: 'Lazy library', 0x80000023: 'Upward library', 13: 'This library (install name)' };

    function magicOf(bytes) {
        if (bytes.length < 8) return null;
        const r = U.reader(bytes, false);
        const be = r.u32(0);
        const le = U.reader(bytes, true).u32(0);
        if (be === 0xcafebabe || be === 0xcafebabf) {
            if (r.u32(4) > 30) return null;
            return { kind: 'fat', is64: be === 0xcafebabf };
        }
        if (le === 0xfeedface) return { kind: 'thin', is64: false, little: true };
        if (le === 0xfeedfacf) return { kind: 'thin', is64: true, little: true };
        if (be === 0xfeedface) return { kind: 'thin', is64: false, little: false };
        if (be === 0xfeedfacf) return { kind: 'thin', is64: true, little: false };
        return null;
    }

    const isMacho = (bytes) => magicOf(bytes) !== null;

    function version(v) {
        return ((v >>> 16) & 0xffff) + '.' + ((v >>> 8) & 0xff) + '.' + (v & 0xff);
    }

    function uuidOf(r, at) {
        const h = Array.from(r.slice(at, 16)).map((b) => b.toString(16).padStart(2, '0')).join('');
        return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join('-').toUpperCase();
    }

    function parse(bytes) {
        const info = magicOf(bytes);
        if (!info) throw new U.BinError('This is not a Mach-O file: no Mach-O or universal magic number.');
        const m = U.newModel(info.kind === 'fat' ? 'Mach-O universal (fat) binary' : 'Mach-O');
        if (info.kind === 'thin') { thin(m, bytes, '', info); return m; }
        const r = U.reader(bytes, false);
        const n = Math.min(r.u32(4), LIMITS.fat);
        const archs = [];
        U.guarded(m, 'The architecture list', () => {
            for (let i = 0; i < n; i++) {
                const b = 8 + i * (info.is64 ? 32 : 20);
                archs.push(info.is64
                    ? { cpu: r.u32(b), sub: r.u32(b + 4), offset: r.u64(b + 8), size: r.u64(b + 16), align: r.u32(b + 24) }
                    : { cpu: r.u32(b), sub: r.u32(b + 4), offset: r.u32(b + 8), size: r.u32(b + 12), align: r.u32(b + 16) });
            }
        });
        U.addSummary(m, 'Architectures', archs.map((a) => CPU[a.cpu] || U.hex(a.cpu)).join(', ') || 'none');
        U.addTable(m, 'archs', 'Architectures in this file', ['CPU', 'Sub type', 'Offset', 'Size', 'Alignment'],
            archs.map((a) => [CPU[a.cpu] || U.hex(a.cpu), U.hex(a.sub & 0xffffff), U.hex(a.offset), U.formatSize(a.size), '2^' + a.align]));
        archs.slice(0, LIMITS.slices).forEach((a) => {
            const label = CPU[a.cpu] || U.hex(a.cpu);
            if (!bytes || a.offset + 8 > bytes.length) { m.notes.push('The ' + label + ' slice is outside the bytes that were read.'); return; }
            const end = Math.min(bytes.length, a.offset + a.size);
            const slice = bytes.subarray(a.offset, end);
            const sInfo = magicOf(slice);
            if (!sInfo || sInfo.kind !== 'thin') { m.notes.push('The ' + label + ' slice is not a Mach-O image (it may be an archive); it is not decoded.'); return; }
            thin(m, slice, label, sInfo);
        });
        if (archs.length > LIMITS.slices) m.notes.push('Only the first ' + LIMITS.slices + ' architectures are decoded.');
        return m;
    }

    function thin(m, bytes, arch, info) {
        const r = U.reader(bytes, info.little);
        const is64 = info.is64;
        const tag = arch ? arch + ': ' : '';
        const sfx = arch ? ' (' + arch + ')' : '';
        const cpu = r.u32(4);
        const fileType = r.u32(12);
        const ncmds = r.u32(16);
        const sizeofcmds = r.u32(20);
        const flags = r.u32(24);
        U.addSummary(m, tag + 'CPU', (CPU[cpu] || U.hex(cpu)) + (info.little ? '' : ' (big endian)'));
        U.addSummary(m, tag + 'File type', (FILETYPE[fileType] || 'unknown (' + fileType + ')'));
        U.addSummary(m, tag + 'Flags', U.flagNames(flags, FLAGS));
        U.addSummary(m, tag + 'Load commands', ncmds + ' (' + sizeofcmds + ' bytes)');
        const start = is64 ? 32 : 28;
        const cmds = [];
        const segments = [];
        const sections = [];
        const libs = [];
        const symbolInfo = [];
        let signed = false;
        U.guarded(m, 'The load commands' + sfx, () => {
            let at = start;
            for (let i = 0; i < Math.min(ncmds, LIMITS.commands); i++) {
                if (at + 8 > start + sizeofcmds) break;
                const cmd = r.u32(at);
                const size = r.u32(at + 4);
                if (size < 8 || at + size > bytes.length) throw new U.BinError('command ' + i + ' has an invalid size (' + size + ').');
                cmds.push([String(i), LC[cmd] || U.hex(cmd), String(size)]);
                if (cmd === 1 || cmd === 0x19) {
                    const seg64 = cmd === 0x19;
                    const w = seg64 ? 8 : 4;
                    const nsects = r.u32(at + (seg64 ? 64 : 48));
                    segments.push([r.cstr(at + 8, 16), r.addr(at + 24, seg64), U.hex(r.word(at + 24 + w, seg64)), U.hex(r.word(at + 24 + 2 * w, seg64)), U.hex(r.word(at + 24 + 3 * w, seg64)), String(nsects)]);
                    let s = at + (seg64 ? 72 : 56);
                    const ssize = seg64 ? 80 : 68;
                    for (let k = 0; k < Math.min(nsects, 256) && sections.length < LIMITS.sections && s + ssize <= at + size; k++, s += ssize) {
                        sections.push([r.cstr(s + 16, 16), r.cstr(s, 16), r.addr(s + 32, seg64), U.hex(r.word(s + 32 + w, seg64)), U.hex(r.u32(s + 32 + 2 * w))]);
                    }
                } else if (DYLIB_CMDS[cmd]) {
                    const nameOff = r.u32(at + 8);
                    if (nameOff < size) libs.push([DYLIB_CMDS[cmd], r.cstr(at + nameOff, Math.min(size - nameOff, 1024)), version(r.u32(at + 20)), version(r.u32(at + 16))]);
                } else if (cmd === 0x1b) U.addSummary(m, tag + 'UUID', uuidOf(r, at + 8));
                else if (cmd === 0x80000028) U.addSummary(m, tag + 'Entry point (file offset)', U.hex(r.u64(at + 8)));
                else if (cmd === 0x32) {
                    U.addSummary(m, tag + 'Built for', (PLATFORM[r.u32(at + 8)] || 'platform ' + r.u32(at + 8)) + ', minimum OS ' + version(r.u32(at + 12)) + ', SDK ' + version(r.u32(at + 16)));
                } else if (cmd === 0x24 || cmd === 0x25 || cmd === 0x2f || cmd === 0x30) U.addSummary(m, tag + 'Minimum OS', version(r.u32(at + 8)) + ' (' + LC[cmd] + ')');
                else if (cmd === 0x2a) { const v = r.u32(at + 12) * 4294967296 + r.u32(at + 8); U.addSummary(m, tag + 'Source version', ((v / 2 ** 40) | 0) + '.' + ((v / 2 ** 30) & 0x3ff) + '.' + ((v / 2 ** 20) & 0x3ff) + '.' + ((v / 2 ** 10) & 0x3ff) + '.' + (v & 0x3ff)); }
                else if (cmd === 0x8000001c) { const nameOff = r.u32(at + 8); if (nameOff < size) libs.push(['Search path (rpath)', r.cstr(at + nameOff, Math.min(size - nameOff, 1024)), '', '']); }
                else if (cmd === 0x1d) signed = true;
                else if (cmd === 0x21 || cmd === 0x2c) U.addSummary(m, tag + 'Encryption', r.u32(at + 16) ? 'encrypted (cryptid ' + r.u32(at + 16) + ')' : 'not encrypted');
                else if (cmd === 2) symbolInfo.push({ symoff: r.u32(at + 8), nsyms: r.u32(at + 12), stroff: r.u32(at + 16), strsize: r.u32(at + 20) });
                at += size;
            }
        });
        U.addSummary(m, tag + 'Code signature', signed ? 'Present (not verified)' : 'Not present');
        const libNames = libs.filter((l) => l[0] === 'Linked library' || l[0] === 'Weak library' || l[0] === 'Re-exported library').map((l) => l[1]);
        U.addSummary(m, tag + 'Linked libraries', libNames.length ? String(libNames.length) : 'none');
        U.addTable(m, 'commands', 'Load commands' + sfx, ['#', 'Command', 'Size'], cmds);
        U.addTable(m, 'segments', 'Segments' + sfx, ['Name', 'Address', 'Size in memory', 'File offset', 'File size', 'Sections'], segments);
        U.addTable(m, 'sections', 'Sections' + sfx, ['Section', 'Segment', 'Address', 'Size', 'File offset'], sections);
        U.addTable(m, 'libs', 'Libraries' + sfx, ['Kind', 'Path', 'Current version', 'Compatibility version'], libs);
        U.guarded(m, 'The symbol table' + sfx, () => {
            for (const s of symbolInfo) {
                const rows = [];
                const entry = is64 ? 16 : 12;
                for (let i = 0; i < Math.min(s.nsyms, LIMITS.symbols); i++) {
                    const b = s.symoff + i * entry;
                    const strx = r.u32(b);
                    const type = r.u8(b + 4);
                    const name = strx < s.strsize && r.has(s.stroff + strx, 1) ? r.cstr(s.stroff + strx, 512) : '';
                    const kind = type & 0xe0 ? 'debug' : (type & 0x0e) === 0 ? 'undefined' : (type & 0x0e) === 0x0e ? 'defined in section' : (type & 0x0e) === 0x0a ? 'indirect' : 'other';
                    rows.push([name || '(none)', r.addr(b + 8, is64), kind, (type & 1) ? 'external' : 'local']);
                }
                U.addTable(m, 'symbols', 'Symbols' + sfx, ['Name', 'Value', 'Kind', 'Scope'], rows);
                if (s.nsyms > LIMITS.symbols) m.notes.push('Only the first ' + LIMITS.symbols + ' symbols are read' + sfx + '.');
            }
        });
    }

    return { isMacho, parse };
});
