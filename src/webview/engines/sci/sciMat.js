/* MATLAB MAT-file reader for the Level 4 and Level 5 formats (Level 7.3 files are HDF5 and go through sciHdf5.js).
 * It lists the variables with name, class and dimensions and previews the first values of numeric, logical and
 * character arrays. Structures list their fields, cells their elements, both down to a depth limit. zlib-compressed
 * variables (the default since MATLAB 7) are unpacked through an injected `inflate(bytes, max)` function and only the
 * first part of each is read. Not decoded: sparse values, objects' class internals, function handles and the values
 * of variables larger than the read window. Pure code. Loaded as a classic script (window.UVSciMat) and through require. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./sciBytes.js'));
    else root.UVSciMat = factory(root.UVSciBytes);
})(typeof self !== 'undefined' ? self : this, function (B) {
    'use strict';

    const { LIMITS, SciError } = B;
    const MAX_DEPTH = 4;
    const CLASSES = {
        1: 'cell', 2: 'struct', 3: 'object', 4: 'char', 5: 'sparse', 6: 'double', 7: 'single', 8: 'int8', 9: 'uint8', 10: 'int16', 11: 'uint16',
        12: 'int32', 13: 'uint32', 14: 'int64', 15: 'uint64', 16: 'function_handle', 17: 'opaque',
    };
    // MAT data type -> [kind, size]
    const NUMERIC = { 1: ['int', 1], 2: ['uint', 1], 3: ['int', 2], 4: ['uint', 2], 5: ['int', 4], 6: ['uint', 4], 7: ['float', 4], 9: ['float', 8], 12: ['int', 8], 13: ['uint', 8] };
    const V4_TYPES = { 0: ['float', 8, 'double'], 1: ['float', 4, 'single'], 2: ['int', 4, 'int32'], 3: ['int', 2, 'int16'], 4: ['uint', 2, 'uint16'], 5: ['uint', 1, 'uint8'] };

    const isV5 = (bytes) => bytes.length >= 128 && B.text(bytes, 0, 6, false) === 'MATLAB';
    const isV73 = (bytes) => isV5(bytes) && B.text(bytes, 0, 19, false) === 'MATLAB 7.3 MAT-file';

    /** Level 4 files have no header text: a 20-byte record header per variable. Returns 'le', 'be' or null. */
    function v4ByteOrder(bytes) {
        if (bytes.length < 20) return null;
        for (const le of [true, false]) {
            const type = B.uint(bytes, 0, 4, le);
            const m = Math.floor(type / 1000);
            const o = Math.floor((type % 1000) / 100);
            const p = Math.floor((type % 100) / 10);
            const form = type % 10;
            const rows = B.uint(bytes, 4, 4, le);
            const cols = B.uint(bytes, 8, 4, le);
            const imag = B.uint(bytes, 12, 4, le);
            const nlen = B.uint(bytes, 16, 4, le);
            if (m === (le ? 0 : 1) && o === 0 && p <= 5 && form <= 2 && imag <= 1 && nlen > 0 && nlen < 1024 && rows < 1e9 && cols < 1e9) return le ? 'le' : 'be';
        }
        return null;
    }

    function parseV4(bytes) {
        const budget = new B.Budget();
        const root = B.makeNode('group', '');
        const notes = [];
        const order = v4ByteOrder(bytes);
        if (!order) throw new SciError('This is not a MATLAB Level 4 file.');
        const le = order === 'le';
        let pos = 0;
        while (pos + 20 <= bytes.length) {
            budget.tick();
            const type = B.uint(bytes, pos, 4, le);
            const rows = B.uint(bytes, pos + 4, 4, le);
            const cols = B.uint(bytes, pos + 8, 4, le);
            const imag = B.uint(bytes, pos + 12, 4, le);
            const nlen = B.uint(bytes, pos + 16, 4, le);
            const p = Math.floor((type % 100) / 10);
            const form = type % 10;
            if (!V4_TYPES[p] || form > 2 || nlen === 0 || nlen > 1024) { notes.push('The file has data after the last variable that is not a Level 4 record.'); break; }
            const nameAt = pos + 20;
            B.need(bytes, nameAt, nlen);
            const name = B.text(bytes, nameAt, nlen, true);
            const [kind, size, cname] = V4_TYPES[p];
            const dataAt = nameAt + nlen;
            const count = rows * cols;
            const parts = imag ? 2 : 1;
            const bytesLen = count * size * parts;
            if (!Number.isFinite(bytesLen) || dataAt + bytesLen > bytes.length) {
                if (budget.takeNode()) { const n = B.makeNode('matrix', name); n.dims = [rows, cols]; n.dtype = form === 1 ? 'char' : cname; n.notes.push('The values lie outside the file (the file looks cut short).'); root.children.push(n); }
                break;
            }
            if (!budget.takeNode()) { notes.push('The file has more than ' + LIMITS.maxNodes + ' variables; the rest are not listed.'); break; }
            const node = B.makeNode('matrix', name);
            node.dims = [rows, cols];
            node.dtype = form === 1 ? 'char' : (form === 2 ? 'sparse ' : '') + cname + (imag ? ' complex' : '');
            if (form === 2) node.notes.push('Sparse values are not decoded.');
            else if (count > 0) {
                const vals = B.decodeNumbers(bytes, dataAt, count, kind, size, le);
                node.preview = form === 1 ? { values: [vals.map((v) => String.fromCharCode(Number(v) & 0xffff)).join('')], total: count, text: true } : { values: vals, total: count };
                if (form === 1) node.preview.values = [B.cleanText(node.preview.values[0])];
                if (imag) node.notes.push('The imaginary parts are not shown; the values above are the real parts (stored column by column).');
            }
            root.children.push(node);
            pos = dataAt + bytesLen;
        }
        B.assignPaths(root, null);
        return { format: 'MATLAB Level 4', title: 'MATLAB Level 4', summary: [['Format', 'MATLAB Level 4 MAT-file'], ['Variables', String(root.children.length)], ['Byte order', le ? 'little endian' : 'big endian']], notes, root, truncated: budget.nodesExceeded };
    }

    /** Reads a data element tag at pos: { type, size, dataAt, next } (handles the small element format). */
    function tag(bytes, pos, le, end) {
        if (pos + 8 > end) throw new SciError('A MAT element ends before its tag.');
        const w = B.u32(bytes, pos, le);
        const hi = w >>> 16;
        if (hi !== 0) return { type: w & 0xffff, size: hi, dataAt: pos + 4, next: pos + 8 };
        const size = B.u32(bytes, pos + 4, le);
        return { type: w, size, dataAt: pos + 8, next: pos + 8 + Math.ceil(size / 8) * 8 };
    }

    function charsOf(bytes, t, le) {
        if (t.type === 1 || t.type === 2 || t.type === 16) return B.text(bytes, t.dataAt, t.size, false);
        if (t.type === 4 || t.type === 17) {
            let s = '';
            for (let i = 0; i + 1 < t.size && i < 2 * LIMITS.maxString; i += 2) s += String.fromCharCode(B.u16(bytes, t.dataAt + i, le));
            return s;
        }
        return '';
    }

    /** Reads one miMATRIX element body (between tag and end) into a node. Returns null when it cannot be read. */
    function readMatrix(bytes, start, end, le, depth, budget, nameHint) {
        const flagsTag = tag(bytes, start, le, end);
        if (flagsTag.type !== 6 || flagsTag.size < 8) throw new SciError('A variable is missing its array flags.');
        const flags = B.u32(bytes, flagsTag.dataAt, le);
        const cls = flags & 0xff;
        const complex = !!(flags & 0x800);
        const dimsTag = tag(bytes, flagsTag.next, le, end);
        if (dimsTag.type !== 5 || dimsTag.size > 4 * 32) throw new SciError('A variable has invalid dimensions.');
        const dims = [];
        for (let i = 0; i < dimsTag.size / 4; i++) dims.push(B.u32(bytes, dimsTag.dataAt + i * 4, le));
        const nameTag = tag(bytes, dimsTag.next, le, end);
        const name = nameTag.size > 0 ? charsOf(bytes, nameTag, le) : (nameHint || '');
        const node = B.makeNode('matrix', name);
        node.dims = dims;
        node.dtype = (CLASSES[cls] || 'class ' + cls) + (complex ? ' complex' : '');
        const total = B.countOf(dims);
        let next = nameTag.next;
        budget.tick();
        if (cls === 2 || cls === 3) {
            let lenTag = tag(bytes, next, le, end);
            if (cls === 3) {
                node.rows.push(['Object class', B.cleanText(charsOf(bytes, lenTag, le), 80)]);
                next = lenTag.next;
                lenTag = tag(bytes, next, le, end);
            }
            const fieldLen = B.u32(bytes, lenTag.dataAt, le);
            const namesTag = tag(bytes, lenTag.next, le, end);
            const nFields = fieldLen > 0 ? Math.floor(namesTag.size / fieldLen) : 0;
            if (nFields > 1024) throw new SciError('A structure has more than 1024 fields.');
            const fieldNames = [];
            for (let i = 0; i < nFields; i++) fieldNames.push(B.text(bytes, namesTag.dataAt + i * fieldLen, fieldLen, true));
            node.rows.push(['Fields', fieldNames.map((f) => B.cleanText(f, 40)).join(', ') || 'none']);
            let q = namesTag.next;
            if (depth < MAX_DEPTH && total === 1) {
                for (let i = 0; i < nFields; i++) {
                    if (q + 8 > end) { node.notes.push('The file ends before every field is read.'); break; }
                    const t = tag(bytes, q, le, end);
                    q = t.next;
                    if (t.type !== 14 || t.dataAt + t.size > end) { node.notes.push('A field is cut short and is not read.'); break; }
                    if (!budget.takeNode()) break;
                    node.children.push(readMatrix(bytes, t.dataAt, t.dataAt + t.size, le, depth + 1, budget, fieldNames[i]));
                }
            } else if (nFields) node.notes.push(total === 1 ? 'Structures nested deeper than the limit are not expanded.' : 'Fields of a structure array are not expanded.');
        } else if (cls === 1) {
            if (depth < MAX_DEPTH && total <= 64) {
                let q = next;
                for (let i = 0; i < total; i++) {
                    if (q + 8 > end) { node.notes.push('The file ends before every cell is read.'); break; }
                    const t = tag(bytes, q, le, end);
                    q = t.next;
                    if (t.type !== 14 || t.dataAt + t.size > end) { node.notes.push('A cell is cut short and is not read.'); break; }
                    if (!budget.takeNode()) break;
                    node.children.push(readMatrix(bytes, t.dataAt, t.dataAt + t.size, le, depth + 1, budget, '{' + (i + 1) + '}'));
                }
            } else node.notes.push('Cells are not expanded (more than 64 elements, or nested deeper than the limit).');
        } else if (cls === 5) {
            node.notes.push('Sparse values are not decoded.');
        } else if (cls === 16 || cls === 17) {
            node.notes.push('This kind of variable (function handle or opaque object) is not decoded.');
        } else if (total > 0) {
            const t = tag(bytes, next, le, end);
            if (cls === 4) {
                const s = t.size > 0 ? B.cleanText(charsOf(bytes, t, le)) : '';
                node.preview = { values: [s], total, text: true };
            } else if (NUMERIC[t.type]) {
                const [kind, size] = NUMERIC[t.type];
                const have = Math.floor(Math.min(t.size, end - t.dataAt) / size);
                const n = Math.min(have, total, LIMITS.maxPreview);
                if (n > 0) node.preview = { values: B.decodeNumbers(bytes, t.dataAt, n, kind, size, le), total };
                else node.notes.push('The values are beyond the part of the variable that was read.');
                if (complex) node.notes.push('The imaginary parts are not shown; the values above are the real parts.');
            } else node.notes.push('Data type ' + t.type + ' is not decoded.');
        }
        return node;
    }

    /** MAT Level 5. `inflate(bytes, max)` resolves to { bytes, complete }. */
    async function parseV5(bytes, inflate) {
        const header = B.cleanText(B.text(bytes, 0, 116, true).trim(), 120);
        const marker = B.text(bytes, 126, 2, false);
        if (marker !== 'IM' && marker !== 'MI') throw new SciError('The MAT-file byte order marker is missing.');
        const le = marker === 'IM';
        const version = B.u16(bytes, 124, le);
        const budget = new B.Budget();
        const root = B.makeNode('group', '');
        const notes = [];
        let pos = 128;
        while (pos + 8 <= bytes.length) {
            budget.tick();
            let t;
            try { t = tag(bytes, pos, le, bytes.length); } catch (error) { notes.push(error.message); break; }
            let body = bytes;
            let start = t.dataAt;
            let end = t.dataAt + t.size;
            const advance = t.type === 15 ? t.dataAt + t.size : t.next;
            if (end > bytes.length) { notes.push('The file ends in the middle of a variable.'); break; }
            let partial = false;
            if (t.type === 15) {
                if (typeof inflate !== 'function') { notes.push('Compressed variables cannot be unpacked in this environment.'); break; }
                let out;
                try { out = await inflate(bytes.subarray(t.dataAt, end), LIMITS.maxInflate); } catch (error) {
                    notes.push(error instanceof Error ? error.message : 'A compressed variable could not be unpacked.');
                    pos = advance;
                    continue;
                }
                partial = !out.complete;
                body = out.bytes;
                try {
                    const inner = tag(body, 0, le, body.length);
                    if (inner.type !== 14) { pos = advance; continue; }
                    start = inner.dataAt;
                    end = partial ? body.length : inner.dataAt + inner.size;
                    if (end > body.length) end = body.length;
                } catch { pos = advance; continue; }
            } else if (t.type !== 14) { pos = advance; continue; }
            if (!budget.takeNode()) { notes.push('The file has more than ' + LIMITS.maxNodes + ' variables; the rest are not listed.'); break; }
            try {
                const node = readMatrix(body, start, end, le, 0, budget, '');
                if (partial) node.notes.push('This variable is large; only its first ' + Math.round(LIMITS.maxInflate / 1024) + ' KB was read, so later parts are not shown.');
                root.children.push(node);
            } catch (error) {
                if (!(error instanceof SciError)) throw error;
                const bad = B.makeNode('matrix', '(unreadable variable)');
                bad.notes.push(error.message);
                root.children.push(bad);
            }
            pos = advance;
        }
        B.assignPaths(root, null);
        const summary = [['Format', 'MATLAB Level 5 MAT-file'], ['Header', header], ['Version', version === 0x0100 ? '5' : 'unknown'], ['Byte order', le ? 'little endian' : 'big endian'], ['Variables', String(root.children.length)]];
        return { format: 'MATLAB Level 5', title: 'MATLAB Level 5', summary, notes, root, truncated: budget.nodesExceeded };
    }

    return { parseV5, parseV4, isV5, isV73, v4ByteOrder };
});
