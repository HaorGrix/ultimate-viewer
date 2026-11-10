/* WebAssembly modules: version, the section list, function types, imports, exports, memories, tables, globals counts
 * and custom section names. Function bodies are not decoded. Pure; window.UVBinWasm or require. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./binUtil.js'));
    else root.UVBinWasm = factory(root.UVBinUtil);
})(typeof self !== 'undefined' ? self : this, function (U) {
    'use strict';

    const SECTIONS = { 0: 'Custom', 1: 'Type', 2: 'Import', 3: 'Function', 4: 'Table', 5: 'Memory', 6: 'Global', 7: 'Export', 8: 'Start', 9: 'Element', 10: 'Code', 11: 'Data', 12: 'Data count', 13: 'Tag' };
    const VALTYPES = { 0x7f: 'i32', 0x7e: 'i64', 0x7d: 'f32', 0x7c: 'f64', 0x7b: 'v128', 0x70: 'funcref', 0x6f: 'externref', 0x69: 'exnref' };
    const KINDS = { 0: 'function', 1: 'table', 2: 'memory', 3: 'global', 4: 'tag' };
    const LIMITS = { entries: 20000, sections: 4096 };

    const isWasm = (bytes) => bytes.length >= 8 && bytes[0] === 0 && bytes[1] === 0x61 && bytes[2] === 0x73 && bytes[3] === 0x6d;

    /** A cursor with LEB128 reads, bounded by the end of the section it is reading. */
    function cursor(r, start, end) {
        const c = { pos: start };
        const need = (n) => { if (c.pos + n > end) throw new U.BinError('a section ends in the middle of an entry.'); };
        c.byte = () => { need(1); return r.u8(c.pos++); };
        c.u32 = () => {
            let result = 0; let shift = 0;
            for (let i = 0; i < 5; i++) {
                const b = c.byte();
                result += (b & 0x7f) * 2 ** shift;
                shift += 7;
                if (!(b & 0x80)) return result;
            }
            throw new U.BinError('a number is longer than 5 bytes.');
        };
        c.name = () => { const n = c.u32(); need(n); const s = U.decode(r.slice(c.pos, n)); c.pos += n; return s; };
        c.limits = () => {
            const flag = c.byte();
            const min = c.u32();
            const max = flag & 1 ? c.u32() : null;
            return min + (max === null ? '+' : ' to ' + max) + (flag & 2 ? ' shared' : '') + (flag & 4 ? ' 64-bit' : '');
        };
        c.valtype = () => { const b = c.byte(); return VALTYPES[b] || U.hex(b, 2); };
        return c;
    }

    function parse(bytes) {
        const m = U.newModel('WebAssembly module');
        if (!isWasm(bytes)) throw new U.BinError('This is not a WebAssembly module: the "\\0asm" magic number is missing.');
        const r = U.reader(bytes);
        U.addSummary(m, 'Version', String(r.u32(4)));
        if (r.u32(4) !== 1) m.notes.push('Only version 1 is defined; this module has a different version number.');
        const sectionRows = [];
        const types = [];
        const imports = [];
        const exports_ = [];
        const customs = [];
        const counts = { functions: 0, code: 0, tables: 0, memories: [], globals: 0, data: 0, elements: 0 };
        U.guarded(m, 'The section list', () => {
            let at = 8;
            while (at < bytes.length && sectionRows.length < LIMITS.sections) {
                const c = cursor(r, at + 1, bytes.length);
                const id = r.u8(at);
                const size = c.u32();
                const bodyStart = c.pos;
                const end = bodyStart + size;
                if (end > bytes.length) throw new U.BinError('section ' + id + ' claims ' + size + ' bytes but the file ends first.');
                const body = cursor(r, bodyStart, end);
                let detail = '';
                try {
                    detail = section(id, body, { types, imports, exports_, customs, counts }) || '';
                } catch (err) {
                    detail = 'not fully decoded: ' + (err instanceof U.BinError ? err.message : 'invalid data');
                }
                sectionRows.push([SECTIONS[id] || 'Unknown (' + id + ')', U.hex(at), String(size), detail]);
                at = end;
            }
        });
        U.addSummary(m, 'Sections', String(sectionRows.length));
        U.addSummary(m, 'Functions', counts.functions + ' defined, ' + imports.filter((x) => x[2] === 'function').length + ' imported');
        U.addSummary(m, 'Imports', String(imports.length));
        U.addSummary(m, 'Exports', String(exports_.length));
        if (counts.memories.length) U.addSummary(m, 'Memories (64 KiB pages)', counts.memories.join('; '));
        if (counts.globals) U.addSummary(m, 'Globals defined', String(counts.globals));
        if (counts.tables) U.addSummary(m, 'Tables defined', String(counts.tables));
        if (customs.length) U.addSummary(m, 'Custom sections', customs.join(', '));
        U.addTable(m, 'sections', 'Sections', ['Section', 'Offset', 'Size', 'Detail'], sectionRows);
        U.addTable(m, 'types', 'Function types', ['#', 'Parameters', 'Results'], types.map((t, i) => [String(i), t[0] || '-', t[1] || '-']));
        U.addTable(m, 'imports', 'Imports', ['Module', 'Name', 'Kind', 'Detail'], imports);
        U.addTable(m, 'exports', 'Exports', ['Name', 'Kind', 'Index'], exports_);
        m.notes.push('Function bodies are not decoded.');
        return m;
    }

    function section(id, c, acc) {
        if (id === 0) { const name = c.name(); acc.customs.push(name); return name; }
        if (id === 1) {
            const n = c.u32();
            for (let i = 0; i < Math.min(n, LIMITS.entries); i++) {
                if (c.byte() !== 0x60) throw new U.BinError('type ' + i + ' is not a function type.');
                const params = []; const results = [];
                for (let k = c.u32(); k > 0; k--) params.push(c.valtype());
                for (let k = c.u32(); k > 0; k--) results.push(c.valtype());
                acc.types.push([params.join(', '), results.join(', ')]);
            }
            return n + ' function types';
        }
        if (id === 2) {
            const n = c.u32();
            for (let i = 0; i < Math.min(n, LIMITS.entries); i++) {
                const mod = c.name(); const name = c.name(); const kind = c.byte();
                let detail = '';
                if (kind === 0) detail = 'type ' + c.u32();
                else if (kind === 1) detail = c.valtype() + ', size ' + c.limits();
                else if (kind === 2) detail = 'pages ' + c.limits();
                else if (kind === 3) detail = c.valtype() + (c.byte() ? ', mutable' : ', constant');
                else if (kind === 4) { c.byte(); detail = 'type ' + c.u32(); } else throw new U.BinError('import ' + i + ' has an unknown kind ' + kind + '.');
                acc.imports.push([mod, name, KINDS[kind], detail]);
            }
            return n + ' imports';
        }
        if (id === 3) { acc.counts.functions = c.u32(); return acc.counts.functions + ' functions'; }
        if (id === 4) { acc.counts.tables = c.u32(); return acc.counts.tables + ' tables'; }
        if (id === 5) { const n = c.u32(); for (let i = 0; i < Math.min(n, 64); i++) acc.counts.memories.push(c.limits()); return n + ' memories'; }
        if (id === 6) { acc.counts.globals = c.u32(); return acc.counts.globals + ' globals'; }
        if (id === 7) {
            const n = c.u32();
            for (let i = 0; i < Math.min(n, LIMITS.entries); i++) { const name = c.name(); const kind = c.byte(); acc.exports_.push([name, KINDS[kind] || 'kind ' + kind, String(c.u32())]); }
            return n + ' exports';
        }
        if (id === 8) return 'start function ' + c.u32();
        if (id === 9) { acc.counts.elements = c.u32(); return acc.counts.elements + ' element segments'; }
        if (id === 10) { acc.counts.code = c.u32(); return acc.counts.code + ' function bodies'; }
        if (id === 11) { acc.counts.data = c.u32(); return acc.counts.data + ' data segments'; }
        return '';
    }

    return { isWasm, parse };
});
