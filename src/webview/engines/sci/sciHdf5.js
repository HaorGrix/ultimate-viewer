/* Bounded HDF5 reader (also NetCDF-4 and MATLAB 7.3 files, which are HDF5). It reads the superblock (versions 0 to 3),
 * object headers (versions 1 and 2, with continuation blocks), old-style groups (symbol table: version 1 B-tree, local
 * heap, symbol nodes), new-style groups stored as link messages, datatypes, dataspaces, data layouts, filter lists
 * and attributes, and previews the first values of contiguous and compact numeric and fixed-length string datasets.
 * Not decoded, and said so in the result: groups with dense link storage (fractal heap), dense attributes, chunked
 * and compressed values, variable-length data, compound and enum values, soft and external link targets, shared
 * messages. Every read is bounds checked and every walk spends from a budget; a file that breaks a limit gives the
 * part read so far plus a note. Pure code. Loaded as a classic script (window.UVSciHdf5) and through require. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./sciBytes.js'));
    else root.UVSciHdf5 = factory(root.UVSciBytes);
})(typeof self !== 'undefined' ? self : this, function (B) {
    'use strict';

    const { LIMITS, SciError } = B;
    const SIGNATURE = [0x89, 0x48, 0x44, 0x46, 0x0d, 0x0a, 0x1a, 0x0a];
    const MAX_MESSAGES = 512;
    const MAX_CHUNKS = 64;
    const FILTERS = { 1: 'deflate (compressed)', 2: 'shuffle', 3: 'fletcher32 checksum', 4: 'szip (compressed)', 5: 'n-bit', 6: 'scale-offset' };

    /** Offset of the HDF5 signature (0, or after a user block at 512, 1024, 2048 ...), or -1. */
    function findSignature(bytes) {
        for (let p = 0; p === 0 || p <= 1 << 20; p = p === 0 ? 512 : p * 2) {
            if (p + 8 > bytes.length) return -1;
            let ok = true;
            for (let i = 0; i < 8; i++) if (bytes[p + i] !== SIGNATURE[i]) { ok = false; break; }
            if (ok) return p;
        }
        return -1;
    }

    function readSuperblock(bytes, p) {
        const version = B.u8(bytes, p + 8);
        if (version > 3) throw new SciError('This HDF5 superblock version (' + version + ') is not supported.');
        let os;
        let ls;
        let rootAddr;
        if (version <= 1) {
            os = B.u8(bytes, p + 13);
            ls = B.u8(bytes, p + 14);
            let q = p + 24 + (version === 1 ? 4 : 0);
            q += os * 4;
            B.need(bytes, q, 2 * os + 24);
            rootAddr = B.addr(bytes, q + os, os);
        } else {
            os = B.u8(bytes, p + 9);
            ls = B.u8(bytes, p + 10);
            rootAddr = B.addr(bytes, p + 12 + 3 * os, os);
        }
        if (![2, 4, 8].includes(os) || ![2, 4, 8].includes(ls)) throw new SciError('This HDF5 file uses an address size that is not supported.');
        if (rootAddr === null) throw new SciError('The HDF5 file has no root group.');
        return { version, os, ls, rootAddr, base: p };
    }

    /** Reads the datatype message at p. Returns { info, next } where next is the first byte after it. */
    function readDatatype(bytes, p, depth) {
        if (depth > 6) throw new SciError('Datatypes are nested too deeply.');
        const b0 = B.u8(bytes, p);
        const cls = b0 & 0xf;
        const ver = b0 >> 4;
        const bits = B.u8(bytes, p + 1) | (B.u8(bytes, p + 2) << 8) | (B.u8(bytes, p + 3) << 16);
        const size = B.u32(bytes, p + 4);
        let q = p + 8;
        const info = { cls, size, text: 'unknown', kind: null, le: true };
        switch (cls) {
            case 0:
                info.kind = bits & 8 ? 'int' : 'uint';
                info.le = !(bits & 1);
                info.text = (bits & 8 ? 'int' : 'uint') + size * 8 + (info.le ? '' : ' big-endian');
                q += 4;
                break;
            case 1:
                info.kind = 'float';
                info.le = !(bits & 1);
                info.text = 'float' + size * 8 + (info.le ? '' : ' big-endian');
                q += 12;
                break;
            case 2: info.text = 'time'; q += 2; break;
            case 3:
                info.kind = 'string';
                info.text = 'string(' + size + ', ' + (((bits >> 4) & 0xf) === 1 ? 'UTF-8' : 'ASCII') + ')';
                break;
            case 4: info.text = 'bitfield' + size * 8; q += 4; break;
            case 5: info.text = 'opaque(' + size + ' bytes)'; q += bits & 0xff; break;
            case 6: {
                const n = bits & 0xffff;
                if (n > 64) throw new SciError('A compound type has more than 64 members.');
                const names = [];
                for (let i = 0; i < n; i++) {
                    const start = q;
                    const s = B.cstring(bytes, q, 512);
                    q = ver === 1 ? start + Math.ceil((s.end - start) / 8) * 8 : s.end;
                    q += ver === 3 ? (size <= 0xff ? 1 : size <= 0xffff ? 2 : size <= 0xffffff ? 3 : 4) : 4;
                    if (ver === 1) q += 28;
                    const m = readDatatype(bytes, q, depth + 1);
                    q = m.next;
                    names.push(B.cleanText(s.value, 40) + ': ' + m.info.text);
                }
                info.text = 'compound{' + names.slice(0, 8).join(', ') + (n > 8 ? ', ... ' + (n - 8) + ' more' : '') + '}';
                break;
            }
            case 7: info.text = (bits & 0xf) === 1 ? 'region reference' : 'object reference'; break;
            case 8: {
                const base = readDatatype(bytes, q, depth + 1);
                q = base.next;
                const n = bits & 0xffff;
                if (n > 4096) throw new SciError('An enum type has too many members.');
                for (let i = 0; i < n; i++) {
                    const s = B.cstring(bytes, q, 512);
                    q = ver < 3 ? s.end + ((8 - (s.end - q) % 8) % 8) : s.end;
                }
                q += n * base.info.size;
                info.text = 'enum(' + base.info.text + ')';
                break;
            }
            case 9: {
                const base = readDatatype(bytes, q, depth + 1);
                q = base.next;
                info.text = (bits & 0xf) === 1 ? 'variable-length string' : 'variable-length ' + base.info.text;
                break;
            }
            case 10: {
                const rank = B.u8(bytes, q);
                q += ver >= 3 ? 1 : 4;
                const dims = [];
                for (let i = 0; i < rank && i < 8; i++) dims.push(B.u32(bytes, q + i * 4));
                q += rank * 4 + (ver < 3 ? rank * 4 : 0);
                const base = readDatatype(bytes, q, depth + 1);
                q = base.next;
                info.text = 'array[' + dims.join('×') + '] of ' + base.info.text;
                break;
            }
            default: info.text = 'unknown type class ' + cls;
        }
        return { info, next: q };
    }

    /** Dataspace message: { type, dims, max }. */
    function readDataspace(bytes, p, ls) {
        const ver = B.u8(bytes, p);
        const rank = B.u8(bytes, p + 1);
        const flags = B.u8(bytes, p + 2);
        if (rank > 32) throw new SciError('A dataspace has more than 32 dimensions.');
        if (ver !== 1 && ver !== 2) throw new SciError('Dataspace version ' + ver + ' is not supported.');
        let type = 'simple';
        let q = p + 8;
        if (ver === 2) {
            const t = B.u8(bytes, p + 3);
            type = t === 0 ? 'scalar' : t === 2 ? 'null' : 'simple';
            q = p + 4;
        }
        const dims = [];
        for (let i = 0; i < rank; i++) dims.push(B.uint(bytes, q + i * ls, ls, true));
        const max = [];
        if (flags & 1) {
            for (let i = 0; i < rank; i++) max.push(B.isUndefined(bytes, q + rank * ls + i * ls, ls) ? null : B.uint(bytes, q + rank * ls + i * ls, ls, true));
        }
        if (ver === 1 && rank === 0) type = 'scalar';
        return { type, dims, max };
    }

    /** Data layout message: { cls, addr, size, dataPos, chunk, version }. */
    function readLayout(bytes, p, os, ls) {
        const ver = B.u8(bytes, p);
        if (ver === 3 || ver === 4) {
            const c = B.u8(bytes, p + 1);
            if (c === 0) return { version: ver, cls: 'compact', size: B.u16(bytes, p + 2), dataPos: p + 4 };
            if (c === 1) return { version: ver, cls: 'contiguous', addr: B.addr(bytes, p + 2, os), size: B.uint(bytes, p + 2 + os, ls, true) };
            if (c === 2) {
                if (ver === 4) return { version: ver, cls: 'chunked', chunk: null };
                const n = B.u8(bytes, p + 2);
                const dims = [];
                for (let i = 0; i < n && i < 33; i++) dims.push(B.u32(bytes, p + 3 + os + i * 4));
                return { version: ver, cls: 'chunked', chunk: dims.slice(0, -1) };
            }
            return { version: ver, cls: 'virtual' };
        }
        if (ver === 1 || ver === 2) {
            const n = B.u8(bytes, p + 1);
            const c = B.u8(bytes, p + 2);
            if (c === 0) {
                const q = p + 8 + n * 4;
                return { version: ver, cls: 'compact', size: B.u32(bytes, q), dataPos: q + 4 };
            }
            if (c === 1) return { version: ver, cls: 'contiguous', addr: B.addr(bytes, p + 8, os), size: null };
            if (c === 2) {
                const dims = [];
                for (let i = 0; i < n && i < 33; i++) dims.push(B.u32(bytes, p + 8 + os + i * 4));
                return { version: ver, cls: 'chunked', chunk: dims.slice(0, -1) };
            }
        }
        throw new SciError('Data layout version ' + ver + ' is not supported.');
    }

    function readFilters(bytes, p) {
        const ver = B.u8(bytes, p);
        const n = B.u8(bytes, p + 1);
        const out = [];
        let q = p + (ver === 1 ? 8 : 2);
        for (let i = 0; i < n && i < 32; i++) {
            const id = B.u16(bytes, q);
            let nameLen = 0;
            if (ver === 1 || id >= 256) { nameLen = B.u16(bytes, q + 2); q += 2; }
            const flags = B.u16(bytes, q + 2);
            const nvals = B.u16(bytes, q + 4);
            q += 6;
            if (ver === 1 || id >= 256) q += Math.ceil(nameLen / (ver === 1 ? 8 : 1)) * (ver === 1 ? 8 : 1);
            q += nvals * 4;
            if (ver === 1 && nvals % 2) q += 4;
            out.push((FILTERS[id] || 'filter ' + id) + (flags & 1 ? ' (optional)' : ''));
        }
        return out;
    }

    /** Decodes up to maxPreview values of a dataset or attribute into an array of strings, or null with a reason. */
    function decodeValues(bytes, info, pos, count, avail) {
        if (!(count > 0)) return { values: [], reason: '' };
        const n = Math.min(count, LIMITS.maxPreview);
        if (avail !== null && avail !== undefined && n * info.size > avail) return { values: null, reason: 'The stored data is shorter than the dataset.' };
        try {
            if (info.kind === 'int' || info.kind === 'uint' || info.kind === 'float') {
                if (![1, 2, 4, 8].includes(info.size)) return { values: null, reason: 'Values of ' + info.size + ' bytes are not decoded.' };
                return { values: B.decodeNumbers(bytes, pos, n, info.kind, info.size, info.le), reason: '' };
            }
            if (info.kind === 'string') {
                const values = [];
                for (let i = 0; i < n; i++) values.push(B.cleanText(B.text(bytes, pos + i * info.size, info.size, true)));
                return { values, reason: '' };
            }
        } catch (error) {
            return { values: null, reason: error instanceof Error ? error.message : 'The values could not be read.' };
        }
        return { values: null, reason: 'Values of type ' + info.text + ' are not decoded.' };
    }

    function readAttribute(bytes, p, size, sb) {
        const ver = B.u8(bytes, p);
        if (ver < 1 || ver > 3) throw new SciError('Attribute version ' + ver + ' is not supported.');
        const nameSize = B.u16(bytes, p + 2);
        const dtSize = B.u16(bytes, p + 4);
        const dsSize = B.u16(bytes, p + 6);
        let q = p + 8 + (ver === 3 ? 1 : 0);
        const pad = ver === 1 ? (n) => Math.ceil(n / 8) * 8 : (n) => n;
        const name = B.text(bytes, q, nameSize, true);
        q += pad(nameSize);
        const dt = readDatatype(bytes, q, 0);
        q += pad(dtSize);
        const ds = readDataspace(bytes, q, sb.ls);
        q += pad(dsSize);
        const count = ds.type === 'null' ? 0 : ds.type === 'scalar' ? 1 : B.countOf(ds.dims);
        const avail = p + size - q;
        const dec = decodeValues(bytes, dt.info, q, count, avail);
        let value;
        if (dec.values === null) value = dec.reason;
        else if (!dec.values.length) value = '(empty)';
        else value = ds.type === 'scalar' || dec.values.length === 1 && count === 1 ? dec.values[0] : '[' + dec.values.join(', ') + (count > dec.values.length ? ', ...' : '') + ']';
        return { name: B.cleanText(name, 80), type: dt.info.text, value: B.cleanText(value, LIMITS.maxString), dims: ds.type === 'simple' ? ds.dims : null };
    }

    function createReader(bytes, sb, budget, notes) {
        const A = (a) => {
            const abs = a === null ? -1 : sb.base + a;
            if (abs < 0 || abs >= bytes.length) throw new SciError('An address in the file points outside the file.');
            return abs;
        };

        /** The messages of an object header as { type, flags, pos, size } (positions are absolute). */
        function readHeader(address) {
            const a = A(address);
            const messages = [];
            const chunks = [];
            let v2 = false;
            let tracked = false;
            if (B.text(bytes, a, 4, false) === 'OHDR') {
                v2 = true;
                const flags = B.u8(bytes, a + 5);
                tracked = !!(flags & 4);
                let q = a + 6;
                if (flags & 0x20) q += 16;
                if (flags & 0x10) q += 4;
                const w = 1 << (flags & 3);
                const len = B.uint(bytes, q, w, true);
                q += w;
                chunks.push({ start: q, end: q + len });
            } else {
                if (B.u8(bytes, a) !== 1) throw new SciError('An object header has an unknown version.');
                chunks.push({ start: a + 16, end: a + 16 + B.u32(bytes, a + 8) });
            }
            for (let c = 0; c < chunks.length; c++) {
                if (c >= MAX_CHUNKS) { notes.add('An object has more header blocks than the limit; the rest is not read.'); break; }
                const { start, end } = chunks[c];
                if (end > bytes.length) throw new SciError('An object header runs past the end of the file.');
                let q = start;
                const hdr = v2 ? (tracked ? 6 : 4) : 8;
                while (q + hdr <= end) {
                    budget.tick();
                    const type = v2 ? B.u8(bytes, q) : B.u16(bytes, q);
                    const size = v2 ? B.u16(bytes, q + 1) : B.u16(bytes, q + 2);
                    const flags = v2 ? B.u8(bytes, q + 3) : B.u8(bytes, q + 4);
                    const pos = q + hdr;
                    if (pos + size > end) break;
                    if (type === 0x10) {
                        const off = B.addr(bytes, pos, sb.os);
                        const len = B.uint(bytes, pos + sb.os, sb.ls, true);
                        if (off !== null) {
                            const s = A(off);
                            chunks.push(v2 ? { start: s + 4, end: s + len - 4 } : { start: s, end: s + len });
                        }
                    } else if (type !== 0) {
                        if (messages.length >= MAX_MESSAGES) { notes.add('An object has more header messages than the limit; the rest is not read.'); return messages; }
                        messages.push({ type, flags, pos, size });
                    }
                    q = pos + size;
                }
            }
            return messages;
        }

        /** Children of an old-style group: [{ name, addr, soft }]. */
        function symbolTable(btree, heap) {
            const h = A(heap);
            if (B.text(bytes, h, 4, false) !== 'HEAP') throw new SciError('A group name heap is damaged.');
            const dataAddr = A(B.addr(bytes, h + 8 + sb.ls * 2, sb.os));
            const out = [];
            const seen = new Set();
            const walk = (address, depth) => {
                if (depth > 8) throw new SciError('A group index is nested too deeply.');
                const t = A(address);
                if (seen.has(t)) return;
                seen.add(t);
                budget.tick();
                const sig = B.text(bytes, t, 4, false);
                if (sig === 'SNOD') {
                    const n = B.u16(bytes, t + 6);
                    for (let i = 0; i < n; i++) {
                        const e = t + 8 + i * (2 * sb.os + 24);
                        const nameOff = B.uint(bytes, e, sb.os, true);
                        const objAddr = B.addr(bytes, e + sb.os, sb.os);
                        const cacheType = B.u32(bytes, e + 2 * sb.os);
                        out.push({ name: B.text(bytes, dataAddr + nameOff, 512, true), addr: objAddr, soft: cacheType === 2 ? B.text(bytes, dataAddr + B.u32(bytes, e + 2 * sb.os + 8), 512, true) : null });
                        if (out.length >= LIMITS.maxNodes) { notes.add('A group has more members than the limit; the rest is not listed.'); return; }
                    }
                } else if (sig === 'TREE') {
                    const level = B.u8(bytes, t + 5);
                    const used = B.u16(bytes, t + 6);
                    const first = t + 8 + 2 * sb.os;
                    for (let i = 0; i < used && i < 4096; i++) {
                        const child = B.addr(bytes, first + sb.ls + i * (sb.ls + sb.os), sb.os);
                        if (child !== null) walk(child, level > 0 ? depth + 1 : depth);
                        if (out.length >= LIMITS.maxNodes) return;
                    }
                } else throw new SciError('A group index block is damaged.');
            };
            walk(btree, 0);
            return out;
        }

        /** Hard and soft links from link messages. */
        function linkMessage(pos) {
            const ver = B.u8(bytes, pos);
            if (ver !== 1) return null;
            const flags = B.u8(bytes, pos + 1);
            let q = pos + 2;
            let type = 0;
            if (flags & 8) { type = B.u8(bytes, q); q += 1; }
            if (flags & 4) q += 8;
            if (flags & 16) q += 1;
            const w = 1 << (flags & 3);
            const len = B.uint(bytes, q, w, true);
            q += w;
            const name = B.text(bytes, q, len, false);
            q += len;
            if (type === 0) return { name, addr: B.addr(bytes, q, sb.os), soft: null };
            if (type === 1) return { name, addr: null, soft: B.text(bytes, q + 2, B.u16(bytes, q), false) };
            return { name, addr: null, soft: 'external link' };
        }

        return { A, readHeader, symbolTable, linkMessage };
    }

    /**
     * Parses an HDF5 file. Returns { format, title, summary, notes, root, truncated }.
     * `flavour` is 'hdf5', 'netcdf4' or 'mat73' and only changes the label.
     */
    function parseHdf5(bytes, flavour) {
        const p = findSignature(bytes);
        if (p < 0) throw new SciError('This is not an HDF5 file (the signature is missing).');
        let sb;
        try {
            sb = readSuperblock(bytes, p);
        } catch (error) {
            if (!(error instanceof SciError)) throw error;
            const empty = B.makeNode('group', '');
            B.assignPaths(empty, null);
            const label = flavour === 'mat73' ? 'MATLAB 7.3 (HDF5)' : flavour === 'netcdf4' ? 'NetCDF-4 (HDF5)' : 'HDF5';
            return { format: label, title: label, summary: [['Format', label], ['Superblock version', String(bytes[p + 8]) ]], notes: ['The HDF5 signature is present but the superblock cannot be read: ' + error.message + ' The contents are not listed.'], root: empty, truncated: false };
        }
        const budget = new B.Budget();
        const noteSet = new Set();
        const notes = { add: (m) => noteSet.add(m) };
        const R = createReader(bytes, sb, budget, notes);
        const visited = new Map();
        let denseLinks = 0;
        let denseAttrs = 0;
        let chunkedData = 0;
        let sharedMsgs = 0;

        function buildObject(address, name, depth, parentPath) {
            const node = B.makeNode('group', name);
            const key = sb.base + address;
            if (visited.has(key)) {
                node.kind = 'link';
                node.rows.push(['Link', 'Hard link to ' + visited.get(key)]);
                return node;
            }
            visited.set(key, parentPath === '' ? '/' : (parentPath === '/' ? '' : parentPath) + '/' + name);
            const messages = R.readHeader(address);
            let dt = null;
            let ds = null;
            let layout = null;
            let filters = [];
            let kids = [];
            let hasGroupMsg = false;
            for (const m of messages) {
                budget.tick();
                if (m.flags & 2 && m.type !== 0x0c) { sharedMsgs++; continue; }
                try {
                    if (m.type === 1) ds = readDataspace(bytes, m.pos, sb.ls);
                    else if (m.type === 3) dt = readDatatype(bytes, m.pos, 0).info;
                    else if (m.type === 8) layout = readLayout(bytes, m.pos, sb.os, sb.ls);
                    else if (m.type === 0x0b) filters = readFilters(bytes, m.pos);
                    else if (m.type === 0x11) {
                        hasGroupMsg = true;
                        kids = kids.concat(R.symbolTable(B.addr(bytes, m.pos, sb.os), B.addr(bytes, m.pos + sb.os, sb.os)));
                    } else if (m.type === 6) {
                        hasGroupMsg = true;
                        const l = R.linkMessage(m.pos);
                        if (l) kids.push(l);
                    } else if (m.type === 2) {
                        hasGroupMsg = true;
                        const flags = B.u8(bytes, m.pos + 1);
                        const heapAt = m.pos + 2 + (flags & 1 ? 8 : 0);
                        if (!B.isUndefined(bytes, heapAt, sb.os)) denseLinks++;
                    } else if (m.type === 0x15) {
                        const flags = B.u8(bytes, m.pos + 1);
                        if (!B.isUndefined(bytes, m.pos + 2 + (flags & 1 ? 2 : 0), sb.os)) denseAttrs++;
                    } else if (m.type === 0x0c) {
                        if (node.attrs.length >= LIMITS.maxAttrs) { node.notes.push('More attributes than the limit of ' + LIMITS.maxAttrs + '; the rest are not listed.'); continue; }
                        node.attrs.push(readAttribute(bytes, m.pos, m.size, sb));
                    }
                } catch (error) {
                    if (error instanceof SciError) node.notes.push(error.message);
                    else throw error;
                }
            }
            if (ds && layout && dt) {
                node.kind = 'dataset';
                node.dtype = dt.text;
                node.dims = ds.type === 'null' ? [] : ds.dims;
                if (ds.type === 'null') node.rows.push(['Dataspace', 'null (no data)']);
                if (ds.max.length && ds.max.some((v, i) => v !== ds.dims[i])) node.rows.push(['Maximum size', B.dimsText(ds.max)]);
                node.rows.push(['Storage', layout.cls + (layout.chunk ? ' (chunks ' + B.dimsText(layout.chunk) + ')' : '')]);
                if (filters.length) node.rows.push(['Filters', filters.join(', ')]);
                const count = ds.type === 'null' ? 0 : ds.type === 'scalar' ? 1 : B.countOf(ds.dims);
                const elems = Number.isFinite(count) ? count : 0;
                if (layout.cls === 'contiguous' || layout.cls === 'compact') {
                    const start = layout.cls === 'compact' ? layout.dataPos : layout.addr === null ? null : sb.base + layout.addr;
                    if (start === null) node.notes.push('No storage has been allocated, so there are no values yet.');
                    else if (start >= bytes.length && elems > 0) node.notes.push('The values lie outside the file (the file looks cut short).');
                    else {
                        const dec = decodeValues(bytes, dt, start, elems, bytes.length - start);
                        if (dec.values) node.preview = { values: dec.values, total: elems };
                        else if (dec.reason) node.notes.push(dec.reason);
                    }
                } else if (layout.cls === 'chunked') {
                    chunkedData++;
                    node.notes.push('Chunked storage' + (filters.length ? ' with filters' : '') + ': the values are not decoded.');
                } else node.notes.push('Virtual storage: the values are not decoded.');
            } else if (dt && !ds) {
                node.kind = 'datatype';
                node.dtype = dt.text;
            } else if (hasGroupMsg || !messages.length) {
                node.kind = 'group';
            }
            if (node.kind === 'group') {
                if (depth >= LIMITS.maxDepth) {
                    node.notes.push('Groups are nested deeper than the limit; the contents are not listed.');
                    return node;
                }
                const myPath = visited.get(key);
                const seenNames = new Set();
                for (const k of kids) {
                    if (seenNames.has(k.name)) continue;
                    seenNames.add(k.name);
                    if (!budget.takeNode()) { noteSet.add('The file has more than ' + LIMITS.maxNodes + ' items; the rest are not listed.'); break; }
                    if (k.addr === null) {
                        const l = B.makeNode('link', k.name);
                        l.rows.push(['Link', k.soft === null ? 'Link to nothing' : k.soft === 'external link' ? 'External link (target not decoded)' : 'Soft link to ' + B.cleanText(k.soft, 120)]);
                        node.children.push(l);
                        continue;
                    }
                    try {
                        node.children.push(buildObject(k.addr, k.name, depth + 1, myPath));
                    } catch (error) {
                        if (!(error instanceof SciError)) throw error;
                        const bad = B.makeNode('link', k.name);
                        bad.notes.push('This item could not be read: ' + error.message);
                        node.children.push(bad);
                    }
                }
            }
            return node;
        }

        const rootNode = buildObject(sb.rootAddr, '', 0, '');
        rootNode.name = '';
        B.assignPaths(rootNode, null);
        if (denseLinks) noteSet.add('Some groups store their members in a dense (fractal heap) index. Those members are not listed.');
        if (denseAttrs) noteSet.add('Some objects store their attributes in a dense (fractal heap) index. Those attributes are not listed.');
        if (chunkedData) noteSet.add('Values in chunked datasets are not decoded; their shape, type, chunk size and filters are shown.');
        if (sharedMsgs) noteSet.add('Shared header messages (' + sharedMsgs + ') are not decoded.');
        if (budget.nodesExceeded) noteSet.add('The file has more than ' + LIMITS.maxNodes + ' items; the rest are not listed.');
        const label = flavour === 'mat73' ? 'MATLAB 7.3 (HDF5)' : flavour === 'netcdf4' ? 'NetCDF-4 (HDF5)' : 'HDF5';
        const summary = [['Format', label], ['Superblock version', String(sb.version)], ['Address size', sb.os + ' bytes'], ['Length size', sb.ls + ' bytes']];
        if (p > 0) summary.push(['User block', p + ' bytes']);
        return { format: label, title: label, summary, notes: [...noteSet], root: rootNode, truncated: budget.nodesExceeded };
    }

    return { parseHdf5, findSignature, SIGNATURE };
});
