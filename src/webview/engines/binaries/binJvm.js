/* Java class files and Android DEX files. Class: version, constant pool summary, access flags, this and super class,
 * interfaces, fields, methods (with code size) and class attributes. DEX: header, map, string, type and class lists.
 * No bytecode is disassembled and nothing is run. Pure; window.UVBinJvm or require. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./binUtil.js'));
    else root.UVBinJvm = factory(root.UVBinUtil);
})(typeof self !== 'undefined' ? self : this, function (U) {
    'use strict';

    const POOL_TAGS = { 1: 'Utf8', 3: 'Integer', 4: 'Float', 5: 'Long', 6: 'Double', 7: 'Class', 8: 'String', 9: 'Fieldref', 10: 'Methodref', 11: 'InterfaceMethodref', 12: 'NameAndType', 15: 'MethodHandle', 16: 'MethodType', 17: 'Dynamic', 18: 'InvokeDynamic', 19: 'Module', 20: 'Package' };
    const CLASS_FLAGS = [[1, 'public'], [0x10, 'final'], [0x20, 'super'], [0x200, 'interface'], [0x400, 'abstract'], [0x1000, 'synthetic'], [0x2000, 'annotation'], [0x4000, 'enum'], [0x8000, 'module']];
    const FIELD_FLAGS = [[1, 'public'], [2, 'private'], [4, 'protected'], [8, 'static'], [0x10, 'final'], [0x40, 'volatile'], [0x80, 'transient'], [0x1000, 'synthetic'], [0x4000, 'enum']];
    const METHOD_FLAGS = [[1, 'public'], [2, 'private'], [4, 'protected'], [8, 'static'], [0x10, 'final'], [0x20, 'synchronized'], [0x40, 'bridge'], [0x80, 'varargs'], [0x100, 'native'], [0x400, 'abstract'], [0x800, 'strict'], [0x1000, 'synthetic']];
    const DEX_FLAGS = [[1, 'public'], [2, 'private'], [4, 'protected'], [8, 'static'], [0x10, 'final'], [0x200, 'interface'], [0x400, 'abstract'], [0x1000, 'synthetic'], [0x2000, 'annotation'], [0x4000, 'enum']];
    const PRIMITIVES = { B: 'byte', C: 'char', D: 'double', F: 'float', I: 'int', J: 'long', S: 'short', Z: 'boolean', V: 'void' };
    const MAP_TYPES = { 0: 'Header', 1: 'String ids', 2: 'Type ids', 3: 'Proto ids', 4: 'Field ids', 5: 'Method ids', 6: 'Class definitions', 7: 'Call site ids', 8: 'Method handles', 0x1000: 'Map list', 0x1001: 'Type lists', 0x1002: 'Annotation set ref lists', 0x1003: 'Annotation sets', 0x2000: 'Class data', 0x2001: 'Code items', 0x2002: 'String data', 0x2003: 'Debug info', 0x2004: 'Annotations', 0x2005: 'Encoded arrays', 0x2006: 'Annotations directories' };
    const LIMITS = { pool: 70000, members: 20000, strings: 20000, classes: 20000 };

    const isClass = (bytes) => bytes.length >= 10 && bytes[0] === 0xca && bytes[1] === 0xfe && bytes[2] === 0xba && bytes[3] === 0xbe && ((bytes[6] << 8) | bytes[7]) >= 45;
    const isDex = (bytes) => U.startsWith(bytes, 'dex\n') && bytes.length >= 8 && bytes[7] === 0;

    /** A descriptor such as [Ljava/lang/String; as a readable Java type. */
    function typeName(desc) {
        let dims = 0;
        let d = desc;
        while (d[0] === '[') { dims++; d = d.slice(1); }
        const base = d[0] === 'L' ? d.slice(1, -1).replace(/\//g, '.') : PRIMITIVES[d[0]] || d;
        return base + '[]'.repeat(dims);
    }

    /** A method descriptor such as (I[Ljava/lang/String;)V as "(int, java.lang.String[]) void". */
    function methodSignature(desc) {
        const m = /^\((.*)\)(.+)$/.exec(desc);
        if (!m) return desc;
        const params = [];
        let s = m[1];
        while (s.length && params.length < 256) {
            let i = 0;
            while (s[i] === '[') i++;
            i = s[i] === 'L' ? s.indexOf(';', i) + 1 : i + 1;
            if (i <= 0) break;
            params.push(typeName(s.slice(0, i)));
            s = s.slice(i);
        }
        return '(' + params.join(', ') + ') ' + typeName(m[2]);
    }

    function parseClass(bytes) {
        const m = U.newModel('Java class file');
        if (!isClass(bytes)) throw new U.BinError('This is not a Java class file: the CAFEBABE magic number and a Java version are missing.');
        const r = U.reader(bytes, false);
        const minor = r.u16(4);
        const major = r.u16(6);
        const javaVersion = major >= 49 ? String(major - 44) : major === 45 ? '1.0 or 1.1' : major === 46 ? '1.2' : major === 47 ? '1.3' : '1.4';
        U.addSummary(m, 'Class file version', major + '.' + minor + ' (Java ' + javaVersion + ')');
        if (minor === 65535) m.notes.push('Minor version 65535 marks a class that uses preview features of that Java release.');
        const count = r.u16(8);
        const pool = new Array(count);
        const tagCounts = {};
        let at = 10;
        U.guarded(m, 'The constant pool', () => {
            for (let i = 1; i < count; i++) {
                const tag = r.u8(at);
                const label = POOL_TAGS[tag] || 'tag ' + tag;
                tagCounts[label] = (tagCounts[label] || 0) + 1;
                switch (tag) {
                    case 1: { const len = r.u16(at + 1); pool[i] = { tag, text: U.decode(r.slice(at + 3, len)) }; at += 3 + len; break; }
                    case 3: case 4: pool[i] = { tag }; at += 5; break;
                    case 5: case 6: pool[i] = { tag }; at += 9; i++; break;
                    case 7: case 8: case 16: case 19: case 20: pool[i] = { tag, ref: r.u16(at + 1) }; at += 3; break;
                    case 9: case 10: case 11: case 12: case 17: case 18: pool[i] = { tag, ref: r.u16(at + 1), ref2: r.u16(at + 3) }; at += 5; break;
                    case 15: pool[i] = { tag }; at += 4; break;
                    default: throw new U.BinError('unknown constant pool tag ' + tag + ' at entry ' + i + '.');
                }
            }
        });
        const text = (i) => (pool[i] && pool[i].tag === 1 ? pool[i].text : '?');
        const className = (i) => (pool[i] && pool[i].tag === 7 ? text(pool[i].ref).replace(/\//g, '.') : '?');
        U.addSummary(m, 'Constant pool entries', String(Math.max(0, count - 1)) + (Object.keys(tagCounts).length ? ' (' + Object.entries(tagCounts).map(([k, v]) => k + ' ' + v).join(', ') + ')' : ''));
        U.guarded(m, 'The class body', () => {
            const flags = r.u16(at);
            U.addSummary(m, 'Access flags', U.flagNames(flags, CLASS_FLAGS) + ' (' + U.hex(flags, 4) + ')');
            U.addSummary(m, 'This class', className(r.u16(at + 2)));
            const superIndex = r.u16(at + 4);
            U.addSummary(m, 'Super class', superIndex ? className(superIndex) : 'none');
            const nIfaces = r.u16(at + 6);
            const ifaces = [];
            at += 8;
            for (let i = 0; i < nIfaces; i++, at += 2) ifaces.push(className(r.u16(at)));
            if (ifaces.length) U.addSummary(m, 'Interfaces', ifaces.join(', '));
            const readAttrs = (method) => {
                const n = r.u16(at); at += 2;
                const found = [];
                for (let i = 0; i < n; i++) {
                    const name = text(r.u16(at)); const len = r.u32(at + 2);
                    found.push(name);
                    if (method === 'class' && name === 'SourceFile') U.addSummary(m, 'Source file', text(r.u16(at + 6)));
                    else if (method && method !== 'class' && name === 'Code') method.code = { stack: r.u16(at + 6), locals: r.u16(at + 8), length: r.u32(at + 10) };
                    at += 6 + len;
                }
                return found;
            };
            for (const kind of ['fields', 'methods']) {
                const n = r.u16(at); at += 2;
                const rows = [];
                for (let i = 0; i < Math.min(n, LIMITS.members); i++) {
                    const f = r.u16(at);
                    const method = kind === 'methods' ? {} : null;
                    const name = text(r.u16(at + 2)); const desc = text(r.u16(at + 4));
                    at += 6;
                    const attrs = readAttrs(method);
                    rows.push(kind === 'fields'
                        ? [name, typeName(desc), U.flagNames(f, FIELD_FLAGS), attrs.join(', ') || '-']
                        : [name, methodSignature(desc), U.flagNames(f, METHOD_FLAGS), method.code ? method.code.length + ' bytes (stack ' + method.code.stack + ', locals ' + method.code.locals + ')' : 'no code']);
                }
                U.addTable(m, kind, kind === 'fields' ? 'Fields' : 'Methods', kind === 'fields' ? ['Name', 'Type', 'Flags', 'Attributes'] : ['Name', 'Signature', 'Flags', 'Code'], rows);
                U.addSummary(m, kind === 'fields' ? 'Fields' : 'Methods', String(n));
            }
            const attrs = readAttrs('class');
            if (attrs.length) U.addSummary(m, 'Class attributes', attrs.join(', '));
        });
        const utf = [];
        for (let i = 1; i < pool.length && utf.length < U.MAX_ROWS; i++) if (pool[i] && pool[i].tag === 1 && pool[i].text.length) utf.push([String(i), pool[i].text]);
        U.addTable(m, 'strings', 'Constant pool text entries', ['Index', 'Value'], utf);
        m.notes.push('Method bytecode is not disassembled.');
        return m;
    }

    /** Reads a DEX string: a ULEB128 length in UTF-16 units, then modified UTF-8 up to a NUL. */
    function dexString(r, off) {
        let p = off;
        while (r.u8(p) & 0x80) p++;
        return r.cstr(p + 1, 1024);
    }

    function parseDex(bytes) {
        const m = U.newModel('Android DEX');
        if (!isDex(bytes) || bytes.length < 112) throw new U.BinError('This is not a DEX file or its 112 byte header is incomplete.');
        const r = U.reader(bytes);
        U.addSummary(m, 'DEX version', r.ascii(4, 3));
        U.addSummary(m, 'Checksum (Adler-32)', U.hex(r.u32(8), 8) + ' (not verified)');
        U.addSummary(m, 'File size in header', U.formatSize(r.u32(32)));
        if (r.u32(32) !== bytes.length) m.notes.push('The header says ' + r.u32(32) + ' bytes but ' + bytes.length + ' were read; the file may be truncated.');
        U.addSummary(m, 'Byte order', r.u32(40) === 0x12345678 ? 'little endian' : r.u32(40) === 0x78563412 ? 'reversed (big endian)' : 'unknown tag ' + U.hex(r.u32(40), 8));
        const counts = { strings: r.u32(56), types: r.u32(64), protos: r.u32(72), fields: r.u32(80), methods: r.u32(88), classes: r.u32(96) };
        const offs = { strings: r.u32(60), types: r.u32(68), classes: r.u32(100) };
        U.addSummary(m, 'Strings', String(counts.strings));
        U.addSummary(m, 'Types', String(counts.types));
        U.addSummary(m, 'Prototypes', String(counts.protos));
        U.addSummary(m, 'Fields', String(counts.fields));
        U.addSummary(m, 'Methods', String(counts.methods));
        U.addSummary(m, 'Classes', String(counts.classes));
        U.guarded(m, 'The map', () => {
            const mapOff = r.u32(52);
            if (!mapOff) return;
            const n = Math.min(r.u32(mapOff), 64);
            const rows = [];
            for (let i = 0; i < n; i++) { const b = mapOff + 4 + i * 12; rows.push([MAP_TYPES[r.u16(b)] || U.hex(r.u16(b), 4), String(r.u32(b + 4)), U.hex(r.u32(b + 8))]); }
            U.addTable(m, 'map', 'Sections (map list)', ['Section', 'Items', 'Offset'], rows);
        });
        const strings = [];
        U.guarded(m, 'The string list', () => {
            for (let i = 0; i < Math.min(counts.strings, LIMITS.strings); i++) strings.push(dexString(r, r.u32(offs.strings + i * 4)));
            if (counts.strings > LIMITS.strings) m.notes.push('Only the first ' + LIMITS.strings + ' strings are read.');
        });
        U.addTable(m, 'strings', 'Strings', ['Index', 'Value'], strings.map((s, i) => [String(i), s]));
        U.guarded(m, 'The class list', () => {
            const typeOf = (idx) => { const s = strings[r.u32(offs.types + idx * 4)]; return s === undefined ? '?' : s.startsWith('L') ? s.slice(1, -1).replace(/\//g, '.') : s; };
            const rows = [];
            for (let i = 0; i < Math.min(counts.classes, LIMITS.classes); i++) {
                const b = offs.classes + i * 32;
                const sup = r.u32(b + 8);
                rows.push([typeOf(r.u32(b)), sup === 0xffffffff ? 'none' : typeOf(sup), U.flagNames(r.u32(b + 4), DEX_FLAGS)]);
            }
            U.addTable(m, 'classes', 'Classes', ['Class', 'Super class', 'Access flags'], rows);
        });
        m.notes.push('Method code (Dalvik bytecode) is not disassembled.');
        return m;
    }

    return { isClass, isDex, parseClass, parseDex, typeName, methodSignature };
});
