/* R .rds and .RData reader. Decompresses gzip and bzip2 (xz is recognised and reported, not decoded), then parses the
 * XDR serialization into plain data. Only data is read: vectors, factors, lists, pairlists, matrices and data frames.
 * Functions, environments, byte code and external pointers are named and skipped, never run or followed. Large
 * vectors keep only their first values. Loaded as window.UVRReader and through module.exports in Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./statCore.js'), require('./bzip2.js'));
    else root.UVRReader = factory(root.UVStatCore, root.UVBzip2);
})(typeof self !== 'undefined' ? self : this, function (Core, Bzip2) {
    'use strict';
    const { LIMITS, StatError, ByteReader, clip, formatNumber, inflate } = Core;

    const KEEP = LIMITS.maxRows;
    const NA_INT = -2147483648;
    const TYPE_NAMES = { 0: 'NULL', 1: 'symbol', 2: 'pairlist', 3: 'function', 4: 'environment', 5: 'promise', 6: 'call', 7: 'special', 8: 'builtin', 9: 'string', 10: 'logical', 13: 'integer', 14: 'double', 15: 'complex', 16: 'character', 17: 'dots', 18: 'any', 19: 'list', 20: 'expression', 21: 'bytecode', 22: 'external pointer', 23: 'weak reference', 24: 'raw', 25: 'S4 object' };

    function container(bytes) {
        if (bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) return 'gzip';
        if (Bzip2.isBzip2(bytes)) return 'bzip2';
        if (bytes.length > 6 && bytes[0] === 0xfd && bytes[1] === 0x37 && bytes[2] === 0x7a && bytes[3] === 0x58 && bytes[4] === 0x5a) return 'xz';
        return 'none';
    }

    function detect(bytes) {
        const c = container(bytes);
        if (c !== 'none') return true;
        const head = String.fromCharCode.apply(null, bytes.subarray(0, 5));
        return /^(X\n|A\n|B\n|RDX|RDA|RDB)/.test(head);
    }

    async function parse(bytes, ext) {
        const comp = container(bytes);
        let data = bytes;
        if (comp === 'gzip') data = await inflate(bytes, 'gzip');
        else if (comp === 'bzip2') data = Bzip2.decompress(bytes, LIMITS.maxInflated);
        else if (comp === 'xz') {
            return {
                format: 'R', title: 'R data file', meta: [['Compression', 'xz'], ['Size', Core.sizeText(bytes.length)]],
                notes: ['This file is compressed with xz, which this viewer cannot unpack. Its contents are not decoded.'], tables: [],
            };
        }
        return readSerialization(data, ext, comp);
    }

    function readSerialization(data, ext, comp) {
        let at = 0;
        let kind = 'rds';
        const magic = String.fromCharCode.apply(null, data.subarray(0, 5));
        if (/^RD[XAB][23]\n$/.test(magic)) { kind = 'rdata'; at = 5; } else if (ext === 'rdata' || ext === 'rda') kind = 'rdata';
        const fmt = String.fromCharCode.apply(null, data.subarray(at, at + 2));
        if (fmt === 'A\n') throw new StatError('This R file uses the ASCII serialization format, which is not decoded.', 'unsupported');
        if (fmt !== 'X\n') throw new StatError('This R file does not use the XDR serialization format.', 'unsupported');
        const state = new ReadState(data, at + 2);
        const version = state.r.i32();
        const writer = state.r.i32();
        const minReader = state.r.i32();
        let encoding = '';
        if (version === 3) { const n = state.r.i32(); if (n < 0 || n > 64) throw new StatError('The R header is not valid.', 'invalid'); encoding = state.r.ascii(n); } else if (version !== 2) throw new StatError('R serialization version ' + version + ' is not supported.', 'unsupported');
        const versionText = (v) => (v >> 16) + '.' + ((v >> 8) & 255) + '.' + (v & 255);
        const top = state.item(0);
        const tables = [];
        const notes = [];
        const meta = [['Serialization version', String(version)], ['Written by R', versionText(writer)], ['Needs R at least', versionText(minReader)], ['Native encoding', encoding || 'not recorded'], ['Compression', comp === 'none' ? 'none' : comp], ['Uncompressed size', Core.sizeText(data.length)]];
        if (kind === 'rdata') {
            if (!top || top.kind !== 'pairlist') throw new StatError('The workspace file has no object list.', 'invalid');
            meta.push(['Objects', String(top.items.length)]);
            const overview = { name: 'Objects', plain: true, columns: ['Name', 'Type', 'Size'], rows: [], variables: [], totalRows: top.items.length };
            top.items.forEach(([name, value]) => {
                overview.rows.push([name, describe(value), size(value)]);
            });
            tables.push(overview);
            top.items.forEach(([name, value]) => { if (tables.length < 40) tables.push(toTable(name, value)); });
        } else tables.push(toTable('object', top));
        if (state.skipped.size) notes.push('Not decoded (skipped safely): ' + Array.from(state.skipped).slice(0, 10).join(', ') + '.');
        return { format: 'R', title: kind === 'rdata' ? 'R workspace' : 'R object', meta, notes, tables: tables.filter(Boolean) };
    }

    class ReadState {
        constructor(data, at) {
            this.r = new ByteReader(data, false);
            this.r.pos = at;
            this.refs = [];
            this.items = 0;
            this.skipped = new Set();
        }

        count() {
            if (++this.items > LIMITS.maxItems) throw new StatError('The R file holds more objects than the viewer reads.', 'too-large');
        }

        length() {
            const r = this.r;
            const n = r.i32();
            if (n === -1) {
                const hi = r.u32();
                const lo = r.u32();
                const total = hi * 4294967296 + lo;
                if (total > 1 << 30) throw new StatError('A vector is longer than the viewer reads.', 'too-large');
                return total;
            }
            if (n < 0) throw new StatError('A vector length is not valid.', 'invalid');
            return n;
        }

        /** Reads one attribute pairlist (already positioned at its flags) into a plain object. */
        attributes(depth) {
            const list = this.item(depth + 1);
            const attrs = {};
            if (list && list.kind === 'pairlist') list.items.forEach(([name, value]) => { attrs[name] = value; });
            return attrs;
        }

        item(depth) {
            if (depth > LIMITS.maxDepth) throw new StatError('The R file nests objects deeper than the viewer reads.', 'too-large');
            this.count();
            const r = this.r;
            const flags = r.i32();
            const type = flags & 0xff;
            const hasAttr = Boolean(flags & 0x200);
            switch (type) {
                case 254: return { kind: 'null' };
                case 242: case 241: case 253: case 252: case 251: case 250: return { kind: 'special', name: 'special object' };
                case 255: {
                    const idx = flags >> 8 ? flags >> 8 : r.i32();
                    const ref = this.refs[idx - 1];
                    if (!ref) throw new StatError('A reference in the R file is not valid.', 'invalid');
                    return ref;
                }
                case 249: case 248: case 247: {
                    if (r.i32() !== 0) throw new StatError('An R reference record is not valid.', 'invalid');
                    const n = r.i32();
                    if (n < 0 || n > 4096) throw new StatError('An R reference record is not valid.', 'invalid');
                    for (let i = 0; i < n; i++) this.string(depth);
                    const ref = { kind: 'special', name: 'namespace or package' };
                    this.refs.push(ref);
                    return ref;
                }
                case 1: {
                    const sym = this.item(depth + 1);
                    const ref = { kind: 'symbol', name: sym.kind === 'string' ? sym.value : '' };
                    this.refs.push(ref);
                    return ref;
                }
                case 9: return this.charsxp(flags);
                case 2: return this.pairlist(flags, depth);
                case 0: return { kind: 'null' };
                case 10: case 13: return this.atomic(type === 10 ? 'logical' : 'integer', hasAttr, depth);
                case 14: return this.atomic('double', hasAttr, depth);
                case 24: return this.atomic('raw', hasAttr, depth);
                case 15: return this.atomic('complex', hasAttr, depth);
                case 16: return this.strvec(hasAttr, depth);
                case 19: case 20: return this.listvec(type === 20 ? 'expression' : 'list', hasAttr, depth);
                case 238: return this.altrep(depth);
                default: {
                    this.skipped.add(TYPE_NAMES[type] || 'type ' + type);
                    throw new StatError('The R file holds a ' + (TYPE_NAMES[type] || 'type ' + type) + ' object (such as a function or environment), which is not read.', 'unsupported');
                }
            }
        }

        charsxp(flags) {
            const r = this.r;
            const n = r.i32();
            if (n === -1) return { kind: 'string', value: null };
            if (n < 0 || n > 1 << 28) throw new StatError('A string length is not valid.', 'invalid');
            const bytes = r.slice(n);
            const latin = Boolean((flags >>> 12) & 4);
            return { kind: 'string', value: clip(Core.decode(bytes, latin ? 'windows-1252' : 'utf-8')) };
        }

        string(depth) {
            const s = this.item(depth + 1);
            return s.kind === 'string' ? s.value : null;
        }

        pairlist(flags, depth) {
            const items = [];
            let f = flags;
            for (let guard = 0; guard < 1000000; guard++) {
                const type = f & 0xff;
                if (type === 254 || type === 0) break;
                if (type !== 2) throw new StatError('A pairlist in the R file is not valid.', 'invalid');
                if (f & 0x200) this.item(depth + 1);
                let tag = '';
                if (f & 0x400) { const t = this.item(depth + 1); tag = t.kind === 'symbol' ? t.name : ''; }
                items.push([tag, this.item(depth + 1)]);
                this.count();
                f = this.r.i32();
            }
            return { kind: 'pairlist', items };
        }

        /** An atomic vector: keeps the first KEEP values and skips the rest by arithmetic. */
        atomic(type, hasAttr, depth) {
            const r = this.r;
            const n = this.length();
            const width = type === 'double' ? 8 : type === 'raw' ? 1 : type === 'complex' ? 16 : 4;
            r.need(n * width);
            const keep = Math.min(n, KEEP);
            const values = new Array(keep);
            for (let i = 0; i < keep; i++) {
                const at = r.pos + i * width;
                if (type === 'double') values[i] = ieeeNA(r, at);
                else if (type === 'integer') { const v = r.i32(at); values[i] = v === NA_INT ? null : v; } else if (type === 'logical') { const v = r.i32(at); values[i] = v === NA_INT ? null : Boolean(v); } else if (type === 'raw') values[i] = r.u8(at);
                else { const re = ieeeNA(r, at); const im = ieeeNA(r, at + 8); values[i] = re === null || im === null ? null : formatNumber(re) + (im < 0 ? '-' : '+') + formatNumber(Math.abs(im)) + 'i'; }
            }
            r.pos += n * width;
            const attrs = hasAttr ? this.attributes(depth) : {};
            return { kind: 'vector', type, length: n, values, attrs };
        }

        strvec(hasAttr, depth) {
            const n = this.length();
            const keep = Math.min(n, KEEP);
            const values = [];
            for (let i = 0; i < n; i++) {
                this.count();
                const flags = this.r.i32();
                if ((flags & 0xff) !== 9) throw new StatError('A character vector holds something other than strings.', 'invalid');
                const s = this.charsxp(flags);
                if (i < keep) values.push(s.value);
            }
            const attrs = hasAttr ? this.attributes(depth) : {};
            return { kind: 'vector', type: 'character', length: n, values, attrs };
        }

        listvec(type, hasAttr, depth) {
            const n = this.length();
            if (n > 1000000) throw new StatError('A list is longer than the viewer reads.', 'too-large');
            const items = [];
            for (let i = 0; i < n; i++) items.push(this.item(depth + 1));
            const attrs = hasAttr ? this.attributes(depth) : {};
            return { kind: 'list', type, length: n, items, attrs };
        }

        /** ALTREP: compact integer and real sequences and wrapper vectors; other classes are skipped safely. */
        altrep(depth) {
            const info = this.item(depth + 1);
            const state = this.item(depth + 1);
            const attrFlags = this.item(depth + 1);
            const cls = info && info.kind === 'pairlist' && info.items[0] ? info.items[0][1] : null;
            const className = cls && cls.kind === 'symbol' ? cls.name : '';
            const attrs = {};
            if (attrFlags && attrFlags.kind === 'pairlist') attrFlags.items.forEach(([k, v]) => { attrs[k] = v; });
            if ((className === 'compact_intseq' || className === 'compact_realseq') && state.kind === 'vector' && state.values.length >= 3) {
                const [n, start, step] = state.values;
                const keep = Math.min(n, KEEP);
                const values = [];
                for (let i = 0; i < keep; i++) values.push(start + i * step);
                return { kind: 'vector', type: className === 'compact_intseq' ? 'integer' : 'double', length: n, values, attrs };
            }
            if (/^wrap_/.test(className) && state.kind === 'list' && state.items[0] && state.items[0].kind === 'vector') {
                const inner = state.items[0];
                return { ...inner, attrs: { ...inner.attrs, ...attrs } };
            }
            this.skipped.add('ALTREP ' + (className || 'object'));
            throw new StatError('The R file holds a compact object of class ' + (className || 'unknown') + ' that is not read.', 'unsupported');
        }
    }

    function ieeeNA(r, at) {
        const v = r.f64(at);
        if (Number.isNaN(v)) return null;
        return v;
    }

    function describe(v) {
        if (v.kind === 'vector') {
            if (v.attrs.class && v.attrs.class.values && v.attrs.class.values.includes('factor')) return 'factor';
            return v.attrs.dim ? 'matrix of ' + v.type : v.type;
        }
        if (v.kind === 'list') return isFrame(v) ? 'data frame' : v.type;
        return v.kind;
    }

    function size(v) {
        if (v.kind === 'vector' || v.kind === 'list') {
            if (isFrame(v)) return v.length + ' columns, ' + frameRows(v) + ' rows';
            return v.attrs.dim && v.attrs.dim.values ? v.attrs.dim.values.join(' x ') : String(v.length);
        }
        return '';
    }

    const isFrame = (v) => v.kind === 'list' && v.attrs.class && v.attrs.class.values && v.attrs.class.values.includes('data.frame');

    function frameRows(v) {
        const rn = v.attrs['row.names'];
        if (rn && rn.kind === 'vector') {
            if (rn.type === 'integer' && rn.length === 2 && rn.values[0] === null) return Math.abs(rn.values[1]);
            return rn.length;
        }
        const first = v.items.find((c) => c.kind === 'vector');
        return first ? first.length : 0;
    }

    function columnCells(col) {
        if (col.kind !== 'vector') return { cells: [], type: col.kind };
        const levels = col.attrs.levels && col.attrs.levels.values;
        const cls = col.attrs.class && col.attrs.class.values ? col.attrs.class.values : [];
        if (levels && col.type === 'integer') return { cells: col.values.map((x) => (x === null ? null : levels[x - 1] === undefined ? x : levels[x - 1])), type: 'factor' };
        if (cls.includes('Date') && col.type !== 'character') return { cells: col.values.map((x) => (x === null ? null : Core.dateFromDays(x, 1970) || x)), type: 'Date' };
        if (cls.includes('POSIXct')) return { cells: col.values.map((x) => (x === null ? null : Core.dateTimeFromSeconds(x, 1970) || x)), type: 'POSIXct' };
        return { cells: col.values, type: col.type };
    }

    function toTable(name, value) {
        if (value.kind === 'list' && isFrame(value)) {
            const names = value.attrs.names && value.attrs.names.values ? value.attrs.names.values : [];
            const columns = value.items.slice(0, LIMITS.maxVars).map((col, i) => ({ name: names[i] || 'V' + (i + 1), ...columnCells(col), col }));
            const total = frameRows(value);
            const rows = [];
            for (let i = 0; i < Math.min(total, KEEP); i++) rows.push(columns.map((c) => (i < c.cells.length ? c.cells[i] : null)));
            const variables = columns.map((c) => {
                const lv = c.col.kind === 'vector' && c.col.attrs.levels ? c.col.attrs.levels.values.slice(0, LIMITS.maxLabels).map((l, k) => [String(k + 1), l]) : undefined;
                return { name: c.name, label: '', type: c.type, format: '', valueLabels: lv };
            });
            return { name, variables, rows, totalRows: total };
        }
        if (value.kind === 'vector') {
            const dim = value.attrs.dim && value.attrs.dim.values;
            if (dim && dim.length === 2) {
                const nr = dim[0];
                const nc = Math.min(dim[1], LIMITS.maxVars);
                const dn = value.attrs.dimnames && value.attrs.dimnames.items ? value.attrs.dimnames.items : [];
                const colNames = dn[1] && dn[1].values ? dn[1].values : [];
                const keepRows = Math.min(nr, KEEP);
                const rows = [];
                const stored = value.values.length;
                for (let i = 0; i < keepRows; i++) {
                    const row = [];
                    for (let j = 0; j < nc; j++) {
                        const idx = i + j * nr;
                        row.push(idx < stored ? value.values[idx] : null);
                    }
                    rows.push(row);
                }
                const note = value.length > stored && nc > 1 ? 'Only the first ' + stored + ' values of a matrix are kept, so later columns may be blank.' : undefined;
                return { name, variables: Array.from({ length: nc }, (_, j) => ({ name: colNames[j] || 'V' + (j + 1), label: '', type: value.type, format: '' })), rows, totalRows: nr, rowsNote: note };
            }
            const col = columnCells(value);
            const nm = value.attrs.names && value.attrs.names.values;
            const variables = nm ? [{ name: 'name', label: '', type: 'character', format: '' }, { name: 'value', label: '', type: col.type, format: '' }] : [{ name: 'value', label: '', type: col.type, format: '' }];
            return { name, variables, rows: col.cells.map((c, i) => (nm ? [nm[i] === undefined ? null : nm[i], c] : [c])), totalRows: value.length };
        }
        if (value.kind === 'list') {
            const names = value.attrs.names && value.attrs.names.values ? value.attrs.names.values : [];
            return { name, plain: true, columns: ['Name', 'Type', 'Size'], variables: [], rows: value.items.slice(0, KEEP).map((it, i) => [names[i] || String(i + 1), describe(it), size(it)]), totalRows: value.length };
        }
        return null;
    }

    return { detect, parse, container };
});
