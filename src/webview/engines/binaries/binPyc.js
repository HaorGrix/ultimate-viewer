/* Compiled Python files (pyc): the magic number mapped to a Python version, the header flags, and the names of the
 * code objects (module, functions, classes, lambdas) read from the marshal data with strict size, depth and object
 * limits. Nothing is unmarshalled into live objects and no bytecode is run or disassembled. Python 2 files show the
 * version only. Pure; window.UVBinPyc or require. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./binUtil.js'));
    else root.UVBinPyc = factory(root.UVBinUtil);
})(typeof self !== 'undefined' ? self : this, function (U) {
    'use strict';

    /** [highest magic number of the release, version, minor] in ascending order. Development builds share the ranges. */
    const PY3 = [[3131, '3.0', 0], [3151, '3.1', 1], [3180, '3.2', 2], [3230, '3.3', 3], [3310, '3.4', 4], [3351, '3.5', 5], [3379, '3.6', 6], [3394, '3.7', 7],
        [3413, '3.8', 8], [3425, '3.9', 9], [3439, '3.10', 10], [3495, '3.11', 11], [3531, '3.12', 12], [3571, '3.13', 13], [3699, '3.14', 14]];
    const PY2 = [[20121, '1.5'], [50428, '1.6'], [50823, '2.0'], [60202, '2.1'], [60717, '2.2'], [62021, '2.3'], [62061, '2.4'], [62131, '2.5'], [62161, '2.6'], [62211, '2.7']];
    const CODE_FLAGS = [[1, 'optimized'], [2, 'new locals'], [4, 'varargs'], [8, 'varkeywords'], [0x10, 'nested'], [0x20, 'generator'], [0x40, 'no free vars'], [0x80, 'coroutine'], [0x100, 'iterable coroutine'], [0x200, 'async generator'], [0x4000000, 'has docstring'], [0x8000000, 'method']];
    const LIMITS = { depth: 48, objects: 200000, codeObjects: 5000, nameList: 8 };

    function versionOf(magic) {
        if (magic >= 20121 && magic <= 62211) {
            const hit = PY2.find((x) => magic <= x[0]);
            return hit ? { text: 'Python ' + hit[1], major: 2, minor: 0 } : null;
        }
        if (magic >= 3000 && magic < 20121) {
            const hit = PY3.find((x) => magic <= x[0]);
            return hit ? { text: 'Python ' + hit[1], major: 3, minor: hit[2] } : { text: 'Python newer than 3.14 (magic ' + magic + ')', major: 3, minor: 99 };
        }
        return null;
    }

    function isPyc(bytes) {
        if (bytes.length < 8 || bytes[2] !== 0x0d || bytes[3] !== 0x0a) return false;
        return versionOf(bytes[0] | (bytes[1] << 8)) !== null;
    }

    /** Reads marshal data. Strings come back as JS strings, tuples as arrays, code objects as plain records; everything else is skipped. */
    function marshalReader(r, start, minor) {
        let pos = start;
        let budget = LIMITS.objects;
        const refs = [];
        const u8 = () => r.u8(pos++);
        const u32 = () => { const v = r.u32(pos); pos += 4; return v; };
        const text = (n) => { const s = U.decode(r.slice(pos, n)); pos += n; return s; };
        const skip = (n) => { r.slice(pos, n); pos += n; };

        function read(depth) {
            if (depth > LIMITS.depth) throw new U.BinError('the data is nested more than ' + LIMITS.depth + ' levels deep.');
            if (--budget < 0) throw new U.BinError('the data holds more than ' + LIMITS.objects + ' objects.');
            const raw = u8();
            const type = String.fromCharCode(raw & 0x7f);
            const slot = raw & 0x80 ? refs.push(undefined) - 1 : -1;
            const done = (value) => { if (slot >= 0) refs[slot] = value; return value; };
            switch (type) {
                case '0': return null;
                case 'N': case 'F': case 'T': case 'S': case '.': return done({ constant: type });
                case 'i': skip(4); return done({ number: true });
                case 'I': case 'g': skip(8); return done({ number: true });
                case 'y': skip(16); return done({ number: true });
                case 'l': { const n = Math.abs(r.i32(pos)); pos += 4; skip(n * 2); return done({ number: true }); }
                case 'f': case 'x': { const n = u8(); skip(n); if (type === 'x') skip(u8()); return done({ number: true }); }
                case 's': { const n = u32(); skip(n); return done({ bytes: n }); }
                case 'a': case 'A': case 't': case 'u': return done(text(u32()));
                case 'z': case 'Z': return done(text(u8()));
                case '(': case ')': case '[': case '<': case '>': {
                    const n = type === ')' ? u8() : u32();
                    if (n > budget) throw new U.BinError('a collection claims ' + n + ' items.');
                    const items = [];
                    for (let i = 0; i < n; i++) items.push(read(depth + 1));
                    return done(items);
                }
                case '{': { for (;;) { if (read(depth + 1) === null) break; read(depth + 1); } return done({ dict: true }); }
                case ':': read(depth + 1); read(depth + 1); read(depth + 1); return done({ slice: true });
                case 'r': { const idx = u32(); if (idx >= refs.length) throw new U.BinError('a back reference points to an unknown object.'); return refs[idx]; }
                case 'c': {
                    const code = {};
                    const index = slot;
                    code.argcount = u32();
                    if (minor >= 8) code.posonly = u32();
                    code.kwonly = u32();
                    if (minor < 11) u32();
                    skip(4);
                    code.flags = u32();
                    read(depth + 1);
                    code.consts = read(depth + 1);
                    code.names = read(depth + 1);
                    if (minor >= 11) { code.locals = read(depth + 1); read(depth + 1); } else { code.locals = read(depth + 1); read(depth + 1); read(depth + 1); }
                    code.filename = read(depth + 1);
                    code.name = read(depth + 1);
                    if (minor >= 11) code.qualname = read(depth + 1);
                    code.line = u32();
                    read(depth + 1);
                    if (minor >= 11) read(depth + 1);
                    code.isCode = true;
                    if (index >= 0) refs[index] = code;
                    return code;
                }
                default: throw new U.BinError('unknown marshal type "' + (type >= ' ' && type < '\x7f' ? type : U.hex(raw, 2)) + '" at offset ' + (pos - 1) + '.');
            }
        }
        return { read: () => read(0) };
    }

    function parse(bytes) {
        const m = U.newModel('Compiled Python (pyc)');
        if (!isPyc(bytes)) throw new U.BinError('This is not a pyc file: the magic number is not one known Python version, or the "\\r\\n" marker is missing.');
        const r = U.reader(bytes);
        const magic = r.u16(0);
        const v = versionOf(magic);
        U.addSummary(m, 'Python version', v.text + ' (magic number ' + magic + ')');
        if (v.major === 2) {
            m.notes.push('Python 2 files are identified by version only; their code objects are not decoded.');
            return m;
        }
        let at = 8;
        if (v.minor >= 7) {
            const flags = r.u32(4);
            at = 16;
            U.addSummary(m, 'Validation', flags & 1 ? 'hash of the source (' + (flags & 2 ? 'checked when imported' : 'not checked') + ')' : 'source timestamp and size');
            if (flags & 1) U.addSummary(m, 'Source hash', Array.from(r.slice(8, 8)).map((b) => b.toString(16).padStart(2, '0')).join(''));
            else { U.addSummary(m, 'Source modified', U.isoTime(r.u32(8))); U.addSummary(m, 'Source size', r.u32(12) + ' bytes'); }
        } else {
            U.addSummary(m, 'Source modified', U.isoTime(r.u32(4)));
            if (v.minor >= 3) { U.addSummary(m, 'Source size', r.u32(8) + ' bytes'); at = 12; }
        }
        const found = [];
        U.guarded(m, 'The code object tree', () => {
            const root = marshalReader(r, at, v.minor).read();
            const walk = (code, depth) => {
                if (!code || !code.isCode || found.length >= LIMITS.codeObjects || depth > LIMITS.depth) return;
                found.push({ code, depth });
                if (Array.isArray(code.consts)) code.consts.forEach((c) => walk(c, depth + 1));
            };
            walk(root, 0);
        });
        const nameList = (x) => (Array.isArray(x) ? x.filter((n) => typeof n === 'string') : []);
        U.addSummary(m, 'Code objects', String(found.length));
        if (found.length && typeof found[0].code.filename === 'string') U.addSummary(m, 'Compiled from', found[0].code.filename);
        U.addTable(m, 'code', 'Code objects', ['Name', 'Qualified name', 'Line', 'Parameters', 'Flags', 'Global names used'], found.map(({ code, depth }) => {
            const nargs = code.argcount + (code.kwonly || 0) + (code.flags & 4 ? 1 : 0) + (code.flags & 8 ? 1 : 0);
            const names = nameList(code.names);
            return ['  '.repeat(depth) + (typeof code.name === 'string' ? code.name : '?'), typeof code.qualname === 'string' ? code.qualname : '-', String(code.line),
                nameList(code.locals).slice(0, nargs).join(', ') || '-', U.flagNames(code.flags, CODE_FLAGS), names.slice(0, LIMITS.nameList).join(', ') + (names.length > LIMITS.nameList ? ', ... (' + names.length + ')' : '')];
        }));
        m.notes.push('Bytecode is not disassembled.');
        return m;
    }

    return { isPyc, parse, versionOf };
});
